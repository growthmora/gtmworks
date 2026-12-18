/* gtmworks · round 5 · the Plan board's other views (PLAN-BOARD-OPTIONS.md §3): Table, Calendar, Timeline, Dashboard and
   Map, and the switcher (saved per person, Map only with its Power-Up, arrow keys, Home, End). Each view reads and
   changes the same cards: moving a due date in Calendar moves it on the board too. */
(function () {
  const GW = window.GW, A = GW.acts, S = GW.screens, esc = GW.esc, icon = GW.icon, U = GW.u, BI = GW.boardInfo;
  const V = app => (app.mem.vw = app.mem.vw || { sort: 'board', cal: 'month', month: '2026-12', tl: 'week', tlGroup: 'list', tlFrom: '2026-12-10', more: {}, tiles: null, zoom: 2, pan: [0, 0], layer: 'street' });
  const VIEWS = [['board', 'Board', 'kanban'], ['table', 'Table', 'table'], ['calendar', 'Calendar', 'calendar'], ['timeline', 'Timeline', 'timeline'], ['dashboard', 'Dashboard', 'numbers'], ['map', 'Map', 'pinmap']];
  const key = () => 'gw-view-' + GW.me;
  GW.viewOf = () => { let v = 'board'; try { v = localStorage.getItem(key()) || 'board'; } catch (e) { /* memory */ } if (v === 'map' && !GW.powerups.map) v = 'board'; const w = GW._view || v; return VIEWS.some(x => x[0] === w) ? w : 'board'; }; /* round 9: only a view that exists */
  const setView = (app, v) => { GW._view = v; try { localStorage.setItem(key(), v); } catch (e) { /* memory */ } app.closePop(false); app.s.card = null; app.render(); };

  /* ── dates: the board stores "Dec 19"; views work in ISO ── */
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const iso = d => { const m = /(\w{3}) (\d+)/.exec(d || ''); return m ? `${m[1] === 'Jan' ? 2027 : 2026}-${String(MON.indexOf(m[1]) + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}` : null; };
  const short = s => { const d = new Date(s + 'T12:00'); return `${MON[d.getMonth()]} ${d.getDate()}`; };
  const add = (s, n) => { const d = new Date(s + 'T12:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const diff = (a, b) => Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / 864e5);
  const TODAY = '2026-12-17';
  const allIds = () => GW.lists.flatMap(l => l.cards).filter(id => GW.cards[id] && !GW.cards[id].sep && !GW.cards[id].link);
  /* every view shows what the board filter shows (?filter= in the address) */
  const cardIds = () => { const f = GW.app && GW.app.s.filter; return f && GW.cardMatches ? allIds().filter(id => GW.cardMatches(GW.cards[id], f)) : allIds(); };
  GW.viewIds = { all: allIds, shown: cardIds };
  const listOf = id => GW.lists.find(l => l.cards.includes(id));
  const dueOf = id => { const d = (GW.cardDetail[id] || {}).dates; return (d && d.due) || iso(GW.cards[id].due && GW.cards[id].due.d); };
  const startOf = id => { const d = (GW.cardDetail[id] || {}).dates; const due = dueOf(id); return (d && d.start) || (GW.cards[id].start) || (due ? add(due, -3) : null); };
  const setDates = (id, due, start) => { const c = GW.cards[id]; const st = c.done ? 'done' : due < TODAY ? 'over' : diff(TODAY, due) <= 2 ? 'soon' : 'later'; c.due = { d: short(due), s: st }; if (start) c.start = start; const d = GW.cardDetail[id]; if (d && d.dates) { d.dates.due = due; if (start) d.dates.start = start; } };
  const name = id => esc(GW.cards[id].t);
  GW.viewDates = { dueOf: id => dueOf(id), startOf: id => startOf(id), setDates: (id, due, start) => setDates(id, due, start), add: (d, n) => add(d, n), short: d => short(d), TODAY };

  /* ── switcher ── */
  GW.pops.views = app => { const cur = GW.viewOf();
    return { label: 'Views', html: `<div class="pop-body" data-views><div class="menu-label">Views of this board</div>${VIEWS.map(([k, n, i]) => { const off = k === 'map' && !GW.powerups.map; return `<button class="mi m-press" role="menuitemradio" aria-checked="${cur === k}" data-act="${off ? 'openPowerUps' : 'vwSet'}" data-arg="${off ? 'gtmworks' : k}">${icon(i, 16)}<span class="mi-label">${n}</span>${off ? '<span class="mi-hint">Needs the Map Power-Up</span>' : cur === k ? '<span class="mi-hint">Yours</span>' : ''}</button>`; }).join('')}
      <div class="menu-sep"></div><div class="menu-label">Workspace views</div>${GW.mi({ n: 'Table across boards', i: 'table', act: 'acOpen', arg: 'views|table' })}${GW.mi({ n: 'Calendar across boards', i: 'calendar', act: 'acOpen', arg: 'views|calendar' })}<p class="muted t-12" style="padding:4px 8px">Your view is saved for you; others keep theirs.</p></div>`,
      onOpen(el) { el.addEventListener('keydown', e => { const r = [...el.querySelectorAll('[role="menuitemradio"]')], i = r.indexOf(document.activeElement); if (i < 0) return; let n = null; if (e.key === 'ArrowDown' || e.key === 'ArrowRight') n = (i + 1) % r.length; if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') n = (i - 1 + r.length) % r.length; if (e.key === 'Home') n = 0; if (e.key === 'End') n = r.length - 1; if (n != null) { e.preventDefault(); r[n].focus(); } }); } };
  };
  const baseHead = S.plan.head, baseBody = S.plan.body, baseAfter = S.plan.after;
  S.plan.head = app => { const v = GW.viewOf(), x = VIEWS.find(y => y[0] === v) || VIEWS[0]; return baseHead(app).replace(`${icon('kanban')}<span>Board</span>`, `${icon(x[2])}<span>${x[1]}</span>`); };
  S.plan.body = app => { const v = GW.viewOf(); if (v === 'board') return baseBody(app); return `<div class="board-wrap vw-wrap" data-board-wrap><div class="vw vw-is-${v}" data-view="${v}">${R[v](app)}</div>${app.s.card ? GW.card.peek(app) : ''}</div>`; };
  S.plan.after = (app, partial) => { if (GW.viewOf() !== 'board') bind[GW.viewOf()] && bind[GW.viewOf()](app); baseAfter && baseAfter(app, partial); };
  const R = {}, bind = {};

  /* ═════ Table ═════ */
  R.table = app => { const s = V(app); let ids = cardIds(); if (s.sort !== 'board') ids = ids.slice().sort((a, b) => (s.sort === 'az' ? 1 : -1) * GW.cards[a].t.localeCompare(GW.cards[b].t));
    const can = GW.can('editCards');
    return `<div class="vw-bar"><span class="semi">${ids.length} cards</span>${U.sel('vt-sort', 'Sort', [['board', 'Board order'], ['az', 'A–Z'], ['za', 'Z–A']], s.sort, 'vw.sort', false, true)}<span class="muted t-12 ph-hide-m">Drag a row, or Alt+↑/↓, to move it.</span></div>
      <div class="vw-tablewrap"><table class="vw-table"><thead><tr><th scope="col"><span class="sr-only">Move</span></th><th scope="col"><span class="sr-only">Complete</span></th><th scope="col">Card</th><th scope="col">List</th><th scope="col">Labels</th><th scope="col">Members</th><th scope="col">Due</th><th scope="col">Custom Fields</th></tr></thead><tbody>
      ${ids.map(id => { const c = GW.cards[id], l = listOf(id); return `<tr data-row="${id}"${can && s.sort === 'board' ? ' draggable="true"' : ''} tabindex="-1"><td><button class="btn btn-icon btn-sm vw-grip m-press" aria-label="Move ${name(id)} (Alt+↑ or ↓)" data-grip="${id}"${can && s.sort === 'board' ? '' : ' disabled'}>${icon('grip', 14)}</button></td>
        <td><input type="checkbox" class="check round" aria-label="Complete" data-act="toggleDone" data-arg="${id}"${c.done ? ' checked' : ''}${can ? '' : ' disabled'}></td>
        <td><button class="linkbtn vw-name" data-act="openCard" data-arg="${id}" dir="auto">${name(id)}</button></td>
        <td><label class="sr-only" for="vl-${id}">List of ${name(id)}</label><select class="input input-sm vw-list" id="vl-${id}" data-vw-list="${id}"${can ? '' : ' disabled'}>${GW.lists.map(x => `<option value="${x.id}"${x === l ? ' selected' : ''}>${esc(x.n)}</option>`).join('')}</select></td>
        <td><button class="vw-cell m-press" data-act="vwPop" data-arg="labels|${id}" aria-label="Labels of ${name(id)}">${(c.l || []).map(x => GW.label(x)).filter(Boolean).map(L => GW.lblChip(L, ' is-named')).join('') || '<span class="muted">—</span>'}</button></td>
        <td><button class="vw-cell m-press" data-act="vwPop" data-arg="members|${id}" aria-label="Members of ${name(id)}">${(c.m || []).map(m => GW.av(m, 20)).join('') || '<span class="muted">—</span>'}</button></td>
        <td><button class="vw-cell m-press" data-act="vwPop" data-arg="dates|${id}" aria-label="Dates of ${name(id)}">${c.due ? `<span class="badge${c.due.s === 'over' ? ' is-over' : ''}">${esc(c.due.d)}</span>` : '<span class="muted">—</span>'}</button></td>
        <td class="t-12 ink2">${(c.cf || []).map(f => `${esc(f.n)}: ${esc(f.v)}`).join(' · ') || '<span class="muted">—</span>'}</td></tr>`; }).join('') || `<tr><td colspan="8"><p class="muted">No cards yet. Add one with + Add.</p></td></tr>`}</tbody></table></div>
      ${can ? `<div class="vw-fab"><button class="btn btn-solid m-press" data-act="pop" data-arg="vwAdd" aria-haspopup="menu">${icon('plus')}Add</button></div>` : ''}`; };
  GW.pops.vwAdd = () => ({ label: 'Add', align: 'end', html: `<div class="pop-body">${GW.mi({ n: 'Card', i: 'checksq', act: 'vwAddCard' })}${GW.mi({ n: 'List', i: 'kanban', act: 'vwAddList' })}</div>` });
  bind.table = app => {
    const tb = app.root.querySelector('.vw-table tbody'); if (!tb) return;
    tb.querySelectorAll('[data-vw-list]').forEach(sel => sel.addEventListener('change', () => { const id = sel.dataset.vwList, from = listOf(id), to = GW.lists.find(l => l.id === sel.value); from.cards.splice(from.cards.indexOf(id), 1); to.cards.push(id); app.update('body'); app.toast(`Moved to ${to.n}.`, () => { to.cards.splice(to.cards.indexOf(id), 1); from.cards.push(id); app.update('body'); }); }));
    const move = (id, d) => { const l = listOf(id), i = l.cards.indexOf(id); let j = i + d; if (j < 0 || j >= l.cards.length) { const li = GW.lists.indexOf(l), nl = GW.lists[li + d]; if (!nl) return; l.cards.splice(i, 1); d > 0 ? nl.cards.unshift(id) : nl.cards.push(id); } else { l.cards.splice(i, 1); l.cards.splice(j, 0, id); } app.update('body'); const r = app.root.querySelector(`[data-grip="${id}"]`); r && r.focus(); };
    tb.addEventListener('keydown', e => { const g = e.target.closest('[data-grip]'); if (!g || !e.altKey || !['ArrowUp', 'ArrowDown'].includes(e.key)) return; e.preventDefault(); move(g.dataset.grip, e.key === 'ArrowUp' ? -1 : 1); });
    let drag = null;
    tb.addEventListener('dragstart', e => { const r = e.target.closest('tr[data-row]'); if (!r) return; drag = r.dataset.row; e.dataTransfer.effectAllowed = 'move'; r.classList.add('is-drag'); });
    tb.addEventListener('dragover', e => { if (!drag) return; e.preventDefault(); tb.querySelectorAll('.is-drop').forEach(x => x.classList.remove('is-drop')); const r = e.target.closest('tr[data-row]'); r && r.classList.add('is-drop'); });
    tb.addEventListener('drop', e => { e.preventDefault(); const r = e.target.closest('tr[data-row]'); if (!drag || !r || r.dataset.row === drag) { drag = null; app.update('body'); return; } const to = listOf(r.dataset.row), from = listOf(drag); from.cards.splice(from.cards.indexOf(drag), 1); to.cards.splice(to.cards.indexOf(r.dataset.row), 0, drag); drag = null; app.update('body'); app.toast(`Moved to ${to.n}.`); });
    tb.addEventListener('dragend', () => { drag = null; tb.querySelectorAll('.is-drag,.is-drop').forEach(x => x.classList.remove('is-drag', 'is-drop')); });
  };

  /* ═════ Calendar ═════ */
  R.calendar = app => { const s = V(app), [y, m] = s.month.split('-').map(Number), first = new Date(y, m - 1, 1), start = add(`${y}-${String(m).padStart(2, '0')}-01`, -((first.getDay() + 6) % 7));
    const week = s.cal === 'week', days = week ? 7 : 42, from = week ? (s.weekFrom || add(TODAY, -((new Date(TODAY + 'T12:00').getDay() + 6) % 7))) : start;
    const on = {}; cardIds().forEach(id => { const d = dueOf(id); if (d) (on[d] = on[d] || []).push(['card', id]); });
    Object.keys(GW.cardDetail).forEach(id => ((GW.cardDetail[id] || {}).checklists || []).forEach(cl => (cl.items || []).forEach((it, i) => { if (it.due) (on[it.due] = on[it.due] || []).push(['item', id, it.t || it.n || 'Checklist item', i]); })));
    const shown = Array.from({ length: days }, (_, i) => add(from, i)), any = shown.some(d => on[d]), can = GW.can('editCards');
    return `<div class="vw-bar">${U.seg('Show', [['month', 'Month'], ['week', 'Week']], s.cal, 'vw.cal')}<button class="btn btn-icon m-press" data-act="vwStep" data-arg="-1" aria-label="Previous">${icon('chevl')}</button><button class="btn m-press" data-act="vwToday">Today</button><button class="btn btn-icon m-press" data-act="vwStep" data-arg="1" aria-label="Next">${icon('chevr')}</button>
      <label class="sr-only" for="vw-mon">Month</label><input class="input input-sm vw-month" type="month" id="vw-mon" value="${s.month}" data-set="vw.month">${week ? `<span class="semi">${short(from)} – ${short(add(from, 6))}</span>` : ''}<span class="grow"></span><button class="btn m-press" data-act="openBoardPanel" data-arg="calendar">${icon('calendar', 14)}<span class="ph-label">Sync to personal calendar</span></button></div>
      ${any ? '' : `<p class="muted t-12">No cards are due ${week ? 'this week' : 'this month'}. Give a card a due date, or press + Add on a day.</p>`}
      <div class="vw-cal${week ? ' is-week' : ''}" role="grid" aria-label="Calendar"><div class="vw-cal-h" role="row">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => `<span role="columnheader">${d}</span>`).join('')}</div>
      <div class="vw-cal-b">${shown.map(d => { const L = on[d] || [], more = s.more[d], cut = more ? L : L.slice(0, 3), out = !week && d.slice(0, 7) !== s.month;
        return `<div class="vw-day${d === TODAY ? ' is-today' : ''}${out ? ' is-out' : ''}" role="gridcell" data-day="${d}"><div class="vw-day-h"><span>${Number(d.slice(8))}</span>${can ? `<button class="btn btn-icon btn-sm m-press vw-add" data-act="vwDayAdd" data-arg="${d}" aria-label="Add a card due ${short(d)}">${icon('plus', 12)}</button>` : ''}</div>
          ${s.adding === d ? `<input class="input input-sm" placeholder="Card name, then Enter" data-vw-new="${d}" aria-label="New card due ${short(d)}">` : ''}
          ${cut.map(x => x[0] === 'card' ? `<button class="vw-chip m-press${GW.cards[x[1]].done ? ' is-done' : ''}" draggable="${can}" data-chip="${x[1]}" data-act="openCard" data-arg="${x[1]}" title="${name(x[1])} · Alt+arrows move the due date" dir="auto">${name(x[1])}</button>` : `<span class="vw-chip is-item" title="Checklist item on ${name(x[1])}">${icon('checksq', 12)} ${esc(x[2])}</span>`).join('')}
          ${L.length > 3 ? `<button class="linkbtn t-12" data-act="vwMore" data-arg="${d}">${more ? 'Show fewer' : `${L.length - 3} more`}</button>` : ''}</div>`; }).join('')}</div></div>`; };
  bind.calendar = app => {
    const box = app.root.querySelector('.vw-cal'); if (!box) return; const can = GW.can('editCards');
    const moveDue = (id, n) => { const due = dueOf(id); if (!due) return; const st = startOf(id); setDates(id, add(due, n), st ? add(st, n) : null); app.update('body'); const c = app.root.querySelector(`[data-chip="${id}"]`); c && c.focus(); app.toast(`Due ${short(add(due, n))}; the start moved by the same ${Math.abs(n)} day${Math.abs(n) === 1 ? '' : 's'}.`, () => { setDates(id, due, st); app.update('body'); }); };
    box.addEventListener('keydown', e => { const c = e.target.closest('[data-chip]'); if (!c || !e.altKey || !can) return; const n = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]; if (!n) return; e.preventDefault(); moveDue(c.dataset.chip, n); });
    let drag = null;
    box.addEventListener('dragstart', e => { const c = e.target.closest('[data-chip]'); if (!c) return; drag = c.dataset.chip; e.dataTransfer.effectAllowed = 'move'; });
    box.addEventListener('dragover', e => { if (!drag) return; e.preventDefault(); box.querySelectorAll('.is-drop').forEach(x => x.classList.remove('is-drop')); const d = e.target.closest('[data-day]'); d && d.classList.add('is-drop'); });
    box.addEventListener('drop', e => { e.preventDefault(); const d = e.target.closest('[data-day]'); if (drag && d) moveDue(drag, diff(dueOf(drag), d.dataset.day)); drag = null; });
    const ni = box.querySelector('[data-vw-new]'); if (ni) { ni.focus(); ni.addEventListener('keydown', e => { if (e.key === 'Escape') { V(app).adding = null; app.update('body'); } if (e.key !== 'Enter' || !ni.value.trim()) return; const id = 'k' + Date.now().toString(36); GW.cards[id] = { t: ni.value.trim(), l: [] }; GW.lists[0].cards.push(id); if (GW.card && GW.card.d) GW.card.d(id); setDates(id, ni.dataset.vwNew); V(app).adding = null; app.update('body'); app.toast(`Added to ${GW.lists[0].n}, due ${short(ni.dataset.vwNew)} at noon.`); }); }
  };

  /* ═════ Timeline ═════ */
  const SCALE = { day: 7, week: 21, month: 42, quarter: 91, year: 365 };
  R.timeline = app => { const s = V(app), n = SCALE[s.tl], from = s.tlFrom, to = add(from, n - 1), can = GW.can('editCards');
    const groups = s.tlGroup === 'list' ? GW.lists.map(l => [l.n, l.cards.filter(id => cardIds().includes(id))]) : s.tlGroup === 'members' ? [...Object.keys(GW.people).map(p => [GW.people[p].n, cardIds().filter(id => (GW.cards[id].m || []).includes(p))]), ['No members', cardIds().filter(id => !(GW.cards[id].m || []).length)]] : s.tlGroup === 'labels' ? [...GW.labels.map(L => [L.n || 'No name', cardIds().filter(id => (GW.cards[id].l || []).includes(L.id))]), ['No labels', cardIds().filter(id => !(GW.cards[id].l || []).length)]] : [['Every card', cardIds()]];
    const ticks = s.tl === 'year' ? Array.from({ length: 12 }, (_, i) => [i * (n / 12), MON[(new Date(from + 'T12:00').getMonth() + i) % 12]]) : s.tl === 'quarter' ? Array.from({ length: 13 }, (_, i) => [i * 7, short(add(from, i * 7))]) : Array.from({ length: n }, (_, i) => [i, s.tl === 'month' ? (i % 7 === 0 ? short(add(from, i)) : '') : short(add(from, i))]);
    const tdx = diff(from, TODAY);
    return `<div class="vw-bar">${U.seg('Scale', [['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['quarter', 'Quarter'], ['year', 'Year']], s.tl, 'vw.tl')}${U.sel('tl-g', 'Group by', [['list', 'List'], ['members', 'Members'], ['labels', 'Labels'], ['none', 'None']], s.tlGroup, 'vw.tlGroup', false, true)}<button class="btn btn-icon m-press" data-act="vwTlStep" data-arg="-1" aria-label="Earlier">${icon('chevl')}</button><button class="btn m-press" data-act="vwTlToday">Today</button><button class="btn btn-icon m-press" data-act="vwTlStep" data-arg="1" aria-label="Later">${icon('chevr')}</button><span class="semi">${short(from)} to ${short(to)}</span>${can ? `<span class="grow"></span><button class="btn m-press r7-tladd" data-act="vwTlNew" aria-label="Add a card with its dates">${icon('plus', 14)}<span class="r7-lbl">Add a card with its dates</span></button>` : ''}</div>
      ${s.tlNew ? `<div class="ag-setup vw-tlnew"><div class="od-row ag-wrap">${U.field('tn-n', 'Card name', '', 'vwn.n')}${U.field('tn-s', 'Start', from, 'vwn.s', { type: 'date' })}${U.field('tn-d', 'Due', add(from, 3), 'vwn.d', { type: 'date' })}${U.sel('tn-l', 'List', GW.lists.map(l => [l.id, l.n]), GW.lists[0].id, 'vwn.l')}</div><div class="od-row"><button class="btn btn-solid m-press" data-act="vwTlAdd">Add card</button><button class="btn m-press" data-act="vwTlNew">Cancel</button></div></div>` : ''}
      <div class="vw-tl" style="--days:${n}"><div class="vw-tl-head"><span class="vw-tl-g"></span><div class="vw-tl-axis">${(() => { const T = ticks.filter(t => t[1]), ti = s.tl === 'year' ? -9 : T.findIndex(t => Math.floor(t[0]) === tdx); return T.map(([x, t], i) => `<span class="${i % 2 ? 'is-odd' : ''}${i === ti ? ' is-today' : ''}${Math.abs(i - ti) === 1 ? ' is-near' : ''}" style="left:${x / n * 100}%">${esc(t)}</span>`).join(''); })()}</div></div>
      ${groups.map(([g, ids]) => { const sched = ids.filter(id => dueOf(id)), un = ids.filter(id => !dueOf(id));
        return `<section class="vw-tl-grp"><h3 class="vw-tl-g semi t-12">${esc(g)} <span class="muted">${ids.length}</span></h3><div class="vw-tl-rows">${tdx >= 0 && tdx < n ? `<i class="vw-tl-today" style="left:${(tdx + .5) / n * 100}%" aria-hidden="true"></i>` : ''}${sched.map(id => { const a = diff(from, startOf(id)), b = diff(from, dueOf(id)) + 1, l = Math.max(0, a), r = Math.min(n, b); if (r <= 0 || l >= n) return ''; const c = GW.cards[id];
          return `<div class="vw-tl-row"><div class="vw-bar-t${c.done ? ' is-done' : ''}${a < 0 ? ' is-clamped' : ''}${b > n ? ' is-cut' : ''}" style="left:${l / n * 100}%;width:${Math.max(1, r - l) / n * 100}%" data-tl="${id}" tabindex="0" aria-label="${name(id)}, ${short(startOf(id))} to ${short(dueOf(id))}. Alt+arrows move it.">${a < 0 ? `<span class="vw-tl-before" title="Starts ${short(startOf(id))}, before this window">${icon('chevl', 12)}</span>` : '<span class="vw-h is-s" data-edge="s" aria-hidden="true"></span>'}<input type="checkbox" class="check round" aria-label="Complete" data-act="toggleDone" data-arg="${id}"${c.done ? ' checked' : ''}${can ? '' : ' disabled'}><button class="linkbtn vw-tl-name" data-act="openCard" data-arg="${id}" dir="auto">${name(id)}</button><span class="vw-h is-e" data-edge="e" aria-hidden="true"></span></div></div>`; }).join('') || (un.length ? '' : '<p class="muted t-12 vw-tl-empty">No cards in this group.</p>')}
          ${un.length ? `<details class="vw-unsched"><summary class="t-12">${icon('folder', 12)} Not scheduled · ${un.length}</summary>${un.map(id => `<button class="linkbtn t-12" data-act="openCard" data-arg="${id}" dir="auto">${name(id)}</button>`).join('')}</details>` : ''}</div></section>`; }).join('')}</div>`; };
  bind.timeline = app => {
    const box = app.root.querySelector('.vw-tl'); if (!box || !GW.can('editCards')) return; const s = V(app), n = SCALE[s.tl];
    const shift = (id, ds, de) => { const st = startOf(id), du = dueOf(id); let a = add(st, ds), b = add(du, de); if (a > b) a = b; setDates(id, b, a); };
    box.addEventListener('keydown', e => { const b = e.target.closest('[data-tl]'); if (!b || !e.altKey) return; const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!d) return; e.preventDefault(); shift(b.dataset.tl, d, d); app.update('body'); const x = app.root.querySelector(`[data-tl="${b.dataset.tl}"]`); x && x.focus(); });
    box.addEventListener('pointerdown', e => { const bar = e.target.closest('[data-tl]'); if (!bar || e.target.closest('input,button')) return; const id = bar.dataset.tl, edge = e.target.dataset.edge, w = box.querySelector('.vw-tl-rows').getBoundingClientRect().width / n, x0 = e.clientX, st0 = startOf(id), du0 = dueOf(id); let moved = 0; bar.setPointerCapture(e.pointerId); bar.classList.add('is-drag');
      const mv = ev => { moved = Math.round((ev.clientX - x0) / w); bar.style.transform = edge ? '' : `translateX(${moved * w}px)`; if (edge === 'e') bar.style.width = `calc(${bar.style.width} + 0px)`; };
      const up = () => { bar.removeEventListener('pointermove', mv); bar.removeEventListener('pointerup', up); if (moved) { setDates(id, du0, st0); shift(id, edge === 'e' ? 0 : moved, edge === 's' ? 0 : moved); app.toast(edge ? `${edge === 's' ? 'Start' : 'Due'} is now ${short(edge === 's' ? startOf(id) : dueOf(id))}.` : `Moved ${Math.abs(moved)} day${Math.abs(moved) === 1 ? '' : 's'}: ${short(startOf(id))} to ${short(dueOf(id))}.`, () => { setDates(id, du0, st0); app.update('body'); }); } app.update('body'); };
      bar.addEventListener('pointermove', mv); bar.addEventListener('pointerup', up); });
  };

  /* ═════ Dashboard ═════ */
  const GROUP = {
    list: ['List', id => listOf(id).n],
    due: ['Due date', id => { const c = GW.cards[id]; if (c.done) return 'Complete'; const d = dueOf(id); if (!d) return 'No due date'; if (d < TODAY) return 'Overdue'; return diff(TODAY, d) <= 2 ? 'Due soon' : 'Due later'; }],
    member: ['Member', id => { const m = GW.cards[id].m || []; return m.length ? GW.people[m[0]].n : 'Unassigned'; }],
    label: ['Label', id => { const l = (GW.cards[id].l || [])[0]; const L = l && GW.label(l); return L ? L.n || 'No name' : 'Other'; }]
  };
  const tilesOf = app => { const T = (V(app).tiles = V(app).tiles || [['bar', 'list'], ['pie', 'due'], ['bar', 'member'], ['bar', 'label']]); T.forEach(t => { if (t[0] === 'line') t[0] = 'bar'; }); return T; };
  /* round 7: categories are bars (a line would imply an order); pie steps come from the label palette */
  const STEPS = ['var(--lb-blue-3)', 'var(--lb-green-3)', 'var(--lb-yellow-3)', 'var(--lb-orange-3)', 'var(--lb-purple-3)', 'var(--lb-sky-3)', 'var(--lb-pink-3)', 'var(--lb-lime-3)', 'var(--lb-red-3)'];
  const chart = (type, rows, total) => { const max = Math.max(1, ...rows.map(r => r[1]));
    if (!rows.length) return '<p class="muted t-12">No cards to count yet.</p>';
    if (type === 'pie') { let acc = 0; const stops = rows.map((r, i) => { const a = acc / total * 100; acc += r[1]; return `${STEPS[i % STEPS.length]} ${a}% ${acc / total * 100}%`; }).join(','); return `<div class="vw-pie-wrap"><span class="vw-pie" style="background:conic-gradient(${stops})" role="img" aria-label="Pie chart"></span><ul class="vw-legend">${rows.map((r, i) => `<li><i style="background:${STEPS[i % STEPS.length]}"></i>${esc(r[0])} <b>${r[1]}</b></li>`).join('')}</ul></div>`; }
    if (type === 'line' && false) { const W = 280, H = 90, pts = rows.map((r, i) => [rows.length === 1 ? W / 2 : i * W / (rows.length - 1), H - r[1] / max * (H - 10) - 5]); return `<svg class="vw-line" viewBox="-40 0 ${W + 80} ${H + 20}" role="img" aria-label="Line chart"><polyline points="${pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="var(--agent-indigo)" stroke-width="2"/>${pts.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="var(--agent-indigo)"><title>${esc(rows[i][0])}: ${rows[i][1]}</title></circle><text x="${p[0]}" y="${H + 14}" text-anchor="middle">${esc(rows[i][0].length > 11 ? rows[i][0].slice(0, 10) + '…' : rows[i][0])}</text>`).join('')}</svg>`; }
    return rows.map(r => `<div class="st-bar" tabindex="0" title="${esc(r[0])}: ${r[1]}"><span class="st-bar-n">${esc(r[0])}</span><span class="st-bar-t"><span style="--p:${Math.round(r[1] / max * 100)}%"></span></span><span class="st-bar-v">${r[1]}</span></div>`).join(''); };
  R.dashboard = app => { const s = V(app), T = tilesOf(app), ids = cardIds(), can = GW.can('editCards');
    GW.dashTiles = T.length; /* round 8: one count line; with a filter on, the filter bar carries it (r6-views.js) */
    return `${GW.filterOn(app.s.filter) && app.root.offsetWidth > 720 ? '' : `<div class="vw-bar"><span class="semi">Showing ${ids.length} of ${allIds().length} cards · ${T.length} of 12 tiles</span></div>`}
      ${s.tileEdit != null ? `<div class="ag-setup vw-tileform"><div class="od-row ag-wrap">${U.seg('Chart', [['bar', 'Bar'], ['pie', 'Pie']], s.tf[0] === 'line' ? 'bar' : s.tf[0], 'vwt.0')}${U.sel('tf-g', 'Count cards per', Object.entries(GROUP).map(([k, v]) => [k, v[0]]), s.tf[1], 'vwt.1')}</div><div class="od-row"><button class="btn btn-solid m-press" data-act="vwTileSave">${s.tileEdit === -1 ? 'Add' : 'Save'}</button><button class="btn m-press" data-act="vwTileCancel">Cancel</button></div></div>` : ''}
      ${T.length ? `<div class="vw-tiles">${T.map(([type, g], i) => { const counts = {}; ids.forEach(id => { const k = GROUP[g][1](id); counts[k] = (counts[k] || 0) + 1; }); const rows = Object.entries(counts); return `<section class="vw-tile"><header class="od-row"><h3 class="semi t-13 grow">Cards per ${GROUP[g][0].toLowerCase()}</h3>${can ? `<button class="btn btn-sm m-press" data-act="vwTileEdit" data-arg="${i}">Edit</button><button class="btn btn-sm m-press btn-danger" data-act="vwTileDel" data-arg="${i}">Delete</button>` : ''}</header>${chart(type, rows, ids.length)}<details class="st-tableview"><summary class="t-12">See as a table</summary><table class="wtable st-table"><tbody>${rows.map(r => `<tr><td>${esc(r[0])}</td><td>${r[1]}</td></tr>`).join('')}</tbody></table></details></section>`; }).join('')}${can && T.length < 12 ? `<button class="vw-tile is-ghost m-press" data-act="vwTileNew">${icon('plus', 16)}<span>Add tile</span><span class="muted t-12">${12 - T.length} more fit</span></button>` : ''}</div>` : `<div class="ag-empty"><p>No tiles. Add one to count cards per list, due date, member or label.</p>${can ? `<button class="btn btn-solid m-press" data-act="vwTileNew">${icon('plus', 14)}Add tile</button>` : ''}</div>`}`; };

  /* ═════ Map ═════ */
  /* map positions live in their own store; GW.places is the card Location picker's list of searchable places */
  GW.cardPlaces = GW.cardPlaces || { k4: [52, 46, 'Zamalek, Cairo'], k14: [63, 58, 'Maadi, Cairo'] };
  const placeOf = id => { if (GW.cardPlaces[id]) return GW.cardPlaces[id]; const L = (GW.cardDetail[id] || {}).location; if (!L) return null; const x = L.x != null ? L.x : 50, y = L.y != null ? L.y : 50; return [x, y, L.n || L.a || 'A place']; };
  GW.placeOf = placeOf;
  R.map = app => { const s = V(app), on = cardIds().filter(id => placeOf(id)), off = cardIds().length - on.length, z = s.zoom, can = GW.can('editCards');
    return `<div class="vw-bar">${U.seg('Map style', [['street', 'Street'], ['satellite', 'Satellite']], s.layer, 'vw.layer')}<span class="muted t-12">${on.length} card${on.length === 1 ? '' : 's'} on the map · ${off} with no location</span><span class="grow"></span>${can ? `<button class="btn m-press" data-act="vwMapAdd">${icon('plus', 14)}Add card</button>` : ''}<button class="btn btn-icon m-press" data-act="vwFull" aria-pressed="${!!s.full}" aria-label="${s.full ? 'Leave full screen' : 'Full screen'}">${icon(s.full ? 'shrink' : 'expand')}</button></div>
      <div class="vw-map is-${s.layer}${s.full ? ' is-full' : ''}" tabindex="0" role="application" aria-label="Map. Arrow keys pan, plus and minus zoom. Press the map to add a card there." data-map>
        <div class="vw-map-in" style="transform:translate(${s.pan[0]}px,${s.pan[1]}px) scale(${[0.8, 1, 1.4, 2][z - 1] || 1})"><span class="vw-land" aria-hidden="true"></span>${on.map(id => { const P = placeOf(id); return `<button class="vw-pin m-press" style="left:${P[0]}%;top:${P[1]}%" data-act="openCard" data-arg="${id}" aria-label="${name(id)}, ${esc(P[2])}">${icon('pinmap', 14)}<span class="vw-pin-t" dir="auto">${name(id)}</span></button>`; }).join('')}${s.newAt ? `<span class="vw-pin is-new" style="left:${s.newAt[0]}%;top:${s.newAt[1]}%">${icon('pinmap', 14)}</span>` : ''}</div>
        <div class="vw-zoom"><button class="btn btn-icon m-press" data-act="vwZoom" data-arg="1" aria-label="Zoom in">${icon('plus')}</button><button class="btn btn-icon m-press" data-act="vwZoom" data-arg="-1" aria-label="Zoom out">${icon('minus')}</button></div>
        ${s.newAt ? `<div class="vw-mapform ag-setup" role="dialog" aria-label="New card here"><label class="field-label" for="mp-n">Card name</label><input class="input input-sm" id="mp-n" data-mp-n placeholder="Workshop at the Zamalek office">${U.sel('mp-l', 'List', GW.lists.map(l => [l.id, l.n]), GW.lists[0].id, 'vwn.ml')}<div class="od-row"><button class="btn btn-solid btn-sm m-press" data-act="vwMapGo">Add card here</button><button class="btn btn-sm m-press" data-act="vwMapCancel">Cancel</button></div></div>` : ''}
        <span class="vw-map-credit">Map data: the server’s own place search · no outside tiles</span></div>`; };
  bind.map = app => { const m = app.root.querySelector('[data-map]'); if (!m) return; const s = V(app);
    m.addEventListener('keydown', e => { if (e.target !== m) return; const d = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }[e.key]; if (d) { e.preventDefault(); s.pan = [s.pan[0] + d[0], s.pan[1] + d[1]]; app.update('body'); app.root.querySelector('[data-map]').focus(); } if (e.key === '+' || e.key === '=') A.vwZoom(app, { dataset: { arg: 1 } }); if (e.key === '-') A.vwZoom(app, { dataset: { arg: -1 } }); });
    m.addEventListener('wheel', e => { e.preventDefault(); A.vwZoom(app, { dataset: { arg: e.deltaY < 0 ? 1 : -1 } }); }, { passive: false });
    let p = null; m.addEventListener('pointerdown', e => { if (e.target.closest('button,input,select,.vw-mapform')) return; p = [e.clientX, e.clientY, s.pan.slice(), false]; m.setPointerCapture(e.pointerId); });
    m.addEventListener('pointermove', e => { if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; if (Math.abs(dx) + Math.abs(dy) > 4) { p[3] = true; m.querySelector('.vw-map-in').style.transform = `translate(${p[2][0] + dx}px,${p[2][1] + dy}px) scale(${[0.8, 1, 1.4, 2][s.zoom - 1]})`; } });
    m.addEventListener('pointerup', e => { if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; if (p[3]) { s.pan = [p[2][0] + dx, p[2][1] + dy]; } else if (GW.can('editCards')) { const r = m.querySelector('.vw-map-in').getBoundingClientRect(); s.newAt = [Math.round((e.clientX - r.left) / r.width * 100), Math.round((e.clientY - r.top) / r.height * 100)]; } p = null; app.update('body'); }); };

  /* ═════ state and actions ═════ */
  GW.r4on('vw', (app, k, v) => { const s = V(app); s[k] = v; if (k === 'month') s.weekFrom = null; app.update('body'); });
  GW.r4on('vwt', (app, k, v) => { V(app).tf[+k] = v; app.update('body'); });
  GW.r4on('vwn', (app, k, v) => { (V(app).nf = V(app).nf || {})[k] = v; });
  Object.assign(A, {
    vwSet(app, el) { setView(app, el.dataset.arg); app.toast(`${VIEWS.find(v => v[0] === el.dataset.arg)[1]} view. It stays yours next time.`); },
    vwPop(app, el) { const [k, id] = el.dataset.arg.split('|'); if (!GW.can('editCards')) { app.toast(GW.refusal('editCards')); return; } app.openPop(k, el, id); },
    vwAddCard(app) { app.closePop(false); const id = 'k' + Date.now().toString(36); GW.cards[id] = { t: 'New card', l: [] }; GW.lists[0].cards.unshift(id); app.update('body'); app.toast(`Added to ${GW.lists[0].n}. Open it to name it.`); },
    vwAddList(app) { app.closePop(false); GW.lists.push({ id: 'l' + Date.now().toString(36), n: 'New list', cards: [] }); app.update('body'); app.toast('List added at the end of the board.'); },
    vwStep(app, el) { const s = V(app), d = +el.dataset.arg; if (s.cal === 'week') { s.weekFrom = add(s.weekFrom || add(TODAY, -((new Date(TODAY + 'T12:00').getDay() + 6) % 7)), 7 * d); } else { const [y, m] = s.month.split('-').map(Number), n = new Date(y, m - 1 + d, 1); s.month = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`; } app.update('body'); },
    vwToday(app) { const s = V(app); s.month = TODAY.slice(0, 7); s.weekFrom = null; app.update('body'); },
    vwMore(app, el) { const s = V(app); s.more[el.dataset.arg] = !s.more[el.dataset.arg]; app.update('body'); },
    vwDayAdd(app, el) { V(app).adding = el.dataset.arg; app.update('body'); },
    vwTlStep(app, el) { const s = V(app); s.tlFrom = add(s.tlFrom, +el.dataset.arg * Math.max(7, Math.round(SCALE[s.tl] / 3))); app.update('body'); },
    vwTlToday(app) { V(app).tlFrom = add(TODAY, -3); app.update('body'); },
    vwTlNew(app) { V(app).tlNew = !V(app).tlNew; V(app).nf = {}; app.update('body'); },
    vwTlAdd(app) { const s = V(app), f = s.nf || {}, n = (f.n || document.getElementById('tn-n').value || '').trim(), st = f.s || document.getElementById('tn-s').value, du = f.d || document.getElementById('tn-d').value; if (!n) { const i = document.getElementById('tn-n'); i.setAttribute('aria-invalid', 'true'); i.focus(); return; } if (du < st) { app.toast('The due date comes before the start. Pick a later due date.'); return; } const id = 'k' + Date.now().toString(36); GW.cards[id] = { t: n, l: [] }; (GW.lists.find(l => l.id === (f.l || GW.lists[0].id)) || GW.lists[0]).cards.push(id); setDates(id, du, st); s.tlNew = false; app.update('body'); app.toast(`Added “${n}”: ${short(st)} to ${short(du)}.`); },
    vwTileNew(app) { const s = V(app); s.tileEdit = -1; s.tf = ['bar', 'list']; app.update('body'); },
    vwTileEdit(app, el) { const s = V(app); s.tileEdit = +el.dataset.arg; s.tf = tilesOf(app)[+el.dataset.arg].slice(); app.update('body'); },
    vwTileCancel(app) { V(app).tileEdit = null; app.update('body'); },
    vwTileSave(app) { const s = V(app), T = tilesOf(app); if (s.tileEdit === -1) { if (T.length >= 12) { app.toast('A dashboard holds up to 12 tiles.'); return; } T.push(s.tf); } else T[s.tileEdit] = s.tf; s.tileEdit = null; app.update('body'); },
    vwTileDel(app, el) { const T = tilesOf(app), i = +el.dataset.arg, t = T.splice(i, 1)[0]; app.update('body'); app.toast('Tile deleted.', () => { T.splice(i, 0, t); app.update('body'); }); },
    vwZoom(app, el) { const s = V(app); s.zoom = Math.max(1, Math.min(4, s.zoom + +el.dataset.arg)); app.update('body'); },
    vwFull(app) { V(app).full = !V(app).full; app.update('body'); },
    vwMapAdd(app) { V(app).newAt = [50, 50]; app.update('body'); setTimeout(() => { const i = app.root.querySelector('[data-mp-n]'); i && i.focus(); }, 30); },
    vwMapCancel(app) { V(app).newAt = null; app.update('body'); },
    vwMapGo(app) { const s = V(app), i = app.root.querySelector('[data-mp-n]'), n = i.value.trim(); if (!n) { i.setAttribute('aria-invalid', 'true'); i.focus(); return; } const id = 'k' + Date.now().toString(36), l = GW.lists.find(x => x.id === ((s.nf || {}).ml || GW.lists[0].id)) || GW.lists[0]; GW.cards[id] = { t: n, l: [], loc: true }; l.cards.push(id); GW.cardPlaces[id] = [s.newAt[0], s.newAt[1], 'Pinned on the map']; s.newAt = null; app.update('body'); app.toast(`Added “${n}” to ${l.n}, with its place.`); }
  });
  GW.iconPaths.minus = GW.iconPaths.minus || 'M5 12h14';
})();
