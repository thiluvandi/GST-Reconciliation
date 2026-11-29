/**
 * tables.js
 * DOM table rendering for the GST reconciliation output.
 */

/**
 * Format a number in Indian number system with 2 decimal places.
 * Returns '–' for zero or null.
 * @param {number} n
 * @returns {string}
 */
function fmt(n) {
  if (n === 0 || n == null) return '–';
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}

/**
 * Format a difference value with a leading + or – sign.
 * Returns '–' if within ₹1 rounding tolerance.
 * @param {number} n
 * @returns {string}
 */
function fmtDiff(n) {
  if (Math.abs(n) < 1) return '–';
  const sign = n > 0 ? '+' : '';
  return sign + new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}

/**
 * Build thead with given column labels (first col left-aligned, rest right).
 */
function buildThead(table, headers) {
  const thead = table.createTHead();
  const row   = thead.insertRow();
  headers.forEach((h, i) => {
    const th       = document.createElement('th');
    th.textContent = h;
    row.appendChild(th);
  });
}

/**
 * Small badge shown next to a month when GSTR-1A was involved. `info` is the
 * marker the extension leaves in the GSTR-1 data: { state, note, fil_dt, arn,
 * sections, added }. Nothing is drawn for months without one.
 */
function appendGstr1ABadge(td, info) {
  if (!info) return;
  const span = document.createElement('span');
  span.className = 'bk-badge';
  if (info.state === 'included') {
    span.classList.add('ok');
    span.textContent = 'GSTR-1A included';
    const secs = Object.entries(info.sections || {}).map(([k, v]) => `${k}: ${v}`).join(', ');
    const a = info.added || {};
    span.title = `GSTR-1A${info.fil_dt ? ' filed ' + info.fil_dt : ''}${info.arn ? ' (ARN ' + info.arn + ')' : ''} was added to GSTR-1 for this month.` +
      (secs ? ` Rows: ${secs}.` : '') +
      (a.txval !== undefined ? ` Added taxable value ${fmt(a.txval)}, CGST ${fmt(a.camt)}, SGST ${fmt(a.samt)}, IGST ${fmt(a.iamt)}.` : '');
  } else {
    span.classList.add('warn');
    span.textContent = 'GSTR-1A not verified';
    span.title = info.note || 'GSTR-1A could not be checked for this month.';
  }
  td.appendChild(span);
}

/**
 * Render sales table (Taxable Value + CGST + SGST + IGST + Total).
 * Used for both GSTR-1 and GSTR-3B sales sections.
 *
 * @param {string}   tableId  - DOM id of <table>
 * @param {Object}   monthData - { [month]: { taxable, cgst, sgst, igst } }
 * @param {string[]} months   - ordered list of month labels
 */
function buildSalesTable(tableId, monthData, months) {
  const tbl = document.getElementById(tableId);
  tbl.innerHTML = '';
  buildThead(tbl, ['Month', 'Taxable Value', 'CGST', 'SGST', 'IGST', 'Total']);

  const tbody = tbl.createTBody();
  let tTax = 0, tCgst = 0, tSgst = 0, tIgst = 0;

  months.forEach(m => {
    const d = monthData[m] || { taxable: 0, cgst: 0, sgst: 0, igst: 0 };
    const total = d.taxable + d.cgst + d.sgst + d.igst;
    tTax += d.taxable; tCgst += d.cgst; tSgst += d.sgst; tIgst += d.igst;

    const tr = tbody.insertRow();
    [m, fmt(d.taxable), fmt(d.cgst), fmt(d.sgst), fmt(d.igst), fmt(total)]
      .forEach(v => { tr.insertCell().textContent = v; });
    appendGstr1ABadge(tr.cells[0], d.gstr1a);
  });

  // Total row
  const ttr = tbody.insertRow();
  ttr.classList.add('total-row');
  ['Total', fmt(tTax), fmt(tCgst), fmt(tSgst), fmt(tIgst), fmt(tTax + tCgst + tSgst + tIgst)]
    .forEach(v => { ttr.insertCell().textContent = v; });
}

/**
 * Render GSTR-2B ITC table (CGST + SGST + IGST + Total ITC).
 *
 * @param {string}   tableId
 * @param {Object}   monthData - { [month]: { cgst, sgst, igst } }
 * @param {string[]} months
 */
