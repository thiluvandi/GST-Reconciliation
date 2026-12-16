/**
 * gstr9-ui.js
 * The "GSTR-9 workings" card: rate-wise split, tables 4 and 5, tables 10/11
 * candidates, table 17 (HSN) and GSTR-1 vs GSTR-3B, from the GSTR-1 and
 * GSTR-3B files loaded above (engine: gstr9.js). Read only.
 *
 * Relies on globals from app.js (files, parseGSTR1 via parsers.js) and
 * books-ui.js (esc, money).
 */

let g9Late = {};          // next year's GSTR-1 files: { fp: { name, data } }
let g9Fy;                 // chosen FY (first year), undefined = latest
let g9Result = null;

const G9_DESC = {
  '4A': 'Supplies to unregistered persons (B2C)',
  '4B': 'Supplies to registered persons (B2B)',
  '4C': 'Exports with payment of tax',
  '4D': 'Supplies to SEZ with payment of tax',
  '4E': 'Deemed exports',
  '4F': 'Advances on which tax is paid, invoice not issued (net of adjustments)',
  '4G1': 'Supplies through e-commerce operators u/s 9(5)',
  '4I': 'Credit notes on 4A to 4G (−)',
  '4J': 'Debit notes on 4A to 4G (+)',
  '4K': 'Amendments, increase (+)',
  '4L': 'Amendments, decrease (−)',
  '5A': 'Exports without payment of tax',
  '5B': 'Supplies to SEZ without payment of tax',
  '5C': 'Supplies on which the recipient pays tax (reverse charge)',
  '5D': 'Exempted',
  '5E': 'Nil rated',
  '5F': 'Non-GST supply',
  '5H': 'Credit notes on 5A to 5F (−)',
  '5I': 'Debit notes on 5A to 5F (+)',
  '5J': 'Amendments, increase (+)',
  '5K': 'Amendments, decrease (−)'
};

function g9Notice(type, text) {
  const item = document.createElement('div');
  item.className = 'notice notice-' + type;
  item.innerHTML = `<span>${esc(text)}</span><button type="button" class="notice-x" aria-label="Dismiss">&times;</button>`;
  item.querySelector('.notice-x').addEventListener('click', () => item.remove());
  document.getElementById('g9-notices').appendChild(item);
}

const g9Raws = key => Object.values(files[key] || {}).map(f => f.data);
const g9Rate = k => (k === 'unknown' ? 'Rate not known' : k + '%');
const g9Amt = v => (Math.abs(Number(v) || 0) < 0.005 ? '—' : money(v));
const g9Tax = t => (Number(t.iamt) || 0) + (Number(t.camt) || 0) + (Number(t.samt) || 0) + (Number(t.csamt) || 0);

function refreshG9() {
  const hint = document.getElementById('g9-hint');
  if (!hint) return;
  const r1 = g9Raws('r1').concat(Object.values(g9Late).map(f => f.data));
  if (!Object.keys(files.r1 || {}).length) {
    hint.textContent = 'Load the year’s GSTR-1 files above (download them with extension 1.22.0 or later for the rate split).';
    document.getElementById('g9-results').style.display = 'none';
    g9Result = null;
    renderG9LateChips();
    return;
  }
  const fys = [...new Set(g9Raws('r1').map(r => Gstr9.fpOf(r)).filter(fp => /^\d{6}$/.test(fp)).map(Gstr9.fyStart))].sort();
  if (g9Fy === undefined || !fys.includes(g9Fy)) g9Fy = fys[fys.length - 1];
  const sel = document.getElementById('g9-fy');
  sel.innerHTML = fys.map(y => `<option value="${y}"${y === g9Fy ? ' selected' : ''}>FY ${Gstr9.fyLabel(y)}</option>`).join('');
  sel.style.display = fys.length > 1 ? '' : 'none';

  g9Result = Gstr9.build(r1, g9Raws('3b'), g9Fy, parseGSTR1);
  const r = g9Result;
  hint.textContent = `FY ${r.fyLabel}: ${r.monthsLoaded.length} of 12 GSTR-1 months loaded` +
    (r.missingMonths.length ? ` (missing ${r.missingMonths.join(', ')})` : '') + '.';
  renderG9LateChips();
  renderG9();
}

