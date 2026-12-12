/**
 * Shared helpers for the /api functions (Vercel, Node runtime).
 * No npm packages: Supabase is reached through its REST endpoints with fetch,
 * Razorpay likewise, and signatures are checked with Node's crypto.
 *
 * Environment variables (set in Vercel, never in the repo):
 *   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
 *   RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET
 *   RAZORPAY_PLAN_MONTHLY, RAZORPAY_PLAN_YEARLY      (plan ids from the Razorpay dashboard)
 *   PRICE_MONTHLY, PRICE_YEARLY                      (shown on the page, e.g. "499")
 *   TRIAL_DAYS                                       (default 14)
 */
const crypto = require('crypto');

const env = name => {
  const v = String(process.env[name] || '').trim().replace(/^["']|["']$/g, '').trim();   // a pasted space or quotes would break ids and keys
  if (!v) throw Object.assign(new Error(`Server is not configured (${name} missing)`), { status: 503 });
  return v;
};

function send(res, status, body, headers) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  Object.entries(headers || {}).forEach(([k, v]) => res.setHeader(k, v));
  res.end(JSON.stringify(body));
}

function fail(res, err) {
  send(res, err.status || 500, { error: err.status ? err.message : 'Something went wrong. Please try again.', ...(err.code ? { code: err.code, limit: err.limit } : {}) });
  if (!err.status) console.error(err);
}

async function readRaw(req) {
  const chunks = [];
  for await (const c of req) chunks.push(typeof c === 'string' ? Buffer.from(c) : c);
  return Buffer.concat(chunks).toString('utf8');
}
async function readJson(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  const raw = await readRaw(req);
  try { return raw ? JSON.parse(raw) : {}; } catch (e) { throw Object.assign(new Error('Bad request'), { status: 400 }); }
}

const bearer = req => {
  const h = req.headers.authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return m ? m[1].trim() : '';
};

/** The signed-in user, verified by Supabase itself. Throws 401 if the token is missing or invalid. */
async function getUser(req) {
  const token = bearer(req);
  if (!token) throw Object.assign(new Error('Please sign in'), { status: 401 });
  const r = await fetch(`${env('SUPABASE_URL')}/auth/v1/user`, {
    headers: { apikey: env('SUPABASE_ANON_KEY'), Authorization: `Bearer ${token}` },
  });
  if (!r.ok) throw Object.assign(new Error('Your session has expired. Please sign in again.'), { status: 401 });
  const u = await r.json();
  if (!u || !u.id) throw Object.assign(new Error('Please sign in'), { status: 401 });
  return { id: u.id, email: u.email || '', sessionId: sessionIdOf(token) };
}

// The sign-in (session) a token belongs to. Read only after Supabase has accepted the token.
function sessionIdOf(token) {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(Buffer.from(part, 'base64').toString('utf8'));
    return typeof claims.session_id === 'string' ? claims.session_id : '';
  } catch (e) { return ''; }
}

// ── profiles table, with the service role (bypasses row-level security) ──
// Supabase's newer secret keys (sb_secret_…) go only in the apikey header; the
// older service_role key is a JWT and is also sent as the bearer token.
const serviceHeaders = () => {
  const k = env('SUPABASE_SERVICE_ROLE_KEY');
  return k.startsWith('sb_') ? { apikey: k } : { apikey: k, Authorization: `Bearer ${k}` };
};
const db = (path, init = {}) => fetch(`${env('SUPABASE_URL')}/rest/v1/${path}`, {
  ...init,
  headers: {
    ...serviceHeaders(),
    'Content-Type': 'application/json',
    Prefer: 'return=representation',
    ...(init.headers || {}),
  },
});

async function getProfile(user) {
  const r = await db(`profiles?user_id=eq.${encodeURIComponent(user.id)}&select=*`);
  if (!r.ok) throw new Error('profiles read failed: ' + r.status);
  const rows = await r.json();
  if (rows[0]) return rows[0];
  // A user created before the sign-up trigger existed: give them their trial now.
  const days = Number(process.env.TRIAL_DAYS || 14);
  const c = await db('profiles?on_conflict=user_id', {
    method: 'POST',
    headers: { Prefer: 'return=representation,resolution=ignore-duplicates' },
    body: JSON.stringify({ user_id: user.id, email: user.email, trial_ends_at: new Date(Date.now() + days * 864e5).toISOString() }),
  });
  if (!c.ok) throw new Error('profiles insert failed: ' + c.status);
  const made = await c.json();
  return made[0] || (await (await db(`profiles?user_id=eq.${encodeURIComponent(user.id)}&select=*`)).json())[0];
}

