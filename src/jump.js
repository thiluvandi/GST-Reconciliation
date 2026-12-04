/**
 * jump.js
 * Summary cards that take you to what they count. A card built with
 * jumpAttr(target, count, rows) becomes clickable (and keyboard-focusable)
 * when count is not 0. Clicking it opens the target if it is folded, scrolls
 * to it and briefly highlights it (or the rows given).
 *
 * target: a CSS selector ("#tbl-1-sales"), or "<scope> >> Title A | Title B":
 *         the first folded section inside <scope> whose heading starts with
 *         one of the titles.
 * rows:   optional CSS selector of rows to highlight instead of the section.
 */
(function () {
  'use strict';
  const attr = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

  window.jumpAttr = (target, count, rows) => (Number(count) ? ` data-jump="${attr(target)}"${rows ? ` data-jump-rows="${attr(rows)}"` : ''} tabindex="0" role="button"` : '');

  function find(target) {
    const m = /^(.*?)\s*>>\s*(.+)$/.exec(target);
    if (!m) { const el = document.querySelector(target); return el && (el.closest('.table-wrap') || el); }
    const scope = document.querySelector(m[1]) || document;
    const titles = m[2].split('|').map(t => t.trim().toLowerCase()).filter(Boolean);
    const heads = [...scope.querySelectorAll('details > summary, .section-title, .table-header h3')];
    for (const t of titles) {
      const h = heads.find(x => (x.textContent || '').trim().toLowerCase().startsWith(t));
      if (h) return h.closest('details') || h.closest('.table-wrap') || h;
    }
    return null;
  }

  function flash(els) {
    els.forEach(el => { el.classList.remove('jump-flash'); void el.offsetWidth; el.classList.add('jump-flash'); });
    setTimeout(() => els.forEach(el => el.classList.remove('jump-flash')), 1800);
  }

  function go(card) {
    const el = find(card.dataset.jump);
    if (!el) return;
    // open it, and any folded section around it
    for (let d = el.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;
    if (el.tagName === 'DETAILS') el.open = true;
    const rows = card.dataset.jumpRows ? [...document.querySelectorAll(card.dataset.jumpRows)] : [];
    (rows[0] || el).scrollIntoView({ behavior: 'smooth', block: rows.length ? 'center' : 'start' });
    flash(rows.length ? rows : [el]);
  }

  document.addEventListener('click', e => {
    const card = e.target.closest && e.target.closest('.summary-card[data-jump]');
    if (card) go(card);
  });
  document.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.summary-card[data-jump]')) { e.preventDefault(); go(e.target); }
  });
})();
