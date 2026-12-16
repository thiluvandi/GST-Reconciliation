/**
 * gstr9.js — GSTR-9 workings from the GSTR-1 (and GSTR-3B) files loaded above.
 *
 *  - Rate-wise split per month and for the year: supplies, credit notes, debit
 *    notes and the net, by rate. Invoice lines carry the rate in the portal's
 *    official GSTR-1 file; the extension's quick files carry table 12 (HSN)
 *    instead, which is net of credit notes, so supplies there are worked back
 *    as net + credit notes − debit notes (a note's rate is tax ÷ taxable).
 *  - Table 17 draft: HSN-wise outward supplies for the year from table 12.
 *  - Tables 4 and 5 draft: the year's GSTR-1 sections mapped to GSTR-9.
 *  - Tables 10 / 11 candidates: amendments filed in the next year's GSTR-1
 *    (April to November).
 *  - GSTR-1 vs GSTR-3B (table 9 check): tax by month and head.
 *
 * Pure functions, no DOM. Works in the page (window.Gstr9) and in Node.
 */
(function (root) {
  'use strict';

  const HEADS = ['txval', 'iamt', 'camt', 'samt', 'csamt'];
  const r2 = n => Math.round((Number(n) || 0) * 100) / 100 + 0;
  const num = v => Number(v) || 0;
  const zero = () => ({ txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 });
  const addTo = (t, d, sign = 1) => { HEADS.forEach(h => { t[h] = r2(t[h] + sign * num(d[h])); }); return t; };
  const isZero = t => HEADS.every(h => Math.abs(t[h]) < 0.005);
  const taxOf = d => num(d.iamt) + num(d.camt) + num(d.samt);

  // ── Periods ───────────────────────────────────────────────────────────────
  const fpOf = raw => String((raw && (raw.fp || raw.ret_period || (raw.data && (raw.data.fp || raw.data.ret_period)))) || '').replace(/\D/g, '');
  /** 'MMYYYY' → { y, m } */
  const ym = fp => ({ m: parseInt(fp.slice(0, 2), 10), y: parseInt(fp.slice(2), 10) });
  /** First year of the financial year an 'MMYYYY' period falls in (Apr–Mar). */
  const fyStart = fp => { const { m, y } = ym(fp); return m >= 4 ? y : y - 1; };
  const fyLabel = y => `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
  const monthLabel = fp => { const { m, y } = ym(fp); return new Date(2000, m - 1, 1).toLocaleString('en', { month: 'short' }) + '-' + String(y).slice(2); };
  const sortKey = fp => { const { m, y } = ym(fp); return y * 100 + m; };

  // GST 2.0 slabs and the older ones; anything else is shown as worked out.
  const SLABS = [0, 0.1, 0.25, 1, 1.5, 3, 5, 6, 7.5, 12, 18, 28, 40];
  /** Rate of a note or line from tax ÷ taxable; null when it fits no slab. */
  function rateFromAmounts(d) {
    const tx = num(d.txval), tax = taxOf(d);
    if (Math.abs(tx) < 0.5) return null;
    const r = Math.abs(tax / tx) * 100;
    const tol = Math.max(0.05, 100 * 0.6 / Math.abs(tx));
    const hit = SLABS.find(s => Math.abs(s - r) <= tol);
    return hit === undefined ? null : hit;
  }
  const rateKey = r => (r === null || r === undefined || r === '' ? 'unknown' : String(Math.round(Number(r) * 1000) / 1000));

  // ── Reading a GSTR-1 file ───────────────────────────────────────────────
  const lines = list => (Array.isArray(list) ? list : []);
  // Official files keep export lines flat ({ txval, rt, iamt }); others under itm_det.
  const det = item => (item && item.itm_det) || item || {};

  /** Every supply line of the file with its rate (null when the file has none). */
  function supplyLines(raw) {
    const out = [];
    const push = (sec, d, extra) => out.push({ sec, rt: d.rt === undefined || d.rt === null || d.rt === '' ? null : num(d.rt), ...pick(d), ...extra });
    lines(raw.b2b).forEach(s => lines(s.inv).forEach(inv => lines(inv.itms).forEach(it =>
      push('b2b', det(it), { inv_typ: inv.inv_typ || 'R', rchrg: inv.rchrg || 'N', from1a: !!inv.from_gstr1a, summary: s.ctin === 'SUMMARY' }))));
    lines(raw.b2cl).forEach(s => lines(s.inv).forEach(inv => lines(inv.itms).forEach(it => push('b2cl', det(it), { summary: inv.inum === 'summary total' }))));
    lines(raw.exp).forEach(s => lines(s.inv).forEach(inv => lines(inv.itms).forEach(it => push('exp', det(it), { exp_typ: s.exp_typ || '', summary: inv.inum === 'summary total' }))));
    lines(raw.b2cs).forEach(r => push('b2cs', r, { from1a: !!r.from_gstr1a, summary: r.sply_ty === 'ALL' }));
    return out;
  }
  /** Every credit / debit note line: { sec, ntty: 'C'|'D', rt, amounts (positive) }. */
  function noteLines(raw) {
    const out = [];
    const push = (sec, nt, d) => out.push({ sec, ntty: String(nt.ntty || 'C').toUpperCase(), typ: nt.typ || nt.inv_typ || '', rt: d.rt === undefined || d.rt === null || d.rt === '' ? null : num(d.rt), ...pick(d) });
    lines(raw.cdnr).forEach(s => {
      if (s.ctin === 'SUMMARY') return;   // the totals file's net figure; its rows come in note_rows
      lines(s.nt).forEach(nt => lines(nt.itms).forEach(it => push('cdnr', nt, det(it))));
    });
    lines(raw.cdnur).forEach(nt => { if (nt.nt_num === 'summary total') return; lines(nt.itms).forEach(it => push('cdnur', nt, det(it))); });
    // The extension's quick files: one row per note, no rate.
    if (!out.length) lines(raw.note_rows).forEach(n => out.push({ sec: String(n.sec || '').toLowerCase(), ntty: String(n.ntty || 'C').toUpperCase(), typ: n.typ || '', rt: null, ...pick(n) }));
    return out;
  }
  function pick(d) { return { txval: num(d.txval), iamt: num(d.iamt), camt: num(d.camt), samt: num(d.samt), csamt: num(d.csamt) }; }

  /** Table 12 rows of the file (official `hsn.data` or `hsn.hsn_b2b/hsn_b2c`). */
  function hsnRows(raw) {
    const h = raw && raw.hsn;
    if (!h) return null;
    const rows = Array.isArray(h) ? h : [...lines(h.data), ...lines(h.hsn_b2b), ...lines(h.hsn_b2c)];
    return rows.map(r => ({
      hsn: String(r.hsn_sc || ''), desc: r.desc || r.user_desc || '', uqc: r.uqc || '', qty: num(r.qty),
      rt: r.rt === undefined || r.rt === null || r.rt === '' ? null : num(r.rt), ...pick(r)
    }));
  }

  // ── Rate-wise split of one month ────────────────────────────────────────
  /**
   * @returns {{ fp, label, source: 'invoices'|'hsn'|'none', rates: { [rate]: { supplies, cn, dn, net } },
   *            unknown: object|null, hsnCheck: string|null, notes: string[] }}
   */
  function monthRates(raw) {
    const fp = fpOf(raw);
    const res = { fp, label: fp ? monthLabel(fp) : 'Unknown', source: 'none', rates: {}, hsnCheck: null, notes: [] };
    const slot = k => (res.rates[k] = res.rates[k] || { supplies: zero(), cn: zero(), dn: zero(), net: zero() });
    const sup = supplyLines(raw), notes = noteLines(raw), hsn = hsnRows(raw);
    const supRated = sup.length && sup.every(l => l.rt !== null && !l.summary);
    const noteRated = notes.every(l => l.rt !== null);
    const notesTotalFromFile = notesFromSummaryNet(raw);

    if (supRated && noteRated && !notesTotalFromFile) {
      res.source = 'invoices';
      sup.forEach(l => addTo(slot(rateKey(l.rt)).supplies, l));
      notes.forEach(l => addTo(slot(rateKey(l.rt))[l.ntty === 'D' ? 'dn' : 'cn'], l));
    } else if (hsn) {
      res.source = 'hsn';
      hsn.forEach(r => addTo(slot(rateKey(r.rt)).net, r));
      // Supplies = net + credit notes − debit notes, by the note's own rate.
      notes.forEach(n => {
        const k = rateKey(n.rt !== null ? n.rt : rateFromAmounts(n));
        addTo(slot(k)[n.ntty === 'D' ? 'dn' : 'cn'], n);
      });
      if (notesTotalFromFile && !notes.length) res.notes.push('Credit and debit notes are only known as a net total for this month, so supplies are shown net of them.');
      Object.values(res.rates).forEach(s => { s.supplies = addTo(addTo(addTo(zero(), s.net), s.cn), s.dn, -1); });
      if (raw.hsn_check) res.hsnCheck = raw.hsn_check;
      // B2CS rows of a filed GSTR-1A carry their rate; B2B rows of 1A do not.
      const r1a = sup.filter(l => l.from1a);
      if (r1a.length) {
        r1a.forEach(l => {
          const k = rateKey(l.rt !== null ? l.rt : rateFromAmounts(l));
          addTo(slot(k).supplies, l); addTo(slot(k).net, l);
        });
        res.notes.push('GSTR-1A rows are added by their rate (worked out from tax ÷ taxable where 1A gives none).');
      }
    } else {
      res.notes.push(raw.hsn_unavailable
        ? `No rate split: table 12 (HSN) could not be read (${raw.hsn_unavailable}).`
        : 'No rate split: this file has neither invoice rates nor table 12 (HSN). Download GSTR-1 again with extension 1.22.0 or later.');
      return res;
    }
    if (res.source === 'invoices') Object.values(res.rates).forEach(s => { s.net = addTo(addTo(addTo(zero(), s.supplies), s.cn, -1), s.dn); });

    // Cross-check: invoice-based net per rate against table 12.
    if (res.source === 'invoices' && hsn) {
      const byRate = {};
      hsn.forEach(r => addTo(byRate[rateKey(r.rt)] = byRate[rateKey(r.rt)] || zero(), r));
      const off = [...new Set([...Object.keys(byRate), ...Object.keys(res.rates)])].filter(k => {
        const a = (res.rates[k] || {}).net || zero(), b = byRate[k] || zero();
        return HEADS.some(h => Math.abs(a[h] - b[h]) > 1);
      });
      res.hsnCheck = off.length ? `Table 12 (HSN) differs from the invoices at ${off.map(k => k === 'unknown' ? 'an unknown rate' : k + '%').join(', ')}` : 'Table 12 (HSN) agrees with the invoices at every rate';
    }
    return res;
  }
  // The quick "totals" file writes notes as one net summary row with no detail.
  function notesFromSummaryNet(raw) {
    return lines(raw.cdnr).some(s => s.ctin === 'SUMMARY') || lines(raw.cdnur).some(n => n.nt_num === 'summary total');
  }

  // ── Tables 4 and 5 for one month ────────────────────────────────────────
  // GSTR-9 rows built from GSTR-1. Notes are kept apart (4I / 4J, 5H / 5I);
  // amendments go to 4K / 4L (or 5J / 5K) by their sign.
  const T4 = ['4A', '4B', '4C', '4D', '4E', '4F', '4G1', '4I', '4J', '4K', '4L'];
  const T5 = ['5A', '5B', '5C', '5D', '5E', '5F', '5H', '5I', '5J', '5K'];

  function monthTables(raw) {
    const t = {}; [...T4, ...T5].forEach(k => { t[k] = zero(); });
    const flags = [];
    const sum = Array.isArray(raw.portal_summary) ? raw.portal_summary : null;
    const S = (name, parent) => {
      const list = parent ? ((sum.find(s => s.sec_nm === parent) || {}).subs || []) : sum;
      const e = list.find(s => s.sec_nm === name);
      return e ? { txval: num(e.txval), iamt: num(e.igst), camt: num(e.cgst), samt: num(e.sgst), csamt: num(e.cess), rec: num(e.rec), nil: num(e.nil), exempt: num(e.exempt), nongst: num(e.nongst) } : null;
    };
    const put = (k, d, sign = 1) => { if (d) addTo(t[k], d, sign); };
    const amend = (d, taxable) => { if (!d || isZero(d)) return; const pos = (d.txval + taxOf(d)) >= 0; put(taxable ? (pos ? '4K' : '4L') : (pos ? '5J' : '5K'), d, pos ? 1 : -1); };

    if (sum) {
      put('4A', S('B2CS')); put('4A', S('B2CL'));
      put('4B', S('B2B_4A'));
      put('4C', S('EXPWP', 'EXP'));
      put('4D', S('B2B_SEZWP'));
      put('4E', S('B2B_6C'));
      put('4F', S('AT')); put('4F', S('TXPD'), -1);
      ['ECOM_REG', 'ECOM_UNREG', 'ECOM_DE', 'ECOM_SEZWP', 'ECOM_SEZWOP'].forEach(n => put('4G1', S(n)));
      put('5A', S('EXPWOP', 'EXP'));
      put('5B', S('B2B_SEZWOP'));
      put('5C', S('B2B_4B'));
      const nil = S('NIL');
      if (nil) { t['5D'].txval = r2(t['5D'].txval + nil.exempt); t['5E'].txval = r2(t['5E'].txval + nil.nil); t['5F'].txval = r2(t['5F'].txval + nil.nongst); }

      // Notes: the summary gives each sub-section's net (debit − credit), signed.
      const taxableNotes = [S('CDNR_4A', 'CDNR'), S('CDNR_6C', 'CDNR'), S('CDNR_SEZWP', 'CDNR'), S('B2CL', 'CDNUR'), S('EXPWP', 'CDNUR')].filter(Boolean);
      const otherNotes = [S('CDNR_SEZWOP', 'CDNR'), S('CDNR_4B', 'CDNR'), S('EXPWOP', 'CDNUR')].filter(Boolean);
      const rows = noteLines(raw);
      const kinds = new Set(rows.map(r => r.ntty));
      const split = (subs, cnKey, dnKey) => subs.forEach(d => {
        if (isZero(d)) return;
        if (kinds.size === 1) {                      // every note this month is one kind: exact
          if (kinds.has('D')) put(dnKey, d); else put(cnKey, d, -1);
        } else {                                     // mixed or unknown: net by its sign
          if (d.txval + taxOf(d) < 0) put(cnKey, d, -1); else put(dnKey, d);
          if (kinds.size > 1) flags.push('credit and debit notes in the same month: 4I/4J (5H/5I) show their net');
        }
      });
      split(taxableNotes, '4I', '4J');
      split(otherNotes, '5H', '5I');

      ['B2BA_4A', 'B2BA_6C', 'B2BA_SEZWP', 'B2CLA', 'B2CSA', 'ATA'].forEach(n => amend(S(n), true));
      const txpda = S('TXPDA'); if (txpda) amend({ ...txpda, ...Object.fromEntries(HEADS.map(h => [h, -txpda[h]])) }, true);
      amend(S('EXPWP', 'EXPA'), true); amend(S('EXPWOP', 'EXPA'), false);
      amend(S('B2BA_SEZWOP'), false); amend(S('B2BA_4B'), false);
      ['CDNRA_4A', 'CDNRA_6C', 'CDNRA_SEZWP'].forEach(n => amend(S(n, 'CDNRA'), true));
      ['CDNRA_SEZWOP', 'CDNRA_4B'].forEach(n => amend(S(n, 'CDNRA'), false));
      amend(S('B2CL', 'CDNURA'), true); amend(S('EXPWP', 'CDNURA'), true); amend(S('EXPWOP', 'CDNURA'), false);
      ['ECOMA_REG', 'ECOMA_UNREG', 'ECOMA_DE', 'ECOMA_SEZWP', 'ECOMA_SEZWOP'].forEach(n => amend(S(n), true));
    } else {
      // Official GSTR-1 file: from the invoices themselves.
      supplyLines(raw).forEach(l => {
        if (l.sec === 'b2cs' || l.sec === 'b2cl') put('4A', l);
        else if (l.sec === 'exp') put(/WOPAY|WOP/i.test(l.exp_typ) ? '5A' : '4C', l);
        else if (l.sec === 'b2b') {
          if (l.rchrg === 'Y') put('5C', l);
          else if (l.inv_typ === 'SEWP') put('4D', l);
          else if (l.inv_typ === 'SEWOP') put('5B', l);
          else if (l.inv_typ === 'DE') put('4E', l);
          else put('4B', l);
        }
      });
      noteLines(raw).forEach(n => {
        const other = /SEWOP|EXPWOP/i.test(n.typ);
        put(other ? (n.ntty === 'D' ? '5I' : '5H') : (n.ntty === 'D' ? '4J' : '4I'), n);
      });
      lines(raw.nil && raw.nil.inv).forEach(r => { t['5D'].txval = r2(t['5D'].txval + num(r.expt_amt)); t['5E'].txval = r2(t['5E'].txval + num(r.nil_amt)); t['5F'].txval = r2(t['5F'].txval + num(r.ngsup_amt)); });
      lines(raw.at).forEach(r => lines(r.itms).forEach(it => put('4F', det(it))));
      lines(raw.txpd).forEach(r => lines(r.itms).forEach(it => put('4F', det(it), -1)));
      const amended = ['b2ba', 'b2cla', 'b2csa', 'expa', 'cdnra', 'cdnura'].filter(k => lines(raw[k]).length);
      if (amended.length) flags.push(`amendments (${amended.join(', ').toUpperCase()}) are in the file but not placed in 4K/4L: the official file has the amended values, not the change`);
      if (lines(raw.ecom).length || lines(raw.supeco).length) flags.push('e-commerce sections are in the file but not placed in 4G1');
    }

    // A filed GSTR-1A the extension merged in: its B2B and B2CS rows.
    if (sum) supplyLines(raw).filter(l => l.from1a).forEach(l => put(l.sec === 'b2cs' ? '4A' : '4B', l));
    if (raw.gstr1a && raw.gstr1a.state === 'unverified') flags.push('GSTR-1A for this month could not be checked');
    return { t, flags: [...new Set(flags)], basis: sum ? 'portal summary' : 'invoices' };
  }

  // ── Table 17 (HSN) for the year ─────────────────────────────────────────
  function table17(raws) {
    const map = new Map();
    const missing = [];
    raws.forEach(raw => {
      const rows = hsnRows(raw);
      if (!rows) { missing.push(monthLabel(fpOf(raw))); return; }
      rows.forEach(r => {
        const k = [r.hsn, r.uqc, rateKey(r.rt)].join('|');
        if (!map.has(k)) map.set(k, { hsn: r.hsn, desc: r.desc, uqc: r.uqc, rt: r.rt, qty: 0, ...zero() });
        const e = map.get(k);
        if (!e.desc && r.desc) e.desc = r.desc;
        e.qty = r2(e.qty + r.qty); addTo(e, r);
      });
    });
    const rows = [...map.values()].sort((a, b) => a.hsn.localeCompare(b.hsn) || num(a.rt) - num(b.rt));
    return { rows, missing };
  }

  // ── GSTR-1 vs GSTR-3B by month (table 9 check) ──────────────────────────
  function threeBOutward(raw) {
    const inner = raw.data || raw;
    const s = inner.sup_details || {};
    const t = zero();
    [s.osup_det, s.osup_zero].forEach(d => d && addTo(t, d));
    return t;
  }

  // ── Whole year ──────────────────────────────────────────────────────────
  /**
   * @param {object[]} r1Raws  GSTR-1 files (any months)
   * @param {object[]} r3bRaws GSTR-3B files (any months)
   * @param {number} [fy] first year of the FY; default: the latest FY with GSTR-1
   * @param {function} [r1Totals] parseGSTR1 (page) for the GSTR-1 liability per month
   */
  function build(r1Raws, r3bRaws, fy, r1Totals) {
    const r1 = (r1Raws || []).filter(r => /^\d{6}$/.test(fpOf(r)));
    const fys = [...new Set(r1.map(r => fyStart(fpOf(r))))].sort();
    if (fy === undefined) fy = fys[fys.length - 1];
    const inFy = fp => fyStart(fp) === fy;
    const late = fp => { const { m, y } = ym(fp); return y === fy + 1 && m >= 4 && m <= 11; };
    const months = r1.filter(r => inFy(fpOf(r))).sort((a, b) => sortKey(fpOf(a)) - sortKey(fpOf(b)));
    const lateMonths = r1.filter(r => late(fpOf(r))).sort((a, b) => sortKey(fpOf(a)) - sortKey(fpOf(b)));

    // Rate-wise
    const perMonth = months.map(monthRates);
    const year = {};
    perMonth.forEach(m => Object.entries(m.rates).forEach(([k, s]) => {
      const y = year[k] = year[k] || { supplies: zero(), cn: zero(), dn: zero(), net: zero() };
      ['supplies', 'cn', 'dn', 'net'].forEach(p => addTo(y[p], s[p]));
    }));
    const rateOrder = k => (k === 'unknown' ? 1e9 : Number(k));
    const rateKeys = Object.keys(year).sort((a, b) => rateOrder(a) - rateOrder(b));

    // Tables 4 / 5
    const tables = months.map(r => ({ fp: fpOf(r), label: monthLabel(fpOf(r)), ...monthTables(r) }));
    const tYear = {}; [...T4, ...T5].forEach(k => { tYear[k] = zero(); });
    tables.forEach(m => Object.keys(tYear).forEach(k => addTo(tYear[k], m.t[k])));
    const t4n = zero(); ['4A', '4B', '4C', '4D', '4E', '4F', '4G1', '4J', '4K'].forEach(k => addTo(t4n, tYear[k])); ['4I', '4L'].forEach(k => addTo(t4n, tYear[k], -1));
    const t5n = zero(); ['5A', '5B', '5C', '5D', '5E', '5F', '5I', '5J'].forEach(k => addTo(t5n, tYear[k])); ['5H', '5K'].forEach(k => addTo(t5n, tYear[k], -1));

    // Tables 10 / 11 candidates: amendments in next year's April–November.
    const lateRows = lateMonths.map(r => {
      const m = monthTables(r);
      const plus = addTo(addTo(zero(), m.t['4K']), m.t['5J']), minus = addTo(addTo(zero(), m.t['4L']), m.t['5K']);
      return { fp: fpOf(r), label: monthLabel(fpOf(r)), plus, minus, hasSummary: Array.isArray(r.portal_summary) };
    }).filter(x => !isZero(x.plus) || !isZero(x.minus) || !x.hasSummary);

    // GSTR-1 vs 3B
    const g3 = new Map((r3bRaws || []).map(r => [fpOf(r), r]).filter(([fp]) => /^\d{6}$/.test(fp) && inFy(fp)));
    const vs3b = months.map(r => {
      const fp = fpOf(r);
      let g1 = null;
      if (r1Totals) { const p = r1Totals(r); const v = Object.values(p)[0]; if (v) g1 = { txval: r2(v.taxable), iamt: r2(v.igst), camt: r2(v.cgst), samt: r2(v.sgst), csamt: 0 }; }
      const b = g3.has(fp) ? threeBOutward(g3.get(fp)) : null;
      const diff = g1 && b ? addTo(addTo(zero(), g1), b, -1) : null;
      return { fp, label: monthLabel(fp), g1, b3: b, diff };
    });

    return {
      fy, fyLabel: fy === undefined ? '' : fyLabel(fy), fys,
      monthsLoaded: months.map(r => monthLabel(fpOf(r))),
      missingMonths: fy === undefined ? [] : expectedMonths(fy).filter(fp => !months.some(r => fpOf(r) === fp)).map(monthLabel),
      rates: { perMonth, year, rateKeys },
      tables: { perMonth: tables, year: tYear, net4: t4n, net5: t5n },
      table17: table17(months),
      late: { rows: lateRows, loaded: lateMonths.map(r => monthLabel(fpOf(r))) },
      vs3b
    };
  }
  function expectedMonths(fy) {
    const out = [];
    for (let i = 0; i < 12; i++) { const m = ((3 + i) % 12) + 1, y = m >= 4 ? fy : fy + 1; out.push(String(m).padStart(2, '0') + y); }
    return out;
  }

  const api = { build, monthRates, monthTables, table17, rateFromAmounts, fyStart, fyLabel, fpOf, monthLabel, T4, T5, HEADS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Gstr9 = api;
})(typeof window !== 'undefined' ? window : globalThis);
