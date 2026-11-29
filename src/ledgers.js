/**
 * ledgers.js
 * Electronic Credit Ledger and Electronic Cash Ledger, as the GST portal's own
 * ledger pages return them (the extension saves the JSON those pages load):
 *   credit  returns/auth/api/itcdtls  tr[] rows: desc, dt, ret_period, ref_no, tr_typ (Cr/Dr),
 *                                     igstTaxAmt/cgstTaxAmt/sgstTaxAmt/cessTaxAmt and the *TaxBal balances
 *   cash    payment/auth/api/cashdetls tr[] rows: desc, dpt_dt, ret_period, ref_no, tr_typ,
 *                                     igst/cgst/sgst/cess = { tx, intr, fee, pen, oth, tot } and the *bal blocks
 * Both start with an "Opening Balance" row and end with a "Closing Balance" row.
 *
 * Month by month: opening + credits − debits = closing, per tax head, with the
 * balance after each row as the portal printed it. Credit-ledger credits are
 * also set against what GSTR-3B (table 4) says was claimed for that return period.
 *
 * Works as a classic script in the page and under Node.
 */
(function (root) {
  'use strict';

  const HEADS = ['igst', 'cgst', 'sgst', 'cess'];
  const TOLERANCE = 1;
  const num = v => { const n = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
  const r2 = n => Math.round(n * 100) / 100 + 0;
  const zero = () => ({ igst: 0, cgst: 0, sgst: 0, cess: 0 });
  const total = h => r2(h.igst + h.cgst + h.sgst + h.cess);

  function isoFromPortal(d) {             // 20/04/2026 -> 2026-04-20
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(d || '').trim());
    return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
  }

  /** 'credit', 'cash', or '' when the JSON is neither. */
  function detectLedger(raw) {
    const d = raw && typeof raw === 'object' ? (raw.data && raw.data.tr ? raw.data : raw) : null;
    if (!d || !Array.isArray(d.tr)) return '';
    const row = d.tr.find(r => r && typeof r === 'object' && (r.tr_typ || /balance/i.test(r.desc || '')));
    if (!row) return '';
    if ('igstTaxAmt' in row || 'igstTaxBal' in row) return 'credit';
    if (row.igst && typeof row.igst === 'object') return 'cash';
    return '';
  }

  /**
   * One ledger file → { kind, gstin, from, to, opening, rows[] }.
   * Row: { iso, ref, period('MMYYYY' or ''), type('Cr'|'Dr'), desc, amt{heads}, bal{heads}, parts? }
   * cash rows also carry parts: { tx, intr, fee, pen, oth } added up over the heads.
   */
  function parseLedger(raw) {
    const kind = detectLedger(raw);
    if (!kind) return null;
    const d = raw.data && raw.data.tr ? raw.data : raw;
    const rows = [];
    let opening = null;
    d.tr.forEach(r => {
      if (!r) return;
      const bal = kind === 'credit'
        ? { igst: num(r.igstTaxBal), cgst: num(r.cgstTaxBal), sgst: num(r.sgstTaxBal), cess: num(r.cessTaxBal) }
        : { igst: num(r.igstbal && r.igstbal.tot), cgst: num(r.cgstbal && r.cgstbal.tot), sgst: num(r.sgstbal && r.sgstbal.tot), cess: num(r.cessbal && r.cessbal.tot) };
      if (/^opening balance/i.test(r.desc || '')) { opening = bal; return; }
      if (/^closing balance/i.test(r.desc || '')) return;
      if (r.tr_typ !== 'Cr' && r.tr_typ !== 'Dr') return;
      const amt = kind === 'credit'
        ? { igst: num(r.igstTaxAmt), cgst: num(r.cgstTaxAmt), sgst: num(r.sgstTaxAmt), cess: num(r.cessTaxAmt) }
        : { igst: num(r.igst && r.igst.tot), cgst: num(r.cgst && r.cgst.tot), sgst: num(r.sgst && r.sgst.tot), cess: num(r.cess && r.cess.tot) };
      const row = {
        iso: isoFromPortal(r.dt || r.dpt_dt || r.rpt_dt),
        ref: String(r.ref_no || r.refNo || ''),
        period: /^\d{6}$/.test(String(r.ret_period || '')) ? String(r.ret_period) : '',
        type: r.tr_typ, desc: String(r.desc || ''), amt, bal,
      };
      if (kind === 'cash') {
        const parts = { tx: 0, intr: 0, fee: 0, pen: 0, oth: 0 };
        HEADS.forEach(h => { const b = r[h] || {}; Object.keys(parts).forEach(k => { parts[k] = r2(parts[k] + num(b[k])); }); });
        row.parts = parts;
      }
      rows.push(row);
    });
    return { kind, gstin: String(d.gstin || ''), from: String(d.fr_dt || ''), to: String(d.to_dt || ''), opening: opening || zero(), rows };
  }

  /** Several files of one kind → one chronological list. Overlapping ranges don't double count. */
  function mergeLedgers(parsed) {
    const list = parsed.filter(Boolean);
    if (!list.length) return null;
    const seen = new Set();
    const tagged = [];
    let first = null;
    list.forEach((p, fi) => {
      const iso0 = (p.rows[0] && p.rows[0].iso) || isoFromPortal(p.from);
      if (!first || iso0 < first.iso) first = { iso: iso0, opening: p.opening };
      p.rows.forEach((r, i) => {
        const key = [r.iso, r.ref, r.desc, r.type, total(r.amt)].join('|');
        if (seen.has(key)) return;
        seen.add(key); tagged.push({ r, fi, i });
      });
    });
    tagged.sort((a, b) => (a.r.iso < b.r.iso ? -1 : a.r.iso > b.r.iso ? 1 : a.fi - b.fi || a.i - b.i));
    return { kind: list[0].kind, gstin: list[0].gstin, opening: first ? first.opening : zero(), rows: tagged.map(t => t.r) };
  }

  /**
   * Month-by-month roll-forward (by the month the entry was posted).
   * Each month: opening, credits, debits, closing as the portal printed it,
   * and the figure opening + credits − debits. They should agree.
   * Cash debits are also split into tax / interest / late fee & penalty.
   */
  function rollForward(merged) {
    if (!merged) return [];
    const months = [];
    let prev = merged.opening;
    let cur = null;
    merged.rows.forEach(r => {
      const ym = r.iso.slice(0, 7);
      if (!cur || cur.ym !== ym) {
        cur = { ym, opening: { ...prev }, credits: zero(), debits: zero(), closing: zero(), count: 0, deposits: zero(), interestFee: zero(), rows: [] };
        months.push(cur);
      }
      HEADS.forEach(h => {
        if (r.type === 'Cr') cur.credits[h] = r2(cur.credits[h] + r.amt[h]);
        else cur.debits[h] = r2(cur.debits[h] + r.amt[h]);
      });
      cur.count++; cur.rows.push(r);
      cur.closing = { ...r.bal };
      prev = r.bal;
    });
    months.forEach(m => {
      m.computed = {};
      m.diff = {};
      m.agrees = true;
      HEADS.forEach(h => {
        m.computed[h] = r2(m.opening[h] + m.credits[h] - m.debits[h]);
        m.diff[h] = r2(m.computed[h] - m.closing[h]);
        if (Math.abs(m.diff[h]) > TOLERANCE) m.agrees = false;
      });
    });
    return months;
  }

  /** Cash ledger: how much of each month's debits was interest or late fee / penalty (vs tax). */
  function cashSplit(months) {
    months.forEach(m => {
      let tx = 0, intr = 0, fee = 0, pen = 0;
      m.rows.forEach(r => {
        if (r.type === 'Dr' && r.parts) { tx += r.parts.tx + r.parts.oth; intr += r.parts.intr; fee += r.parts.fee; pen += r.parts.pen; }
      });
      m.debitSplit = { tax: r2(tx), interest: r2(intr), fee: r2(fee), penalty: r2(pen) };
    });
    return months;
  }

  /**
   * Credit ledger credits, by GSTR-3B return period, against what each loaded
   * GSTR-3B claimed as net ITC (table 4: available less reversed). The ledger
   * is credited when the 3B is filed, with the period of that 3B on the row.
   * threeB: { 'MMYYYY': { igst, cgst, sgst, cess } } (net ITC per period).
   */
  function creditVs3B(merged, threeB) {
    const byPeriod = new Map();
    (merged ? merged.rows : []).forEach(r => {
      if (r.type !== 'Cr' || !r.period) return;
      const e = byPeriod.get(r.period) || byPeriod.set(r.period, zero()).get(r.period);
      HEADS.forEach(h => { e[h] = r2(e[h] + r.amt[h]); });
    });
    const periods = new Set([...byPeriod.keys(), ...Object.keys(threeB || {})]);
    const key = p => p.slice(2) + p.slice(0, 2);
    return [...periods].sort((a, b) => (key(a) < key(b) ? -1 : 1)).map(p => {
      const ledger = byPeriod.get(p) || null;
      const claimed = (threeB && threeB[p]) || null;
      const diff = ledger && claimed ? Object.fromEntries(HEADS.map(h => [h, r2(ledger[h] - claimed[h])])) : null;
      return {
        period: p, ledger, claimed, diff,
        agrees: !!(diff && HEADS.every(h => Math.abs(diff[h]) <= TOLERANCE)),
        note: !ledger ? 'Nothing credited to the ledger for this period in the file(s) loaded' : !claimed ? 'No GSTR-3B loaded for this period' : '',
      };
    });
  }

  const api = { detectLedger, parseLedger, mergeLedgers, rollForward, cashSplit, creditVs3B, total, HEADS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Ledgers = api;
})(typeof window !== 'undefined' ? window : globalThis);
