/**
 * gstr3b-ui.js
 * "File 3B": the month's tax payable from GSTR-1 (with 1A), the ITC from
 * GSTR-2B, the credit and cash ledger balances, then which credit pays which tax
 * (the statutory order, see itcutil.js) and table 6.1 ready to key in. Opened by
 * the calculator button under the GSTR-3B upload box; everything is filled from
 * the files and ledgers loaded and every figure can be changed. Nothing is sent
 * anywhere and nothing is filed.
 *
 * Liability and credit are the figures as the returns report them, so credit
 * and debit notes are already inside them. ITC on reverse-charge supplies is
 * taken to reach the credit ledger only after the return is filed, so it is not
 * used to pay this month's tax (an assumption: the panel says so).
 */

const W_HEADS = [['igst', 'Integrated tax'], ['cgst', 'Central tax'], ['sgst', 'State/UT tax'], ['cess', 'Cess']];
const W_FIELDS = [
  ['liab', 'Tax payable (other than reverse charge)'],
  ['rcm', 'Reverse-charge tax'],
  ['interest', 'Interest'],
  ['fee', 'Late fee'],
  ['ledger', 'Credit ledger balance'],
  ['itcNew', 'ITC added by this return'],
  ['cash', 'Cash ledger balance'],
];
let wResult = null;

