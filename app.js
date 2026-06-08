const state = {
  config: null,
  health: null,
  scan: null,
  zones: [],
  lockedZones: [],
  history: [],
  timerHistory: [],
  lastLoaded: null,
  loading: false,
  liquidityOpen: false,
};

const $ = (id) => document.getElementById(id);
const content = $('content');
const errorBox = $('error');

function updateLiveClock() {
  const el = $('liveClock');
  if (!el) return;
  const now = new Date();
  const formatted = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZoneName: 'short',
  }).format(now);
  el.textContent = formatted;
}
updateLiveClock();
setInterval(updateLiveClock, 1000);

function fmt(n, d = 2) {
  if (n === null || n === undefined || n === '') return '—';
  const x = Number(n);
  return Number.isFinite(x) ? x.toLocaleString(undefined, { maximumFractionDigits: d }) : '—';
}
function money(n) {
  if (n === null || n === undefined || n === '') return '—';
  const x = Number(n);
  return Number.isFinite(x) ? `$${fmt(x, 2)}` : '—';
}
function score(n) { return Number.isFinite(Number(n)) ? `${Math.round(Number(n))}/100` : '—'; }
function pct(n) { return `${Math.round(Number(n) || 0)}%`; }
function dt(v) { if (!v) return '—'; try { return new Date(v).toLocaleString(); } catch { return '—'; } }
function compactDurationSince(v) {
  if (!v) return '—';
  try {
    const then = new Date(v);
    const now = new Date();
    const diffMs = now - then;
    if (!Number.isFinite(diffMs)) return '—';
    const mins = Math.max(0, Math.round(diffMs / 60000));
    if (mins <= 0) return 'just now';
    if (mins < 60) return `${mins}m`;
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    if (hrs < 24) return rem ? `${hrs}h ${rem}m` : `${hrs}h`;
    const days = Math.floor(hrs / 24);
    const remHrs = hrs % 24;
    return remHrs ? `${days}d ${remHrs}h` : `${days}d`;
  } catch { return '—'; }
}
function levelStabilityText(changedAt) {
  const compact = compactDurationSince(changedAt);
  if (compact === '—') return 'timing pending';
  if (compact === 'just now') return 'changed just now';
  return `unchanged ${compact}`;
}
function titleCaseDirection(v) {
  const s = String(v || '').toLowerCase();
  if (s.includes('bear')) return 'Bearish';
  if (s.includes('bull')) return 'Bullish';
  return 'Neutral';
}
function sameLevel(a, b, tolerance = 0.02) {
  const x = Number(a);
  const y = Number(b);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  return Math.abs(x - y) <= tolerance;
}
function levelChangedAtFromHistory(currentValue, fieldName, fallbackTime) {
  const rows = Array.isArray(state.timerHistory) ? state.timerHistory : [];
  if (!Number.isFinite(Number(currentValue)) || !rows.length) return fallbackTime || null;
  let changedAt = rows[0]?.created_at || fallbackTime || null;
  for (const row of rows) {
    if (sameLevel(row?.[fieldName], currentValue)) {
      changedAt = row.created_at || changedAt;
    } else {
      break;
    }
  }
  return changedAt;
}
function dist(n) {
  if (n === null || n === undefined || n === '') return '—';
  const x = Number(n);
  return Number.isFinite(x) ? `$${fmt(Math.abs(x), 0)} away` : '—';
}
function esc(v) { return String(v ?? '').replace(/[&<>'"]/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#39;', '"':'&quot;' }[ch])); }
function badgeClass(v) {
  const s = String(v || '').toLowerCase();
  if (s.includes('wait') || s.includes('watch') || s.includes('hunt') || s.includes('neutral') || s.includes('mixed') || s.includes('not ready') || s.includes('context weak') || s.includes('target too close')) return 'warn';
  if (s.includes('bear') || s.includes('sell') || s.includes('supply') || s === 'false') return 'bad';
  if (s.includes('bull') || s.includes('buy') || s.includes('demand') || s === 'true') return 'good';
  return 'neutral';
}
function marketDirection(scan = {}, mtf = {}, execution = {}) {
  const ctx = execution?.context || {};
  const rawBias = String(ctx.mtfBias || mtf.bias || scan.mtf_bias || scan.market_state || '').toLowerCase();
  if (rawBias.includes('bear')) return 'bearish';
  if (rawBias.includes('bull')) return 'bullish';
  const bull = Number(ctx.bullPct ?? mtf.bullPct ?? scan.bull_score ?? 0);
  const bear = Number(ctx.bearPct ?? mtf.bearPct ?? scan.bear_score ?? 0);
  if (bear >= 60 && bear > bull + 10) return 'bearish';
  if (bull >= 60 && bull > bear + 10) return 'bullish';
  const broad = String(scan.raw?.broad_machine_verdict || scan.verdict || '').toLowerCase();
  if (broad.includes('sell') || broad.includes('bear')) return 'bearish';
  if (broad.includes('buy') || broad.includes('bull')) return 'bullish';
  return 'neutral';
}
function confidenceClass(n, direction) {
  const x = Number(n);
  if (!Number.isFinite(x)) return 'neutral';
  const dir = String(direction || '').toLowerCase();
  if (x >= 85) {
    if (dir === 'bearish') return 'bad flash';
    if (dir === 'bullish') return 'good flash';
    return 'warn';
  }
  if (x >= 70) {
    if (dir === 'bearish') return 'bad';
    if (dir === 'bullish') return 'good';
    return 'warn';
  }
  if (x >= 60) return 'warn';
  return 'neutral';
}
function executionTone(execution, verdict) {
  const status = String(execution?.status || '').toLowerCase();
  const direction = String(execution?.direction || '').toLowerCase();
  const s = String(verdict || '').toLowerCase();
  if (status === 'ready' || s.includes('m5 buy ready') || s.includes('m5 sell ready')) {
    if (direction === 'sell' || s.includes('sell')) return 'bad';
    if (direction === 'buy' || s.includes('buy')) return 'good';
    return 'warn';
  }
  if (status === 'watch' || status === 'setup building' || status === 'wait') return 'warn';
  if (s.includes('wait') || s.includes('watch') || s.includes('target too close') || s.includes('pullback') || s.includes('context weak') || s.includes('not ready') || s.includes('break watch') || s.includes('retest watch')) return 'warn';
  return badgeClass(verdict);
}
function cleanTraderMessage(scan, execution, broadVerdict) {
  if (!scan || !Object.keys(scan).length) return 'No scan yet. Once the scheduled Netlify function runs, this board will fill automatically.';
  const ctx = execution?.context || {};
  const bias = String(ctx.mtfBias || scan.mtf_bias || scan.market_state || '').toLowerCase();
  const focus = execution?.nearest_zone_focus;
  const focusLine = focus ? `Closest zone: ${String(focus.type || '').toUpperCase()} ${money(focus.low)} – ${money(focus.high)} (${focus.relation || 'focus'}).` : '';
  const action = execution?.action || 'Wait for the next closed M5 candle.';
  const reason = execution?.reason || '';
  const biasLine = bias ? `Bias: ${bias.toUpperCase()}.` : (broadVerdict && broadVerdict !== '—' ? `Broad read: ${broadVerdict}.` : '');
  return [biasLine, focusLine, action, reason].filter(Boolean).join(' ');
}
function setError(message) {
  if (!message) { errorBox.classList.add('hidden'); errorBox.textContent = ''; return; }
  errorBox.textContent = message;
  errorBox.classList.remove('hidden');
}

