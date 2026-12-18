/* gtmworks · round 3 · Automation: rules, scheduled commands, due-date commands, card and board buttons,
   reports (also by email), suggestions, activity, app automations, feedback. Every rule reads as one sentence.
   The editor lives in automation-editor.js. Rules really run: a card moved into a list fires the rules that watch it. */
(function () {
  const GW = window.GW, esc = GW.esc, icon = GW.icon, A = GW.acts, H = GW.h;
  const AU = (GW.automation = {});
  const listName = id => (GW.lists.find(l => l.id === id) || GW.archive.lists.find(l => l.id === id) || { n: 'a list' }).n;
  const lbl = id => (GW.label(id) || { n: 'a label' }).n;
  const who = id => (GW.people[id] ? GW.people[id].n : (GW.agent(id) || {}).n || id);

  /* ── the board's automation, as data ── */
  AU.data = {
    rules: [
      { id: 'r1', kind: 'rule', on: true, by: 'omar', last: 'Dec 16, 6:02 PM', name: 'Review needs Mona', trigger: { t: 'card', ev: 'moved-into', list: 'l4', by: 'anyone' }, actions: [{ t: 'add-person', who: 'mona' }, { t: 'mention-agent', agent: 'lead', text: 'check the copy against the brief' }] },
      { id: 'r2', kind: 'rule', on: true, by: 'omar', last: 'Dec 10, 9:14 AM', name: 'Published is done', trigger: { t: 'card', ev: 'moved-into', list: 'l6', by: 'anyone' }, actions: [{ t: 'complete' }, { t: 'due-complete' }] },
      { id: 'r3', kind: 'rule', on: false, by: 'mona', last: 'Never', name: 'Ads label goes to Brief', trigger: { t: 'card', ev: 'label-added', label: 'ads', list: 'any', by: 'anyone' }, actions: [{ t: 'move', list: 'l2', pos: 'top' }] },
      { id: 'r4', kind: 'rule', on: true, by: 'omar', last: 'Nov 28, 2:10 PM', name: 'Webinar cards to Triage', stopped: 'The list “Webinars (Nov)” was archived, so this rule stopped. Edit it to pick another list.', trigger: { t: 'card', ev: 'added', list: 'z-list', by: 'anyone' }, actions: [{ t: 'add-label', label: 'launch' }] },
      { id: 's1', kind: 'scheduled', on: true, by: 'omar', last: 'Mon, Dec 14, 9:00 AM', name: 'Monday sort', trigger: { t: 'schedule', every: 'weekdays', days: ['Mon'], time: '09:00', list: 'l2' }, actions: [{ t: 'sort', key: 'due', dir: 'asc', key2: 'name', dir2: 'asc' }] },
      { id: 's2', kind: 'scheduled', on: true, by: 'omar', last: 'Dec 1, 8:00 AM', name: 'Month-end clean-up', trigger: { t: 'schedule', every: 'monthly', month: 'last-working', time: '08:00', list: 'l6' }, actions: [{ t: 'archive-done' }] },
      { id: 'd1', kind: 'due', on: true, by: 'omar', last: 'Dec 15, 10:00 AM', name: 'Due tomorrow nudge', trigger: { t: 'due', n: 1, unit: 'days', when: 'before' }, actions: [{ t: 'comment', text: '@card this is due tomorrow.' }, { t: 'mention-agent', agent: 'lead', text: 'list what is still open on this card' }] }
    ],
    cardButtons: [
      { id: 'cb1', name: 'Send to Review', icon: 'move', close: false, actions: [{ t: 'move', list: 'l4', pos: 'bottom' }, { t: 'add-person', who: 'mona' }], state: 'ok' },
      { id: 'cb2', name: 'Due next Friday', icon: 'clock', close: false, actions: [{ t: 'set-due', how: 'named', day: 'Friday', time: '12:00' }], state: 'ok' },
      { id: 'cb3', name: 'Ask Lead for a caption', icon: 'sparkle', close: false, actions: [{ t: 'mention-agent', agent: 'lead', text: 'write three Arabic captions for this reel' }], state: 'error', error: 'Lead was busy on the last run (Dec 16, 4:40 PM).' }
    ],
    boardButtons: [
      { id: 'bb1', name: 'Sort Brief & Copy by due date', icon: 'sort', actions: [{ t: 'sort', list: 'l2', key: 'due', dir: 'asc', key2: 'name', dir2: 'asc' }], state: 'ok' },
      { id: 'bb2', name: 'Archive Published older than 30 days', icon: 'archive', actions: [{ t: 'archive-done' }], state: 'off' }
    ],
    reports: [
      { id: 'rp1', kind: 'due', on: true, card: { list: 'l1', when: 'Mondays 09:00' }, email: { on: true, every: 'weekly', to: 'me' } },
      { id: 'rp2', kind: 'overdue', on: true, card: null, email: { on: true, every: 'daily', to: 'all' } }
    ],
    activity: [
      { lvl: 'info', src: 'r1', text: 'Added Mona to “Account reconciliation worksheet” and asked Lead to check the copy.', when: 'Dec 16, 6:02 PM' },
      { lvl: 'warning', src: 'cb3', text: 'Lead was busy, so “Ask Lead for a caption” queued the request on “Cash flow vs. profit in 60 seconds”.', when: 'Dec 16, 4:40 PM' },
      { lvl: 'info', src: 'd1', text: 'Commented on “VAT deadlines reel”: due tomorrow.', when: 'Dec 15, 10:00 AM' },
      { lvl: 'info', src: 's1', text: 'Sorted Brief & Copy by due date, then by name (3 cards).', when: 'Mon, Dec 14, 9:00 AM' },
      { lvl: 'error', src: 'r4', text: 'Stopped: the list “Webinars (Nov)” was archived.', when: 'Nov 28, 2:10 PM' },
      { lvl: 'info', src: 'r2', text: 'Marked “5 signs your books need a cleanup” complete.', when: 'Dec 10, 9:14 AM' },
      { lvl: 'info', src: 'rp1', text: 'Wrote the “Due soon” report card at the top of Triage and emailed it to Omar.', when: 'Mon, Dec 14, 9:00 AM' },
      { lvl: 'info', src: 'bb1', text: 'Mona ran “Sort Brief & Copy by due date”.', when: 'Dec 12, 11:40 AM' }
    ]
  };

  /* ── one sentence per rule ── */
  const EVENTS = { 'added': 'is added to', 'created': 'is created in', 'moved-into': 'is moved into', 'moved-out': 'is moved out of', 'completed': 'is marked complete', 'incomplete': 'is marked incomplete', 'label-added': 'gets the label', 'label-removed': 'loses the label', 'joined': 'gets a person who joins', 'left': 'loses a person who leaves', 'attachment': 'gets an attachment', 'comment': 'gets a comment', 'checklist-added': 'gets a checklist', 'item-added': 'gets a checklist item', 'item-checked': 'has a checklist item checked', 'item-unchecked': 'has a checklist item unchecked', 'field-set': 'has a Custom Field set', 'field-cleared': 'has a Custom Field cleared' };
  AU.EVENTS = EVENTS;
  const LIST_EVENTS = ['added', 'created', 'moved-into', 'moved-out'];
  const byText = b => !b || b === 'anyone' ? 'by anyone' : b === 'maker' ? 'by the rule’s maker' : b.startsWith('not:') ? `by anyone except ${who(b.slice(4))}` : `by ${who(b)}`;
  AU.triggerText = tr => {
    if (!tr) return '';
    if (tr.t === 'card') { const e = EVENTS[tr.ev] || tr.ev; return `When a card ${e}${LIST_EVENTS.includes(tr.ev) ? ` ${tr.list === 'any' ? 'any list' : `“${listName(tr.list)}”`}` : tr.ev.startsWith('label') ? ` “${lbl(tr.label)}”${tr.list && tr.list !== 'any' ? ` in “${listName(tr.list)}”` : ''}` : tr.list && tr.list !== 'any' ? ` in “${listName(tr.list)}”` : ''} ${byText(tr.by)}`; }
    if (tr.t === 'list') return `When a list is ${tr.ev} ${byText(tr.by)}`;
    if (tr.t === 'due') { const u = tr.unit === 'working' ? 'working days' : tr.unit, span = `${tr.n} ${+tr.n === 1 ? u.replace(/s$/, '') : u}`; return tr.when === 'after' ? `When a card is ${span} past its due date` : `When a card is due in ${span}`; }
    if (tr.t === 'schedule') {
      const t = tr.time ? ` at ${tr.time}` : '';
      const when = tr.every === 'day' ? 'Every day' : tr.every === 'working' ? 'Every working day' : tr.every === 'weekdays' ? `Every ${(tr.days || []).join(', ')}` : tr.every === 'monthly' ? (tr.month === 'last' ? 'On the last day of every month' : tr.month === 'last-working' ? 'On the last working day of every month' : tr.month && tr.month.startsWith('nth:') ? `On the ${tr.month.split(':')[1]} ${tr.month.split(':')[2]} of every month` : `On day ${tr.day || 1} of every month`) : tr.every === 'yearly' ? `Every year on ${tr.date || 'Jan 1'}` : `Once, on ${tr.date || 'Jan 1, 2027'}`;
      return `${when}${t}${tr.list ? `, on the cards of “${listName(tr.list)}”` : ''}`;
    }
    return '';
  };
  const SORTKEYS = { name: 'card name', created: 'date created', due: 'due date', start: 'start date', votes: 'votes', inlist: 'time in list', label: 'label', members: 'number of members', field: 'a Custom Field' };
  AU.SORTKEYS = SORTKEYS;
  AU.actionText = a => {
    switch (a.t) {
      case 'move': return `move the card to the ${a.pos || 'bottom'} of “${listName(a.list)}”${a.board && a.board !== 'cc' ? ` on ${GW.boards.plan.find(b => b.id === a.board).n}${a.keepComments ? ', with comments' : ''}` : ''}`;
      case 'copy': return `copy the card to the ${a.pos || 'bottom'} of “${listName(a.list)}”${a.board && a.board !== 'cc' ? ` on ${(GW.boards.plan.find(b => b.id === a.board) || {}).n || 'another board'}` : ''}${a.keepComments ? ', with its comments' : ''}`;
      case 'complete': return 'mark the card complete';
      case 'incomplete': return 'mark the card incomplete';
      case 'due-complete': return 'mark the due date complete';
      case 'due-incomplete': return 'mark the due date incomplete';
      case 'remove': return `remove ${a.what === 'label' ? `the label “${lbl(a.label)}”` : a.what === 'checklist' ? `the checklist “${a.name || 'Checklist'}”` : { labels: 'all labels', people: 'all people', checklists: 'all checklists', attachment: 'the attachments', link: 'the links', stickers: 'the stickers', cover: 'the cover', start: 'the start date', due: 'the due date', both: 'the start and due dates' }[a.what] || a.what}`;
      case 'join': return 'join the card'; case 'leave': return 'leave the card';
      case 'set-due': case 'set-start': { const k = a.t === 'set-due' ? 'due' : 'start'; return `set the ${k} date to ${a.how === 'relative' ? `${a.n || 2} days from now` : a.how === 'named' ? `next ${a.day}` : a.date || 'Dec 31'}${a.time ? ` at ${a.time}` : ''}`; }
      case 'sort': return `sort the list${a.list ? ` “${listName(a.list)}”` : ''} by ${SORTKEYS[a.key]}${a.dir === 'desc' ? ', descending' : ''}${a.key2 ? `, then by ${SORTKEYS[a.key2]}${a.dir2 === 'desc' ? ' descending' : ''}` : ''}`;
      case 'add-label': return `add the label “${lbl(a.label)}”`;
      case 'add-person': return `add ${who(a.who)}`;
      case 'comment': return `post the comment “${(a.text || '').slice(0, 60)}”`;
      case 'mention-agent': return `ask @${(GW.agent(a.agent) || {}).n || 'Lead'} to ${a.text || 'take a look'}`;
      case 'report': return `make a “${{ snapshot: 'Snapshot', due: 'Due soon', mine: 'My cards', overdue: 'Overdue' }[a.kind]}” report card at the top of “${listName(a.list)}”`;
      case 'make-card': return `make the card “${a.title || 'New card'}” in “${listName(a.list)}”`;
      case 'add-checklist': return `add the checklist “${a.name || 'Checklist'}”${a.items ? ` with ${a.items.split(',').length} items` : ''}`;
      case 'field': return a.clear ? `clear the field “${(GW.boardFields.find(f => f.id === a.field) || {}).n}”` : `set “${(GW.boardFields.find(f => f.id === a.field) || {}).n}” to ${a.value || '…'}`;
      case 'item': return `${{ check: 'check', uncheck: 'uncheck', add: 'add', remove: 'remove', assign: 'assign', due: 'set the due date of' }[a.op] || a.op} the checklist item “${a.item || 'item'}”${a.op === 'assign' && a.who ? ` to ${who(a.who)}` : ''}`;
      case 'archive-done': return 'archive the completed cards';
      case 'archive': return 'archive the card';
      default: return a.t;
    }
  };
  const join = parts => parts.length <= 1 ? parts.join('') : parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1];
  AU.sentence = r => r.actions.length ? `${AU.triggerText(r.trigger)}, ${join(r.actions.map(AU.actionText))}.` : `${AU.triggerText(r.trigger)}, then …`;

  /* ── the engine: a few action kinds act on the board for real, the rest are logged ── */
  AU.run = (app, actions, cardId, src) => {
    const done = [];
    actions.forEach(a => {
      const c = cardId && GW.cards[cardId], d = cardId && GW.card && GW.card.d(cardId);
      if (a.t === 'complete' && c) { c.done = true; done.push('marked complete'); }
      else if (a.t === 'incomplete' && c) { c.done = false; done.push('marked incomplete'); }
      else if (a.t === 'due-complete' && d && d.dates) { d.dates.done = true; done.push('due date complete'); }
      else if (a.t === 'add-person' && c) { c.m = c.m || []; if (!c.m.includes(a.who)) c.m.push(a.who); done.push(`added ${who(a.who)}`); }
      else if (a.t === 'add-label' && c) { c.l = c.l || []; if (!c.l.includes(a.label)) c.l.push(a.label); done.push(`added “${lbl(a.label)}”`); }
      else if (a.t === 'move' && c && (!a.board || a.board === 'cc')) { const from = H.listOf(cardId), to = GW.lists.find(l => l.id === a.list); if (from && to && from !== to) { from.cards.splice(from.cards.indexOf(cardId), 1); a.pos === 'top' ? to.cards.unshift(cardId) : to.cards.push(cardId); done.push(`moved to ${to.n}`); } }
      else if ((a.t === 'comment' || a.t === 'mention-agent') && d) { const ag = a.t === 'mention-agent' ? GW.agent(a.agent) : null; d.comments.unshift({ id: 'cm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4), who: GW.me, time: 'just now', text: ag ? `@${ag.n.split(' ')[0]} ${a.text}` : a.text, react: {}, auto: true }); done.push(ag ? `asked ${ag.n}` : 'commented'); if (ag) setTimeout(() => { d.comments.unshift({ id: 'cm' + Date.now().toString(36), who: ag.id, time: 'just now', agent: true, run: 'R-' + (140 + d.comments.length), text: `On it: ${a.text}.`, react: {} }); GW.card && GW.card.sync(cardId); if (app.s.card === cardId) GW.card.redraw(app); }, 1200); }
      else if (a.t === 'set-due' && d) { d.dates = Object.assign({ start: null, repeat: 'Never', reminder: '1 day before', done: false }, d.dates || {}, { due: a.how === 'named' ? '2026-12-25' : a.how === 'relative' ? '2026-12-' + String(17 + (+a.n || 2)).padStart(2, '0') : '2026-12-31', time: a.time || '12:00' }); done.push('due date set'); }
      else if (a.t === 'sort') { const l = GW.lists.find(x => x.id === (a.list || (H.listOf(cardId) || {}).id)); if (l) { const due = id => { const dd = GW.cardDetail[id] && GW.cardDetail[id].dates; return dd && dd.due ? dd.due : GW.cards[id].due ? '2026-12-' + GW.cards[id].due.d.replace(/\D/g, '').padStart(2, '0') : '9999'; }; const k = { name: id => GW.cards[id].t, due }[a.key] || (id => GW.cards[id].t), k2 = { name: id => GW.cards[id].t, due }[a.key2] || (() => ''); l.cards.sort((x, y) => (a.dir === 'desc' ? -1 : 1) * String(k(x)).localeCompare(String(k(y))) || String(k2(x)).localeCompare(String(k2(y)))); done.push(`sorted ${l.n}`); } }
      else if (a.t === 'archive-done') { let n = 0; GW.lists.forEach(l => { const out = l.cards.filter(id => GW.cards[id].done); out.forEach(id => GW.archive.cards.unshift({ id, t: GW.cards[id].t, list: l.id })); n += out.length; l.cards = l.cards.filter(id => !GW.cards[id].done); }); done.push(`archived ${n} completed card${n === 1 ? '' : 's'}`); }
      else done.push(AU.actionText(a));
    });
    if (cardId && GW.card) GW.card.sync(cardId);
    AU.data.activity.unshift({ lvl: 'info', src, text: `${cardId ? `“${GW.cards[cardId].t}”: ` : ''}${done.join(', ')}.`, when: 'just now' });
    return done;
  };
  AU.fire = (app, ev, info) => {
    AU.data.rules.filter(r => r.on && !r.stopped && r.kind === 'rule' && r.trigger.t === 'card' && r.trigger.ev === ev && (r.trigger.list === 'any' || r.trigger.list === info.list)).forEach(r => {
      const did = AU.run(app, r.actions, info.card, r.id); r.last = 'just now';
      app.toast(`Rule “${r.name}”: ${did.join(', ')}.`);
    });
  };
  /* card moves made by drag or by Move fire “is moved into” / “is moved out of” rules */
  const where = id => (H.listOf(id) || {}).id;
  const wrapMove = (fnName) => { const base = GW.board[fnName]; if (!base) return; GW.board[fnName] = function (...args) { const d = GW.board.drag, id = d && d.id, before = id && where(id); const r = base.apply(this, args); if (id && before && where(id) && where(id) !== before) setTimeout(() => { AU.fire(d.app, 'moved-out', { card: id, list: before }); AU.fire(d.app, 'moved-into', { card: id, list: where(id) }); d.app.update('body'); }, 50); return r; }; };
  wrapMove('end');
  const baseMv = A.mvGo; A.mvGo = (app, el) => { const id = el.dataset.arg, before = where(id); baseMv(app, el); const after = where(id); if (after && after !== before) setTimeout(() => { AU.fire(app, 'moved-into', { card: id, list: after }); app.update('body'); }, 50); };

  /* card buttons on the card window run from this registry */
  A.runButton = (app, el) => {
    const name = GW.card.d(app.s.card).buttons[+el.dataset.arg], btn = AU.data.cardButtons.find(b => b.name === name) || { name, actions: [] };
    el.classList.add('is-loading'); btn.state = 'running';
    setTimeout(() => { const did = AU.run(app, btn.actions, app.s.card, btn.id); btn.state = 'ok'; GW.card.redraw(app); app.toast(`Ran “${name}”: ${did.join(', ') || 'nothing to do'}.`); if (btn.close) A.closeCard(app); }, 500);
  };

  /* ── the panel ── */
  const PAGES = [['rules', 'Rules', 'repeat'], ['scheduled', 'Scheduled', 'calendar'], ['due', 'Due date', 'clock'], ['card-buttons', 'Card buttons', 'checksq'], ['board-buttons', 'Board buttons', 'kanban'], ['apps', 'View apps', 'plug'], ['suggestions', 'Suggestions', 'sparkle'], ['reports', 'Reports', 'table'], ['activity', 'Activity', 'history'], ['feedback', 'Send feedback', 'mail']];
  AU.isOpen = app => !!(GW.host(app).querySelector('.auto-panel'));
  AU.open = (app, page, ret) => {
    app.closePop(false);
    const st = (app.mem.au = { page: page && PAGES.some(p => p[0] === page) ? page : page === 'editor' ? 'rules' : page === 'buttons' ? 'card-buttons' : 'rules', edit: null, confirm: null, log: null, filter: 'all', warn: false, n: 6 });
    app.openModal('<div class="auto-panel" data-auto></div>', { cls: 'modal auto-modal', label: 'Automation', ret: ret || document.activeElement, onEsc: () => AU.back(app), onClose: () => { if (!app.phone && GW.strip) setTimeout(() => GW.strip.sync(app), 0); } });
    if (page === 'editor' && GW.autoEditor) GW.autoEditor.start(app, { kind: 'rule' });
    AU.draw(app);
    if (!app.phone && GW.strip) GW.strip.sync(app);
  };
  AU.back = app => { const st = app.mem.au; if (!st) return false; if (st.edit) { st.edit = null; AU.draw(app); return true; } if (st.confirm || st.log) { st.confirm = null; st.log = null; AU.draw(app); return true; } return false; };
  AU.draw = app => {
    const box = GW.host(app).querySelector('[data-auto]'); if (!box) return;
    const st = app.mem.au, ae = document.activeElement, key = ae && ae.dataset ? (ae.dataset.act || '') + '|' + (ae.dataset.arg || '') : '';
    const main = box.querySelector('.auto-main'), y = main ? main.scrollTop : 0;
    box.innerHTML = `<div class="pop-head"><span class="pop-title">${icon('bolt', 16)} Automation · ${esc(GW.boardInfo.name)}</span>${GW.can('automation') ? '' : '<span class="tag">View only</span>'}<button class="btn btn-icon m-press" data-act="closeModal" data-close-panel aria-label="Close Automation (Esc)">${icon('x', 0, 'ic-x')}${icon('chevl', 0, 'ic-back')}</button></div>
      <div class="auto-body"><nav class="auto-nav" aria-label="Automation sections">${PAGES.map(([k, n, i]) => `<button class="ctx-row m-press" data-act="auPage" data-arg="${k}"${st.page === k && !st.edit ? ' aria-current="page"' : ''}>${icon(i)}<span class="ctx-lbl">${n}</span>${k === 'rules' ? `<span class="meta">${AU.data.rules.filter(r => r.kind === 'rule').length}</span>` : ''}</button>`).join('')}</nav>
      <section class="auto-main" data-auto-main>${st.edit && GW.autoEditor ? GW.autoEditor.render(app) : (typeof PAGE[st.page] === 'function' ? PAGE[st.page] : PAGE.rules)(app)}</section></div>`;
    const m2 = box.querySelector('.auto-main'); if (m2 && !st.edit) m2.scrollTop = y;
    if (st.edit && GW.autoEditor) GW.autoEditor.bind(app, box);
    AU.bind(app, box);
    const again = key && [...box.querySelectorAll('[data-act]')].find(x => (x.dataset.act || '') + '|' + (x.dataset.arg || '') === key);
    (again || box.querySelector('.auto-main h2, .auto-main [data-act]') || box).focus && (again || box.querySelector('[data-act="auPage"][aria-current]') || box.querySelector('button')).focus({ preventScroll: true });
  };
  AU.bind = (app, box) => {
    const q = box.querySelector('[data-au-lead]'); if (q) q.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); A.auLead(app); } });
    const f = box.querySelector('[data-au-filter]'); if (f) f.addEventListener('change', () => { app.mem.au.filter = f.value; AU.draw(app); });
    box.querySelectorAll('[data-rp]').forEach(s => s.addEventListener('change', () => { const [id, k] = s.dataset.rp.split('|'), r = AU.data.reports.find(x => x.id === id); if (k === 'every' || k === 'to') r.email[k] = s.value; if (k === 'list') r.card = s.value ? { list: s.value, when: 'Mondays 09:00' } : null; AU.draw(app); app.toast('Report saved.'); }));
  };

  const ro = () => !GW.can('automation');
  const note = () => ro() ? `<p class="refused" role="note">${icon('lock')}<span>Only a board Admin can change Automation. You can see what runs${GW.can('runButtons') ? ' and run buttons' : ''}.</span></p>` : '';
  const leadBox = (ph) => ro() ? '' : `<div class="au-lead"><label class="field-label" for="au-lead">${GW.orb('lead', 14)} Describe it, and Lead writes the rule</label><div class="od-row"><input class="input grow" id="au-lead" data-au-lead placeholder="${esc(ph)}"><button class="btn btn-fill btn-lg m-press" data-act="auLead">Write it</button></div>${app0m().leadErr ? `<p class="field-error" role="alert">${esc(app0m().leadErr)}</p>` : ''}</div>`;
  const app0m = () => (GW.app.mem.au || {});
  const ruleRow = r => {
    const st = GW.app.mem.au;
    const confirm = st.confirm === r.id ? `<div class="err" role="alert">${icon('info')}<span>Delete “${esc(r.name)}”? It stops at once. <button class="linkbtn" data-act="auDeleteGo" data-arg="${r.id}">Delete</button> · <button class="linkbtn" data-act="auCancel">Keep it</button></span></div>` : '';
    const log = st.log === r.id ? `<div class="au-log">${AU.data.activity.filter(x => x.src === r.id).map(x => `<p class="t-12"><span class="tag ${x.lvl === 'error' ? 'tag-danger' : x.lvl === 'warning' ? 'tag-wait-off' : ''}">${x.lvl}</span> ${esc(x.text)} <span class="muted">${esc(x.when)}</span></p>`).join('') || '<p class="muted t-12">This rule hasn’t run yet.</p>'}</div>` : '';
    return `<article class="au-row${r.stopped ? ' is-stopped' : ''}${r.on ? '' : ' is-off'}">
      <button class="au-switch m-press" role="switch" aria-checked="${r.on && !r.stopped}" data-act="auToggle" data-arg="${r.id}" aria-label="${r.on ? 'Turn off' : 'Turn on'} “${esc(r.name)}”" ${ro() || r.stopped ? 'disabled' : ''}><span class="switch" aria-hidden="true"></span></button>
      <div class="au-text"><p class="au-sentence" dir="auto">${esc(AU.sentence(r))}</p>
        <p class="muted t-12">${esc(r.name)} · Runs as ${who(r.by)} · Last ran ${esc(r.last)}${r.on ? '' : ' · Off'}</p>
        ${r.stopped ? `<p class="au-stopped">${icon('info', 14)} ${esc(r.stopped)}</p>` : ''}${confirm}${log}</div>
      <div class="au-acts">${ro() ? '' : `<button class="btn btn-sm m-press" data-act="auEdit" data-arg="${r.id}">Edit</button>`}${r.kind !== 'rule' && !ro() ? `<button class="btn btn-sm m-press" data-act="auRunNow" data-arg="${r.id}">Run now</button>` : ''}${ro() ? '' : `<button class="btn btn-sm m-press" data-act="auCopy" data-arg="${r.id}">Copy</button>`}<button class="btn btn-sm m-press" data-act="auLog" data-arg="${r.id}" aria-expanded="${st.log === r.id}">Log</button>${ro() ? '' : `<button class="btn btn-sm btn-danger m-press" data-act="auDelete" data-arg="${r.id}">Delete</button>`}</div>
    </article>`;
  };
  const listPage = (kind, title, sub, examples, ph) => app => {
    const rows = AU.data.rules.filter(r => r.kind === kind);
    return `<div class="au-head"><h2 class="t-16 semi" tabindex="-1">${title}</h2>${ro() ? '' : `<button class="btn btn-solid m-press" data-act="auNew" data-arg="${kind}">${icon('plus')}${kind === 'rule' ? 'Create rule' : kind === 'scheduled' ? 'Create command' : 'Create due-date command'}</button>`}</div><p class="ink2">${sub}</p>${note()}${leadBox(ph)}
      ${rows.length ? rows.map(ruleRow).join('') : `<div class="au-empty"><p class="semi">Nothing here yet. A few to start from:</p>${examples.map(e => `<button class="chip m-press" data-act="auExample" data-arg="${esc(e)}"${ro() ? ' disabled' : ''}>${esc(e)}</button>`).join('')}<button class="btn btn-sm m-press" data-act="auVideo">Watch video overview</button></div>`}`;
  };
  const buttonsPage = (which) => app => {
    const list = which === 'card' ? AU.data.cardButtons : AU.data.boardButtons, ready = which === 'card' ? ['Done', 'I’m on it', 'Due next week', 'Clean up'] : ['Sort by due date', 'Mark all complete'];
    const st = app.mem.au;
    return `<div class="au-head"><h2 class="t-16 semi" tabindex="-1">${which === 'card' ? 'Card buttons' : 'Board buttons'}</h2>${ro() ? '' : `<button class="btn btn-solid m-press" data-act="auNewButton" data-arg="${which}">${icon('plus')}Create button</button>`}</div>
      <p class="ink2">${which === 'card' ? 'Buttons on every card of this board, at the card’s foot and in its Automation menu.' : 'Buttons in the board header’s Automation menu. Anyone who can change cards can press them.'}</p>${note()}
      ${list.length ? list.map(b => `<article class="au-row${b.state === 'off' ? ' is-off' : ''}"><span class="au-icon" aria-hidden="true">${icon(b.icon)}</span><div class="au-text"><p class="au-sentence">${esc(b.name)}: ${esc(join(b.actions.map(AU.actionText)))}${b.close ? ', then close the card' : ''}.</p>
          <p class="t-12 ${b.state === 'error' ? 'au-stopped' : 'muted'}">${b.state === 'running' ? 'Running…' : b.state === 'error' ? `${esc(b.error)} <button class="linkbtn" data-act="auPage" data-arg="activity">Go to activity log</button>` : b.state === 'off' ? 'Off: it doesn’t show to anyone.' : 'Ready'}</p>
          ${st.confirm === b.id ? `<div class="err" role="alert">${icon('info')}<span>Delete the button “${esc(b.name)}”? <button class="linkbtn" data-act="auDelBtnGo" data-arg="${which}|${b.id}">Delete</button> · <button class="linkbtn" data-act="auCancel">Keep it</button></span></div>` : ''}</div>
        <div class="au-acts">${which === 'board' && GW.can('runButtons') && b.state !== 'off' ? `<button class="btn btn-sm btn-fill m-press" data-act="auRunBoardBtn" data-arg="${b.id}">Run</button>` : ''}${ro() ? '' : `<button class="btn btn-sm m-press" data-act="auBtnToggle" data-arg="${which}|${b.id}">${b.state === 'off' ? 'Turn on' : 'Turn off'}</button><button class="btn btn-sm m-press" data-act="auEditButton" data-arg="${which}|${b.id}">Edit</button><button class="btn btn-sm btn-danger m-press" data-act="auDelBtn" data-arg="${b.id}">Delete</button>`}</div></article>`).join('')
        : `<div class="au-empty"><p>No ${which} buttons yet.</p></div>`}
      ${ro() ? '' : `<div class="field-label">Ready-made</div><div class="actrow">${ready.map(n => `<button class="chip m-press" data-act="auReady" data-arg="${which}|${n}">${icon('plus', 14)}${n}</button>`).join('')}</div>`}`;
  };
  const PAGE = {
    rules: listPage('rule', 'Rules', 'A rule watches the board and acts when something happens to a card or a list. Rules have no Run now: each runs by itself when its “When” happens.', ['When a card moves to Published, mark it complete and tell Lead', 'When the label Ads is added, add Mona', 'When a comment is posted, ask Lead to summarise'], 'When a card moves to Published, mark it complete and tell Lead'),
    scheduled: listPage('scheduled', 'Scheduled commands', 'A command runs on a timetable, on the cards of a list, or on none (for reports). Times are Cairo time, UTC+2.', ['Every Monday at 9:00 sort Brief & Copy by due date', 'On the last working day of every month archive completed cards'], 'Every Monday at 9:00 sort Brief & Copy by due date'),
    due: listPage('due', 'Due-date commands', 'A command runs on each card a set time before or after its due date.', ['When a card is due in 1 day, comment “due tomorrow” and ask Lead to list what is open'], 'Two days before the due date, add Mona'),
    'card-buttons': buttonsPage('card'), 'board-buttons': buttonsPage('board'),
    apps: () => `<h2 class="t-16 semi" tabindex="-1">App automations</h2><div class="au-empty"><p>No app automations yet. They run when something happens in a connected app, like a new Meta lead or a Google Calendar event.</p><button class="btn btn-fill m-press" data-act="toastArg" data-arg="Connect apps opens in gtmworks Settings › Apps.">${icon('plug')}Connect apps</button></div>`,
    suggestions: app => `<h2 class="t-16 semi" tabindex="-1">Suggestions</h2><p class="ink2">Patterns Lead saw on this board in the last 30 days. Add one, and it shows up in Rules, ready to edit.</p>${note()}
      ${[['After a card moves to In Production, set it due in 2 days', 'You set a due date on 9 of the last 11 cards you moved there.', { kind: 'rule', name: 'In Production gets a date', trigger: { t: 'card', ev: 'moved-into', list: 'l3', by: 'anyone' }, actions: [{ t: 'set-due', how: 'relative', n: 2, time: '12:00' }] }], ['Move cards marked complete to Published', 'Finished cards wait in Review for 3 days on average.', { kind: 'rule', name: 'Done goes to Published', trigger: { t: 'card', ev: 'completed', list: 'any', by: 'anyone' }, actions: [{ t: 'move', list: 'l6', pos: 'top' }] }], ['Every morning, sort Scheduled by due date', 'Scheduled is sorted by hand most mornings.', { kind: 'scheduled', name: 'Morning sort', trigger: { t: 'schedule', every: 'day', time: '08:00', list: 'l5' }, actions: [{ t: 'sort', key: 'due', dir: 'asc' }] }]].map(([t, why, r], i) => `<article class="au-row"><span class="au-icon">${icon('sparkle')}</span><div class="au-text"><p class="au-sentence">${esc(t)}</p><p class="muted t-12">${esc(why)}</p></div><div class="au-acts">${ro() ? '' : `<button class="btn btn-sm btn-fill m-press" data-act="auSuggest" data-arg="${i}">Add</button>`}</div></article>`).join('')}`,
    reports: app => `<div class="au-head"><h2 class="t-16 semi" tabindex="-1">Reports</h2>${ro() ? '' : `<button class="btn btn-solid m-press" data-act="auReportNew">${icon('plus')}New report</button>`}</div><p class="ink2">A report writes a card at the top of a list, and can also arrive by email. Mondays at 09:00 unless you choose otherwise.</p>${note()}
      ${AU.data.reports.map(r => `<article class="au-row${r.on ? '' : ' is-off'}"><span class="au-icon">${icon('table')}</span><div class="au-text"><p class="au-sentence">${{ snapshot: 'Snapshot of the board', due: 'Cards due soon', mine: 'My cards', overdue: 'Overdue cards' }[r.kind]}</p>
        <div class="au-form"><label class="field-label" for="rp-l-${r.id}">Card in</label><select class="input input-sm" id="rp-l-${r.id}" data-rp="${r.id}|list" ${ro() ? 'disabled' : ''}><option value="">No card</option>${GW.lists.map(l => `<option value="${l.id}"${r.card && r.card.list === l.id ? ' selected' : ''}>${esc(l.n)}</option>`).join('')}</select>
          <label class="field-label" for="rp-e-${r.id}">Email</label><select class="input input-sm" id="rp-e-${r.id}" data-rp="${r.id}|every" ${ro() ? 'disabled' : ''}>${['off', 'daily', 'weekly', 'monthly'].map(x => `<option value="${x}"${(r.email.on ? r.email.every : 'off') === x ? ' selected' : ''}>${x === 'off' ? 'No email' : x[0].toUpperCase() + x.slice(1)}</option>`).join('')}</select>
          <label class="field-label" for="rp-t-${r.id}">To</label><select class="input input-sm" id="rp-t-${r.id}" data-rp="${r.id}|to" ${ro() ? 'disabled' : ''}><option value="me"${r.email.to === 'me' ? ' selected' : ''}>Me</option><option value="all"${r.email.to === 'all' ? ' selected' : ''}>All board members</option></select></div>
        <p class="muted t-12">${r.card ? `Writes a card at the top of “${esc(listName(r.card.list))}”, ${esc(r.card.when)}.` : 'Writes no card.'} ${r.email.on && r.email.every !== 'off' ? `Emails ${r.email.to === 'me' ? 'you' : 'every board member'} ${esc(r.email.every)}.` : 'No email.'}</p></div>
        <div class="au-acts">${ro() ? '' : `<button class="btn btn-sm m-press" data-act="auReportRun" data-arg="${r.id}">Run now</button><button class="btn btn-sm btn-danger m-press" data-act="auReportDel" data-arg="${r.id}">Delete</button>`}</div></article>`).join('') || '<div class="au-empty"><p>No reports yet.</p></div>'}`,
    activity: app => { const st = app.mem.au, src = [...AU.data.rules, ...AU.data.cardButtons, ...AU.data.boardButtons, ...AU.data.reports.map(r => ({ id: r.id, name: `Report: ${r.kind}` }))]; const list = AU.data.activity.filter(x => (st.filter === 'all' || x.src === st.filter) && (!st.warn || x.lvl !== 'info'));
      return `<h2 class="t-16 semi" tabindex="-1">Activity</h2><p class="ink2">Everything Automation did on this board. This server has no monthly limit on runs.</p>
        <div class="od-row au-filter"><label class="field-label" for="au-f">Show</label><select class="input input-sm" id="au-f" data-au-filter><option value="all">Every rule and button</option>${src.map(x => `<option value="${x.id}"${st.filter === x.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select><button class="btn btn-sm m-press" role="switch" aria-checked="${st.warn}" data-act="auWarn"><span class="switch" aria-hidden="true"></span>Warnings and errors only</button></div>
        ${list.slice(0, st.n).map(x => `<div class="au-act-row"><span class="tag ${x.lvl === 'error' ? 'tag-danger' : x.lvl === 'warning' ? 'tag-warning' : ''}">${x.lvl === 'warning' ? icon('info', 12) : ''}${x.lvl === 'info' ? 'Info' : x.lvl === 'warning' ? 'Warning' : 'Error'}</span><span class="grow" dir="auto">${esc(x.text)}</span><span class="muted t-12 od-nowrap">${esc(x.when)}</span></div>`).join('')}
        ${list.length ? '' : `<p class="muted">${st.warn ? 'No warnings or errors. Everything ran as written.' : st.filter === 'all' ? 'Nothing ran on this board yet.' : 'This rule or button hasn’t run yet. Its runs show here.'}</p>`}${list.length > st.n ? '<button class="btn btn-sm m-press au-more" data-act="auMore">Load more</button>' : ''}`; },
    feedback: app => app.mem.au.sent ? `<h2 class="t-16 semi" tabindex="-1">Send feedback</h2><p class="ink2">Thank you. Your note reached the gtmworks Administrators; they read it on the reported-content page.</p><button class="btn btn-fill m-press" data-act="auFeedbackAgain">Send another</button>`
      : `<h2 class="t-16 semi" tabindex="-1">Send feedback</h2><p class="ink2">What is hard, missing or wrong in Automation?</p><label class="sr-only" for="au-fb">Feedback</label><textarea class="textarea" id="au-fb" data-au-fb maxlength="2000" placeholder="For example: I want a rule that runs when a Custom Field changes."></textarea><button class="btn btn-solid m-press" data-act="auFeedback" style="align-self:flex-start">Send</button>`
  };

  /* ── actions ── */
  const find = id => AU.data.rules.find(r => r.id === id);
  const guard = app => { if (!ro()) return false; app.toast(GW.refusal('automation')); return true; };
  Object.assign(A, {
    openAutomation(app, el) { AU.open(app, el.dataset.arg || 'rules', el.closest('.pop') && app.pop ? app.pop.anchor : el); },
    auPage(app, el) { Object.assign(app.mem.au, { page: el.dataset.arg, edit: null, confirm: null, log: null, n: 6 }); AU.draw(app); },
    auToggle(app, el) { if (guard(app)) return; const r = find(el.dataset.arg); r.on = !r.on; AU.draw(app); app.toast(`“${r.name}” is ${r.on ? 'on' : 'off'}.`, () => { r.on = !r.on; AU.draw(app); }); },
    auEdit(app, el) { if (guard(app)) return; GW.autoEditor.start(app, JSON.parse(JSON.stringify(find(el.dataset.arg)))); AU.draw(app); },
    auNew(app, el) { if (guard(app)) return; GW.autoEditor.start(app, { kind: el.dataset.arg }); AU.draw(app); },
    auExample(app, el) { if (guard(app)) return; const i = GW.host(app).querySelector('[data-au-lead]'); if (i) { i.value = el.dataset.arg; A.auLead(app); } },
    auLead(app) { if (guard(app)) return; const i = GW.host(app).querySelector('[data-au-lead]'), v = i ? i.value.trim() : ''; if (!v) { if (i) { i.setAttribute('aria-invalid', 'true'); i.focus(); } app.toast('Write what should happen first, like “when a card moves to Published, mark it complete”.'); return; } const r = GW.autoEditor.fromSentence(v, app.mem.au.page === 'scheduled' ? 'scheduled' : app.mem.au.page === 'due' ? 'due' : 'rule'); if (!r) { app.mem.au.leadErr = 'Lead couldn’t turn that into a rule. Name a list or a time, and what should happen, like “when a card moves to Published, mark it complete”.'; AU.draw(app); return; } app.mem.au.leadErr = null; GW.autoEditor.start(app, r, 3); AU.draw(app); app.toast('Lead wrote the rule. Check it, then save.'); },
    auRunNow(app, el) { const r = find(el.dataset.arg); const did = AU.run(app, r.actions, null, r.id); r.last = 'just now'; AU.draw(app); app.update('body'); app.toast(`Ran “${r.name}”: ${did.join(', ')}.`); },
    auCopy(app, el) { if (guard(app)) return; const r = JSON.parse(JSON.stringify(find(el.dataset.arg))); r.id = 'r' + Date.now().toString(36); r.name += ' (copy)'; r.on = false; r.last = 'Never'; r.stopped = null; AU.data.rules.splice(AU.data.rules.indexOf(find(el.dataset.arg)) + 1, 0, r); AU.draw(app); app.toast('Copied. The copy starts off.'); },
    auLog(app, el) { app.mem.au.log = app.mem.au.log === el.dataset.arg ? null : el.dataset.arg; AU.draw(app); },
    auDelete(app, el) { if (guard(app)) return; app.mem.au.confirm = el.dataset.arg; AU.draw(app); },
    auCancel(app) { app.mem.au.confirm = null; AU.draw(app); },
    auDeleteGo(app, el) { const i = AU.data.rules.findIndex(r => r.id === el.dataset.arg); if (i < 0) return; const r = AU.data.rules.splice(i, 1)[0]; app.mem.au.confirm = null; AU.draw(app); app.toast(`“${r.name}” deleted.`, () => { AU.data.rules.splice(i, 0, r); AU.draw(app); }); },
    auVideo(app) { app.toast('The video overview lives on the gtmworks help site, which this prototype can’t reach. The three steps are: pick a trigger, add actions, review.'); },
    auNewButton(app, el) { if (guard(app)) return; GW.autoEditor.start(app, { kind: el.dataset.arg === 'card' ? 'card-button' : 'board-button' }); AU.draw(app); },
    auEditButton(app, el) { if (guard(app)) return; const [w, id] = el.dataset.arg.split('|'), b = (w === 'card' ? AU.data.cardButtons : AU.data.boardButtons).find(x => x.id === id); GW.autoEditor.start(app, Object.assign(JSON.parse(JSON.stringify(b)), { kind: w + '-button' })); AU.draw(app); },
    auBtnToggle(app, el) { if (guard(app)) return; const [w, id] = el.dataset.arg.split('|'), b = (w === 'card' ? AU.data.cardButtons : AU.data.boardButtons).find(x => x.id === id); b.state = b.state === 'off' ? 'ok' : 'off'; AU.draw(app); },
    auDelBtn(app, el) { if (guard(app)) return; app.mem.au.confirm = el.dataset.arg; AU.draw(app); },
    auDelBtnGo(app, el) { const [w, id] = el.dataset.arg.split('|'), list = w === 'card' ? AU.data.cardButtons : AU.data.boardButtons, b = list.find(x => x.id === id); list.splice(list.indexOf(b), 1); Object.values(GW.cardDetail).forEach(d => { d.buttons = (d.buttons || []).filter(n => n !== b.name); }); app.mem.au.confirm = null; AU.draw(app); app.toast(`Button “${b.name}” deleted.`); },
    auReady(app, el) { if (guard(app)) return; const [w, n] = el.dataset.arg.split('|'); const acts = { 'Done': [{ t: 'complete' }, { t: 'move', list: 'l6', pos: 'top' }], 'I’m on it': [{ t: 'join' }, { t: 'move', list: 'l3', pos: 'top' }], 'Due next week': [{ t: 'set-due', how: 'relative', n: 7, time: '12:00' }], 'Clean up': [{ t: 'remove', what: 'stickers' }, { t: 'remove', what: 'cover' }], 'Sort by due date': [{ t: 'sort', list: 'l2', key: 'due', dir: 'asc' }], 'Mark all complete': [{ t: 'complete' }] }[n]; const b = { id: 'b' + Date.now().toString(36), name: n, icon: { 'Done': 'check', 'I’m on it': 'user', 'Due next week': 'clock', 'Clean up': 'trash', 'Sort by due date': 'sort', 'Mark all complete': 'checksq' }[n], actions: acts, close: n === 'Done', state: 'ok' }; (w === 'card' ? AU.data.cardButtons : AU.data.boardButtons).push(b); if (w === 'card') Object.values(GW.cardDetail).forEach(d => { (d.buttons = d.buttons || []).push(n); }); AU.draw(app); app.toast(`Button “${n}” added.`); },
    auRunBoardBtn(app, el) { const b = AU.data.boardButtons.find(x => x.id === el.dataset.arg); b.state = 'running'; AU.draw(app); setTimeout(() => { const did = AU.run(app, b.actions, null, b.id); b.state = 'ok'; if (AU.isOpen(app)) AU.draw(app); app.update('body'); app.toast(`Ran “${b.name}”: ${did.join(', ')}.`); }, 500); },
    auSuggest(app, el) { if (guard(app)) return; const S = [{ kind: 'rule', name: 'In Production gets a date', trigger: { t: 'card', ev: 'moved-into', list: 'l3', by: 'anyone' }, actions: [{ t: 'set-due', how: 'relative', n: 2, time: '12:00' }] }, { kind: 'rule', name: 'Done goes to Published', trigger: { t: 'card', ev: 'completed', list: 'any', by: 'anyone' }, actions: [{ t: 'move', list: 'l6', pos: 'top' }] }, { kind: 'scheduled', name: 'Morning sort', trigger: { t: 'schedule', every: 'day', time: '08:00', list: 'l5' }, actions: [{ t: 'sort', key: 'due', dir: 'asc' }] }][+el.dataset.arg]; GW.autoEditor.start(app, S, 3); AU.draw(app); },
    auReportNew(app) { if (guard(app)) return; AU.data.reports.push({ id: 'rp' + Date.now().toString(36), kind: 'snapshot', on: true, card: { list: 'l1', when: 'Mondays 09:00' }, email: { on: true, every: 'weekly', to: 'me' } }); AU.draw(app); app.toast('Snapshot report added: a card in Triage on Mondays, and a weekly email to you.'); },
    auReportRun(app, el) { const r = AU.data.reports.find(x => x.id === el.dataset.arg); if (r.card) { const id = 'rpc' + Date.now().toString(36); GW.cards[id] = { t: `${{ snapshot: 'Snapshot', due: 'Due soon', mine: 'My cards', overdue: 'Overdue' }[r.kind]} report · Dec 17`, l: ['evergreen'] }; GW.lists.find(l => l.id === r.card.list).cards.unshift(id); } AU.data.activity.unshift({ lvl: 'info', src: r.id, text: `Ran the ${r.kind} report${r.card ? ' and wrote its card' : ''}${r.email.on && r.email.every !== 'off' ? `; emailed ${r.email.to === 'me' ? 'you' : 'every board member'}` : ''}.`, when: 'just now' }); AU.draw(app); app.update('body'); app.toast('Report ran.'); },
    auReportDel(app, el) { const i = AU.data.reports.findIndex(x => x.id === el.dataset.arg); if (i < 0) return; const r = AU.data.reports.splice(i, 1)[0]; AU.draw(app); app.toast('Report deleted.', () => { AU.data.reports.splice(i, 0, r); AU.draw(app); }); },
    auWarn(app) { app.mem.au.warn = !app.mem.au.warn; AU.draw(app); },
    auMore(app) { app.mem.au.n += 50; AU.draw(app); },
    auFeedback(app) { const t = GW.host(app).querySelector('[data-au-fb]'); if (!t.value.trim()) { t.setAttribute('aria-invalid', 'true'); t.focus(); return; } app.mem.au.sent = true; AU.draw(app); },
    auFeedbackAgain(app) { app.mem.au.sent = false; AU.draw(app); }
  });

  /* entry points: the header button's popover, the board ⋯ row, the card's Automation popover */
  GW.pops.automation = app => ({ label: 'Automation', align: 'end', cls: 'pop-w-320', html: `<div class="pop-head"><span class="pop-title">Automation</span></div><div class="pop-body"><div class="menu-label">Board buttons</div>${AU.data.boardButtons.filter(b => b.state !== 'off').map(b => GW.mi({ n: b.name, i: b.icon, act: 'auRunFromPop', arg: b.id, disabled: !GW.can('runButtons') })).join('') || '<p class="muted" style="padding:4px 8px">No board buttons.</p>'}<div class="menu-sep"></div>${PAGES.slice(0, 5).map(([k, n, i]) => GW.mi({ n, i, act: 'openAutomation', arg: k })).join('')}<div class="menu-sep"></div>${GW.mi({ n: GW.can('automation') ? 'Create a rule' : 'See every rule', i: GW.can('automation') ? 'plus' : 'eye', act: 'openAutomation', arg: GW.can('automation') ? 'editor' : 'rules' })}${GW.mi({ n: 'Activity', i: 'history', act: 'openAutomation', arg: 'activity' })}</div>` });
  A.auRunFromPop = (app, el) => { app.closePop(false); const b = AU.data.boardButtons.find(x => x.id === el.dataset.arg); b.state = 'running'; setTimeout(() => { const did = AU.run(app, b.actions, null, b.id); b.state = 'ok'; app.update('body'); app.toast(`Ran “${b.name}”: ${did.join(', ')}.`); }, 400); };
  const baseCardAuto = GW.pops.cardAutomations;
  GW.pops.cardAutomations = (app, a, arg) => {
    const spec = baseCardAuto(app, a, arg);
    if (!(arg && arg.level) && !(a && a.dataset && a.dataset.level)) spec.html = spec.html.replace(/data-act="toastArg" data-arg="Automation opens in round 3\."/, 'data-act="openAutomation" data-arg="rules"').replace(/data-act="toastArg" data-arg="Board Admins edit rules in Automation \(round 3\)\."/g, 'data-act="openAutomation" data-arg="rules"');
    return spec;
  };
  /* the list ⋯ › Sort panel makes a daily 09:00 rule in one press */
  A.auSortDaily = (app, el) => { if (guard(app)) return; app.closePop(false); const l = GW.lists.find(x => x.id === el.dataset.arg); AU.data.rules.push({ id: 's' + Date.now().toString(36), kind: 'scheduled', on: true, by: GW.me, last: 'Never', name: `Daily sort of ${l.n}`, trigger: { t: 'schedule', every: 'day', time: '09:00', list: l.id }, actions: [{ t: 'sort', key: 'due', dir: 'asc', key2: 'name', dir2: 'asc' }] }); app.toast(`Every day at 09:00, ${l.n} is sorted by due date.`, () => { AU.data.rules.pop(); }); };
})();
