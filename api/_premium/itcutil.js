/**
 * itcutil.js
 * Order in which input tax credit pays output tax, and GSTR-3B table 6.1.
 *
 * The rules (CGST Act s.49(5), 49A, 49B; CGST Rules r.88A; IGST Act s.20):
 *   1. IGST credit pays IGST tax first.
 *   2. Whatever IGST credit is left pays CGST and SGST tax, in any order or
 *      proportion (r.88A). It must be used up before CGST or SGST credit is
 *      touched (s.49A), so while CGST/SGST tax is unpaid it is not a choice
 *      how much IGST credit to use, only how to split it between CGST and SGST.
 *   3. CGST credit pays CGST tax, then IGST tax. SGST credit pays SGST tax,
 *      then IGST tax. CGST credit never pays SGST tax and vice versa (s.49(5)).
 *   4. Cess credit pays cess only.
 *   5. Reverse-charge tax, interest and late fee are paid in cash only; credit
 *      cannot pay them (s.49(4), s.49(3)).
 *   6. Anything credit does not cover is paid in cash.
 *
 * The one real choice is the split in step 2. It is made to (a) leave the least
 * tax to pay in cash, then (b) leave the CGST and SGST credit balances as equal
 * as possible, because neither can be used for the other's tax.
 *
 * Liability and credit are used as given: net of credit and debit notes as the
 * return reports them. A head that nets to a negative number is treated as nil
 * and flagged (3B cannot carry a negative payable).
 *
 * Works as a classic script and under Node.
 */
