// "Manage plan" for the signed-in user.
//   GET  → the subscription as Razorpay has it right now (and the profile updated from it).
//   POST { action: 'cancel' } → cancel at the end of the period already paid for:
//        no further charges, Pro stays on until then.
// One function for both, to stay within Vercel Hobby's function limit.
const { send, fail, readJson, getUser, getProfile, updateProfile, razorpay, fromSubscription, entitlement } = require('./_lib');

const iso = sec => (sec ? new Date(sec * 1000).toISOString() : null);

// What the page needs to describe the plan. Razorpay keeps a cycle-end cancel as a
// scheduled change on a still-active subscription, so both signs are read.
function describe(s) {
  return {
    subscriptionId: s.id,
    status: s.status || null,
    currentEnd: iso(s.current_end),
    chargeAt: iso(s.charge_at),
    endedAt: iso(s.ended_at),
    paidCount: s.paid_count ?? null,
    cancelAtEnd: s.status === 'active' && !!(s.has_scheduled_changes || s.change_scheduled_at || s.cancel_at_cycle_end),
    manageUrl: s.short_url || null,
  };
}

async function fetchSub(id) {
  const r = await razorpay(`subscriptions/${encodeURIComponent(id)}`);
  const s = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error('Could not read the plan from Razorpay' + (s.error && s.error.description ? ` (${s.error.description})` : '')), { status: 502 });
  return s;
}

module.exports = async (req, res) => {
  try {
    const user = await getUser(req);
    const profile = await getProfile(user);
    const id = profile.razorpay_subscription_id;
    const filter = `user_id=eq.${encodeURIComponent(user.id)}`;

    if (req.method === 'GET') {
      if (!id) return send(res, 200, { email: user.email, ...entitlement(profile), subscription: null });
      const s = await fetchSub(id);
      const rows = await updateProfile(filter, fromSubscription(s));
      return send(res, 200, { email: user.email, ...entitlement(rows[0] || profile), subscription: describe(s) });
    }

    if (req.method === 'POST') {
      const { action } = await readJson(req);
      if (action !== 'cancel') return send(res, 400, { error: 'Unknown action' });
      if (!id) return send(res, 400, { error: 'There is no plan to cancel.' });
      const r = await razorpay(`subscriptions/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: JSON.stringify({ cancel_at_cycle_end: 1 }) });
      const s = await r.json().catch(() => ({}));
      if (!r.ok) {
        console.error('razorpay cancel', r.status, s);
        return send(res, 502, { error: 'Could not cancel the plan' + (s.error && s.error.description ? ` (Razorpay: ${String(s.error.description).slice(0, 200)})` : '') + '. Please try again or write to us.' });
      }
      const fresh = s && s.id ? s : await fetchSub(id);
      const rows = await updateProfile(filter, fromSubscription(fresh));
      const d = describe(fresh);
      if (fresh.status === 'active') d.cancelAtEnd = true;   // Razorpay accepted the cycle-end cancel
      return send(res, 200, { email: user.email, ...entitlement(rows[0] || profile), subscription: d });
    }

    send(res, 405, { error: 'GET or POST only' });
  } catch (e) { fail(res, e); }
};
