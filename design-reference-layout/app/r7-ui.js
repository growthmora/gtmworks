/* gtmworks · round 7 · B and C. One home per action, one voice, one section style; a phone board head without
   extra bars (the filter is a count and a Clear chip, Lead is a "Tell Lead" sheet); a one-row phone head on a private
   conversation; the missing list icon; Kanban task actions only in the ⋯ menu. */
(function () {
  const GW = window.GW, A = GW.acts, S = GW.screens, esc = GW.esc, icon = GW.icon, P = GW.App.prototype;
  GW.iconPaths.list = GW.iconPaths.list || 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01';
  const narrow = app => app.root.offsetWidth <= 720;

  /* B7. The Kanban task window keeps its ⋯ menu; the Actions section that repeated it goes */
  const baseK = S.kanban.body;
  S.kanban.body = app => { let h = baseK(app); const ai = h.indexOf('<h3>Actions</h3>'); if (ai > 0) { const si = h.lastIndexOf('<section class="sec">', ai), ei = h.indexOf('</section>', ai); if (si > 0 && ei > 0) h = h.slice(0, si) + h.slice(ei + 10); } return h; };

  /* B10. Phone board head: the filter shows as the Filter button's count plus a Clear chip; Lead as a Tell Lead button */
  const baseHead = S.plan.head;
  S.plan.head = app => { let h = baseHead(app); const v = GW.viewOf(); if (!narrow(app)) return v === 'board' && GW.can('editCards') ? h.replace(/(<button class="btn[^"]*" data-act="pop" data-arg="filter")/, `<button class="btn m-press r7-tell-d" data-act="leadSheet" title="Tell Lead what to change on the board">${GW.orb('lead', 16)}<span class="ph-label">Tell Lead</span></button>$1`) : h; const on = GW.filterOn(app.s.filter);
    const extra = `${on ? `<button class="chip m-press r7-fclear" data-act="clearFilter" aria-label="Clear the filter: showing ${GW.viewIds.shown().length} of ${GW.viewIds.all().length} cards">${icon('x', 14)}</button>` : ''}${GW.can('editCards') ? `<button class="btn btn-icon m-press r7-tell" data-act="leadSheet" aria-label="Tell Lead what to change on this view" title="Tell Lead">${GW.orb('lead', 18)}</button>` : ''}`;
    return h.replace(/(<button class="btn[^"]*" data-act="pop" data-arg="filter")/, `${extra}$1`); };
  A.leadSheet = app => { const v = GW.viewOf(); app.mem.leadV = app.mem.leadV || { q: '', plan: null };
    app.openModal(`<div class="pop-head"><span class="pop-title">${GW.orb('lead', 16)} Tell Lead</span><button class="btn btn-icon m-press" data-act="closeModal" aria-label="Close">${icon('x')}</button></div><div class="pop-pad r7-leadsheet">${GW.leadBox(app, v) || ''}</div>`, { cls: 'modal r5-dialog', label: 'Tell Lead' });
    setTimeout(() => { const i = app.modal && app.modal.wrap.querySelector('[data-lv-q]'); i && i.focus(); }, 30); };
  const sheetRedraw = app => { const w = app.modal && app.modal.wrap.querySelector('.r7-leadsheet'); if (w) { w.innerHTML = GW.leadBox(app, GW.viewOf()) || ''; const i = w.querySelector('[data-lv-q]'); i && i.focus(); } };
  ['lvPreview', 'lvCancel'].forEach(k => { const b = A[k]; A[k] = (app, ...r) => { const inSheet = app.modal && app.modal.wrap.querySelector('.r7-leadsheet'); if (inSheet && k === 'lvPreview') { const q = inSheet.querySelector('[data-lv-q]').value; const tmp = app.root.querySelector('[data-lv-q]') === inSheet.querySelector('[data-lv-q]'); (app.mem.leadV = app.mem.leadV || {}).q = q; } const out = b(app, ...r); if (inSheet) sheetRedraw(app); return out; }; });
  const baseApply = A.lvApply; A.lvApply = (app, ...r) => { const inSheet = app.modal && app.modal.wrap.querySelector('.r7-leadsheet'); const out = baseApply(app, ...r); if (inSheet) app.closeModal(); return out; };

  /* B11. Private conversation on a phone: one row (back, face, status, ⋯); "Your prompts" inside ⋯ */
  const baseCp = GW.pops.cpHead;
  GW.pops.cpHead = (app, a, arg) => { const s = baseCp(app, a, arg); if (!narrow(app)) return s; const p = GW.pops.cpPrompts(app); s.html = s.html.replace('<div class="pop-body">', `<div class="pop-body">${p.html.replace(/^<div class="pop-body">/, '').replace(/<\/div>$/, '')}<div class="menu-sep"></div>`); return s; };
})();