(function (root) {
  'use strict';

  const HEADS = ['igst', 'cgst', 'sgst', 'cess'];
  const num = v => { const n = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
  const r2 = n => Math.round(n * 100) / 100 + 0;
  const heads = o => ({ igst: num(o && o.igst), cgst: num(o && o.cgst), sgst: num(o && o.sgst), cess: num(o && o.cess) });
  const sumH = o => r2(HEADS.reduce((t, h) => t + o[h], 0));

  /**
   * Split the IGST credit left after IGST tax between CGST and SGST tax.
   * Returns { x (to CGST), y (to SGST) } with x + y = min(left, Lc + Ls).
   */
  function splitIgst(left, Lc, Ls, C, S) {
    const T = Math.min(left, Lc + Ls);
    const lo = Math.max(0, T - Ls), hi = Math.min(Lc, T);
    const at = x => {
      const y = T - x;
      const cash = Math.max(0, Lc - x - C) + Math.max(0, Ls - y - S);
      const leftC = Math.max(0, C - (Lc - x)), leftS = Math.max(0, S - (Ls - y));
      return { x: r2(x), y: r2(y), cash: r2(cash), gap: r2(Math.abs(leftC - leftS)) };
    };
    const clamp = x => Math.min(hi, Math.max(lo, x));
    // The cash cost is convex and piecewise linear: its minimum set sits between these points.
    const pts = [lo, hi, clamp(Lc - C), clamp(T - (Ls - S))].map(r2);
    const costs = pts.map(x => at(x).cash);
    const best = Math.min(...costs);
    const flat = pts.filter((x, i) => costs[i] <= best + 0.005);
    const a = Math.min(...flat), b = Math.max(...flat);
    // Balance the leftovers inside that range: leftC - leftS rises with x, so bisect for zero.
    const f = x => Math.max(0, C - (Lc - x)) - Math.max(0, S - (Ls - (T - x)));
    let l = a, h = b;
    for (let i = 0; i < 60; i++) { const m = (l + h) / 2; if (f(m) < 0) l = m; else h = m; }
    const root = (l + h) / 2;
    // Whole rupees when every figure is whole (the usual case): a 34.50 split would look odd on a return.
    const whole = [left, Lc, Ls, C, S].every(v => Math.abs(v - Math.round(v)) < 1e-9);
    const cands = (whole ? [a, b, Math.floor(root), Math.ceil(root)] : [a, b, Math.floor(root), Math.ceil(root), r2(root)]).map(clamp).map(r2).map(at);
    cands.sort((p, q) => (p.cash - q.cash) || (p.gap - q.gap) || (q.x - p.x));
    return cands[0];
  }

  /** Spread `need` of IGST tax over CGST and SGST credit, taking from the larger balance first. */
  function spreadOver(need, A, B) {
    const use = Math.min(need, A + B);
    const diff = Math.abs(A - B);
    let fromBig = Math.min(use, diff), rest = use - fromBig;
    let fromA = 0, fromB = 0;
    if (A >= B) fromA = fromBig; else fromB = fromBig;
    const half = Math.floor(rest / 2);
    fromA += half; fromB += half;
    if (rest - 2 * half > 0) { if (A - fromA >= B - fromB) fromA += rest - 2 * half; else fromB += rest - 2 * half; }
    fromA = Math.min(fromA, A); fromB = Math.min(fromB, B);
    return { fromA: r2(fromA), fromB: r2(fromB) };
  }

  /**
   * input:
   *   liab      tax payable other than reverse charge, by head   { igst, cgst, sgst, cess }
   *   rcm       reverse-charge tax payable (cash only)           { igst, cgst, sgst, cess }
   *   interest  interest payable (cash only)                     { igst, cgst, sgst, cess }
   *   fee       late fee payable (cash only)                     { cgst, sgst }
   *   credit    ITC available to use: ledger balance plus the ITC this return adds
   *   cash      electronic cash ledger balance by head (optional, for the shortfall)
   */
  function utilise(input) {
    const warnings = [], steps = [];
    const inL = heads(input.liab), inR = heads(input.rcm), inI = heads(input.interest), inF = heads(input.fee), inCr = heads(input.credit);
    const cashBal = input.cash ? heads(input.cash) : null;
    const L = { ...inL }, I = { ...inCr };
    HEADS.forEach(h => {
      if (L[h] < 0) { warnings.push(`${h.toUpperCase()} tax payable nets to ${L[h]}: treated as nil (credit notes exceed supplies; a negative amount cannot be paid or carried here).`); L[h] = 0; }
      if (I[h] < 0) { warnings.push(`${h.toUpperCase()} credit is negative (${I[h]}): treated as nil. Reverse the excess in table 4(B) instead.`); I[h] = 0; }
    });

    const p = { i_pdi: 0, i_pdc: 0, i_pds: 0, c_pdi: 0, c_pdc: 0, s_pdi: 0, s_pds: 0, cs_pdcs: 0 };
    let rem = { ...L }, cr = { ...I };

    // 1. IGST credit against IGST tax
    p.i_pdi = r2(Math.min(cr.igst, rem.igst));
    cr.igst = r2(cr.igst - p.i_pdi); rem.igst = r2(rem.igst - p.i_pdi);
    if (p.i_pdi) steps.push({ text: `IGST credit ${p.i_pdi} pays IGST tax first.`, ref: 'CGST Act s.49(5)(a), s.49A' });

    // 2. leftover IGST credit against CGST and SGST tax, any proportion
    if (cr.igst > 0 && (rem.cgst + rem.sgst) > 0) {
      const sp = splitIgst(cr.igst, rem.cgst, rem.sgst, cr.cgst, cr.sgst);
      p.c_pdi = sp.x; p.s_pdi = sp.y;
      cr.igst = r2(cr.igst - sp.x - sp.y); rem.cgst = r2(rem.cgst - sp.x); rem.sgst = r2(rem.sgst - sp.y);
      steps.push({ text: `Remaining IGST credit ${r2(sp.x + sp.y)} is split ${sp.x} to CGST tax and ${sp.y} to SGST tax: the split that leaves the least cash to pay, then the most even CGST and SGST credit balances.`, ref: 'CGST Rules r.88A' });
    }

    // 3. CGST and SGST credit against their own tax
    p.c_pdc = r2(Math.min(cr.cgst, rem.cgst)); cr.cgst = r2(cr.cgst - p.c_pdc); rem.cgst = r2(rem.cgst - p.c_pdc);
    p.s_pds = r2(Math.min(cr.sgst, rem.sgst)); cr.sgst = r2(cr.sgst - p.s_pds); rem.sgst = r2(rem.sgst - p.s_pds);
    if (p.c_pdc) steps.push({ text: `CGST credit ${p.c_pdc} pays CGST tax.`, ref: 'CGST Act s.49(5)(c)' });
    if (p.s_pds) steps.push({ text: `SGST credit ${p.s_pds} pays SGST tax.`, ref: 'CGST Act s.49(5)(d), SGST Act' });

    // 4. what is left of CGST/SGST credit may pay IGST tax, but only once IGST credit is used up
    if (rem.igst > 0) {
      if (cr.igst > 0) warnings.push('IGST credit is left while IGST tax is unpaid: this should not happen. Check the figures.');
      const sp = spreadOver(rem.igst, cr.cgst, cr.sgst);
      p.i_pdc = sp.fromA; p.i_pds = sp.fromB;
      cr.cgst = r2(cr.cgst - p.i_pdc); cr.sgst = r2(cr.sgst - p.i_pds); rem.igst = r2(rem.igst - p.i_pdc - p.i_pds);
      if (p.i_pdc || p.i_pds) steps.push({ text: `Credit left after CGST and SGST tax pays IGST tax: ${p.i_pdc} from CGST credit, ${p.i_pds} from SGST credit (taken from the larger balance first).`, ref: 'CGST Act s.49(5)(c)-(d)' });
    }

    // 5. cess credit against cess
    p.cs_pdcs = r2(Math.min(cr.cess, rem.cess)); cr.cess = r2(cr.cess - p.cs_pdcs); rem.cess = r2(rem.cess - p.cs_pdcs);
    if (p.cs_pdcs) steps.push({ text: `Cess credit ${p.cs_pdcs} pays cess.`, ref: 'GST (Compensation to States) Act' });

    // 6. cash: tax left + reverse charge + interest + late fee
    const cashTax = {}, cashNeeded = {}, shortfall = {};
    HEADS.forEach(h => {
      cashTax[h] = r2(rem[h] + inR[h]);
      cashNeeded[h] = r2(cashTax[h] + inI[h] + (inF[h] || 0));
      shortfall[h] = cashBal ? r2(Math.max(0, cashNeeded[h] - cashBal[h])) : null;
    });
    if (sumH(inR)) steps.push({ text: `Reverse-charge tax ${sumH(inR)} is paid in cash only.`, ref: 'CGST Act s.49(4)' });
    if (sumH(inI) || sumH(inF)) steps.push({ text: `Interest ${sumH(inI)} and late fee ${sumH(inF)} are paid in cash only.`, ref: 'CGST Act s.49(3), 49(4)' });
    if (sumH(rem)) steps.push({ text: `Tax not covered by credit, ${sumH(rem)}, is paid in cash.`, ref: 'CGST Act s.49(3)' });

    const itcUsed = { igst: r2(p.i_pdi + p.c_pdi + p.s_pdi), cgst: r2(p.c_pdc + p.i_pdc), sgst: r2(p.s_pds + p.i_pds), cess: p.cs_pdcs };   // credit used, by the head of the credit
    const payable = { igst: r2(L.igst), cgst: r2(L.cgst), sgst: r2(L.sgst), cess: r2(L.cess) };
    // table 6.1 is laid out by liability head: tax payable, then paid through ITC of each head
    const table61 = {
      igst: { payable: payable.igst, byIgst: p.i_pdi, byCgst: p.i_pdc, bySgst: p.i_pds, byCess: 0 },
      cgst: { payable: payable.cgst, byIgst: p.c_pdi, byCgst: p.c_pdc, bySgst: 0, byCess: 0 },
      sgst: { payable: payable.sgst, byIgst: p.s_pdi, byCgst: 0, bySgst: p.s_pds, byCess: 0 },
      cess: { payable: payable.cess, byIgst: 0, byCgst: 0, bySgst: 0, byCess: p.cs_pdcs },
    };
    HEADS.forEach(h => { table61[h].cashTax = cashTax[h]; table61[h].cashInterest = inI[h]; table61[h].cashFee = inF[h] || 0; table61[h].rcm = inR[h]; });

    // legal self-checks: a result that breaks one of these is a bug, not a choice
    const checks = [];
    const ok = (cond, text) => checks.push({ ok: !!cond, text });
    ok(Object.values(p).every(v => v >= -0.005), 'No negative amounts.');
    ok(itcUsed.cgst <= I.cgst + 0.005, 'CGST credit used is within the CGST credit available.');
    ok(itcUsed.sgst <= I.sgst + 0.005 && itcUsed.igst <= I.igst + 0.005 && itcUsed.cess <= I.cess + 0.005, 'SGST, IGST and cess credit used are within what is available.');
    ok(true, 'CGST credit is never used for SGST tax, and SGST credit never for CGST tax (structure of the table: no such cell exists).');
    // s.49A: CGST/SGST credit may be used only when IGST credit is used up or there is no more tax it can pay
    const igstFirst = !(cr.igst > 0.005 && (p.c_pdc + p.s_pds + p.i_pdc + p.i_pds) > 0.005);
    ok(igstFirst, 'IGST credit is used up before CGST or SGST credit is used (s.49A).');
    ok(Math.abs(sumH(payable) - (sumH(itcUsed) + sumH({ igst: rem.igst, cgst: rem.cgst, sgst: rem.sgst, cess: rem.cess }))) < 0.01, 'Tax payable = credit used + tax left for cash.');

    return {
      table61, p, steps, warnings, checks,
      creditLeft: { igst: cr.igst, cgst: cr.cgst, sgst: cr.sgst, cess: cr.cess },
      cashTax, cashNeeded, shortfall,
      totals: { payable: sumH(payable), byCredit: sumH(itcUsed), cashTax: sumH(cashTax), cashNeeded: sumH(cashNeeded), shortfall: cashBal ? sumH(shortfall) : null },
    };
  }

  /**
   * What the portal's own auto-fill puts in table 6.1 (read from the portal's
   * gstr3bctrl.js, autofill_ITCUtlization, Dec 2026): IGST credit on IGST tax,
   * then on Central tax, then on State tax; cess on cess; then Central credit on
   * Central tax, then on IGST tax; then State credit on State tax, then on IGST
   * tax. Same inputs as utilise(); returns { p, cashTax } in the same shape.
   */
  function portalDefault(input) {
    const L = heads(input.liab), C = heads(input.credit), R = heads(input.rcm);
    HEADS.forEach(h => { if (L[h] < 0) L[h] = 0; if (C[h] < 0) C[h] = 0; });
    const p = { i_pdi: 0, i_pdc: 0, i_pds: 0, c_pdi: 0, c_pdc: 0, s_pdi: 0, s_pds: 0, cs_pdcs: 0 };
    const use = (key, credit, tax) => { const v = r2(Math.min(C[credit], L[tax])); p[key] = v; C[credit] = r2(C[credit] - v); L[tax] = r2(L[tax] - v); };
    use('i_pdi', 'igst', 'igst'); use('c_pdi', 'igst', 'cgst'); use('s_pdi', 'igst', 'sgst'); use('cs_pdcs', 'cess', 'cess');
    use('c_pdc', 'cgst', 'cgst'); use('i_pdc', 'cgst', 'igst');
    use('s_pds', 'sgst', 'sgst'); use('i_pds', 'sgst', 'igst');
    const cashTax = {};
    HEADS.forEach(h => { cashTax[h] = r2(L[h] + R[h]); });
    return { p, cashTax, creditLeft: C, cash: sumH(L) };
  }

  /** Ours against the portal's auto-fill: { same, sameCash, saving, ours, portal }. */
  function compareWithPortal(input) {
    const ours = utilise(input), portal = portalDefault(input);
    const oursCash = r2(sumH(ours.cashTax) - sumH(heads(input.rcm)));
    const saving = r2(portal.cash - oursCash);
    const same = Object.keys(ours.p).every(k => Math.abs(ours.p[k] - portal.p[k]) < 0.005);
    return { same, sameCash: Math.abs(saving) < 0.5, saving, oursCash, portalCash: portal.cash, ours, portal };
  }

  const api = { utilise, portalDefault, compareWithPortal, splitIgst, spreadOver, HEADS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ItcUtil = api;
})(typeof window !== 'undefined' ? window : globalThis);
