const { json, siteUrl, verifyUserFromBearer, supabaseRequest, normalizeEmail, subscriptionAllowsAccess } = require('./_shared');

function statusIsActive(status) {
  return String(status || '').toLowerCase() === 'active';
}

function statusIsTrialing(status) {
  return String(status || '').toLowerCase() === 'trialing';
}

function statusIsCancelled(status) {
  return ['canceled', 'cancelled', 'unpaid', 'incomplete_expired'].includes(String(status || '').toLowerCase());
}

function isLeadPartner(partner) {
  const role = String(partner?.partner_role || '').toLowerCase();
  return role === 'lead' || role === 'senior_partner';
}

function moneyAmount(row, rateField = 'commission_rate') {
  return Number(row.monthly_amount_gbp || 49) * Number(row[rateField] || 0);
}

function subscriptionMap(rows) {
  const bySubscriptionId = new Map();
  const byEmail = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (row?.stripe_subscription_id) bySubscriptionId.set(String(row.stripe_subscription_id), row);
    const email = normalizeEmail(row?.email);
    if (email && !byEmail.has(email)) byEmail.set(email, row);
  }
  return { bySubscriptionId, byEmail };
}

function effectiveReferralStatus(row, maps) {
  const existing = String(row?.status || '').toLowerCase();
  const sub = maps.bySubscriptionId.get(String(row?.stripe_subscription_id || '')) || maps.byEmail.get(normalizeEmail(row?.customer_email));
  if (sub && subscriptionAllowsAccess(sub)) {
    const status = String(sub.status || '').toLowerCase();
    if (status === 'trialing' || status === 'active') return status;
    return 'trialing';
  }
  return existing || 'unknown';
}

function enrichReferrals(rows, maps) {
  return (Array.isArray(rows) ? rows : []).map(row => {
    const effective_status = effectiveReferralStatus(row, maps);
    return {
      ...row,
      original_status: row.status,
      status: effective_status,
      effective_status,
    };
  });
}

exports.handler = async function (event) {
  try {
    const user = await verifyUserFromBearer(event.headers.authorization || '');
    if (!user?.email) return json(401, { error: 'Partner login required.' });
    const email = user.email.toLowerCase();
    const rows = await supabaseRequest(`btc_paid_partners?select=*&email=eq.${encodeURIComponent(email)}&limit=1`).catch(() => []);
    const partner = Array.isArray(rows) ? rows[0] : null;
    if (!partner) return json(200, { profile_missing: true, email });

    const canRecruitPartners = partner.status === 'approved' && isLeadPartner(partner);

    const rawDirectReferrals = await supabaseRequest(`btc_paid_referrals?select=*&partner_id=eq.${encodeURIComponent(partner.id)}&order=created_at.desc`).catch(() => []);
    const rawOverrideReferrals = canRecruitPartners
      ? await supabaseRequest(`btc_paid_referrals?select=*&override_partner_id=eq.${encodeURIComponent(partner.id)}&order=created_at.desc`).catch(() => [])
      : [];
    const subPartners = canRecruitPartners
      ? await supabaseRequest(`btc_paid_partners?select=*&parent_partner_id=eq.${encodeURIComponent(partner.id)}&order=created_at.desc`).catch(() => [])
      : [];

    // Partner dashboard uses the same active subscription source of truth as customer access.
    // This prevents successful referral trials appearing as "incomplete" when Stripe event ordering
    // creates access correctly but leaves the referral row stale.
    const recentSubscriptions = await supabaseRequest('btc_paid_subscriptions?select=*&order=updated_at.desc&limit=500').catch(() => []);
    const maps = subscriptionMap(recentSubscriptions);
    const directReferrals = enrichReferrals(rawDirectReferrals, maps);
    const overrideReferrals = enrichReferrals(rawOverrideReferrals, maps);

    const activeDirect = directReferrals.filter(r => statusIsActive(r.status));
    const trialingDirect = directReferrals.filter(r => statusIsTrialing(r.status));
    const cancelledDirect = directReferrals.filter(r => statusIsCancelled(r.status));
    const activeOverride = overrideReferrals.filter(r => statusIsActive(r.status));
    const trialingOverride = overrideReferrals.filter(r => statusIsTrialing(r.status));

    const directRecurring = activeDirect.reduce((sum, r) => sum + moneyAmount(r, 'commission_rate'), 0);
    const overrideRecurring = activeOverride.reduce((sum, r) => sum + moneyAmount(r, 'override_commission_rate'), 0);
    const origin = siteUrl(event);
    const partnerCode = encodeURIComponent(partner.referral_code);

    return json(200, {
      partner,
      can_recruit_partners: canRecruitPartners,
      referral_link: `${origin}/?ref=${partnerCode}`,
      partner_recruitment_link: canRecruitPartners ? `${origin}/partners.html?partner=${partnerCode}` : null,
      stats: {
        total_signups: directReferrals.length,
        trialing_customers: trialingDirect.length,
        active_customers: activeDirect.length,
        cancelled_customers: cancelledDirect.length,
        commission_rate: Number(partner.commission_rate || 0.30),
        direct_recurring_balance_gbp: Number(directRecurring.toFixed(2)),
        override_recurring_balance_gbp: canRecruitPartners ? Number(overrideRecurring.toFixed(2)) : 0,
        recurring_balance_gbp: Number((directRecurring + (canRecruitPartners ? overrideRecurring : 0)).toFixed(2)),
        sub_partners: canRecruitPartners ? subPartners.length : 0,
        sub_partner_active_customers: canRecruitPartners ? activeOverride.length : 0,
        sub_partner_trialing_customers: canRecruitPartners ? trialingOverride.length : 0,
        override_rate: canRecruitPartners ? 0.05 : 0,
      },
      referrals: directReferrals.slice(0, 50),
      override_referrals: canRecruitPartners ? overrideReferrals.slice(0, 50) : [],
      sub_partners: canRecruitPartners ? subPartners.slice(0, 50) : [],
    });
  } catch (err) {
    return json(500, { error: err.message || 'Partner dashboard failed.' });
  }
};
