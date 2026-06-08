const { json, supabaseRequest, verifyUserFromBearer, activeAccessForEmail, validPreview, verifyAdminToken } = require('./_shared');

async function isAllowed(event) {
  const adminToken = event.headers['x-admin-token'] || '';
  if (adminToken && verifyAdminToken(adminToken)) {
    return { ok: true, type: 'admin', email: 'admin' };
  }
  const previewToken = event.headers['x-preview-token'] || '';
  if (previewToken) {
    const preview = await validPreview(previewToken);
    if (preview) return { ok: true, type: 'preview', email: preview.email };
  }
  const user = await verifyUserFromBearer(event.headers.authorization || '');
  if (user?.email) {
    const sub = await activeAccessForEmail(user.email);
    if (sub) return { ok: true, type: 'subscriber', email: user.email };
    return { ok: false, message: 'Your subscription is not active. Start the 7 Day Trial for £1 to unlock the scanner.' };
  }
  return { ok: false, message: 'Access required. Start the 7 Day Trial for £1 or login with an active account.' };
}

exports.handler = async function (event) {
  try {
    const access = await isAllowed(event);
    if (!access.ok) return json(401, { allowed: false, message: access.message });
    const latestRows = await supabaseRequest('btc_smart_money_scans?select=*&order=created_at.desc&limit=1');
    const latest = Array.isArray(latestRows) ? latestRows[0] : null;
    let zones = [];
    let lockedZones = [];
    if (latest?.id) {
      zones = await supabaseRequest(`btc_smart_money_zones?select=*&scan_id=eq.${encodeURIComponent(latest.id)}&order=type.asc,score.desc&limit=16`);
      lockedZones = await supabaseRequest('btc_smart_money_trading_zones?select=*&order=type.asc').catch(() => []);
    }
    const history = await supabaseRequest('btc_smart_money_scans?select=created_at,verdict,mtf_bias,market_state,institutional_confidence,confidence,price&order=created_at.desc&limit=10');
    const timerHistory = await supabaseRequest('btc_smart_money_scans?select=created_at,m5_bos_level,m5_choch_level&order=created_at.desc&limit=360');
    return json(200, { allowed: true, access_type: access.type, latest, zones, lockedZones, history, timerHistory });
  } catch (err) {
    return json(500, { error: err.message || 'Scanner data failed.' });
  }
};