function build2BTable(tableId, monthData, months) {
  const tbl = document.getElementById(tableId);
  tbl.innerHTML = '';
  buildThead(tbl, ['Month', 'CGST', 'SGST', 'IGST', 'Cess', 'Total ITC']);

  const tbody = tbl.createTBody();
  let tC = 0, tS = 0, tI = 0, tX = 0;

  months.forEach(m => {
    const d = monthData[m] || { cgst: 0, sgst: 0, igst: 0, cess: 0 };
    const x = d.cess || 0;
    tC += d.cgst; tS += d.sgst; tI += d.igst; tX += x;

    const tr = tbody.insertRow();
    [m, fmt(d.cgst), fmt(d.sgst), fmt(d.igst), fmt(x), fmt(d.cgst + d.sgst + d.igst + x)]
      .forEach(v => { tr.insertCell().textContent = v; });
  });

  const ttr = tbody.insertRow();
  ttr.classList.add('total-row');
  ['Total', fmt(tC), fmt(tS), fmt(tI), fmt(tX), fmt(tC + tS + tI + tX)]
    .forEach(v => { ttr.insertCell().textContent = v; });
}

/**
 * Render Sales reconciliation table: GSTR-1 tax vs GSTR-3B tax.
 *
 * @param {string}   tableId
 * @param {Object}   g1  - parsed GSTR-1
 * @param {Object}   g3b - parsed GSTR-3B
 * @param {string[]} months
 */
function buildSalesReconTable(tableId, g1, g3b, months) {
  const tbl = document.getElementById(tableId);
  tbl.innerHTML = '';
  buildThead(tbl, ['Month', 'GSTR-1 Tax', '3B Tax', 'Difference', 'Status']);

  const tbody = tbl.createTBody();

  months.forEach(m => {
    const d1 = g1[m]  || { cgst: 0, sgst: 0, igst: 0 };
    const d3 = g3b[m] || { cgst: 0, sgst: 0, igst: 0 };
    const t1   = d1.cgst + d1.sgst + d1.igst;
    const t3   = d3.cgst + d3.sgst + d3.igst;
    const diff = t1 - t3;
    const match = Math.abs(diff) < 1;

    const tr = tbody.insertRow();
    const vals = [m, fmt(t1), fmt(t3), fmtDiff(diff), match ? '✓ Match' : '⚠ Mismatch'];
    vals.forEach((v, i) => {
      const td = tr.insertCell();
      td.textContent = v;
      if (i === 3) td.className = match ? 'diff-zero' : (diff > 0 ? 'diff-pos' : 'diff-neg');
      if (i === 4) td.className = match ? 'status-match' : 'status-mismatch';
    });
    appendGstr1ABadge(tr.cells[0], d1.gstr1a);
  });
}

/**
 * Render ITC reconciliation table: GSTR-2B ITC vs GSTR-3B ITC claimed.
 *
 * @param {string}   tableId
 * @param {Object}   g2b - parsed GSTR-2B
 * @param {Object}   g3b - parsed GSTR-3B
 * @param {string[]} months
 */
function buildITCReconTable(tableId, g2b, g3b, months) {
  const tbl = document.getElementById(tableId);
  tbl.innerHTML = '';
  buildThead(tbl, ['Month', '2B ITC', '3B ITC', 'Difference', 'Status']);

  const tbody = tbl.createTBody();

  months.forEach(m => {
    const d2  = g2b[m] || { cgst: 0, sgst: 0, igst: 0, cess: 0 };
    const d3  = g3b[m] || { itc_cgst: 0, itc_sgst: 0, itc_igst: 0, itc_cess: 0 };
    const t2  = d2.cgst + d2.sgst + d2.igst + (d2.cess || 0);
    const t3  = d3.itc_cgst + d3.itc_sgst + d3.itc_igst + (d3.itc_cess || 0);
    const diff  = t2 - t3;
    const match = Math.abs(diff) < 1;

    const tr = tbody.insertRow();
    const vals = [m, fmt(t2), fmt(t3), fmtDiff(diff), match ? '✓ Match' : '⚠ Mismatch'];
    vals.forEach((v, i) => {
      const td = tr.insertCell();
      td.textContent = v;
      if (i === 3) td.className = match ? 'diff-zero' : (diff > 0 ? 'diff-pos' : 'diff-neg');
      if (i === 4) td.className = match ? 'status-match' : 'status-mismatch';
    });
  });
}

