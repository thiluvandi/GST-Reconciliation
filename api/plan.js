// "Manage plan" for the signed-in user.
//   GET  → the subscription as Razorpay has it right now (and the profile updated from it).
//   POST { action: 'cancel' } → cancel at the end of the period already paid for:
//        no further charges, Pro stays on until then.
// One function for both, to stay within Vercel Hobby's function limit.
const { send, fail, readJson, getUser, getProfile, updateProfile, razorpay, fromSubscription, entitlement, deviceAllowed } = require('./_lib');

const iso = sec => (sec ? new Date(sec * 1000).toISOString() : null);

// What the page needs to describe the plan. A cancel at the end of the period leaves the
// subscription "active" at Razorpay with nothing in its reply to show it (seen in test
// mode, Dec 2026), so our own record of the request (profiles.cancel_requested_at) is
// what tells. Razorpay's own signs are read too, in case they appear.
function describe(s, profile) {
  return {
    subscriptionId: s.id,
    status: s.status || null,
    currentEnd: iso(s.current_end),
    chargeAt: iso(s.charge_at),
    endedAt: iso(s.ended_at),
    paidCount: s.paid_count ?? null,
    cancelAtEnd: s.status === 'active' && !!((profile && profile.cancel_requested_at) || s.has_scheduled_changes || s.change_scheduled_at || s.cancel_at_cycle_end
      || s.remaining_count === 0 || (s.end_at && s.current_end && s.end_at <= s.current_end)),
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
    await deviceAllowed(user, entitlement(profile));
    const id = profile.razorpay_subscription_id;
    const filter = `user_id=eq.${encodeURIComponent(user.id)}`;

    if (req.method === 'GET') {
      if (!id) return send(res, 200, { email: user.email, ...entitlement(profile), subscription: null });
      const s = await fetchSub(id);
      const rows = await updateProfile(filter, fromSubscription(s));
      const p = rows[0] || profile;
      return send(res, 200, { email: user.email, ...entitlement(p), subscription: describe(s, p) });
    }

    if (req.method === 'POST') {
      const { action } = await readJson(req);
      if (action !== 'cancel') return send(res, 400, { error: 'Unknown action' });
      if (!id) return send(res, 400, { error: 'There is no plan to cancel.' });
      const r = await razorpay(`subscriptions/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: JSON.stringify({ cancel_at_cycle_end: 1 }) });
      const s = await r.json().catch(() => ({}));
      // Already cancelled (e.g. a second click, or done earlier): fine, just record it.
      const already = !r.ok && /cancel/i.test(String((s.error && s.error.description) || ''));
      if (!r.ok && !already) {
        console.error('razorpay cancel', r.status, s);
        return send(res, 502, { error: 'Could not cancel the plan' + (s.error && s.error.description ? ` (Razorpay: ${String(s.error.description).slice(0, 200)})` : '') + '. Please try again or write to us.' });
      }
      const fresh = s && s.id ? s : await fetchSub(id);
      let rows = await updateProfile(filter, fromSubscription(fresh));
      try { rows = await updateProfile(filter, { cancel_requested_at: new Date().toISOString() }); }
      catch (e) { console.error('cancel_requested_at not saved (run the schema update)', e.message); }
      const p = rows[0] || profile;
      const d = describe(fresh, p);
      if (fresh.status === 'active') d.cancelAtEnd = true;   // Razorpay accepted the cycle-end cancel
      return send(res, 200, { email: user.email, ...entitlement(p), subscription: d });
    }

    send(res, 405, { error: 'GET or POST only' });
  } catch (e) { fail(res, e); }
};