async function getJson(url, options = {}) {
  const res = await fetch(url, { cache: 'no-store', ...options });
  const text = await res.text();
  let data = null;
  if (text) { try { data = JSON.parse(text); } catch { data = text; } }
  if (!res.ok) throw new Error(data?.error || data?.message || text || `Request failed: ${res.status}`);
  return data;
}


function queryParam(name) {
  return new URLSearchParams(window.location.search).get(name) || '';
}
function accessHeaders() {
  const headers = {};
  const previewToken = queryParam('preview_token') || sessionStorage.getItem('btc_smm_preview_token') || '';
  const authToken = localStorage.getItem('btc_smm_auth_token') || '';
  const adminToken = localStorage.getItem('btc_smm_admin_token') || '';
  if (adminToken) headers['x-admin-token'] = adminToken;
  if (previewToken && !adminToken) {
    sessionStorage.setItem('btc_smm_preview_token', previewToken);
    headers['x-preview-token'] = previewToken;
  }
  if (authToken && !adminToken) headers.Authorization = `Bearer ${authToken}`;
  return headers;
}
function setLogoutVisible(visible) {
  const btn = document.getElementById('scannerLogoutBtn');
  if (!btn) return;
  btn.hidden = !visible;
  btn.style.display = visible ? '' : 'none';
}
function showLocked(message) {
  const msg = message || 'Your access is not active. Start the 7 Day Trial for £1 or login with an active account.';
  setLogoutVisible(false);
  setError('');
  content.innerHTML = `<section class="card lockedAccess"><h2>Scanner Locked</h2><p class="muted">${esc(msg)}</p><div class="actionRow"><a class="btn primary" href="trial.html">Start 7 Day Trial</a><a class="btn secondary" href="login.html">Login</a></div></section>`;
}
async function supabaseRest(path) {
  const { supabaseUrl, supabaseAnonKey } = state.config || {};
  if (!supabaseUrl || !supabaseAnonKey) throw new Error('Missing Supabase dashboard config. Check VITE_SUPABASE_URL/SUPABASE_URL and VITE_SUPABASE_ANON_KEY/SUPABASE_ANON_KEY in Netlify.');
  const url = `${supabaseUrl.replace(/\/$/, '')}/rest/v1/${path}`;
  const res = await fetch(url, {
    cache: 'no-store',
    headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${supabaseAnonKey}`, 'Content-Type': 'application/json' },
  });
  const text = await res.text();
  let data = null;
  if (text) { try { data = JSON.parse(text); } catch { data = text; } }
  if (!res.ok) throw new Error(data?.message || data?.error || text || `Supabase request failed ${res.status}`);
  return data;
}

function metric(label, value, tone = 'neutral') {
  return `<div class="card metric"><div class="metricIcon ${tone}">●</div><span>${esc(label)}</span><h3 class="${tone}">${esc(value)}</h3></div>`;
}
function ethVisualFromScan(scan, btcBias) {
  const saved = scan?.raw?.eth_visual || null;
  if (saved && typeof saved === 'object') return saved;
  const bb = String(btcBias || 'neutral').toLowerCase();
  return {
    visual_only: true,
    status: 'ETH SCAN PENDING',
    message: 'Press Run Scan once to refresh ETH confirmation',
    tone: 'neutral',
    eth_direction: 'unknown',
    btc_bias: bb,
    subtitle: 'ETH/USD confirmation',
  };
}
function ethVisualCard(visual) {
  const tone = ['good', 'bad', 'warn', 'neutral'].includes(String(visual?.tone || '')) ? visual.tone : 'neutral';
  const status = visual?.status || 'WAITING';
  const message = visual?.message || 'Press Run Scan once to refresh ETH confirmation';
  const subtitle = visual?.subtitle || 'ETH/USD confirmation';
  return `<div class="card dxyCard ethCard ${tone}">
    <div class="cardHead dxyHead">
      <span>Ξ</span>
      <div class="dxyTitleWrap"><span>ETH Confirmation</span><small>${esc(subtitle)}</small></div>
    </div>
    <h3 class="${tone}">${esc(status)}</h3>
    <p>${esc(message)}</p>
    <small class="dxyFoot">Visual confirmation only</small>
  </div>`;
}
function bar(label, value, tone) {
  const v = Math.max(0, Math.min(100, Number(value) || 0));
  return `<div><div class="barLabel"><span>${esc(label)}</span><b>${Math.round(v)}%</b></div><div class="barTrack"><div class="barFill ${tone}" style="width:${v}%"></div></div></div>`;
}
function zoneCard(z, index) {
  const tone = z.type === 'demand' ? 'good' : 'bad';
  const inactive = z.status !== 'active' ? ' zoneMuted' : '';
  return `<article class="zone${inactive}">
    <div class="zoneTop"><span class="${tone}">#${index + 1} ${esc(String(z.type || '').toUpperCase())}</span><b class="${tone}">${score(z.score)}</b></div>
    <div class="priceRange">${money(z.low)} — ${money(z.high)}</div>
    <p>${esc(z.reason || '')}</p>
    <div class="chips">
      <small>${esc(z.reactions || 0)} reaction(s)</small>
      <small>${esc(z.successful_reactions || 0)} proven</small>
      <small>${esc(z.timeframe || '—')}</small>
      <small class="${badgeClass(z.status)}">${esc(z.status || 'active')}</small>
    </div>
  </article>`;
}

function tradingZoneCard(z, label) {
  const tone = z?.type === 'demand' ? 'good' : 'bad';
  if (!z) {
    return `<article class="tradingZone empty"><span>${esc(label)}</span><h3>Not locked yet</h3><p>Run the new schema and let the next server scan lock this zone.</p></article>`;
  }
  const broken = String(z.status || '').toLowerCase().includes('broken') || String(z.lock_status || '').toLowerCase().includes('broken');
  return `<article class="tradingZone ${tone} ${broken ? 'broken' : ''}">
    <div class="zoneTop"><span>${esc(label)}</span><b class="${broken ? 'warn' : tone}">${esc(broken ? 'BROKEN' : 'LOCKED')}</b></div>
    <div class="priceRange">${money(z.low)} — ${money(z.high)}</div>
    <div class="chips">
      <small>${esc(z.timeframe || '—')}</small>
      <small>${score(z.score)}</small>
      <small>locked ${dt(z.locked_at)}</small>
    </div>
    <p>${esc(z.lock_reason || 'Trader-facing plotting zone. Keep this on TradingView until it breaks or the machine replaces it.')}</p>
  </article>`;
}

function tfBox(row) {
  return `<div class="tfBox">
    <div class="tfTop"><b>${esc(row.timeframe)}</b><span class="${badgeClass(row.bias)}">${esc(row.bias)}</span></div>
    <div class="tfScore">${score(row.confidence)}</div>
    <p>${esc(row.reason || 'mixed conditions')}</p>
    <small>${esc(row.event || 'no structure break')} · ${esc(row.sweep || 'no sweep')}</small><small class="closedNote">Closed candle: ${esc(row.latest_closed_candle ? new Date(row.latest_closed_candle).toLocaleTimeString() : '—')}</small>
  </div>`;
}
function level(label, value) { return `<div><span>${esc(label)}</span><b>${value}</b></div>`; }
function levelWithMeta(label, value, meta = '', tone = 'neutral') {
  const metaHtml = meta ? `<small class="levelMeta ${tone}">${esc(meta)}</small>` : '';
  return `<div><span>${esc(label)}</span><b class="${tone}">${value}${metaHtml}</b></div>`;
}
function structureDirection(structure = {}, fallback = 'neutral') {
  const rawStructure = String(structure?.structure || '').toLowerCase();
  const event = String(structure?.event || '').toLowerCase();
  if (event.includes('bullish bos')) return 'bullish';
  if (event.includes('bearish bos')) return 'bearish';
  if (rawStructure.includes('bullish')) return 'bullish';
  if (rawStructure.includes('bearish')) return 'bearish';
  const fb = String(fallback || '').toLowerCase();
  if (fb.includes('bull')) return 'bullish';
  if (fb.includes('bear')) return 'bearish';
  return 'neutral';
}
function oppositeDirection(direction) {
  if (direction === 'bullish') return 'bearish';
  if (direction === 'bearish') return 'bullish';
  return 'neutral';
}
function structureRead(structure = {}, fallback = 'neutral') {
  const rawStructure = String(structure?.structure || '').toLowerCase();
  const event = String(structure?.event || '').toLowerCase();
  const dir = structureDirection(structure, fallback);
  if (event.includes('bullish choch')) return 'Bearish trend weakening';
  if (event.includes('bearish choch')) return 'Bullish trend weakening';
  if (event.includes('bullish bos')) return 'Bullish trend confirmed';
  if (event.includes('bearish bos')) return 'Bearish trend confirmed';
  if (dir === 'bullish' || rawStructure.includes('bullish')) return 'Bullish trend active';
  if (dir === 'bearish' || rawStructure.includes('bearish')) return 'Bearish trend active';
  return 'Structure rebuilding';
}
function structureTone(textOrDirection = '') {
  const s = String(textOrDirection || '').toLowerCase();
  if (s.includes('weakening') || s.includes('rebuilding') || s.includes('warning')) return 'warn';
  if (s.includes('bearish') || s === 'bearish') return 'bad';
  if (s.includes('bullish') || s === 'bullish') return 'good';
  return 'neutral';
}

function numeric(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function addLiquidityPool(pools, { label, price, side, strength = 50, source = 'structure', reason = '', timeframe = '', zone = null }) {
  const p = numeric(price);
  if (p === null) return;
  pools.push({ label, price: p, side, strength, source, reason, timeframe, zone });
}
function liquiditySideLabel(side) {
  return side === 'above' ? 'buy-side liquidity above' : side === 'below' ? 'sell-side liquidity below' : 'liquidity';
}
function proximityTone(distance, pool) {
  const d = Number(distance);
  const strength = Number(pool?.strength || 0);
  if (!Number.isFinite(d)) return 'neutral';
  if (d <= 3 && strength >= 75) return 'bad flash';
  if (d <= 5 && strength >= 65) return 'warn flashSoft';
  if (d <= 8) return 'warn';
  return 'neutral';
}
function collectLiquidityPools(scan, zones, lockedZones, price) {
  const pools = [];
  const analyses = Array.isArray(scan.raw?.analyses) ? scan.raw.analyses : [];
  const targets = scan.smart_money_targets || {};
  addLiquidityPool(pools, { label: 'Previous Day High', price: scan.pdh, side: 'above', strength: 88, source: 'PDH', reason: 'Major buy-side liquidity above yesterday high.' });
  addLiquidityPool(pools, { label: 'Previous Day Low', price: scan.pdl, side: 'below', strength: 88, source: 'PDL', reason: 'Major sell-side liquidity below yesterday low.' });
  addLiquidityPool(pools, { label: 'Nearest Buy-Side Liquidity', price: scan.buy_side_liquidity, side: 'above', strength: 76, source: 'nearest pool', reason: 'Nearest detected upside stop pool from the scanner.' });
  addLiquidityPool(pools, { label: 'Nearest Sell-Side Liquidity', price: scan.sell_side_liquidity, side: 'below', strength: 76, source: 'nearest pool', reason: 'Nearest detected downside stop pool from the scanner.' });

  for (const t of Array.isArray(targets.upside) ? targets.upside : []) {
    addLiquidityPool(pools, { label: t.objective || `${t.timeframe || ''} Buy-Side`, price: t.price, side: 'above', strength: t.source === 'zone' ? 70 : 62 + Math.min(18, Number(t.touches || 1) * 5), source: t.source || 'target', reason: `Upside objective detected by ${t.timeframe || 'machine'} liquidity engine.`, timeframe: t.timeframe || '' });
  }
  for (const t of Array.isArray(targets.downside) ? targets.downside : []) {
    addLiquidityPool(pools, { label: t.objective || `${t.timeframe || ''} Sell-Side`, price: t.price, side: 'below', strength: t.source === 'zone' ? 70 : 62 + Math.min(18, Number(t.touches || 1) * 5), source: t.source || 'target', reason: `Downside objective detected by ${t.timeframe || 'machine'} liquidity engine.`, timeframe: t.timeframe || '' });
  }

  for (const a of analyses) {
    const tf = a.timeframe || '';
    if (a.liquidity?.buySide) addLiquidityPool(pools, { label: `${tf} ${a.liquidity.buySide.type || 'buy-side'}`, price: a.liquidity.buySide.price, side: 'above', strength: 60 + Math.min(25, Number(a.liquidity.buySide.touches || 1) * 7), source: a.liquidity.buySide.type || 'swing/equal high', timeframe: tf, reason: `${tf} buy-side liquidity: stops likely resting above this high.` });
    if (a.liquidity?.sellSide) addLiquidityPool(pools, { label: `${tf} ${a.liquidity.sellSide.type || 'sell-side'}`, price: a.liquidity.sellSide.price, side: 'below', strength: 60 + Math.min(25, Number(a.liquidity.sellSide.touches || 1) * 7), source: a.liquidity.sellSide.type || 'swing/equal low', timeframe: tf, reason: `${tf} sell-side liquidity: stops likely resting below this low.` });
  }

  for (const z of [...(zones || []), ...(lockedZones || [])]) {
    if (!z || String(z.status || z.lock_status || 'active').toLowerCase().includes('broken')) continue;
    const scoreBoost = Math.min(18, Math.max(0, Number(z.score || 50) - 50) / 2);
    if (z.type === 'demand') addLiquidityPool(pools, { label: `${z.timeframe || 'M5'} Liquidity Below Demand`, price: z.low, side: 'below', strength: 70 + scoreBoost, source: 'below demand', reason: 'Buyer stops normally sit below obvious demand/support.', timeframe: z.timeframe || '', zone: z });
    if (z.type === 'supply') addLiquidityPool(pools, { label: `${z.timeframe || 'M5'} Liquidity Above Supply`, price: z.high, side: 'above', strength: 70 + scoreBoost, source: 'above supply', reason: 'Seller stops normally sit above obvious supply/resistance.', timeframe: z.timeframe || '', zone: z });
  }

  const seen = new Set();
  return pools
    .filter(x => x.side === 'above' ? x.price > price : x.price < price)
    .map(x => ({ ...x, distance: Math.abs(x.price - price) }))
    .sort((a, b) => a.distance - b.distance || b.strength - a.strength)
    .filter(x => {
      const key = `${x.side}:${Math.round(x.price * 10) / 10}:${x.label}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}
function liquidityScenario(scan, pool, direction, confidence) {
  if (!pool) return { title: 'No meaningful liquidity pool close enough', continuation: 0, rejection: 0, tone: 'neutral', text: 'The machine has no strong nearby liquidity level to judge from the latest scan.' };
  const dir = String(direction || 'neutral');
  const conf = Number(confidence || 0);
  const nearBoost = pool.distance <= 3 ? 12 : pool.distance <= 5 ? 8 : pool.distance <= 8 ? 4 : 0;
  const strengthBoost = Math.max(0, Math.min(15, (Number(pool.strength || 50) - 60) / 2));
  const sameDirection = (pool.side === 'above' && dir === 'bullish') || (pool.side === 'below' && dir === 'bearish');
  const oppositeDirection = (pool.side === 'above' && dir === 'bearish') || (pool.side === 'below' && dir === 'bullish');
  let continuation = 50;
  if (sameDirection) continuation += Math.min(28, (conf - 50) * 0.55) + nearBoost + strengthBoost;
  if (oppositeDirection) continuation -= Math.min(28, (conf - 50) * 0.50) + Math.max(0, strengthBoost - 3);
  if (dir === 'neutral') continuation += (pool.distance <= 5 ? -4 : 0);
  continuation = Math.max(15, Math.min(85, Math.round(continuation)));
  const rejection = 100 - continuation;
  const favoursContinuation = continuation > rejection + 8;
  const favoursRejection = rejection > continuation + 8;
  let title = 'Balanced: wait for confirmation';
  let tone = 'warn';
  if (favoursContinuation) { title = 'Continuation favoured'; tone = dir === 'bearish' ? 'bad' : 'good'; }
  if (favoursRejection) { title = 'Sweep/rejection favoured'; tone = 'warn'; }
  const text = favoursContinuation
    ? `${liquiditySideLabel(pool.side)} is close and institutional pressure is aligned with a push through it. Look for a clean break and hold, not a blind entry into the level.`
    : favoursRejection
      ? `${liquiditySideLabel(pool.side)} is close but institutional pressure is against continuation. Watch for a sweep, rejection candle, then confirmation back away from the pool.`
      : `Liquidity is close, but the confidence/direction mix is not strong enough. Let price show acceptance beyond the level or rejection back inside the range.`;
  return { title, continuation, rejection, tone, text };
}
function liquidityRow(pool, price) {
  const tone = proximityTone(pool.distance, pool);
  return `<article class="liqRow ${tone.includes('flash') ? 'liqFlash' : ''}">
    <div><b>${esc(pool.label)}</b><span>${esc(pool.reason || pool.source || '')}</span></div>
    <div class="liqPrice">${money(pool.price)}</div>
    <div><b class="${tone.replace(' flash','').replace(' flashSoft','')}">${dist(pool.distance)}</b><span>${esc(pool.side === 'above' ? 'Above price' : 'Below price')} · Strength ${score(pool.strength)}</span></div>
  </article>`;
}
function liquidityPanelHtml(scan, zones, lockedZones, direction, confidence) {
  const price = numeric(scan.raw?.live_reference_price ?? scan.raw?.decision_price ?? scan.price);
  if (price === null) return '<section class="card wideCard liquidityCard"><h2>🔍 BTC Liquidity Check</h2><p class="muted">No price available yet. Run a server scan first.</p></section>';
  const pools = collectLiquidityPools(scan, zones, lockedZones, price);
  const above = pools.filter(p => p.side === 'above').slice(0, 6);
  const below = pools.filter(p => p.side === 'below').slice(0, 6);
  const meaningful = pools.find(p => p.distance <= 5 && Number(p.strength || 0) >= 65) || pools[0] || null;
  const scenario = liquidityScenario(scan, meaningful, direction, confidence);
  const alertTone = meaningful ? proximityTone(meaningful.distance, meaningful) : 'neutral';
  return `<section class="card wideCard liquidityCard ${alertTone.includes('flash') ? 'liquidityAlert' : ''}">
    <div class="sectionHead">
      <h2>🔍 BTC Liquidity Check</h2>
      <span class="balancePill ${alertTone.replace(' flash','').replace(' flashSoft','')}">${meaningful ? `${esc(meaningful.label)} · ${dist(meaningful.distance)}` : 'No pool found'}</span>
    </div>
    <div class="liquidityDecision">
      <div>
        <span>Current price</span>
        <b>${money(price)}</b>
      </div>
      <div>
        <span>Institutional pressure</span>
        <b class="${confidenceClass(confidence, direction)}">${esc(String(direction || 'neutral').toUpperCase())} ${score(confidence)}</b>
      </div>
      <div>
        <span>Opinion</span>
        <b class="${scenario.tone}">${esc(scenario.title)}</b>
      </div>
      <div>
        <span>Scenario ranking</span>
        <b>${scenario.continuation}% continuation / ${scenario.rejection}% rejection</b>
      </div>
    </div>
    <p class="liquidityOpinion">${esc(scenario.text)}</p>
    <div class="liquiditySplit">
      <div><h3 class="bad">Buy-side liquidity above</h3>${above.length ? above.map(p => liquidityRow(p, price)).join('') : '<p class="muted emptyNote">No clear upside liquidity detected above price.</p>'}</div>
      <div><h3 class="good">Sell-side liquidity below</h3>${below.length ? below.map(p => liquidityRow(p, price)).join('') : '<p class="muted emptyNote">No clear downside liquidity detected below price.</p>'}</div>
    </div>
  </section>`;
}
function bindRenderButtons() {
  const liqBtn = $('liquidityCheck');
  if (liqBtn) liqBtn.addEventListener('click', () => { state.liquidityOpen = !state.liquidityOpen; render(); });
}

function render() {
  const scan = state.scan || {};
  const zones = state.zones || [];
  const lockedZones = state.lockedZones || [];
  const lockedDemand = lockedZones.find(z => z.type === 'demand') || scan.raw?.locked_trading_zones?.demand || null;
  const lockedSupply = lockedZones.find(z => z.type === 'supply') || scan.raw?.locked_trading_zones?.supply || null;
  const mtf = scan.timeframe_agreement || {};
  const rows = Array.isArray(mtf.rows) ? mtf.rows : [];
  const targets = scan.smart_money_targets || {};
  const primaryTarget = targets.primary || null;
  const sweep = scan.liquidity_sweep || null;
  const demandZones = zones.filter(z => z.type === 'demand').sort((a, b) => Number(b.score || 0) - Number(a.score || 0));
  const supplyZones = zones.filter(z => z.type === 'supply').sort((a, b) => Number(b.score || 0) - Number(a.score || 0));
  const activeDemand = demandZones.filter(z => z.status === 'active');
  const activeSupply = supplyZones.filter(z => z.status === 'active');
  const bestDemand = activeDemand[0] || demandZones[0];
  const bestSupply = activeSupply[0] || supplyZones[0];
  const execution = scan.raw?.execution_setup || {};
  const focusZone = execution.nearest_zone_focus || null;
  const focusText = focusZone ? `${String(focusZone.type || '').toUpperCase()} ${money(focusZone.low)} – ${money(focusZone.high)} / ${focusZone.relation || 'focus'}` : '—';
  const broadVerdict = scan.raw?.broad_machine_verdict || scan.market_state || '—';
  const verdict = scan.verdict || execution.verdict || 'NO DATA YET';
  const decisionPrice = scan.raw?.decision_price ?? scan.price;
  const liveReferencePrice = scan.raw?.live_reference_price ?? null;
  const confidenceValue = scan.institutional_confidence ?? scan.confidence;
  const directionalBias = marketDirection(scan, mtf, execution);
  const confidenceTone = confidenceClass(confidenceValue, directionalBias);
  const setupTone = executionTone(execution, verdict);
  const ethVisual = ethVisualFromScan(scan, directionalBias);
  const analyses = Array.isArray(scan.raw?.analyses) ? scan.raw.analyses : [];
  const m5Analysis = analyses.find(a => a.timeframe === 'M5') || {};
  const m5Structure = scan.raw?.m5_structure_info || m5Analysis.structure || {};
  const bosChangedAt = levelChangedAtFromHistory(scan.m5_bos_level, 'm5_bos_level', scan.created_at);
  const chochChangedAt = levelChangedAtFromHistory(scan.m5_choch_level, 'm5_choch_level', scan.created_at);
  const activeStructureDirection = structureDirection(m5Structure, directionalBias);
  const warningDirection = oppositeDirection(activeStructureDirection);
  const bosDirection = activeStructureDirection === 'neutral' ? directionalBias : activeStructureDirection;
  const chochDirection = warningDirection === 'neutral' ? oppositeDirection(directionalBias) : warningDirection;
  const bosTone = structureTone(bosDirection);
  const chochTone = 'warn';
  const structureReadText = structureRead(m5Structure, directionalBias);
  const structureReadTone = structureTone(structureReadText);
  const bosMeta = `${titleCaseDirection(bosDirection)} break level • ${levelStabilityText(bosChangedAt)}`;
  const chochMeta = `${titleCaseDirection(chochDirection)} warning level • ${levelStabilityText(chochChangedAt)}`;

  content.innerHTML = `
    <section class="hero">
      <div class="card verdictCard">
        <div class="cardHead"><span>🎯</span><span>M5 trader verdict</span></div>
        <h2 class="${setupTone}">${esc(verdict)}</h2>
        <p>${esc(cleanTraderMessage(scan, execution, broadVerdict))}</p>
      </div>
      ${metric('Institutional confidence', score(confidenceValue), confidenceTone)}
      ${metric('M5 decision price', money(decisionPrice))}
      ${metric('Live reference', liveReferencePrice != null ? money(liveReferencePrice) : '—')}
      ${metric('Invalidation', money(scan.invalidation_level))}
      ${ethVisualCard(ethVisual)}
    </section>

    <section class="card wideCard traderCard">
      <div class="sectionHead"><h2>🧭 M5 Entry Instruction</h2><span class="balancePill ${setupTone}">${esc(execution.status || 'waiting')}</span></div>
      <div class="traderGrid">
        <div><span>What to do now</span><b class="${setupTone}">${esc(execution.action || 'Wait for the next scan / M5 candle close.')}</b></div>
        <div><span>Price location</span><b>${esc(execution.price_location || '—')}</b></div>
        <div><span>Nearest zone focus</span><b>${esc(focusText)}</b></div>
        <div><span>Target room</span><b>${execution.target_distance != null ? `${money(execution.target_distance)} / needs ${money(execution.target_room_required)}` : '—'}</b></div>
        <div><span>M1 role</span><b>${esc(execution.m1_role || 'Sniper only')}</b></div>
      </div>
    </section>


    <section class="card wideCard lockedTraderZones">
      <div class="sectionHead">
        <h2>📌 M5 Trading Zones To Plot</h2>
        <span class="balancePill">Locked until broken</span>
      </div>
      <div class="lockedZoneGrid">
        ${tradingZoneCard(lockedSupply, 'SELL ZONE / SUPPLY')}
        ${tradingZoneCard(lockedDemand, 'BUY ZONE / DEMAND')}
      </div>
    </section>

    <section class="card wideCard liquidityControlCard">
      <div class="sectionHead">
        <div>
          <h2>🔍 BTC Liquidity Radar</h2>
        </div>
        <button id="liquidityCheck" class="liquidityButton">${state.liquidityOpen ? 'Hide liquidity check' : 'Check liquidity'}</button>
      </div>
    </section>
    ${state.liquidityOpen ? liquidityPanelHtml(scan, zones, lockedZones, directionalBias, confidenceValue) : ''}

    <section class="grid three">
      <div class="card targetCard">
        <h2>🎯 Smart Money Target</h2>
        <div class="targetPrice">${money(primaryTarget?.price || scan.target_level)}</div>
        <p>${esc(primaryTarget?.reason || scan.target_reason || 'No clear target yet. The machine needs a fresh scan with liquidity data.')}</p>
        <div class="chips"><small>${esc(primaryTarget?.objective || 'objective pending')}</small><small>${esc(primaryTarget?.target_mode || 'target pending')}</small><small>${dist(primaryTarget?.distance)}</small></div>
      </div>
      <div class="card">
        <h2>📡 Latest Sweep</h2>
        ${sweep ? `<div class="bigLabel ${badgeClass(sweep.direction)}">${esc(sweep.type)}</div><div class="levels compact">
          ${level('Timeframe', esc(sweep.timeframe))}
          ${level('Swept level', money(sweep.swept_level))}
          ${level('Direction', `<span class="${badgeClass(sweep.direction)}">${esc(sweep.direction)}</span>`)}
          ${level('Strength', score(sweep.strength))}
        </div>` : '<p class="muted">No recent liquidity sweep detected.</p>'}
      </div>
      <div class="card">
        <h2>📊 Agreement</h2>
        <div class="agreementBars">
          ${bar('Bull', mtf.bullPct || scan.bull_score || 0, 'good')}
          ${bar('Bear', mtf.bearPct || scan.bear_score || 0, 'bad')}
          ${bar('Neutral', mtf.neutralPct || 0, 'warn')}
        </div>
        <p class="muted">Weighted toward H1/H4 so one noisy M1 candle does not overrule real control.</p>
      </div>
    </section>

    <section class="card wideCard">
      <h2>⚡ Multi-Timeframe Agreement</h2>
      <div class="tfGrid">${rows.length ? rows.map(tfBox).join('') : '<p class="muted">No timeframe rows logged yet. Run the V2.2 schema and let the scheduled scan fire.</p>'}</div>
    </section>

    <section class="grid two">
      <div class="card">
        <div class="sectionHead"><h2>▰ Live Smart Money Zone Book</h2><span class="balancePill">Dynamic list · Demand ${demandZones.length} · Supply ${supplyZones.length}</span></div>
        <div class="zoneSplit">
          <div><div class="splitTitle good">▲ Demand zones</div>${demandZones.length ? demandZones.map(zoneCard).join('') : '<p class="muted emptyNote">No demand zones logged on this scan.</p>'}</div>
          <div><div class="splitTitle bad">▼ Supply zones</div>${supplyZones.length ? supplyZones.map(zoneCard).join('') : '<p class="muted emptyNote">No supply zones logged on this scan. If BTC is above all recent swing highs, the machine targets buy-side liquidity rather than inventing fake supply.</p>'}</div>
        </div>
      </div>
      <div class="card">
        <h2>⚡ Structure & Liquidity</h2>
        <div class="levels">
          ${level('Locked buy zone', lockedDemand ? `${money(lockedDemand.low)}–${money(lockedDemand.high)}` : '—')}
          ${level('Locked sell zone', lockedSupply ? `${money(lockedSupply.low)}–${money(lockedSupply.high)}` : '—')}
          ${level('Best active demand', activeDemand[0] ? `${money(activeDemand[0].low)}–${money(activeDemand[0].high)}` : bestDemand ? `No active · ${money(bestDemand.low)}–${money(bestDemand.high)}` : '—')}
          ${level('Best active supply', activeSupply[0] ? `${money(activeSupply[0].low)}–${money(activeSupply[0].high)}` : bestSupply ? `No active · ${money(bestSupply.low)}–${money(bestSupply.high)}` : '—')}
          ${levelWithMeta('M5 BOS Confirmation', money(scan.m5_bos_level), bosMeta, bosTone)}
          ${levelWithMeta('M5 CHoCH Warning', money(scan.m5_choch_level), chochMeta, chochTone)}
          ${levelWithMeta('M5 Structure Read', esc(structureReadText), '', structureReadTone)}
          ${level('Previous day high', money(scan.pdh))}
          ${level('Previous day low', money(scan.pdl))}
          ${level('Nearest buy-side liquidity', money(scan.buy_side_liquidity))}
          ${level('Nearest sell-side liquidity', money(scan.sell_side_liquidity))}
        </div>
      </div>
    </section>

    <section class="card">
      <h2>📜 Recent Scan History</h2>
      <table><thead><tr><th>Time</th><th>Verdict</th><th>Bias</th><th>Confidence</th><th>Price</th></tr></thead><tbody>
        ${state.history.length ? state.history.map(r => `<tr><td>${dt(r.created_at)}</td><td class="${badgeClass(r.verdict)}">${esc(r.verdict)}</td><td>${esc(r.mtf_bias || r.market_state || '—')}</td><td>${score(r.institutional_confidence ?? r.confidence)}</td><td>${money(r.price)}</td></tr>`).join('') : '<tr><td colspan="5" class="muted">No history yet.</td></tr>'}
      </tbody></table>
    </section>
  `;
  bindRenderButtons();
}


function logoutScannerSession() {
  localStorage.removeItem('btc_smm_auth_token');
  localStorage.removeItem('btc_smm_admin_token');
  sessionStorage.removeItem('btc_smm_preview_token');
  window.location.href = 'index.html?logout=1';
}
const scannerLogoutBtn = document.getElementById('scannerLogoutBtn');
if (scannerLogoutBtn) scannerLogoutBtn.addEventListener('click', logoutScannerSession);

async function loadConfig() {
  state.config = await getJson('/.netlify/functions/config');
}

async function loadData() {
  setError('');
  const headers = accessHeaders();
  const payload = await getJson('/.netlify/functions/scanner-data', { headers });
  if (!payload || payload.allowed === false) {
    showLocked(payload?.message);
    return;
  }
  setLogoutVisible(true);
  state.scan = payload.latest || null;
  state.zones = payload.zones || [];
  state.lockedZones = payload.lockedZones || [];
  state.history = payload.history || [];
  state.timerHistory = payload.timerHistory || [];
  state.lastLoaded = new Date();
  render();
}

loadData().catch(e => {
  const message = e.message || '';
  if (/access|subscription|preview|locked|unauthor/i.test(message)) {
    showLocked(message);
  } else {
    setLogoutVisible(false);
    setError(message);
    content.innerHTML = '<section class="card"><h2>Dashboard not connected yet</h2><p class="muted">Check environment variables, run the Supabase schema, then trigger a scan.</p></section>';
  }
});
setInterval(() => loadData().catch(e => setError(e.message)), 30000);
