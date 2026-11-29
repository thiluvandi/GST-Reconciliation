/**
 * gstr3b-ui.js
 * "GSTR-3B workings": which credit pays which tax (the statutory order, see
 * itcutil.js), table 6.1 ready to key in, the credit left over, and the cash to
 * deposit. Figures can be typed, or filled from a loaded GSTR-3B file and the
 * ledger balances of the ledger files loaded above. Nothing is sent anywhere.
 *
 * Liability and credit are the figures as the returns report them, so credit
 * and debit notes are already inside them.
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
  box.querySelectorAll('.w-in').forEach(i => i.addEventListener('input', wCompute));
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

function wSet(f, vals) {
  W_HEADS.forEach(([h]) => { const el = wIn(f, h); if (el) el.value = vals && vals[h] ? String(Math.round(vals[h] * 100) / 100) : ''; });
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

function wRefreshSources() {
  const sel = document.getElementById('w-from3b');
  const btn = document.getElementById('w-fill3b');
  const ledBtn = document.getElementById('w-fillLedger');
  if (!sel) return;
  const months = Object.keys(files['3b'] || {});
  const keep = sel.value;
  sel.innerHTML = months.map(m => `<option value="${esc(m)}">${esc(m)}</option>`).join('');
  if (months.includes(keep)) sel.value = keep;
  sel.disabled = btn.disabled = !months.length;
  ledBtn.disabled = typeof ledgerFiles === 'undefined' || !ledgerFiles.length;
  document.getElementById('w-hint').textContent = months.length
    ? `${months.length} GSTR-3B month${months.length === 1 ? '' : 's'} loaded: pick one to fill from.`
    : 'Type the figures, or load a GSTR-3B above to fill from it.';
}

document.addEventListener('DOMContentLoaded', () => {
  if (!document.getElementById('card-3bwork')) return;
  wBuildForm(); wRefreshSources(); wCompute();
  document.getElementById('w-fill3b').addEventListener('click', () => {
    const f = files['3b'][document.getElementById('w-from3b').value];
    if (!f) return;
    const v = wFrom3B(f.data);
    wSet('liab', v.liab); wSet('rcm', v.rcm); wSet('interest', v.interest); wSet('fee', v.fee); wSet('itcNew', v.itcNew);
    wCompute();
  });
  document.getElementById('w-fillLedger').addEventListener('click', () => {
    const credit = ledgerMerged('credit'), cash = ledgerMerged('cash');
    const last = m => (m && m.rows.length ? m.rows[m.rows.length - 1].bal : (m ? m.opening : null));
    if (credit) wSet('ledger', last(credit));
    if (cash) wSet('cash', last(cash));
    wCompute();
  });
  document.getElementById('w-reset').addEventListener('click', () => { document.querySelectorAll('.w-in').forEach(i => { i.value = ''; }); wCompute(); });
});

(function () {
  const original = refreshBooksControls;
  refreshBooksControls = function () { original(); if (typeof wRefreshSources === 'function') wRefreshSources(); };
  const l = refreshLedgers;
  refreshLedgers = function () { l(); if (typeof wRefreshSources === 'function') wRefreshSources(); };
})();
