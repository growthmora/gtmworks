/* The side panel, round G2: the Conversations list (#sb-recent), the Agents above it, the panel's edge, and the phone's
   drawer with its menu button. The Conversations are the state; `shown` is the order on the screen. A change redraws rows
   in place at once, and moves them only when nobody is on the list. */
(() => {
  'use strict';
  const sec = document.getElementById('sb-recent');
  const list = document.getElementById('sb-conversations');
  if (!sec || !list) return;

  /* ---------- sample data: "now" is Wednesday 23 December 2026, 11:20 AM ---------- */
  const NOW = new Date(2026, 11, 23, 11, 20);
  const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
  const ago = minutes => new Date(NOW - minutes * MIN);
  const dec = (day, hour = 12, minute = 0) => new Date(2026, 11, day, hour, minute);
  // rests: how its face looks when it has nothing to do. news: something new in its Team chat. works: busy in its Team chat.
  const AGENTS = [
    { name: 'Growth Manager', id: 'id-1', main: true }, { name: 'Creative Director', id: 'id-2' },
    { name: 'Distribution & Analytics', id: 'id-3', news: true }, { name: 'Independent Critic', id: 'id-4' },
    { name: 'Market Researcher', id: 'id-5', news: true, rests: 'asleep' },
  ];
  const [GM, CD, DA, , MR] = AGENTS;
  const SARA = { id: 'sara', name: 'Sara' };
  // state: '' (nothing to say), 'work', 'done' (finished and not opened yet). stopped: the Agent stopped mid-work to ask.
  // answered: the person dealt with its last question. by: whose it is, when not Nour's. at: when it last moved.
  const seed = () => [
    { id: 'spring', title: 'Spring launch plan, weeks 2 to 4, and the partner email', agent: GM, state: '', at: dec(23, 10, 52), pinned: true, last: 'Week 3 now starts with the partner email.' },
    { id: 'angles', title: 'Three ad angles for the June offer', agent: CD, state: '', at: ago(12), last: 'Which of the three should I draw first?' },
    { id: 'budget', title: 'Budget split by channel', agent: GM, state: '', stopped: true, at: ago(41), last: 'I need your yes before I move the search budget.' },
    { id: 'pricing', title: 'Rewrite the pricing page headline and first line', agent: CD, state: 'done', at: ago(8), tasks: true, last: 'Five headlines are ready, the second is my pick.' },
    { id: 'eid', title: 'مراجعة إعلانات العيد قبل ما تنزل يوم الخميس', agent: DA, state: 'done', at: ago(25), last: 'راجعت الإعلانات كلها، واتنين محتاجين صورة جديدة.' },
    { id: 'numbers', title: 'Weekly numbers and what to change first', agent: DA, state: 'work', at: ago(3), last: 'Reading last week\'s signups.' },
    { id: 'prices', title: 'Competitor price check', agent: MR, state: 'work', at: ago(17), last: 'Checking the fourth site.' },
    { id: 'interview', title: 'Interview questions for new leads', agent: MR, state: '', at: dec(23, 9, 5), last: 'Ten questions, the hard ones last.' },
    { id: 'content', title: 'خطة محتوى الأسبوع الجاي للصفحتين', agent: CD, state: '', at: dec(22, 16), last: 'الخطة جاهزة من السبت للخميس.' },
    { id: 'partners', title: 'Partner list for the spring campaign', agent: GM, state: '', at: dec(22, 11), last: 'Twelve partners, sorted by reach.' },
    { id: 'photos', title: 'Photo ideas for the new studio page', agent: CD, state: '', at: dec(20), last: 'Six ideas, two need a photographer.' },
    { id: 'signups', title: 'Why did signups drop on Tuesday evening?', agent: DA, state: '', at: dec(19), last: 'The form was slow for two hours.' },
    { id: 'answers', title: 'Short answers for the contact form', agent: MR, state: '', at: dec(18), last: 'Eight answers, ready to paste.' },
    { id: 'late', title: 'Reply templates for late payments', agent: GM, state: '', at: dec(14), last: 'Three templates, from gentle to firm.' },
    { id: 'news', title: 'Newsletter: May issue', agent: CD, state: '', at: dec(12), last: 'Draft two is in the folder.' },
    { id: 'contacts', title: 'Clean up the contact list', agent: DA, state: '', at: dec(9), last: 'Removed the duplicates.' },
    { id: 'survey', title: 'Survey results in one page', agent: MR, state: '', at: dec(22), snoozed: dec(24, 9), last: 'One page, four charts.' },
    { id: 'invoice', title: 'Invoice wording for the school', agent: GM, by: SARA, state: '', at: ago(26), last: 'Should the late fee be in the first line?' },
    { id: 'june', title: 'June calendar, first look', agent: CD, by: SARA, state: '', at: dec(22, 14), last: 'Four weeks, three posts in each.' },
  ];
  let chats = seed();
  const chat = id => chats.find(c => c.id === id);
  // It waits when the Agent stopped to ask, or its last message ends with a question mark. Opening it changes nothing.
  const asks = text => /[?؟][\s"'”’»)*_]*$/.test(text);
  const waits = c => c.state !== 'work' && !c.answered && (!!c.stopped || asks(c.last));
  // What the list says of it. Someone else's never asks anything of this person.
  const stateOf = c => c.by ? '' : waits(c) ? 'wait' : c.state;
  const inList = c => !c.archived && (people === 'all' || !c.by);

  /* ---------- the app's icons (reference/shell-icon.tsx) ---------- */
  const ICONS = {
    chevronDown: '<path d="M6 9l6 6 6-6"/>',
    dots: '<path d="M5.5 12h.01M12 12h.01M18.5 12h.01" stroke-width="3"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    archive: '<rect x="3.5" y="4.5" width="17" height="4" rx="1"/><path d="M5 8.5v10a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5v-10"/><path d="M10 12.5h4"/>',
    restore: '<rect x="3.5" y="4.5" width="17" height="4" rx="1"/><path d="M5 8.5v10a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5v-10"/><path d="M12 17.5v-6"/><path d="M9.5 14l2.5-2.5 2.5 2.5"/>',
    pin: '<path d="M9 4h6l-1 5.5 3 2.5v1.5H7V12l3-2.5z"/><path d="M12 13.5V20"/>',
    unpin: '<path d="M9 4h6l-1 5.5 3 2.5v1.5H7V12l3-2.5z"/><path d="M12 13.5V20"/><path d="M4.5 4.5l15 15"/>',
    unread: '<path d="M13.5 5.5H4v14.5l5-4h11v-5"/><circle cx="18.5" cy="6" r="2.5"/>',
    markRead: '<path d="M4 5.5h16v10.5H9l-5 4z"/><path d="M9 10.5l2 2 4-4"/>',
    checklist: '<path d="M4 6.5l1.5 1.5L8.5 5M4 13l1.5 1.5 3-3"/><path d="M11.5 6.5H20M11.5 13H20M11.5 19H20"/><path d="M5.5 19h.01" stroke-width="2.5"/>',
    hand: '<path d="M8 11.5V6a1.5 1.5 0 0 1 3 0v5"/><path d="M11 10.5V4.5a1.5 1.5 0 0 1 3 0v6"/><path d="M14 10.5V6a1.5 1.5 0 0 1 3 0v5.5"/><path d="M17 9.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-.6a6 6 0 0 1-4.7-2.3l-3.3-4.2a1.6 1.6 0 0 1 2.4-2.1L8 13.8"/>',
    todoNow: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" stroke="none"/>',
    passed: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 12.2l2.4 2.4 4.6-4.8"/>',
  };
  const icon = name => `<svg class="gw-icon" data-icon="${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

  /* ---------- words ---------- */
  const STATES = {
    wait: { word: 'Waiting on you', icon: 'hand' },
    done: { word: 'Finished', icon: 'passed' },
    work: { word: 'Working', icon: 'todoNow' },
  };
  const VIEWS = [['status', 'By status'], ['day', 'By day'], ['agent', 'By Agent'], ['label', 'By label'], ['person', 'By person'], ['none', 'None']];
  const PEOPLE = [['me', 'Me'], ['all', 'Everyone']];
  const HEADS = {
    pinned: 'Pinned', wait: 'Waiting on you', done: 'Finished', work: 'Working', recent: 'Recent', older: 'Older', snoozed: 'Snoozed',
    today: 'Today', yesterday: 'Yesterday', week: 'This week', month: 'This month', nolabel: 'No label', me: 'Me', sara: SARA.name,
  };
  const headOf = key => HEADS[key] || AGENTS.find(a => a.id === key)?.name || '';
  const midnight = date => new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const daysBack = date => Math.round((midnight(NOW) - midnight(date)) / DAY);
  const clock = date => date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const monthDay = date => date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const timeOf = date => daysBack(date) === 0 ? clock(date) : daysBack(date) === 1 ? 'Yesterday' : monthDay(date);
  const howLong = date => {
    const gone = NOW - date;
    return gone < MIN ? 'now' : gone < HOUR ? `${Math.floor(gone / MIN)}m` : gone < DAY ? `${Math.floor(gone / HOUR)}h` : `${Math.floor(gone / DAY)}d`;
  };
  // "tomorrow, 9:00", "2:20 PM" (today), "Monday, 9:00", "Jan 14, 9:00"
  const backAt = date => {
    const days = -daysBack(date), time = date.getHours() < 12 ? clock(date).replace(' AM', '') : clock(date);
    if (days === 0) return clock(date);
    return `${days === 1 ? 'tomorrow' : days < 7 ? date.toLocaleDateString('en-US', { weekday: 'long' }) : monthDay(date)}, ${time}`;
  };
  const capital = text => text[0].toUpperCase() + text.slice(1);

  /* ---------- the groups ---------- */
  let view = 'status';
  let people = 'me';
  let current = null;
  let shown = [];
  let pending = false;
  const folded = new Set(['status:older', 'snoozed']);
  const foldKey = key => key === 'snoozed' ? key : `${view}:${key}`;

  const groupKey = c => {
    if (c.snoozed) return 'snoozed';
    if (view === 'none') return 'all';
    if (view === 'status' && stateOf(c) === 'wait') return 'wait';
    if (c.pinned) return 'pinned';
    const days = daysBack(c.at);
    if (view === 'status') return stateOf(c) || (NOW - c.at >= 7 * DAY ? 'older' : 'recent');
    if (view === 'day') return days === 0 ? 'today' : days === 1 ? 'yesterday' : days < 7 ? 'week' : days < 31 ? 'month' : 'older';
    if (view === 'agent') return c.agent.id;
    return view === 'label' ? 'nolabel' : c.by ? c.by.id : 'me';
  };
  const ORDER = {
    status: ['wait', 'pinned', 'done', 'work', 'recent', 'older', 'snoozed'],
    day: ['pinned', 'today', 'yesterday', 'week', 'month', 'older', 'snoozed'],
    agent: ['pinned', ...AGENTS.map(a => a.id), 'snoozed'],
    label: ['pinned', 'nolabel', 'snoozed'], person: ['pinned', 'me', SARA.id, 'snoozed'], none: ['all', 'snoozed'],
  };
  const arrange = () => {
    const rows = chats.filter(inList).sort((a, b) => (view === 'none' && !!b.pinned - !!a.pinned) || b.at - a.at);
    return ORDER[view].map(key => ({ key, ids: rows.filter(c => groupKey(c) === key).map(c => c.id) })).filter(g => g.ids.length);
  };

  // What is quiet starts short. What waits, finished or works is always whole.
  const FIRST = 5, NEXT = 10;
  const opened = new Map();
  const roomOf = key => view === 'status' && (key === 'recent' || key === 'older') ? opened.get(key) || FIRST : Infinity;

  // One row to its place while the rest hold theirs: what the person did himself shows at once.
  const placeOne = id => {
    shown = shown.map(g => ({ key: g.key, ids: g.ids.filter(other => other !== id) }));
    const home = arrange().find(g => g.ids.includes(id));
    if (home) {
      let group = shown.find(g => g.key === home.key);
      if (!group) {
        group = { key: home.key, ids: [] };
        const rank = key => ORDER[view].indexOf(key);
        const next = shown.findIndex(g => rank(g.key) > rank(home.key));
        shown.splice(next < 0 ? shown.length : next, 0, group);
      }
      const before = home.ids.slice(0, home.ids.indexOf(id)).reverse().find(other => group.ids.includes(other));
      group.ids.splice(before ? group.ids.indexOf(before) + 1 : 0, 0, id);
    }
    shown = shown.filter(g => g.ids.length);
  };

  /* ---------- holding the order ---------- */
  let hoverIn = false;
  let layerOpen = false; // a menu, the sheet or the dialog
  const keyboardIn = () => sec.contains(document.activeElement) && document.activeElement.matches(':focus-visible');
  const held = () => hoverIn || layerOpen || keyboardIn();
  const settle = () => setTimeout(() => {
    if (!pending || held()) return;
    pending = false; shown = arrange(); paint(true);
  });
  // own: the id of the row the person acted on; nothing for a change that came from an Agent.
  const changed = own => {
    if (!held()) { pending = false; shown = arrange(); }
    else { if (own) placeOne(own); pending = true; }
    paint(true);
  };

  /* ---------- drawing ---------- */
  const groupEls = new Map(), rowEls = new Map();
  const make = (tag, className, html) => { const el = document.createElement(tag); if (className) el.className = className; if (html) el.innerHTML = html; return el; };
  const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };

  const groupEl = key => {
    if (groupEls.has(key)) return groupEls.get(key);
    const el = make('div', 'cl-group');
    el.dataset.key = key;
    if (key === 'all') el.innerHTML = '<ul aria-label="Conversations"></ul>';
    else {
      el.innerHTML = `<h3><button type="button" class="cl-head" data-act="fold" aria-controls="cl-list-${key}"><span class="cl-head__t" id="cl-head-${key}"></span><span class="cl-head__n"></span>${icon('chevronDown')}</button></h3><ul id="cl-list-${key}" aria-labelledby="cl-head-${key}"></ul><button type="button" class="cl-showmore" data-act="show-more" hidden>Show more</button>`;
      el.querySelector('.cl-head__t').textContent = headOf(key);
    }
    groupEls.set(key, el);
    return el;
  };
  const rowEl = id => {
    if (rowEls.has(id)) return rowEls.get(id);
    const el = make('li', 'cl-row', `<a class="cl-link" href="#" data-act="open"><span class="cl-title" dir="auto"></span><span class="cl-meta"><span class="cl-who" hidden></span><span class="cl-sub"></span><span class="cl-end"></span></span></a><div class="cl-acts"><button type="button" class="cl-done"></button><button type="button" class="cl-more" data-act="more" aria-haspopup="menu" aria-expanded="false" aria-label="More">${icon('dots')}</button></div>`);
    el.dataset.id = id;
    rowEls.set(id, el);
    return el;
  };

  // What stands at the end of line two. The group's head may have said the word already.
  const endOf = (c, key) => {
    const pin = c.pinned && key !== 'pinned' ? icon('pin') : '', state = stateOf(c);
    if (c.snoozed) return { tone: '', html: capital(backAt(c.snoozed)) };
    if (c.by && waits(c)) return { tone: '', html: `${pin}<span>Waiting on ${c.by.name}</span>` };
    if (state) {
      const s = STATES[state];
      return key === state
        ? { tone: `is-${state}`, html: `<span class="sr-only">${s.word}, </span>${pin}${icon(s.icon)}<span>${howLong(c.at)}</span>` }
        : { tone: `is-${state}`, html: `${pin}${icon(s.icon)}<span>${s.word}</span>` };
    }
    return { tone: '', html: pin + (key === 'yesterday' ? '' : `<span>${timeOf(c.at)}</span>`) };
  };
  const faceOfPerson = person => `<span class="me__av" aria-hidden="true">${person.name[0]}</span>`;
  const drawRow = (c, key) => {
    const el = rowEl(c.id), link = el.firstElementChild, sub = el.querySelector('.cl-sub'), end = el.querySelector('.cl-end'), done = el.querySelector('.cl-done');
    const byAgent = key === c.agent.id, now = endOf(c, key), sig = now.tone + now.html;
    setText(el.querySelector('.cl-title'), c.title);
    setText(sub, byAgent ? c.last : c.agent.name);
    const face = el.querySelector('.fw') || sub.parentNode.insertBefore(faceOf(c.agent), sub);
    face.hidden = byAgent; // the Agent's face goes with its name
    const who = el.querySelector('.cl-who');
    who.hidden = !c.by || key === c.by.id;
    if (c.by && !who.firstChild) who.innerHTML = `${faceOfPerson(c.by)}<span class="sr-only">${c.by.name}, </span>`;
    if (byAgent) sub.dir = 'auto'; else sub.removeAttribute('dir');
    if (end.dataset.sig !== sig) {
      end.className = `cl-end ${now.tone}${end.dataset.sig === undefined ? '' : ' is-fresh'}`;
      end.innerHTML = now.html; end.dataset.sig = sig;
    }
    el.classList.toggle('is-unread', stateOf(c) === 'done');
    el.classList.toggle('is-snoozed', !!c.snoozed);
    if (current === c.id) link.setAttribute('aria-current', 'true'); else link.removeAttribute('aria-current');
    done.dataset.act = c.snoozed ? 'unsnooze' : 'done';
    setText(done, c.snoozed ? 'Unsnooze' : 'Done');
    done.hidden = !!c.by && !c.snoozed; // Done would archive it for its owner as well
    return el;
  };
  const inOrder = (parent, children) => {
    let at = parent.firstChild;
    for (const el of children) { if (el === at) at = at.nextSibling; else parent.insertBefore(el, at); }
    while (at) { const next = at.nextSibling; at.remove(); at = next; }
  };

  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const movers = () => [...sec.querySelectorAll('.cl-row, .cl-head, .cl-showmore, .sb-all')].filter(el => el.offsetParent);
  const token = name => getComputedStyle(sec).getPropertyValue(name).trim();
  const milliseconds = value => parseFloat(value) * (/ms$/.test(value) ? 1 : 1000) || 0;
  const paint = animate => {
    const was = new Map();
    if (animate) for (const el of movers()) was.set(el, { top: el.getBoundingClientRect().top, home: el.closest('.cl-group')?.dataset.key });
    const focus = sec.contains(document.activeElement) ? document.activeElement : null;
    inOrder(list, shown.map(g => {
      const el = groupEl(g.key), ul = el.querySelector('ul'), head = el.querySelector('.cl-head');
      inOrder(ul, g.ids.slice(0, roomOf(g.key)).map(id => drawRow(chat(id), g.key)));
      if (head) {
        const open = !folded.has(foldKey(g.key));
        setText(head.querySelector('.cl-head__n'), String(g.ids.length));
        head.setAttribute('aria-expanded', String(open)); ul.hidden = !open;
        el.querySelector('.cl-showmore').hidden = !open || g.ids.length <= roomOf(g.key);
      }
      return el;
    }));
    if (!shown.length) list.append(make('p', 'sb-empty', 'No conversations'));
    if (focus && focus !== document.activeElement && focus.isConnected) quietFocus(focus);
    drawHead(); drawAgents(); drawMenuButton();
    if (card.dataset.id) { const c = chat(card.dataset.id); if (c && rowEls.get(c.id)?.offsetParent) fillCard(c); else hideCard(); }
    if (!animate) return;
    // A short slide: a neighbour travels the distance it moved, a row that changed groups arrives from close by.
    const options = { duration: milliseconds(token('--gw-dur')), easing: token('--gw-ease-out') || 'ease-out' };
    for (const el of movers()) {
      const from = was.get(el), home = el.closest('.cl-group')?.dataset.key;
      const travel = from ? from.top - el.getBoundingClientRect().top : 0;
      const arrives = !from || from.home !== home || Math.abs(travel) > 120;
      if (from && !travel && !arrives) continue;
      const shift = calm.matches ? 0 : arrives ? Math.sign(travel || -1) * 12 : travel;
      if (!shift && !arrives) continue;
      el.animate([{ transform: `translateY(${shift}px)`, opacity: arrives ? 0 : 1 }, { transform: 'none', opacity: 1 }], options);
    }
  };

  /* ---------- the section's head ---------- */
  const [foldBtn, readBtn, viewBtn] = ['[data-act="section"]', '[data-act="read-all"]', '[data-act="view"]'].map(s => sec.querySelector(s));
  const badge = sec.querySelector('.lcount');
  const having = state => chats.filter(c => stateOf(c) === state && !c.archived && !c.snoozed);
  const unread = () => having('done');
  const drawHead = () => {
    const n = unread().length;
    readBtn.hidden = !n;
    badge.hidden = !n || (view === 'status' && !list.hidden); // the open groups each carry their own
    badge.title = `${n} unread`; badge.firstElementChild.textContent = n; badge.lastElementChild.textContent = `${n} unread`;
    readBtn.setAttribute('aria-label', `Mark all ${n} as read`);
    viewBtn.classList.toggle('is-on', view !== 'status' || people !== 'me');
  };

  /* ---------- an Agent's still face: in a row, in the card and in the phone's sheet. Its size is the place's own ---------- */
  const faceOf = agent => {
    const face = cells.get(agent.id).querySelector('.fw').cloneNode(true);
    face.querySelectorAll('.dot, .f-glow, .f-flows, .f-core, .f-swirl').forEach(el => el.remove());
    const orb = face.querySelector('.face');
    orb.classList.replace('face--live', 'face--still'); orb.dataset.state = 'idle';
    return face;
  };

  /* ---------- the facts of a Conversation, in the card and in the phone's sheet ---------- */
  const facts = c => {
    const el = make('div', 'cl-facts', '<p class="cl-facts__t" dir="auto"></p><p class="cl-facts__by"><span class="cl-facts__who"><bdi></bdi></span><span class="cl-end"></span></p><p class="cl-facts__last" dir="auto"></p>');
    el.querySelector('.cl-facts__t').textContent = c.title;
    el.querySelector('bdi').textContent = c.by ? `${c.agent.name} · ${c.by.name}` : c.agent.name;
    el.querySelector('.cl-facts__who').prepend(faceOf(c.agent));
    el.querySelector('.cl-facts__last').textContent = c.last;
    const end = el.querySelector('.cl-end'), state = stateOf(c), s = STATES[state];
    if (c.snoozed) end.textContent = `Snoozed until ${backAt(c.snoozed)}`;
    else if (c.by && waits(c)) end.textContent = `Waiting on ${c.by.name} · ${howLong(c.at)}`;
    else if (s) { end.classList.add(`is-${state}`); end.innerHTML = `${icon(s.icon)}<span>${s.word} · ${howLong(c.at)}</span>`; }
    else end.textContent = timeOf(c.at);
    if (c.tasks && state !== 'work' && state !== 'wait') el.append(make('p', 'cl-facts__tasks', `${icon('checklist')}<span>Tasks completed</span>`));
    return el;
  };

  /* ---------- the layer, and the card on hover ---------- */
  const phone = matchMedia('(max-width: 767px)');
  const layer = make('div', 'gw cl-layer');
  const card = make('div', 'cl-card');
  card.id = 'cl-card'; card.setAttribute('role', 'tooltip'); card.hidden = true;
  layer.append(card);
  document.body.append(layer);

  let cardTimer = 0, cardLeft = -1e4, hoverRow = null, quiet = false;
  const fillCard = c => {
    card.replaceChildren(facts(c));
    const row = rowEls.get(c.id).getBoundingClientRect(), panel = document.getElementById('sidebar').getBoundingClientRect();
    card.style.left = `${Math.round(panel.right + 8)}px`;
    card.style.top = `${Math.round(Math.max(8, Math.min(row.top, innerHeight - card.offsetHeight - 8)))}px`;
  };
  const showCard = row => {
    if (phone.matches || layerOpen || !row.isConnected) return;
    const c = chat(row.dataset.id), fresh = card.hidden;
    if (!c) return;
    sec.querySelector('[aria-describedby="cl-card"]')?.removeAttribute('aria-describedby');
    card.dataset.id = c.id; card.hidden = false; card.classList.toggle('is-in', fresh);
    fillCard(c);
    row.firstElementChild.setAttribute('aria-describedby', 'cl-card');
  };
  const hideCard = () => {
    clearTimeout(cardTimer);
    if (card.hidden) return;
    card.hidden = true; delete card.dataset.id; cardLeft = performance.now();
    sec.querySelector('[aria-describedby="cl-card"]')?.removeAttribute('aria-describedby');
  };
  const quietFocus = el => { quiet = true; el.focus({ preventScroll: true }); quiet = false; };

  const touched = event => { if (event.pointerType === 'touch') document.documentElement.classList.add('cl-touch'); return event.pointerType === 'touch'; };
  addEventListener('pointerdown', touched, true);
  sec.addEventListener('pointerenter', event => { if (!touched(event)) hoverIn = true; });
  sec.addEventListener('pointerleave', () => { hoverIn = false; hoverRow = null; hideCard(); settle(); });
  const rest = event => {
    if (event.pointerType === 'touch') return;
    const row = event.target.closest('.cl-row');
    if (row === hoverRow) return;
    hoverRow = row;
    clearTimeout(cardTimer);
    if (!row) { hideCard(); return; }
    // The next row swaps the card at once, across a group's head too.
    if (!card.hidden || performance.now() - cardLeft < 300) showCard(row);
    else cardTimer = setTimeout(() => showCard(row), 400);
  };
  // The move as well: after a scroll the pointer may still rest on the same row.
  for (const type of ['pointerover', 'pointermove']) sec.addEventListener(type, rest);
  sec.addEventListener('focusin', event => {
    const row = event.target.closest('.cl-row');
    if (quiet || !event.target.matches(':focus-visible')) return;
    clearTimeout(cardTimer);
    if (!row) { hideCard(); return; }
    // After the scroll that focus itself may cause, which would close it.
    if (card.dataset.id !== row.dataset.id) cardTimer = setTimeout(() => showCard(row), 80);
  });
  sec.addEventListener('focusout', event => {
    if (!sec.contains(event.relatedTarget) && !hoverRow) hideCard();
    settle();
  });
  const scroller = sec.closest('.sb-scroll');
  scroller.addEventListener('scroll', () => {
    hideCard(); hoverRow = null; cardLeft = -1e4;
    closeMenu();
  }, { passive: true });
  addEventListener('resize', () => { hideCard(); closeMenu(); });

  /* ---------- menus ---------- */
  let menu = null, menuBtn = null;
  const released = () => { layerOpen = false; hoverIn = sec.matches(':hover') && !document.documentElement.classList.contains('cl-touch'); settle(); };
  const closeMenu = back => {
    if (!menu) return;
    const btn = menuBtn;
    menu.remove(); menu = menuBtn = null;
    btn.setAttribute('aria-expanded', 'false'); btn.closest('.cl-row')?.classList.remove('is-open');
    if (back && btn.isConnected) quietFocus(btn);
    released();
  };
  const openMenu = (btn, label, html, pick) => {
    const again = menuBtn === btn;
    closeMenu();
    if (again) return;
    hideCard();
    layerOpen = true; menuBtn = btn;
    btn.setAttribute('aria-expanded', 'true'); btn.closest('.cl-row')?.classList.add('is-open');
    menu = make('div', 'menu', html);
    menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', label);
    layer.append(menu);
    const at = btn.getBoundingClientRect(), high = menu.offsetHeight, wide = menu.offsetWidth;
    menu.style.left = `${Math.max(16, at.right - wide)}px`;
    menu.style.top = `${at.bottom + 4 + high > innerHeight - 8 ? Math.max(8, at.top - 4 - high) : at.bottom + 4}px`;
    menu.addEventListener('click', event => { const item = event.target.closest('.menu__item'); if (item) { closeMenu(true); pick(item.dataset.pick, event.detail === 0); } });
    menu.addEventListener('keydown', event => {
      const items = [...menu.querySelectorAll('.menu__item')], i = items.indexOf(document.activeElement);
      const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: items.length - 1 }[event.key];
      if (to !== undefined) { event.preventDefault(); items[(to + items.length) % items.length].focus(); }
      else if (event.key === 'Tab') { event.preventDefault(); closeMenu(true); }
    });
    (menu.querySelector('[aria-checked="true"]') || menu.querySelector('.menu__item')).focus({ preventScroll: true });
  };
  document.addEventListener('pointerdown', event => { if (menu && !menu.contains(event.target) && !menuBtn.contains(event.target)) closeMenu(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') { if (menu) { event.preventDefault(); closeMenu(true); } else if (!card.hidden) hideCard(); else if (drawerOpen() && !document.querySelector('dialog[open]')) setDrawer(false, true); } });

  // Done stands on the row itself on a computer, so there it is not said again.
  const actionsOf = (c, all) => [
    (all || c.snoozed) && !c.by && ['done', 'archive', 'Done'],
    all && c.snoozed && ['unsnooze', 'restore', 'Unsnooze'],
    !c.snoozed && ['pin', c.pinned ? 'unpin' : 'pin', c.pinned ? 'Unpin' : 'Pin'],
    !c.snoozed && !c.by && stateOf(c) === '' && ['unread', 'unread', 'Mark as unread'],
    stateOf(c) === 'done' && ['read', 'markRead', 'Mark as read'],
    ['snooze', 'clock', c.snoozed ? 'Change snooze…' : 'Snooze…'],
  ].filter(Boolean);
  const itemsHtml = (actions, role) => actions.map(([pick, mark, word]) => `<button type="button" class="menu__item"${role} data-pick="${pick}">${icon(mark)}<span class="menu__t">${word}</span></button>`).join('');

  /* ---------- the phone's sheet ---------- */
  const openSheet = (c, btn) => {
    hideCard();
    const sheet = make('dialog', 'gw cl-sheet', `<div class="cl-sheet__head"><button type="button" class="ibtn" data-pick="close" aria-label="Close">${icon('x')}</button></div><div class="cl-sheet__list">${itemsHtml(actionsOf(c, true), '')}</div>`);
    sheet.setAttribute('aria-label', c.title);
    sheet.firstElementChild.prepend(facts(c));
    let picked = '', byKey = false;
    sheet.addEventListener('click', event => {
      const item = event.target.closest('[data-pick]');
      if (item) { picked = item.dataset.pick; byKey = event.detail === 0; sheet.close(); }
      else if (event.target === sheet && event.clientY < sheet.getBoundingClientRect().top) sheet.close();
    });
    sheet.addEventListener('close', () => { sheet.remove(); if (btn.isConnected) quietFocus(btn); released(); if (picked && picked !== 'close') act(picked, c.id, byKey); });
    document.body.append(sheet);
    layerOpen = true;
    sheet.showModal();
    sheet.querySelector('.menu__item').focus({ preventScroll: true });
  };

  /* ---------- the toast, in the app's own host ---------- */
  const host = document.querySelector('.toast-host') || layer;
  let toastTimer = 0;
  const toast = (words, undo) => {
    clearTimeout(toastTimer);
    host.replaceChildren();
    const el = make('div', 'toast', '<span></span>');
    el.firstElementChild.textContent = words;
    const leave = () => { clearTimeout(toastTimer); el.classList.add('is-leaving'); setTimeout(() => el.remove(), 140); };
    if (undo) {
      const btn = make('button', 'toast__act cl-undo', 'Undo');
      btn.type = 'button';
      btn.addEventListener('click', event => { leave(); undo(event.detail === 0); }, { once: true });
      el.append(btn);
    }
    host.append(el);
    toastTimer = setTimeout(leave, 6000);
  };

  /* ---------- the app's snooze dialog (reference/conversation-snooze.tsx) ---------- */
  const local = date => new Date(date - date.getTimezoneOffset() * MIN).toISOString().slice(0, 16);
  const openSnooze = (id, byKey) => {
    const c = chat(id);
    const monday = dec(23 + ((8 - NOW.getDay()) % 7 || 7), 9);
    const presets = [['Later today', 'In 3 hours', new Date(+NOW + 3 * HOUR)], ['Tomorrow at 9:00', '', dec(24, 9)], ['Next week', 'Its first day at 9:00', monday]];
    const box = make('dialog', 'gw modal modal--sm cf-dlg sn-dlg', `<div class="modal__inner">
      <header class="modal__head"><div class="modal__titles"><h2 class="modal__title" id="sn-title">Snooze conversation</h2><p class="modal__sub sn-chat" id="sn-sub" dir="auto">It leaves your list and comes back then, or sooner when its Agent replies.</p></div><button type="button" class="ibtn" data-close aria-label="Close">${icon('x')}</button></header>
      <div class="modal__body sn-body"><p class="sn-chat-title" dir="auto"></p>
        <div class="sn-presets">${presets.map(([word, note], i) => `<button type="button" class="sn-preset" data-preset="${i}"><span class="sn-preset__t">${word}</span>${note && `<span class="sn-preset__note">${note}</span>`}</button>`).join('')}</div>
        <div class="sn-pick"><label class="sn-label" for="sn-at">Or pick a date and time</label><div class="sn-pick__row"><input id="sn-at" class="set-input sn-input" type="datetime-local" aria-label="Date and time" min="${local(NOW)}"><button type="button" class="btn btn--primary" data-go disabled>Snooze</button></div></div>
        <p class="set-err" role="alert" hidden>Pick a time in the future.</p></div>
      <footer class="modal__foot modal__foot--end"><button type="button" class="btn btn--secondary" data-close>Cancel</button></footer></div>`);
    box.setAttribute('aria-labelledby', 'sn-title'); box.setAttribute('aria-describedby', 'sn-sub');
    box.querySelector('.sn-chat-title').textContent = c.title;
    const input = box.querySelector('input'), go = box.querySelector('[data-go]'), error = box.querySelector('.set-err');
    let until = null;
    const pick = date => { if (!(date > NOW)) { error.hidden = false; return; } until = date; box.close(); };
    input.addEventListener('input', () => { go.disabled = !input.value; error.hidden = true; });
    input.addEventListener('keydown', event => { if (event.key === 'Enter' && input.value) { event.preventDefault(); pick(new Date(input.value)); } });
    box.addEventListener('click', event => {
      const preset = event.target.closest('[data-preset]');
      if (preset) pick(presets[preset.dataset.preset][2]);
      else if (event.target.closest('[data-go]')) pick(new Date(input.value));
      else if (event.target.closest('[data-close]')) box.close();
    });
    box.addEventListener('close', () => {
      box.remove();
      if (until) {
        const before = c.snoozed, next = neighbour(id);
        c.snoozed = until;
        changed(id);
        toast(`Snoozed until ${backAt(until)}`, back => { c.snoozed = before; changed(id); if (back) focusRow(id); });
        if (byKey) focusRow(next);
      } else { const more = rowEls.get(id)?.querySelector('.cl-more'); if (more?.isConnected) quietFocus(more); }
      released();
    });
    document.body.append(box);
    layerOpen = true; hideCard();
    box.showModal();
  };

  /* ---------- what a row can do ---------- */
  const visibleRows = () => [...list.querySelectorAll('.cl-row')].filter(el => el.offsetParent).map(el => el.dataset.id);
  const neighbour = id => { const ids = visibleRows(), i = ids.indexOf(id); return ids[i + 1] || ids[i - 1]; };
  const focusRow = id => { const row = rowEls.get(id); if (row?.offsetParent) row.firstElementChild.focus(); else foldBtn.focus(); };
  const act = (what, id, byKey) => {
    const c = chat(id);
    if (!c) return;
    if (what === 'open') { current = id; currentAgent = null; if (c.state === 'done') c.state = ''; changed(); }
    if (what === 'done') {
      const next = neighbour(id);
      hideCard();
      c.archived = true; changed(id);
      toast('Archived', back => { c.archived = false; changed(id); if (back) focusRow(id); });
      if (byKey) focusRow(next);
    }
    if (what === 'unsnooze') {
      const until = c.snoozed;
      c.snoozed = null; changed(id);
      toast('Unsnoozed', back => { c.snoozed = until; changed(id); if (back) focusRow(id); });
      if (byKey) focusRow(id);
    }
    if (what === 'pin') { c.pinned = !c.pinned; changed(id); }
    if (what === 'read') { c.state = ''; changed(); }
    if (what === 'unread') { c.state = 'done'; changed(); }
    if (what === 'snooze') openSnooze(id, byKey);
  };
  // The person's own message answers the open Conversation: its Agent goes back to work.
  const box = document.querySelector('.composer__input'), send = document.querySelector('.composer__send');
  const answer = () => {
    const c = chat(current);
    if (!c || !box.value.trim()) return;
    box.value = ''; send.disabled = true;
    if (!c.by) { Object.assign(c, { state: 'work', stopped: false, answered: true, at: NOW }); changed(); }
  };
  box.addEventListener('input', () => { send.disabled = !current || !box.value.trim(); });
  box.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && current) { event.preventDefault(); answer(); } });
  send.addEventListener('click', answer);

  sec.addEventListener('click', event => {
    const el = event.target.closest('[data-act]');
    if (!el) return;
    const what = el.dataset.act, byKey = event.detail === 0, id = el.closest('.cl-row')?.dataset.id;
    if (what === 'open') event.preventDefault();
    if (what === 'fold') {
      const key = foldKey(el.closest('.cl-group').dataset.key);
      if (!folded.delete(key)) { folded.add(key); opened.delete(el.closest('.cl-group').dataset.key); }
      paint(true);
    } else if (what === 'show-more') {
      const { key } = el.closest('.cl-group').dataset, ul = el.previousElementSibling, was = ul.children.length;
      opened.set(key, roomOf(key) + NEXT);
      paint(true);
      if (byKey) ul.children[was].firstElementChild.focus();
    } else if (what === 'section') {
      const open = list.hidden;
      list.hidden = !open; el.setAttribute('aria-expanded', String(open)); el.title = open ? 'Fold Conversations' : 'Open Conversations';
      drawHead();
    } else if (what === 'read-all') {
      const rows = unread();
      rows.forEach(c => { c.state = ''; });
      if (byKey) quietFocus(foldBtn);
      changed();
      toast(`${rows.length} marked as read`);
    } else if (what === 'view') {
      const choices = (label, all, now) => `<div role="group" aria-label="${label}"><div class="menu__label" aria-hidden="true">${label}</div>${all.map(([key, word]) => `<button type="button" class="menu__item" role="menuitemradio" aria-checked="${key === now}" data-pick="${label}:${key}"><span class="sb-viewpop__mark">${key === now ? icon('check') : ''}</span><span class="menu__t">${word}</span></button>`).join('')}</div>`;
      openMenu(el, 'View options for Conversations', `${choices('Group', VIEWS, view)}<div class="menu__sep"></div>${choices('People', PEOPLE, people)}`, pick => {
        const [what, key] = pick.split(':');
        if (what === 'Group') view = key; else people = key;
        opened.clear(); pending = false; shown = arrange(); paint(false);
      });
    } else if (what === 'more') {
      const c = chat(id);
      if (phone.matches) openSheet(c, el);
      else openMenu(el, 'More', itemsHtml(actionsOf(c, document.documentElement.classList.contains('cl-touch')), ' role="menuitem"'), (pick, key) => act(pick, id, key));
    } else act(what, id, byKey);
  });

  /* ---------- the Agents: names, or one line of faces ---------- */
  const crewSec = document.querySelector('[aria-labelledby="lbl-agents"]'), crewList = document.getElementById('sb-agents');
  const namesBtn = crewSec.querySelector('.sb-fold');
  const cells = new Map([...crewList.children].map(cell => [cell.querySelector('.agent-tile').dataset.agent, cell]));
  const ALL_FIT = 8, FEW = 6;
  let crew = AGENTS, crewShown = [], currentAgent = GM.id, wholeCrew = false, namesPicked = null, crewPending = false, crewHover = false;
  const namesOn = () => namesPicked ?? !phone.matches; // the phone starts with the faces
  const moreCell = make('li', 'cl-crewmore', '<button type="button" class="cl-showmore"></button>');
  const crewState = agent => {
    const own = chats.filter(c => c.agent === agent && !c.archived && !c.snoozed).map(stateOf);
    return own.includes('wait') ? 'wait' : agent.works || own.includes('work') ? 'work' : '';
  };
  // The main one, the open one and each that waits, works or has something new; then the rest, in the company's order.
  const fewOf = () => {
    if (crew.length <= ALL_FIT) return crew;
    const keep = new Set(crew.filter(a => a.main || a.news || a.id === currentAgent || crewState(a)));
    for (const agent of crew) if (keep.size < FEW) keep.add(agent);
    return crew.filter(a => keep.has(a));
  };
  const drawCell = agent => {
    const cell = cells.get(agent.id), tile = cell.firstElementChild, text = tile.querySelector('.agent-tile__text'), state = crewState(agent);
    const mood = { wait: 'waiting', work: 'working' }[state] || agent.rests || 'idle';
    const words = STATES[state]?.word || capital(mood);
    tile.querySelector('.face').dataset.state = mood;
    tile.querySelector('.fw > .dot').className = `dot dot--${mood}`;
    tile.title = `${agent.name} · Team chat · ${words}`;
    tile.setAttribute('aria-label', `${agent.name}${agent.main ? ', Main' : ''} · Team chat · ${words}${agent.news ? ' · New' : ''}`);
    if (currentAgent === agent.id) tile.setAttribute('aria-current', 'true'); else tile.removeAttribute('aria-current');
    let news = tile.querySelector('.agent-tile__news');
    if (!news) { news = make('span', 'sb-unread sb-unread--dot agent-tile__news'); text.append(news); }
    news.hidden = !agent.news;
    return cell;
  };
  const crewHeld = () => crewHover || (crewSec.contains(document.activeElement) && document.activeElement.matches(':focus-visible'));
  const drawAgents = own => {
    const names = namesOn(), focus = crewSec.contains(document.activeElement) ? document.activeElement : null;
    crewList.classList.toggle('is-faces', !names);
    namesBtn.setAttribute('aria-expanded', String(names)); namesBtn.title = names ? 'Show faces' : 'Show names';
    crew.forEach(drawCell);
    // Nobody's place changes under the pointer.
    crewPending = !own && crewShown.length > 0 && crewHeld();
    if (!crewPending) {
      const few = fewOf();
      crewShown = !names ? [...few, ...crew.filter(a => !few.includes(a))] : wholeCrew ? crew : few;
    }
    const button = moreCell.firstElementChild, rest = crew.length - fewOf().length;
    setText(button, wholeCrew ? 'Show less' : `${crew.length - crewShown.length} more`);
    button.setAttribute('aria-expanded', String(wholeCrew));
    inOrder(crewList, [...crewShown.map(a => cells.get(a.id)), ...(names && rest ? [moreCell] : [])]);
    if (focus && focus !== document.activeElement && focus.isConnected) quietFocus(focus);
  };
  const crewSettle = () => setTimeout(() => { if (crewPending && !crewHeld()) drawAgents(); });
  crewSec.addEventListener('pointerenter', event => { crewHover = event.pointerType !== 'touch'; });
  crewSec.addEventListener('pointerleave', () => { crewHover = false; crewSettle(); });
  crewSec.addEventListener('focusout', crewSettle);
  crewSec.addEventListener('click', event => {
    const tile = event.target.closest('.agent-tile');
    if (tile) {
      event.preventDefault();
      currentAgent = tile.dataset.agent; current = null;
      AGENTS.concat(crew).find(a => a.id === currentAgent).news = false;
      paint(false);
    } else if (event.target.closest('.sb-fold')) {
      namesPicked = !namesOn(); wholeCrew = false; crewList.scrollLeft = 0;
      drawAgents(true);
      crewList.animate([{ opacity: 0 }, { opacity: 1 }], { duration: milliseconds(token('--gw-dur')), easing: token('--gw-ease-out') || 'ease-out' });
    } else if (event.target.closest('.cl-showmore')) { wholeCrew = !wholeCrew; drawAgents(true); }
    else if (event.target.closest('a')) event.preventDefault();
  });

  /* ---------- the panel's edge: drag, arrow keys, double-click ---------- */
  const panel = document.getElementById('sidebar'), edge = panel.querySelector('.cl-edge'), KEPT = 'gw-panel-w';
  const LEAST = 248, MOST = 420;
  const readWidth = () => edge.setAttribute('aria-valuenow', String(panel.offsetWidth));
  const setWidth = (width, keep) => {
    hideCard(); closeMenu();
    const root = document.documentElement.style;
    if (width === null) root.removeProperty('--cl-panel'); else root.setProperty('--cl-panel', `${Math.round(Math.max(LEAST, Math.min(MOST, width)))}px`);
    readWidth();
    if (!keep) return;
    try { if (width === null) localStorage.removeItem(KEPT); else localStorage.setItem(KEPT, String(panel.offsetWidth)); } catch { /* a page with no storage keeps it until it closes */ }
  };
  let drag = null;
  edge.addEventListener('pointerdown', event => {
    if (event.button) return;
    edge.setPointerCapture(event.pointerId);
    drag = { x: event.clientX, width: panel.offsetWidth, moved: false };
  });
  edge.addEventListener('pointermove', event => {
    if (!drag || (!drag.moved && Math.abs(event.clientX - drag.x) < 2)) return;
    drag.moved = true; document.documentElement.classList.add('cl-dragging');
    setWidth(drag.width + event.clientX - drag.x);
  });
  edge.addEventListener('lostpointercapture', () => {
    document.documentElement.classList.remove('cl-dragging');
    if (drag?.moved) setWidth(panel.offsetWidth, true);
    drag = null;
  });
  edge.addEventListener('dblclick', () => setWidth(null, true));
  edge.addEventListener('keydown', event => {
    const step = event.shiftKey ? 32 : 8, now = panel.offsetWidth;
    const to = { ArrowLeft: now - step, ArrowRight: now + step, Home: LEAST, End: MOST }[event.key];
    if (to !== undefined) { event.preventDefault(); setWidth(to, true); }
  });
  addEventListener('resize', readWidth);

  /* ---------- the phone's drawer, and what its button says while it is closed ---------- */
  const menuButton = document.querySelector('.mobile-menu'), scrim = document.querySelector('.scrim'), behind = document.querySelectorAll('.shell, .shell-tabbar');
  const waitingMark = menuButton.querySelector('.cl-waiting'), doneMark = menuButton.querySelector('.mobile-menu__dot');
  const drawerOpen = () => phone.matches && panel.classList.contains('is-open');
  const syncDrawer = () => {
    const open = drawerOpen();
    scrim.hidden = !open; menuButton.setAttribute('aria-expanded', String(open));
    behind.forEach(el => { el.inert = open; });
  };
  const setDrawer = (open, byKey) => {
    closeMenu(); hideCard();
    panel.classList.toggle('is-open', open);
    syncDrawer();
    if (open) { panel.tabIndex = -1; panel.focus({ preventScroll: true }); } else if (byKey) quietFocus(menuButton); else document.activeElement.blur();
  };
  const drawMenuButton = () => {
    const waiting = having('wait').length, done = unread().length;
    waitingMark.hidden = !waiting; setText(waitingMark, String(waiting));
    doneMark.hidden = !!waiting || !done;
    menuButton.setAttribute('aria-label', `Open menu${waiting ? `, ${waiting} waiting on you` : done ? `, ${done} finished` : ''}`);
  };
  menuButton.addEventListener('click', () => setDrawer(true));
  scrim.addEventListener('click', () => setDrawer(false));
  phone.addEventListener('change', () => { syncDrawer(); drawAgents(true); });

  /* ---------- the review page's buttons ---------- */
  const tell = message => { if (parent !== window) parent.postMessage(message, '*'); };
  const report = () => tell({ cl: 'state', quiet: !!busyDay, many: crew !== AGENTS });
  let script = [], busyDay = null;
  const stop = () => {
    script.forEach(clearTimeout); script = [];
    closeMenu(); document.querySelectorAll('dialog[open]').forEach(d => d.close()); hideCard(); host.replaceChildren();
  };
  const play = () => {
    stop();
    chats = seed(); busyDay = null; current = null; pending = false; shown = arrange(); paint(false); report();
    if (scroller.getBoundingClientRect().bottom - sec.getBoundingClientRect().top < 300) sec.scrollIntoView();
    const step = (wait, id, change) => setTimeout(() => { Object.assign(chat(id), { at: NOW, answered: false, stopped: false }, change); changed(); }, wait);
    script = [
      step(1500, 'prices', { state: 'done', last: 'All the prices are in one table.' }),
      step(4000, 'numbers', { state: 'done', last: 'Should I count the trial signups too?' }),
      step(6500, 'survey', { snoozed: null }),
      setTimeout(() => tell('cl:played'), 7000),
    ];
  };
  // Nobody waits and nothing is finished; the second press brings the day back.
  const quietDay = () => {
    stop(); tell('cl:played');
    if (busyDay) { chats = busyDay; busyDay = null; }
    else {
      busyDay = chats;
      chats = chats.map(c => ({ ...c, ...(!c.by && waits(c) && { answered: true }), state: c.state === 'done' ? '' : c.state }));
    }
    pending = false; shown = arrange(); paint(false); report();
  };
  // Thirteen more, their looks from the app's own set (lib/agent-look.ts): colour, shape, and whose temperament they share.
  const COLOURS = {
    violet: ['#B062DE', '#8443D0', '#4E2B9C', '#2A165C'], teal: ['#18918A', '#117A80', '#0D5470', '#073446'], slate: ['#6E7C94', '#4D586B', '#2E3548', '#191E2B'],
    indigo: ['#8670F0', '#5A58DE', '#2C44B4', '#18236E'], sky: ['#2F8FE0', '#2A6AD8', '#2A3FA8', '#162464'], rose: ['#DC4F92', '#C23C86', '#88287A', '#4C1550'],
    jade: ['#2A9457', '#1B8253', '#0E5E57', '#073A36'], dusk: ['#5D6CEE', '#8F52DC', '#C24C96', '#561C58'],
  };
  const MORE = [
    ['SEO Writer', 'violet', 'squircle', CD], ['Email Editor', 'teal', 'circle', DA], ['Social Planner', 'rose', 'blob', GM], ['Ad Buyer', 'slate', 'circle', MR],
    ['Video Editor', 'sky', 'squircle', GM], ['Brand Keeper', 'violet', 'circle', DA], ['Event Planner', 'jade', 'blob', CD], ['Partner Manager', 'indigo', 'squircle', MR],
    ['Newsletter Editor', 'teal', 'blob', GM], ['Support Writer', 'dusk', 'squircle', CD], ['Pricing Analyst', 'slate', 'blob', DA], ['Photo Researcher', 'sky', 'blob', CD], ['Community Host', 'rose', 'squircle', GM],
  ];
  const moreAgents = () => MORE.map(([name, colour, shape, like], i) => {
    const agent = { name, id: `id-${20 + i}`, news: name === 'Newsletter Editor', works: name === 'Support Writer' };
    if (!cells.has(agent.id)) {
      const cell = cells.get(like.id).cloneNode(true), tile = cell.firstElementChild, face = tile.querySelector('.face');
      tile.dataset.agent = face.dataset.agent = agent.id; tile.querySelector('.agent-tile__main')?.remove();
      face.dataset.colour = colour; face.dataset.shape = shape;
      COLOURS[colour].forEach((value, n) => face.style.setProperty(`--c${n + 1}`, value));
      if (shape === 'blob') face.style.setProperty('--eX', '48%');
      face.querySelector('.f-rim use').setAttribute('href', `#gw-shape-${shape}`);
      tile.querySelector('.agent-tile__name').textContent = name;
      const pen = cell.querySelector('.agent-cell__pen');
      pen.title = `New private conversation with ${name}`; pen.setAttribute('aria-label', pen.title);
      cells.set(agent.id, cell);
    }
    return agent;
  });
  const eighteen = () => {
    closeMenu(); hideCard();
    crew = crew === AGENTS ? [...AGENTS, ...moreAgents()] : AGENTS;
    wholeCrew = false; if (!crew.some(a => a.id === currentAgent)) currentAgent = null;
    crewList.scrollLeft = 0; drawAgents(true); report();
  };
  addEventListener('message', event => ({ 'cl:play': play, 'cl:quiet': quietDay, 'cl:agents': eighteen, 'cl:ask': report })[event.data]?.());

  shown = arrange();
  paint(false);
  syncDrawer(); readWidth();
})();