const wNum = v => { const n = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
const wIn = (f, h) => document.getElementById(`w-${f}-${h}`);

function wBuildForm() {
  const box = document.getElementById('w-form');
  if (!box || box.dataset.built) return;
  box.dataset.built = '1';
  box.innerHTML = `<div style="overflow-x:auto"><table class="bk-table sm-table w-inputs"><thead><tr><th></th>${W_FIELDS.map(([, l]) => `<th class="num">${esc(l)}</th>`).join('')}</tr></thead><tbody>${
    W_HEADS.map(([h, name]) => `<tr><td><b>${name}</b></td>${W_FIELDS.map(([f]) =>
      f === 'fee' && (h === 'igst' || h === 'cess') ? '<td class="num">—</td>' :
      `<td class="num"><input type="text" inputmode="decimal" class="w-in" id="w-${f}-${h}" value="" placeholder="0" aria-label="${esc(f + ' ' + name)}"></td>`).join('')}</tr>`).join('')
  }</tbody></table></div>`;
  box.querySelectorAll('.w-in').forEach(i => i.addEventListener('input', () => { i.dataset.edited = '1'; wCompute(); }));
}

function wRead() {
  const grab = f => Object.fromEntries(W_HEADS.map(([h]) => { const el = wIn(f, h); return [h, el ? wNum(el.value) : 0]; }));
  const ledger = grab('ledger'), itcNew = grab('itcNew');
  return {
    liab: grab('liab'), rcm: grab('rcm'), interest: grab('interest'), fee: grab('fee'),
    credit: Object.fromEntries(W_HEADS.map(([h]) => [h, ledger[h] + itcNew[h]])),
    cash: grab('cash'),
    ledger, itcNew,
  };
}

function wSet(f, vals, force) {
  W_HEADS.forEach(([h]) => {
    const el = wIn(f, h);
    if (!el || (el.dataset.edited && !force)) return;     // never overwrite what the user typed
    el.value = vals && vals[h] ? String(Math.round(vals[h] * 100) / 100) : '';
  });
}

/** From a GSTR-3B JSON: tax payable, reverse charge, interest, late fee, and the ITC this return adds. */
function wFrom3B(raw) {
  const d = (raw && raw.data) || raw || {};
  const sup = d.sup_details || {};
  const H = o => ({ igst: wNum(o && o.iamt), cgst: wNum(o && o.camt), sgst: wNum(o && o.samt), cess: wNum(o && o.csamt) });
  const add = (a, b) => Object.fromEntries(Object.keys(a).map(k => [k, a[k] + b[k]]));
  const net = (d.itc_elg || {}).itc_net;
  const intr = (d.intr_ltfee || {}).intr_details, lt = (d.intr_ltfee || {}).ltfee_details;
  return {
    liab: add(H(sup.osup_det), H(sup.osup_zero)),
    rcm: H(sup.isup_rev),
    interest: H(intr),
    fee: H(lt),
    itcNew: net ? H(net) : null,
  };
}

function wMoney(n) { return n === null || n === undefined ? '—' : money(n); }

function wRenderResult(r, inp) {
  const out = document.getElementById('w-results');
  const t = r.table61;
  const row = ([h, name]) => {
    const x = t[h];
    const otherCash = Math.round((x.cashTax - x.rcm) * 100) / 100;
    return `<tr><td><b>${name}</b></td><td class="num">${wMoney(x.payable)}</td>
      <td class="num">${wMoney(x.byIgst)}</td><td class="num">${wMoney(x.byCgst)}</td><td class="num">${wMoney(x.bySgst)}</td><td class="num">${wMoney(x.byCess)}</td>
      <td class="num">${wMoney(otherCash)}</td><td class="num">${wMoney(x.cashInterest)}</td><td class="num">${wMoney(x.cashFee)}</td></tr>`;
  };
  const rcmRows = W_HEADS.filter(([h]) => t[h].rcm).map(([h, name]) => `<tr><td><b>${name}</b></td><td class="num">${wMoney(t[h].rcm)}</td><td class="num" colspan="4">Cash only</td><td class="num">${wMoney(t[h].rcm)}</td><td class="num">—</td><td class="num">—</td></tr>`).join('');
  const leftover = W_HEADS.map(([h, name]) => `<tr><td><b>${name}</b></td><td class="num">${wMoney(inp.credit[h])}</td><td class="num">${wMoney(Math.round((inp.credit[h] - r.creditLeft[h]) * 100) / 100)}</td><td class="num">${wMoney(r.creditLeft[h])}</td>
      <td class="num">${wMoney(inp.cash[h])}</td><td class="num">${wMoney(r.cashNeeded[h])}</td><td class="num${r.shortfall[h] > 0 ? ' neg' : ''}">${r.shortfall[h] > 0 ? wMoney(r.shortfall[h]) : '—'}</td></tr>`).join('');
  out.innerHTML = `
    ${r.warnings.length ? r.warnings.map(w => `<div class="notice notice-warn"><span>${esc(w)}</span></div>`).join('') : ''}
    <div class="table-wrap" style="margin-top:12px"><div class="table-header"><h3>Table 6.1 · Payment of tax</h3></div>
      <div style="overflow-x:auto"><table class="bk-table sm-table"><thead>
        <tr><th rowspan="2">Description</th><th class="num" rowspan="2">Tax payable</th><th class="num" colspan="4" style="text-align:center">Paid through ITC</th><th class="num" rowspan="2">Tax paid in cash</th><th class="num" rowspan="2">Interest in cash</th><th class="num" rowspan="2">Late fee in cash</th></tr>
        <tr><th class="num">Integrated</th><th class="num">Central</th><th class="num">State/UT</th><th class="num">Cess</th></tr>
      </thead><tbody>
        <tr><td colspan="9"><i>Other than reverse charge</i></td></tr>${W_HEADS.map(row).join('')}
        ${rcmRows ? `<tr><td colspan="9"><i>Reverse charge</i></td></tr>${rcmRows}` : ''}
      </tbody></table></div></div>
    <div class="table-wrap" style="margin-top:12px"><div class="table-header"><h3>Balances after this return</h3></div>
      <div style="overflow-x:auto"><table class="bk-table sm-table"><thead><tr><th>Head</th><th class="num">Credit available</th><th class="num">Credit used</th><th class="num">Credit left</th><th class="num">Cash balance</th><th class="num">Cash needed</th><th class="num">Deposit before filing</th></tr></thead>
      <tbody>${leftover}</tbody></table></div></div>
    <details class="table-wrap bk-details" open><summary>How this was worked out<span class="bk-badge ${r.checks.every(c => c.ok) ? 'ok' : 'bad'}">${r.checks.every(c => c.ok) ? 'Checks pass' : 'A check failed'}</span></summary>
      <ol class="w-steps">${r.steps.map(s => `<li>${esc(s.text)} <span class="bk-note" style="display:inline;margin:0">(${esc(s.ref)})</span></li>`).join('') || '<li>Nothing to pay.</li>'}</ol>
      <ul class="w-steps">${r.checks.map(c => `<li>${c.ok ? '✓' : '✗'} ${esc(c.text)}</li>`).join('')}</ul>
    </details>
    <div style="margin-top:12px"><button type="button" class="btn-reset" id="w-csv">Download table 6.1 (CSV)</button></div>`;
  document.getElementById('w-csv').addEventListener('click', wDownloadCsv);
}

function wCompute() {
  const out = document.getElementById('w-results');
  if (!out) return;
  const inp = wRead();
  const any = ['liab', 'rcm', 'interest', 'fee', 'ledger', 'itcNew', 'cash'].some(f => W_HEADS.some(([h]) => wNum((wIn(f, h) || {}).value)));
  if (!any) { out.innerHTML = '<p class="bk-note">Enter the figures above, or fill them from a loaded GSTR-3B and the ledgers.</p>'; wResult = null; return; }
  wResult = { r: ItcUtil.utilise(inp), inp };
  wRenderResult(wResult.r, wResult.inp);
}

function wDownloadCsv() {
  if (!wResult) return;
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['Description', 'Tax payable', 'ITC Integrated', 'ITC Central', 'ITC State/UT', 'ITC Cess', 'Tax in cash', 'Interest in cash', 'Late fee in cash'].map(q).join(',')];
  W_HEADS.forEach(([h, name]) => { const x = wResult.r.table61[h]; lines.push([name, x.payable, x.byIgst, x.byCgst, x.bySgst, x.byCess, Math.round((x.cashTax - x.rcm) * 100) / 100, x.cashInterest, x.cashFee].map(q).join(',')); });
  W_HEADS.forEach(([h, name]) => { const x = wResult.r.table61[h]; if (x.rcm) lines.push([name + ' (reverse charge)', x.rcm, '', '', '', '', x.rcm, '', ''].map(q).join(',')); });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
  a.download = 'GSTR3B_table_6_1.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ── the month's figures from the files loaded above ───────────────────────
const W_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const wFp = label => { const m = /^([A-Za-z]{3})-(\d{2})$/.exec(label || ''); const i = m ? W_MON.indexOf(m[1]) : -1; return i < 0 ? '' : String(i + 1).padStart(2, '0') + '20' + m[2]; };

/** GSTR-1 tax payable by head, credit notes taken off (the file the extension builds already includes 1A and amendments). */
function wFromR1(raw) {
  const t = parseGSTR1(raw);
  const m = Object.values(t)[0];
  if (!m) return null;
  const cess = [];
  const itm = x => wNum((x.itm_det || {}).csamt);
  (raw.b2b || []).forEach(s => (s.inv || []).forEach(i => (i.itms || []).forEach(x => cess.push(itm(x)))));
  (raw.b2cs || []).forEach(r => cess.push(wNum(r.csamt)));
  (raw.b2cl || []).forEach(r => (r.inv || []).forEach(i => (i.itms || []).forEach(x => cess.push(itm(x)))));
  (raw.exp || []).forEach(r => (r.inv || []).forEach(i => (i.itms || []).forEach(x => cess.push(itm(x)))));
  (raw.cdnr || []).forEach(s => (s.nt || []).forEach(n => (n.itms || []).forEach(x => cess.push(-itm(x)))));
  (raw.cdnur || []).forEach(n => (n.itms || []).forEach(x => cess.push(-itm(x))));
  if (raw.liab_adj) cess.push(wNum(raw.liab_adj.csamt));
  return { igst: m.igst, cgst: m.cgst, sgst: m.sgst, cess: Math.round(cess.reduce((a, b) => a + b, 0) * 100) / 100, gstr1a: m.gstr1a || null };
}

function wMonths() {
  const set = new Set();
  ['r1', '2b', '3b'].forEach(k => Object.keys(files[k] || {}).forEach(l => set.add(l)));
  return [...set].sort((a, b) => monthSortKey(a) - monthSortKey(b));
}

let wSelected = '';
let wWanted = '';      // a month the extension asked for before its files had finished loading
function wPrefill() {
  const label = wSelected;
  const status = [];
  const chip = (ok, text) => status.push(`<span class="bk-badge ${ok ? 'ok' : 'warn'}">${esc(text)}</span>`);
  if (!label) { document.getElementById('w-status').innerHTML = ''; wCompute(); return; }
  const r1 = files.r1 && files.r1[label];
  if (r1) {
    const v = wFromR1(r1.data);
    if (v) { wSet('liab', v); chip(true, v.gstr1a && v.gstr1a.state === 'unverified' ? 'GSTR-1 loaded, 1A not checked' : 'GSTR-1' + (v.gstr1a ? ' + 1A' : '') + ' loaded'); }
  } else chip(false, 'GSTR-1 not loaded');
  const fp = wFp(label);
  const raw2b = Object.values(files['2b'] || {}).map(f => f.data);
  if (files['2b'] && files['2b'][label]) {
    const m = BooksRecon.itc2BMonths(raw2b).get(fp);
    if (m) {
      const H = ['igst', 'cgst', 'sgst', 'cess'];
      const net = Object.fromEntries(H.map(h => [h, Math.round((m.available[h] - (m.reversalFound ? m.reversal[h] : 0)) * 100) / 100]));
      wSet('itcNew', net); wSet('rcm', m.rcm);
      chip(true, 'GSTR-2B loaded');
      const rcmItc = H.reduce((t, h) => t + m.rcm[h], 0);
      if (rcmItc > 0.005) chip(true, `Reverse charge ${money(rcmItc)}: its ITC comes after filing`);
      if (m.notAvailable && H.some(h => m.notAvailable[h])) chip(true, 'ITC not available left out');
    }
  } else chip(false, 'GSTR-2B not loaded');
  const credit = typeof ledgerMerged === 'function' ? ledgerMerged('credit') : null;
  const cash = typeof ledgerMerged === 'function' ? ledgerMerged('cash') : null;
  const last = m => (m ? (m.rows.length ? m.rows[m.rows.length - 1] : { bal: m.opening, iso: '' }) : null);
  const dm = iso => (iso ? `${iso.slice(8)}/${iso.slice(5, 7)}` : '');
  if (credit) { const l = last(credit); wSet('ledger', l.bal); chip(true, `Credit ledger${l.iso ? ' as on ' + dm(l.iso) : ''}`); } else chip(false, 'Credit ledger not loaded');
  if (cash) { const l = last(cash); wSet('cash', l.bal); chip(true, `Cash ledger${l.iso ? ' as on ' + dm(l.iso) : ''}`); } else chip(false, 'Cash ledger not loaded');
  document.getElementById('w-status').innerHTML = status.join('');
  wCompute();
}

function wRefreshSources() {
  const sel = document.getElementById('w-month');
  if (!sel) return;
  const months = wMonths();
  sel.innerHTML = months.map(m => `<option value="${esc(m)}">${esc(m)}</option>`).join('');
  if (wWanted && months.includes(wWanted)) { wSelected = wWanted; wWanted = ''; }
  if (!months.includes(wSelected)) wSelected = months[months.length - 1] || '';
  sel.value = wSelected; sel.disabled = !months.length;
  document.getElementById('w-fill3b').disabled = !Object.keys(files['3b'] || {}).length;
  document.getElementById('w-fillLedger').disabled = typeof ledgerFiles === 'undefined' || !ledgerFiles.length;
  document.getElementById('w-hint').textContent = months.length
    ? 'Filled from the returns and ledgers loaded; change any figure.'
    : 'Load GSTR-1 and GSTR-2B for the month and the ledgers, or use "Prepare GSTR-3B" in the extension.';
  wPrefill();
}

function wOpen(open) {
  const panel = document.getElementById('card-3bwork'), btn = document.getElementById('btn-file3b');
  const show = open === undefined ? panel.style.display === 'none' : open;
  panel.style.display = show ? 'block' : 'none';
  btn.setAttribute('aria-expanded', String(show));
  if (show) { wRefreshSources(); panel.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
}

document.addEventListener('DOMContentLoaded', () => {
  if (!document.getElementById('card-3bwork')) return;
  wBuildForm(); wRefreshSources(); wCompute();
  document.getElementById('btn-file3b').addEventListener('click', () => wOpen());
  document.getElementById('w-month').addEventListener('change', e => {
    wSelected = e.target.value;
    document.querySelectorAll('.w-in').forEach(i => { delete i.dataset.edited; });   // a new month starts from its own figures
    wPrefill();
  });
  document.getElementById('w-fill3b').addEventListener('click', () => {
    const f = (files['3b'] || {})[wSelected];
    if (!f) return;
    const v = wFrom3B(f.data);
    wSet('liab', v.liab, true); wSet('rcm', v.rcm, true); wSet('interest', v.interest, true); wSet('fee', v.fee, true); wSet('itcNew', v.itcNew, true);
    wCompute();
  });
  document.getElementById('w-fillLedger').addEventListener('click', () => {
    document.querySelectorAll('#w-form [id^="w-ledger-"], #w-form [id^="w-cash-"]').forEach(i => { delete i.dataset.edited; });
    wPrefill();
  });
  document.getElementById('w-reset').addEventListener('click', () => { document.querySelectorAll('.w-in').forEach(i => { i.value = ''; delete i.dataset.edited; }); wPrefill(); });
  // The extension's "Prepare GSTR-3B" run asks for this panel to open on its month.
  window.addEventListener('message', e => {
    if (e.source !== window || e.origin !== location.origin || !e.data || e.data.type !== 'GSTR_PREPARE_3B') return;
    const label = `${W_MON[Number(e.data.month) - 1]}-${String(e.data.year).slice(2)}`;
    wWanted = label;
    wOpen(true);          // opens and refreshes; a month still loading is picked up as its files arrive
  });
});

(function () {
  const original = refreshBooksControls;
  refreshBooksControls = function () { original(); if (typeof wRefreshSources === 'function') wRefreshSources(); };
  const l = refreshLedgers;
  refreshLedgers = function () { l(); if (typeof wRefreshSources === 'function' && document.getElementById('w-month')) wRefreshSources(); };
})();
