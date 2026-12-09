/**
 * auth.js
 * Sign-in (Google or a one-time code by email, through Supabase), the plan
 * (14-day trial, then monthly or yearly through Razorpay), and loading the
 * Pro features.
 *
 * Free for everyone: uploading GSTR-1/2B/3B and the full-year reconciliation.
 * Pro (trial or paid): 2B vs Books with Tally, GSTR-1 vs sales books, ITC with
 * books, the GST ledgers and File 3B. Their scripts are handed out by
 * /api/premium only to an entitled user, so hiding a lock in the browser does
 * not unlock anything.
 *
 * On localhost (development) with no /api available, everything loads directly
 * and a banner says so.
 */
(function () {
  'use strict';

  const PREMIUM = ['books-ui.js', 'tally-smart.js', 'tally-ui.js', 'sales-ui.js', 'itc-ui.js', 'ledgers.js', 'ledger-ui.js', 'itcutil.js', 'gstr3b-ui.js'];
  const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  let cfg = null, sb = null, session = null, ent = null, premiumLoaded = false, loading = null, loadError = '';

  // The extension's bridge may post Tally rows or "Prepare GSTR-3B" before the Pro
  // scripts are in; keep those messages and replay them once they are loaded.
  const held = [];
  window.addEventListener('message', e => {
    if (premiumLoaded || e.source !== window || e.origin !== location.origin || !e.data) return;
    if (e.data.type === 'GSTR_BOOKS_ROWS' || e.data.type === 'GSTR_PREPARE_3B') held.push(e.data);
  });

  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LOCK_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';

  // ── Pro scripts ────────────────────────────────────────────────────────
  async function loadPremium() {
    if (premiumLoaded) return;
    if (loading) return loading;
    loadError = '';
    loading = (async () => {
      const token = session && session.access_token;
      // Scripts that wait for DOMContentLoaded must still start: the page is already loaded.
      const ready = [];
      const add = document.addEventListener;
      document.addEventListener = function (type, fn, opts) { if (type === 'DOMContentLoaded') ready.push(fn); else add.call(this, type, fn, opts); };
      try {
        for (const f of PREMIUM) {
          const r = await fetch(cfg ? `/api/premium?f=${encodeURIComponent(f)}` : `/api/_premium/${f}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
          if (!r.ok) {
            const why = await r.text().then(t => { try { return JSON.parse(t).error || t; } catch (e) { return t; } }).catch(() => '');
            throw new Error(r.status === 402 ? 'Your trial or plan has ended.' : `could not load ${f} (${r.status}${why ? ': ' + String(why).slice(0, 160) : ''}).`);
          }
          const url = URL.createObjectURL(new Blob([await r.text()], { type: 'text/javascript' }));
          await new Promise((ok, bad) => { const s = document.createElement('script'); s.src = url; s.onload = ok; s.onerror = () => bad(new Error('Could not run ' + f)); document.body.appendChild(s); });
          URL.revokeObjectURL(url);
        }
      } finally {
        document.addEventListener = add;
      }
      ready.forEach(fn => { try { fn(); } catch (e) { console.error(e); } });
      premiumLoaded = true;
      unlockAll();
      // Ledger files the extension dropped in before the Pro scripts were here.
      const li = $('file-ledger'); if (li && li.files && li.files.length) li.dispatchEvent(new Event('change'));
      held.splice(0).forEach(d => window.postMessage(d, location.origin));
    })().catch(err => { loading = null; loadError = err.message || 'Unknown error'; console.error('Pro scripts', err); throw err; });
    return loading;
  }

  // ── locks on the Pro cards ─────────────────────────────────────────────
  function lockAll() {
    document.querySelectorAll('[data-premium]').forEach(card => {
      card.classList.add('locked');
      let box = card.querySelector(':scope > .lock-box');
      if (!box) { box = document.createElement('div'); box.className = 'lock-box'; card.prepend(box); }
      const name = card.getAttribute('data-premium');
      const signedIn = !!session;
      const ended = signedIn && ent && !ent.entitled;
      const failed = signedIn && ent && ent.entitled && loadError;
      const msg = !signedIn ? `Sign in to start your free ${esc((cfg && cfg.trialDays) || 14)}-day trial. No card needed.`
        : ended ? 'Your free trial has ended. Upgrade to keep using it.'
        : failed ? `Your plan is active, but the Pro tools did not load: ${esc(loadError)}`
        : 'Checking your plan…';
      box.innerHTML = `<div class="lock-ic">${LOCK_SVG}</div><div class="lock-txt"><b>${esc(name)}</b> is part of <b>Bolt Yards Pro</b>.
        <span>${msg}</span></div>
        <button type="button" class="btn-run lock-go">${!signedIn ? 'Sign in' : ended ? 'Upgrade' : failed ? 'Try again' : 'Please wait'}</button>`;
      box.querySelector('.lock-go').onclick = () => (!signedIn ? openSignIn() : failed ? loadPremium().catch(() => lockAll()) : ended ? openUpgrade() : null);
    });
    // The File 3B panel's own button: show the plan box instead of an empty panel.
    const b = $('btn-file3b');
    if (b && !premiumLoaded) b.onclick = () => { const p = $('card-3bwork'); if (p) { p.style.display = 'block'; p.scrollIntoView({ behavior: 'smooth', block: 'start' }); } };
  }
  function unlockAll() {
    document.querySelectorAll('[data-premium]').forEach(card => {
      card.classList.remove('locked');
      const box = card.querySelector(':scope > .lock-box'); if (box) box.remove();
    });
    const b = $('btn-file3b'); if (b) b.onclick = null;
    const p = $('card-3bwork'); if (p && p.classList.contains('locked') === false && p.style.display === 'block' && !p.querySelector('#w-form').children.length) p.style.display = 'none';
  }

  function showNotice(text) {
    const list = $('notice-list'); if (!list) return;
    const d = document.createElement('div'); d.className = 'notice notice-warn';
    d.innerHTML = `<span>${esc(text)}</span><button type="button" class="notice-x" aria-label="Dismiss">&times;</button>`;
    d.querySelector('.notice-x').onclick = () => d.remove(); list.prepend(d);
  }

  // ── header: account and plan ──────────────────────────────────────────
  function daysLeft(iso) { return Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 864e5)); }
  function renderAccount() {
    const box = $('acct'); if (!box) return;
    if (!cfg && LOCAL) { box.innerHTML = '<span class="plan-badge">Developer mode</span>'; return; }
    if (!session) { box.innerHTML = '<button type="button" class="acct-btn" id="acct-signin">Sign in</button>'; $('acct-signin').onclick = openSignIn; return; }
    const email = (session.user && session.user.email) || (ent && ent.email) || '';
    let badge = '<span class="plan-badge">…</span>';
    if (ent) badge = ent.reason === 'paid' ? `<span class="plan-badge pro">Pro · ${esc(ent.plan || '')}</span>`
      : ent.reason === 'trial' ? `<span class="plan-badge trial">Trial · ${daysLeft(ent.trialEndsAt)} day${daysLeft(ent.trialEndsAt) === 1 ? '' : 's'} left</span>`
      : '<span class="plan-badge off">Free</span>';
    const manage = ent && ent.planStatus ? '<button type="button" class="acct-btn" id="acct-manage">Manage plan</button>' : '';
    box.innerHTML = `${badge}${ent && ent.reason !== 'paid' ? '<button type="button" class="acct-btn up" id="acct-up">Upgrade</button>' : ''}${manage}
      <span class="acct-mail" title="${esc(email)}">${esc(email)}</span><button type="button" class="acct-btn ghost" id="acct-out">Sign out</button>`;
    if ($('acct-up')) $('acct-up').onclick = openUpgrade;
    if ($('acct-manage')) $('acct-manage').onclick = openManage;
    $('acct-out').onclick = async () => { await sb.auth.signOut(); location.reload(); };
  }

  // ── modals ─────────────────────────────────────────────────────────────
  function modal(html) {
    closeModal();
    const m = document.createElement('div'); m.className = 'modal-back'; m.id = 'auth-modal';
    m.innerHTML = `<div class="modal" role="dialog" aria-modal="true"><button type="button" class="modal-x" aria-label="Close">&times;</button>${html}</div>`;
    m.addEventListener('click', e => { if (e.target === m) closeModal(); });
    m.querySelector('.modal-x').onclick = closeModal;
    document.body.appendChild(m);
    return m;
  }
  function closeModal() { const m = $('auth-modal'); if (m) m.remove(); }
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

  function openSignIn() {
    if (!sb) return showNotice('Sign-in is not available right now.');
    const m = modal(`<h3>Sign in to Bolt Yards</h3><p class="modal-sub">Start your free ${esc(cfg.trialDays)}-day trial of Pro. No card needed.</p>
      <button type="button" class="btn-run wide" id="m-google">Continue with Google</button>
      <div class="modal-or"><span>or</span></div>
      <div id="m-email-step"><input type="email" id="m-email" placeholder="you@firm.com" autocomplete="email" aria-label="Email address">
        <button type="button" class="btn-reset wide" id="m-send">Email me a sign-in link</button></div>
      <div id="m-code-step" style="display:none"><p class="modal-sub" id="m-code-msg"></p>
        <input type="text" id="m-code" inputmode="numeric" maxlength="8" placeholder="6-digit code" autocomplete="one-time-code" aria-label="Code from the email">
        <button type="button" class="btn-run wide" id="m-verify">Sign in</button></div>
      <p class="modal-err" id="m-err"></p>
      <p class="modal-fine">Your GST files are still read only in your browser. Signing in only tells us who you are and your plan.</p>`);
    const err = t => { m.querySelector('#m-err').textContent = t || ''; };
    m.querySelector('#m-google').onclick = async () => {
      const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } });
      if (error) err(error.message);
    };
    let email = '';
    m.querySelector('#m-send').onclick = async () => {
      email = m.querySelector('#m-email').value.trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err('Please enter a valid email address.');
      err(''); m.querySelector('#m-send').disabled = true;
      const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true, emailRedirectTo: location.origin + location.pathname } });
      m.querySelector('#m-send').disabled = false;
      if (error) return err(error.message);
      m.querySelector('#m-email-step').style.display = 'none';
      m.querySelector('#m-code-step').style.display = 'block';
      m.querySelector('#m-code-msg').textContent = `We sent a sign-in link to ${email}. Open it in this browser to finish signing in (it may take a minute). If the email shows a code instead, type it below.`;
      m.querySelector('#m-code').focus();
    };
    m.querySelector('#m-verify').onclick = async () => {
      const token = m.querySelector('#m-code').value.trim();
      if (!/^\d{6,8}$/.test(token)) return err('Enter the code from the email.');
      const { error } = await sb.auth.verifyOtp({ email, token, type: 'email' });
      if (error) return err(error.message);
      closeModal();
    };
  }

  // With GST on top the plan charges price + 18%: show both, so checkout holds no surprise.
  function priceText(p) {
    const n = /^[0-9]+(\.[0-9]+)?$/.test(String(p || '')) ? Number(p) : NaN;   // the server sends a plain number or ''
    if (!p || !isFinite(n) || n <= 0) return '';
    const inr = v => '₹' + v.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 });
    return cfg.gstOnTop ? `${inr(n)} + GST (${inr(Math.round(n * 118) / 100)})` : inr(n);
  }
  function openUpgrade() {
    if (!session) return openSignIn();
    const m = modal(`<h3>Upgrade to Bolt Yards Pro</h3><p class="modal-sub">Books vs 2B with Tally, File 3B, ledgers and more. Cancel any time.</p>
      <div class="plans">
        <button type="button" class="plan-card" data-plan="monthly"><b>Monthly</b><span>${esc(priceText(cfg.prices.monthly))}${cfg.prices.monthly ? ' / month' : ''}</span></button>
        <button type="button" class="plan-card best" data-plan="yearly"><b>Yearly</b><span>${esc(priceText(cfg.prices.yearly))}${cfg.prices.yearly ? ' / year' : ''}</span></button>
      </div>
      <p class="modal-err" id="m-err"></p>
      <div class="pay-secure">
        <p class="pay-by">Payments secured by <a href="https://razorpay.com/" target="_blank" rel="noopener"><img src="src/pay/razorpay.svg" alt="Razorpay" class="pay-rzp"></a></p>
        <div class="pay-logos" aria-label="Pay by UPI, Visa, Mastercard or RuPay cards, or net banking">
          <img src="src/pay/upi.svg" alt="UPI" class="pl-upi"><img src="src/pay/visa.svg" alt="Visa" class="pl-visa"><img src="src/pay/mastercard.svg" alt="Mastercard" class="pl-mc"><img src="src/pay/rupay.svg" alt="RuPay" class="pl-rupay">
        </div>
      </div>
      <p class="modal-fine">${cfg.gstOnTop ? 'Prices are before 18% GST; the amount in brackets is what you pay. ' : ''}GST invoice by email.</p>`);
    m.querySelectorAll('.plan-card').forEach(b => b.onclick = () => checkout(b.dataset.plan, m));
  }

  // ── Manage plan: what Razorpay says now, and cancel at the end of the paid period ──
  const longDate = d => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
  function planLines(p) {
    const s = p.subscription, end = longDate((s && s.currentEnd) || p.periodEnd);
    const name = p.plan === 'yearly' ? 'Yearly' : p.plan === 'monthly' ? 'Monthly' : 'Pro';
    const price = cfg && cfg.prices ? priceText(p.plan === 'yearly' ? cfg.prices.yearly : cfg.prices.monthly) : '';
    let state = '', canCancel = false;
    const st = s ? s.status : p.planStatus;
    if (st === 'active' && s && s.cancelAtEnd) state = `Cancelled. No more charges; Pro stays on until <b>${esc(end)}</b>.`;
    else if (st === 'active') { state = `Active. Renews on <b>${esc(longDate(s && s.chargeAt) || end)}</b>.`; canCancel = true; }
    else if (st === 'authenticated') { state = 'Payment set up; the first charge is being processed.'; canCancel = true; }
    else if (st === 'pending') { state = `The last renewal did not go through; Razorpay is retrying. Pro stays on until <b>${esc(end)}</b>.`; canCancel = true; }
    else if (st === 'halted') state = 'Renewals stopped after failed payments. Upgrade again to continue.';
    else if (st === 'cancelled') state = p.reason === 'paid' ? `Cancelled. No more charges; Pro stays on until <b>${esc(end)}</b>.` : 'Cancelled. The paid period has ended.';
    else if (st === 'completed' || st === 'expired') state = 'This plan has ended.';
    else state = esc(st || 'No plan');
    return { html: `<div class="plan-box"><div class="plan-row"><span>Plan</span><b>${esc(name)}${price ? ' · ' + esc(price) : ''}</b></div>
      <div class="plan-row"><span>Status</span><span>${state}</span></div>
      ${s && s.paidCount != null ? `<div class="plan-row"><span>Payments</span><span>${esc(s.paidCount)} so far</span></div>` : ''}</div>`, canCancel, end };
  }
  async function openManage() {
    const m = modal(`<h3>Your plan</h3><p class="modal-sub">Checking with Razorpay…</p><div id="m-plan"></div><p class="modal-err" id="m-err"></p>`);
    const err = t => { const e = m.querySelector('#m-err'); if (e) e.textContent = t || ''; };
    const show = p => {
      ent = p; renderAccount();
      const { html, canCancel, end } = planLines(p);
      m.querySelector('.modal-sub').textContent = p.email || '';
      m.querySelector('#m-plan').innerHTML = html + (canCancel ? `<div id="m-cancel-area"><button type="button" class="btn-reset wide" id="m-cancel">Cancel plan</button>
        <p class="modal-fine">You keep Pro until the end of the period you have paid for${end ? ` (${esc(end)})` : ''}. No refund for the current period; nothing more is charged.</p></div>` : '');
      const c = m.querySelector('#m-cancel'); if (!c) return;
      c.onclick = () => {
        m.querySelector('#m-cancel-area').innerHTML = `<p class="plan-confirm">Cancel your plan? No more charges. Pro stays on until <b>${esc(end)}</b>, then the Pro sections lock.</p>
          <div class="plan-btns"><button type="button" class="btn-reset" id="m-keep">Keep my plan</button><button type="button" class="btn-run" id="m-yes">Yes, cancel</button></div>`;
        m.querySelector('#m-keep').onclick = () => show(p);
        m.querySelector('#m-yes').onclick = async e => {
          e.target.disabled = true; e.target.textContent = 'Cancelling…'; err('');
          try { show(await api('/api/plan', { action: 'cancel' })); } catch (x) { err(x.message); e.target.disabled = false; e.target.textContent = 'Yes, cancel'; }
        };
      };
    };
    try { show(await api('/api/plan')); } catch (e) { m.querySelector('.modal-sub').textContent = ''; err(e.message); }
  }

  function loadRazorpay() {
    if (window.Razorpay) return Promise.resolve();
    return new Promise((ok, bad) => { const s = document.createElement('script'); s.src = 'https://checkout.razorpay.com/v1/checkout.js'; s.onload = ok; s.onerror = () => bad(new Error('Could not load Razorpay.')); document.head.appendChild(s); });
  }

  async function api(path, body) {
    const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${session.access_token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
    return j;
  }

  async function checkout(plan, m) {
    const err = t => { const e = m.querySelector('#m-err'); if (e) e.textContent = t || ''; };
    try {
      err('');
      await loadRazorpay();
      const sub = await api('/api/create-subscription', { plan });
      const rz = new window.Razorpay({
        key: sub.keyId, subscription_id: sub.subscriptionId,
        name: 'Bolt Yards', description: `GST Reconciliation Pro (${plan})`,
        prefill: { email: sub.email }, theme: { color: '#FDC20B' },
        handler: async resp => {
          try {
            ent = await api('/api/verify-subscription', resp);
            closeModal(); renderAccount();
            if (ent.entitled) await loadPremium().catch(() => lockAll());
          } catch (e) { showNotice(e.message + ' If you were charged, Pro will switch on within a few minutes.'); }
        },
      });
      rz.on('payment.failed', r => err((r && r.error && r.error.description) || 'Payment failed.'));
      rz.open();
    } catch (e) { err(e.message); }
  }

  // ── start ──────────────────────────────────────────────────────────────
  async function refresh() {
    session = (await sb.auth.getSession()).data.session;
    ent = null;
    if (!session) { renderAccount(); lockAll(); return; }
    renderAccount(); lockAll();
    try { ent = await api('/api/entitlement'); } catch (e) { showNotice(e.message); }
    renderAccount();
    if (ent && ent.entitled) { try { await loadPremium(); } catch (e) { lockAll(); } }
    else lockAll();
  }

  async function start() {
    try {
      const r = await fetch('/api/config', { cache: 'no-store' });
      if (!r.ok) throw new Error('config ' + r.status);
      cfg = await r.json();
    } catch (e) {
      if (LOCAL) {                                          // static dev server: no API, no gate
        renderAccount();
        try { await loadPremium(); } catch (err) { console.error(err); }
        return;
      }
      renderAccount(); lockAll();
      showNotice('Sign-in is unavailable at the moment, so the Pro features are locked. The free reconciliation works as usual.');
      return;
    }
    sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' } });
    let first = true;
    sb.auth.onAuthStateChange((evt, s) => {
      if (first) { first = false; return; }
      if (evt === 'SIGNED_IN' || evt === 'SIGNED_OUT') { if (premiumLoaded && evt === 'SIGNED_OUT') location.reload(); else refresh(); }
      if (evt === 'TOKEN_REFRESHED') session = s;
    });
    await refresh();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  window.BoltAuth = { openSignIn, openUpgrade };
})();