/**
 * Build and inject summary cards above the tables.
 * @param {string}   containerId
 * @param {Object}   g1
 * @param {Object}   g2b
 * @param {Object}   g3b
 * @param {string[]} months
 */
function buildSummaryCards(containerId, g1, g2b, g3b, months) {
  let totalSales1 = 0, totalSales3b = 0, total2b = 0, total3bItc = 0, mismatches = 0;

  months.forEach(m => {
    const d1  = g1[m]  || {};
    const d3  = g3b[m] || {};
    const d2b = g2b[m] || {};

    totalSales1  += (d1.taxable || 0) + (d1.cgst || 0) + (d1.sgst || 0) + (d1.igst || 0);
    totalSales3b += (d3.taxable || 0) + (d3.cgst || 0) + (d3.sgst || 0) + (d3.igst || 0);
    total2b      += (d2b.cgst   || 0) + (d2b.sgst || 0) + (d2b.igst || 0) + (d2b.cess || 0);
    total3bItc   += (d3.itc_cgst || 0) + (d3.itc_sgst || 0) + (d3.itc_igst || 0) + (d3.itc_cess || 0);

    const salesDiff = ((d1.cgst || 0) + (d1.sgst || 0) + (d1.igst || 0))
                    - ((d3.cgst || 0) + (d3.sgst || 0) + (d3.igst || 0));
    const itcDiff   = ((d2b.cgst || 0) + (d2b.sgst || 0) + (d2b.igst || 0) + (d2b.cess || 0))
                    - ((d3.itc_cgst || 0) + (d3.itc_sgst || 0) + (d3.itc_igst || 0) + (d3.itc_cess || 0));

    if (Math.abs(salesDiff) >= 1 || Math.abs(itcDiff) >= 1) mismatches++;
  });

  const salesGap = totalSales1 - totalSales3b;

  const cards = [
    {
      label: 'GSTR-1 Total Sales',
      value: '₹ ' + fmt(totalSales1),
      sub:   'Incl. tax',
      cls:   '',
      go:    ['tables', '#tbl-1-sales'],
    },
    {
      label: 'GSTR-3B Total Sales',
      value: '₹ ' + fmt(totalSales3b),
      sub:   'Incl. tax',
      cls:   '',
      go:    ['tables', '#tbl-3b-sales'],
    },
    {
      label: 'Sales Difference',
      value: '₹ ' + fmt(Math.abs(salesGap)),
      sub:   Math.abs(salesGap) < 1 ? 'No gap' : (salesGap > 0 ? '1 ahead of 3B' : '3B ahead of 1'),
      cls:   Math.abs(salesGap) < 1 ? 'match' : 'mismatch',
      go:    ['recon', '#tbl-recon-sales'],
    },
    {
      label: 'Months with Mismatch',
      value: String(mismatches),
      sub:   `Of ${months.length} month${months.length !== 1 ? 's' : ''}`,
      cls:   mismatches === 0 ? 'match' : 'mismatch',
      go:    ['recon', '#tbl-recon-itc'],
    },
  ];
  const itcGap = total2b - total3bItc;
  if (typeof setTile === 'function') {
    setTile('summary', { value: mismatches ? `${mismatches} of ${months.length} months differ` : 'All months agree', sub: `${months.length} month${months.length !== 1 ? 's' : ''} reconciled`, cls: mismatches ? 'mismatch' : 'match' });
    setTile('tables', { value: `${months.length} month${months.length !== 1 ? 's' : ''}`, sub: 'GSTR-3B, GSTR-1 and GSTR-2B figures' });
    setTile('recon', { value: `Sales ₹${fmt(Math.abs(salesGap))} · ITC ₹${fmt(Math.abs(itcGap))}`, sub: 'gap between returns', cls: (Math.abs(salesGap) < 1 && Math.abs(itcGap) < 1) ? 'match' : 'mismatch' });
  }

  document.getElementById(containerId).innerHTML = cards.map(c => `
    <div class="summary-card"${c.go && typeof cardTarget === 'function' ? cardTarget(c.go[1], c.go[0]) : ''}>
      <div class="sc-label">${c.label}</div>
      <div class="sc-value ${c.cls}">${c.value}</div>
      <div class="sc-sub">${c.sub}</div>
    </div>
  `).join('');
}
