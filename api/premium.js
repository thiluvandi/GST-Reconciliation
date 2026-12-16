// Hands out the Pro scripts (Books vs 2B, Tally, Sales vs books, ITC with books,
// ledgers, File 3B) only to a signed-in user on a trial or a paid plan. The
// scripts live in api/_premium, which Vercel does not serve as static files.
const fs = require('fs');
const path = require('path');
const { fail, getUser, getProfile, entitlement, deviceAllowed } = require('./_lib');

const FILES = ['books-ui.js', 'tally-smart.js', 'tally-ui.js', 'sales-ui.js', 'itc-ui.js', 'gstr9.js', 'gstr9-ui.js', 'ledgers.js', 'ledger-ui.js', 'itcutil.js', 'gstr3b-ui.js'];

module.exports = async (req, res) => {
  try {
    const f = String((req.query && req.query.f) || new URL(req.url, 'http://x').searchParams.get('f') || '');
    if (!FILES.includes(f)) { res.statusCode = 404; return res.end('Not found'); }
    const user = await getUser(req);
    const ent = entitlement(await getProfile(user));
    if (!ent.entitled) { res.statusCode = 402; res.setHeader('Content-Type', 'text/plain'); return res.end('A Pro plan or trial is needed'); }
    await deviceAllowed(user, ent);                          // 409 if this browser was signed out by a newer sign-in
    const code = fs.readFileSync(path.join(__dirname, '_premium', f), 'utf8');
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'private, no-store');
    res.end(code);
  } catch (e) {
    if (e && e.code === 'ENOENT') { console.error('premium file missing', e.path); res.statusCode = 500; res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ error: 'Pro file missing on the server' })); }
    fail(res, e);
  }
};
