// Starts a Razorpay subscription for the signed-in user. Body: { plan: 'monthly' | 'yearly' }.
// Returns what Razorpay Checkout needs; payment happens in Razorpay's own window.
const { send, fail, env, readJson, getUser, getProfile, updateProfile, razorpay } = require('./_lib');

module.exports = async (req, res) => {
  try {
    if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
    const user = await getUser(req);
    const { plan } = await readJson(req);
    if (plan !== 'monthly' && plan !== 'yearly') return send(res, 400, { error: 'Choose monthly or yearly' });
    await getProfile(user);                     // makes sure the profile row exists
    const planVar = plan === 'yearly' ? 'RAZORPAY_PLAN_YEARLY' : 'RAZORPAY_PLAN_MONTHLY';
    const planId = env(planVar);
    const r = await razorpay('subscriptions', {
      method: 'POST',
      body: JSON.stringify({
        plan_id: planId,
        total_count: plan === 'yearly' ? 10 : 120,        // renews until cancelled (10 years either way)
        customer_notify: 1,
        notes: { user_id: user.id, email: user.email },
      }),
    });
    const s = await r.json();
    if (!r.ok || !s.id) {
      console.error('razorpay create', r.status, s);
      const why = s && s.error && s.error.description ? ` (Razorpay: ${String(s.error.description).slice(0, 200)})` : ` (Razorpay ${r.status})`;
      // Plan ids are not secret; the key's prefix shows test or live. Helps match the settings with the dashboard.
      const keyMode = /^rzp_test_/.test(env('RAZORPAY_KEY_ID')) ? 'test key' : /^rzp_live_/.test(env('RAZORPAY_KEY_ID')) ? 'live key' : 'unknown key';
      const hint = r.status === 400 || r.status === 404 ? ` Checked ${planVar} = "${planId}" with a ${keyMode}.` : '';
      return send(res, 502, { error: 'Could not start the payment.' + why + hint });
    }
    const filter = `user_id=eq.${encodeURIComponent(user.id)}`, patch = { razorpay_subscription_id: s.id, plan, plan_status: s.status || 'created' };
    // A new subscription clears an old cancel request (column added Dec 2026; works without it too).
    try { await updateProfile(filter, { ...patch, cancel_requested_at: null }); } catch (e) { await updateProfile(filter, patch); }
    send(res, 200, { subscriptionId: s.id, keyId: env('RAZORPAY_KEY_ID'), email: user.email });
  } catch (e) { fail(res, e); }
};
