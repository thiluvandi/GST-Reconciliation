// Public settings the page needs before sign-in. Only public values: the
// Supabase anon key and the Razorpay key id are designed to be shown to browsers.
const { send, fail, env } = require('./_lib');

// '6990', '6,990', '₹6990' or ' 6990 ' all mean 6990. Anything else (a plan id pasted by mistake, text)
// is left out, so the box shows no price rather than a wrong one.
const price = v => { const m = /^\s*(?:₹|rs\.?|inr)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*$/i.exec(String(v || '')); const n = m ? Number(m[1].replace(/,/g, '')) : 0; return n > 0 ? String(n) : ''; };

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
