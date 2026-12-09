// Public settings the page needs before sign-in. Only public values: the
// Supabase anon key and the Razorpay key id are designed to be shown to browsers.
const { send, fail, env } = require('./_lib');

// '6,990', '₹6990' or ' 6990 ' all mean 6990; anything else is left out rather than shown as NaN.
const price = v => { const t = String(v || '').replace(/[^0-9.]/g, ''); return t && isFinite(Number(t)) && Number(t) > 0 ? String(Number(t)) : ''; };

module.exports = async (req, res) => {
  try {
    send(res, 200, {
      supabaseUrl: env('SUPABASE_URL'),
      supabaseAnonKey: env('SUPABASE_ANON_KEY'),
      razorpayKeyId: env('RAZORPAY_KEY_ID'),
      prices: { monthly: price(process.env.PRICE_MONTHLY), yearly: price(process.env.PRICE_YEARLY) },
      gstOnTop: /^(1|yes|true)$/i.test(process.env.GST_ON_TOP || ''),   // prices shown before 18% GST, which the plan amount includes
      trialDays: Number(process.env.TRIAL_DAYS || 14),
    });
  } catch (e) { fail(res, e); }
};
