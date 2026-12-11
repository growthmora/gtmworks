/* gtmworks Plan board · Part C core: the view switcher (every view open),
   the view host and its shared pieces, and the Table, Calendar and Timeline views.
   Loaded after board.js. Part C ADDS this file: it replaces only the Views popover (P.views) with Trello's,
   and on a view page draws the view in place of the lists. */
(function () {
  const GW = window.GW, t = GW.t, esc = GW.esc, icon = GW.icon, P = GW.panels, Pop = GW.Pop, I = window.GWIcons;
  const { MONTHS } = window.GWStrings;
  const D = GW.data, HREF = GW.HREF;

  /* ───────── own line icons for Part C (16px box, 1.5px stroke) ───────── */
  const ICONS = {
    table: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M2 6.5h12M2 10h12M6 6.5V13"/>',
    timeline: '<path d="M2.5 4h6M5 8h8M3.5 12h5.5"/>',
    dashboard: '<path d="M2.6 11.5a5.4 5.4 0 1 1 10.8 0"/><path d="m8 11.25 2.6-3.1"/><circle cx="8" cy="11.25" r=".7" fill="currentColor"/>',
    mapPin: '<path d="M8 14s4.5-4.1 4.5-7.6a4.5 4.5 0 0 0-9 0C3.5 9.9 8 14 8 14z"/><circle cx="8" cy="6.4" r="1.6"/>',
    fullscreen: '<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/>',
    sync: '<path d="M13 6.5a5 5 0 0 0-9.4-1.6M3 9.5a5 5 0 0 0 9.4 1.6"/><path d="M3.4 2.5v2.6H6M12.6 13.5v-2.6H10"/>',
    listCheck: '<path d="m2.5 4.25 1 1 2-2M2.5 10.25l1 1 2-2M8 4.5h5.5M8 10.5h5.5"/>',
    phone: '<rect x="4.5" y="2" width="7" height="12" rx="1.5"/><path d="M7 11.75h2"/>',
    chatBubble: '<path d="M2.75 3.25h10.5v7.25H8.5l-3 2.5v-2.5H2.75z"/><path d="M5.5 6h5M5.5 8h3"/>',
    minus: '<path d="M3 8h10"/>',
    pie: '<path d="M7.25 3.3A5 5 0 1 0 12.7 8.75H7.25z"/><path d="M9.25 1.75a5 5 0 0 1 5 5h-5z"/>',
    lineChart: '<path d="M2.5 13.5h11"/><path d="m3 10.5 3-3.5 2.5 2 4.5-5"/>'
  };
  for (const k in ICONS) if (!(k in I.paths)) I.paths[k] = ICONS[k];

  /* ───────── state shared by the views ───────── */
  const store = {
    get(k, d) { try { return localStorage.getItem('gw.' + k) || d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('gw.' + k, v); } catch (e) { /* preview without storage */ } }
  };
  const V = (GW.Views = GW.Views || {});
  V.current = V.current || 'board';
  V.views = V.views || {};

  const VIEWS = {
    board: { ic: 'board', key: 'viewBoard', href: HREF.board },
    table: { ic: 'table', key: 'viewTable', href: HREF.views.table },
    calendar: { ic: 'calendar', key: 'viewCalendar', href: HREF.views.calendar },
    timeline: { ic: 'timeline', key: 'viewTimeline', href: HREF.views.timeline },
    dashboard: { ic: 'dashboard', key: 'viewDashboard', href: HREF.views.dashboard },
    map: { ic: 'mapPin', key: 'viewMap', href: HREF.views.map }
  };
  V.VIEWS = VIEWS;
  /* order as measured (07-views, view-switcher) */
  const ORDER = ['board', 'table', 'calendar', 'timeline', 'dashboard', 'map'];

  /* ───────── the Views popover (replaces Part A's, 304 wide) ───────── */
  P.views = () => ({
    title: t('views'), width: 304,
    render: () => {
      const items = ORDER.map(id => {
        const v = VIEWS[id], cur = V.current === id;
        return `<li><a class="vw-sw-i" href="${v.href}"${cur ? ' aria-current="page"' : ''}>${icon(v.ic)}<span class="od-fill">${t(v.key)}</span>${cur ? `<span class="sr-only"> (${t('vwCurrent')})</span>` : ''}</a></li>`;
      }).join('');
      return `<ul class="vw-sw">${items}</ul>`;
    }
  });

  /* the views button shows the icon of the open view */
  const baseBoardbar = GW.renderBoardbar;
  GW.renderBoardbar = function () {
    baseBoardbar();
    if (V.current === 'board') return;
    const b = document.querySelector('.views-btn'); const first = b && b.querySelector('svg');
    if (first) first.outerHTML = icon(VIEWS[V.current].ic);
  };

  /* ───────── helpers ───────── */
  const H = (V.h = {});
  H.isRTL = () => GW.isRTL();
  H.sod = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  H.addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  H.sow = d => H.addDays(H.sod(d), -d.getDay());
  H.same = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  H.dayDiff = (a, b) => Math.round((H.sod(b) - H.sod(a)) / 864e5);
  H.local = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  H.monShort = m => (GW.isAr() ? MONTHS.ar : MONTHS.en)[m];
  H.monYear = (y, m) => GW.isAr() ? `${GW.monthLong(m)} ${y}` : `${MONTHS.en[m]} ${y}`;
  const DOW_LONG_AR = ['الحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];
  H.dowLong = i => GW.isAr() ? DOW_LONG_AR[i] : GW.dow()[i];
  H.all = () => D.lists.flatMap(l => l.cards.map(c => ({ c, l })));
  H.visible = () => H.all().filter(x => GW.filter.match(x.c));
  H.due = c => c.due ? new Date(c.due.at) : null;
  H.dueClass = c => { const s = GW.Board.dueState(c); return s && s !== 'plain' ? ' due-' + s : ''; };
  H.dueChip = c => c.due ? `<span class="vw-due${H.dueClass(c)}">${icon('clock')}<span>${GW.fmtDate(H.due(c))}</span></span>` : '';
  H.labelCls = l => l.color ? 'lb-' + l.color : 'lb-none';
  H.listOf = id => D.lists.find(l => l.id === id);
  H.cardHref = id => `${HREF.card}?card=${encodeURIComponent(id)}`;
  let uid = 0;
  H.newCard = name => ({ id: 'v' + (++uid) + Date.now().toString(36).slice(-4), name, labels: [], members: [], created: Date.now(), active: 0 });
  H.moveCard = (c, listId, index) => {
    const f = GW.Board.findCard(c.id); if (f) f.list.cards.splice(f.index, 1);
    const l = H.listOf(listId); l.cards.splice(index == null ? l.cards.length : Math.min(index, l.cards.length), 0, c);
  };
  /* keep a popover pinned to its trigger after the view re-renders */
  H.reanchor = sel => { if (!Pop.cur) return; const a = document.querySelector(sel); if (a) { Pop.cur.anchor = a; a.setAttribute('aria-expanded', 'true'); Pop.place(); } };
  H.closeBtn = () => `<a class="ibtn vw-x" href="${HREF.board}" aria-label="${t('vwClose')}" title="${t('vwClose')}">${icon('close')}</a>`;
  H.navBtns = () => `<button class="vw-ob sq" type="button" data-x="prev" aria-label="${t('vwPrev')}">${icon('chevLeft')}</button>
    <button class="vw-ob" type="button" data-x="today">${t('vwToday')}</button>
    <button class="vw-ob sq" type="button" data-x="next" aria-label="${t('vwNext')}">${icon('chevRight')}</button>`;

  /* the real card's dates from its card back (Part B): due Dec 10, 7 PM, and the checklist item «عمر يوافق على أوبشن ٢» on Dec 10 */
  V.checkItems = V.checkItems || [{ id: 'i4', card: 'c1-4', text: 'عمر يوافق على أوبشن ٢', due: '2026-12-10T12:00', member: 'oa', done: false }];
  V.seedRealCard = function () {
    const f = GW.Board.findCard('c1-4');
    if (f && !f.card.due) f.card.due = { at: '2026-12-10T19:00', done: false };
  };

  /* ───────── shared popovers ───────── */
  V.addCardPanel = (opts) => {
    opts = opts || {};
    return {
      title: opts.date ? t('vwAddOn', { x: GW.fmtDate(opts.date) }) : t('vwAddCard'),
      render: () => `<div class="field"><label for="vw-ac-t">${t('title')}</label><textarea id="vw-ac-t" class="textarea" data-autofocus dir="auto" placeholder="${t('vwTitlePh')}" style="min-height:56px"></textarea></div>
        <div class="field"><label for="vw-ac-l">${t('list')}</label><select id="vw-ac-l" class="select">${D.lists.map(l => `<option value="${l.id}"${l.id === (opts.list || D.lists[0].id) ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</select></div>
        ${opts.extraHTML || ''}
        <div class="pop-pad"><button class="btn btn-primary" type="button" data-x="go">${t('addCardBtn')}</button></div>`,
      bind: (b, ctx) => {
        const ta = b.querySelector('#vw-ac-t');
        const go = () => {
          const v = ta.value.trim(); if (!v) { ta.focus(); return; }
          const l = H.listOf(b.querySelector('#vw-ac-l').value); const c = H.newCard(v);
          if (opts.date) { const d = new Date(opts.date); d.setHours(12, 0, 0, 0); c.due = { at: H.local(d), done: false }; }
          if (opts.extra && opts.extra(c, b) === false) return;
          l.cards.push(c); ctx.close(); GW.flag(t('vwAdded', { x: l.name })); V.render();
        };
        b.querySelector('[data-x="go"]').onclick = go;
        ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } });
        if (opts.bind) opts.bind(b, ctx);
      }
    };
  };
  V.addListPanel = () => ({
    title: t('vwAddList'),
    render: () => `<div class="field"><label for="vw-al">${t('list')}</label><input id="vw-al" class="input" data-autofocus placeholder="${t('vwListPh')}"></div>
      <div class="pop-pad"><button class="btn btn-primary" type="button" data-x="go">${t('vwAddList')}</button></div>`,
    bind: (b, ctx) => {
      const inp = b.querySelector('#vw-al');
      const go = () => { const v = inp.value.trim(); if (!v) { inp.focus(); return; } D.lists.push({ id: 'vl' + Date.now().toString(36), name: v, cards: [] }); ctx.close(); GW.flag(t('vwListAdded', { x: v })); V.render(); };
      b.querySelector('[data-x="go"]').onclick = go;
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    }
  });
  V.addMenu = (onCard) => ({
    title: t('vwAdd'),
    render: () => GW.mi('card', t('vwCardItem'), 'data-x="card"') + GW.mi('board', t('vwListItem'), 'data-x="list"'),
    bind: (b, ctx) => {
      b.querySelector('[data-x="card"]').onclick = () => { if (onCard) { ctx.close(); onCard(); } else ctx.push(V.addCardPanel()); };
      b.querySelector('[data-x="list"]').onclick = () => ctx.push(V.addListPanel());
    }
  });
  V.monthPicker = (y, m, onPick) => {
    const st = { y };
    return {
      title: t('vwPickMonth'),
      render: () => `<div class="vw-ylink"><button class="ibtn" type="button" data-y="-1" aria-label="${t('vwPrev')}">${icon(H.isRTL() ? 'chevRight' : 'chevLeft')}</button><span>${st.y}</span><button class="ibtn" type="button" data-y="1" aria-label="${t('vwNext')}">${GW.chevFwd()}</button></div>
        <div class="vw-mpick">${Array.from({ length: 12 }, (_, i) => `<button type="button" data-m="${i}" aria-pressed="${st.y === y && i === m}">${H.monShort(i)}</button>`).join('')}</div>`,
      bind: (b, ctx) => {
        b.querySelectorAll('[data-y]').forEach(x => x.onclick = () => { st.y += +x.dataset.y; ctx.rerender(); });
        b.querySelectorAll('[data-m]').forEach(x => x.onclick = () => { ctx.close(); onPick(st.y, +x.dataset.m); });
      }
    };
  };
  V.menu = (title, items, cur, onPick) => ({
    title,
    render: () => items.map(([v, label]) => `<button type="button" class="mi${v === cur ? ' is-selected' : ''}" data-v="${v}" aria-pressed="${v === cur}"><span class="od-fill">${label}</span>${v === cur ? `<span class="end">${icon('check')}</span>` : ''}</button>`).join(''),
    bind: (b, ctx) => b.querySelectorAll('[data-v]').forEach(x => x.onclick = () => { ctx.close(); onPick(x.dataset.v); })
  });

  /* pointer drag with Trello's tilted, lifted ghost. opts: { el, e, ghost(el) → node, over(x, y), drop(x, y), click() } */
  H.drag = function (opts) {
    const sx = opts.e.clientX, sy = opts.e.clientY; let ghost = null, started = false;
    const r = opts.el.getBoundingClientRect();
    const move = ev => {
      if (!started) {
        if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < 5) return;
        started = true; document.body.classList.add('vw-dragging');
        ghost = opts.ghost ? opts.ghost(opts.el) : opts.el.cloneNode(true);
        if (ghost) { ghost.classList.add('vw-ghost'); ghost.style.width = r.width + 'px'; document.body.appendChild(ghost); }
        opts.el.style.opacity = '.4'; opts.start && opts.start();
      }
      if (ghost) { ghost.style.left = (ev.clientX - (sx - r.left)) + 'px'; ghost.style.top = (ev.clientY - (sy - r.top)) + 'px'; }
      opts.over && opts.over(ev.clientX, ev.clientY, ev);
    };
    const up = ev => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('keydown', esc_);
      document.body.classList.remove('vw-dragging'); if (ghost) ghost.remove(); opts.el.style.opacity = '';
      if (!started) { opts.click && opts.click(); return; }
      if (ev && ev.type === 'pointerup') opts.drop && opts.drop(ev.clientX, ev.clientY); else opts.cancel && opts.cancel();
    };
    const esc_ = ev => { if (ev.key === 'Escape') { ev.stopPropagation(); up(ev); } };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('keydown', esc_, true);
  };

  /* ───────── render + boot ───────── */
  V.host = () => document.getElementById('vw-host');
  V.render = function () {
    const host = V.host(); if (!host) return;
    const f = V.views[V.current]; if (f) f(host);
  };
  V.boot = function (opts) {
    V.current = opts.view;
    V.seedRealCard();
    GW.mountApp();
    const cv = document.getElementById('canvas');
    cv.classList.add('vw-canvas');
    cv.innerHTML = `<section class="vw-host is-${opts.view}-view" id="vw-host" aria-label="${t(VIEWS[opts.view].key)}"></section>`;
    const baseRender = GW.Board.render;
    GW.Board.render = function () { baseRender(); V.render(); };
    V.render();
    const hash = location.hash.replace('#', '');
    window.addEventListener('hashchange', () => location.reload());
    setTimeout(() => { const r = opts.routes && (opts.routes[hash] || opts.routes['']); if (r) r(GW, V); }, 80);
  };

  /* ═════════════════════ Table view ═════════════════════ */
  const TB = (V.TB = { sort: { key: 'due', dir: 1 }, adding: false, addList: null });
  function tableRows() {
    let rows = H.visible();
    const k = TB.sort.key; if (!k) return rows;
    const val = x => k === 'card' ? x.c.name.toLowerCase() : k === 'list' ? D.lists.indexOf(x.l)
      : k === 'labels' ? (x.c.labels.length ? ((GW.labelById(x.c.labels[0]) || {}).name || '').toLowerCase() : null)
      : k === 'members' ? (x.c.members.length ? GW.member(x.c.members[0]).name.toLowerCase() : null)
      : (x.c.due ? +new Date(x.c.due.at) : null);
    return rows.map((x, i) => ({ x, i, v: val(x) }))
      .sort((a, b) => ((a.v == null) - (b.v == null)) || (a.v == null ? a.i - b.i : ((a.v < b.v ? -1 : a.v > b.v ? 1 : 0) * TB.sort.dir || a.i - b.i)))
      .map(o => o.x);
  }
  const dot = () => `<span class="vw-empty-dot" aria-label="${t('vwEmptyCell')}">·</span>`;
  function rowHTML({ c, l }) {
    const labels = c.labels.map(GW.labelById).filter(Boolean);
    const mem = c.members.map(GW.member).filter(Boolean);
    return `<tr class="vw-row${c.done ? ' is-done' : ''}" data-card="${c.id}">
      <td><span class="vw-handle" data-drag title="${t('vwReorder')}" aria-hidden="true">${icon('grip')}</span></td>
      <td><div class="vw-namecell"><button type="button" class="done-btn" data-done aria-label="${c.done ? t('vwMarkUndone') : t('vwMarkDone')}">${icon(c.done ? 'checkCircle' : 'circle')}</button><a href="${H.cardHref(c.id)}" dir="auto" title="${esc(c.name)}">${esc(c.name)}</a></div></td>
      <td><button class="vw-cellbtn" type="button" data-cell="list" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('vwMoveToList')}: ${esc(l.name)}"><span class="od-truncate">${esc(l.name)}</span></button></td>
      <td><button class="vw-cellbtn" type="button" data-cell="labels" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('vwColLabels')}">${labels.length ? labels.map(x => GW.labelHTML(x, 'mid')).join('') : dot()}</button></td>
      <td><button class="vw-cellbtn" type="button" data-cell="members" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('vwColMembers')}">${mem.length ? mem.map(m => GW.avatar(m)).join('') : dot()}</button></td>
      <td><button class="vw-cellbtn" type="button" data-cell="due" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('vwColDue')}">${c.due ? H.dueChip(c) : dot()}</button></td></tr>`;
  }
  function addRowHTML() {
    const lid = TB.addList || D.lists[0].id;
    return `<tr class="vw-addrow"><td></td><td colspan="5"><div class="od-row">
      <input class="input od-fill" data-x="nt" dir="auto" placeholder="${t('vwTitlePh')}" aria-label="${t('vwTitlePh')}">
      <select class="select" data-x="nl" aria-label="${t('list')}">${D.lists.map(x => `<option value="${x.id}"${x.id === lid ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
      <button class="btn btn-primary" type="button" data-x="ok">${t('addCardBtn')}</button>
      <button class="ibtn" type="button" data-x="cancel" aria-label="${t('cancel')}">${icon('close')}</button></div></td></tr>`;
  }
  V.views.table = function (host) {
    const wrap = host.querySelector('#vw-tw'); const keep = wrap ? wrap.scrollTop : 0;
    const rows = tableRows();
    const th = (k, label) => {
      const on = TB.sort.key === k;
      return `<th scope="col" aria-sort="${on ? (TB.sort.dir > 0 ? 'ascending' : 'descending') : 'none'}"><button class="vw-th" type="button" data-sort="${k}" title="${t('vwSortBy', { x: label })}">${label}${on ? icon('chevDown', 16, TB.sort.dir < 0 ? 'up' : '') : ''}</button></th>`;
    };
    host.innerHTML = `<a class="ibtn vw-x top" href="${HREF.board}" aria-label="${t('vwClose')}" title="${t('vwClose')}">${icon('close')}</a>
      <div class="vw-table-wrap" id="vw-tw"><table class="vw-table" aria-label="${t('viewTable')}: ${esc(D.board.name)}">
        <colgroup><col class="c-h"><col class="c-card"><col class="c-list"><col class="c-lab"><col class="c-mem"><col class="c-due"></colgroup>
        <thead><tr><th><span class="sr-only">${t('vwReorder')}</span></th>${th('card', t('vwColCard'))}${th('list', t('vwColList'))}${th('labels', t('vwColLabels'))}${th('members', t('vwColMembers'))}${th('due', t('vwColDue'))}</tr></thead>
        <tbody>${rows.map(rowHTML).join('')}${TB.adding ? addRowHTML() : ''}</tbody></table></div>
      <button class="vw-fab" type="button" data-x="add" aria-haspopup="dialog" aria-expanded="false">${icon('plus')}<span>${t('vwAdd')}</span></button>`;
    const w = host.querySelector('#vw-tw'); w.scrollTop = keep;
    bindTable(host);
  };
  function bindTable(host) {
    const findC = el => { const tr = el.closest('[data-card]'); return tr && GW.Board.findCard(tr.dataset.card); };
    const refreshFor = (id, cell) => () => { V.render(); H.reanchor(`[data-card="${id}"] [data-cell="${cell}"]`); };
    host.querySelectorAll('[data-sort]').forEach(b => b.onclick = () => {
      const k = b.dataset.sort;
      if (TB.sort.key === k) { if (TB.sort.dir > 0) TB.sort.dir = -1; else TB.sort.key = null; } else TB.sort = { key: k, dir: 1 };
      V.render(); const nb = host.querySelector(`[data-sort="${k}"]`); nb && nb.focus();
    });
    host.querySelectorAll('[data-done]').forEach(b => b.onclick = () => { const f = findC(b); f.card.done = !f.card.done; V.render(); const nb = host.querySelector(`[data-card="${f.card.id}"] [data-done]`); nb && nb.focus(); });
    host.querySelectorAll('[data-cell]').forEach(b => b.onclick = () => {
      const f = findC(b); const c = f.card, kind = b.dataset.cell;
      if (kind === 'list') {
        Pop.open(b, {
          title: t('vwMoveToList'),
          render: () => D.lists.map(x => `<button type="button" class="mi${x.id === f.list.id ? ' is-selected' : ''}" data-l="${x.id}"><span class="od-fill">${esc(x.name)}</span>${x.id === f.list.id ? `<span class="end">${icon('check')}</span>` : ''}</button>`).join(''),
          bind: (bb, ctx) => bb.querySelectorAll('[data-l]').forEach(z => z.onclick = () => { if (z.dataset.l !== f.list.id) { H.moveCard(c, z.dataset.l); GW.flag(t('cardMoved', { x: H.listOf(z.dataset.l).name })); } ctx.close(); V.render(); })
        });
      } else if (kind === 'labels') Pop.open(b, P.labelsManage({ card: c, width: 304, onChange: refreshFor(c.id, 'labels') }));
      else if (kind === 'members') Pop.open(b, P.cardMembers(c, refreshFor(c.id, 'members')));
      else if (kind === 'due') Pop.open(b, P.cardDates(c, () => V.render()), { stick: true });
    });
    const fab = host.querySelector('[data-x="add"]');
    fab.onclick = () => Pop.open(fab, V.addMenu(() => { TB.adding = true; V.render(); const i = host.querySelector('[data-x="nt"]'); if (i) { i.focus(); i.scrollIntoView({ block: 'nearest' }); } }), { below: false });
    const nt = host.querySelector('[data-x="nt"]');
    if (nt) {
      const sel = host.querySelector('[data-x="nl"]');
      sel.onchange = () => { TB.addList = sel.value; };
      const ok = () => { const v = nt.value.trim(); if (!v) { nt.focus(); return; } const l = H.listOf(sel.value); const c = H.newCard(v); l.cards.push(c); TB.addList = l.id; V.render(); GW.flag(t('vwAdded', { x: l.name })); const n = host.querySelector('[data-x="nt"]'); n && n.focus(); };
      host.querySelector('[data-x="ok"]').onclick = ok;
      host.querySelector('[data-x="cancel"]').onclick = () => { TB.adding = false; V.render(); };
      nt.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ok(); } if (e.key === 'Escape') { e.stopPropagation(); TB.adding = false; V.render(); } });
    }
    /* reposition a row: drag its handle */
    host.querySelectorAll('[data-drag]').forEach(hd => hd.addEventListener('pointerdown', e => {
      if (e.button !== 0) return; e.preventDefault();
      const tr = hd.closest('tr'); const f = GW.Board.findCard(tr.dataset.card); let target = null; let line = null;
      const tbody = tr.parentNode;
      H.drag({
        el: tr, e,
        ghost: () => { const g = document.createElement('div'); g.className = 'vw-ghostrow'; g.innerHTML = `${icon('grip')}<span dir="auto">${esc(f.card.name)}</span>`; return g; },
        start: () => { tr.classList.add('is-lifted'); line = document.createElement('tr'); line.innerHTML = '<td colspan="6" style="height:2px;padding:0;border:0"><div class="vw-dropline"></div></td>'; },
        over: (x, y) => {
          const rows = [...tbody.querySelectorAll('tr.vw-row')].filter(r => r !== tr);
          target = rows.find(r => { const b = r.getBoundingClientRect(); return y < b.top + b.height / 2; }) || null;
          if (target) tbody.insertBefore(line, target); else { const last = rows[rows.length - 1]; last && last.after(line); }
        },
        drop: () => {
          tr.classList.remove('is-lifted'); line && line.remove();
          const c = f.card;
          if (target) { const g = GW.Board.findCard(target.dataset.card); const same = g.list === f.list && g.index > f.index; H.moveCard(c, g.list.id, same ? g.index - 1 : g.index); }
          else { const rows = [...tbody.querySelectorAll('tr.vw-row')].filter(r => r !== tr); const last = rows[rows.length - 1]; const g = last && GW.Board.findCard(last.dataset.card); if (g) H.moveCard(c, g.list.id, g.index + 1); }
          TB.sort.key = null; V.render();
        },
        cancel: () => { tr.classList.remove('is-lifted'); line && line.remove(); }
      });
    }));
  }

  /* ═════════════════════ Calendar view ═════════════════════ */
  const CAL = (V.CAL = { mode: 'month', y: GW.NOW.getFullYear(), m: GW.NOW.getMonth(), week: H.sow(GW.NOW), sync: true, key: 'k4m2q9x7', more: 3 });
  function calEntries() {
    const out = [];
    H.visible().forEach(({ c, l }) => { if (c.due) out.push({ kind: 'card', c, l, d: H.due(c) }); });
    V.checkItems.forEach(it => { const f = GW.Board.findCard(it.card); if (f && it.due && GW.filter.match(f.card)) out.push({ kind: 'item', it, c: f.card, d: new Date(it.due) }); });
    return out.sort((a, b) => a.d - b.d);
  }
  function entryHTML(x) {
    if (x.kind === 'item') {
      const m = GW.member(x.it.member);
      return `<div class="vw-ci${x.it.done ? ' is-done' : ''}" title="${t('vwChecklistItem')}"><input type="checkbox" class="cbx" data-ci="${x.it.id}" ${x.it.done ? 'checked' : ''} aria-label="${esc(x.it.text)}"><span class="nm" dir="auto">${esc(x.it.text)}</span>${m ? GW.avatar(m) : '<span></span>'}<a href="${H.cardHref(x.c.id)}" dir="auto">${esc(x.c.name)}</a></div>`;
    }
    const c = x.c; const labels = c.labels.map(GW.labelById).filter(Boolean); const m = c.members.map(GW.member).filter(Boolean)[0];
    return `<div class="vw-cc${c.done ? ' is-done' : ''}" data-cc="${c.id}" role="link" tabindex="0" aria-label="${esc(c.name)} · ${GW.fmtDate(x.d, true)}" title="${esc(c.name)}">${labels.length ? `<span class="lbs">${labels.slice(0, 4).map(l => `<span class="lb ${H.labelCls(l)}"></span>`).join('')}</span>` : ''}<span class="nm" dir="auto">${esc(c.name)}</span>${m ? GW.avatar(m) : ''}</div>`;
  }
  function cellHTML(d, opts) {
    const today = H.same(d, GW.NOW); const wk = d.getDay() === 0 || d.getDay() === 6;
    const out = opts.month != null && d.getMonth() !== opts.month;
    const list = opts.entries.filter(x => H.same(x.d, d));
    const lim = opts.limit && list.length > CAL.more ? CAL.more - 1 : list.length;
    const label = d.getDate() === 1 ? (GW.isAr() ? `${d.getDate()} ${H.monShort(d.getMonth())}` : `${H.monShort(d.getMonth())} ${d.getDate()}`) : d.getDate();
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    return `<div class="vw-cal-cell${wk || out ? ' is-off' : ''}${out ? ' is-out' : ''}${today ? ' is-today' : ''}" data-day="${key}" role="gridcell" aria-label="${H.dowLong(d.getDay())} ${GW.fmtDate(d)}"${today ? ' aria-current="date"' : ''}>
      ${opts.head ? `<div class="vw-cal-dh">${GW.dow()[d.getDay()]}</div>` : ''}<div class="vw-cal-dn">${label}</div>
      ${list.slice(0, lim).map(entryHTML).join('')}
      ${lim < list.length ? `<button class="vw-more" type="button" data-more="${key}" aria-haspopup="dialog" aria-expanded="false">${t('vwMoreN', { n: list.length - lim })}</button>` : ''}
      <button class="vw-cal-add" type="button" data-add="${key}" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('vwAddOn', { x: GW.fmtDate(d) })}">${icon('plus')}<span>${t('vwAdd')}</span></button></div>`;
  }
  V.views.calendar = function (host) {
    const sc = host.querySelector('.vw-cal'); const keep = sc ? sc.scrollTop : null;
    const entries = calEntries();
    let label, grid;
    if (CAL.mode === 'month') {
      const first = new Date(CAL.y, CAL.m, 1); const start = H.addDays(first, -first.getDay());
      const weeks = Math.ceil((first.getDay() + new Date(CAL.y, CAL.m + 1, 0).getDate()) / 7);
      let cells = '';
      for (let i = 0; i < weeks * 7; i++) cells += cellHTML(H.addDays(start, i), { head: i < 7, month: CAL.m, entries, limit: true });
      grid = `<div class="vw-cal-grid" role="grid" aria-label="${H.monYear(CAL.y, CAL.m)}">${cells}</div>`;
      label = H.monYear(CAL.y, CAL.m);
    } else {
      let cells = '';
      for (let i = 0; i < 7; i++) cells += cellHTML(H.addDays(CAL.week, i), { head: true, entries, limit: false });
      grid = `<div class="vw-cal-grid is-week" role="grid">${cells}</div>`;
      const mid = H.addDays(CAL.week, 3); label = H.monYear(mid.getFullYear(), mid.getMonth());
    }
    host.innerHTML = `<div class="vw-bar">
        <button class="vw-ob big" type="button" data-x="mpick" aria-haspopup="dialog" aria-expanded="false" style="margin-inline-end:15px">${label}${icon('chevDown')}</button>
        ${H.navBtns()}<span class="vsep" aria-hidden="true"></span>
        <button class="vw-ob wide" type="button" data-x="mode" aria-haspopup="dialog" aria-expanded="false">${CAL.mode === 'month' ? t('vwMonth') : t('vwWeek')}${icon('chevDown')}</button>
        <span class="grow"></span>
        <button class="vw-ob" type="button" data-x="sync" aria-haspopup="dialog" aria-expanded="false">${icon('calendar')}<span>${t('vwSync')}</span></button>
        ${H.closeBtn()}</div>
      <div class="vw-cal">${grid}</div>`;
    if (keep != null) host.querySelector('.vw-cal').scrollTop = keep;
    bindCalendar(host);
  };
  function shift(n) {
    if (CAL.mode === 'month') { CAL.m += n; if (CAL.m < 0) { CAL.m = 11; CAL.y--; } if (CAL.m > 11) { CAL.m = 0; CAL.y++; } }
    else CAL.week = H.addDays(CAL.week, 7 * n);
    V.render();
  }
  const parseKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m, d); };
  function bindCalendar(host) {
    const $ = s => host.querySelector(s);
    $('[data-x="prev"]').onclick = () => shift(-1);
    $('[data-x="next"]').onclick = () => shift(1);
    $('[data-x="today"]').onclick = () => { CAL.y = GW.NOW.getFullYear(); CAL.m = GW.NOW.getMonth(); CAL.week = H.sow(GW.NOW); V.render(); };
    const mp = $('[data-x="mpick"]');
    mp.onclick = () => Pop.open(mp, V.monthPicker(CAL.mode === 'month' ? CAL.y : H.addDays(CAL.week, 3).getFullYear(), CAL.mode === 'month' ? CAL.m : H.addDays(CAL.week, 3).getMonth(), (y, m) => { CAL.y = y; CAL.m = m; CAL.week = H.sow(new Date(y, m, 1)); V.render(); }));
    const md = $('[data-x="mode"]');
    md.onclick = () => Pop.open(md, V.menu(t('vwMonth') + ' / ' + t('vwWeek'), [['week', t('vwWeek')], ['month', t('vwMonth')]], CAL.mode, v => {
      CAL.mode = v;
      if (v === 'week') { const ref = CAL.y === GW.NOW.getFullYear() && CAL.m === GW.NOW.getMonth() ? GW.NOW : new Date(CAL.y, CAL.m, 1); CAL.week = H.sow(ref); }
      else { const mid = H.addDays(CAL.week, 3); CAL.y = mid.getFullYear(); CAL.m = mid.getMonth(); }
      V.render();
    }), { width: 200 });
    const sy = $('[data-x="sync"]');
    sy.onclick = () => Pop.open(sy, syncPanel(), { align: 'end' });
    host.querySelectorAll('[data-add]').forEach(b => b.onclick = () => Pop.open(b, V.addCardPanel({ date: parseKey(b.dataset.add) })));
    host.querySelectorAll('[data-more]').forEach(b => b.onclick = () => {
      const d = parseKey(b.dataset.more);
      Pop.open(b, { title: t('vwDayCards', { x: GW.fmtDate(d) }), render: () => `<div style="display:flex;flex-direction:column;gap:8px;padding:0 8px 4px">${calEntries().filter(x => H.same(x.d, d)).map(entryHTML).join('')}</div>`, bind: bb => bindEntries(bb, host) });
    });
    bindEntries(host, host);
  }
  function bindEntries(scope, host) {
    scope.querySelectorAll('[data-ci]').forEach(x => x.onchange = () => { const it = V.checkItems.find(i => i.id === x.dataset.ci); it.done = x.checked; x.closest('.vw-ci').classList.toggle('is-done', it.done); });
    scope.querySelectorAll('[data-cc]').forEach(el => {
      const id = el.dataset.cc;
      el.addEventListener('keydown', e => { if (e.key === 'Enter') location.href = H.cardHref(id); });
      el.addEventListener('pointerdown', e => {
        if (e.button !== 0) return; e.preventDefault();
        let cell = null;
        H.drag({
          el, e,
          start: () => Pop.close(true),
          over: (x, y) => {
            const c2 = document.elementFromPoint(x, y); const nc = c2 && c2.closest('.vw-cal-cell');
            if (nc !== cell) { cell && cell.classList.remove('is-drop'); cell = nc; cell && cell.classList.add('is-drop'); }
          },
          drop: () => {
            if (!cell) return; cell.classList.remove('is-drop');
            const f = GW.Board.findCard(id); const old = H.due(f.card); const nd = parseKey(cell.dataset.day);
            if (H.same(old, nd)) return;
            nd.setHours(old.getHours(), old.getMinutes()); f.card.due = { at: H.local(nd), done: f.card.due.done };
            V.render(); GW.flag(t('vwMoved', { x: GW.fmtDate(nd) }));
          },
          cancel: () => { cell && cell.classList.remove('is-drop'); },
          click: () => { location.href = H.cardHref(id); }
        });
      });
    });
  }
  function syncPanel() {
    return {
      title: t('vwSyncH'), width: 360,
      render: () => CAL.sync
        ? `<p class="pop-note">${t('vwSyncP')}</p><div class="vw-ical"><input class="input" readonly data-autofocus value="https://gtmworks.app/ical/rs-marketing-pipeline/${CAL.key}.ics" aria-label="iCal"><button class="btn" type="button" data-x="copy">${t('copy')}</button></div>
          <div class="pop-pad od-row" style="--od-gap:8px"><button class="btn" type="button" data-x="regen">${icon('sync')}${t('vwSyncRegen')}</button><button class="btn btn-subtle" type="button" data-x="off">${t('vwSyncOff')}</button></div>`
        : `<p class="pop-note">${t('vwSyncOffP')}</p><div class="pop-pad"><button class="btn btn-primary" type="button" data-x="on">${t('vwSyncOn')}</button></div>`,
      bind: (b, ctx) => {
        const q = s => b.querySelector(s);
        if (q('[data-x="copy"]')) q('[data-x="copy"]').onclick = () => { const i = q('input'); GW.copyText(i.value); i.select(); GW.flag(t('linkCopied')); };
        if (q('[data-x="regen"]')) q('[data-x="regen"]').onclick = () => { CAL.key = Math.random().toString(36).slice(2, 10); ctx.rerender(); GW.flag(t('vwSyncNew')); };
        if (q('[data-x="off"]')) q('[data-x="off"]').onclick = () => { CAL.sync = false; ctx.rerender(); GW.flag(t('vwSyncOffDone')); };
        if (q('[data-x="on"]')) q('[data-x="on"]').onclick = () => { CAL.sync = true; CAL.key = Math.random().toString(36).slice(2, 10); ctx.rerender(); };
      }
    };
  }

  /* ═════════════════════ Timeline view ═════════════════════ */
  const TL = (V.TL = { zoom: 'week', group: 'list', scrollTo: 'today' });
  const ZOOM = {
    day: { px: 200, from: [2026, 10, 15], to: [2027, 1, 14] },
    week: { px: 100, from: [2026, 10, 15], to: [2027, 1, 14] },
    month: { px: 36, from: [2026, 9, 1], to: [2027, 2, 31] },
    quarter: { px: 12, from: [2026, 8, 1], to: [2027, 7, 31] },
    year: { px: 4, from: [2026, 0, 1], to: [2027, 11, 31] }
  };
  const ZOOM_LABEL = { day: 'vwDay', week: 'vwWeek', month: 'vwMonth', quarter: 'vwQuarter', year: 'vwYear' };
  const GROUP_LABEL = { list: 'vwGroupList', label: 'vwGroupLabel', member: 'vwGroupMember', none: 'vwGroupNone' };
  function tlGroups() {
    const vis = H.visible();
    if (TL.group === 'list') return D.lists.map(l => ({ id: l.id, name: l.name, list: l.id, items: vis.filter(x => x.l === l) }));
    if (TL.group === 'label') return [...D.labels.map(lb => ({ id: lb.id, name: lb.name || GW.colorName(lb.color), items: vis.filter(x => x.c.labels[0] === lb.id) })), { id: '_', name: t('vwNoLabel'), items: vis.filter(x => !x.c.labels.length) }];
    if (TL.group === 'member') return [...D.boardMembers.map(id => ({ id, name: GW.member(id).name, items: vis.filter(x => x.c.members[0] === id) })), { id: '_', name: t('vwNoMember'), items: vis.filter(x => !x.c.members.length) }];
    return [{ id: '_', name: t('vwAllCards'), items: vis }];
  }
  V.views.timeline = function (host) {
    const old = host.querySelector('.vw-tl'); const dir = document.documentElement.dir;
    const keepX = old && TL.scrollTo !== 'today' && host.dataset.dir === dir ? old.scrollLeft : null; const keepY = old ? old.scrollTop : 0; host.dataset.dir = dir;
    const z = ZOOM[TL.zoom], px = z.px; const from = new Date(...z.from), to = new Date(...z.to);
    const days = H.dayDiff(from, to) + 1, W = days * px;
    const rtl = H.isRTL();
    /* header */
    let head = '', cols = '';
    if (px >= 100) {
      for (let i = 0; i < days; i++) {
        const d = H.addDays(from, i); const today = H.same(d, GW.NOW);
        const lab = px >= 200 ? `${H.dowLong(d.getDay())}<b>${GW.fmtDate(d)}</b>` : `${GW.dow()[d.getDay()]}<b>${d.getDate()}</b>`;
        head += `<div class="vw-tl-hd${today ? ' is-today' : ''}" style="inset-inline-start:${i * px}px;width:${px}px">${lab}</div>`;
      }
    } else {
      for (let i = 0; i < days; i++) {
        const d = H.addDays(from, i);
        if (d.getDate() === 1 || i === 0) {
          const dim = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() - d.getDate() + 1;
          head += `<div class="vw-tl-hd mo" style="inset-inline-start:${i * px}px;width:${dim * px}px">${px >= 12 ? H.monYear(d.getFullYear(), d.getMonth()) : H.monShort(d.getMonth()) + (d.getMonth() === 0 || i === 0 ? ' ' + d.getFullYear() : '')}</div>`;
        }
        const today = H.same(d, GW.NOW);
        if (px >= 30 || (px >= 12 && d.getDay() === 0)) head += `<div class="vw-tl-hd sub${today ? ' is-today' : ''}" style="inset-inline-start:${i * px}px;width:${px >= 30 ? px : px * 7}px"><b style="font-size:12px">${d.getDate()}</b></div>`;
      }
    }
    if (px >= 30) {
      for (let i = 0; i < days; i++) { const d = H.addDays(from, i); const off = d.getDay() === 0 || d.getDay() === 6; const td = H.same(d, GW.NOW); cols += `<div class="vw-tl-col${off ? ' off' : ''}${td ? ' today' : ''}" style="inset-inline-start:${i * px}px;width:${px}px"></div>`; }
    } else {
      for (let i = 0; i < days; i++) {
        const d = H.addDays(from, i);
        if (d.getDate() === 1 || i === 0) { const dim = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() - d.getDate() + 1; cols += `<div class="vw-tl-col${d.getMonth() % 2 ? ' off' : ''}" style="inset-inline-start:${i * px}px;width:${dim * px}px"></div>`; }
      }
      const ti = H.dayDiff(from, GW.NOW); cols += `<div class="vw-tl-col today" style="inset-inline-start:${ti * px}px;width:${Math.max(px, 2)}px"></div>`;
    }
    /* groups and bars */
    const groups = tlGroups();
    let body = '';
    groups.forEach((g, gi) => {
      const sched = g.items.filter(x => x.c.due).map(x => {
        const end = H.sod(H.due(x.c)); const st = x.c.start ? H.sod(new Date(x.c.start)) : end;
        return { ...x, s: H.dayDiff(from, st), e: H.dayDiff(from, end) };
      }).filter(x => x.e >= 0 && x.s < days).sort((a, b) => a.s - b.s || a.e - b.e);
      const lanes = [];
      sched.forEach(x => { let li = lanes.findIndex(end => end < x.s); if (li < 0) { li = lanes.length; lanes.push(-1); } lanes[li] = x.e; x.lane = li; });
      const unsched = g.items.filter(x => !x.c.due);
      const h = Math.max(57, 16 + lanes.length * 40);
      body += `<div class="vw-tl-row"><div class="vw-tl-g"><span class="nm" dir="auto">${esc(g.name)}</span>
        ${unsched.length ? `<span class="ns"><button class="link-btn" type="button" data-ns="${g.id}" aria-haspopup="dialog" aria-expanded="false">${t('vwNotScheduled', { n: unsched.length })}</button><button class="ibtn" type="button" data-gadd="${g.id}" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('vwAddTo', { x: esc(g.name) })}">${icon('plus')}</button></span>` : ''}</div>
        <div class="vw-tl-lane" style="min-height:${h}px" data-group="${g.id}" role="list" aria-label="${esc(g.name)}">
        ${sched.map(x => {
          const s = Math.max(0, x.s), w = (Math.min(days - 1, x.e) - s + 1) * px - 4;
          const lb = x.c.labels.map(GW.labelById).filter(Boolean)[0];
          const m = x.c.members.map(GW.member).filter(Boolean)[0];
          return `<button type="button" role="listitem" class="vw-tl-bar${x.c.done ? ' is-done' : ''}${w < 48 ? ' tiny' : ''}" data-bar="${x.c.id}" style="inset-inline-start:${s * px + 2}px;width:${w}px;top:${8 + x.lane * 40}px;${lb && lb.color ? `--stripe:var(--acc-${lb.color.replace(/-(light|dark)$/, '')}-2)` : ''}" title="${esc(x.c.name)} · ${GW.fmtDate(H.due(x.c))}"><span class="stripe" aria-hidden="true"></span>${x.c.done ? icon('checkCircle') : ''}<span class="nm" dir="auto">${esc(x.c.name)}</span>${m ? GW.avatar(m) : ''}</button>`;
        }).join('')}</div></div>`;
    });
    const mid = H.addDays(from, Math.max(0, H.dayDiff(from, GW.NOW) - 2));
    host.innerHTML = `<div class="vw-bar">
        <button class="vw-ob big" type="button" data-x="mpick" aria-haspopup="dialog" aria-expanded="false" style="margin-inline-end:15px"><span data-x="mlabel">${H.monYear(mid.getFullYear(), mid.getMonth())}</span>${icon('chevDown')}</button>
        ${H.navBtns()}<span class="vsep" aria-hidden="true"></span>
        <button class="vw-ob wide" type="button" data-x="zoom" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('vwZoom')}: ${t(ZOOM_LABEL[TL.zoom])}">${t(ZOOM_LABEL[TL.zoom])}${icon('chevDown')}</button>
        <button class="vw-ob wide" type="button" data-x="group" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('vwGroupBy')}: ${t(GROUP_LABEL[TL.group])}">${t(GROUP_LABEL[TL.group])}${icon('chevDown')}</button>
        <span class="grow"></span>${H.closeBtn()}</div>
      <div class="vw-tl" tabindex="0" aria-label="${t('viewTimeline')}"><div class="vw-tl-in" style="--tl-w:${W}px">
        <div class="vw-tl-cols" aria-hidden="true">${cols}</div>
        <div class="vw-tl-hrow"><div class="vw-tl-corner"></div><div class="vw-tl-head">${head}</div></div>
        ${body}<div class="vw-tl-row fill" aria-hidden="true"><div class="vw-tl-g"></div></div></div></div>
      <button class="vw-fab" type="button" data-x="add" aria-haspopup="dialog" aria-expanded="false">${icon('plus')}<span>${t('vwAdd')}</span></button>`;
    const sc = host.querySelector('.vw-tl');
    const toX = x => rtl ? -x : x;
    if (keepX != null) sc.scrollLeft = keepX;
    else { const ti = H.dayDiff(from, GW.NOW); sc.scrollLeft = toX(Math.max(0, (ti - (px >= 100 ? 2 : px >= 30 ? 7 : 30)) * px)); }
    sc.scrollTop = keepY; TL.scrollTo = null;
    const lab = host.querySelector('[data-x="mlabel"]');
    sc.addEventListener('scroll', () => { const d = H.addDays(from, Math.floor(Math.abs(sc.scrollLeft) / px) + 1); lab.textContent = H.monYear(d.getFullYear(), d.getMonth()); }, { passive: true });
    bindTimeline(host, { from, px, days, groups, sc, toX });
  };
  function bindTimeline(host, g) {
    const $ = s => host.querySelector(s);
    const step = { day: 7, week: 7, month: 30, quarter: 91, year: 365 }[TL.zoom] * g.px;
    $('[data-x="prev"]').onclick = () => g.sc.scrollBy({ left: g.toX(-step), behavior: 'smooth' });
    $('[data-x="next"]').onclick = () => g.sc.scrollBy({ left: g.toX(step), behavior: 'smooth' });
    $('[data-x="today"]').onclick = () => { TL.scrollTo = 'today'; V.render(); };
    const mp = $('[data-x="mpick"]');
    mp.onclick = () => { const d = H.addDays(g.from, Math.floor(Math.abs(g.sc.scrollLeft) / g.px) + 1); Pop.open(mp, V.monthPicker(d.getFullYear(), d.getMonth(), (y, m) => { const i = H.dayDiff(g.from, new Date(y, m, 1)); g.sc.scrollTo({ left: g.toX(Math.max(0, i * g.px)), behavior: 'smooth' }); })); };
    const zb = $('[data-x="zoom"]');
    zb.onclick = () => Pop.open(zb, V.menu(t('vwZoom'), Object.keys(ZOOM).map(k => [k, t(ZOOM_LABEL[k])]), TL.zoom, v => { TL.zoom = v; TL.scrollTo = 'today'; V.render(); }), { width: 200 });
    const gb = $('[data-x="group"]');
    gb.onclick = () => Pop.open(gb, V.menu(t('vwGroupBy'), Object.keys(GROUP_LABEL).map(k => [k, t(GROUP_LABEL[k])]), TL.group, v => { TL.group = v; V.render(); }), { width: 200 });
    const fab = $('[data-x="add"]');
    fab.onclick = () => Pop.open(fab, V.addMenu(), { below: false });
    host.querySelectorAll('[data-ns]').forEach(b => b.onclick = () => {
      const grp = g.groups.find(x => x.id === b.dataset.ns); const items = grp.items.filter(x => !x.c.due);
      Pop.open(b, { title: t('vwNotScheduledH'), render: () => `<p class="pop-note small">${t('vwNotScheduledP')}</p>${items.map(x => `<a class="mi" href="${H.cardHref(x.c.id)}">${icon('card')}<span class="od-fill od-truncate" dir="auto">${esc(x.c.name)}</span></a>`).join('')}` });
    });
    host.querySelectorAll('[data-gadd]').forEach(b => b.onclick = () => { const grp = g.groups.find(x => x.id === b.dataset.gadd); Pop.open(b, V.addCardPanel({ list: grp.list, date: GW.NOW })); });
    /* drag a bar: left/right moves its dates by whole days; into another list's row moves the card (grouped by list) */
    host.querySelectorAll('[data-bar]').forEach(bar => bar.addEventListener('pointerdown', e => {
      if (e.button !== 0) return; e.preventDefault();
      const id = bar.dataset.bar; const sx = e.clientX; let dd = 0, lane = null, moved = false;
      const tip = document.createElement('div'); tip.className = 'vw-tl-tip';
      const base = bar.style.insetInlineStart; const baseX = parseFloat(base);
      const move = ev => {
        const dx = (ev.clientX - sx) * (H.isRTL() ? -1 : 1);
        if (!moved && Math.abs(dx) < 4 && Math.abs(ev.clientY - e.clientY) < 4) return;
        if (!moved) { moved = true; bar.classList.add('is-moving'); document.body.appendChild(tip); document.body.classList.add('vw-dragging'); }
        dd = Math.round(dx / g.px); bar.style.insetInlineStart = (baseX + dd * g.px) + 'px';
        const f = GW.Board.findCard(id); const nd = H.addDays(H.due(f.card), dd);
        tip.textContent = GW.fmtDate(nd); tip.style.left = (ev.clientX + 12) + 'px'; tip.style.top = (ev.clientY + 16) + 'px';
        if (TL.group === 'list') {
          const el = document.elementsFromPoint(ev.clientX, ev.clientY).find(x => x.classList && x.classList.contains('vw-tl-lane'));
          if (el !== lane) { lane && lane.classList.remove('is-drop'); lane = el; if (lane && lane !== bar.parentNode) lane.classList.add('is-drop'); }
        }
      };
      const up = () => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
        tip.remove(); document.body.classList.remove('vw-dragging'); lane && lane.classList.remove('is-drop');
        if (!moved) { location.href = H.cardHref(id); return; }
        const f = GW.Board.findCard(id); const c = f.card; let changed = false;
        if (dd) { const nd = H.addDays(H.due(c), dd); c.due = { at: H.local(nd), done: c.due.done }; if (c.start) c.start = H.local(H.addDays(new Date(c.start), dd)); changed = true; GW.flag(t('vwMoved', { x: GW.fmtDate(nd) })); }
        if (lane && lane !== bar.parentNode && TL.group === 'list') { H.moveCard(c, lane.dataset.group); changed = true; if (!dd) GW.flag(t('cardMoved', { x: H.listOf(lane.dataset.group).name })); }
        TL.scrollTo = null; if (changed) V.render(); else bar.style.insetInlineStart = base;
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    }));
    /* keyboard (Enter / Space) on a bar opens the card, like a mouse click; pointer clicks are handled above */
    host.querySelectorAll('[data-bar]').forEach(bar => bar.addEventListener('click', e => { if (e.detail === 0) location.href = H.cardHref(bar.dataset.bar); }));
  }
})();
