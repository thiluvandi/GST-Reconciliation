/**
 * tally-smart.js
 * Pre-fills the "Send to Tally" screen for each GSTR-2B bill:
 *   - which supplier ledger in Tally it belongs to, and
 *   - which ledger it is booked to ("Book to": purchase, direct or indirect
 *     expense, fixed asset),
 * from, in this order: what was chosen last time (remembered in this browser,
 * per company), how the client's own Tally books treated the same supplier
 * (read through the extension, 1.20.0+), and a name that looks like an
 * existing Tally ledger. Nothing here writes to Tally.
 *
 * Classic script; exposes window.TallySmart. Pure functions apart from the
 * localStorage memory.
 */
(function (root) {
  'use strict';

  // ── names ──────────────────────────────────────────────────────────────
  // Words that don't tell suppliers apart, and the short forms people type.
  const NOISE = new Set(['m', 's', 'ms', 'mss', 'the', 'pvt', 'private', 'ltd', 'limited', 'llp', 'co', 'company', 'and', 'of', 'p', 'l', 'opc', 'inc']);
  const SHORT = {
    intl: 'international', int: 'international', ent: 'enterprises', ents: 'enterprises', enterprise: 'enterprises',
    tech: 'technologies', techno: 'technologies', technology: 'technologies', sol: 'solutions', soln: 'solutions', solution: 'solutions',
    serv: 'services', svcs: 'services', svc: 'services', service: 'services', mktg: 'marketing', corp: 'corporation',
    assoc: 'associates', asso: 'associates', bros: 'brothers', inds: 'industries', ind: 'industries', industry: 'industries',
    mfg: 'manufacturing', engg: 'engineering', eng: 'engineering', agency: 'agencies', trader: 'traders', trading: 'traders',
    dist: 'distributors', distributor: 'distributors', pharma: 'pharmaceuticals', elec: 'electricals', electrical: 'electricals',
    natl: 'national', govt: 'government', dept: 'department', mgmt: 'management', consultancy: 'consultants', consulting: 'consultants',
  };

  function tokens(name) {
    return String(name || '').toLowerCase()
      .replace(/\([^)]*\)/g, ' ')                 // "(29AAB…)" tags the extension adds to duplicate names
      .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/)
      .filter(t => t && !NOISE.has(t)).map(t => SHORT[t] || t);
  }

  function editDistance(a, b, cap = 3) {
    if (Math.abs(a.length - b.length) > cap) return cap + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      let best = i;
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < best) best = cur[j];
      }
      if (best > cap) return cap + 1;
      prev = cur;
    }
    return prev[b.length];
  }

  // Two words are the same word if equal, one is a typing slip away, or one is
  // a clear short form of the other ("techno" / "technologies").
  function sameWord(a, b) {
    if (a === b) return true;
    const n = Math.min(a.length, b.length);
    if (n >= 4 && editDistance(a, b, 2) <= (n >= 8 ? 2 : 1)) return true;
    if (n >= 4 && (a.startsWith(b) || b.startsWith(a))) return true;
    return false;
  }

  /**
   * How alike two supplier names are, 0..1. "FLIPKART INTERNET PRIVATE
   * LIMITED" ~ "Flipkart Internet" = 1; "SANGAM MARKETING SERVICES" ~
   * "Sangam Markrting Services" = 1; initials ("CRPL") count too.
   */
  function nameScore(a, b) {
    const A = tokens(a), B = tokens(b);
    if (!A.length || !B.length) return 0;
    const [S, L] = A.length <= B.length ? [A, B] : [B, A];
    // initials: "crpl" against "Consulting Rooms Pvt Ltd" (with or without the Pvt Ltd letters)
    if (S.length === 1 && S[0].length >= 2 && S[0].length <= 6 && L.length >= 2) {
      const raw = (A.length <= B.length ? b : a);
      const all = String(raw || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean);
      if (L.map(t => t[0]).join('') === S[0] || all.map(t => t[0]).join('') === S[0]) return 0.85;
    }
    const used = new Set();
    let matched = 0;
    S.forEach(t => {
      const j = L.findIndex((u, k) => !used.has(k) && sameWord(t, u));
      if (j >= 0) { used.add(j); matched++; }
    });
    if (!matched) return 0;
    // the first word usually carries the name: without it, be much less sure
    const firstOk = sameWord(S[0], L[0]) || used.has(0);
    const coverage = matched / S.length, completeness = matched / L.length;
    return Math.round((firstOk ? 1 : 0.6) * (0.7 * coverage + 0.3 * completeness) * 100) / 100;
  }

  const pan = g => String(g || '').toUpperCase().slice(2, 12);
  const isCreditorLedger = l => /creditor/i.test(l.parent || '') || !!l.gstin;

  /**
   * The Tally ledger that looks like this 2B supplier. Ledgers that carry a
   * GSTIN of a different PAN are a different business and are never offered.
   * Returns { ledger, score, close } (close: another ledger scored nearly the
   * same) or null.
   */
  function similarLedger(name, gstin, ledgers, min = 0.75) {
    const cands = (ledgers || []).filter(l => isCreditorLedger(l) && !(l.gstin && gstin && pan(l.gstin) !== pan(gstin)))
      .map(l => ({ ledger: l.name, score: nameScore(name, l.name) }))
      .filter(c => c.score >= min)
      .sort((x, y) => y.score - x.score);
    if (!cands.length) return null;
    return { ...cands[0], close: cands.length > 1 && cands[1].score >= cands[0].score - 0.05 };
  }

  // ── Tally history (extension op 'history') ─────────────────────────────
  function historyIndex(h) {
    const byParty = new Map(), byGstin = new Map();
    ((h && h.suppliers) || []).forEach(s => {
      byParty.set(String(s.party).toLowerCase(), s);
      if (s.gstin) {
        const list = byGstin.get(s.gstin) || byGstin.set(s.gstin, []).get(s.gstin);
        list.push(s);
      }
    });
    byGstin.forEach(list => list.sort((a, b) => b.count - a.count));
    return { byParty, byGstin };
  }

  // ── memory, per company, in this browser ───────────────────────────────
  const memKey = company => 'gstr_supplier_memory_v1:' + String(company || '');
  function loadMemory(company) {
    try { return JSON.parse(localStorage.getItem(memKey(company)) || '{}') || {}; } catch (e) { return {}; }
  }
  // Suppliers without a GSTIN (an unregistered landlord) are remembered by their cleaned-up name.
  const memId = (gstin, name) => gstin || (tokens(name).length ? 'name:' + tokens(name).join(' ') : '');
  function remember(company, gstin, patch, name) {
    gstin = memId(gstin, name);
    if (!gstin) return;
    try {
      const m = loadMemory(company);
      m[gstin] = { ...(m[gstin] || {}), ...patch, at: new Date().toISOString().slice(0, 10) };
      localStorage.setItem(memKey(company), JSON.stringify(m));
    } catch (e) { /* private window or storage full: just don't remember */ }
  }
  function forget(company) { try { localStorage.removeItem(memKey(company)); } catch (e) { /* ignore */ } }

  /**
   * The pre-fill for one 2B bill.
   *   bill:    { ctin, party (2B name), kind }
   *   ctx:     { ledgers (Tally ledger list), history (historyIndex), memory }
   * Returns { party: { ledger, source }, expense: { ledger, source } | null }
   *   party.source:   remembered | gstin | history | pan | similar | new
   *   expense.source: remembered | history
   * pan / similar / new want a look; the rest are trusted.
   */
  function suggest(bill, ctx) {
    const ledgers = ctx.ledgers || [];
    const byName = new Map(ledgers.map(l => [l.name.toLowerCase(), l]));
    const has = n => !!n && byName.has(String(n).toLowerCase());
    const real = n => byName.get(String(n).toLowerCase()).name;
    const mem = (ctx.memory || {})[memId(bill.ctin, bill.party)] || {};
    const hist = ctx.history || { byParty: new Map(), byGstin: new Map() };
    const usage = n => ((hist.byParty.get(String(n).toLowerCase()) || {}).count || 0);

    let party = null;
    if (has(mem.party)) party = { ledger: real(mem.party), source: 'remembered' };
    if (!party && bill.ctin) {
      const same = ledgers.filter(l => l.gstin && l.gstin === bill.ctin).sort((a, b) => usage(b.name) - usage(a.name));
      if (same.length) party = { ledger: same[0].name, source: 'gstin' };
    }
    if (!party && bill.ctin) {
      const h = (hist.byGstin.get(bill.ctin) || []).find(s => has(s.party));
      if (h) party = { ledger: real(h.party), source: 'history' };
    }
    if (!party && bill.ctin) {
      const p = ledgers.filter(l => l.gstin && pan(l.gstin) === pan(bill.ctin)).sort((a, b) => usage(b.name) - usage(a.name));
      if (p.length) party = { ledger: p[0].name, source: 'pan' };
    }
    if (!party) {
      const s = similarLedger(bill.party, bill.ctin, ledgers);
      if (s) party = { ledger: s.ledger, source: 'similar', score: s.score, close: s.close };
    }
    if (!party) party = { ledger: '', source: 'new' };

    let expense = null;
    if (bill.kind !== 'CN') {
      if (has(mem.expense)) expense = { ledger: real(mem.expense), source: 'remembered' };
      if (!expense) {
        const h = (party.ledger && hist.byParty.get(party.ledger.toLowerCase())) || (hist.byGstin.get(bill.ctin) || [])[0];
        const top = h && (h.expenses || []).find(e => has(e.ledger));
        if (top) expense = { ledger: real(top.ledger), source: 'history', count: top.count, of: h.count };
      }
    }
    return { party, expense };
  }

  /** A ledger named for a GST rate ("Purchase @ 18 %") suits only lines of that rate. */
  function suitsRate(ledger, rate) {
    const m = /(\d+(?:\.\d+)?)\s*%/.exec(String(ledger || ''));
    return !m || Math.abs(Number(m[1]) - Number(rate)) < 0.001;
  }

  const needsLook = s => !!s && (['pan', 'similar', 'new'].includes(s.party.source));

  root.TallySmart = { tokens, nameScore, similarLedger, historyIndex, loadMemory, remember, forget, suggest, suitsRate, needsLook };
})(typeof window !== 'undefined' ? window : globalThis);
