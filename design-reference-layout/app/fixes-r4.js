/* gtmworks · round 4 · part A: the fixes from critique/round-3.md that need behaviour, not just a style.
   Run now for scheduled and due commands, Activity order, a real new board with 6 unnamed labels, Join board,
   the checklist Esc focus, the phone Back arrow, side-menu scrolling, ?power-ups, and the Power-Up previews. */
(function () {
  const GW = window.GW, A = GW.acts, AU = GW.automation, PU = GW.powerUps, BI = GW.boardInfo, esc = GW.esc, icon = GW.icon;
  const TODAY = '2026-12-17';

  /* ?power-ups opens the directory, like the PLAN's address */
  if (/[?&]power-ups\b/.test(location.search) && !/^#\/powerups/.test(location.hash)) { try { history.replaceState(null, '', location.pathname + location.search + '#/powerups/featured'); } catch (e) { /* the hash stays */ } }

  /* Fix 0: a second press on Create card (Copy / Move / Mirror) does nothing instead of throwing */
  const baseMv = A.mvGo;
  A.mvGo = (app, el) => { if (!app.mem.mv) return; if (el && el.disabled !== undefined) el.disabled = true; baseMv(app, el); };

  /* Fix 1: Run now runs scheduled commands on their list and due commands on the cards they match */
  const dueOf = id => { const d = GW.cardDetail[id] && GW.cardDetail[id].dates; if (d && d.due) return d.due; const c = GW.cards[id]; if (!c || !c.due) return null; const m = /(\w{3}) (\d+)/.exec(c.due.d || ''); return m ? `${m[1] === 'Jan' ? '2027-01' : '2026-12'}-${m[2].padStart(2, '0')}` : null; };
  const addDays = (iso, n) => { const t = new Date(iso + 'T12:00:00'); t.setDate(t.getDate() + n); return t.toISOString().slice(0, 10); };
  const pretty = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  A.auRunNow = (app, el) => {
    const r = AU.data.rules.find(x => x.id === el.dataset.arg); if (!r) return;
    let msg;
    if (r.kind === 'scheduled') {
      const acts = r.actions.map(a => (a.t === 'sort' && !a.list ? Object.assign({}, a, { list: r.trigger.list }) : a));
      const l = GW.lists.find(x => x.id === r.trigger.list), before = l ? l.cards.join() : '';
      const did = AU.run(app, acts, null, r.id);
      const sortOnly = acts.every(a => a.t === 'sort');
      msg = sortOnly && l && l.cards.join() === before ? `the list “${l.n}” was already in order` : did.join(', ');
      AU.data.activity[0].text = `${msg.charAt(0).toUpperCase() + msg.slice(1)}.`;
    } else if (r.kind === 'due') {
      const tr = r.trigger, n = +tr.n || 1, unit = tr.unit === 'weeks' ? 7 : 1;
      const target = addDays(TODAY, (tr.when === 'after' ? -1 : 1) * n * unit);
      const ids = GW.lists.flatMap(l => l.cards).filter(id => !GW.cards[id].done && dueOf(id) === target);
      ids.forEach(id => AU.run(app, r.actions, id, r.id));
      msg = ids.length ? `${ids.length} card${ids.length === 1 ? '' : 's'} due ${pretty(target)}: ${ids.map(id => `“${GW.cards[id].t}”`).join(', ')}` : `no open card is due ${pretty(target)}, so nothing changed`;
      if (!ids.length) AU.data.activity.unshift({ lvl: 'info', src: r.id, text: `Run now: ${msg}.`, when: 'just now' });
    } else { const did = AU.run(app, r.actions, null, r.id); msg = did.join(', '); }
    r.last = 'just now'; AU.draw(app); app.update('body');
    app.toast(`Ran “${r.name}”: ${msg}.`);
  };

  /* Fix 5: Activity newest first */
  const when = w => { if (/just now/.test(w)) return Infinity; const t = Date.parse(String(w).replace(/^\w{3}, /, '').replace(/^(\w{3} \d+),/, '$1 2026')); return isNaN(t) ? 0 : t; };
  AU.data.activity.sort((a, b) => when(b.when) - when(a.when));

  /* Fix 10 and the phone: the side menu shows the current page, and the panel's head reads Back on a phone */
  const keepNav = app => { const nav = app.modal && app.modal.wrap.querySelector('.auto-nav'), cur = nav && nav.querySelector('[aria-current="page"]'); if (!cur || nav.scrollWidth <= nav.clientWidth + 1) return; const l = cur.offsetLeft - nav.offsetLeft, r = l + cur.offsetWidth; if (l < nav.scrollLeft || r > nav.scrollLeft + nav.clientWidth) nav.scrollLeft = Math.max(0, l - 16); };
  [AU, PU].forEach(M => { const base = M.draw; M.draw = (app, ...rest) => { const out = base(app, ...rest); keepNav(app); return out; }; });

  /* Fix 2: the Power-Up detail shows what it adds to a card front */
  GW.puPreview = p => {
    const badge = { fields: `<span class="badge cf">Channel: Instagram Reels</span>`, voting: `<span class="badge">${icon('vote', 14)} 3</span>`, map: `<span class="badge">${icon('pinmap', 14)} Zamalek</span>`, calendar: `<span class="badge">${icon('clock', 14)} Dec 19</span><span class="muted t-12">also in your calendar app</span>`, aging: '', listLimits: '' }[p.id];
    const front = c => `<div class="pu-card${c || ''}"><span class="pu-card-t">Cash flow vs. profit in 60 seconds</span><span class="pu-card-b">${badge || `<span class="badge">${icon('plug', 14)} ${esc(p.n)}</span>`}</span></div>`;
    const body = p.id === 'aging' ? `<div class="pu-prev-row">${front('')}${front(' is-aged')}</div><p class="muted t-12">A card nobody touched for 4 weeks, beside a fresh one.</p>`
      : p.id === 'listLimits' ? `<div class="pu-list"><span class="semi">Brief &amp; Copy</span><span class="list-count is-over">6 / 5</span></div><p class="muted t-12">A list over its limit shows its count in red.</p>`
      : `${front('')}<p class="muted t-12">${p.builtIn ? 'What a card front shows while it is on.' : 'Cards get a button for it once an Administrator signs in.'}</p>`;
    return `<h3 class="semi">On a card</h3><div class="pu-preview">${body}</div>`;
  };

  /* QW: the header popover says what is still off */
  const basePop = GW.pops.powerups;
  GW.pops.powerups = (app, a, arg) => {
    const spec = basePop(app, a, arg), off = PU.ALL.filter(p => p.builtIn && !GW.powerups[p.id]).length;
    if (off) spec.html = spec.html.replace(/<\/div>\s*$/, `<button class="mi m-press pu-more" role="menuitem" data-act="openPowerUps" data-arg="gtmworks"><span class="mi-label muted">${off} more in Made by gtmworks</span></button></div>`);
    return spec;
  };

  /* Missing 9: every Board ⋯ panel is 354 px, like the menu */
  const baseBm = GW.pops.boardMenu;
  GW.pops.boardMenu = (app, a, arg) => { const spec = baseBm(app, a, arg); if (!/pop-w-\d/.test(spec.cls || '')) spec.cls = `${spec.cls || ''} pop-w-354`; return spec; };

  /* Missing 6: Esc in the item composer gives focus back to "Add an item" */
  const baseCancel = A.itemAddCancel;
  A.itemAddCancel = app => { const ci = app.mem.itemAdd; baseCancel(app); setTimeout(() => { const b = app.root.querySelector(`[data-act="itemAddOpen"][data-arg="${ci}"]`); if (b) b.focus({ preventScroll: true }); }, 40); };

  /* Missing 1: a new board is a real, empty board with 6 unnamed labels; the switcher opens it */
  const store = {};
  const HUES = ['green', 'yellow', 'orange', 'red', 'purple', 'blue'];
  GW.curBoard = 'cc';
  const snap = () => ({ lists: GW.lists.slice(), labels: GW.labels.slice(), name: BI.name, members: BI.members.slice() }); GW.boardStore = store;
  GW.boardOpen = (app, id) => {
    const ren = app.root.querySelector('.board-name-input'); if (ren) ren.blur();
    if (id === GW.curBoard) { app.closePop(false); app.go('plan', { card: null }); return; }
    store[GW.curBoard] = snap();
    const nb = store[id]; if (!nb) return;
    GW.lists.splice(0, GW.lists.length, ...nb.lists); GW.labels.splice(0, GW.labels.length, ...nb.labels); BI.name = nb.name; if (nb.members) BI.members = nb.members; GW.curBoard = id;
    app.closePop(false); app.closeModal && app.modal && app.closeModal(false); app.go('plan', { card: null });
  };
  GW.boardMake = (app, name, lists, cardsFrom) => {
    const id = 'b' + Date.now().toString(36);
    const newLists = (lists || []).map((n, i) => ({ id: `${id}-l${i}`, n, cards: [] }));
    if (cardsFrom) cardsFrom.forEach((l, i) => l.cards.filter(c => !GW.cards[c].sep).forEach(c => { const nid = `${id}-${c}`; GW.cards[nid] = JSON.parse(JSON.stringify(GW.cards[c])); newLists[i].cards.push(nid); }));
    store[id] = { name, lists: newLists, labels: HUES.map(h => ({ id: `${id}-${h}`, n: '', c: `${h}-2` })), members: [{ id: GW.me, role: 'Admin' }] };
    GW.boards.plan.push({ id, n: name, recent: true });
    GW.boardOpen(app, id);
    app.toast(`“${name}” is open. It starts with 6 unnamed labels; name them in Board ⋯ › Labels.`);
    return id;
  };
  A.boardOpenArg = (app, el) => { const id = el.dataset.arg; if (id === 'cc' || store[id]) { if (id === 'cc' && GW.curBoard === 'cc') { app.closePop(false); app.go('plan'); return; } if (id === 'cc') { GW.boardOpen(app, 'cc'); return; } GW.boardOpen(app, id); return; } A.navArg(app, { dataset: { arg: 'plan' } }); };
  A.cpGo = app => { const f = app.mem.cpForm; if (!f.name.trim()) { app.pop.el.querySelector('[data-cp-name]').setAttribute('aria-invalid', 'true'); app.pop.el.querySelector('#cp-e').hidden = false; return; } const src = GW.lists.slice(); GW.boardMake(app, f.name.trim(), src.map(l => l.n), f.cards ? src : null); };
  A.tpCreate = app => { const f = app.mem.tplForm; if (!f.name.trim()) { app.pop.el.querySelector('[data-tp-name]').setAttribute('aria-invalid', 'true'); return; } const src = GW.lists.slice(); GW.boardMake(app, f.name.trim(), src.map(l => l.n), f.keep ? src : null); };
  A.tpBuiltIn = app => GW.boardMake(app, 'Campaign plan', ['Ideas', 'Brief', 'Production', 'Review', 'Live', 'Results']);
  A.newBoard = app => { app.closePop(false); GW.boardMake(app, 'Untitled board', ['To do', 'Doing', 'Done']); setTimeout(() => A.renameBoard && A.renameBoard(app), 60); };

  /* Missing 2: Join board, for an Observer while Company editing is on */
  A.joinBoard = app => {
    if (!GW.atLeast('writer')) { app.toast('A Company Viewer stays an Observer on every board.'); return; }
    /* round 9: a Contributor or above joins the board in view as a board Member */
    const m = BI.members.find(x => x.id === GW.me), old = m && m.role, list = BI.members;
    if (m) m.role = 'Member'; else list.push({ id: GW.me, role: 'Member', joined: true });
    app.render(); app.toast(`You joined “${BI.name}” as a Member. You can change cards now.`, () => { const x = list.find(y => y.id === GW.me); if (old) x.role = old; else list.splice(list.indexOf(x), 1); app.render(); });
  };
})();
