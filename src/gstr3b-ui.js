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

const wR2 = n => Math.round(n * 100) / 100 + 0;

/**
 * Table 6.1 exactly as the portal lays it out (columns 6 to 19; 2 to 5 are the
 * totals and earlier-return payments, not needed here). Cells the portal greys
 * out are null: ITC of another head can't pay CGST/SGST tax, no late fee on
 * IGST or cess, cess ITC pays only cess.
 *   6 net tax payable, reverse charge   7 other than reverse charge
 *   8-11 paid through ITC (Integrated, Central, State/UT, Cess)
 *   12 = 7-8-9-10-11 other tax in cash   13 reverse-charge tax in cash
 *   14 interest payable  15 interest in cash  16 late fee payable  17 late fee in cash
 *   18 utilizable cash balance   19 additional cash required
 */
function w61Rows(r, inp) {
  return W_HEADS.map(([h, name]) => {
    const x = r.table61[h];
    const cash12 = wR2(x.cashTax - x.rcm);
    const needed = wR2(cash12 + x.rcm + x.cashInterest + x.cashFee);
    const bal = inp.cash[h] || 0;
    const fee = h === 'cgst' || h === 'sgst';
    return {
      h, name,
      c6: x.rcm, c7: x.payable,
      c8: h === 'cess' ? null : x.byIgst,
      c9: h === 'igst' || h === 'cgst' ? x.byCgst : null,
      c10: h === 'igst' || h === 'sgst' ? x.bySgst : null,
      c11: h === 'cess' ? x.byCess : null,
      c12: cash12, c13: x.rcm, c14: x.cashInterest, c15: x.cashInterest,
      c16: fee ? x.cashFee : null, c17: fee ? x.cashFee : null,
      c18: wR2(Math.min(bal, needed)), c19: wR2(Math.max(0, needed - bal)),
    };
  });
}

function wRenderResult(r, inp) {
  const out = document.getElementById('w-results');
  const rows = w61Rows(r, inp);
  const cell = v => (v === null ? '<td class="w-na"></td>' : `<td class="num">${wMoney(v)}</td>`);
  const body = rows.map(x => `<tr><td><b>${x.name}</b></td>${[x.c6, x.c7, x.c8, x.c9, x.c10, x.c11, x.c12, x.c13, x.c14, x.c15, x.c16, x.c17, x.c18, x.c19].map(cell).join('')}</tr>`).join('');
  const leftover = W_HEADS.map(([h, name]) => `<tr><td><b>${name}</b></td><td class="num">${wMoney(inp.credit[h])}</td><td class="num">${wMoney(wR2(inp.credit[h] - r.creditLeft[h]))}</td><td class="num">${wMoney(r.creditLeft[h])}</td></tr>`).join('');
  out.innerHTML = `
    ${r.warnings.length ? r.warnings.map(w => `<div class="notice notice-warn"><span>${esc(w)}</span></div>`).join('') : ''}
    <div class="table-wrap" style="margin-top:12px"><div class="table-header"><h3>Table 6.1 · Payment of tax</h3></div>
      <div style="overflow-x:auto"><table class="bk-table sm-table w-61"><thead>
        <tr><th rowspan="2">Description</th><th colspan="2" style="text-align:center">Net tax payable</th><th colspan="4" style="text-align:center">Paid through ITC</th>
          <th rowspan="2" class="num">Other than reverse charge, tax in cash</th><th rowspan="2" class="num">Reverse charge, tax in cash</th>
          <th rowspan="2" class="num">Interest payable</th><th rowspan="2" class="num">Interest in cash</th><th rowspan="2" class="num">Late fee payable</th><th rowspan="2" class="num">Late fee in cash</th>
          <th rowspan="2" class="num">Utilizable cash balance</th><th rowspan="2" class="num">Additional cash required</th></tr>
        <tr><th class="num">Reverse charge</th><th class="num">Other than reverse charge</th><th class="num">Integrated</th><th class="num">Central</th><th class="num">State/UT</th><th class="num">Cess</th></tr>
        <tr class="w-colno"><th>1</th><th>6</th><th>7</th><th>8</th><th>9</th><th>10</th><th>11</th><th>12</th><th>13</th><th>14</th><th>15</th><th>16</th><th>17</th><th>18</th><th>19</th></tr>
      </thead><tbody>${body}</tbody></table></div>
      <p class="bk-note bk-fold" style="padding:0 14px">Laid out like the portal's table 6.1; grey cells are not available there. Column 12 is column 7 less columns 8 to 11. Utilizable cash balance is the cash ledger balance of that head, up to what is needed (columns 12, 13, 15 and 17); additional cash required is the rest, to be deposited before filing. The cash ledger balance is taken as one figure per head, not split between tax, interest and fee.</p></div>
    <div class="table-wrap" style="margin-top:12px"><div class="table-header"><h3>Credit after this return</h3></div>
      <div style="overflow-x:auto"><table class="bk-table sm-table"><thead><tr><th>Head</th><th class="num">Credit available (incl. this month)</th><th class="num">Credit used</th><th class="num">Credit left</th></tr></thead>
      <tbody>${leftover}</tbody></table></div></div>
    <details class="table-wrap bk-details" open><summary>How this was worked out<span class="bk-badge ${r.checks.every(c => c.ok) ? 'ok' : 'bad'}">${r.checks.every(c => c.ok) ? 'Checks pass' : 'A check failed'}</span></summary>
      <ol class="w-steps">${r.steps.map(s => `<li>${esc(s.text)} <span class="bk-note" style="display:inline;margin:0">(${esc(s.ref)})</span></li>`).join('') || '<li>Nothing to pay.</li>'}</ol>
      <ul class="w-steps">${r.checks.map(c => `<li>${c.ok ? '✓' : '✗'} ${esc(c.text)}</li>`).join('')}</ul>
    </details>
    ${wPortalBox(inp)}
    <div id="w-fill-msg" class="notice-list"></div>`;
  document.getElementById('w-csv').addEventListener('click', wDownloadCsv);
  const fb = document.getElementById('w-fill61'); if (fb) fb.addEventListener('click', () => wFillPortal(false));
}

