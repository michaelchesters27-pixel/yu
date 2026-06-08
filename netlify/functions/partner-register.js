const { json, verifyUserFromBearer, supabaseRequest, upsert } = require('./_shared');

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/@.*/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'partner';
}

function autoApproved(email) {
  const list = String(process.env.PARTNER_AUTO_APPROVE_EMAILS || '')
    .split(',')
    .map(x => x.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(String(email || '').toLowerCase());
}

function isLeadPartner(partner) {
  const role = String(partner?.partner_role || '').toLowerCase();
  return role === 'lead' || role === 'senior_partner';
}

async function approvedPartnerByCode(code) {
  const referralCode = String(code || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 64);
  if (!referralCode) return null;
  const rows = await supabaseRequest(`btc_paid_partners?select=*&referral_code=eq.${encodeURIComponent(referralCode)}&status=eq.approved&limit=1`).catch(() => []);
  const partner = Array.isArray(rows) ? rows[0] : null;
  // V9: only lead partners can recruit other partners. This deliberately stops the
  // programme becoming an endless chain. Sales partners can refer customers only.
  return isLeadPartner(partner) ? partner : null;
}

exports.handler = async function (event) {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  try {
    const user = await verifyUserFromBearer(event.headers.authorization || '');
    if (!user?.email) return json(401, { error: 'Partner login required.' });

    const body = JSON.parse(event.body || '{}');
    const email = user.email.toLowerCase();
    const displayName = String(body.display_name || body.name || email.split('@')[0]).trim().slice(0, 120);
    const platform = String(body.platform || '').trim().slice(0, 240);
    const recruiterCode = String(body.recruited_by_code || body.partner_code || body.parent_referral_code || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 64);
    const parentPartner = await approvedPartnerByCode(recruiterCode);

    // If a partner invite code is present but it does not belong to an approved lead partner,
    // reject it instead of silently creating another tier underneath a sales partner.
    if (recruiterCode && !parentPartner) {
      return json(400, { error: 'This partner invitation is not active for partner recruitment.' });
    }

    const existing = await supabaseRequest(`btc_paid_partners?select=*&email=eq.${encodeURIComponent(email)}&limit=1`).catch(() => []);
    if (Array.isArray(existing) && existing.length) {
      const partner = existing[0];
      const patch = { display_name: displayName, platform, updated_at: new Date().toISOString() };
      // Only attach an upline lead partner if this account does not already have one.
      if (!partner.parent_partner_id && parentPartner && parentPartner.email !== email) {
        patch.parent_partner_id = parentPartner.id;
        patch.commission_rate = 0.25;
        patch.partner_role = 'sales_partner';
      }
      await supabaseRequest(`btc_paid_partners?email=eq.${encodeURIComponent(email)}`, {
        method: 'PATCH',
        body: patch,
        headers: { Prefer: 'return=minimal' },
      });
      return json(200, { partner: { ...partner, ...patch } });
    }

    const base = slugify(body.referral_code || displayName || email);
    const referralCode = `${base}-${Math.random().toString(36).slice(2, 6)}`;
    const status = autoApproved(email) ? 'approved' : 'pending';
    const hasUpline = Boolean(parentPartner && parentPartner.email !== email);

    const rows = await upsert('btc_paid_partners', [{
      email,
      display_name: displayName,
      platform,
      referral_code: referralCode,
      status,
      parent_partner_id: hasUpline ? parentPartner.id : null,
      commission_rate: hasUpline ? 0.25 : 0.30,
      partner_role: hasUpline ? 'sales_partner' : 'partner',
      updated_at: new Date().toISOString(),
    }], 'email');

    return json(200, { partner: Array.isArray(rows) ? rows[0] : null });
  } catch (err) {
    return json(500, { error: err.message || 'Partner registration failed.' });
  }
};
