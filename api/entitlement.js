// What the signed-in user may use: { email, entitled, reason: 'trial'|'paid'|'none', ... }.
const { send, fail, getUser, getProfile, entitlement, syncFromRazorpay, useDevice } = require('./_lib');

module.exports = async (req, res) => {
  try {
    const user = await getUser(req);
    // Renewals and cancellations are picked up here, so the webhook is optional.
    const profile = await syncFromRazorpay(await getProfile(user));
    const ent = entitlement(profile);
    const devices = await useDevice(req, user, ent);       // signs out the oldest browser over the plan's limit
    send(res, 200, { email: user.email, ...ent, devices });
  } catch (e) { fail(res, e); }
};
