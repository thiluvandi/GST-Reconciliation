/**
 * ledger-ui.js
 * The "GST ledgers" card: Electronic Credit Ledger and Electronic Cash Ledger
 * month by month, with the roll-forward check (opening + credits − debits =
 * closing, per tax head) and the credit ledger's credits against GSTR-3B.
 *
 * Ledger JSON comes from the GSTR extension's "Send to Reconciliation" run (it
 * is loaded here automatically), or can be added by hand below. Everything
 * is read in the browser. Relies on app.js (files), books-ui.js (esc, money)
 * and ledgers.js (Ledgers, BooksRecon.flatten3BItc).
 */

let ledgerFiles = [];            // [{ name, parsed }]
let ledgerHead = 'all';          // 'all' | 'igst' | 'cgst' | 'sgst' | 'cess'
const LG_HEADS = [['igst', 'IGST'], ['cgst', 'CGST'], ['sgst', 'SGST'], ['cess', 'Cess']];
const LG_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const lgMonth = ym => `${LG_MONTHS[Number(ym.slice(5, 7)) - 1]}-${ym.slice(2, 4)}`;
const lgPeriod = p => `${LG_MONTHS[Number(p.slice(0, 2)) - 1]}-${p.slice(4)}`;

function ledgerNotice(type, text) {
  const item = document.createElement('div');
  item.className = 'notice notice-' + type;
  item.innerHTML = `<span>${esc(text)}</span><button type="button" class="notice-x" aria-label="Dismiss">&times;</button>`;
  item.querySelector('.notice-x').addEventListener('click', () => item.remove());
  document.getElementById('ledger-notices').appendChild(item);
}

async function addLedgerFiles(fileList) {
  const box = document.getElementById('ledger-notices');
  for (const file of fileList) {
    try {
      const parsed = Ledgers.parseLedger(JSON.parse(await file.text()));
      if (!parsed) { ledgerNotice('error', `${file.name}: not a credit or cash ledger file from the GST portal.`); continue; }
      ledgerFiles = ledgerFiles.filter(f => f.name !== file.name).concat({ name: file.name, parsed });
    } catch (e) {
      ledgerNotice('error', `${file.name}: could not be read as JSON.`);
    }
  }
  refreshLedgers();
}

function ledgerMerged(kind) {
  return Ledgers.mergeLedgers(ledgerFiles.filter(f => f.parsed.kind === kind).map(f => f.parsed));
}

/** Net ITC per return period from the GSTR-3B files loaded above: { 'MMYYYY': heads }. */
function ledgerThreeB() {
  const out = {};
  Object.values(files['3b'] || {}).forEach(f => {
    try {
      const m = BooksRecon.flatten3BItc(f.data);
      if (m.fp) out[m.fp] = m.net;
    } catch (e) { /* skip a file that isn't readable */ }
  });
  return out;
}

const lgNum = (v, bad) => `<td class="num${bad ? ' neg' : ''}">${v === null || v === undefined ? '—' : money(v)}</td>`;
const lgPick = (h, t) => (ledgerHead === 'all' ? Ledgers.total(t) : t[h || ledgerHead]);

function rollTableHTML(months, kind) {
  if (!months.length) return '';
  const cr = kind === 'credit' ? 'ITC credited' : 'Deposited';
  const dr = kind === 'credit' ? 'Used' : 'Used for tax, interest, fee';
  const body = months.map(m => {
    const opening = lgPick(null, m.opening), credits = lgPick(null, m.credits), debits = lgPick(null, m.debits), closing = lgPick(null, m.closing);
    const diff = ledgerHead === 'all' ? Ledgers.total(m.diff) : m.diff[ledgerHead];
    const ok = Math.abs(diff) <= 1;
    const extra = kind === 'cash' && m.debitSplit && (m.debitSplit.interest || m.debitSplit.fee || m.debitSplit.penalty)
      ? `<div class="bk-note" style="margin:2px 0 0">incl. interest ${money(m.debitSplit.interest)}, late fee ${money(m.debitSplit.fee)}${m.debitSplit.penalty ? ', penalty ' + money(m.debitSplit.penalty) : ''}</div>` : '';
    return `<tr><td><b>${esc(lgMonth(m.ym))}</b></td>${lgNum(opening)}${lgNum(credits)}<td class="num">${money(debits)}${extra}</td>${lgNum(closing)}
      <td>${ok ? '<span class="bk-badge ok">Agrees</span>' : `<span class="bk-badge bad">off by ${money(diff)}</span>`}</td></tr>`;
  }).join('');
  return `<div style="overflow-x:auto"><table class="bk-table sm-table"><thead><tr>
      <th>Month</th><th class="num">Opening</th><th class="num">${cr}</th><th class="num">${dr}</th><th class="num">Closing</th><th>Roll-forward</th>
    </tr></thead><tbody>${body}</tbody></table></div>`;
}