async function updateProfile(filter, patch) {
  const r = await db(`profiles?${filter}`, { method: 'PATCH', body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() }) });
  if (!r.ok) throw new Error('profiles update failed: ' + r.status);
  return r.json();
}

/**
 * Trial or paid? Paid runs until the end of the period already paid for: while
 * active or authenticated, while a renewal payment is being retried (pending),
 * and after a cancellation (cancelled, completed) until that date. Halted and
 * paused stop access.
 */
function entitlement(p) {
  const now = Date.now();
  const paidUntil = p && p.current_period_end ? Date.parse(p.current_period_end) : 0;
  const paid = !!p && ['active', 'authenticated', 'pending', 'cancelled', 'completed'].includes(p.plan_status) && paidUntil > now;
  const trialUntil = p && p.trial_ends_at ? Date.parse(p.trial_ends_at) : 0;
  const trial = !paid && trialUntil > now;
  return {
    entitled: paid || trial,
    reason: paid ? 'paid' : trial ? 'trial' : 'none',
    plan: p ? p.plan || null : null,
    planStatus: p ? p.plan_status || null : null,
    periodEnd: paidUntil ? new Date(paidUntil).toISOString() : null,
    trialEndsAt: trialUntil ? new Date(trialUntil).toISOString() : null,
  };
}

// ── Browsers signed in at once ───────────────────────────────────────────
// Each sign-in (Supabase session) is a row in public.devices. Monthly and the trial
// allow 1 browser at a time, Yearly 3. When a sign-in goes over the limit, the
// browsers used least recently are signed out (revoked_at set); a revoked sign-in
// gets 409 "signed_out_elsewhere" and the page signs that browser out.
function deviceLimit(ent) {
  if (!ent || !ent.entitled) return 0;                       // nothing to protect
  const n = ent.reason === 'paid' && ent.plan === 'yearly' ? Number(process.env.DEVICES_YEARLY || 3) : Number(process.env.DEVICES_MONTHLY || 1);
  return n > 0 ? n : 1;
}
const signedOutElsewhere = limit => Object.assign(new Error('This account was signed in on another browser, so it was signed out here.'), { status: 409, code: 'signed_out_elsewhere', limit });
const headerOf = (req, name, max) => String((req.headers && req.headers[name]) || '').slice(0, max);
const inList = ids => `(${ids.map(encodeURIComponent).join(',')})`;

/** Full check, on page load (entitlement) and Manage plan: record this browser, sign out the oldest over the limit. */
async function useDevice(req, user, ent) {
  const sid = user.sessionId, limit = deviceLimit(ent);
  if (!sid || !limit) return { limit, active: null };
  try {
    const r = await db(`devices?user_id=eq.${encodeURIComponent(user.id)}&select=session_id,device_id,last_seen,revoked_at&order=last_seen.desc`);
    if (!r.ok) throw new Error('devices read failed: ' + r.status);
    const rows = await r.json();
    const mine = rows.find(x => x.session_id === sid);
    if (mine && mine.revoked_at) throw signedOutElsewhere(limit);
    const now = new Date().toISOString();
    const deviceId = headerOf(req, 'x-device-id', 64), label = headerOf(req, 'x-device-label', 60);
    if (!mine) {
      const ins = await db('devices', { method: 'POST', headers: { Prefer: 'return=minimal,resolution=ignore-duplicates' },
        body: JSON.stringify({ session_id: sid, user_id: user.id, device_id: deviceId || null, label: label || null, last_seen: now }) });
      if (!ins.ok) throw new Error('devices insert failed: ' + ins.status);
      // Signing in again in the same browser replaces its old sign-in rather than using up a place.
      const same = deviceId ? rows.filter(x => x.device_id === deviceId && !x.revoked_at).map(x => x.session_id) : [];
      if (same.length) await db(`devices?session_id=in.${inList(same)}`, { method: 'DELETE' });
      rows.forEach(x => { if (same.includes(x.session_id)) x.gone = true; });
    } else if (Date.now() - Date.parse(mine.last_seen) > 5 * 60 * 1000) {
      await db(`devices?session_id=eq.${encodeURIComponent(sid)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ last_seen: now }) });
    }
    // This browser first (just used), then the others by last use.
    const others = rows.filter(x => x.session_id !== sid && !x.revoked_at && !x.gone);
    const over = others.slice(Math.max(0, limit - 1)).map(x => x.session_id);
    if (over.length) await db(`devices?session_id=in.${inList(over)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ revoked_at: now }) });
    // Tidy: signed-out rows older than 30 days.
    if (Math.random() < 0.05) await db(`devices?user_id=eq.${encodeURIComponent(user.id)}&revoked_at=lt.${encodeURIComponent(new Date(Date.now() - 30 * 864e5).toISOString())}`, { method: 'DELETE' });
    return { limit, active: Math.min(limit, others.length + 1) };
  } catch (e) {
    if (e.code === 'signed_out_elsewhere') throw e;
    console.error('devices', e.message);                     // table missing or Supabase hiccup: do not lock people out
    return { limit, active: null };
  }
}

