// Razorpay → us: keeps the plan status right for renewals, failed payments
// and cancellations. Set this URL and the secret in the Razorpay dashboard
// (Settings → Webhooks), with the subscription.* events.
const { send, fail, env, readRaw, updateProfile, hmacHex, safeEqual, fromSubscription } = require('./_lib');

const EVENTS = new Set(['subscription.authenticated', 'subscription.activated', 'subscription.charged', 'subscription.pending',
  'subscription.halted', 'subscription.cancelled', 'subscription.completed', 'subscription.paused', 'subscription.resumed', 'subscription.updated']);

module.exports = async (req, res) => {
  try {
    if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
    const raw = await readRaw(req);
    if (!safeEqual(hmacHex(env('RAZORPAY_WEBHOOK_SECRET'), raw), req.headers['x-razorpay-signature'])) return send(res, 400, { error: 'Bad signature' });
    const evt = JSON.parse(raw);
    if (!EVENTS.has(evt.event)) return send(res, 200, { ok: true, ignored: evt.event });
    const s = evt.payload && evt.payload.subscription && evt.payload.subscription.entity;
    if (!s || !s.id) return send(res, 200, { ok: true, ignored: 'no subscription' });
    const patch = fromSubscription(s);
    // Find the profile by subscription id; fall back to the user id put in the notes at creation.
    let rows = await updateProfile(`razorpay_subscription_id=eq.${encodeURIComponent(s.id)}`, patch);
    const uid = s.notes && s.notes.user_id;
    if (!rows.length && uid && /^[0-9a-f-]{36}$/i.test(uid)) rows = await updateProfile(`user_id=eq.${encodeURIComponent(uid)}`, patch);
    send(res, 200, { ok: true, updated: rows.length });
  } catch (e) { fail(res, e); }
};
