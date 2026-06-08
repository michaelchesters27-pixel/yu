const Stripe = require('stripe');
const { json, upsert, supabaseRequest, normalizeEmail, subscriptionAllowsAccess } = require('./_shared');

function unixToIso(v) {
  return v ? new Date(v * 1000).toISOString() : null;
}

function isoPlusDays(days) {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

function subscriptionIdFrom(value) {
  if (!value) return '';
  return typeof value === 'string' ? value : value.id || '';
}

async function findApprovedPartnerByCode(code) {
  const referralCode = String(code || '').trim().toLowerCase();
  if (!referralCode) return null;
  const rows = await supabaseRequest(`btc_paid_partners?select=*&referral_code=eq.${encodeURIComponent(referralCode)}&status=eq.approved&limit=1`).catch(() => []);
  return Array.isArray(rows) ? rows[0] : null;
}

async function findApprovedPartnerById(id) {
  const safeId = String(id || '').trim();
  if (!safeId) return null;
  const rows = await supabaseRequest(`btc_paid_partners?select=*&id=eq.${encodeURIComponent(safeId)}&status=eq.approved&limit=1`).catch(() => []);
  return Array.isArray(rows) ? rows[0] : null;
}

async function saveReferralForSubscription(subscription, email, customerId, fallbackReferralCode = '') {
  const referralCode = String(subscription.metadata?.referral_code || fallbackReferralCode || '').trim().toLowerCase();
  if (!referralCode || !email) return;

  const seller = await findApprovedPartnerByCode(referralCode);
  if (!seller) return;

  let overridePartner = null;
  if (seller.parent_partner_id) {
    overridePartner = await findApprovedPartnerById(seller.parent_partner_id);
  }

  const hasOverride = Boolean(overridePartner && overridePartner.id !== seller.id);
  const sellerRate = hasOverride ? 0.25 : Number(seller.commission_rate || 0.30);
  const overrideRate = hasOverride ? 0.05 : 0;

  await upsert('btc_paid_referrals', [{
    partner_id: seller.id,
    referral_code: referralCode,
    customer_email: normalizeEmail(email),
    stripe_customer_id: customerId || null,
    stripe_subscription_id: subscription.id,
    status: subscription.status || 'trialing',
    monthly_amount_gbp: 49,
    commission_rate: Number(sellerRate),
    override_partner_id: hasOverride ? overridePartner.id : null,
    override_referral_code: hasOverride ? overridePartner.referral_code : null,
    override_commission_rate: Number(overrideRate),
    updated_at: new Date().toISOString(),
  }], 'stripe_subscription_id');
}

async function updateReferralStatus(subscription) {
  const status = String(subscription.status || '').toLowerCase();

  // Do not let a late/temporary Stripe "incomplete" event downgrade a checkout that has
  // already granted trial access. Completed checkout handling will force trialing below.
  if (status === 'incomplete') return;

  await supabaseRequest(`btc_paid_referrals?stripe_subscription_id=eq.${encodeURIComponent(subscription.id)}`, {
    method: 'PATCH',
    body: {
      status: subscription.status,
      updated_at: new Date().toISOString(),
      cancelled_at: subscription.status === 'canceled' ? new Date().toISOString() : null,
    },
    headers: { Prefer: 'return=minimal' },
  }).catch(() => null);
}

async function forceReferralTrialing(subscriptionId) {
  if (!subscriptionId) return;
  await supabaseRequest(`btc_paid_referrals?stripe_subscription_id=eq.${encodeURIComponent(subscriptionId)}`, {
    method: 'PATCH',
    body: {
      status: 'trialing',
      updated_at: new Date().toISOString(),
    },
    headers: { Prefer: 'return=minimal' },
  }).catch(() => null);
}

async function existingSubscriptionByStripeId(subscriptionId) {
  if (!subscriptionId) return null;
  const rows = await supabaseRequest(`btc_paid_subscriptions?select=*&stripe_subscription_id=eq.${encodeURIComponent(subscriptionId)}&order=updated_at.desc&limit=1`).catch(() => []);
  return Array.isArray(rows) ? rows[0] : null;
}

async function upsertSubscriptionAccess({ email, customerId, subscriptionId, status, trialStart, trialEnd, periodStart, periodEnd, cancelAtPeriodEnd }) {
  const normalisedEmail = normalizeEmail(email);
  if (!normalisedEmail || !subscriptionId) return null;

  try {
    await upsert('btc_paid_customers', [{
      email: normalisedEmail,
      stripe_customer_id: customerId || null,
      updated_at: new Date().toISOString(),
    }], 'email');
  } catch {
    // Do not block scanner access if Stripe customer ID is already attached elsewhere during tests.
    await upsert('btc_paid_customers', [{
      email: normalisedEmail,
      stripe_customer_id: null,
      updated_at: new Date().toISOString(),
    }], 'email');
  }

  // V8: never let a late/temporary Stripe "incomplete" subscription event downgrade a
  // checkout that has already completed and granted trial access. This was blocking normal
  // non-referral trial customers whose Stripe page showed "Free trial ends" but Supabase
  // had been overwritten back to incomplete by event ordering.
  let finalStatus = String(status || 'trialing').toLowerCase();
  if (finalStatus === 'incomplete') {
    const existing = await existingSubscriptionByStripeId(subscriptionId);
    if (subscriptionAllowsAccess(existing)) {
      finalStatus = String(existing.status || 'trialing').toLowerCase();
    }
  }

  const payload = [{
    email: normalisedEmail,
    stripe_customer_id: customerId || null,
    stripe_subscription_id: subscriptionId,
    status: finalStatus,
    trial_start: trialStart || new Date().toISOString(),
    trial_end: trialEnd || isoPlusDays(7),
    current_period_start: periodStart || new Date().toISOString(),
    current_period_end: periodEnd || trialEnd || isoPlusDays(7),
    cancel_at_period_end: Boolean(cancelAtPeriodEnd),
    updated_at: new Date().toISOString(),
  }];

  return upsert('btc_paid_subscriptions', payload, 'stripe_subscription_id');
}

async function saveSubscription(stripe, subscription, fallbackEmail = '', fallbackReferralCode = '') {
  let email = normalizeEmail(fallbackEmail);
  const customerId = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer?.id;

  if (!email && customerId) {
    try {
      const customer = await stripe.customers.retrieve(customerId);
      email = normalizeEmail(customer.email || '');
    } catch {}
  }
  if (!email) return;

  await upsertSubscriptionAccess({
    email,
    customerId,
    subscriptionId: subscription.id,
    status: subscription.status || 'trialing',
    trialStart: unixToIso(subscription.trial_start),
    trialEnd: unixToIso(subscription.trial_end),
    periodStart: unixToIso(subscription.current_period_start),
    periodEnd: unixToIso(subscription.current_period_end),
    cancelAtPeriodEnd: subscription.cancel_at_period_end,
  });

  await saveReferralForSubscription(subscription, email, customerId, fallbackReferralCode);
  await updateReferralStatus(subscription);
}

async function saveCheckoutSessionAccess(stripe, session) {
  const email = normalizeEmail(session.customer_details?.email || session.customer_email || '');
  const customerId = typeof session.customer === 'string' ? session.customer : session.customer?.id;
  const subscriptionId = subscriptionIdFrom(session.subscription);
  const referralCode = String(session.metadata?.referral_code || '').trim().toLowerCase();
  if (!email || !subscriptionId) return;

  // Defensive immediate access row. This prevents a successful referral checkout from tracking
  // the partner but failing to grant the customer scanner access during the 7-day trial.
  await upsertSubscriptionAccess({
    email,
    customerId,
    subscriptionId,
    status: 'trialing',
    trialStart: new Date().toISOString(),
    trialEnd: isoPlusDays(7),
    periodStart: new Date().toISOString(),
    periodEnd: isoPlusDays(7),
    cancelAtPeriodEnd: false,
  });

  try {
    const subscription = await stripe.subscriptions.retrieve(subscriptionId);
    await saveSubscription(stripe, subscription, email, referralCode);
  } catch {
    if (referralCode) {
      await saveReferralForSubscription({ id: subscriptionId, status: 'trialing', metadata: { referral_code: referralCode } }, email, customerId, referralCode);
    }
  }

  // Completed checkout + successful customer access means the partner dashboard should count
  // the referral as a trial signup immediately, even if a later subscription event says
  // "incomplete" during Stripe event ordering.
  if (referralCode) await forceReferralTrialing(subscriptionId);
}

exports.handler = async function (event) {
  const stripeKey = process.env.STRIPE_SECRET_KEY;
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!stripeKey || !webhookSecret) return json(500, { error: 'Missing Stripe webhook env vars' });
  const stripe = new Stripe(stripeKey, { apiVersion: '2024-06-20' });
  let stripeEvent;
  try {
    const signature = event.headers['stripe-signature'];
    stripeEvent = stripe.webhooks.constructEvent(event.body, signature, webhookSecret);
  } catch (err) {
    return json(400, { error: `Webhook signature failed: ${err.message}` });
  }
  try {
    const obj = stripeEvent.data.object;
    if (stripeEvent.type === 'checkout.session.completed') {
      await saveCheckoutSessionAccess(stripe, obj);
    }
    if (['customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted'].includes(stripeEvent.type)) {
      await saveSubscription(stripe, obj);
    }
    return json(200, { received: true });
  } catch (err) {
    return json(500, { error: err.message || 'Webhook handling failed' });
  }
};