/** Quick check for each Pro script: is this sign-in still allowed? */
async function deviceAllowed(user, ent) {
  if (!user.sessionId || !deviceLimit(ent)) return;
  try {
    const r = await db(`devices?session_id=eq.${encodeURIComponent(user.sessionId)}&select=revoked_at`);
    if (!r.ok) return;
    const rows = await r.json();
    if (rows[0] && rows[0].revoked_at) throw signedOutElsewhere(deviceLimit(ent));
  } catch (e) { if (e.code === 'signed_out_elsewhere') throw e; }
}

// ── Razorpay ─────────────────────────────────────────────────────────────
const razorpay = (path, init = {}) => fetch(`https://api.razorpay.com/v1/${path}`, {
  ...init,
  headers: {
    Authorization: 'Basic ' + Buffer.from(`${env('RAZORPAY_KEY_ID')}:${env('RAZORPAY_KEY_SECRET')}`).toString('base64'),
    'Content-Type': 'application/json',
    ...(init.headers || {}),
  },
});

function hmacHex(secret, data) { return crypto.createHmac('sha256', secret).update(data).digest('hex'); }
function safeEqual(a, b) {
  const x = Buffer.from(String(a || ''), 'utf8'), y = Buffer.from(String(b || ''), 'utf8');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Razorpay subscription → the fields kept on the profile. */
function fromSubscription(s) {
  const plan = s.plan_id === process.env.RAZORPAY_PLAN_YEARLY ? 'yearly' : s.plan_id === process.env.RAZORPAY_PLAN_MONTHLY ? 'monthly' : null;
  return {
    plan,
    plan_status: s.status || null,
    current_period_end: s.current_end ? new Date(s.current_end * 1000).toISOString() : null,
    razorpay_subscription_id: s.id,
  };
}

/**
 * Keep the plan right without relying on Razorpay's webhook: when the stored
 * status could be out of date, ask Razorpay for the subscription and save what
 * it says. "Could be out of date" means: the paid period has ended (did it
 * renew?), a payment is in progress or failing (created / authenticated /
 * pending / halted), or nothing was checked for a day. At most once every 10
 * minutes per user, so opening the site stays fast. Never throws: on any
 * problem the stored profile is used as it is.
 */
async function syncFromRazorpay(profile) {
  try {
    const id = profile && profile.razorpay_subscription_id;
    if (!id || !process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) return profile;
    const now = Date.now();
    const end = profile.current_period_end ? Date.parse(profile.current_period_end) : 0;
    const checked = profile.updated_at ? Date.parse(profile.updated_at) : 0;
    const finished = ['completed', 'expired'].includes(profile.plan_status) || (profile.plan_status === 'cancelled' && end && end < now);
    if (finished) return profile;
    const due = !end || end < now || ['created', 'authenticated', 'pending', 'halted'].includes(profile.plan_status) || now - checked > 864e5;
    if (!due || now - checked < 10 * 60 * 1000) return profile;
    const r = await razorpay(`subscriptions/${encodeURIComponent(id)}`);
    if (!r.ok) return profile;
    const rows = await updateProfile(`user_id=eq.${encodeURIComponent(profile.user_id)}`, fromSubscription(await r.json()));
    return rows[0] || profile;
  } catch (e) {
    console.error('razorpay sync', e);
    return profile;
  }
}

module.exports = { useDevice, deviceAllowed, deviceLimit, env, send, fail, syncFromRazorpay, readRaw, readJson, getUser, getProfile, updateProfile, entitlement, razorpay, hmacHex, safeEqual, fromSubscription };
