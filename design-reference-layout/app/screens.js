/* gtmworks · round 1 screens. Built only from system/ parts; each screen = panel + one header row + body. */
(function () {
  const GW = window.GW, esc = GW.esc, icon = GW.icon, mi = GW.mi;
  const S = GW.screens, POP = GW.pops, A = GW.acts;
  const listOf = id => GW.lists.find(l => l.cards.includes(id));
  const firstWords = (t, n = 6) => t.split(' ').slice(0, n).join(' ');

  /* ══════════════ Shared: Work header tabs (glitch 4, 7, 8) ══════════════ */
  function workTabs(app) {
    const r = app.s.route;
    return `<div class="tabs" role="tablist" aria-label="Work" data-tabs="work">
      <button class="tab m-press" role="tab" aria-selected="${r === 'plan'}" data-act="nav" data-arg="plan">Plan</button>
      <button class="tab m-press" role="tab" aria-selected="${r === 'kanban'}" data-act="nav" data-arg="kanban">Kanban</button>
      <span class="m-underline" aria-hidden="true"></span></div>`;
  }
  /* the Work panel: titled "Boards", never "Work" (glitch 8) */
  function workPanel(app) {
    const r = app.s.route;
    const row = (b, kind, noCur) => `<div class="ctx-item"><button class="ctx-row m-press" data-act="nav" data-arg="${kind}"${(!noCur && kind === r && (b.id === 'cc' || b.id === 'aw')) ? ' aria-current="page"' : ''}>${icon(kind === 'plan' ? 'work' : 'kanban')}<span class="ctx-lbl">${esc(b.n)}</span></button>${kind === 'plan' ? `<span class="acts"><button class="btn btn-icon btn-sm m-press" data-act="toastArg" data-arg="${b.star ? 'Unstarred' : 'Starred'} ${esc(b.n)}." aria-label="${b.star ? 'Unstar' : 'Star'} ${esc(b.n)}">${icon('star', 14)}</button></span>` : ''}</div>`;
    return `<div class="ctx-head"><span class="ctx-title">Boards</span><button class="btn btn-icon btn-sm m-press" data-act="pop" data-arg="create" aria-label="Make a board">${icon('plus')}</button></div>
      <div class="ctx-scroll">
        <section class="ctx-sec"><h2 class="ctx-sec-head"><span class="grow">Starred</span></h2>${GW.boards.plan.filter(b => b.star).map(b => row(b, 'plan', true)).join('')}</section>
        <section class="ctx-sec"><h2 class="ctx-sec-head"><span class="grow">Plan boards · people</span></h2>${GW.boards.plan.map(b => row(b, 'plan')).join('')}
          <button class="ctx-row m-press" data-act="toastArg" data-arg="All Plan boards (boards home) is drawn in round 2.">${icon('more')}<span class="ctx-lbl">All Plan boards</span></button></section>
        <section class="ctx-sec"><h2 class="ctx-sec-head"><span class="grow">Kanban boards · Agents</span></h2>${GW.boards.kanban.map(b => row(b, 'kanban')).join('')}</section>
        <section class="ctx-sec"><h2 class="ctx-sec-head"><span class="grow">Workspace</span></h2>
          ${[['table', 'Table of every board'], ['calendar', 'Calendar of every board'], ['bolt', 'Automation'], ['plug', 'Power-Ups'], ['users', 'Members and guests']].map(([i, n]) => `<button class="ctx-row m-press" data-act="toastArg" data-arg="${n} is drawn in round 2.">${icon(i === 'users' ? 'share' : i)}<span class="ctx-lbl">${n}</span></button>`).join('')}</section>
      </div>`;
  }

  /* ══════════════ 1 · Chats ══════════════ */
  S.chats = {
    title: 'Chats', panelLabel: 'Conversations', mtitle: () => 'Chats',
    panel(app, inDrawer) {
      const groups = ['Pinned', 'Today', 'Yesterday', 'Earlier'];
      const agentRow = a => `<div class="ctx-item"><button class="ctx-row is-tall m-press${a.unread ? ' is-unread' : ''}" data-act="${a.id === 'lead' ? 'noop' : 'dockAgent'}" data-arg="${a.id}"${a.id === 'lead' ? ' aria-current="page"' : ''} aria-label="${a.n}, Team chat, ${a.state}${a.unread ? ', new messages' : ''}">${GW.orb(a.id, 24, true)}<span class="two"><span class="${a.id === 'lead' || a.unread ? 'semi' : ''}">${a.n}</span><span class="sub">Team chat · ${a.state}</span></span>${a.main ? '<span class="tag meta">Main</span>' : ''}${a.unread ? '<span class="dot meta" aria-hidden="true"></span>' : ''}</button>
        <span class="acts"><button class="btn btn-icon btn-sm m-press" data-act="toastArg" data-arg="New private conversation with ${a.n}." aria-label="New private conversation with ${a.n}" title="Private">${icon('pen', 14)}</button></span></div>`;
      const convo = c => `<div class="ctx-item"><button class="ctx-row m-press${c.unread ? ' is-unread' : ''}" data-act="dockAgent" data-arg="${c.a}">${GW.orb(c.a, 16)}<span class="ctx-lbl" dir="auto">${esc(c.t)}</span>${c.unread ? '<span class="dot" aria-label="unread"></span>' : ''}<span class="meta">${esc(c.time)}</span></button>
        <span class="acts"><button class="btn btn-icon btn-sm m-press" data-act="pop" data-arg="convoRow" aria-label="More: ${esc(c.t)}">${icon('dots', 14)}</button></span></div>`;
      return `${inDrawer ? '' : `<div class="ctx-head"><span class="ctx-title">Chats</span><button class="btn btn-icon btn-sm m-press" data-act="nav" data-arg="chats" aria-label="New chat, N" title="New chat (N)">${icon('compose')}</button></div>`}
        <div class="${inDrawer ? '' : 'ctx-scroll'}">
          <section class="ctx-sec"><h2 class="ctx-sec-head"><span class="grow">Agents</span><button class="btn btn-icon btn-sm m-press" data-act="newAgent" aria-label="New agent">${icon('plus', 14)}</button></h2>${GW.agents.map(agentRow).join('')}</section>
          <section class="ctx-sec"><h2 class="ctx-sec-head"><span class="grow">Projects</span><button class="btn btn-icon btn-sm m-press" data-act="toastArg" data-arg="Pick a folder to open as a project." aria-label="Open a folder as a project">${icon('plus', 14)}</button><button class="btn btn-icon btn-sm m-press" data-act="pop" data-arg="projView" aria-label="View options for Projects">${icon('sliders', 14)}</button></h2>
            ${GW.projects.map(p => `<div class="ctx-item"><button class="ctx-row m-press" data-act="toastArg" data-arg="${esc(p.n)} opens its conversations."><span style="width:10px;height:10px;border-radius:3px;background:${p.c};flex:none"></span><span class="ctx-lbl">${esc(p.n)}</span><span class="meta">${p.count}</span></button><span class="acts"><button class="btn btn-icon btn-sm m-press" data-act="pop" data-arg="projRow" aria-label="More: ${esc(p.n)}">${icon('dots', 14)}</button></span></div>`).join('')}</section>
          <section class="ctx-sec"><h2 class="ctx-sec-head"><span class="grow">Conversations <span class="count">2</span></span><button class="btn btn-icon btn-sm m-press" data-act="toastArg" data-arg="All conversations marked as read." aria-label="Mark all as read">${icon('check', 14)}</button><button class="btn btn-icon btn-sm m-press" data-act="pop" data-arg="convoView" aria-label="View options for Conversations">${icon('sliders', 14)}</button></h2>
            ${groups.map(g => { const cs = GW.convos.filter(c => c.g === g); return cs.length ? `<div class="menu-label">${g === 'Pinned' ? icon('pin', 12) + ' ' : ''}${g}</div>${cs.map(convo).join('')}` : ''; }).join('')}
            <button class="ctx-row m-press" data-act="toastArg" data-arg="All conversations is drawn in a later round.">${icon('archive')}<span class="ctx-lbl">All conversations</span>${icon('chevr', 14)}</button></section>
        </div>`;
    },
    head(app) {
      return `<div class="ph-left"><span class="btn btn-fill" style="cursor:default">${GW.orb('lead', 18)}<span>Team chat with Lead</span></span>
        <button class="btn m-press" data-act="newChat" data-arg="lead" title="Private conversation">${icon('pen')}<span class="ph-hide-m">Private</span></button></div>
        <div class="ph-right"><span class="facepile ph-hide-m" title="Mona, Karim and Omar read this chat">${GW.av('mona')}${GW.av('karim')}${GW.av('omar')}</span><span class="muted t-12 ph-hide-m">3 people</span></div>`;
    },
    body(app) {
      const msgs = GW.team.concat(app.mem.chatExtra || []).map((m, i) => msg(m, i)).join('');
      return `<div class="chat">
        <div class="chat-scroll" data-chat-scroll><div class="center-col">
          <p class="chat-note">${icon('share')}Everyone who works with Lead reads this chat.</p>
          <div class="chat-more"><button class="btn btn-sm m-press" data-act="loadEarlier">Load earlier messages</button></div>
          <div class="msgs" data-msgs>${msgs}</div>
        </div></div>
        <div class="center-col composer-wrap">
          <div class="composer">
            <label class="sr-only" for="${app.phone ? 'p' : 'd'}-composer">Write to Lead</label>
            <textarea id="${app.phone ? 'p' : 'd'}-composer" rows="1" placeholder="Write to Lead…" data-composer></textarea>
            <div class="composer-row">
              <button class="btn btn-icon btn-sm m-press" data-act="pop" data-arg="plus" aria-label="More: attach, add a link, connect apps, call someone, commands" aria-haspopup="menu">${icon('plus')}</button>
              <button class="btn btn-sm m-press" data-act="attachPick">${icon('clip')}<span>Attach</span></button>
              <button class="btn btn-sm m-press" data-act="pop" data-arg="commands" aria-haspopup="menu">${icon('hash')}<span>Commands</span></button>
              <span class="grow"></span>
              <button class="btn btn-icon btn-sm m-press" data-act="mic" aria-pressed="false" aria-label="Dictate" title="Dictate (⌘⇧Space)">${icon('mic')}</button>
              <button class="btn btn-solid send m-press" data-act="send" aria-label="Send">${icon('send', 16)}</button>
            </div>
          </div>
          <p class="composer-hint ph-hide-m">Enter sends · Shift+Enter adds a line · / commands · @ calls someone</p>
        </div>
      </div>`;
    },
    after(app) {
      const sc = app.root.querySelector('[data-chat-scroll]'); if (sc) sc.scrollTop = sc.scrollHeight;
      const t = app.root.querySelector('[data-composer]');
      if (t && !t._bound) {
        t._bound = true;
        t.addEventListener('keydown', e => {
          if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); A.send(app); }
        });
        t.addEventListener('input', () => {
          if (t.value === '/') app.openPop('commands', t.closest('.composer'));
          t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 160) + 'px';
        });
      }
    }
  };
  GW.msgHTML = (m, i) => msg(m, i);
  function msg(m, i) {
    const agent = GW.agent(m.who), person = GW.people[m.who] || (agent ? null : { n: 'Someone', r: '' });
    const name = agent ? agent.n : person.n;
    const meta = agent ? `Answered by ${name}${m.for ? ' · for ' + m.for : ''}` : person.r;
    const chip = m.task ? `<div class="taskchip">${GW.orb(m.task.a, 24)}<div class="body"><span class="title" dir="auto">${esc(m.task.t)}</span><span class="sub">Task made · ${GW.agent(m.task.a) ? GW.agent(m.task.a).n : 'an Agent you don’t work with'} · ${m.task.col}</span></div>${GW.agent(m.task.a) ? `<button class="btn btn-fill m-press" data-act="openTask" data-arg="${m.task.id}">Open the task</button>` : ''}</div>` : '';
    return `<article class="msg${m.rise ? ' m-rise' : ''}" style="--i:${i}" data-act="msgTap" data-mkey="${m.key || 't' + i}"><span>${GW.face(m.who, 28)}</span><div>
      <div class="msg-head"><span class="name">${esc(name)}</span><span class="meta">${esc(meta)}</span><span class="meta">${esc(m.time)}</span></div>
      <p class="msg-text" dir="auto">${esc(m.text)}</p>${chip}${GW.reactsOf ? GW.reactsOf(m.key || 't' + i) : ''}
      <div class="msg-actions"><button class="btn btn-icon btn-sm m-press" data-act="msgCopy" aria-label="Copy">${icon('copy')}</button>${agent ? `<button class="btn btn-icon btn-sm m-press" data-act="msgRead" aria-label="Read aloud">${icon('speaker')}</button>` : ''}<button class="btn btn-icon btn-sm m-press" data-act="pop" data-arg="react" aria-label="React">${icon('smile')}</button><button class="btn btn-icon btn-sm m-press" data-act="pop" data-arg="msgMore" aria-label="More">${icon('dots')}</button></div>
    </div></article>`;
  }
  Object.assign(A, {
    send(app) {
      const t = app.root.querySelector('[data-composer]'); const v = t.value.trim(); if (!v) { t.focus(); return; }
      const ex = (app.mem.chatExtra = app.mem.chatExtra || []);
      ex.push({ who: GW.me, time: 'now', text: v, rise: true });
      t.value = ''; t.style.height = '';
      const box = app.root.querySelector('[data-msgs]');
      box.insertAdjacentHTML('beforeend', msg(ex[ex.length - 1], 0) + `<article class="msg is-typing m-rise" data-typing><span>${GW.orb('lead', 28)}</span><div><div class="msg-head"><span class="name">Lead</span><span class="meta">writing…</span></div><div class="msg-text" aria-label="Lead is writing"><span class="skel m-skel" style="width:72%"></span><span class="skel m-skel" style="width:48%"></span></div></div></article>`);
      const sc = app.root.querySelector('[data-chat-scroll]'); sc.scrollTop = sc.scrollHeight;
      setTimeout(() => {
        const ty = app.root.querySelector('[data-typing]'); if (!ty) return;
        const r = { who: 'lead', time: 'now', for: 'Omar', text: 'Got it. I’ll add it to the task brief and tell Copywriter.', rise: true };
        ex.push(r); ty.outerHTML = msg(r, 0); sc.scrollTop = sc.scrollHeight;
      }, 900);
    },
    msgTap(app, el) { if (app.root.offsetWidth > 720) return; app.root.querySelectorAll('.msg.is-open').forEach(m => { if (m !== el) m.classList.remove('is-open'); }); el.classList.toggle('is-open'); },
    loadEarlier(app, el) { el.classList.add('is-loading'); setTimeout(() => { el.outerHTML = '<span class="muted t-12">This is the start of the Team chat.</span>'; }, 700); },
    openTask(app, el) { app.go('kanban', { task: el.dataset.arg }); }
  });
  Object.assign(POP, {
    commands: () => ({ label: 'Commands', cls: 'pop-w-320', html: `<div class="pop-body"><div class="menu-label">Commands</div>${GW.commands.map(c => mi({ n: c.k, hint: c.d, act: 'insertCmd', arg: c.k })).join('')}<div class="menu-label">Skills</div>${['SEO article', 'Ad copy variants', 'Arabic proofreading'].map(n => mi({ n, i: 'wand', act: 'insertCmd', arg: '/' + n.toLowerCase().replace(/ /g, '-') })).join('')}</div>` }),
    react: () => ({ label: 'React', html: `<div class="pop-body" style="display:flex;gap:2px">${['Good', 'Not right', 'Love it', 'Done', 'Looking', 'Idea'].map(n => `<button class="btn btn-sm m-press" role="menuitem" data-act="toastArg" data-arg="Reacted: ${n}.">${n}</button>`).join('')}</div>` }),
    msgMore: () => ({ label: 'More', html: `<div class="pop-body">${mi({ n: 'Copy full response', i: 'copy', act: 'toastArg', arg: 'Copied.' })}${mi({ n: 'Branch into a new conversation', i: 'merge', act: 'toastArg', arg: 'Branched. The new conversation keeps everything up to here.' })}${mi({ n: 'Make a Plan card from this', i: 'checksq', act: 'toastArg', arg: 'Card added to Triage on Content Calendar.' })}</div>` }),
    convoRow: () => ({ label: 'Conversation', html: `<div class="pop-body">${[['Pin', 'pin'], ['Mark as unread', 'eye'], ['Rename', 'pen'], ['Open in a new tab', 'ext'], ['Copy link', 'link']].map(([n, i]) => mi({ n, i, act: 'toastArg', arg: n + ': done.' })).join('')}<div class="menu-sep"></div>${mi({ n: 'Archive', i: 'archive', act: 'toastArg', arg: 'Archived.' })}</div>` }),
    convoView: () => ({ label: 'View options for Conversations', html: `<div class="pop-body"><div class="menu-label">Sort</div>${['Last activity', 'Created', 'Name'].map((n, i) => mi({ n, i: i ? '' : 'check' })).join('')}<div class="menu-label">Group</div>${['By day', 'By Agent', 'By project', 'None'].map((n, i) => mi({ n, i: i ? '' : 'check' })).join('')}<div class="menu-label">Filter</div>${mi({ n: 'Unread only', toggle: true })}${GW.agents.map(a => mi({ n: a.n, toggle: true, on: true })).join('')}<div class="menu-sep"></div>${mi({ n: 'Customize the sidebar…', i: 'sliders' })}${mi({ n: 'Reset view', i: 'refresh' })}</div>` }),
    projView: () => ({ label: 'View options for Projects', html: `<div class="pop-body"><div class="menu-label">Sort</div>${['Last activity', 'Name', 'By hand'].map((n, i) => mi({ n, i: i ? '' : 'check' })).join('')}<div class="menu-label">Filter by Agent</div>${GW.agents.map(a => mi({ n: a.n, toggle: true, on: true })).join('')}<div class="menu-sep"></div>${mi({ n: 'Customize the sidebar…', i: 'sliders' })}${mi({ n: 'Reset view', i: 'refresh' })}</div>` }),
    projRow: () => ({ label: 'Project', html: `<div class="pop-body">${[['New conversation in this project', 'compose'], ['Rename', 'pen'], ['Move up', 'chevu'], ['Move down', 'chevd'], ['Colour', 'palette'], ['The idea (IDEA.md)', 'lightbulb'], ['Hide in the list', 'eye']].map(([n, i]) => mi({ n, i, act: 'toastArg', arg: n + ': done.' })).join('')}<div class="menu-sep"></div>${mi({ n: 'Delete project', i: 'trash', danger: true, act: 'toastArg', arg: 'Project deleted.' })}</div>` })
  });

  /* ══════════════ 2 · Inbox ══════════════ */
  S.inbox = {
    title: 'Inbox', panelLabel: 'Inbox filters', mtitle: () => 'Inbox',
    panel(app, inDrawer) {
      const f = app.mem.ibxFilter || 'wait';
      const rows = [['wait', 'Waiting on you', app.s.inboxCount, true], ['mention', 'Mentions', GW.inbox.filter(i => i.kind === 'mention' && !(i.seen || i.read)).length], ['board', 'Board updates', 0], ['done', 'Done', GW.inbox.filter(i => i.done).length]];
      return `${inDrawer ? '' : '<div class="ctx-head"><span class="ctx-title">Inbox</span></div>'}<div class="${inDrawer ? '' : 'ctx-scroll'}"><section class="ctx-sec">${rows.map(([k, n, c, w]) => `<button class="ctx-row m-press" data-act="ibxFilter" data-arg="${k}"${f === k ? ' aria-current="page"' : ''}><span class="ctx-lbl">${n}</span>${c ? `<span class="count${w ? ' count-wait' : ''}" ${w ? 'data-count="inbox-panel"' : ''}>${c}</span>` : ''}</button>`).join('')}</section>
        <p class="ctx-note">Orange always means one thing: an Agent or a person waits on you.</p></div>`;
    },
    head(app) {
      return `<div class="ph-left"><h1 class="ph-title">Waiting on you</h1>${app.s.inboxCount ? `<span class="tag tag-wait"><span data-count="inbox-head">${app.s.inboxCount}</span>&nbsp;waiting</span>` : ''}</div>
        <div class="ph-right"><button class="btn m-press" data-act="ibxReadAll"${GW.inbox.some(i => i.kind === 'mention' && !(i.seen || i.read)) ? '' : ' disabled'}>${icon('check')}<span class="ph-hide-m">Mark all as read</span></button></div>`;
    },
    body(app) {
      const f = app.mem.ibxFilter || 'wait';
      const items = GW.inbox.filter(i => f === 'wait' ? (i.wait || (i.kind === 'mention' && !(i.seen || i.read))) && !i.done : f === 'mention' ? i.kind === 'mention' : f === 'done' ? i.done : false);
      const groups = ['Today', 'Yesterday'];
      const waiting = items.filter(i => i.wait).length;
      const empty = !items.length ? `<div class="empty" style="padding:48px 0"><p>${f === 'wait' ? 'Nothing waiting on you. Lead tells you here when an Agent needs a yes.' : f === 'board' ? 'No board updates. Card moves on boards you watch land here.' : 'Nothing here yet.'}</p><button class="btn btn-fill m-press" data-act="nav" data-arg="chats">Open Chats</button></div>` : '';
      return `<div class="ibx"><div class="center-col">
        ${(() => { let first = true; return groups.map(g => { const gs = items.filter(i => i.g === g); return gs.length ? `<section class="ibx-group"><h3>${g}</h3>${gs.map(i => { const solid = first && i.kind === 'approval' && !i.done; if (solid) first = false; return row(i, { solid, quiet: f === 'wait' }); }).join('')}</section>` : ''; }).join(''); })()}
        ${empty}${waiting === 0 && items.length ? '' : ''}
        <div style="height:32px"></div></div></div>`;
    }
  };
  function row(i, o = {}) {
    const who = GW.agent(i.who) ? GW.orb(i.who, 28) : GW.av(i.who, 28);
    let acts = '';
    if (i.kind === 'approval' && !i.done) acts = `<button class="btn ${o.solid ? 'btn-solid' : 'btn-fill'} m-press" data-act="approve" data-arg="${i.id}">Approve</button><button class="btn btn-fill m-press" data-act="decline" data-arg="${i.id}">Decline</button><button class="btn m-press" data-act="${i.id === 'i1' ? 'openTask' : 'openTask'}" data-arg="${i.id === 'i1' ? 't2' : 't9'}">Open the task</button>`;
    if (i.kind === 'question' && !i.done) acts = (i.options || []).map(o => `<button class="btn btn-fill m-press" data-act="approve" data-arg="${i.id}" data-answer="${o}">${o}</button>`).join('') + `<button class="btn m-press" data-act="nav" data-arg="chats">Answer in chat</button>`;
    if (i.kind === 'mention') acts = `<button class="btn btn-fill m-press" data-act="openCardFrom" data-arg="k4">Open the card</button>`;
    const tag = i.done ? '<span class="tag tag-ok">Done</span>' : i.wait && !o.quiet ? '<span class="tag tag-wait">Waiting on you</span>' : '';
    return `<article class="ibx-row${i.wait && !i.done ? ' is-wait' : ''}${i.done ? ' is-done' : ''}" data-ibx="${i.id}">
      <span>${who}</span><div class="body"><span class="od-row" style="--od-gap:8px"><span class="semi">${esc(i.s)}</span>${tag}</span><span class="ctx-line" dir="auto">${esc(i.ctx)}</span></div><span class="time">${esc(i.time)}</span>
      ${acts ? `<div class="ibx-acts">${acts}</div>` : ''}</article>`;
  }
  Object.assign(A, {
    ibxFilter(app, el) { app.mem.ibxFilter = el.dataset.arg; app.update('ctx', 'body'); if (app.s.drawer) { app.s.drawer = false; app.render(); } },
    approve(app, el) { settle(app, el, el.dataset.answer ? `Answered “${el.dataset.answer}”. Ads Analyst carries on.` : 'Approved. Copywriter sends the email.'); },
    decline(app, el) { settle(app, el, 'Declined. The Agent is told why in its task.'); },
    openCardFrom(app, el) { app.go('plan', { card: el.dataset.arg }); }
  });
  function settle(app, el, msgText) {
    const id = el.dataset.arg, item = GW.inbox.find(i => i.id === id), rowEl = el.closest('.ibx-row');
    el.classList.add('is-loading');
    setTimeout(() => {
      rowEl.classList.add('is-leaving');
      setTimeout(() => {
        item.done = true; const was = item.wait; item.wait = false;
        if (was) app.s.inboxCount--;
        setCounts(app);
        app.update('body');
        app.toast(msgText, () => { item.done = false; item.wait = was; if (was) app.s.inboxCount++; setCounts(app); app.update('body'); });
      }, 140);
    }, 300);
  }
  function setCounts(app) {
    const n = app.s.inboxCount;
    [GW.app, GW.phoneApp].forEach(a => { if (a && a !== app) a.s.inboxCount = n; });
    app.root.querySelectorAll('[data-count="inbox"], [data-count="inbox-panel"], [data-count="inbox-head"]').forEach(c => app.tick(c, n));
    if (!n) { app.root.querySelectorAll('.rail-badge, .tabbar .rail-badge').forEach(b => b.remove()); app.update('head'); }
  }

  /* ══════════════ 3–4 · Work › Plan ══════════════ */
  const B = (GW.board = {});
  function filterOn(f) { return !!(f.q || f.me || f.labels.length || f.members.length || f.due.length || f.done != null || f.act); }
  function filterCount(f) { return (f.q ? 1 : 0) + (f.me ? 1 : 0) + f.labels.length + f.members.length + f.due.length + (f.done != null ? 1 : 0) + (f.act ? 1 : 0); }
  function matches(c, f) {
    if (!filterOn(f) || c.sep) return true;
    const tests = [];
    if (f.q) tests.push(c.t.toLowerCase().includes(f.q.toLowerCase()));
    if (f.me) tests.push((c.m || []).includes(GW.me));
    if (f.labels.length) tests.push(f.match === 'all' ? f.labels.every(l => (c.l || []).includes(l)) : f.labels.some(l => (c.l || []).includes(l)));
    if (f.members.length) tests.push(f.members.some(m => (c.m || []).includes(m)));
    if (f.due.length) tests.push(f.due.some(d => d === 'none' ? !c.due : d === 'over' ? c.due && c.due.s === 'over' : d === 'soon' ? c.due && c.due.s === 'soon' : c.due && c.due.s === 'later'));
    if (f.done != null) tests.push(!!c.done === f.done);
    if (f.act) { const d = c.active != null ? c.active : (c.done ? 12 : 3); tests.push(f.act === 'idle' ? d > 28 : d <= { w1: 7, w2: 14, w4: 28 }[f.act]); }
    return f.match === 'all' ? tests.every(Boolean) : tests.some(Boolean);
  }
  GW.cardMatches = (c, f) => matches(c, f); GW.filterOn = f => filterOn(f); GW.filterCount = f => filterCount(f);
  function cardFront(id, app) {
    const c = GW.cards[id], f = app.s.filter;
    const hide = !matches(c, f) ? ' is-filtered-out' : '';
    if (c.sep) return `<div class="card card-sep${hide}" data-card="${id}" data-flip="${id}" role="separator" aria-label="Separator: ${esc(c.t)}">${esc(c.t)}</div>`;
    if (c.link) return `<article class="card${hide}" tabindex="0" data-act="openCard" data-arg="${id}" data-card="${id}" data-flip="${id}" data-fid="card-${id}" aria-label="Link card: ${esc(c.t)}"><span class="card-link">${icon('link')}<span>${esc(c.t)}</span></span></article>`;
    const labels = (c.l || []).filter(l => GW.label(l)).map(l => GW.lblChip(GW.label(l))).join('');
    const b = [];
    if (c.unread) b.push(`<span class="badge is-pill unread" title="${c.unread} unread notification${c.unread > 1 ? 's' : ''} on this card">${icon('bell')}${c.unread}</span>`);
    if (c.watch) b.push(`<span class="badge" title="You are watching this card">${icon('eye')}<span class="sr-only">Watching</span></span>`);
    if (c.due) b.push(`<span class="badge is-pill due-${c.due.s === 'later' ? 'x' : c.due.s}" title="${c.due.s === 'over' ? 'Overdue' : c.due.s === 'soon' ? 'Due soon' : c.due.s === 'done' ? 'Complete' : 'Due'}">${icon(c.due.s === 'done' ? 'checksq' : 'clock')}${c.due.d}${c.due.s === 'over' ? '<span class="sr-only"> overdue</span>' : ''}</span>`);
    if (c.desc) b.push(`<span class="badge" title="This card has a description">${icon('desc')}<span class="sr-only">Description</span></span>`);
    if (c.com) b.push(`<span class="badge" title="Comments">${icon('comment')}${c.com}</span>`);
    if (c.att) b.push(`<span class="badge" title="Attachments">${icon('clip')}${c.att}</span>`);
    if (c.ck) b.push(`<span class="badge${c.ck[0] === c.ck[1] ? ' is-full' : ''}" title="Checklist items">${icon('checksq')}${c.ck[0]}/${c.ck[1]}</span>`);
    if (c.loc && GW.powerups.map) b.push(`<span class="badge" title="Has a location">${icon('pinmap')}<span class="sr-only">Location</span></span>`);
    if (c.votes && GW.powerups.voting && !(GW.boardInfo.hideVotes && GW.card && !GW.card.d(id).voters.includes(GW.me))) b.push(`<span class="badge" title="Votes">${icon('vote')}${c.votes}</span>`);
    if (c.tpl) b.push(`<span class="badge cf" title="This card is a template">${icon('template')}Template</span>`);
    (GW.powerups.fields ? c.cf || [] : []).forEach(x => b.push(`<span class="badge cf" title="${esc(x.n)}">${esc(x.n)}: ${esc(x.v)}</span>`));
    if (c.mirror) b.push(`<span class="badge" title="Mirror of a card on Course launch · Dec">${icon('mirror')}<span class="sr-only">Mirror</span></span>`);
    const faces = (c.m || []).length ? `<span class="facepile card-faces">${c.m.slice(0, 3).map(m => GW.av(m, 20)).join('')}${c.m.length > 3 ? `<span class="more">+${c.m.length - 3}</span>` : ''}</span>` : '';
    const cur = app.s.card === id ? ' is-current' : '';
    const sel = (app.mem.sel || []).includes(id) ? ' is-selected' : '';
    const full = (c.cover || c.coverImg) && c.coverFull && GW.boardInfo.settings.covers;
    const coverHtml = !GW.boardInfo.settings.covers ? '' : c.coverImg ? `<img class="card-cover-img" src="${c.coverImg.src}" width="${c.coverImg.w}" height="${c.coverImg.h}" alt="">` : c.cover && !full ? `<div class="card-cover" style="--cover:var(--lb-${c.cover}-3)"></div>` : '';
    const ageDays = c.active != null ? c.active : c.done ? 12 : 3, age = GW.powerups.aging ? (ageDays > 28 ? 3 : ageDays > 14 ? 2 : ageDays > 7 ? 1 : 0) : 0;
    return `<article class="card${c.done ? ' is-done' : ''}${hide}${cur}${sel}${full ? ' is-full-cover' : ''}${age ? ' age-' + age : ''}" ${full && c.cover ? `style="--cover:var(--lb-${c.cover}-3)"` : ''} tabindex="0" data-act="openCard" data-arg="${id}" data-card="${id}" data-flip="${id}" data-fid="card-${id}" aria-label="${esc(c.t)}${c.done ? ', complete' : ''}${c.unread ? ', ' + c.unread + ' unread' : ''}">
      ${coverHtml}
      <div class="card-in">
        ${labels ? `<div class="card-labels" data-act="labelNames" title="Show label names (;)">${labels}</div>` : ''}
        <div class="card-title-row">${c.done || (GW.boardInfo.settings.showComplete && app.mem.showDone) ? `<label class="hit card-done-box" data-act="noop"><input type="checkbox" class="check round" ${c.done ? 'checked' : ''} data-act="toggleDone" data-arg="${id}" aria-label="Mark ${esc(c.t)} complete"></label>` : ''}<span class="card-title" dir="auto">${esc(c.t)}</span></div>
        ${b.length || faces ? `<div class="card-badges">${b.join('')}${faces}</div>` : ''}
      </div>
      ${(c.stickers || []).map(st => `<span class="sticker" style="left:${st.x}%;top:${st.y}%;transform:rotate(${st.r}deg)" aria-hidden="true">${GW.stickerGlyph(st)}</span>`).join('')}
      <button class="btn btn-icon btn-sm card-edit m-press" data-act="quickEdit" data-arg="${id}" aria-label="Quick edit ${esc(c.t)} (E)">${icon('pen', 14)}</button>
    </article>`;
  }
  function listCol(l, app) {
    const f = app.s.filter, n = l.cards.filter(id => !GW.cards[id].sep).length;
    const visible = l.cards.filter(id => matches(GW.cards[id], f) && !GW.cards[id].sep).length;
    if (l.collapsed || (f.collapse && filterOn(f) && !visible)) return `<section class="list is-collapsed" data-list="${l.id}" aria-label="${esc(l.n)}, collapsed"><button class="btn btn-icon btn-sm m-press" data-act="expandList" data-arg="${l.id}" aria-label="Expand ${esc(l.n)}">${icon('expand', 14)}</button><span class="vname">${esc(l.n)}</span><span class="list-count">${n}</span></section>`;
    const adding = app.s.addingIn === l.id;
    return `<section class="list${l.colour ? ' has-colour' : ''}" data-list="${l.id}" aria-label="${esc(l.n)}"${l.colour ? ` style="--list-c:var(--lb-${l.colour}-2)"` : ''}>
      <header class="list-head">
        <h2 class="list-name" tabindex="0" data-act="renameList" data-arg="${l.id}" title="Rename" dir="auto">${esc(l.n)}</h2>
        <span class="list-marks">${l.pinned ? `<span title="Pinned">${icon('pin')}</span>` : ''}${l.watch ? `<span title="Watching">${icon('eye')}</span>` : ''}</span>
        ${GW.boardInfo.settings.counts || (l.limit && GW.powerups.listLimits !== false) || filterOn(f) ? `<span class="list-count${l.limit && GW.powerups.listLimits !== false && n > l.limit ? ' is-over' : ''}" title="${l.limit ? (n > l.limit ? `Over the card limit of ${l.limit}` : 'Card limit ' + l.limit) : 'Cards'}">${filterOn(f) ? visible + ' of ' : ''}${n}${l.limit && GW.powerups.listLimits !== false ? ' / ' + l.limit : ''}${l.limit && GW.powerups.listLimits !== false && n > l.limit ? '<span class="sr-only">, over the limit</span>' : ''}</span>` : ''}
        <button class="btn btn-icon btn-sm m-press" data-act="pop" data-arg="listMenu" data-list="${l.id}" data-fid="lm-${l.id}" aria-label="List actions: ${esc(l.n)}" aria-haspopup="menu">${icon('dots')}</button>
      </header>
      <div class="list-cards" data-cards="${l.id}">${l.cards.map(id => cardFront(id, app)).join('')}
        ${adding ? `<div class="composer-box" data-composer-card><label class="sr-only" for="nc-${l.id}">New card title</label><textarea class="textarea" id="nc-${l.id}" placeholder="Enter a title or paste a link" data-newcard="${l.id}"></textarea>
          <div class="row"><button class="btn btn-solid m-press" data-act="addCardSave" data-arg="${l.id}">Add card</button><button class="btn btn-icon m-press" data-act="addCardCancel" aria-label="Cancel">${icon('x')}</button><span class="grow"></span><button class="btn btn-icon m-press" data-act="pop" data-arg="composerMore" aria-label="More: make a card from an image, labels, members">${icon('dots')}</button></div></div>` : ''}
      </div>
      ${adding ? '' : `<footer class="list-foot"><button class="btn add m-press" data-act="addCard" data-arg="${l.id}" data-fid="add-${l.id}">${icon('plus')}Add a card</button><button class="btn btn-icon btn-sm m-press" data-act="pop" data-arg="cardTemplates" data-list="${l.id}" aria-label="Create from template…" title="Create from template…" aria-haspopup="menu">${icon('template', 14)}</button></footer>`}
    </section>`;
  }

  S.plan = {
    title: 'Work', panelLabel: 'Boards', mtitle: () => 'Work',
    panel: workPanel,
    head(app) {
      const f = app.s.filter, fc = filterCount(f);
      return `<div class="ph-left">${workTabs(app)}<span class="vsep" aria-hidden="true"></span>
          <button class="btn board-name m-press" data-act="pop" data-arg="boardSwitch" data-fid="bswitch" aria-haspopup="menu" aria-label="Board: ${esc(GW.boardInfo.name)}. Switch board (B)"><span class="od-truncate">${esc(GW.boardInfo.name)}</span>${icon('chevd', 14)}</button>
          ${GW.boardInfo.watch ? `<span class="watch-eye" title="You are watching this board" role="img" aria-label="You are watching this board">${icon('eye')}</span>` : ''}
          <button class="btn btn-icon m-press ph-hide-m" data-act="starBoard" aria-pressed="${!app.mem.unstar}" aria-label="${app.mem.unstar ? 'Star' : 'Unstar'} this board" title="Starred">${icon('star')}</button>
          <button class="btn m-press ph-hide-m" data-act="pop" data-arg="views" aria-haspopup="menu">${icon('kanban')}<span>Board</span>${icon('chevd', 14)}</button>
        </div>
        <div class="ph-right">
          <span class="facepile head-faces ph-hide-m" role="group" aria-label="${GW.boardInfo.members.length + GW.boardInfo.guests} members. Your role on this board: Admin">${GW.boardInfo.members.map(m => `<button class="face-btn m-press" data-act="pop" data-arg="memberCard" data-person="${m.id}" aria-label="${GW.people[m.id].n}, ${m.role}" title="${GW.people[m.id].n} · ${m.role}">${GW.av(m.id)}</button>`).join('')}<button class="face-btn more m-press" data-act="pop" data-arg="share" aria-label="${GW.boardInfo.guests} guests. Open Share" title="${GW.boardInfo.guests} guests">+${GW.boardInfo.guests}</button></span>
          <button class="btn m-press" data-act="pop" data-arg="filter" aria-pressed="${fc > 0}" aria-haspopup="dialog" aria-label="Filter cards (F)${fc ? ', ' + fc + ' on' : ''}" title="Filter cards (F)">${icon('filter')}<span class="ph-label">Filter</span>${fc ? `<span class="count">${fc}</span>` : ''}</button>
          ${GW.atLeast('writer') && !GW.joined && !(GW.boardInfo.members || []).some(m => m.id === GW.me) && GW.boardInfo.settings.companyEditing && !GW.boardInfo.closed ? `<button class="btn btn-fill m-press" data-act="joinBoard">${icon('plus')}<span class="ph-label">Join board</span></button>` : ''}
          <button class="btn m-press ph-hide-m" data-act="pop" data-arg="share" aria-haspopup="dialog">${icon('share')}<span class="ph-label">Share</span></button>
          <button class="btn m-press ph-hide-m" data-act="pop" data-arg="powerups" aria-haspopup="menu" title="Power-Ups">${icon('plug')}<span class="ph-label">Power-Ups</span></button>
          <button class="btn m-press ph-hide-m" data-act="pop" data-arg="automation" aria-haspopup="menu" title="Automation">${icon('bolt')}<span class="ph-label">Automation</span></button>
          <button class="btn btn-icon m-press" data-act="pop" data-arg="boardMenu" data-fid="bmenu" aria-haspopup="menu" aria-label="Board menu (])" title="Board menu (])">${icon('dots')}</button>
          <span class="live ph-hide-m" title="Live: changes from others appear as they happen"><span class="dot dot-live" aria-hidden="true"></span><span class="ph-label">Live</span></span>
          <button class="btn btn-solid m-press ph-hide-m" data-act="pop" data-arg="create" aria-haspopup="menu">${icon('plus')}Create</button>
        </div>`;
    },
    body(app) {
      const s = app.s;
      const BI = GW.boardInfo, bg = GW.boardBg ? GW.boardBg() : '';
      if (BI.deleted) return `<div class="plain"><div class="plain-in"><div class="empty"><p>${esc(BI.name)} was deleted, with its lists and cards.</p><button class="btn btn-fill m-press" data-act="nav" data-arg="kanban">Go to Kanban</button></div></div></div>`;
      return `<div data-aging="${GW.powerups.aging ? BI.settings.aging || 'fade' : ''}" class="board-wrap${s.labelNames ? ' show-label-names' : ''}${BI.closed || BI.template ? ' has-banner' : ''}${BI.closed ? ' is-closed' : ''}" data-board-wrap${bg ? ` data-bg style="--board-bg:${esc(bg)}"` : ''}>
        ${BI.closed ? `<div class="closed-banner" role="status">${icon('lock', 16)}<span class="grow">This board is closed. Nobody can change it.</span><button class="btn btn-sm btn-fill m-press" data-act="bmReopen">Reopen board</button><button class="btn btn-sm btn-danger m-press" data-act="bmAskDelete">Delete board</button></div>` : BI.template ? `<div class="closed-banner is-tpl" role="status">${icon('template', 16)}<span class="grow">This board is a template. Anyone who can see it can make a board from it.</span><button class="btn btn-sm btn-fill m-press" data-act="openBoardPanel" data-arg="template">Create board from template</button></div>` : ''}
        <nav class="m-pager" aria-label="Lists">${GW.lists.map((l, i) => `<button class="chip m-press" data-act="pageList" data-arg="${l.id}" aria-pressed="${i === (app.mem.pageIx || 0)}">${esc(l.n)} <span class="muted">${l.cards.filter(id => !GW.cards[id].sep).length}</span></button>`).join('')}</nav>
        <div class="board" data-board aria-label="Content Calendar lists">
          ${GW.lists.map(l => listCol(l, app)).join('')}
          <div class="add-list" data-addlist>${app.mem.addingList ? `<div class="composer-box"><label class="sr-only" for="nl">List name</label><input class="input" id="nl" placeholder="List name" data-newlist><div class="row"><button class="btn btn-solid m-press" data-act="addListSave">Add list</button><button class="btn btn-icon m-press" data-act="addListCancel" aria-label="Cancel">${icon('x')}</button></div></div>` : `<button class="btn m-press" data-act="addList">${icon('plus')}Add another list</button>`}</div>
        </div>
        <div class="board-edge is-start is-off" data-edge="start"><button class="btn m-press" data-act="scrollBoard" data-arg="-1" aria-label="Scroll to earlier lists" title="Earlier lists">${icon('chevl', 14)}</button></div>
        <div class="board-edge is-off" data-edge="end"><button class="btn m-press" data-act="scrollBoard" data-arg="1">${icon('chevr', 14)}<span data-edge-n></span></button></div>
        ${s.card ? GW.card.peek(app) : ''}
        ${bulkBar(app)}
      </div>`;
    },
    after(app) {
      const board = app.root.querySelector('[data-board]');
      if (!board) return;
      const edges = () => {
        const st = app.root.querySelector('[data-edge="start"]'), en = app.root.querySelector('[data-edge="end"]');
        if (!st || !en) return;
        const vis = board.scrollLeft + board.clientWidth;
        const hidden = [...board.querySelectorAll(':scope > .list, :scope > .add-list')].filter(x => x.offsetLeft + x.offsetWidth * .5 > vis).length;
        st.classList.toggle('is-off', board.scrollLeft < 8);
        en.classList.toggle('is-off', hidden === 0);
        const lists = [...board.querySelectorAll(':scope > .list')].filter(x => x.offsetLeft + x.offsetWidth * .5 > vis).length;
        en.querySelector('[data-edge-n]').textContent = lists || '+';
        const lab = lists ? `${lists} more list${lists > 1 ? 's' : ''}` : 'Add a list';
        en.querySelector('button').setAttribute('aria-label', 'Scroll right: ' + lab); en.querySelector('button').title = lab;
        if (app.root.offsetWidth <= 720) { const ix = Math.round(board.scrollLeft / (board.querySelector('.list')?.offsetWidth + 12 || 1)); if (ix !== app.mem.pageIx) { app.mem.pageIx = ix; app.root.querySelectorAll('[data-act="pageList"]').forEach((c, i) => c.setAttribute('aria-pressed', i === ix)); } }
      };
      if (app.mem.boardScroll) board.scrollLeft = app.mem.boardScroll;
      board.addEventListener('scroll', () => { app.mem.boardScroll = board.scrollLeft; edges(); }, { passive: true });
      board.addEventListener('wheel', e => { if (e.shiftKey && !e.deltaX) { board.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
      requestAnimationFrame(edges);
      bindDrag(app, board);
      /* a click on the bare board closes an open card */
      board.addEventListener('click', e => { if (app.s.card && !e.target.closest('.card, .list-head, .list-foot, .composer-box, button, input, textarea, a, label')) A.closeCard(app); });
      const bn = app.root.querySelector('.board-name');
      if (bn) bn.addEventListener('dblclick', e => { e.preventDefault(); A.renameBoard(app); });
      const nc = app.root.querySelector('[data-newcard]');
      if (nc) { nc.focus({ preventScroll: true }); nc.scrollIntoView({ block: 'nearest' }); nc.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); A.addCardSave(app, { dataset: { arg: nc.dataset.newcard } }); } if (e.key === 'Escape') { e.stopPropagation(); A.addCardCancel(app); } }); }
      const nl = app.root.querySelector('[data-newlist]');
      if (nl) { nl.focus({ preventScroll: true }); nl.addEventListener('keydown', e => { if (e.key === 'Enter') A.addListSave(app); if (e.key === 'Escape') { e.stopPropagation(); A.addListCancel(app); } }); }
      const pk = app.root.querySelector('.peek');
      if (pk && app._peekAnim) { app._peekAnim = false; pk.classList.add('m-from-end'); requestAnimationFrame(() => requestAnimationFrame(() => pk.classList.add('is-in'))); }
      GW.card.bind(app);
    },
    key(app, e) {
      const k = e.key;
      const focused = document.activeElement && document.activeElement.closest && document.activeElement.closest('.card[data-card]');
      const hovered = app.root.querySelector('.card[data-card]:hover');
      const target = focused || hovered;
      if (k === 'f' || k === 'F') { app.openPop('filter', app.root.querySelector('[data-arg="filter"]')); return true; }
      if (k === 'x' || k === 'X') { if (filterOn(app.s.filter)) { A.clearFilter(app); app.toast('Filters cleared.'); } return true; }
      if (k === ';') { A.labelNames(app); return true; }
      if (k === 'q' || k === 'Q') { app.s.filter.me = !app.s.filter.me; app.update('head', 'body'); app.toast(app.s.filter.me ? 'Showing your cards. Press Q again to show all.' : 'Showing all cards.'); return true; }
      if (k === 'b' || k === 'B') { app.openPop('boardSwitch', app.root.querySelector('[data-arg="boardSwitch"]')); return true; }
      if (k === ']') { app.openPop('boardMenu', app.root.querySelector('[data-arg="boardMenu"]')); return true; }
      if (k === '/') { app.openCmdk('This board'); return true; }
      if (k === 'n' || k === 'N') { A.addCard(app, { dataset: { arg: target ? target.closest('[data-list]').dataset.list : 'l1' } }); return true; }
      if ((k === 'e' || k === 'E') && target) { A.quickEdit(app, { dataset: { arg: target.dataset.card } }); return true; }
      if (k === 'Enter' && focused) { A.openCard(app, focused); return true; }
      if (['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'j', 'k'].includes(k) && focused) {
        const cards = [...focused.closest('[data-cards]').querySelectorAll('.card[tabindex]:not(.is-filtered-out)')], i = cards.indexOf(focused);
        if (k === 'ArrowDown' || k === 'j') (cards[i + 1] || focused).focus();
        else if (k === 'ArrowUp' || k === 'k') (cards[i - 1] || focused).focus();
        else {
          const lists = [...app.root.querySelectorAll('.list[data-list]:not(.is-collapsed)')], li = lists.indexOf(focused.closest('.list'));
          const next = lists[li + (k === 'ArrowRight' ? 1 : -1)];
          const c = next && next.querySelectorAll('.card[tabindex]:not(.is-filtered-out)')[Math.min(i, next.querySelectorAll('.card[tabindex]').length - 1)];
          if (c) { c.focus(); c.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
        }
        return true;
      }
      if ((k === ',' || k === '.' || k === '<' || k === '>') && target) { moveCardKey(app, target.dataset.card, k); return true; }
      return false;
    }
  };

  function bulkBar(app) {
    const sel = app.mem.sel || [];
    if (!sel.length) return '';
    return `<div class="bulk" role="toolbar" aria-label="${sel.length} cards selected"><span class="semi">${sel.length} selected</span><span class="vsep"></span>
      ${['Move', 'Copy', 'Mark complete', 'Mark incomplete', 'Labels', 'Archive'].map(n => `<button class="btn btn-sm m-press" data-act="bulkDo" data-arg="${n}">${n}</button>`).join('')}<span class="vsep"></span><button class="btn btn-sm m-press" data-act="bulkClear">Clear selection</button></div>`;
  }

  /* ── drag with tilt, FLIP on drop ── */
  function bindDrag(app, board) {
    if (app.phone) return;
    board.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      const card = e.target.closest('.card[data-card]');
      if (!card || card.classList.contains('card-sep') || e.target.closest('button, input, textarea, .card-labels')) return;
      if (e.shiftKey) { e.preventDefault(); toggleSel(app, card.dataset.card); B.suppressClick = true; setTimeout(() => { B.suppressClick = false; }, 0); return; }
      const sx = e.clientX, sy = e.clientY;
      const mv = ev => { if (!B.drag && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 5) B.start(app, card, sx, sy); if (B.drag) B.move(ev.clientX, ev.clientY); };
      const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); if (B.drag) { B.suppressClick = true; setTimeout(() => { B.suppressClick = false; }, 0); B.end(true); } };
      addEventListener('pointermove', mv); addEventListener('pointerup', up);
    });
  }
  function toggleSel(app, id) {
    const sel = (app.mem.sel = app.mem.sel || []);
    const i = sel.indexOf(id); if (i < 0) { if (sel.length >= 20) { app.toast('At most 20 cards can be selected at once.'); return; } sel.push(id); } else sel.splice(i, 1);
    app.update('body');
  }
  B.start = (app, card, x, y, demo) => {
    const rr = app.root.getBoundingClientRect(), z = rr.width / app.root.offsetWidth || 1, r = card.getBoundingClientRect();
    const clone = card.cloneNode(true);
    clone.removeAttribute('data-flip'); clone.removeAttribute('data-act'); clone.removeAttribute('tabindex'); clone.setAttribute('aria-hidden', 'true');
    clone.classList.add('m-drag');
    clone.style.width = r.width / z + 'px';
    const layer = app.root.querySelector('[data-layer]');
    layer.appendChild(clone);
    const ph = document.createElement('div'); ph.className = 'card-ph'; ph.style.height = r.height / z + 'px';
    card.after(ph); card.hidden = true;
    B.drag = { app, id: card.dataset.card, el: card, clone, ph, ox: (x - r.left) / z, oy: (y - r.top) / z, rr, z, demo, from: card.closest('[data-list]').dataset.list };
    B.move(x, y);
    app.root.querySelector('[data-board-wrap]').setAttribute('aria-busy', 'true');
  };
  B.move = (x, y) => {
    const d = B.drag; if (!d) return;
    d.clone.style.left = (x - d.rr.left) / d.z - d.ox + 'px';
    d.clone.style.top = (y - d.rr.top) / d.z - d.oy + 'px';
    const lists = [...d.app.root.querySelectorAll('.list[data-list]:not(.is-collapsed)')];
    const list = lists.find(l => { const r = l.getBoundingClientRect(); return x >= r.left && x <= r.right; });
    if (!list) return;
    const box = list.querySelector('[data-cards]');
    const cards = [...box.querySelectorAll('.card[data-card]:not([hidden]):not(.is-filtered-out)')];
    const before = cards.find(c => { const r = c.getBoundingClientRect(); return y < r.top + r.height / 2; });
    if (before) { if (d.ph.nextSibling !== before) box.insertBefore(d.ph, before); }
    else { const comp = box.querySelector('[data-composer-card]'); if (comp) box.insertBefore(d.ph, comp); else if (box.lastElementChild !== d.ph) box.appendChild(d.ph); }
    const board = d.app.root.querySelector('[data-board]'), br = board.getBoundingClientRect();
    if (x > br.right - 60) board.scrollLeft += 12; else if (x < br.left + 60) board.scrollLeft -= 12;
  };
  B.end = commit => {
    const d = B.drag; if (!d) return false;
    B.drag = null;
    const app = d.app, box = d.ph.parentElement, toList = box && box.dataset.cards;
    let ix = 0;
    if (box) { for (const ch of box.children) { if (ch === d.ph) break; if (ch.dataset && ch.dataset.card && ch !== d.el) ix++; } }
    d.clone.remove(); d.ph.remove(); d.el.hidden = false;
    const wrap = app.root.querySelector('[data-board-wrap]'); if (wrap) wrap.removeAttribute('aria-busy');
    if (!commit || !toList) return true;
    const from = GW.lists.find(l => l.id === d.from), to = GW.lists.find(l => l.id === toList);
    const oldIx = from.cards.indexOf(d.id);
    if (from === to && (ix === oldIx)) return true;
    app.flip('[data-flip]', () => {
      from.cards.splice(oldIx, 1); to.cards.splice(ix, 0, d.id);
      app.update('body');
    });
    if (from !== to) app.toast(`Moved to ${to.n}.`, () => { app.flip('[data-flip]', () => { to.cards.splice(to.cards.indexOf(d.id), 1); from.cards.splice(oldIx, 0, d.id); app.update('body'); }); });
    return true;
  };
  B.cancelDrag = app => (B.drag && B.drag.app === app ? B.end(false) : false);
  function moveCardKey(app, id, k) {
    const from = listOf(id), li = GW.lists.indexOf(from), to = GW.lists[li + (k === ',' || k === '<' ? -1 : 1)];
    if (!to) return;
    app.flip('[data-flip]', () => { from.cards.splice(from.cards.indexOf(id), 1); if (k === '<' || k === '>') to.cards.unshift(id); else to.cards.push(id); app.update('body'); });
    const c = app.root.querySelector(`[data-card="${id}"]`); c && c.focus();
  }

  /* ── quick card editor ── */
  B.quick = null;
  B.closeQuick = (app, restore) => {
    if (!B.quick || B.quick.app !== app) return false;
    const q = B.quick; B.quick = null;
    q.wrap.remove();
    if (restore) app.refocus({ dataset: { fid: 'card-' + q.id } });
    return true;
  };
  A.quickEdit = (app, el) => {
    const id = el.dataset.arg, cardEl = app.root.querySelector(`.card[data-card="${id}"]`);
    if (!cardEl) return;
    app.closePop(false); B.closeQuick(app, false);
    const rr = app.root.getBoundingClientRect(), z = rr.width / app.root.offsetWidth || 1, r = cardEl.getBoundingClientRect();
    const c = GW.cards[id];
    const wrap = document.createElement('div');
    wrap.className = 'qe';
    wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true'); wrap.setAttribute('aria-label', 'Quick edit: ' + c.t);
    const W = app.root.offsetWidth, H = app.root.offsetHeight;
    let left = (r.left - rr.left) / z, top = (r.top - rr.top) / z;
    left = Math.min(left, W - (r.width / z) - 216); top = Math.min(top, H - 420);
    wrap.innerHTML = `<div class="scrim m-fade" data-act="qeClose"></div>
      <div class="qe-card m-pop" style="left:${Math.max(8, left)}px;top:${Math.max(8, top)}px;grid-template-columns:${r.width / z}px 200px">
        <div class="qe-edit"><div class="card" style="cursor:default">${c.cover ? `<div class="card-cover" style="--cover:var(--lb-${c.cover}-3)"></div>` : ''}<div class="card-in">
          ${(c.l || []).length ? `<div class="card-labels">${c.l.map(l => `<span class="lbl" style="--c:${GW.lblColor(GW.label(l).c)}"><span>${esc(GW.label(l).n)}</span></span>`).join('')}</div>` : ''}
          <label class="sr-only" for="qe-t">Card title</label><textarea class="textarea" id="qe-t" dir="auto" data-qe-title>${esc(c.t)}</textarea></div></div>
          <div class="od-row"><button class="btn btn-solid btn-lg m-press" data-act="qeSave" data-arg="${id}">Save</button><span class="muted t-12">Enter saves · Esc closes</span></div></div>
        <div class="qe-actions" role="menu" aria-label="Card actions">${GW.quickEdit.map(o => mi(Object.assign({}, o, { act: 'qeAct', arg: o.id }))).join('')}</div>
      </div>`;
    app.root.querySelector('[data-layer]').appendChild(wrap);
    B.quick = { app, id, wrap };
    requestAnimationFrame(() => wrap.querySelectorAll('.m-fade,.m-pop').forEach(x => x.classList.add('is-in')));
    const t = wrap.querySelector('[data-qe-title]');
    t.focus(); t.select();
    t.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); A.qeSave(app, { dataset: { arg: id } }); } });
  };
  Object.assign(A, {
    qeClose(app) { B.closeQuick(app, true); },
    qeSave(app, el) {
      const id = el.dataset.arg, t = B.quick.wrap.querySelector('[data-qe-title]').value.trim();
      if (!t) { B.quick.wrap.querySelector('[data-qe-title]').setAttribute('aria-invalid', 'true'); return; }
      GW.cards[id].t = t; B.closeQuick(app, false); app.update('body'); app.refocus({ dataset: { fid: 'card-' + id } }); app.toast('Card renamed.');
    },
    qeAct(app, el) {
      const k = el.dataset.arg, id = B.quick.id;
      if (k === 'open') { B.closeQuick(app, false); A.openCard(app, { dataset: { arg: id } }); return; }
      if (k === 'labels') { app.openPop('labels', el, id); return; }
      if (k === 'members') { app.openPop('members', el, id); return; }
      if (k === 'dates') { app.openPop('dates', el, id); return; }
      if (k === 'cover') { app.openPop('cover', el, id); return; }
      if (k === 'move' || k === 'copy' || k === 'mirror') { app.openPop('moveCard', el, { id, mode: k }); return; }
      if (k === 'link') { app.toast('Card link copied.'); return; }
      if (k === 'archive') { const l = listOf(id), ix = l.cards.indexOf(id); B.closeQuick(app, false); app.flip('[data-flip]', () => { l.cards.splice(ix, 1); app.update('body'); }); app.toast('Card archived.', () => { l.cards.splice(ix, 0, id); app.update('body'); }); }
    }
  });

  /* ── board actions ── */
  Object.assign(A, {
    openCard(app, el) {
      if (B.suppressClick) { B.suppressClick = false; return; }
      const id = el.dataset.arg;
      if (GW.cards[id].link) { app.toast('Opens pqlearn.example/courses/year-end in a new tab.'); return; }
      const had = !!app.s.card;
      app.s.card = id; app.s.cardFull = false; app._peekAnim = !had;
      app.mem.peekRet = 'card-' + id;
      app.root.querySelector('.shell').dataset.peek = 1;
      app.update('body');
      const h = app.root.querySelector('.peek h2'); h && h.focus({ preventScroll: true });
      /* the address becomes c/<number> and keeps the filter, so Back closes the card and the link can be shared */
      if (!app.phone) { const fq = GW.filterQS ? GW.filterQS(app.s.filter) : '', q = GW.filterURL ? GW.filterURL(fq) : ''; const h = `#/c/${GW.card ? GW.card.d(id).num : id}${q}`; try { if (had) history.replaceState({ card: id }, '', h); else history.pushState({ card: id }, '', h); } catch (e) { /* sandboxed */ } GW.strip.sync(app); }
    },
    closeCard(app) {
      const pk = app.root.querySelector('.peek');
      const done = () => { app.s.card = null; app.s.cardFull = false; app.root.querySelector('.shell').dataset.peek = 0; app.update('body'); app.refocus({ dataset: { fid: app.mem.peekRet } }); if (!app.phone) { try { const fq = GW.filterQS ? GW.filterQS(app.s.filter) : ''; history.replaceState(null, '', '#/plan' + (GW.filterURL ? GW.filterURL(fq) : '')); } catch (e) {} GW.strip.sync(app); } };
      if (pk && !pk.classList.contains('is-full')) { pk.classList.remove('is-in'); setTimeout(done, 170); } else done();
    },
    cardFull(app) { app.s.cardFull = !app.s.cardFull; app.update('body'); const b = app.root.querySelector('[data-act="cardFull"]'); b && b.focus(); if (!app.phone) { try { history.replaceState(null, '', app.s.cardFull ? '#/card/full' : '#/card'); } catch (e) {} GW.strip.sync(app); } },
    labelNames(app) { app.s.labelNames = !app.s.labelNames; const w = app.root.querySelector('[data-board-wrap]'); if (w) w.classList.toggle('show-label-names', app.s.labelNames); },
    toggleDone(app, el, e) { e.stopPropagation(); const c = GW.cards[el.dataset.arg]; c.done = el.checked; app.update('body'); },
    addCard(app, el) { app.s.addingIn = el.dataset.arg; app.update('body'); },
    addCardCancel(app) { const l = app.s.addingIn; app.s.addingIn = null; app.update('body'); app.refocus({ dataset: { fid: 'add-' + l } }); },
    addCardSave(app, el) {
      const lid = el.dataset.arg, t = app.root.querySelector(`[data-newcard="${lid}"]`), v = t.value.trim();
      if (!v) { t.focus(); return; }
      const id = 'n' + Date.now().toString(36);
      GW.cards[id] = /^https?:\/\//.test(v) ? { t: v.replace(/^https?:\/\//, ''), link: true } : { t: v };
      GW.lists.find(l => l.id === lid).cards.push(id);
      app.update('body');
      const nc = app.root.querySelector(`.card[data-card="${id}"]`); if (nc) nc.classList.add('m-rise');
    },
    addList(app) { app.mem.addingList = true; app.update('body'); const b = app.root.querySelector('[data-board]'); b.scrollLeft = b.scrollWidth; },
    addListCancel(app) { app.mem.addingList = false; app.update('body'); },
    addListSave(app) { const i = app.root.querySelector('[data-newlist]'), v = i.value.trim(); if (!v) { i.focus(); return; } GW.lists.push({ id: 'l' + Date.now().toString(36), n: v, cards: [] }); app.update('body'); const b = app.root.querySelector('[data-board]'); b.scrollLeft = b.scrollWidth; },
    expandList(app, el) { GW.lists.find(l => l.id === el.dataset.arg).collapsed = false; app.update('body'); },
    renameList(app, el) {
      const l = GW.lists.find(x => x.id === el.dataset.arg);
      el.outerHTML = `<input class="input list-name-input" value="${esc(l.n)}" aria-label="List name" data-rename="${l.id}">`;
      const i = app.root.querySelector(`[data-rename="${l.id}"]`); i.focus(); i.select();
      const done = save => { if (save && i.value.trim()) l.n = i.value.trim(); app.update('body'); };
      i.addEventListener('keydown', e => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') { e.stopPropagation(); done(false); } });
      i.addEventListener('blur', () => done(true), { once: true });
    },
    scrollBoard(app, el) { const b = app.root.querySelector('[data-board]'); b.scrollBy({ left: +el.dataset.arg * 276, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); },
    pageList(app, el) { const l = app.root.querySelector(`.list[data-list="${el.dataset.arg}"]`); l && l.scrollIntoView({ inline: 'start', block: 'nearest', behavior: 'smooth' }); },
    renameBoard(app) {
      if (GW.can && !GW.can('boardAdmin')) { app.toast('Only a board Admin can rename this board.'); return; }
      app.closePop(false);
      const bn = app.root.querySelector('.board-name'); if (!bn) return;
      const inp = document.createElement('input'); inp.className = 'input input-sm board-name-input'; inp.value = GW.boardInfo.name; inp.setAttribute('aria-label', 'Board name. Enter saves, Esc cancels'); inp.maxLength = 120;
      bn.replaceWith(inp); inp.focus({ preventScroll: true }); inp.select();
      let done = false;
      const fin = save => { if (done) return; done = true; const v = inp.value.trim(), old = GW.boardInfo.name; if (save && v && v !== old) { GW.boardInfo.name = v; const b = GW.boards.plan.find(x => x.id === 'cc'); if (b) b.n = v; app.update('head'); app.toast(`Board renamed to “${v}”.`, () => { GW.boardInfo.name = old; if (b) b.n = old; app.update('head'); }); } else app.update('head'); const n = app.root.querySelector('.board-name'); n && n.focus({ preventScroll: true }); };
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') fin(true); if (e.key === 'Escape') { e.stopPropagation(); fin(false); } });
      inp.addEventListener('blur', () => fin(true));
    },
    starBoard(app, el) { app.mem.unstar = !app.mem.unstar; el.setAttribute('aria-pressed', !app.mem.unstar); app.toast(app.mem.unstar ? 'Board unstarred.' : 'Board starred.'); },
    clearFilter(app) { Object.assign(app.s.filter, { q: '', me: false, labels: [], members: [], due: [], done: null, act: null }); app.update('head', 'body'); app.refreshPop(); },
    bulkDo(app, el) { const n = (app.mem.sel || []).length; if (el.dataset.arg === 'Mark complete' || el.dataset.arg === 'Mark incomplete') app.mem.sel.forEach(id => { GW.cards[id].done = el.dataset.arg === 'Mark complete'; }); app.mem.sel = []; app.update('body'); app.toast(`${el.dataset.arg}: ${n} cards.`); },
    bulkClear(app) { app.mem.sel = []; app.update('body'); }
  });


  /* ── Plan popovers ── */
  const back = (title, extra = '') => `<div class="pop-head"><button class="btn btn-icon btn-sm m-press" data-act="popBack" data-back aria-label="Back">${icon('chevl')}</button><span class="pop-title">${esc(title)}</span>${extra}</div>`;
  const head = (title, extra = '') => `<div class="pop-head"><span class="pop-title">${esc(title)}</span>${extra}</div>`;
  A.popBack = app => { app.pop.arg = Object.assign({}, app.pop.arg || {}, { level: null }); app.refreshPop(); };
  A.popLevel = (app, el) => { app.pop.arg = Object.assign({}, typeof app.pop.arg === 'object' ? app.pop.arg : { id: app.pop.arg }, { level: el.dataset.arg }); app.refreshPop(); };
  function subPanel(items, title) {
    return items.map(n => `<button class="mi m-press" role="menuitem" data-act="toastArg" data-arg="${esc(title)} › ${esc(n)}: the full panel is drawn in round 2."><span class="mi-label" style="white-space:normal">${esc(n)}</span></button>`).join('');
  }
  const cardIdOf = (app, arg) => (typeof arg === 'string' ? arg : (arg && arg.id) || app.s.card);

  Object.assign(POP, {
    create: () => ({ label: 'Create', align: 'end', cls: 'pop-w-300', html: `<div class="pop-body">
      ${mi({ n: 'New card', i: 'checksq', k: 'N', act: 'createCard' })}${mi({ n: 'New list', i: 'kanban', act: 'createList' })}<div class="menu-sep"></div>
      <button class="mi mi-tall m-press" role="menuitem" data-act="toastArg" data-arg="Lead is drafting a board from your goal.">${GW.orb('lead', 16)}<span class="mi-label mi-two"><span>Create board with AI</span><span class="sub">Lead proposes lists and first cards</span></span></button>
      ${mi({ n: 'Create board', i: 'plus', act: 'newBoard' })}${mi({ n: 'Start with a template', i: 'template', act: 'toastArg', arg: 'Templates open in round 2.' })}</div>` }),
    boardSwitch: (app, a, arg) => {
      const q = (arg && arg.q) || '';
      const m = b => !q || b.n.toLowerCase().includes(q.toLowerCase());
      const row = (b, kind, cur) => `<button class="mi m-press" role="menuitem" data-act="${kind === 'plan' ? 'boardOpenArg' : 'navArg'}" data-arg="${kind === 'plan' ? b.id : kind}">${icon(kind === 'plan' ? 'work' : 'kanban')}<span class="mi-label">${esc(b.n)}</span>${cur ? '<span class="mi-hint">Here</span>' : b.star ? icon('star', 14, 'chev') : ''}</button>`;
      return { label: 'Switch board', cls: 'pop-w-300', focus: 'input', html: `<div class="pop-pad" style="padding-bottom:4px"><input class="input" type="search" placeholder="Search your boards" aria-label="Search your boards" value="${esc(q)}" data-bs-q></div>
        <div class="pop-body">${GW.can && !GW.can('boardAdmin') ? '' : mi({ n: `Rename “${GW.boardInfo.name}”`, i: 'pen', act: 'renameBoard' })}<div class="menu-sep"></div>
          <div class="menu-label">Starred</div>${GW.boards.plan.filter(b => b.star && m(b)).map(b => row(b, 'plan', b.id === (GW.curBoard || 'cc'))).join('')}
          <div class="menu-label">Recent</div>${GW.boards.plan.filter(b => b.recent && m(b)).map(b => row(b, 'plan', b.id === (GW.curBoard || 'cc'))).join('')}
          <div class="menu-label">Plan boards</div>${GW.boards.plan.filter(m).map(b => row(b, 'plan', b.id === (GW.curBoard || 'cc'))).join('')}
          <div class="menu-label">Kanban boards · Agents</div>${GW.boards.kanban.filter(m).map(b => row(b, 'kanban')).join('')}
          <div class="menu-sep"></div>${mi({ n: 'All Plan boards', i: 'more', act: 'toastArg', arg: 'All Plan boards is drawn in round 2.' })}${mi({ n: 'Make a board', i: 'plus', act: 'toastArg', arg: 'New board: name it and pick a background.' })}</div>`,
        onOpen(el, app2) { const i = el.querySelector('[data-bs-q]'); i.addEventListener('input', () => { app2.pop.arg = { q: i.value }; app2.refreshPop(); const j = app2.pop.el.querySelector('[data-bs-q]'); j.focus(); j.setSelectionRange(j.value.length, j.value.length); }); } };
    },
    views: () => ({ label: 'Views', html: `<div class="pop-body"><div class="menu-label">Views of this board</div>${GW.views.map(v => `<button class="mi m-press" role="menuitemradio" aria-checked="${!!v.on}" data-act="${v.on ? 'noop' : 'toastArg'}" data-arg="${v.n} view is drawn in round 2, on this same header.">${icon(v.i)}<span class="mi-label">${v.n}</span>${v.on ? icon('check', 14) : ''}</button>`).join('')}
      <div class="menu-sep"></div><div class="menu-label">Beside the board</div>${mi({ n: 'Inbox', i: 'inbox', toggle: true })}${mi({ n: 'Planner', i: 'calendar', toggle: true })}</div>` }),
    filter: (app) => {
      const f = app.s.filter;
      const chk = (on, act, arg, label) => `<label class="frow"><input type="checkbox" class="check" ${on ? 'checked' : ''} data-act="${act}" data-arg="${arg}">${label}</label>`;
      return { label: 'Filter cards', role: 'dialog', cls: 'pop-w-560', align: 'end', focus: 'input', html: `${head('Filter cards', `<span class="kbd">F</span><button class="btn btn-sm m-press" data-act="clearFilter" ${filterOn(f) ? '' : 'disabled'}>Clear all <span class="kbd">X</span></button>`)}
        <div class="pop-body fgrid">
          <div class="fcol"><div class="fsec"><label class="field-label" for="f-q-${app.phone ? 'p' : 'd'}">Keyword</label><input class="input" id="f-q-${app.phone ? 'p' : 'd'}" type="search" placeholder="Search cards, members, labels…" value="${esc(f.q)}" data-filter-q></div>
          <div class="fsec"><span class="field-label">Members</span>${chk(f.me, 'fMe', '', `${GW.av('omar')}<span class="grow">Cards assigned to me</span><span class="kbd">Q</span>`)}${['mona', 'karim'].map(k => chk(f.members.includes(k), 'fMember', k, `${GW.av(k)}<span class="grow">${GW.people[k].n}</span>`)).join('')}</div>
          <div class="fsec"><span class="field-label">Card status</span>${chk(f.done === true, 'fDone', 'true', '<span class="grow">Marked complete</span>')}${chk(f.done === false, 'fDone', 'false', '<span class="grow">Not marked complete</span>')}</div>
          <div class="fsec"><span class="field-label">Due date</span>${[['none', 'No dates'], ['over', 'Overdue'], ['soon', 'Due in the next day'], ['later', 'Due in the next week or month']].map(([k, n]) => chk(f.due.includes(k), 'fDue', k, `<span class="grow">${n}</span>`)).join('')}</div>
          </div><div class="fcol"><div class="fsec is-grid"><span class="field-label">Labels</span>${GW.labels.filter((L, i) => app.mem.fAllLabels || i < 5 || f.labels.includes(L.id)).map(L => chk(f.labels.includes(L.id), 'fLabel', L.id, `<span class="lbl${L.c === 'none' ? ' is-none' : ''}" style="--c:${GW.lblColor(L.c)}"><span>${esc(L.n)}</span></span>`)).join('')}
            ${GW.labels.length > 5 ? `<button class="btn btn-sm m-press" data-act="fAllLabels" style="align-self:flex-start">${app.mem.fAllLabels ? 'Show fewer' : `Show all ${GW.labels.length} labels`}</button>` : ''}</div>
          <div class="fsec"><button class="frow" data-act="fActOpen" aria-expanded="${!!app.mem.fActOpen}"><span class="field-label grow" style="padding:0">Activity${f.act ? ' · 1 on' : ''}</span>${icon(app.mem.fActOpen ? 'chevu' : 'chevd', 14)}</button>${app.mem.fActOpen ? [['w1', 'Active in the last week'], ['w2', 'Active in the last two weeks'], ['w4', 'Active in the last four weeks'], ['idle', 'Without activity in the last four weeks']].map(([k, n]) => chk(f.act === k, 'fAct', k, `<span class="grow">${n}</span>`)).join('') : ''}</div>
          <div class="fsec"><span class="field-label">Match</span><div class="seg" role="group" aria-label="Match"><button aria-pressed="${f.match === 'any'}" data-act="fMatch" data-arg="any">Any match</button><button aria-pressed="${f.match === 'all'}" data-act="fMatch" data-arg="all">Exact match</button></div>
            ${chk(f.collapse, 'fCollapse', '', '<span class="grow">Collapse lists with no matching cards</span>')}</div></div>
        </div>`,
        onOpen(el, app2) { const i = el.querySelector('[data-filter-q]'); i.addEventListener('input', () => { app2.s.filter.q = i.value; app2.update('head', 'body'); }); } };
    },
    composerMore: () => ({ label: 'More', html: `<div class="pop-body">${mi({ n: 'Make a card from an image…', i: 'image', act: 'toastArg', arg: 'Pick an image; its text becomes the card.' })}${mi({ n: 'Labels', i: 'tag', act: 'toastArg', arg: 'Type #label in the title to add one.' })}${mi({ n: 'Members', i: 'user', act: 'toastArg', arg: 'Type @name in the title to add someone.' })}${mi({ n: 'Dates', i: 'clock', act: 'toastArg', arg: 'Type a date like “Fri” in the title.' })}</div>` }),
    share: (app) => ({ label: 'Share board', role: 'dialog', cls: 'pop-w-360', align: 'end', focus: 'input', html: `${head('Share board')}<div class="pop-pad">
      <div class="od-row"><label class="sr-only" for="sh-in">Name or email</label><input class="input grow" id="sh-in" placeholder="Name or email"><button class="btn btn-fill btn-lg m-press" data-act="toastArg" data-arg="Pick Member, Admin or Observer.">Member ${icon('chevd', 14)}</button><button class="btn btn-solid btn-lg m-press" data-act="toastArg" data-arg="Invitation sent.">Share</button></div>
      <div class="od-row t-12"><span class="grow ink2">${icon('link', 14)} Anyone with the invite link can join as a member</span><button class="btn btn-sm btn-fill m-press" data-act="toastArg" data-arg="Invite link copied.">Copy link</button><button class="btn btn-sm m-press" data-act="toastArg" data-arg="Invite link deleted.">Delete</button></div>
      <div class="od-row t-12"><span class="grow ink2">Visibility: ${app.mem.vis || 'Company'}</span><button class="btn btn-sm m-press" data-act="toastArg" data-arg="Change visibility from the board menu.">Change</button></div>
      <div class="seg" role="tablist" aria-label="Members"><button aria-pressed="true">Board members · 5</button><button aria-pressed="false" data-act="toastArg" data-arg="No join requests right now.">Join requests · 0</button></div>
      ${['omar', 'mona', 'karim'].map(k => `<div class="od-row">${GW.av(k, 24)}<span class="grow">${GW.people[k].n}${k === 'omar' ? ' (you)' : ''}</span><button class="btn btn-sm btn-fill m-press" data-act="toastArg" data-arg="Role: Admin, Member or Observer. Remove from board is at the bottom.">${k === 'omar' ? 'Admin' : 'Member'} ${icon('chevd', 12)}</button></div>`).join('')}
      <div class="od-row t-12"><button class="btn btn-sm m-press" data-act="toastArg" data-arg="Guest invited with a one-board link.">Invite as a guest</button><span class="grow"></span><button class="btn btn-sm btn-danger m-press" data-act="toastArg" data-arg="Leave board needs another admin first.">Leave board</button></div></div>` }),
    powerups: () => ({ label: 'Power-Ups', align: 'end', cls: 'pop-w-320', html: `${head('Power-Ups')}<div class="pop-body"><div class="menu-label">On this board</div>${[['Votes', 'vote'], ['Card aging', 'clock'], ['Calendar link', 'calendar'], ['Custom Fields', 'field']].map(([n, i]) => mi({ n, i, toggle: true, on: true })).join('')}<div class="menu-label">Made by gtmworks</div>${[['Map', 'pinmap'], ['Ask Lead on cards', 'sparkle']].map(([n, i]) => mi({ n, i, toggle: true, on: n !== 'Map' })).join('')}<div class="menu-sep"></div>${mi({ n: 'Browse every Power-Up', i: 'search', act: 'toastArg', arg: 'Featured, Custom and Categories open in round 2.' })}${mi({ n: 'Connect apps', i: 'plug', act: 'toastArg', arg: 'Connect apps opens in a later round.' })}</div>` }),
    automation: () => ({ label: 'Automation', align: 'end', cls: 'pop-w-320', html: `${head('Automation')}<div class="pop-body"><div class="menu-label">Board buttons</div>${mi({ n: 'Sort Brief & Copy by due date', i: 'bolt', act: 'toastArg', arg: 'Ran “Sort Brief & Copy by due date”.' })}${mi({ n: 'Archive Published older than 30 days', i: 'bolt', act: 'toastArg', arg: 'Ran: 0 cards archived.' })}<div class="menu-sep"></div>${['Rules', 'Scheduled', 'Due date', 'Card buttons', 'Board buttons'].map(n => mi({ n, i: 'repeat', act: 'toastArg', arg: n + ' opens in the Automation panel, round 2.' })).join('')}<div class="menu-sep"></div>${mi({ n: 'Create automation', i: 'plus', act: 'toastArg', arg: 'The rule editor opens in round 2.' })}${mi({ n: 'Suggestions, reports and activity', i: 'history', act: 'toastArg', arg: 'Opens in round 2.' })}</div>` }),
  });
  Object.assign(A, {
    closePopBtn(app) { app.closePop(); },
    createCard(app) { app.closePop(false); if (app.s.route !== 'plan') app.go('plan'); A.addCard(app, { dataset: { arg: 'l1' } }); },
    createList(app) { app.closePop(false); if (app.s.route !== 'plan') app.go('plan'); A.addList(app); },
    fMe(app) { app.s.filter.me = !app.s.filter.me; app.update('head', 'body'); },
    fMember(app, el) { tog(app.s.filter.members, el.dataset.arg); app.update('head', 'body'); },
    fDone(app, el) { const v = el.dataset.arg === 'true'; app.s.filter.done = app.s.filter.done === v ? null : v; app.update('head', 'body'); app.refreshPop(); },
    fDue(app, el) { tog(app.s.filter.due, el.dataset.arg); app.update('head', 'body'); },
    fLabel(app, el) { tog(app.s.filter.labels, el.dataset.arg); app.update('head', 'body'); },
    fMatch(app, el) { app.s.filter.match = el.dataset.arg; app.update('head', 'body'); app.refreshPop(); },
    fAllLabels(app) { app.mem.fAllLabels = !app.mem.fAllLabels; app.refreshPop(); app.place(app.pop.el, app.pop.anchor, 'end'); },
    fActOpen(app) { app.mem.fActOpen = !app.mem.fActOpen; app.refreshPop(); app.place(app.pop.el, app.pop.anchor, 'end'); },
    fAct(app, el) { app.s.filter.act = app.s.filter.act === el.dataset.arg ? null : el.dataset.arg; app.update('head', 'body'); app.refreshPop(); },
    fCollapse(app) { app.s.filter.collapse = !app.s.filter.collapse; app.update('body'); },
  });
  function tog(arr, v) { const i = arr.indexOf(v); if (i < 0) arr.push(v); else arr.splice(i, 1); }
  /* shared with app/card.js, app/card-pops.js and app/board-menus.js */
  GW.h = { listOf, tog, head, back, cardIdOf, subPanel, matches, filterOn, cardFront };

  /* ══════════════ 5 · Work › Kanban ══════════════ */
  S.kanban = {
    title: 'Work', panelLabel: 'Boards', mtitle: () => 'Work',
    panel: workPanel,
    head(app) {
      const k = app.mem.k || (app.mem.k = { arch: false, lanes: true, assignee: [], line: [] });
      return `<div class="ph-left">${workTabs(app)}<span class="vsep" aria-hidden="true"></span>
          <button class="btn board-name m-press" data-act="pop" data-arg="kboards" aria-haspopup="menu" aria-label="Board: Agent work. Switch board"><span class="od-truncate">Agent work</span>${icon('chevd', 14)}</button>
          <button class="btn btn-icon m-press ph-hide-m" data-act="toastArg" data-arg="Kanban board documentation opens in a new tab." aria-label="Kanban board documentation">${icon('help')}</button>
        </div>
        <div class="ph-right">
          <button class="btn m-press ph-hide-m" data-act="pop" data-arg="kAssignee" aria-haspopup="menu">${icon('user')}<span class="ph-label">Assignee</span>${k.assignee.length ? `<span class="count">${k.assignee.length}</span>` : ''}</button>
          <button class="btn m-press ph-hide-m" data-act="pop" data-arg="kLine" aria-haspopup="menu">${icon('tag')}<span class="ph-label">Business line</span></button>
          <button class="btn btn-icon m-press" data-act="kSearch" aria-label="Search tasks">${icon('search')}</button>
          <span class="vsep ph-hide-m" aria-hidden="true"></span>
          <button class="btn m-press ph-hide-m" data-act="kArch" aria-pressed="${k.arch}">${icon('archive')}<span class="ph-label">Show archived</span><span class="count">1</span></button>
          <button class="btn m-press ph-hide-m" data-act="kLanes" aria-pressed="${k.lanes}">${icon('share')}<span class="ph-label">Lanes by profile</span></button>
          <button class="btn btn-icon m-press ph-hide-m" data-act="kRefresh" aria-label="Refresh">${icon('refresh')}</button>
          <button class="btn m-press ph-hide-m" data-act="toastArg" data-arg="Dispatcher nudged. Idle Agents pick up Ready tasks.">${icon('bolt')}<span class="ph-label">Nudge dispatcher</span></button>
          <button class="btn btn-icon m-press ph-hide-m" data-act="kOrch" aria-label="Orchestration settings">${icon('gear')}</button>
          <button class="btn btn-icon m-press m-only" data-act="pop" data-arg="kMobile" aria-label="More board tools" data-m-only>${icon('dots')}</button>
          <button class="btn btn-solid m-press" data-act="newTask">${icon('plus')}<span class="ph-label">New task</span></button>
        </div>`;
    },
    body(app) {
      GW._app = app;
      const k = app.mem.k || (app.mem.k = { arch: false, lanes: true, assignee: [], line: [] });
      const tasks = GW.tasks.filter(t => (k.arch || !t.arch) && (!k.assignee.length || k.assignee.includes(t.a || 'none')) && (!k.q || t.t.toLowerCase().includes(k.q.toLowerCase())));
      const waitingOnMe = GW.tasks.filter(t => t.wait === GW.me);
      const col = c => {
        const ts = tasks.filter(t => t.col === c);
        let inner;
        if (c === 'In progress' && k.lanes) {
          inner = GW.agents.map(a => { const lt = ts.filter(t => t.a === a.id); return lt.length ? `<div class="lane-head">${GW.orb(a.id, 14)}${a.n}<span class="muted">${lt.length}</span></div>${lt.map(task).join('')}` : ''; }).join('');
        } else inner = ts.map(task).join('');
        if (!ts.length) inner = `<p class="t-12 muted" style="padding:8px 4px">${c === 'Blocked' ? 'Nothing blocked.' : 'No tasks here.'}</p>`;
        return `<section class="kcol" aria-label="${c}, ${ts.length} tasks"><header class="kcol-head">${icon(GW.kcolIcon[c], 14, GW.kcolIcon[c])}<span class="grow">${c}</span><span class="list-count">${ts.length}</span>${c === 'Done' ? `<button class="btn btn-sm m-press" data-act="toastArg" data-arg="Archived every Done task.">Archive all</button>` : ''}<button class="btn btn-icon btn-sm m-press" data-act="newTask" aria-label="Create task in ${c}">${icon('plus', 14)}</button></header><div class="kcol-body">${inner}</div></section>`;
      };
      return `<div class="kwrap">
        ${waitingOnMe.length && !app.mem.attnHidden ? `<div class="attn" role="status"><span class="dot dot-wait" aria-hidden="true"></span><span class="grow"><span class="semi">${waitingOnMe.length} task waits on you:</span> “${esc(waitingOnMe[0].t)}”</span><button class="btn btn-sm btn-fill m-press" data-act="openTaskId" data-arg="${waitingOnMe[0].id}">Open</button><button class="btn btn-sm m-press" data-act="attnHide">Hide</button></div>` : app.mem.attnHidden ? `<div class="attn is-quiet"><span class="grow muted t-12">1 task waits on you</span><button class="btn btn-sm m-press" data-act="attnHide">Show</button></div>` : '<div></div>'}
        <div class="board-wrap">
        <div class="board-edge is-start is-off" data-kedge-start><button class="btn m-press" data-act="kScroll" data-arg="-1" aria-label="Scroll to earlier columns" title="Earlier columns">${icon('chevl', 14)}</button></div>
        <div class="kboard" data-kboard aria-label="Agent work columns">${GW.kcols.map(col).join('')}<div class="trash" aria-label="Trash: drop a task here to delete it">${icon('trash', 14)}&nbsp;Trash</div></div>
        <div class="board-edge is-off" data-kedge><button class="btn m-press" data-act="kScroll" data-arg="1">${icon('chevr', 14)}<span data-kedge-n></span></button></div>
        ${app.s.task ? taskPeek(app) : ''}
        ${(app.mem.ksel || []).length ? `<div class="bulk" role="toolbar" aria-label="${app.mem.ksel.length} tasks selected"><span class="semi">${app.mem.ksel.length} selected</span><span class="vsep"></span>${['Move →', 'Block', 'Unblock', 'Complete', 'Set priority', 'Give to an Agent', 'Archive'].map(n => `<button class="btn btn-sm m-press" data-act="kBulk" data-arg="${n}">${n}</button>`).join('')}<button class="btn btn-sm btn-danger m-press" data-act="kBulk" data-arg="Delete">Delete</button><span class="vsep"></span><button class="btn btn-sm m-press" data-act="kBulkClear">Clear</button></div>` : ''}
      </div></div>`;
    },
    after(app) {
      const kb = app.root.querySelector('[data-kboard]'), edge = app.root.querySelector('[data-kedge]');
      if (!kb || !edge) return;
      const upd = () => {
        const vis = kb.scrollLeft + kb.clientWidth;
        const n = [...kb.querySelectorAll('.kcol')].filter(c => c.offsetLeft + c.offsetWidth * .5 > vis).length;
        edge.classList.toggle('is-off', n === 0);
        edge.querySelector('[data-kedge-n]').textContent = n;
        const lab = `${n} more column${n > 1 ? 's' : ''}`; edge.querySelector('button').setAttribute('aria-label', 'Scroll right: ' + lab); edge.querySelector('button').title = lab;
        const st = app.root.querySelector('[data-kedge-start]'); if (st) st.classList.toggle('is-off', kb.scrollLeft < 8);
      };
      if (app.mem.kScroll) kb.scrollLeft = app.mem.kScroll;
      kb.addEventListener('scroll', () => { app.mem.kScroll = kb.scrollLeft; upd(); }, { passive: true });
      kb.addEventListener('wheel', e => { if (e.shiftKey && !e.deltaX) { kb.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
      requestAnimationFrame(upd);
      const pk = app.root.querySelector('.peek');
      if (pk && app._peekAnim) { app._peekAnim = false; pk.classList.add('m-from-end'); requestAnimationFrame(() => requestAnimationFrame(() => pk.classList.add('is-in'))); }
    },
    key(app, e) {
      if (e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && app.s.task) {
        const t = GW.tasks.find(x => x.id === app.s.task), i = GW.kcols.indexOf(t.col), n = GW.kcols[i + (e.key === 'ArrowRight' ? 1 : -1)];
        if (n) { t.col = n; app.update('body'); app.toast(`Moved to ${n}.`); }
        return true;
      }
      return false;
    }
  };
  function task(t) {
    const a = t.a && GW.agent(t.a);
    const who = a ? `<span class="who">${GW.orb(a.id, 16)}${a.n}</span>` : '<span class="who muted">Needs assignee</span>';
    const wait = t.wait ? (t.wait === GW.me ? '<span class="tag tag-wait">Waiting on you</span>' : `<span class="tag">Waiting on ${GW.people[t.wait].n}</span>`) : '';
    const prog = t.prog ? `<span class="progress" style="flex:1;min-width:64px"><span class="bar"><i style="--p:${t.prog[0] / t.prog[1]}"></i></span><span>${t.prog[0]}/${t.prog[1]}</span></span>` : '';
    return `<article class="task" tabindex="0" data-act="openTaskId" data-arg="${t.id}" data-fid="task-${t.id}" ${GW._app && GW._app.s.task === t.id ? 'aria-current="true"' : ''} aria-label="${esc(t.t)}, ${t.p}">
      <div class="task-top"><label class="hit task-sel" data-act="noop"><input type="checkbox" class="check" data-act="kSel" data-arg="${t.id}" aria-label="Select ${esc(t.t)}"${(GW._app && (GW._app.mem.ksel || []).includes(t.id)) ? ' checked' : ''}></label><span class="t" dir="auto">${esc(t.t)}</span><span class="prio${t.p === 'P1' ? ' p1' : ''}">${t.p}</span></div>
      <div class="task-meta">${who}${wait}${t.stale ? '<span class="tag tag-danger">Stale</span>' : ''}${t.line ? `<span class="tag">${esc(t.line)}</span>` : ''}<span class="od-nowrap">${esc(t.age)}</span>${t.arch ? '<span class="tag">Archived</span>' : ''}</div>
      ${prog ? `<div class="task-meta">${prog}</div>` : ''}
    </article>`;
  }
  function taskPeek(app) {
    const t = GW.tasks.find(x => x.id === app.s.task), d = GW.taskDetail[t.id] || { status: t.col, priority: t.p, model: 'Claude Sonnet 5.5', line: t.line || '—', assignee: t.a, desc: 'No description yet.', todo: [], waits: [], files: [], comments: [] };
    const tab = app.mem.kTab || 'Comments';
    const a = d.assignee && GW.agent(d.assignee);
    return `<section class="peek${app.s.cardFull ? ' is-full no-side' : ''}" role="dialog" aria-label="Task: ${esc(t.t)}">
      <header class="peek-head"><button class="btn btn-icon peek-back m-press" data-act="closeTask" aria-label="Back to the board">${icon('back')}</button><span class="tag">${icon(GW.kcolIcon[t.col], 12)}${t.col}</span><span class="grow"></span>
        <button class="btn m-press ph-hide-m" data-act="taskFull" aria-pressed="${app.s.cardFull}">${icon(app.s.cardFull ? 'shrink' : 'expand')}<span>${app.s.cardFull ? 'Side peek' : 'Open full'}</span></button>
        <button class="btn btn-icon m-press" data-act="pop" data-arg="taskActions" aria-label="Task actions">${icon('dots')}</button><button class="btn btn-icon m-press" data-act="closeTask" aria-label="Close the task (Esc)">${icon('x')}</button></header>
      <div hidden></div>
      <div class="peek-body"><div class="peek-main">
        <div class="card-title-big"><h2 tabindex="-1" dir="auto">${esc(t.t)}</h2></div>
        <dl class="props">
          <dt>Status</dt><dd><button class="btn btn-sm btn-fill m-press" data-act="pop" data-arg="taskStatus">${icon(GW.kcolIcon[t.col], 14)}${t.col}${icon('chevd', 12)}</button><span class="muted t-12">Shift ← → moves it</span></dd>
          <dt>Assignee</dt><dd>${a ? `<button class="btn btn-sm btn-fill m-press" data-act="toastArg" data-arg="Give it to another Agent.">${GW.orb(a.id, 16)}${a.n}</button>` : '<button class="btn btn-sm btn-fill m-press">Needs assignee</button>'}</dd>
          <dt>Priority</dt><dd><span class="prio${t.p === 'P1' ? ' p1' : ''}">${t.p}</span></dd>
          <dt>Model</dt><dd><span class="t-12 ink2">${esc(d.model)}</span></dd>
          <dt>Business line</dt><dd><span class="tag">${esc(d.line)}</span></dd>
          ${t.wait ? `<dt>Waits for</dt><dd>${t.wait === GW.me ? '<span class="tag tag-wait">You</span>' : `<span class="tag">${GW.people[t.wait].n}</span>`}</dd>` : ''}
        </dl>
        <section class="sec"><div class="sec-head">${icon('desc')}<h3>Description</h3><button class="btn btn-sm btn-fill m-press" data-act="toastArg" data-arg="Edit the description. Ctrl+Enter saves.">Edit</button></div><div class="sec-body"><p class="desc" dir="auto">${esc(d.desc)}</p>
          ${d.todo.map(x => `<label class="chk${x.d ? ' is-done' : ''}"><input type="checkbox" class="check" ${x.d ? 'checked' : ''}><span class="t">${esc(x.t)}</span></label>`).join('')}</div></section>
        ${d.waits.length ? `<section class="sec"><div class="sec-head">${icon('clock')}<h3>Waits for</h3><button class="btn btn-sm m-press" data-act="toastArg" data-arg="Pick a task this one waits for.">Add</button></div><div class="sec-body">${d.waits.map(w => `<div class="od-row"><span class="dot" aria-hidden="true"></span><span class="grow">${esc(w)}</span><button class="btn btn-sm m-press" data-act="toastArg" data-arg="Removed.">Remove</button></div>`).join('')}</div></section>` : ''}
        ${d.files.length ? `<section class="sec"><div class="sec-head">${icon('clip')}<h3>Files</h3><button class="btn btn-sm m-press" data-act="toastArg" data-arg="Pick files to add.">Add files</button></div><div class="sec-body">${d.files.map(f => `<div class="attach"><span class="thumb">MD</span><span class="body"><span>${esc(f.n)}</span><span class="sub">${esc(f.meta)}</span></span><span class="od-row" style="--od-gap:2px"><button class="btn btn-sm m-press" data-act="toastArg" data-arg="Opening ${esc(f.n)}.">Open</button><button class="btn btn-sm m-press" data-act="toastArg" data-arg="Downloading.">Download</button></span></div>`).join('')}</div></section>` : ''}
        <section class="sec"><div class="sec-head">${icon('bolt')}<h3>Actions</h3></div><div class="sec-body"><div class="actrow">${['Specify', 'Decompose', 'Block', 'Complete', 'Archive'].map(n => `<button class="btn btn-sm btn-fill m-press" data-act="toastArg" data-arg="${n}: done.">${n}</button>`).join('')}<button class="btn btn-sm btn-danger m-press" data-act="toastArg" data-arg="Delete the task? Confirm in the next step.">Delete</button></div></div></section>
        ${t.col === 'Review' ? `<section class="sec"><div class="sec-head">${icon('checksq')}<h3>Review</h3></div><div class="sec-body"><div class="actrow"><button class="btn btn-sm btn-solid m-press">Pass</button><button class="btn btn-sm btn-fill m-press">Send back…</button></div></div></section>` : ''}
        <section class="sec"><div class="tabs" role="tablist" aria-label="Task talk" data-tabs="ktab" style="height:32px;border-bottom:1px solid var(--line-1)">${['Comments', 'Activity', 'Runs'].map(x => `<button class="tab m-press" role="tab" aria-selected="${tab === x}" data-act="kTab" data-arg="${x}">${x}</button>`).join('')}<span class="m-underline" aria-hidden="true"></span></div>
          <div class="sec-body" style="padding:0">${tab === 'Comments' ? d.comments.map(cm => `<div class="comment"><span>${GW.face(cm.who, 24)}</span><div><div class="head"><span class="semi">${GW.nameOf(cm.who)}</span><span class="meta">${cm.time}</span></div><p class="bubble" dir="auto">${esc(cm.text)}</p></div></div>`).join('') + `<div class="comment-new"><label class="sr-only" for="tk-c">Write a comment</label><textarea class="textarea" id="tk-c" placeholder="Write a comment…"></textarea><div class="od-row"><button class="btn btn-sm btn-solid m-press" data-act="toastArg" data-arg="Comment posted.">Post</button><button class="btn btn-sm btn-fill m-press" data-act="toastArg" data-arg="${a ? a.n : 'The Agent'} started.">Start ${a ? a.n : 'Agent'}</button></div></div>`
            : tab === 'Activity' ? '<p class="t-12 ink2">Lead made this task from the Team chat · 10:03<br>Copywriter started · 10:05</p>' : `<div class="attach"><span class="thumb">RUN</span><span class="body"><span>Run 1 · Copywriter</span><span class="sub">Started 10:05 · running</span></span><button class="btn btn-sm m-press" data-act="toastArg" data-arg="Worker log refreshed.">Worker log</button></div>`}</div></section>
      </div><aside class="peek-side"></aside></div>
      <footer class="peek-foot"><button class="btn m-press" data-act="toastArg" data-arg="Reassign to another Agent, or reclaim.">${icon('repeat')}Recovery</button><button class="btn m-press" data-act="toastArg" data-arg="Home channels notified.">${icon('bell')}Notify the paired phone</button><span class="grow"></span><span class="muted t-12">${t.id.toUpperCase()}</span></footer>
    </section>`;
  }
  Object.assign(A, {
    openTaskId(app, el) { if (app.s.route !== 'kanban') { app.go('kanban', { task: el.dataset.arg }); return; } const had = !!app.s.task; app.s.task = el.dataset.arg; app._peekAnim = !had; app.mem.peekRet = 'task-' + el.dataset.arg; app.root.querySelector('.shell').dataset.peek = 1; GW._app = app; app.update('body'); const h = app.root.querySelector('.peek h2'); h && h.focus({ preventScroll: true }); },
    closeTask(app) { const pk = app.root.querySelector('.peek'); const done = () => { app.s.task = null; app.s.cardFull = false; app.root.querySelector('.shell').dataset.peek = 0; app.update('body'); app.refocus({ dataset: { fid: app.mem.peekRet } }); if (!app.phone) GW.strip.sync(app); }; if (pk) { pk.classList.remove('is-in'); setTimeout(done, 170); } else done(); },
    taskFull(app) { app.s.cardFull = !app.s.cardFull; app.update('body'); },
    kTab(app, el) { app.mem.kTab = el.dataset.arg; app.update('body'); app.root.querySelector(`[data-act="kTab"][data-arg="${el.dataset.arg}"]`).focus(); },
    kArch(app) { app.mem.k.arch = !app.mem.k.arch; app.update('head', 'body'); },
    kLanes(app) { app.mem.k.lanes = !app.mem.k.lanes; app.update('head', 'body'); },
    kRefresh(app, el) { el.classList.add('is-loading'); const b = app.root.querySelector('[data-kboard]'); b.setAttribute('aria-busy', 'true'); b.querySelectorAll('.kcol-body').forEach(c => { c.innerHTML = '<div class="task"><span class="skel m-skel" style="width:85%"></span><span class="skel m-skel" style="width:50%"></span></div>'; }); setTimeout(() => app.update('body'), 700); setTimeout(() => el.classList.remove('is-loading'), 700); },
    kSearch(app) { const b = app.root.querySelector('.kboard'); if (app.root.querySelector('[data-ksearch]')) return; const bar = document.createElement('div'); bar.className = 'attn'; bar.innerHTML = `<label class="sr-only" for="ks">Search tasks</label><input class="input" id="ks" placeholder="Search tasks" data-ksearch style="max-width:320px"><span class="muted t-12">Search archived tasks with Show archived on.</span>`; b.before(bar); const i = bar.querySelector('input'); i.focus(); i.addEventListener('input', () => { app.mem.k.q = i.value; const kb = app.root.querySelector('[data-kboard]'); const tmp = document.createElement('div'); tmp.innerHTML = S.kanban.body(app); kb.replaceWith(tmp.querySelector('[data-kboard]')); S.kanban.after(app); }); },
    kScroll(app, el) { const b = app.root.querySelector('[data-kboard]'); b.scrollBy({ left: 264 * (+el.dataset.arg || 1), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); },
    attnHide(app) { app.mem.attnHidden = !app.mem.attnHidden; app.update('body'); },
    kSel(app, el, e) { e.stopPropagation(); const s = (app.mem.ksel = app.mem.ksel || []); tog(s, el.dataset.arg); app.update('body'); },
    kBulk(app, el) { const n = app.mem.ksel.length; app.mem.ksel = []; app.update('body'); app.toast(`${el.dataset.arg.replace(' →', '')}: ${n} tasks.`, () => {}); },
    kBulkClear(app) { app.mem.ksel = []; app.update('body'); },
    kOrch(app, el) { app.openModal(`${head('Orchestration settings', `<button class="btn btn-icon m-press" data-act="closeModal" aria-label="Close">${icon('x')}</button>`)}<div class="pop-pad">
      <div class="od-field"><label class="field-label" for="o-a">Orchestrator Agent</label><select class="input" id="o-a">${GW.agents.map(a => `<option>${a.n}</option>`).join('')}</select></div>
      <div class="od-field"><label class="field-label" for="o-d">Default Agent</label><select class="input" id="o-d">${GW.agents.map(a => `<option>${a.n}</option>`).join('')}</select></div>
      <label class="frow"><input type="checkbox" class="check" checked>Break up new triage tasks automatically</label><label class="frow"><input type="checkbox" class="check">Promote children</label>
      <div class="od-row"><button class="btn btn-solid m-press" data-act="closeModal">Save</button><button class="btn m-press" data-act="toastArg" data-arg="Settings read again.">Read again</button></div></div>`, { cls: 'modal modal-sm', label: 'Orchestration settings', ret: el }); },
    newTask(app, el) {
      app.openModal(`${head('New task', `<button class="btn btn-icon m-press" data-act="closeModal" aria-label="Close">${icon('x')}</button>`)}<div class="pop-pad" style="overflow-y:auto">
        <div class="od-field"><label class="field-label" for="nt-t">Title <span aria-hidden="true">*</span></label><input class="input" id="nt-t" placeholder="A rough idea is fine; it lands in Triage" data-nt-title aria-required="true" aria-describedby="nt-err"><span class="field-error" id="nt-err" hidden>Write a title so the Agent knows what to do.</span></div>
        <div class="od-row"><div class="od-field grow"><label class="field-label" for="nt-a">Agent</label><select class="input" id="nt-a"><option>Let Lead decide</option>${GW.agents.map(a => `<option>${a.n}</option>`).join('')}</select></div><div class="od-field" style="width:96px"><label class="field-label" for="nt-p">Priority</label><select class="input" id="nt-p"><option>P2</option><option>P1</option><option>P3</option></select></div></div>
        <div class="od-row"><div class="od-field grow"><label class="field-label" for="nt-l">Business line</label><select class="input" id="nt-l"><option>Courses</option><option>Content</option><option>Ads</option><option>SEO</option></select></div><div class="od-field grow"><label class="field-label" for="nt-w">Workspace</label><select class="input" id="nt-w"><option>Temporary</option><option>Git worktree</option><option>Folder</option></select></div></div>
        <details><summary class="t-12 ink2" style="cursor:pointer;min-height:28px;display:flex;align-items:center">More: skills, parent task, goal mode</summary><div class="pop-pad" style="padding:8px 0 0"><div class="od-field"><label class="field-label" for="nt-s">Skills</label><input class="input" id="nt-s" placeholder="SEO article, Ad copy variants"></div><div class="od-field"><label class="field-label" for="nt-pa">Parent task</label><input class="input" id="nt-pa" placeholder="None"></div><label class="frow"><input type="checkbox" class="check">Goal mode, up to 20 turns</label></div></details>
        <div class="od-row"><button class="btn btn-solid m-press" data-act="ntSave">Add task</button><button class="btn m-press" data-act="closeModal">Cancel</button></div></div>`, { cls: 'modal modal-sm', label: 'New task', ret: el, focus: '[data-nt-title]' });
      const i = app.modal.wrap.querySelector('[data-nt-title]');
      i.addEventListener('blur', () => { if (i.dataset.touched) validateNt(app); });
      i.addEventListener('input', () => { if (i.getAttribute('aria-invalid') === 'true') validateNt(app); });
      i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); A.ntSave(app); } });
    },
    ntSave(app) {
      const i = app.modal.wrap.querySelector('[data-nt-title]'); i.dataset.touched = 1;
      if (!validateNt(app)) { i.focus(); return; }
      GW.tasks.unshift({ id: 't' + Date.now().toString(36), t: i.value.trim(), col: 'Triage', a: null, p: app.modal.wrap.querySelector('#nt-p').value, age: 'now' });
      app.closeModal(false); if (app.s.route !== 'kanban') app.go('kanban'); else app.update('body'); app.toast('Task added to Triage.');
    }
  });
  function validateNt(app) { if (!app.modal) return true; const i = app.modal.wrap.querySelector('[data-nt-title]'), err = app.modal.wrap.querySelector('#nt-err'), ok = !!i.value.trim(); i.setAttribute('aria-invalid', !ok); if (err) err.hidden = ok; return ok; }
  Object.assign(POP, {
    kboards: () => ({ label: 'Kanban boards', cls: 'pop-w-280', html: `<div class="pop-body"><div class="menu-label">Kanban boards · Agents</div>${GW.boards.kanban.map((b, i) => `<button class="mi m-press" role="menuitem" data-act="toastArg" data-arg="${esc(b.n)} opens.">${icon('kanban')}<span class="mi-label">${esc(b.n)}</span>${i ? '' : '<span class="mi-hint">Here</span>'}</button>`).join('')}<div class="menu-sep"></div>${[['New board', 'plus'], ['Import board (.tar.gz)', 'upload'], ['Rename board', 'pen'], ['Export board', 'upload']].map(([n, i]) => mi({ n, i, act: 'toastArg', arg: n + ': opens a small form.' })).join('')}${mi({ n: 'Delete board', i: 'trash', danger: true, act: 'toastArg', arg: 'Delete asks you to confirm first.' })}<div class="menu-sep"></div>${mi({ n: 'Work for a Member goes on the Plan board', i: 'work', act: 'navArg', arg: 'plan' })}</div>` }),
    kAssignee: (app) => ({ label: 'Assignee', role: 'dialog', html: `<div class="pop-body">${GW.agents.map(a => `<label class="frow"><input type="checkbox" class="check" ${app.mem.k.assignee.includes(a.id) ? 'checked' : ''} data-act="kAss" data-arg="${a.id}">${GW.orb(a.id, 16)}<span class="grow">${a.n}</span></label>`).join('')}<label class="frow"><input type="checkbox" class="check" ${app.mem.k.assignee.includes('none') ? 'checked' : ''} data-act="kAss" data-arg="none"><span class="grow">Needs assignee</span></label><div class="menu-sep"></div>${mi({ n: 'Clear filters', i: 'x', act: 'kClear' })}</div>` }),
    kLine: () => ({ label: 'Business line', role: 'dialog', html: `<div class="pop-body">${['Courses', 'Content', 'Ads', 'SEO'].map(n => `<label class="frow"><input type="checkbox" class="check" data-act="toastArg" data-arg="Filtered by ${n}.">${n}</label>`).join('')}</div>` }),
    kMobile: (app) => ({ label: 'Board tools', align: 'end', html: `<div class="pop-body">${mi({ n: 'Assignee', i: 'user', act: 'kMob', arg: 'kAssignee' })}${mi({ n: 'Business line', i: 'tag', act: 'kMob', arg: 'kLine' })}<div class="menu-sep"></div>${mi({ n: 'Show archived', i: 'archive', toggle: true, on: app.mem.k.arch })}${mi({ n: 'Lanes by profile', i: 'share', toggle: true, on: app.mem.k.lanes })}${mi({ n: 'Refresh', i: 'refresh', act: 'toastArg', arg: 'Board refreshed.' })}${mi({ n: 'Nudge dispatcher', i: 'bolt', act: 'toastArg', arg: 'Dispatcher nudged.' })}${mi({ n: 'Clear filters', i: 'x', act: 'kClear' })}</div>` }),
    taskActions: () => ({ label: 'Task actions', align: 'end', html: `<div class="pop-body">${['Specify', 'Decompose', '→ Review', 'Block', 'Unblock', 'Complete…', 'Archive'].map(n => mi({ n, act: 'toastArg', arg: n.replace('…', '') + ': done.' })).join('')}<div class="menu-sep"></div>${mi({ n: 'End run', i: 'stop', act: 'toastArg', arg: 'End the run? Confirm in the next step.' })}${mi({ n: 'Delete', i: 'trash', danger: true, act: 'toastArg', arg: 'Delete asks you to confirm first.' })}</div>` }),
    taskStatus: (app) => ({ label: 'Status', html: `<div class="pop-body">${GW.kcols.map(c => `<button class="mi m-press" role="menuitemradio" aria-checked="${GW.tasks.find(t => t.id === app.s.task).col === c}" data-act="setStatus" data-arg="${c}">${icon(GW.kcolIcon[c])}<span class="mi-label">${c}</span></button>`).join('')}</div>` })
  });
  Object.assign(A, {
    kMob(app, el) { const a = app.pop.anchor; app.closePop(false); app.openPop(el.dataset.arg, a); },
    kAss(app, el) { tog(app.mem.k.assignee, el.dataset.arg); app.update('head', 'body'); },
    kClear(app) { app.mem.k.assignee = []; app.closePop(false); app.update('head', 'body'); },
    setStatus(app, el) { GW.tasks.find(t => t.id === app.s.task).col = el.dataset.arg; app.closePop(false); app.update('body'); app.toast('Moved to ' + el.dataset.arg + '.'); }
  });

  /* ══════════════ Numbers (rail) ══════════════ */
  S.numbers = {
    title: 'Numbers', noPanel: true,
    head: () => `<div class="ph-left"><h1 class="ph-title">Numbers</h1></div><div class="ph-right"><div class="seg" role="group" aria-label="Period"><button aria-pressed="true">Last 7 days</button><button aria-pressed="false">Last 30 days</button></div></div>`,
    body: () => `<div class="plain"><div class="plain-in"><div class="od-grid" style="--od-cols:2">${[1, 2].map(() => `<div class="ibx-row" style="display:flex;flex-direction:column;gap:8px" aria-busy="true"><span class="skel m-skel" style="width:40%"></span><span class="skel m-skel" style="height:64px"></span></div>`).join('')}</div>
      <div class="empty" style="padding:0"><p>Numbers is redrawn in round 2. The figures shown here today (leads per day, by channel, the Agents’ work) keep their place on this page.</p><button class="btn btn-fill m-press" data-act="nav" data-arg="plan">Back to Work</button></div></div></div>`
  };

  /* ══════════════ 9 · Where everything went ══════════════ */
  S.where = {
    title: 'Where everything went', noPanel: true,
    head: () => `<div class="ph-left"><h1 class="ph-title">Where everything went</h1></div>`,
    body: () => `<div class="where"><div class="where-in"><p class="lede">Every control of the old Plan board top bar, its header row and the old gtmworks sidebar, and its home now. Nothing was removed; three duplicates were merged into one place each. Round 2 adds the homes of the open card and the board’s menus below.</p>
      ${GW.where.map(g => `<h2>${esc(g.from)}</h2><table class="wtable"><thead><tr><th scope="col">Was</th><th scope="col">Now lives</th><th scope="col">Area</th></tr></thead><tbody>${g.items.map(([a, b, c]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td><td><span class="tag">${esc(c)}</span></td></tr>`).join('')}</tbody></table>`).join('')}</div></div>`
  };

  /* ══════════════ 8 · Phone ══════════════ */
  S.phone = {
    title: 'Phone', noPanel: true,
    head: app => `<div class="ph-left"><h1 class="ph-title">Phone · 390 × 844</h1></div><div class="ph-right"><div class="seg" role="group" aria-label="Phone screen">${[['chats', 'Chats'], ['plan', 'Work › Plan'], ['card', 'Card open'], ['drawer', 'Drawer']].map(([k, n]) => `<button aria-pressed="${app.s.phoneScreen === k}" data-act="phoneScreen" data-arg="${k}">${n}</button>`).join('')}</div></div>`,
    body: app => `<div class="phone-stage"><div class="phone-cap"><h2>${{ chats: 'Chats on a phone', plan: 'Plan: one list at a time', card: 'A card opens full screen', drawer: 'The drawer holds the panel' }[app.s.phoneScreen]}</h2><p class="t-12">${{ chats: 'The rail becomes a bottom bar. Rows grow to 44 px. The task chip gives its title the full width; “Open the task” sits under it.', plan: 'Lists snap one at a time. The chips above jump to a list and show its count. Filter and the board menu stay in the header.', card: 'Every section of the side peek, in one scroll. Comments sit at the end; the bar at the bottom holds Power-Ups, Automations and Comments.', drawer: 'The menu button opens the drawer: the five places, then the page’s own panel. The orange dot on the menu button means something waits on you.' }[app.s.phoneScreen]}</p><p class="t-12 muted">This phone runs the same app. Tap anything inside it.</p></div>
      <div class="phone-frame"><span class="hw vol" aria-hidden="true"></span><span class="hw pow" aria-hidden="true"></span><section class="phone-screen"><div class="phone-content"><div data-phone-mount></div></div>
        <div class="status-bar" aria-hidden="true"><span>9:41</span><span></span><span class="icons"><svg width="15" height="12" viewBox="0 0 15 12"><path d="M1.5 10.5v-2m4 2v-4.5m4 4.5v-7m4 7v-9"/></svg><svg width="15" height="12" viewBox="0 0 16 12"><path d="M1.5 4.7a9.2 9.2 0 0 1 13 0M4.2 7.3a5.4 5.4 0 0 1 7.6 0M6.9 10a1.55 1.55 0 0 1 2.2 0"/></svg><svg width="19" height="11" viewBox="0 0 20 11"><rect x=".75" y="1.25" width="16.5" height="8.5" rx="2"/><path d="M18.5 4v3M3.2 3.4h10.4v4.2H3.2z" fill="currentColor" stroke="none"/></svg></span></div>
        <div class="camera-dot" aria-hidden="true"></div><div class="gesture" aria-hidden="true"></div></section></div></div>`,
    after(app) {
      const mount = app.root.querySelector('[data-phone-mount]'); if (!mount) return;
      const stage = app.root.querySelector('.phone-stage');
      const fit = () => { const f = app.root.querySelector('.phone-frame'); if (!f) return; const h = stage.clientHeight - 32; f.style.setProperty('--phone-zoom', Math.min(1, h / 864).toFixed(3)); };
      fit();
      GW.phoneApp = new GW.App(mount, { phone: true, state: GW.phoneState(app.s.phoneScreen, app.s.inboxCount) });
      GW.phoneApp.render();
    }
  };
  GW.phoneState = (k, n) => ({ chats: { route: 'chats' }, plan: { route: 'plan' }, card: { route: 'plan', card: 'k4' }, drawer: { route: 'chats', drawer: true } }[k] && Object.assign({ inboxCount: n }, { chats: { route: 'chats' }, plan: { route: 'plan' }, card: { route: 'plan', card: 'k4' }, drawer: { route: 'chats', drawer: true } }[k]));
  A.phoneScreen = (app, el) => { app.s.phoneScreen = el.dataset.arg; app.render(); try { history.replaceState(null, '', '#/phone/' + el.dataset.arg); } catch (e) {} };
})();
