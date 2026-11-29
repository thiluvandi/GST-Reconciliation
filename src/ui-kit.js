/**
 * Page shell helpers: the "i" info buttons and the report grid.
 *
 *  - infoBtn(html)   a small "i" button; clicking it shows `html` in a popover.
 *                    `html` is trusted markup, so callers escape their own data.
 *  - setTile(id, {value, sub, cls})   updates a grid tile's headline.
 *  - openPanel(name) / the URL hash (#books, #sales, ...) switch between the
 *                    grid ("home") and one report at full width.
 *
 * Loaded before the other scripts, which call these when they render.
 */
'use strict';

const kitKey = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const kitAttr = s => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function infoBtn(html, label) {
  return `<button type="button" class="info-btn" data-info="${kitAttr(html)}" aria-label="${kitAttr(label || 'About this table')}" title="${kitAttr(label || 'About this table')}">i</button>`;
}

// ── Popover ─────────────────────────────────────────────────────────────────
let infoPop = null, infoOwner = null;

function closeInfo() {
  if (infoPop) { infoPop.remove(); infoPop = null; }
  if (infoOwner) { infoOwner.setAttribute('aria-expanded', 'false'); infoOwner = null; }
}

function openInfo(btn) {
  closeInfo();
  infoPop = document.createElement('div');
  infoPop.className = 'info-pop';
  infoPop.setAttribute('role', 'dialog');
  infoPop.innerHTML = btn.dataset.info || '';
  document.body.appendChild(infoPop);
  infoOwner = btn; btn.setAttribute('aria-expanded', 'true');
  const r = btn.getBoundingClientRect(), pw = infoPop.offsetWidth, ph = infoPop.offsetHeight;
  let left = Math.min(Math.max(8, r.left + r.width / 2 - pw / 2), window.innerWidth - pw - 8);
  let top = r.bottom + 8;
  if (top + ph > window.innerHeight - 8 && r.top - ph - 8 > 8) top = r.top - ph - 8;   // no room below
  infoPop.style.left = (left + window.scrollX) + 'px';
  infoPop.style.top = (top + window.scrollY) + 'px';
}

document.addEventListener('click', e => {
  const btn = e.target.closest && e.target.closest('.info-btn');
  if (btn) {
    e.preventDefault(); e.stopPropagation();       // the button may sit inside a <summary>
    if (infoOwner === btn) closeInfo(); else openInfo(btn);
    return;
  }
  if (infoPop && !e.target.closest('.info-pop')) closeInfo();
}, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeInfo(); });
window.addEventListener('resize', closeInfo);

// ── Report grid ─────────────────────────────────────────────────────────────
const PANELS = ['summary', 'tables', 'recon', 'books', 'sales', 'itc'];

function setTile(id, { value, sub, cls } = {}) {
  const t = document.getElementById('tile-' + id);
  if (!t) return;
  t.querySelector('.tile-value').textContent = value ?? '—';
  t.querySelector('.tile-value').className = 'tile-value ' + (cls || '');
  t.querySelector('.tile-sub').textContent = sub || '';
}

/** Show the grid or one report. Unknown names fall back to the grid. */
function showView(name) {
  closeInfo();
  const view = PANELS.includes(name) ? name : 'home';
  if (document.body.dataset.view === view) return;
  document.body.dataset.view = view;
  const panel = document.querySelector(`.panel[data-panel="${view}"]`);
  const title = document.getElementById('panel-title'), help = document.getElementById('panel-help');
  if (panel && title) {
    title.textContent = panel.dataset.title || '';
    help.innerHTML = panel.dataset.help ? infoBtn(panel.dataset.help, 'About this report') : '';
  }
  window.scrollTo(0, 0);
}

function openPanel(name) {
  if (['summary', 'tables', 'recon'].includes(name) && !document.body.classList.contains('has-results')) {
    if (typeof addNotice === 'function') addNotice('info', 'Add GSTR-1, GSTR-2B and GSTR-3B files and click Run Reconciliation to fill this report.');
    return;
  }
  if (location.hash.slice(1) === name) showView(name); else location.hash = name;
}

// ── Cards that jump to their detail ─────────────────────────────────────────
// A card with data-target="Some section title" scrolls to the section with that
// title in its own report; with data-panel set, it opens that report first, and
// data-target="#id" points at an element by id.
function jumpTo(card) {
  const panelName = card.dataset.panel, sel = card.dataset.target;
  if (panelName && document.body.dataset.view !== panelName) { showView(panelName); location.hash = panelName; }
  const root = panelName ? document.querySelector(`.panel[data-panel="${panelName}"]`) : card.closest('.panel');
  const el = sel.startsWith('#') ? document.querySelector(sel) : root && root.querySelector(`[data-key="${kitKey(sel)}"]`);
  if (!el) return;
  const wrap = el.closest('.table-wrap') || el;
  if (wrap.tagName === 'DETAILS') wrap.open = true;
  requestAnimationFrame(() => {
    wrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
    wrap.classList.remove('jump-flash'); void wrap.offsetWidth; wrap.classList.add('jump-flash');
  });
}
document.addEventListener('click', e => { const c = e.target.closest && e.target.closest('.summary-card[data-target]'); if (c) jumpTo(c); });
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const c = e.target.closest && e.target.closest('.summary-card[data-target]');
  if (c) { e.preventDefault(); jumpTo(c); }
});
// Cards are built as plain HTML by several scripts; make the linked ones focusable.
function cardTarget(target, panel) {
  return target ? ` data-target="${kitAttr(target)}"${panel ? ` data-panel="${panel}"` : ''} role="button" tabindex="0" title="Click to see these"` : '';
}

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.tile').forEach(t => t.addEventListener('click', () => openPanel(t.dataset.open)));
  const back = document.getElementById('btn-back');
  if (back) back.addEventListener('click', () => { location.hash = ''; showView('home'); });
  window.addEventListener('hashchange', () => showView(location.hash.slice(1)));
  const start = location.hash.slice(1);
  showView(['summary', 'tables', 'recon'].includes(start) ? 'home' : start);   // those need a run first
});

const TILE_DEFAULTS = {
  summary: 'Run the reconciliation first', tables: 'GSTR-3B, GSTR-1 and GSTR-2B by month', recon: 'GSTR-1 vs 3B, and 2B vs 3B',
  books: 'Import from Tally to compare', sales: 'Import sales from Tally to compare', itc: 'Load GSTR-3B to compare'
};
function resetTiles(ids) { ids.forEach(id => setTile(id, { value: '—', sub: TILE_DEFAULTS[id] })); }