function renderG9LateChips() {
  const wrap = document.getElementById('g9-late-chips');
  if (!wrap) return;
  const fps = Object.keys(g9Late).sort((a, b) => (+a.slice(2) * 100 + +a.slice(0, 2)) - (+b.slice(2) * 100 + +b.slice(0, 2)));
  wrap.innerHTML = fps.map(fp => `<span class="chip" title="${esc(g9Late[fp].name)}">${esc(Gstr9.monthLabel(fp))}<button type="button" class="chip-x" data-fp="${fp}" aria-label="Remove">&times;</button></span>`).join('');
  wrap.querySelectorAll('.chip-x').forEach(b => b.addEventListener('click', () => { delete g9Late[b.dataset.fp]; refreshG9(); }));
}

async function addG9Late(fileList) {
  for (const file of Array.from(fileList)) {
    try {
      const data = JSON.parse(await file.text());
      const fp = Gstr9.fpOf(data);
      if (!/^\d{6}$/.test(fp)) { g9Notice('error', `Skipped "${file.name}": no filing period found.`); continue; }
      if (!data.b2b && !data.b2cs && !data.portal_summary && !data.hsn) { g9Notice('error', `Skipped "${file.name}": not a GSTR-1 file.`); continue; }
      g9Late[fp] = { name: file.name, data };
    } catch (e) {
      g9Notice('error', `Could not read "${file.name}": ${e.message}`);
    }
  }
  refreshG9();
}

function g9RateTable(r) {
  const y = r.rates.year, keys = r.rates.rateKeys;
  if (!keys.length) return '<p class="bk-note">No month has a rate split yet.</p>';
  const tot = { s: 0, cn: 0, dn: 0, n: 0, i: 0, c: 0, sg: 0, cs: 0 };
  const rows = keys.map(k => {
    const e = y[k];
    tot.s += e.supplies.txval; tot.cn += e.cn.txval; tot.dn += e.dn.txval; tot.n += e.net.txval;
    tot.i += e.net.iamt; tot.c += e.net.camt; tot.sg += e.net.samt; tot.cs += e.net.csamt;
    return `<tr><td>${esc(g9Rate(k))}</td><td class="num">${g9Amt(e.supplies.txval)}</td><td class="num">${g9Amt(e.cn.txval)}</td><td class="num">${g9Amt(e.dn.txval)}</td>
      <td class="num"><b>${g9Amt(e.net.txval)}</b></td><td class="num">${g9Amt(e.net.iamt)}</td><td class="num">${g9Amt(e.net.camt)}</td><td class="num">${g9Amt(e.net.samt)}</td><td class="num">${g9Amt(e.net.csamt)}</td></tr>`;
  }).join('');
  const foot = `<tr class="sm-total"><td>Total</td><td class="num">${g9Amt(tot.s)}</td><td class="num">${g9Amt(tot.cn)}</td><td class="num">${g9Amt(tot.dn)}</td><td class="num"><b>${g9Amt(tot.n)}</b></td><td class="num">${g9Amt(tot.i)}</td><td class="num">${g9Amt(tot.c)}</td><td class="num">${g9Amt(tot.sg)}</td><td class="num">${g9Amt(tot.cs)}</td></tr>`;
  return `<div style="overflow-x:auto"><table class="bk-table sm-table"><thead><tr><th>Rate</th><th class="num">Supplies (taxable)</th><th class="num">Credit notes (−)</th><th class="num">Debit notes (+)</th><th class="num">Net taxable</th><th class="num">IGST</th><th class="num">CGST</th><th class="num">SGST</th><th class="num">Cess</th></tr></thead><tbody>${rows}${foot}</tbody></table></div>`;
}

