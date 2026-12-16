/**
 * auth.js
 * Sign-in (a one-time code by email, through Supabase), the plan
 * (14-day trial, then monthly or yearly through Razorpay), and loading the
 * Pro features.
 *
 * Free for everyone: uploading GSTR-1/2B/3B and the full-year reconciliation.
 * Pro (trial or paid): 2B vs Books with Tally, GSTR-1 vs sales books, ITC with
 * books, the GST ledgers, File 3B and the GSTR-9 workings. Their scripts are handed out by
 * /api/premium only to an entitled user, so hiding a lock in the browser does
 * not unlock anything.
 *
 * On localhost (development) with no /api available, everything loads directly
 * and a banner says so.
 */
(function () {
  'use strict';

  const PREMIUM = ['books-ui.js', 'tally-smart.js', 'tally-ui.js', 'sales-ui.js', 'itc-ui.js', 'gstr9.js', 'gstr9-ui.js', 'ledgers.js', 'ledger-ui.js', 'itcutil.js', 'gstr3b-ui.js'];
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
  // ── this browser, for the plan's browser limit ──────────────────────────
  const CONTACT_TO = 'boltyardsindia@gmail.com';             // custom-plan enquiries (FormSubmit, as on boltyards.com)
  function deviceId() {
    try {
      let id = localStorage.getItem('by_device_id');
      if (!id) { id = (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)); localStorage.setItem('by_device_id', id); }
      return id;
    } catch (e) { return ''; }
  }
  function deviceLabel() {
    const ua = navigator.userAgent;
    const b = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
    const o = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
    return o ? `${b} on ${o}` : b;
  }
  const deviceHeaders = () => ({ 'X-Device-Id': deviceId(), 'X-Device-Label': deviceLabel() });
  const users = n => (Number(n) === 1 ? '1 active user' : `${n} active users`);

  // A newer sign-in elsewhere took this browser's place: sign out here only, then say why.
  let signingOut = false;
  async function signedOutElsewhere(limit) {
    if (signingOut) return; signingOut = true;
    try { sessionStorage.setItem('by_signed_out', String(limit || 1)); } catch (e) { /* ignore */ }
    try { await sb.auth.signOut({ scope: 'local' }); } catch (e) { /* ignore */ }
    location.reload();
  }
  function signedOutNotice() {
    let limit = '';
    try { limit = sessionStorage.getItem('by_signed_out') || ''; sessionStorage.removeItem('by_signed_out'); } catch (e) { /* ignore */ }
    if (!limit) return;
    showNoticeHTML(`You were signed out in this browser because your plan allows <b>${esc(users(limit))}</b> at a time, and your account was just signed in on another browser. Sign in again to use it here (the other browser is then signed out). Need more users? <button type="button" class="link-btn" data-contact>Contact us for a custom plan</button>.`);
  }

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
          const r = await fetch(cfg ? `/api/premium?f=${encodeURIComponent(f)}` : `/api/_premium/${f}`, { headers: token ? { Authorization: `Bearer ${token}`, ...deviceHeaders() } : {} });
          if (r.status === 409) { const j = await r.json().catch(() => ({})); if (j.code === 'signed_out_elsewhere') { signedOutElsewhere(j.limit); throw new Error('Signed in on another browser.'); } }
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

  function showNotice(text) { showNoticeHTML(esc(text)); }
  function showNoticeHTML(html) {
    const list = $('notice-list'); if (!list) return;
    const d = document.createElement('div'); d.className = 'notice notice-warn';
    d.innerHTML = `<span>${html}</span><button type="button" class="notice-x" aria-label="Dismiss">&times;</button>`;
    d.querySelector('.notice-x').onclick = () => d.remove();
    d.querySelectorAll('[data-contact]').forEach(b => b.onclick = openContact);
    list.prepend(d);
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
      <div id="m-email-step"><input type="email" id="m-email" placeholder="you@firm.com" autocomplete="email" aria-label="Email address">
        <button type="button" class="btn-run wide" id="m-send">Email me a sign-in code</button></div>
      <div id="m-code-step" style="display:none"><p class="modal-sub" id="m-code-msg"></p>
        <input type="text" id="m-code" inputmode="numeric" maxlength="8" placeholder="6-digit code" autocomplete="one-time-code" aria-label="Code from the email">
        <button type="button" class="btn-run wide" id="m-verify">Sign in</button></div>
      <p class="modal-err" id="m-err"></p>
      <p class="modal-fine">Your GST files are still read only in your browser. Signing in only tells us who you are and your plan. By signing in you agree to our <a href="https://www.boltyards.com/gst-reconciliation/terms" target="_blank" rel="noopener">Terms</a> and <a href="https://www.boltyards.com/privacy" target="_blank" rel="noopener">Privacy Policy</a>.</p>`);
    const err = t => { m.querySelector('#m-err').textContent = t || ''; };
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
      m.querySelector('#m-code-msg').textContent = `We sent a sign-in code to ${email}. Type it below (the email may take a minute to arrive; check spam if you can't see it).`;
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
  // ── Upgrade: what Pro gives, the two plans (Yearly picked), one pay button ──
  const TICK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
  const PRO_FEATURES = [
    ['2B vs Books, bill by bill', 'Import your purchases from Tally, see every missing or mismatched invoice, and send them back to Tally with the right supplier ledger. It remembers each supplier for next month.'],
    ['Sales vs GSTR-1', 'Catch sales missed or over-reported in GSTR-1 before your client hears about it.'],
    ['ITC check: 3B vs 2B vs books', 'Credit claimed, available and booked, side by side, month by month.'],
    ['GST ledgers in one place', 'Cash and credit ledger balances read straight from the portal.'],
    ['GSTR-9 workings', 'Outward supplies by rate, tables 4, 5 and 17, and GSTR-1 against 3B for the year.'],
  ];
  function openUpgrade() {
    if (!session) return openSignIn();
    const amt = v => { const n = /^[0-9]+(\.[0-9]+)?$/.test(String(v || '')) ? Number(v) : NaN; return isFinite(n) && n > 0 ? n : 0; };
    const inr = v => '₹' + v.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 });
    const withGst = v => (cfg.gstOnTop ? Math.round(v * 118) / 100 : v);
    const mo = amt(cfg.prices.monthly), yr = amt(cfg.prices.yearly);
    const saved = mo && yr && mo * 12 > yr ? mo * 12 - yr : 0;
    const plusGst = cfg.gstOnTop ? '<small> + GST</small>' : '';
    const trialLeft = ent && ent.reason === 'trial' && ent.trialEndsAt ? daysLeft(ent.trialEndsAt) : null;
    const card = (key, title, price, per, lines, extra) => price ? `
      <button type="button" class="up-plan${key === 'yearly' ? ' best' : ''}" data-plan="${key}" role="radio" aria-checked="false">
        ${key === 'yearly' ? '<span class="up-ribbon">Best value</span>' : ''}
        <span class="up-radio" aria-hidden="true"></span>
        <span class="up-name">${title}</span>
        <span class="up-price">${inr(price)}${plusGst}<small> / ${per}</small></span>
        ${extra || ''}
        <span class="up-meta">${lines}</span>
      </button>` : '';
    const m = modal(`<div class="up">
      <div class="up-pitch">
        <span class="up-kicker">Bolt Yards Pro</span>
        <h3>Finish GST reconciliation in minutes, not days</h3>
        <ul class="up-feats">${PRO_FEATURES.map(([t, d]) => `<li><span class="up-tick">${TICK}</span><div><b>${esc(t)}</b><p>${esc(d)}</p></div></li>`).join('')}</ul>
        <div class="up-trust"><span>${TICK} Your GST files never leave your browser</span><span>${TICK} Cancel any time from Manage plan</span></div>
      </div>
      <div class="up-buy">
        <h4>Choose your plan</h4>
        ${trialLeft != null ? `<p class="up-trial">Your free trial ends in <b>${trialLeft} day${trialLeft === 1 ? '' : 's'}</b>. Pick a plan to keep Pro.</p>` : ''}
        <div class="up-plans" role="radiogroup" aria-label="Plan">
          ${card('yearly', 'Yearly', yr, 'year', `${cfg.gstOnTop ? inr(withGst(yr)) + ' incl. GST · ' : ''}Up to 3 active users at a time`,
            `${saved ? `<span class="up-save">Save close to 20% · ${inr(saved)} less than monthly</span>` : ''}<span class="up-equiv">Just ${inr(Math.round(yr / 12))} a month${cfg.gstOnTop ? ' + GST' : ''}</span>`)}
          ${card('monthly', 'Monthly', mo, 'month', `${cfg.gstOnTop ? inr(withGst(mo)) + ' incl. GST · ' : ''}1 active user`)}
        </div>
        <button type="button" class="up-go" id="m-pay">Continue to payment</button>
        <p class="modal-err" id="m-err"></p>
        <p class="up-custom">Need more users or a plan for your firm? <button type="button" class="link-btn" id="m-custom">Talk to us about a custom plan</button></p>
        <div class="pay-secure">
          <p class="pay-by">Payments secured by <a href="https://razorpay.com/" target="_blank" rel="noopener"><img src="src/pay/razorpay.svg" alt="Razorpay" class="pay-rzp"></a></p>
          <div class="pay-logos" aria-label="Pay by UPI, Visa, Mastercard or RuPay cards, or net banking">
            <img src="src/pay/upi.svg" alt="UPI" class="pl-upi"><img src="src/pay/visa.svg" alt="Visa" class="pl-visa"><img src="src/pay/mastercard.svg" alt="Mastercard" class="pl-mc"><img src="src/pay/rupay.svg" alt="RuPay" class="pl-rupay">
          </div>
        </div>
        <p class="modal-fine">${cfg.gstOnTop ? 'Prices are before 18% GST. ' : ''}GST invoice by email. Renews automatically until you cancel. <a href="https://www.boltyards.com/gst-reconciliation/terms" target="_blank" rel="noopener">Terms</a> · <a href="https://www.boltyards.com/refund-policy" target="_blank" rel="noopener">Refunds &amp; cancellation</a></p>
      </div></div>`);
    m.querySelector('.modal').classList.add('modal-up');
    let pick = yr ? 'yearly' : 'monthly';
    const go = m.querySelector('#m-pay');
    const select = key => {
      pick = key;
      m.querySelectorAll('.up-plan').forEach(c => { const on = c.dataset.plan === key; c.classList.toggle('on', on); c.setAttribute('aria-checked', String(on)); });
      const v = key === 'yearly' ? yr : mo;
      go.textContent = v ? `Continue to payment · ${inr(withGst(v))}` : 'Continue to payment';
    };
    m.querySelectorAll('.up-plan').forEach(c => c.onclick = () => select(c.dataset.plan));
    select(pick);
    go.onclick = async () => { go.disabled = true; const t = go.textContent; go.textContent = 'Opening Razorpay…'; await checkout(pick, m); go.disabled = false; go.textContent = t; };
    m.querySelector('#m-custom').onclick = openContact;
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

  // ── custom plan enquiry → Bolt Yards inbox ─────────────────────────────
  function openContact() {
    const mail = (session && session.user && session.user.email) || '';
    const m = modal(`<h3>Custom plan</h3><p class="modal-sub">More users, a team or a firm? Tell us a little and we’ll get in touch.</p>
      <form id="m-contact" class="contact-form" novalidate>
        <label>Your name<input name="name" maxlength="80" autocomplete="name" required></label>
        <label>Organisation<input name="organisation" maxlength="100" autocomplete="organization" required></label>
        <label>Email<input name="email" type="email" maxlength="120" autocomplete="email" value="${esc(mail)}" required></label>
        <label>Phone<input name="phone" type="tel" inputmode="tel" maxlength="20" autocomplete="tel" placeholder="98765 43210" required></label>
        <label>Number of users (about)<input name="users" type="number" min="1" max="10000" inputmode="numeric" placeholder="e.g. 8" required></label>
        <label>Anything else <span class="opt">(optional)</span><textarea name="message" rows="3" maxlength="1000"></textarea></label>
        <label class="hp">Leave this empty<input name="_honey" tabindex="-1" autocomplete="off"></label>
        <button type="submit" class="btn-run wide" id="m-send-contact">Send</button>
      </form><p class="modal-err" id="m-err"></p>`);
    const f = m.querySelector('#m-contact'), err = t => { m.querySelector('#m-err').textContent = t || ''; };
    f.onsubmit = async e => {
      e.preventDefault(); err('');
      const v = n => f.elements[n].value.trim();
      if (v('name').length < 2) return err('Please enter your name.');
      if (v('organisation').length < 2) return err('Please enter your organisation.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v('email'))) return err('Please enter a valid email address.');
      if (!/^\+?[0-9][0-9\s\-()]{6,17}$/.test(v('phone'))) return err('Please enter a valid phone number.');
      if (!(Number(v('users')) >= 1)) return err('Please enter about how many people will use it.');
      if (v('_honey')) { m.querySelector('.modal').innerHTML = '<h3>Thank you</h3>'; return; }
      const btn = f.querySelector('#m-send-contact'); btn.disabled = true; btn.textContent = 'Sending…';
      const payload = {
        name: v('name'), organisation: v('organisation'), email: v('email'), phone: v('phone'), users: v('users'),
        message: v('message') || '-', product: 'GST Reconciliation (gst.boltyards.com)',
        current_plan: ent ? (ent.reason === 'paid' ? `${ent.plan} (paid)` : ent.reason) : 'not signed in',
        _subject: `Custom plan enquiry: ${v('organisation')} (${v('users')} users)`,
        _template: 'table', _captcha: 'false',
        _autoresponse: `Hi ${v('name')}, thanks for asking about a custom plan for GST Reconciliation. We will get in touch with you shortly. - Team Bolt Yards`,
      };
      try {
        const r = await fetch(`https://formsubmit.co/ajax/${CONTACT_TO}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(payload) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || j.success === false || j.success === 'false') throw new Error(j.message || 'failed');
        m.querySelector('.modal').innerHTML = `<button type="button" class="modal-x" aria-label="Close">&times;</button><h3>Thank you, ${esc(v('name').split(' ')[0])}!</h3>
          <p class="modal-sub">We’ve received your request and will get in touch soon, usually within one working day. A confirmation is on its way to ${esc(v('email'))}.</p>
          <button type="button" class="btn-run wide" id="m-done">Close</button>`;
        m.querySelector('.modal-x').onclick = closeModal; m.querySelector('#m-done').onclick = closeModal;
      } catch (x) {
        err(`We couldn’t send this just now. Please try again, or write to ${CONTACT_TO}.`);
        btn.disabled = false; btn.textContent = 'Send';
      }
    };
    f.elements.name.focus();
  }

  function loadRazorpay() {
    if (window.Razorpay) return Promise.resolve();
    return new Promise((ok, bad) => { const s = document.createElement('script'); s.src = 'https://checkout.razorpay.com/v1/checkout.js'; s.onload = ok; s.onerror = () => bad(new Error('Could not load Razorpay.')); document.head.appendChild(s); });
  }

  async function api(path, body) {
    const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${session.access_token}`, ...deviceHeaders(), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (r.status === 409 && j.code === 'signed_out_elsewhere') { signedOutElsewhere(j.limit); throw new Error('Signed in on another browser.'); }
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
    signedOutNotice();
    await refresh();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  window.BoltAuth = { openSignIn, openUpgrade, openContact };
})();
