// Called by the page right after Razorpay Checkout succeeds, so Pro opens at
// once instead of waiting for the webhook. The signature proves the payment
// came from Razorpay; the subscription is then read back from Razorpay itself.
const { send, fail, env, readJson, getUser, getProfile, updateProfile, razorpay, hmacHex, safeEqual, fromSubscription, entitlement } = require('./_lib');

module.exports = async (req, res) => {
  try {
    if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
    const user = await getUser(req);
    const b = await readJson(req);
    const payId = String(b.razorpay_payment_id || ''), subId = String(b.razorpay_subscription_id || ''), sig = String(b.razorpay_signature || '');
    if (!payId || !subId || !sig) return send(res, 400, { error: 'Missing payment details' });
    if (!safeEqual(hmacHex(env('RAZORPAY_KEY_SECRET'), `${payId}|${subId}`), sig)) return send(res, 400, { error: 'Payment could not be verified' });
    const profile = await getProfile(user);
    if (profile.razorpay_subscription_id !== subId) return send(res, 400, { error: 'This payment belongs to another subscription' });
    const r = await razorpay(`subscriptions/${encodeURIComponent(subId)}`);
    const s = await r.json();
    if (!r.ok) return send(res, 502, { error: 'Could not confirm the subscription with Razorpay' });
    const rows = await updateProfile(`user_id=eq.${encodeURIComponent(user.id)}`, fromSubscription(s));
    send(res, 200, { email: user.email, ...entitlement(rows[0] || profile) });
  } catch (e) { fail(res, e); }
};