function g9RateByMonth(r) {
  const keys = r.rates.rateKeys;
  const rows = r.rates.perMonth.map(m => {
    const cells = keys.map(k => { const e = m.rates[k]; return `<td class="num">${e ? g9Amt(e.net.txval) : '—'}</td>`; }).join('');
    const src = m.source === 'invoices' ? 'invoice lines' : m.source === 'hsn' ? 'table 12 (HSN)' : 'no rate split';
    const chk = m.hsnCheck ? (/agrees|equals/.test(m.hsnCheck) ? 'ok' : m.hsnCheck) : '';
    return `<tr><td>${esc(m.label)}</td>${cells}<td>${esc(src)}</td><td class="${chk && chk !== 'ok' ? 'mismatch' : ''}">${esc(chk === 'ok' ? 'agrees' : chk || m.notes.join(' '))}</td></tr>`;
  }).join('');
  return `<div style="overflow-x:auto"><table class="bk-table sm-table"><thead><tr><th>Month</th>${keys.map(k => `<th class="num">${esc(g9Rate(k))}</th>`).join('')}<th>Rate from</th><th>Check</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function g9Line(k, t, cls = '') {
  return `<tr class="${cls}"><td>${esc(k)}</td><td>${esc(G9_DESC[k] || '')}</td><td class="num">${g9Amt(t.txval)}</td><td class="num">${g9Amt(t.iamt)}</td><td class="num">${g9Amt(t.camt)}</td><td class="num">${g9Amt(t.samt)}</td><td class="num">${g9Amt(t.csamt)}</td></tr>`;
}

function g9Tables45(r) {
  const y = r.tables.year;
  const head = '<thead><tr><th>Table</th><th>Nature of supplies</th><th class="num">Taxable value</th><th class="num">IGST</th><th class="num">CGST</th><th class="num">SGST</th><th class="num">Cess</th></tr></thead>';
  const t4 = Gstr9.T4.map(k => g9Line(k, y[k])).join('') + g9Line('4N', r.tables.net4, 'sm-total').replace('<td></td>', '<td>Total, 4A to 4G less 4I, plus 4J and amendments</td>');
  const t5 = Gstr9.T5.map(k => g9Line(k, y[k])).join('') + g9Line('5N', r.tables.net5, 'sm-total').replace('<td></td>', '<td>Total, 5A to 5F less 5H, plus 5I and amendments</td>');
  const flags = r.tables.perMonth.filter(m => m.flags.length).map(m => `${m.label}: ${m.flags.join('; ')}`);
  return `<p class="bk-note bk-fold" style="padding:0 14px">From the portal's GSTR-1 section totals where the file has them (extension 1.22.0 or later), else from the invoices in the file. 4G (inward supplies on reverse charge) comes from GSTR-3B, not GSTR-1, and is not shown. ${esc(flags.join(' '))}</p>
    <div style="overflow-x:auto"><table class="bk-table sm-table">${head}<tbody>${t4}</tbody></table></div>
    <div style="overflow-x:auto;margin-top:10px"><table class="bk-table sm-table">${head}<tbody>${t5}</tbody></table></div>`;
}

function g9Late1011(r) {
  const nextFy = Gstr9.fyLabel(r.fy + 1);
  if (!r.late.loaded.length) return `<p class="bk-note" style="padding:0 14px">Add the GSTR-1 files for April to November of FY ${esc(nextFy)} below to see amendments filed after the year ended.</p>`;
  const rows = r.late.rows.map(x => x.hasSummary
    ? `<tr><td>${esc(x.label)}</td><td class="num">${g9Amt(x.plus.txval)}</td><td class="num">${g9Amt(g9Tax(x.plus))}</td><td class="num">${g9Amt(x.minus.txval)}</td><td class="num">${g9Amt(g9Tax(x.minus))}</td></tr>`
    : `<tr><td>${esc(x.label)}</td><td colspan="4">No portal section totals in this file; download it again with extension 1.22.0 or later.</td></tr>`).join('');
  return `<p class="bk-note bk-fold" style="padding:0 14px">Amendments in the GSTR-1 of April to November ${esc(nextFy)}. GSTR-1 gives only each section's net change, not which period the original belongs to, so check the original dates before putting these in tables 10 (increase) and 11 (decrease). Credit and debit notes issued after the year are not included.</p>
    ${r.late.rows.length ? `<div style="overflow-x:auto"><table class="bk-table sm-table"><thead><tr><th>Month filed</th><th class="num">Increase: taxable</th><th class="num">Increase: tax</th><th class="num">Decrease: taxable</th><th class="num">Decrease: tax</th></tr></thead><tbody>${rows}</tbody></table></div>` : `<p class="bk-note" style="padding:0 14px">No amendments in ${esc(r.late.loaded.join(', '))}.</p>`}`;
}

function g9Table17(r) {
  const t = r.table17;
  const miss = t.missing.length ? `No table 12 (HSN) in ${t.missing.join(', ')}; download those months again with extension 1.22.0 or later.` : '';
  if (!t.rows.length) return `<p class="bk-note" style="padding:0 14px">${esc(miss || 'No HSN rows found.')}</p>`;
  const rows = t.rows.map(x => `<tr><td>${esc(x.hsn)}</td><td>${esc(x.desc)}</td><td>${esc(x.uqc)}</td><td class="num">${g9Amt(x.qty)}</td><td class="num">${g9Amt(x.txval)}</td><td class="num">${x.rt === null ? '—' : esc(x.rt + '%')}</td><td class="num">${g9Amt(x.iamt)}</td><td class="num">${g9Amt(x.camt)}</td><td class="num">${g9Amt(x.samt)}</td><td class="num">${g9Amt(x.csamt)}</td></tr>`).join('');
  return `<p class="bk-note bk-fold" style="padding:0 14px">Table 12 of every GSTR-1 month added up by HSN, unit and rate, in the order of GSTR-9 table 17. HSN in GSTR-1 is net of credit notes. GSTR-1A HSN is not included yet. ${esc(miss)}</p>
    <div style="overflow-x:auto"><table class="bk-table sm-table"><thead><tr><th>HSN</th><th>Description</th><th>UQC</th><th class="num">Quantity</th><th class="num">Taxable value</th><th class="num">Rate</th><th class="num">IGST</th><th class="num">CGST</th><th class="num">SGST</th><th class="num">Cess</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function g9Vs3b(r) {
  const has3b = r.vs3b.some(x => x.b3);
  if (!has3b) return '<p class="bk-note" style="padding:0 14px">Load the year’s GSTR-3B files above to compare.</p>';
  const cell = v => `<td class="num${v !== null && Math.abs(v) > 1 ? ' mismatch' : ''}">${v === null ? '—' : g9Amt(v)}</td>`;
  const sum = { g: 0, b: 0 };
  const rows = r.vs3b.map(x => {
    const g = x.g1 ? g9Tax(x.g1) : null, b = x.b3 ? g9Tax(x.b3) : null;
    if (g !== null && b !== null) { sum.g += g; sum.b += b; }   // totals cover months with both returns
    return `<tr><td>${esc(x.label)}</td><td class="num">${g === null ? '—' : g9Amt(g)}</td><td class="num">${b === null ? 'no 3B' : g9Amt(b)}</td>${cell(g !== null && b !== null ? g - b : null)}
      ${['iamt', 'camt', 'samt'].map(h => cell(x.diff ? x.diff[h] : null)).join('')}</tr>`;
  }).join('');
  return `<p class="bk-note bk-fold" style="padding:0 14px">Tax on outward supplies declared in GSTR-1 (with GSTR-1A and amendments, credit notes subtracted) against GSTR-3B table 3.1(a) and (b). Reverse-charge tax on purchases (3.1(d)) is not part of GSTR-1 and is left out. Red means more than ₹1 apart.</p>
    <div style="overflow-x:auto"><table class="bk-table sm-table"><thead><tr><th>Month</th><th class="num">Tax in GSTR-1</th><th class="num">Tax in 3B</th><th class="num">Difference</th><th class="num">IGST diff.</th><th class="num">CGST diff.</th><th class="num">SGST diff.</th></tr></thead>
    <tbody>${rows}<tr class="sm-total"><td>Total (months with both)</td><td class="num">${g9Amt(sum.g)}</td><td class="num">${g9Amt(sum.b)}</td>${cell(sum.g - sum.b)}<td></td><td></td><td></td></tr></tbody></table></div>`;
}

function renderG9() {
  const out = document.getElementById('g9-results');
  const r = g9Result;
  if (!r || !r.monthsLoaded.length) { out.style.display = 'none'; out.innerHTML = ''; return; }
  const ratedMonths = r.rates.perMonth.filter(m => m.source !== 'none').length;
  const hsnOff = r.rates.perMonth.filter(m => m.hsnCheck && !/agrees|equals/.test(m.hsnCheck)).length;
  const net = r.rates.rateKeys.reduce((n, k) => n + r.rates.year[k].net.txval, 0);
  const card = (label, value, sub, cls = '') => `<div class="summary-card"><div class="sc-label">${esc(label)}</div><div class="sc-value ${cls}">${value}</div><div class="sc-sub">${esc(sub)}</div></div>`;
  const cards = [
    card('GSTR-1 months', `${r.monthsLoaded.length}/12`, `FY ${r.fyLabel}`, r.monthsLoaded.length === 12 ? 'match' : 'mismatch'),
    card('Months with a rate split', `${ratedMonths}/${r.monthsLoaded.length}`, 'from invoices or table 12', ratedMonths === r.monthsLoaded.length ? 'match' : 'mismatch'),
    card('Net taxable value', '₹' + money(net), 'all rates, credit notes subtracted'),
    card('HSN check', hsnOff ? `${hsnOff} month${hsnOff === 1 ? '' : 's'}` : 'agrees', hsnOff ? 'table 12 differs from the invoices or liability' : 'table 12 against the return', hsnOff ? 'mismatch' : 'match')
  ].join('');

  out.innerHTML = `
    <div class="summary-grid">${cards}</div>
    <div class="notice notice-info" style="margin:12px 0"><span>Credit notes are subtracted: "Net taxable" and the tax columns are supplies less credit notes plus debit notes. Credit and debit notes are also shown on their own, as GSTR-9 lists them separately (4I, 4J).</span></div>
    <details class="table-wrap bk-details" open>
      <summary>Rate-wise split for the year</summary>
      <p class="bk-note bk-fold" style="padding:0 14px">The rate comes from the invoice lines in the portal's official GSTR-1 file, or from table 12 (HSN) in the extension's quick download. Table 12 is net of credit notes, so supplies there are worked back as net + credit notes − debit notes, each note at its rate (tax ÷ taxable).</p>
      ${g9RateTable(r)}
    </details>
    <details class="table-wrap bk-details">
      <summary>Rate-wise split by month (net taxable)</summary>
      ${g9RateByMonth(r)}
    </details>
    <details class="table-wrap bk-details">
      <summary>Tables 4 and 5: outward supplies (draft)</summary>
      ${g9Tables45(r)}
    </details>
    <details class="table-wrap bk-details">
      <summary>Tables 10 and 11: amendments after the year (candidates)</summary>
      ${g9Late1011(r)}
    </details>
    <details class="table-wrap bk-details">
      <summary>Table 17: HSN-wise outward supplies (draft)</summary>
      ${g9Table17(r)}
    </details>
    <details class="table-wrap bk-details">
      <summary>GSTR-1 vs GSTR-3B: tax by month (table 9 check)</summary>
      ${g9Vs3b(r)}
    </details>
    <div style="margin-top:14px"><button type="button" class="btn-reset" id="btn-g9-csv">Download GSTR-9 workings (CSV)</button></div>`;
  out.style.display = 'block';
  document.getElementById('btn-g9-csv').addEventListener('click', downloadG9CSV);
}

function downloadG9CSV() {
  const r = g9Result;
  if (!r) return;
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const L = [];
  const row = (...a) => L.push(a.map(q).join(','));
  row(`GSTR-9 workings, FY ${r.fyLabel}`); row('Credit notes are subtracted in Net; they are also shown on their own.'); row();
  row('Rate-wise split for the year'); row('Rate', 'Supplies taxable', 'Credit notes', 'Debit notes', 'Net taxable', 'Net IGST', 'Net CGST', 'Net SGST', 'Net cess');
  r.rates.rateKeys.forEach(k => { const e = r.rates.year[k]; row(g9Rate(k), e.supplies.txval, e.cn.txval, e.dn.txval, e.net.txval, e.net.iamt, e.net.camt, e.net.samt, e.net.csamt); });
  row(); row('Rate-wise by month'); row('Month', 'Rate', 'Supplies taxable', 'Credit notes', 'Debit notes', 'Net taxable', 'Net IGST', 'Net CGST', 'Net SGST', 'Net cess', 'Rate from', 'Check');
  r.rates.perMonth.forEach(m => Object.entries(m.rates).forEach(([k, e]) => row(m.label, g9Rate(k), e.supplies.txval, e.cn.txval, e.dn.txval, e.net.txval, e.net.iamt, e.net.camt, e.net.samt, e.net.csamt, m.source, m.hsnCheck || '')));
  row(); row('Tables 4 and 5 (draft)'); row('Table', 'Nature of supplies', 'Taxable value', 'IGST', 'CGST', 'SGST', 'Cess');
  [...Gstr9.T4.map(k => [k, r.tables.year[k]]), ['4N', r.tables.net4], ...Gstr9.T5.map(k => [k, r.tables.year[k]]), ['5N', r.tables.net5]]
    .forEach(([k, t]) => row(k, G9_DESC[k] || 'Total', t.txval, t.iamt, t.camt, t.samt, t.csamt));
  row(); row('Tables 10 and 11 candidates'); row('Month filed', 'Increase taxable', 'Increase tax', 'Decrease taxable', 'Decrease tax');
  r.late.rows.forEach(x => row(x.label, x.plus.txval, g9Tax(x.plus), x.minus.txval, g9Tax(x.minus)));
  row(); row('Table 17 (draft)'); row('HSN', 'Description', 'UQC', 'Quantity', 'Taxable value', 'Rate', 'IGST', 'CGST', 'SGST', 'Cess');
  r.table17.rows.forEach(x => row(x.hsn, x.desc, x.uqc, x.qty, x.txval, x.rt, x.iamt, x.camt, x.samt, x.csamt));
  row(); row('GSTR-1 vs GSTR-3B'); row('Month', 'GSTR-1 IGST', 'GSTR-1 CGST', 'GSTR-1 SGST', '3B IGST', '3B CGST', '3B SGST', 'Diff IGST', 'Diff CGST', 'Diff SGST');
  r.vs3b.forEach(x => row(x.label, x.g1 && x.g1.iamt, x.g1 && x.g1.camt, x.g1 && x.g1.samt, x.b3 && x.b3.iamt, x.b3 && x.b3.camt, x.b3 && x.b3.samt, x.diff && x.diff.iamt, x.diff && x.diff.camt, x.diff && x.diff.samt));
  const blob = new Blob([L.join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `GSTR9_workings_${r.fyLabel}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

document.addEventListener('DOMContentLoaded', () => {
  const sel = document.getElementById('g9-fy');
  if (!sel) return;
  sel.addEventListener('change', () => { g9Fy = Number(sel.value); refreshG9(); });
  document.getElementById('file-g9-late').addEventListener('change', e => { addG9Late(e.target.files); e.target.value = ''; });
  refreshG9();
});

// Redraw whenever the files above change.
(function () {
  const original = refreshBooksControls;
  refreshBooksControls = function () {
    original();
    refreshG9();
  };
})();
