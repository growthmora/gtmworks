/* gtmworks · round 9 · C11. Lists and Kanban tasks move by drag, as cards do.
   Each drop goes through a guarded action (r9ListDrop needs card editing, r9TaskDrop a Contributor or above), so a
   drag meets the same check as a click, a key or a call. Not on a phone, where a drag scrolls (as the board's cards). */
(function () {
  const GW = window.GW, A = GW.acts;
  Object.assign(A, {
    r9ListDrop(app, el) { const [id, to] = String(el.dataset.arg || '').split('|'), from = GW.lists.findIndex(l => l.id === id); if (from < 0) return;
      const j = Math.max(0, Math.min(GW.lists.length - 1, +to)); if (isNaN(j) || j === from) return; const [l] = GW.lists.splice(from, 1); GW.lists.splice(j, 0, l); app.update('body');
      app.toast(`Moved the list “${l.n}”.`, () => { const k = GW.lists.indexOf(l); if (k >= 0) GW.lists.splice(k, 1); GW.lists.splice(from, 0, l); app.update('body'); }); },
    r9TaskDrop(app, el) { const [id, col] = String(el.dataset.arg || '').split('|'), t = GW.tasks.find(x => x.id === id); if (!t || !col || t.col === col) return;
      const old = t.col; t.col = col; app.update('body'); app.toast(`Moved “${t.t}” to ${col}.`, () => { t.col = old; app.update('body'); }); }
  });
  let drag = null, eatClick = false;
  document.addEventListener('pointerdown', e => {
    const app = GW.app; if (!app || app.phone || e.button !== 0 || app.root.offsetWidth <= 720) return;
    if (e.target.closest('button, input, textarea, select, a, [contenteditable=true], .task-sel')) return;
    const head = app.s.route === 'plan' && e.target.closest('#app .list[data-list] .list-head, #app .list[data-list] > header');
    const task = app.s.route === 'kanban' && e.target.closest('#app article.task');
    if (!head && !task) return;
    drag = { kind: head ? 'list' : 'task', id: head ? head.closest('.list[data-list]').dataset.list : task.dataset.arg, x: e.clientX, y: e.clientY, on: false, el: head ? head.closest('.list') : task };
  });
  document.addEventListener('pointermove', e => { if (!drag) return; if (!drag.on && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 8) { drag.on = true; drag.el.classList.add('r9-lifting'); } });
  document.addEventListener('pointerup', e => {
    if (!drag) return; const d = drag; drag = null; d.el.classList.remove('r9-lifting'); if (!d.on) return;
    eatClick = true; setTimeout(() => { eatClick = false; }, 0);
    const under = document.elementFromPoint(e.clientX, e.clientY); if (!under) return; const app = GW.app;
    if (d.kind === 'list') { const t = under.closest('#app .list[data-list]'); if (!t || t.dataset.list === d.id) return; A.r9ListDrop(app, { dataset: { arg: `${d.id}|${GW.lists.findIndex(l => l.id === t.dataset.list)}` } }); }
    else { const c = under.closest('#app .kcol'); if (!c) return; const col = (c.getAttribute('aria-label') || '').split(',')[0].trim(); A.r9TaskDrop(app, { dataset: { arg: `${d.id}|${col}` } }); }
  });
  document.addEventListener('click', e => { if (eatClick) { e.stopPropagation(); e.preventDefault(); eatClick = false; } }, true);
})();
