// Public settings the page needs before sign-in. Only public values: the
// Supabase anon key and the Razorpay key id are designed to be shown to browsers.
const { send, fail, env } = require('./_lib');

module.exports = async (req, res) => {
  try {
    send(res, 200, {
      supabaseUrl: env('SUPABASE_URL'),
      supabaseAnonKey: env('SUPABASE_ANON_KEY'),
      razorpayKeyId: env('RAZORPAY_KEY_ID'),
      prices: { monthly: process.env.PRICE_MONTHLY || '', yearly: process.env.PRICE_YEARLY || '' },
      trialDays: Number(process.env.TRIAL_DAYS || 14),
    });
  } catch (e) { fail(res, e); }
};