function creditVs3BHTML(rows) {
  const shown = rows.filter(r => r.ledger || r.claimed);
  if (!shown.length) return '';
  const body = shown.map(r => {
    const d = r.diff;
    const headNote = d && !r.agrees ? LG_HEADS.filter(([h]) => Math.abs(d[h]) > 1).map(([h, n]) => `${n} ${d[h] > 0 ? '+' : '−'}${money(Math.abs(d[h]))}`).join(', ') : '';
    return `<tr><td><b>${esc(lgPeriod(r.period))}</b></td>${lgNum(r.ledger ? Ledgers.total(r.ledger) : null)}${lgNum(r.claimed ? Ledgers.total(r.claimed) : null)}
      ${lgNum(d ? Ledgers.total(d) : null, d && !r.agrees)}
      <td>${r.agrees ? '<span class="bk-badge ok">Agrees</span>' : d ? `<span class="bk-badge bad">${esc(headNote)}</span>` : `<span class="bk-note" style="margin:0">${esc(r.note)}</span>`}</td></tr>`;
  }).join('');
  return `<details class="table-wrap bk-details" open>
    <summary>Credit ledger vs GSTR-3B (by return period)${(() => { const n = shown.filter(r => r.diff && !r.agrees).length; return n ? `<span class="bk-badge bad">${n} differ</span>` : ''; })()}</summary>
    <p class="bk-note bk-fold" style="padding:0 14px">The credit ledger is credited when a GSTR-3B is filed, with that return's period on the entry. "In ledger" adds those credits; "GSTR-3B net ITC" is table 4 of the loaded 3B (ITC available less ITC reversed, reverse charge included). Tax heads that differ by more than ₹1 are named.</p>
    <div style="overflow-x:auto"><table class="bk-table sm-table"><thead><tr>
      <th>Return period</th><th class="num">In ledger</th><th class="num">GSTR-3B net ITC</th><th class="num">Difference</th><th>Check</th>
    </tr></thead><tbody>${body}</tbody></table></div>
  </details>`;
}

function refreshLedgers() {
  const out = document.getElementById('ledger-results');
  const hint = document.getElementById('ledger-hint');
  const chips = document.getElementById('ledger-chips');
  if (!out) return;
  chips.innerHTML = ledgerFiles.map((f, i) => `<span class="chip" title="${esc(f.name)}">${esc(f.parsed.kind === 'credit' ? 'Credit ledger' : 'Cash ledger')} · ${esc(f.name)}
    <button type="button" class="chip-x" data-i="${i}" aria-label="Remove">&times;</button></span>`).join('');
  chips.querySelectorAll('.chip-x').forEach(b => b.addEventListener('click', () => { ledgerFiles.splice(Number(b.dataset.i), 1); refreshLedgers(); }));
  if (!ledgerFiles.length) {
    hint.textContent = 'Add the credit and cash ledger files, or use "Send to Reconciliation" in the extension.';
    out.style.display = 'none'; out.innerHTML = '';
    return;
  }
  const credit = ledgerMerged('credit'), cash = ledgerMerged('cash');
  const creditMonths = Ledgers.rollForward(credit);
  const cashMonths = Ledgers.cashSplit(Ledgers.rollForward(cash));
  const gstin = (credit || cash || {}).gstin;
  hint.textContent = `${ledgerFiles.length} ledger file${ledgerFiles.length === 1 ? '' : 's'} loaded${gstin ? ' for ' + gstin : ''}.`;
  const vs3b = credit ? Ledgers.creditVs3B(credit, ledgerThreeB()) : [];
  const section = (title, kind, months) => months.length ? `<details class="table-wrap bk-details" open>
      <summary>${title}${months.every(m => m.agrees) ? '<span class="bk-badge ok">Rolls forward</span>' : `<span class="bk-badge bad">${months.filter(m => !m.agrees).length} to check</span>`}</summary>
      ${rollTableHTML(months, kind)}</details>` : '';
  const heads = [['all', 'All heads']].concat(LG_HEADS).map(([h, n]) => `<button type="button" class="btn-reset lg-head${ledgerHead === h ? ' on' : ''}" data-h="${h}">${n}</button>`).join(' ');
  out.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px">${heads}</div>
    ${section('Electronic Credit Ledger, month by month', 'credit', creditMonths)}
    ${creditVs3BHTML(vs3b)}
    ${section('Electronic Cash Ledger, month by month', 'cash', cashMonths)}
    ${!credit ? '<p class="bk-note">No credit ledger loaded.</p>' : ''}${!cash ? '<p class="bk-note">No cash ledger loaded.</p>' : ''}`;
  out.style.display = 'block';
  out.querySelectorAll('.lg-head').forEach(b => b.addEventListener('click', () => { ledgerHead = b.dataset.h; refreshLedgers(); }));
}

document.addEventListener('DOMContentLoaded', () => {
  const input = document.getElementById('file-ledger');
  if (!input) return;
  input.addEventListener('change', async () => { await addLedgerFiles([...input.files]); input.value = ''; });
  refreshLedgers();
});

// Redraw when the 3B files above change (the comparison uses them).
(function () {
  const original = refreshBooksControls;
  refreshBooksControls = function () { original(); if (typeof refreshLedgers === 'function') refreshLedgers(); };
})();
