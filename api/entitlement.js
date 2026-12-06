// What the signed-in user may use: { email, entitled, reason: 'trial'|'paid'|'none', ... }.
const { send, fail, getUser, getProfile, entitlement, syncFromRazorpay } = require('./_lib');

module.exports = async (req, res) => {
  try {
    const user = await getUser(req);
    // Renewals and cancellations are picked up here, so the webhook is optional.
    const profile = await syncFromRazorpay(await getProfile(user));
    send(res, 200, { email: user.email, ...entitlement(profile) });
  } catch (e) { fail(res, e); }
};
