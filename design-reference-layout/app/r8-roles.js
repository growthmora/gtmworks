/* gtmworks · round 8 · A. The person on every surface.
   Inbox is per person (each item has `for`); an approval may be answered only by an Administrator or a Manager who is
   the person asked, or by any Manager and above when it spends money. Everyone else sees "Waiting on <name>".
   Private conversations: Rename, Archive and Pin only on your own, in the sidebar too. The Team chat has no composer,
   pen or Stop for a Viewer. */
(function () {
  const GW = window.GW, A = GW.acts, S = GW.screens, esc = GW.esc, icon = GW.icon, P = GW.App.prototype;

  /* ── who an item is for, and who may answer it ── */
  const forOf = i => (i && i.for) || 'omar';
  GW.forOf = forOf;
  GW.mayAnswer = i => !!i && GW.atLeast('manager') && (forOf(i) === GW.me || !!i.money);
  GW.waitingOn = i => `Waiting on ${GW.people[forOf(i)].n}`;

  /* the seed Inbox: Omar's items, plus each other person's own */
  const IB = GW.inbox;
  IB.forEach(i => { i.for = i.for || 'omar'; });
  const i2 = IB.find(i => i.id === 'i2'); if (i2) i2.money = true;
  IB.push(
    { id: 'm1', kind: 'approval', g: 'Today', who: 'copy', s: 'Copywriter asks you to approve the final price line', ctx: 'December course launch email · “Early-bird price EGP 1,450 until Dec 20”', time: '10:20', wait: true, for: 'mona' },
    { id: 'm2', kind: 'mention', g: 'Today', who: 'omar', s: 'Omar mentioned you', ctx: 'on “Excel shortcuts for accountants”', time: '08:40', open: 'card', for: 'mona' },
    { id: 'k1', kind: 'mention', g: 'Today', who: 'mona', s: 'Mona mentioned you', ctx: 'on “December course launch email”', time: '10:02', open: 'card', for: 'karim' },
    { id: 'k2', kind: 'mention', g: 'Yesterday', who: 'omar', s: 'Omar mentioned you', ctx: 'on “Excel shortcuts for accountants”', time: 'Yesterday', read: true, open: 'card', for: 'karim' },
    { id: 'n1', kind: 'mention', g: 'Yesterday', who: 'karim', s: 'Karim mentioned you', ctx: 'on “December course launch email”', time: 'Yesterday', open: 'card', for: 'nour' }
  );
  GW.inboxWaiting = () => GW.inbox.filter(i => forOf(i) === GW.me && i.wait && !i.done).length;

  /* every page that lists Inbox items sees only the signed-in person's */
  GW.personScope = fn => function (...args) {
    const all = GW.inbox; GW.inbox = all.filter(i => forOf(i) === GW.me);
    try { return fn.apply(this, args); } finally { GW.inbox = all; }
  };
  ['inbox', 'numbers', 'chats', 'search'].forEach(k => { const s = S[k]; if (!s) return; ['head', 'body', 'panel'].forEach(p => { if (typeof s[p] === 'function') s[p] = GW.personScope(s[p]); }); });
  ['astrip', 'drawer'].forEach(k => { if (P[k]) P[k] = GW.personScope(P[k]); });
  if (GW.cmdkData) GW.cmdkData = GW.personScope(GW.cmdkData);
  if (A.ibxReadAll) A.ibxReadAll = GW.personScope(A.ibxReadAll);
  /* the count on the rail and the phone menu follows the person */
  const baseRender = P.render;
  P.render = function (...a) { this.s.inboxCount = GW.inboxWaiting(); return baseRender.apply(this, a); };

  /* ── The bell is per person too: each notification has `for`; the bell, its count and its actions see only yours ── */
  if (GW.notes) {
    GW.notes.forEach(n => { n.for = n.for || 'omar'; });
    GW.notes.push(
      { id: 'nm1', k: 'mention', board: 'Content Calendar', who: 'omar', t: 'Omar mentioned you on “Excel shortcuts for accountants”', when: '3h', unread: true, card: 'k8', for: 'mona' },
      { id: 'nm2', k: 'due', board: 'Content Calendar', who: 'lead', t: '“December course launch email” is overdue', when: 'Dec 17', unread: true, card: 'k6', for: 'mona' },
      { id: 'nk1', k: 'mention', board: 'Content Calendar', who: 'mona', t: 'Mona mentioned you on “December course launch email”', when: '1h', unread: true, card: 'k6', for: 'karim' },
      { id: 'nn1', k: 'comment', board: 'Content Calendar', who: 'karim', t: 'Karim commented on “What the course page should say”', when: 'Yesterday', unread: true, for: 'nour' });
    /* round 9 · A2. Per person is in the data: every read of GW.notes goes through this one accessor, which returns
       only the signed-in person's notes. Writes through it (push, or assigning a new list) stay with that person.
       GW.notesAll is the store; nothing in the product reads it. */
    const ALL = (GW.notesAll = GW.notes.slice());
    const mine = () => { const v = ALL.filter(n => (n.for || 'omar') === GW.me);
      v.push = (...xs) => { xs.forEach(n => { n.for = n.for || 'omar'; /* round 10: a note keeps its owner; none means Omar */ if (!ALL.includes(n)) ALL.push(n); }); return Array.prototype.push.apply(v, xs); };
      return v; };
    Object.defineProperty(GW, 'notes', { configurable: true, enumerable: true, get: mine,
      set: list => { const keep = new Set(list); ALL.filter(n => (n.for || 'omar') === GW.me && !keep.has(n)).forEach(n => ALL.splice(ALL.indexOf(n), 1)); list.forEach(n => { n.for = n.for || 'omar'; if (!ALL.includes(n)) ALL.push(n); }); } });
    GW.noteScope = fn => fn; /* kept for callers; the accessor does the work now */
    const bellCount = app => { const n = GW.notes.filter(x => x.unread).length; app.root.querySelectorAll('.bell').forEach(b => { const c = b.querySelector('.count'); if (c) { c.textContent = n || ''; c.hidden = !n; } b.setAttribute('aria-label', `Notifications, ${n} unread`); }); };
    const baseAR = P.afterRender;
    P.afterRender = function (...a) { const r = baseAR.apply(this, a); bellCount(this); return r; };
    const baseRef = P.refreshPop;
    if (baseRef) P.refreshPop = function (...a) { const r = baseRef.apply(this, a); bellCount(this); return r; };
  }

  /* ── Numbers: each of Lead's steps is asked of Omar; money steps may be answered by any Manager and above ── */
  GW.NB_ASK = { Leads: { for: 'omar', money: true }, 'Cost per lead': { for: 'omar', money: true }, 'Course sales': { for: 'omar' }, Published: { for: 'omar' } };
  const baseNb = S.numbers.body;
  S.numbers.body = app => baseNb(app).replace(/(<div class="r6-next" data-next="([^"]+)">[\s\S]*?<\/p>)(<div class="od-row r7-step-a[\s\S]*?<\/div>)(<details)/g, (m, head, name, acts, det) => {
    const ask = GW.NB_ASK[name.replace(/&amp;/g, '&')]; if (!ask || GW.mayAnswer(ask)) return m;
    /* round 9: "Waiting on Omar" sits on the step's own line, so the tile ends with its figures */
    return `${head.replace(/<\/p>$/, `<span class="t-12 muted r8-waiton">${icon('clock', 12)}${esc(GW.waitingOn(ask))}</span></p>`)}${det}`; });

  /* the "You approved Lead's next step" line goes to the Inbox of the person who approved it */
  const baseYes = A.nbYes;
  A.nbYes = (app, ...r) => { const out = baseYes(app, ...r); const it = GW.inbox.find(i => i.fromNumbers && !i.for); if (it) it.for = GW.me; return out; };

  /* ── the sidebar's conversation menu: Rename, Archive and Pin only on your own ── */
  const baseRow = GW.pops.convoRow;
  GW.pops.convoRow = (app, a) => { const r = baseRow(app, a), c = GW.convos.find(x => x.id === app.mem.sideCv);
    if (c && !GW.ownConvo(GW.convoOf(c))) r.html = r.html.replace(/<button[^>]*data-act="(sidePin|sideRename|sideArchive)"[\s\S]*?<\/button>/g, '').replace(/<div class="menu-sep"><\/div>(<\/div>)$/, '$1');
    return r; };

  /* ── Colour-blind labels belong to the person, not to the shared board ── */
  GW.cbMode = GW.cbMode || {};
  const cb0 = !!GW.boardInfo.colourBlind; delete GW.boardInfo.colourBlind; if (cb0) GW.cbMode[GW.me] = true;
  Object.defineProperty(GW.boardInfo, 'colourBlind', { get: () => !!GW.cbMode[GW.me], set: v => { GW.cbMode[GW.me] = !!v; }, enumerable: false, configurable: true });
  const baseSet = GW.setRole;
  GW.setRole = r => { baseSet(r); document.documentElement.classList.toggle('cb-mode', GW.boardInfo.colourBlind); };

  /* ── The sidebar's conversations have their full records from the start, so drawing the sidebar never creates data ── */
  if (GW.convoOf) (GW.convos || []).forEach(c => GW.convoOf(c));

  /* ── Folding a project in your sidebar is yours, not the shared project's ── */
  GW.projOpen = GW.projOpen || {};
  const personalOpen = p => { if (!p || Object.getOwnPropertyDescriptor(p, 'open') && Object.getOwnPropertyDescriptor(p, 'open').get) return; const was = p.open;
    delete p.open; const S0 = id => (GW.projOpen[GW.me] = GW.projOpen[GW.me] || {}); Object.defineProperty(p, 'open', { get: () => { const m = S0(); return p.id in m ? m[p.id] : !!was; }, set: v => { S0()[p.id] = !!v; }, enumerable: false, configurable: true }); };
  (GW.projects || []).forEach(personalOpen);
  const baseFold = A.projFold;
  A.projFold = (app, el, ...r) => { personalOpen(GW.projects.find(x => x.id === el.dataset.arg)); return baseFold(app, el, ...r); };

  /* ── A board's star is the person's, not the shared board's (Home and the boards page read b.star) ── */
  GW.starOf = GW.starOf || {};
  const personalStar = b => { if (!b) return; const d = Object.getOwnPropertyDescriptor(b, 'star'); if (d && d.get) return; const was = !!b.star; delete b.star;
    const M = () => (GW.starOf[GW.me] = GW.starOf[GW.me] || {}); Object.defineProperty(b, 'star', { get: () => (b.id in M() ? M()[b.id] : (GW.me === 'omar' ? was : false)), set: v => { M()[b.id] = !!v; }, enumerable: false, configurable: true }); };
  (GW.boards.plan || []).forEach(personalStar);
  const baseStar = A.hmStar;
  A.hmStar = (app, el, ...r) => { personalStar(GW.boards.plan.find(x => x.id === el.dataset.arg)); return baseStar(app, el, ...r); };

  /* ── Team chat: a Viewer reads; no composer, no pen, no Stop ── */
  const dropBlock = (h, marker, put = '') => { const i = h.indexOf(marker); if (i < 0) return h; const re = /<\/?div\b/g; re.lastIndex = i; let d = 0, m;
    while ((m = re.exec(h))) { d += m[0] === '<div' ? 1 : -1; if (!d) { const end = h.indexOf('>', m.index) + 1; return h.slice(0, i) + put + h.slice(end); } } return h; };
  GW.dropBlock = dropBlock;
  const baseChats = S.chats.body;
  S.chats.body = app => { let h = baseChats(app); if (GW.atLeast('writer')) return h;
    h = dropBlock(h, '<div class="center-col composer-wrap">', `<div class="center-col r8-readonly"><p class="chat-note">${icon('eye')}You read this chat. Viewers don’t write in it.</p></div>`);
    return h.replace(/<button[^>]*data-act="cvStopJob"[\s\S]*?<\/button>/g, ''); };
  const baseChatsHead = S.chats.head;
  if (baseChatsHead) S.chats.head = app => { const h = baseChatsHead(app); return GW.atLeast('writer') ? h : h.replace(/<button[^>]*data-act="newChat"[\s\S]*?<\/button>/g, ''); };
})();
