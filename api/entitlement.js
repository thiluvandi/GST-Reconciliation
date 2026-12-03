// What the signed-in user may use: { email, entitled, reason: 'trial'|'paid'|'none', ... }.
const { send, fail, getUser, getProfile, entitlement } = require('./_lib');

module.exports = async (req, res) => {
  try {
    const user = await getUser(req);
    const profile = await getProfile(user);
    send(res, 200, { email: user.email, ...entitlement(profile) });
  } catch (e) { fail(res, e); }
};