/**
 * The portal fills table 6.1 by itself when you press "Proceed to payment".
 * Compare that auto-fill with ours: only when ours leaves less cash to pay is
 * there a reason to change the portal's figures, and only then is the fill
 * button offered.
 */
function wPortalBox(inp) {
  const c = ItcUtil.compareWithPortal(inp);
  const csv = '<button type="button" class="btn-reset" id="w-csv">Download table 6.1 (CSV)</button>';
  const how = `<p class="bk-note" style="margin:6px 0 0">Open this month's GSTR-3B on the portal and press <b>Proceed to payment</b> first. This only types the ITC figures into the portal's table 6.1; it does not save, offset or file. Check the page, then use the portal's own buttons.</p>`;
  const H = [['igst', 'IGST'], ['cgst', 'CGST'], ['sgst', 'SGST'], ['cess', 'Cess']];
  const rcm = h => Number((inp.rcm || {})[h]) || 0;
  const cmpTable = `<table class="bk-table sm-table" style="margin-top:8px"><thead><tr><th>Tax in cash (other than reverse charge)</th>${H.map(([, n]) => `<th class="num">${n}</th>`).join('')}<th class="num">Total</th></tr></thead><tbody>
      <tr><td>Portal's auto-fill</td>${H.map(([h]) => `<td class="num">${wMoney(wR2(c.portal.cashTax[h] - rcm(h)))}</td>`).join('')}<td class="num">${wMoney(c.portalCash)}</td></tr>
      <tr><td>This working</td>${H.map(([h]) => `<td class="num">${wMoney(wR2(c.ours.cashTax[h] - rcm(h)))}</td>`).join('')}<td class="num"><b>${wMoney(c.oursCash)}</b></td></tr></tbody></table>`;
  if (c.saving >= 0.5) {
    return `<div class="w-cmp better"><b>This working saves ₹${money(c.saving)} in cash compared with the portal's own auto-fill.</b>
      <span>The portal puts leftover IGST credit on Central tax first; here it goes where it avoids cash. Fill these figures into the portal to use them.</span>${cmpTable}</div>
      <div class="books-actions" style="margin-top:10px"><button type="button" class="btn-run" id="w-fill61">Fill table 6.1 on the GST portal</button>${csv}</div>${how}`;
  }
  if (c.same) {
    return `<div class="w-cmp same"><b>The portal's auto-fill gives exactly these figures.</b>
      <span>When you press Proceed to payment, the portal fills table 6.1 the same way. Nothing to change there.</span></div>
      <div class="books-actions" style="margin-top:10px">${csv}</div>`;
  }
  return `<div class="w-cmp same"><b>Same cash as the portal's auto-fill.</b>
      <span>The split of credit differs slightly (this working leaves the Central and State credit balances more even), but the cash to pay is the same. You can leave the portal's figures as they are.</span>${cmpTable}</div>
      <div class="books-actions" style="margin-top:10px">${csv}<button type="button" class="books-link" id="w-fill61">Fill these figures anyway</button></div>${how}`;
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


// ── Fill table 6.1 on the portal (through the GSTR extension, 1.18.0+) ──
const FILL61_VERSION = '1.18.0';
function wFillMsg(type, html) {
  const box = document.getElementById('w-fill-msg'); if (!box) return;
  box.innerHTML = `<div class="notice notice-${type}"><span>${html}</span></div>`;
}
async function wFillPortal(force) {
  if (!wResult) return;
  const btn = document.getElementById('w-fill61');
  const p = wResult.r.p;
  const r1 = files.r1 && files.r1[wSelected];
  const gstin = r1 && r1.data && /^[0-9A-Z]{15}$/.test(r1.data.gstin || '') ? r1.data.gstin : '';
  const payload = {
    period: wFp(wSelected), gstin, force: !!force,
    values: {
      igst_igst_amt: p.i_pdi, igst_cgst_amt: p.i_pdc, igst_sgst_amt: p.i_pds,
      cgst_igst_amt: p.c_pdi, cgst_cgst_amt: p.c_pdc,
      sgst_igst_amt: p.s_pdi, sgst_sgst_amt: p.s_pds, cess_cess_amt: p.cs_pdcs,
    },
    payable: Object.fromEntries(['igst', 'cgst', 'sgst', 'cess'].map(h => [h, wResult.r.table61[h].payable])),
  };
  if (!payload.period) return wFillMsg('error', 'Pick the month first.');
  if (Object.values(payload.values).some(v => Math.abs(v - Math.round(v)) > 0.001)) wFillMsg('warn', 'The portal takes whole rupees: amounts are rounded.');
  btn.disabled = true; const label = btn.textContent; btn.textContent = 'Filling…';
  try {
    await ensureExtension();
    if (!versionAtLeast(ext.version, FILL61_VERSION)) throw new Error(`The GSTR extension (v${ext.version}) is too old for this; update to v${FILL61_VERSION} or later.`);
    const r = await tallyRequest('fill61', payload, 45000);
    if (r && r.mismatch) {
      const hs = ['igst', 'cgst', 'sgst', 'cess'].map(h => `${h.toUpperCase()} portal ${money(r.portalPay[h])} vs here ${money(payload.payable[h])}`).join('; ');
      wFillMsg('warn', `${esc(r.reason)} ${esc(hs)}. Fix the figures here (or on the portal) and try again. <button type="button" class="books-link" id="w-fill-force">Fill anyway</button>`);
      const f = document.getElementById('w-fill-force'); if (f) f.onclick = () => wFillPortal(true);
    } else if (r && r.ok) {
      wFillMsg('info', `Typed into the portal's table 6.1 (${Object.keys(r.filled || {}).length} boxes). Check the page there, then press the portal's own Save. Nothing has been saved, offset or filed.`);
    } else {
      wFillMsg('warn', esc((r && r.reason) || 'The portal page did not take the figures.'));
    }
  } catch (e) {
    wFillMsg('error', esc(e.message));
  } finally {
    btn.disabled = false; btn.textContent = label;
  }
}

function wDownloadCsv() {
  if (!wResult) return;
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['Description', '6 Net tax payable (reverse charge)', '7 Net tax payable (other than RC)', '8 ITC Integrated', '9 ITC Central', '10 ITC State/UT', '11 ITC Cess',
    '12 Other than RC, tax in cash', '13 RC tax in cash', '14 Interest payable', '15 Interest in cash', '16 Late fee payable', '17 Late fee in cash', '18 Utilizable cash balance', '19 Additional cash required'].map(q).join(',')];
  w61Rows(wResult.r, wResult.inp).forEach(x => lines.push([x.name, x.c6, x.c7, x.c8, x.c9, x.c10, x.c11, x.c12, x.c13, x.c14, x.c15, x.c16, x.c17, x.c18, x.c19].map(q).join(',')));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([lines.join(String.fromCharCode(10))], { type: 'text/csv' }));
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
