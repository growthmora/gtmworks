/* gtmworks · round 7 · D18–D22 on the Plan board.
   Bulk actions act on every selected card (at most 20); every key the shortcuts dialog lists works on the hovered or
   focused card and is matched by e.code, so it works on an Arabic keyboard too; Ctrl/⌘ C, X, V; R repeats; Shift+Z
   redoes; the shortcuts switch is real and per person; right-click opens quick edit or the list menu; dragging near an
   edge scrolls the board; the saving and error states can be seen; Show on Home, Ask to join and the card embed page. */
(function () {
  const GW = window.GW, A = GW.acts, S = GW.screens, esc = GW.esc, icon = GW.icon, P = GW.App.prototype;
  const listOf = id => GW.lists.find(l => l.cards.includes(id));
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const sel = app => (app.mem.sel = app.mem.sel || []);
  const cardEl = (app, id) => app.root.querySelector(`.card[data-card="${id}"]`);

  /* ── D18. Bulk ── */
  GW.pops.r7BulkMove = (app, a, arg) => { const copy = arg && arg.copy; return { label: copy ? 'Copy cards to' : 'Move cards to', html: `<div class="pop-body"><div class="menu-label">${copy ? 'Copy' : 'Move'} ${plural(sel(app).length, 'card')} to</div>${GW.lists.map(l => GW.mi({ n: l.n, i: 'kanban', act: copy ? 'bkCopy' : 'bkMove', arg: l.id })).join('')}</div>` }; };
  GW.pops.r7BulkLabels = app => ({ label: 'Labels for the selected cards', role: 'dialog', html: `<div class="pop-body"><div class="menu-label">Labels on ${plural(sel(app).length, 'card')}</div>${GW.labels.filter(L => L.n).map(L => { const all = sel(app).every(id => (GW.cards[id].l || []).includes(L.id)); return `<button class="mi m-press" role="menuitemcheckbox" aria-checked="${all}" data-act="bkLabels" data-arg="${L.id}">${GW.lblChip(L, ' is-named')}<span class="grow"></span>${all ? icon('check', 14) : ''}</button>`; }).join('')}</div>` });
  const snapLists = () => GW.lists.map(l => [l, l.cards.slice()]);
  const back = s => s.forEach(([l, c]) => { l.cards.splice(0, l.cards.length, ...c); });
  A.bulkDo = (app, el) => { const ids = sel(app).slice(), n = ids.length, k = el.dataset.arg;
    if (k === 'Move' || k === 'Copy') { app.openPop('r7BulkMove', el, { copy: k === 'Copy' }); return; }
    if (k === 'Labels') { app.openPop('r7BulkLabels', el); return; }
    if (k === 'Archive') { const s = snapLists(), was = GW.archive.cards.slice(); ids.forEach(id => { const l = listOf(id); if (!l) return; l.cards.splice(l.cards.indexOf(id), 1); GW.cards[id].archived = true; GW.archive.cards.unshift({ id, t: GW.cards[id].t, list: l.id }); }); app.mem.sel = []; app.update('body'); app.toast(`Archived ${plural(n, 'card')}.`, () => { back(s); GW.archive.cards = was; ids.forEach(id => { GW.cards[id].archived = false; }); app.update('body'); }); return; }
    const done = k === 'Mark complete', old = ids.map(id => GW.cards[id].done); ids.forEach(id => { GW.cards[id].done = done; }); app.mem.sel = []; app.update('body'); app.toast(`${k}: ${plural(n, 'card')}.`, () => { ids.forEach((id, i) => { GW.cards[id].done = old[i]; }); app.update('body'); }); };
  A.bkMove = (app, el) => { const ids = sel(app).slice(), to = GW.lists.find(l => l.id === el.dataset.arg), s = snapLists(); app.closePop(false); ids.forEach(id => { const l = listOf(id); l.cards.splice(l.cards.indexOf(id), 1); to.cards.push(id); }); app.mem.sel = []; app.update('body'); app.toast(`Moved ${plural(ids.length, 'card')} to ${to.n}.`, () => { back(s); app.update('body'); }); };
  A.bkCopy = (app, el) => { const ids = sel(app).slice(), to = GW.lists.find(l => l.id === el.dataset.arg), made = []; app.closePop(false); ids.forEach(id => { const nid = id + 'c' + Date.now().toString(36).slice(-4) + made.length; GW.cards[nid] = JSON.parse(JSON.stringify(GW.cards[id])); GW.cards[nid].t += ' (copy)'; to.cards.push(nid); made.push(nid); }); app.mem.sel = []; app.update('body'); app.toast(`Copied ${plural(ids.length, 'card')} to ${to.n}.`, () => { made.forEach(id => to.cards.splice(to.cards.indexOf(id), 1)); app.update('body'); }); };
  A.bkLabels = (app, el) => { const ids = sel(app), L = el.dataset.arg, all = ids.every(id => (GW.cards[id].l || []).includes(L)); ids.forEach(id => { const c = GW.cards[id]; c.l = c.l || []; const i = c.l.indexOf(L); if (all && i >= 0) c.l.splice(i, 1); if (!all && i < 0) c.l.push(L); }); app.update('body'); app.refreshPop(); };
  /* at most 20 selected; Shift+Enter selects the focused card */
  const capSel = app => { const s = sel(app); if (s.length > 20) { s.splice(20); app.toast('At most 20 cards can be selected at once.'); app.update('body'); } };
  const baseAfter = P.afterRender;
  P.afterRender = function (partial) { baseAfter.call(this, partial); if (this.s.route === 'plan' && (this.mem.sel || []).length > 20) capSel(this); };


  /* Kanban bulk: each choice changes every selected task, with Undo */
  GW.pops.r7KBulk = (app, a, arg) => { const k = arg && arg.k; const opts = k === 'move' ? GW.kcols.map(c => [c, c]) : k === 'prio' ? [['P1', 'P1'], ['P2', 'P2'], ['P3', 'P3']] : GW.agents.map(x => [x.id, x.n]);
    return { label: k === 'move' ? 'Move to' : k === 'prio' ? 'Priority' : 'Give to', html: `<div class="pop-body">${opts.map(([v, n]) => GW.mi({ n, act: 'kBulkSet', arg: `${k}|${v}` })).join('')}</div>` }; };
  const kSnap = ids => ids.map(id => { const t = GW.tasks.find(x => x.id === id); return [t, { col: t.col, p: t.p, a: t.a, arch: t.arch }]; });
  A.kBulk = (app, el) => { const ids = (app.mem.ksel || []).slice(), k = el.dataset.arg; if (!ids.length) return;
    if (k === 'Move →') { app.openPop('r7KBulk', el, { k: 'move' }); return; } if (k === 'Set priority') { app.openPop('r7KBulk', el, { k: 'prio' }); return; } if (k === 'Give to an Agent') { app.openPop('r7KBulk', el, { k: 'agent' }); return; }
    if (k === 'Delete') { GW._r6ok = a2 => { const gone = ids.map(id => [GW.tasks.findIndex(t => t.id === id), GW.tasks.find(t => t.id === id)]).sort((x, y) => y[0] - x[0]); gone.forEach(([i]) => GW.tasks.splice(i, 1)); a2.mem.ksel = []; a2.update('head', 'body'); a2.toast(`Deleted ${plural(ids.length, 'task')}.`, () => { gone.reverse().forEach(([i, t]) => GW.tasks.splice(i, 0, t)); a2.update('body'); }); }; app.openModal(`<div class="pop-head"><span class="pop-title">Delete ${plural(ids.length, 'task')}?</span></div><div class="pop-pad"><p>Their comments and runs go with them.</p><div class="od-row"><button class="btn m-press" data-act="closeModal">Cancel</button><button class="btn btn-danger m-press" data-act="r6Ok">Delete</button></div></div>`, { cls: 'modal r5-dialog', label: 'Delete tasks' }); return; }
    const s = kSnap(ids); s.forEach(([t]) => { if (k === 'Block') { t.prev = t.col; t.col = 'Blocked'; } if (k === 'Unblock' && t.col === 'Blocked') t.col = t.prev && t.prev !== 'Blocked' ? t.prev : 'Ready'; if (k === 'Complete') t.col = 'Done'; if (k === 'Archive') t.arch = true; });
    app.mem.ksel = []; app.update('head', 'body'); app.toast(`${k}: ${plural(ids.length, 'task')}.`, () => { s.forEach(([t, o]) => Object.assign(t, o)); app.update('body'); }); };
  A.kBulkSet = (app, el) => { const ids = (app.mem.ksel || []).slice(), [k, v] = el.dataset.arg.split('|'), s = kSnap(ids); app.closePop(false); s.forEach(([t]) => { if (k === 'move') t.col = v; if (k === 'prio') t.p = v; if (k === 'agent') t.a = v; }); app.mem.ksel = []; app.update('head', 'body'); app.toast(`${k === 'move' ? 'Moved to ' + v : k === 'prio' ? 'Priority ' + v : 'Given to ' + GW.agent(v).n}: ${plural(ids.length, 'task')}.`, () => { s.forEach(([t, o]) => Object.assign(t, o)); app.update('body'); }); };

  /* ── D19. Keys, by e.code ── */
  GW.keyPrefs = GW.keyPrefs || {};
  const keysOn = () => GW.keyPrefs[GW.me] !== false;
  const target = app => { const f = document.activeElement && document.activeElement.closest && document.activeElement.closest('.card[data-card]'); return f || app.root.querySelector('.card[data-card]:hover'); };
  let last = null, redo = null;
  const remember = (name, fn, id) => { last = { name, fn }; fn(id, true); };
  const toggleLabel = (app, id, L) => { const c = GW.cards[id]; c.l = c.l || []; const i = c.l.indexOf(L.id); if (i >= 0) c.l.splice(i, 1); else c.l.push(L.id); app.update('body'); const on = c.l.includes(L.id), undo = () => { toggleLabel(app, id, L); redo = () => toggleLabel(app, id, L); }; app.toast(`${L.n || 'Label'} ${on ? 'added to' : 'removed from'} “${c.t}”.`, undo); };
  const card = { };
  Object.assign(A, {
    r7KeyLabel(app, el) { const [id, n] = el.dataset.arg.split('|'), L = GW.labels[(+n + 9) % 10]; if (!L) return; last = { name: 'label', fn: x => toggleLabel(app, x, L) }; toggleLabel(app, id, L); },
    r7KeyArchive(app, el) { const id = el.dataset.arg, l = listOf(id); if (!l) return; const ix = l.cards.indexOf(id); l.cards.splice(ix, 1); GW.cards[id].archived = true; GW.archive.cards.unshift({ id, t: GW.cards[id].t, list: l.id }); app.update('body'); last = { name: 'archive', fn: x => A.r7KeyArchive(app, { dataset: { arg: x } }) }; app.toast(`Archived “${GW.cards[id].t}”.`, () => { l.cards.splice(ix, 0, id); GW.cards[id].archived = false; GW.archive.cards = GW.archive.cards.filter(x => x.id !== id); app.update('body'); redo = () => A.r7KeyArchive(app, { dataset: { arg: id } }); }); },
    r7KeyJoin(app, el) { const id = el.dataset.arg, c = GW.cards[id]; c.m = c.m || []; const i = c.m.indexOf(GW.me); if (i >= 0) c.m.splice(i, 1); else c.m.push(GW.me); app.update('body'); last = { name: 'join', fn: x => A.r7KeyJoin(app, { dataset: { arg: x } }) }; app.toast(i >= 0 ? `You left “${c.t}”.` : `You are on “${c.t}”.`, () => { A.r7KeyJoin(app, el); redo = () => A.r7KeyJoin(app, el); }); },
    r7KeyWatch(app, el) { const c = GW.cards[el.dataset.arg]; c.watch = !c.watch; app.update('body'); app.toast(c.watch ? `Watching “${c.t}”.` : `Stopped watching “${c.t}”.`, () => { c.watch = !c.watch; app.update('body'); }); },
    r7KeyVote(app, el) { if (!GW.can('vote')) { app.toast('Votes are off on this board, or you can’t vote here.'); return; } const c = GW.cards[el.dataset.arg]; c.voted = !c.voted; c.votes = (c.votes || 0) + (c.voted ? 1 : -1); app.update('body'); app.toast(c.voted ? 'Voted.' : 'Vote removed.', () => { c.voted = !c.voted; c.votes += c.voted ? 1 : -1; app.update('body'); }); },
    r7Copy(app, el) { GW._clip = { id: el.dataset.arg, cut: false }; app.toast(`Copied “${GW.cards[el.dataset.arg].t}”. Hover a list and press Ctrl+V to paste.`); },
    r7Cut(app, el) { GW._clip = { id: el.dataset.arg, cut: true }; app.toast(`Cut “${GW.cards[el.dataset.arg].t}”. Hover a list and press Ctrl+V to move it there.`); },
    r7Paste(app, el) { const clip = GW._clip; if (!clip) { app.toast('Copy or cut a card first (Ctrl+C or Ctrl+X).'); return; } const to = GW.lists.find(l => l.id === el.dataset.arg) || GW.lists[0], s = snapLists();
      if (clip.cut) { const from = listOf(clip.id); if (from) from.cards.splice(from.cards.indexOf(clip.id), 1); to.cards.push(clip.id); GW._clip = null; app.update('body'); app.toast(`Moved “${GW.cards[clip.id].t}” to ${to.n}.`, () => { back(s); app.update('body'); }); return; }
      const nid = clip.id + 'p' + Date.now().toString(36).slice(-5); GW.cards[nid] = JSON.parse(JSON.stringify(GW.cards[clip.id])); to.cards.push(nid); app.update('body'); app.toast(`Pasted a copy of “${GW.cards[nid].t}” into ${to.n}.`, () => { back(s); app.update('body'); }); },
    r7Repeat(app, el) { if (!last) { app.toast('Nothing to repeat yet.'); return; } last.fn(el.dataset.arg); },
    r7Redo(app) { if (!redo) { app.toast('Nothing to redo.'); return; } const r = redo; redo = null; r(); }
  });
  /* the switch in the shortcuts dialog and in Settings › Plan board › Your preferences: per person */
  const basePref = A.pbPref;
  A.pbPref = (app, el) => { if (el.dataset.arg !== 'shortcuts') return basePref(app, el); GW.keyPrefs[GW.me] = !keysOn(); if (GW.st && GW.st.isOpen(app)) GW.st.draw(app); const sw = document.querySelector('.modal [data-act="pbPref"][data-arg="shortcuts"]'); if (sw) sw.setAttribute('aria-checked', keysOn()); app.toast(keysOn() ? 'Keyboard shortcuts are on for you.' : 'Keyboard shortcuts are off for you. ? still shows them.'); };
  const baseSc = A.shortcuts;
  A.shortcuts = (app, el) => { baseSc(app, el); const lab = app.modal && app.modal.wrap.querySelector('label.mi[role="menuitemcheckbox"]'); if (lab) lab.outerHTML = `<button class="mi m-press" role="menuitemcheckbox" aria-checked="${keysOn()}" style="width:auto" data-act="pbPref" data-arg="shortcuts"><span class="mi-label t-12 muted">Shortcuts on</span><span class="switch"></span></button>`; };
  if (GW.st && GW.st.sec && GW.st.sec.plan) { const bs = GW.st.sec.plan; GW.st.sec.plan = (...a) => bs(...a).replace(/(data-act="pbPref" data-arg="shortcuts"[^>]*aria-checked=")(true|false)"/, `$1${keysOn()}"`).replace(/(aria-checked=")(true|false)("[^>]*data-act="pbPref" data-arg="shortcuts")/, `$1${keysOn()}$3`); }

  const LETTER = { KeyL: 'labels', KeyM: 'members', KeyD: 'dates' };
  document.addEventListener('keydown', e => {
    const app = GW.app; if (!app || app.s.route !== 'plan' || app.cmdk || app.modal || GW.isTyping(e) || e.altKey) return;
    if (GW.viewOf && GW.viewOf() !== 'board') return;
    const mod = e.ctrlKey || e.metaKey, code = e.code;
    if (!keysOn() && !mod && code !== 'Escape' && e.key !== '?') { e.stopImmediatePropagation(); return; }
    const t = target(app), id = t && t.dataset.card, el = arg => ({ dataset: { arg } });
    /* round 8 · C15: a key on a focused card gives focus back to the card once it has acted */
    const had = !!(t && document.activeElement && document.activeElement.closest && document.activeElement.closest('.card[data-card]') === t);
    const back = () => { if (!had || !id) return; setTimeout(() => { if (app.pop || app.modal || app.cmdk || app.root.querySelector('.qe')) return; const c = cardEl(app, id); if (c && document.activeElement !== c) c.focus(); }, 0); };
    const go = fn => { e.preventDefault(); e.stopImmediatePropagation(); fn(); back(); };
    /* C15: Enter, the arrows and J/K act on a hovered card when no card has focus */
    if (!mod && t && !had && (/^Arrow/.test(e.key) || e.key === 'Enter' || code === 'KeyJ' || code === 'KeyK') && !e.shiftKey) t.focus();
    if (mod && !e.shiftKey && code === 'KeyC' && id) return go(() => A.r7Copy(app, el(id)));
    if (mod && !e.shiftKey && code === 'KeyX' && id) return go(() => A.r7Cut(app, el(id)));
    if (mod && !e.shiftKey && code === 'KeyV') { const l = (t && t.closest('[data-list]')) || app.root.querySelector('.list[data-list]:hover'); return go(() => A.r7Paste(app, el(l ? l.dataset.list : GW.lists[0].id))); }
    if (mod) return;
    if (e.shiftKey && code === 'KeyZ') return go(() => A.r7Redo(app));
    if (e.shiftKey && code === 'Enter' && id) return go(() => { const s = sel(app), i = s.indexOf(id); if (i >= 0) s.splice(i, 1); else if (s.length >= 20) { app.toast('At most 20 cards can be selected at once.'); return; } else s.push(id); app.update('body'); const c = cardEl(app, id); c && c.focus(); });
    if (!id) {
      /* the board keys on any layout: when the character isn't Latin, ask the board with the key's own letter */
      if (/^Key[A-Z]$/.test(code) && !/^[a-z]$/i.test(e.key)) { const k = code.slice(3); const fake = { key: e.shiftKey ? k : k.toLowerCase(), code, shiftKey: e.shiftKey, preventDefault() {} }; if (S.plan.key(app, fake)) go(() => {}); }
      return;
    }
    if (LETTER[code]) return go(() => app.openPop(LETTER[code], t, id));
    if (code === 'Minus') return go(() => app.openPop('checklistAdd', t, id));
    if (code === 'KeyC' && !e.shiftKey) return go(() => A.r7KeyArchive(app, el(id)));
    if (code === 'KeyS') return go(() => A.r7KeyWatch(app, el(id)));
    if (code === 'Space') return go(() => A.r7KeyJoin(app, el(id)));
    if (code === 'KeyT') return go(() => A.quickEdit(app, el(id)));
    if (code === 'KeyV') return go(() => A.r7KeyVote(app, el(id)));
    if (code === 'KeyR') return go(() => A.r7Repeat(app, el(id)));
    const dm = /^Digit(\d)$/.exec(code); if (dm) return go(() => A.r7KeyLabel(app, el(`${id}|${dm[1]}`)));
    if (/^Key[A-Z]$/.test(code) && !/^[a-z]$/i.test(e.key)) { const k = code.slice(3); const fake = { key: e.shiftKey ? k : k.toLowerCase(), code, shiftKey: e.shiftKey, preventDefault() {} }; if (S.plan.key(app, fake)) go(() => {}); }
  }, true);

  /* ── D20. Mouse: right-click, and the board scrolls when a dragged card nears its edge ── */
  document.addEventListener('contextmenu', e => {
    const app = GW.app; if (!app || app.s.route !== 'plan' || !e.target.closest) return;
    const c = e.target.closest('.card[data-card]:not(.card-sep)'), h = e.target.closest('.list-head, .list [data-list-head], .list > header');
    if (c) { e.preventDefault(); A.quickEdit(app, { dataset: { arg: c.dataset.card } }); return; }
    if (h) { const b = h.querySelector('[data-act="pop"][data-arg="listMenu"]') || h.closest('.list').querySelector('[data-act="pop"][data-arg="listMenu"]'); if (b) { e.preventDefault(); app.openPop('listMenu', b); } }
  });
  if (GW.board && GW.board.move) { const mv = GW.board.move; let raf = 0, vx = 0;
    const tick = () => { const b = GW.app && GW.app.root.querySelector('[data-board]'); if (!vx || !b || !GW.board.drag) { raf = 0; return; } b.scrollLeft += vx; raf = requestAnimationFrame(tick); };
    GW.board.move = function (x, y) { const r = mv.call(this, x, y); const b = GW.app && GW.app.root.querySelector('[data-board]'); if (b && this.drag) { const q = b.getBoundingClientRect(); vx = x < q.left + 40 ? -12 : x > q.right - 40 ? 12 : 0; if (vx && !raf) raf = requestAnimationFrame(tick); } return r; }; }

  /* ── D21. Saving and error states (and a strip row to see each) ── */
  GW.conn = 'live';
  const baseHead = S.plan.head;
  S.plan.head = app => { const h = baseHead(app); if (GW.conn === 'live') return h; return h.replace(/<span class="live[^"]*"[^>]*>[\s\S]*?<\/span><\/span>/, `<span class="live ph-hide-m r7-conn is-${GW.conn}" role="status"><span class="dot" aria-hidden="true"></span><span class="ph-label">${GW.conn === 'reconnecting' ? 'Reconnecting…' : 'Offline'}</span></span>`); };
  const baseBody = S.plan.body;
  S.plan.body = app => { const st = app.mem.r7state;
    if (st === 'missing') return `<div class="plain"><div class="plain-in"><div class="empty r7-err">${icon('kanban', 20)}<p class="semi">This board doesn’t exist any more, or you no longer have access.</p><p class="muted t-12">It may have been deleted, or its Admin removed you.</p><div class="od-row"><button class="btn btn-fill m-press" data-act="hmPage" data-arg="boards">Go to your boards</button><button class="btn m-press" data-act="r7AskAccess">Ask for access</button></div></div></div></div>`;
    if (st === 'failed') return `<div class="plain"><div class="plain-in"><div class="empty r7-err">${icon('refresh', 20)}<p class="semi">Content Calendar didn’t load.</p><p class="muted t-12">The server didn’t answer in 30 seconds. Nothing you changed is lost.</p><div class="od-row"><button class="btn btn-fill m-press" data-act="r7Retry">Try again</button></div></div></div></div>`;
    const h = baseBody(app);
    if (GW.conn !== 'live') return h.replace(/(<div[^>]*data-board-wrap[^>]*>)/, `$1<div class="closed-banner is-tpl r7-connbar" role="status">${icon('refresh', 16)}<span class="grow">${GW.conn === 'reconnecting' ? 'Reconnecting… Your changes are kept here and sent when the connection is back.' : 'You are offline. You can read the board; changes wait until you are back.'}</span><button class="btn btn-sm m-press" data-act="r7Reconnect">Reconnect now</button></div>`).replace('class="board-wrap', 'class="board-wrap has-banner');
    return h; };
  Object.assign(A, {
    r7Retry(app) { app.mem.r7state = null; app.update('body'); app.toast('Loaded.'); },
    r7AskAccess(app) { app.toast('Asked the board’s Admins for access. You’ll get a notification when they answer.'); },
    r7Reconnect(app) { GW.conn = 'reconnecting'; app.update('head', 'body'); setTimeout(() => { GW.conn = 'live'; if (app.s.route === 'plan') app.update('head', 'body'); app.toast('Back online. 0 changes were waiting.'); }, 900); }
  });
  /* a refused save and a refused move, as they would happen */
  GW.r7Demo = (app, st) => {
    app.mem.r7state = null; GW.conn = 'live';
    if (st === 'missing' || st === 'failed') { app.mem.r7state = st; app.update('body'); return; }
    if (st === 'offline' || st === 'reconnecting') { GW.conn = st; app.update('head', 'body'); return; }
    if (st === 'refused-move') { const from = listOf('k1'), to = GW.lists[3], ix = from.cards.indexOf('k1'); from.cards.splice(ix, 1); to.cards.push('k1'); app.update('body'); setTimeout(() => { to.cards.splice(to.cards.indexOf('k1'), 1); from.cards.splice(ix, 0, 'k1'); app.update('body'); const c = cardEl(app, 'k1'); c && c.classList.add('r7-bounce'); app.toast(`Moved back: “${GW.cards.k1.t}” couldn’t go to ${to.n}. Mona closed that list to new cards a moment ago.`); }, 600); return; }
    if (st === 'refused-save') { app.toast('Couldn’t save the title: you were offline for 300 seconds and the board changed. Your text is kept in the card; open it to save again.'); const c = cardEl(app, 'k4'); c && c.classList.add('r7-unsaved'); }
  };

  /* ── D22. Show on Home, Ask to join, the card embed page ── */
  const baseHome = S.home.body;
  S.home.body = app => { let h = baseHome(app); const s = app.mem.hm || {}, on = s.onHome || []; if ((s.page || 'home') !== 'home' || !on.length) return h;
    const pick = [...on.map(n => GW.TEMPLATES.find(t => t[0] === n)).filter(Boolean), ...GW.TEMPLATES.filter(t => !on.includes(t[0]))].slice(0, Math.max(4, on.length));
    return h.replace(/<div class="hm-tpls">[\s\S]*?<\/div>(<div class="od-row">)/, `<div class="hm-tpls">${pick.map(t => `<button class="hm-tpl m-press" data-act="hmUseTpl" data-arg="${esc(t[0])}"><span class="semi">${esc(t[0])}</span><span class="muted t-12">${esc(t[1])}${on.includes(t[0]) ? ' · you put it here' : ''}</span></button>`).join('')}</div>$1`); };
  GW.boardJoinReqs = GW.boardJoinReqs || [];
  A.hmAsk = (app, el) => { const b = GW.boards.plan.find(x => x.id === el.dataset.arg); if (GW.boardJoinReqs.some(r => r.board === b.id && r.who === GW.me)) { app.toast('Your request is already waiting for an Admin.'); return; } GW.boardJoinReqs.push({ board: b.id, n: b.n, who: GW.me, when: 'just now' }); app.update('body'); app.toast(`Asked to join “${b.n}”. Its Admins see it in Share › Join requests.`); };
  const baseHomeAfter = S.home.after;
  S.home.after = app => { baseHomeAfter && baseHomeAfter(app); app.root.querySelectorAll('[data-act="hmAsk"]').forEach(btn => { if (GW.boardJoinReqs.some(r => r.board === btn.dataset.arg && r.who === GW.me)) { btn.disabled = true; btn.textContent = 'Request sent'; } }); };
  const baseShare = GW.pops.share;
  GW.pops.share = app => { const s = baseShare(app); const reqs = GW.boardJoinReqs.filter(r => r.board === 'cc' || true);
    s.html = s.html.replace(/Join requests · 0/, `Join requests · ${reqs.length}`).replace(/<p class="muted t-12">No join requests right now\.[^<]*<\/p>/, reqs.length ? reqs.map((r, i) => `<div class="od-row">${GW.av(r.who, 24)}<span class="grow">${esc(GW.people[r.who].n)} <span class="muted t-12">asks to join “${esc(r.n)}” · ${r.when}</span></span>${GW.can('invite') ? `<button class="btn btn-sm btn-fill m-press" data-act="r7JoinYes" data-arg="${i}">Approve</button><button class="btn btn-sm m-press" data-act="r7JoinNo" data-arg="${i}">Decline</button>` : ''}</div>`).join('') : '<p class="muted t-12">No join requests right now. When someone asks to join, they wait here for an Admin.</p>'); return s; };
  Object.assign(A, {
    r7JoinYes(app, el) { const r = GW.boardJoinReqs.splice(+el.dataset.arg, 1)[0]; app.refreshPop(); app.toast(`${GW.people[r.who].n} joined “${r.n}”.`); },
    r7JoinNo(app, el) { const r = GW.boardJoinReqs.splice(+el.dataset.arg, 1)[0]; app.refreshPop(); app.toast(`Declined ${GW.people[r.who].n}’s request.`); }
  });
  S.embed = { title: 'Card embed', noPanel: true, mtitle: () => 'Card embed',
    head: app => `<div class="ph-left"><button class="btn btn-icon m-press" data-act="nav" data-arg="plan" aria-label="Back to the board">${icon('chevl')}</button><h1 class="ph-title">Card embed preview</h1></div><div class="ph-right"><button class="btn m-press" data-act="copyText" data-arg='&lt;iframe src="https://gtmworks.app/embed/card/${esc(app.s.embed || 'k4')}" width="400" height="220"&gt;&lt;/iframe&gt;'>${icon('copy', 14)}Copy embed code</button></div>`,
    body(app) { const id = GW.cards[app.s.embed] ? app.s.embed : 'k4', c = GW.cards[id], l = listOf(id);
      return `<div class="ag-page r5-page"><div class="ag-in r5-in"><p class="ink2">This is how the card looks on another site. People who can’t see the board see only its title and a link.</p>
        <div class="r7-embed"><div class="r7-embed-in">${(c.l || []).map(x => GW.label(x)).filter(Boolean).map(L => GW.lblChip(L, ' is-named')).join('')}<p class="semi t-14" dir="auto">${esc(c.t)}</p><p class="muted t-12">${esc(GW.boardInfo.name)} · ${esc(l ? l.n : 'Archived')}${c.due ? ` · due ${esc(c.due.d)}` : ''}</p><div class="od-row">${(c.m || []).map(m => GW.av(m, 20)).join('')}<span class="grow"></span><span class="t-12">gtmworks</span></div></div></div>
        <button class="btn m-press ag-start" data-act="openCard" data-arg="${id}">Open the card</button></div></div>`; } };
  const baseGo = P.go;
  P.go = function (route, patch = {}, hash) { if (route === 'embed' && !hash) hash = `#/card/embed/${patch.embed || 'k4'}`; return baseGo.call(this, route, patch, hash); };
  GW.r7Routes = (app, k, st, hash) => { if (k === 'card' && st === 'embed') { const id = (hash.split('/')[3] || 'k4'); app.go('embed', { embed: id }, hash); return true; } if (k === 'plan' && ['offline', 'reconnecting', 'missing', 'failed', 'refused-move', 'refused-save'].includes(st)) { app.go('plan', {}, hash); requestAnimationFrame(() => GW.r7Demo(app, st)); return true; } return false; };
})();
