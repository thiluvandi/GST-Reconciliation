/**
 * Small "i" buttons for explanations. Tables are rendered by several scripts
 * with innerHTML, so instead of each one building its own button this watches
 * the page: any <p class="bk-fold"> inside a <details> is removed and its text
 * moves into a popover behind an "i" button in that section's heading.
 * Static buttons written in the HTML (<button class="info-btn" data-info="…">)
 * work the same way. Text is only ever set with textContent.
 */
(function () {
  'use strict';
  let pop = null, owner = null;

  function close() {
    if (pop) { pop.remove(); pop = null; }
    if (owner) { owner.setAttribute('aria-expanded', 'false'); owner = null; }
  }

  function open(btn) {
    close();
    pop = document.createElement('div');
    pop.className = 'info-pop';
    pop.setAttribute('role', 'dialog');
    // A button made from a hint reads the hint's current text, as the page keeps changing it.
    String(btn._src ? btn._src.textContent.trim() : (btn.dataset.info || '')).split('\n\n').forEach(t => {
      const p = document.createElement('p'); p.textContent = t; pop.appendChild(p);
    });
    document.body.appendChild(pop);
    owner = btn; btn.setAttribute('aria-expanded', 'true');
    const r = btn.getBoundingClientRect();
    const w = Math.min(340, window.innerWidth - 24);
    pop.style.width = w + 'px';
    pop.style.left = Math.max(12, Math.min(window.scrollX + r.left - 8, window.scrollX + window.innerWidth - w - 12)) + 'px';
    pop.style.top = (window.scrollY + r.bottom + 8) + 'px';
  }

  document.addEventListener('click', e => {
    const btn = e.target.closest && e.target.closest('.info-btn');
    if (btn) {
      e.preventDefault(); e.stopPropagation();          // inside <summary>: don't fold the section
      if (owner === btn) close(); else open(btn);
      return;
    }
    if (pop && !pop.contains(e.target)) close();
  }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });

  function makeButton(text) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'info-btn'; b.textContent = 'i';
    b.setAttribute('aria-label', 'More information'); b.setAttribute('aria-expanded', 'false');
    b.dataset.info = text;
    return b;
  }

  function fold(root) {
    if (!root.querySelectorAll) return;
    root.querySelectorAll('p.bk-fold').forEach(p => {
      const details = p.closest('details');
      const summary = details && details.querySelector(':scope > summary');
      const text = p.textContent.trim();
      if (!summary || !text) return;
      const have = summary.querySelector('.info-btn');
      if (have) have.dataset.info += '\n\n' + text; else summary.appendChild(makeButton(text));
      p.remove();
    });
  }

  // Hints beside buttons ("Load GSTR-2B above, then…"): hidden, with their
  // current text behind an "i". The page rewrites them as files load, so the
  // button follows the span and disappears while the hint is empty.
  function foldHints() {
    document.querySelectorAll('.run-hint[data-fold]').forEach(span => {
      const b = makeButton('');
      b._src = span;
      span.after(b);
      const sync = () => { b.hidden = !span.textContent.trim(); };
      sync();
      new MutationObserver(sync).observe(span, { childList: true, characterData: true, subtree: true });
    });
  }

  function start() {
    foldHints();
    fold(document.body);
    new MutationObserver(muts => muts.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1) fold(n); })))
      .observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
