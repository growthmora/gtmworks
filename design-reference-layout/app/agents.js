/* gtmworks · round 4 · part B: the Agents place. A rail item (Agents get their own place, because people direct them:
   Chats is for talking, Agents is for setting up who does the work). Every Agent has a page with nine tabs, a live
   screen, a look window, and an emergency Pause. Reached from the rail, any Agent face (a small card), and Lead's dock. */
(function () {
  const GW = window.GW, A = GW.acts, esc = GW.esc, icon = GW.icon, U = GW.u, S = GW.screens;
  const AG = GW.AG = { tabs: [['activity', 'Activity'], ['tasks', 'Tasks'], ['files', 'Files'], ['memory', 'Memory'], ['routines', 'Routines'], ['tools', 'Tools'], ['learning', 'Learning'], ['log', 'Log'], ['settings', 'Settings']], parts: {} };
  const ag = app => GW.agent(app.s.agent);
  const st = app => (app.mem.ag = app.mem.ag || { tab: 'activity' });
  AG.face = (a, s) => `<span class="ag-face" data-shape="${a.look.auto ? 'circle' : a.look.shape}" data-temper="${a.look.temper}">${GW.orb(a.id, s, true)}</span>`;
  GW.agents.forEach(a => { if (a.look && !a.look.auto) a.c = `var(--agent-${a.look.colour})`; });

  /* the page redraws itself when a [data-set] field or search changes */
  GW.r4.redraw = app => { if (GW.st && GW.st.isOpen(app)) { GW.st.draw(app); return; } app.update('body', 'head'); }; /* round 7: every page's search box redraws its page (it used to stop at Agents) */

  /* ── rail: an Agents place after Chats; on a phone it takes Numbers' tab, and Numbers moves into More ── */
  const P = GW.App.prototype, baseRail = P.rail, baseTab = P.tabbar;
  P.rail = function () {
    const cur = this.s.route === 'agents' ? ' aria-current="page"' : '';
    return baseRail.call(this).replace(/(<button class="rail-item m-press" data-act="nav" data-arg="work")/, `<button class="rail-item m-press" data-act="nav" data-arg="agents"${cur}><span class="well">${icon('bot')}</span><span>Agents</span></button>$1`);
  };
  P.tabbar = function () {
    const cur = this.s.route === 'agents' ? ' aria-current="page"' : '';
    return baseTab.call(this).replace(/<button data-act="nav" data-arg="numbers"[^>]*>[\s\S]*?<\/button>/, `<button data-act="nav" data-arg="agents"${cur}>${icon('bot')}<span>Agents</span></button>`);
  };
  const baseAst = P.astrip;
  P.astrip = function () { const keep = GW.agents.map(a => a.state); GW.agents.forEach(a => { if (a.paused) a.state = 'Paused'; }); const html = baseAst.call(this); GW.agents.forEach((a, i) => { a.state = keep[i]; }); return html.replace(/data-act="dockAgent" data-arg="(\w+)"/g, 'data-act="pop" data-arg="agentCard" data-agent="$1" aria-haspopup="dialog"'); };

  /* ── an Agent's card, from any face ── */
  GW.pops.agentCard = (app, a) => {
    const x = GW.agent(a.dataset.agent || app.s.agent || 'lead');
    return { label: `${x.n}`, role: 'dialog', cls: 'pop-w-300', html: `<div class="pop-pad ag-card">
      <div class="od-row">${AG.face(x, 40)}<div class="grow"><p class="semi">${esc(x.n)} ${x.main ? '<span class="tag">Main</span>' : ''}</p><p class="muted t-12">${esc(x.paused ? 'Paused' : x.state)}</p></div></div>
      <p class="ink2 t-12">${esc(x.about)}</p>
      <div class="od-row ag-card-acts"><button class="btn btn-solid m-press" data-act="agOpen" data-arg="${x.id}">Open its page</button>${GW.atLeast('writer') ? `<button class="btn m-press" data-act="agChat" data-arg="${x.id}">${icon('chat', 14)}Talk</button>` : ''}<button class="btn m-press" data-act="agOpen" data-arg="${x.id}|activity|screen">${icon('screen', 14)}Screen</button></div></div>` };
  };

  /* ── the list of Agents ── */
  const listPage = app => {
    const q = GW.r4q('agents').toLowerCase(), sort = GW.r4.sort.agents || 'main';
    const rows = GW.agents.filter(a => !q || (a.n + a.about).toLowerCase().includes(q)).sort((x, y) => sort === 'name' ? x.n.localeCompare(y.n) : (y.main ? 1 : 0) - (x.main ? 1 : 0));
    return `<div class="ag-page"><div class="ag-in">
      <p class="ink2">Your Agents do the work; you direct them. Open one to see what it remembers, what it runs on a schedule, what it may use, and its screen.</p>
      ${U.listBar('agents', 'Search agents', [['main', 'Main agent first'], ['name', 'Name']], sort, rows.length, GW.agents.length)}
      <div class="ag-grid">${rows.map(a => `<button class="ag-tile m-press" data-act="agOpen" data-arg="${a.id}">${AG.face(a, 40)}<span class="ag-tile-t"><span class="semi">${esc(a.n)}${a.main ? ' <span class="tag">Main</span>' : ''}</span><span class="muted t-12">${esc(a.about)}</span><span class="t-12">${U.state(a.paused ? 'Paused' : a.state === 'Idle' ? 'Idle' : a.state === 'Working' ? 'Working' : 'Waiting on you')}</span></span></button>`).join('') || U.empty('No agent matches. Clear the search.')}</div>
      ${GW.AG.profiles ? GW.AG.profiles(app) : ''}
    </div></div>`;
  };

  /* ── one Agent's page ── */
  const head = app => {
    const a = ag(app);
    if (!a) return `<div class="ph-left"><h1 class="ph-title">Agents</h1><span class="muted t-12">${GW.agents.length}</span></div><div class="ph-right">${GW.atLeast('admin') ? `<button class="btn btn-fill m-press" data-act="newAgent">${GW.orb('lead', 16)}<span class="ph-label">Ask Lead for an agent</span></button>` : ''}</div>`;
    return `<div class="ph-left"><button class="btn btn-icon m-press" data-act="agAll" aria-label="All agents">${icon('chevl')}</button>${AG.face(a, 20)}<h1 class="ph-title">${esc(a.n)}</h1>${a.main ? '<span class="tag">Main</span>' : ''}<span class="muted t-12 ph-hide-m">${esc(a.paused ? 'Paused' : a.state)}</span></div>
      <div class="ph-right">${GW.atLeast('writer') ? `<button class="btn m-press" data-act="agChat" data-arg="${a.id}">${icon('chat')}<span class="ph-label">Talk</span></button>` : ''}${GW.atLeast('manager') && a.state === 'Working' && !a.paused ? `<button class="btn m-press" data-act="agStop" data-arg="${a.id}" title="Stop what it is running now">${icon('stop')}<span class="ph-label">Stop</span></button>` : ''}${GW.atLeast('admin') ? `<button class="btn ${a.paused ? 'btn-solid' : ''} m-press" data-act="agPause" data-arg="${a.id}" aria-pressed="${a.paused}">${icon(a.paused ? 'play' : 'pause')}<span class="ph-label">${a.paused ? 'Resume' : 'Pause'}</span></button>` : ''}</div>`;
  };
  const page = app => {
    const a = ag(app); if (!a) return listPage(app);
    const s = st(app), tab = s.tab;
    const big = GW.atLeast('admin') ? `<button class="ag-big m-press" data-act="agLook" data-arg="${a.id}" aria-label="Change ${esc(a.n)}’s look">${AG.face(a, 72)}<span class="ag-pen">${icon('pen', 12)}</span></button>` : `<button class="ag-big m-press" data-act="agHop" aria-label="${esc(a.n)}">${AG.face(a, 72)}</button>`;
    return `<div class="ag-page"><div class="ag-in">
      ${a.paused ? `<div class="ag-paused" role="status">${icon('pause', 16)}<span class="grow">${esc(a.n)} is paused. It won’t start new work or routines until you resume it.</span>${GW.atLeast('admin') ? `<button class="btn btn-sm btn-solid m-press" data-act="agPause" data-arg="${a.id}">Resume</button>` : ''}</div>` : ''}
      <div class="ag-hero">${big}<div class="ag-hero-t"><p class="t-20 semi">${esc(a.n)} ${a.main ? '<span class="tag">Main</span>' : ''}</p><p class="ink2">${esc(a.about)}</p><p class="muted t-12">${a.main ? 'Main agent · ' : ''}${a.made ? esc(a.made) + ' · ' : ''}${esc(a.paused ? 'Paused' : a.state === 'Waiting on you' ? 'Waiting on you' : a.state === 'Working' ? 'Working now' : 'Idle, ready for work')}</p></div></div>
      <div class="tabs ag-tabs" role="tablist" aria-label="${esc(a.n)}" data-tabs="ag">${AG.tabs.map(([k, n]) => `<button class="tab m-press" role="tab" id="agt-${k}" aria-controls="agp" aria-selected="${tab === k}" tabindex="${tab === k ? 0 : -1}" data-act="agTab" data-arg="${k}">${n}</button>`).join('')}<span class="m-underline" aria-hidden="true"></span></div>
      <div class="ag-panel" id="agp" role="tabpanel" aria-labelledby="agt-${tab}">${(AG.parts[tab] || (() => ''))(app, a)}</div>
    </div></div>`;
  };
  S.agents = {
    title: 'Agents', noPanel: true, mtitle: app => (ag(app) ? ag(app).n : 'Agents'),
    head, body: page,
    after(app) {
      const t = app.root.querySelector('.ag-tabs');
      if (t && !t._k) { t._k = 1; t.addEventListener('keydown', e => { if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return; e.preventDefault(); const ks = AG.tabs.map(x => x[0]), i = ks.indexOf(st(app).tab); const n = e.key === 'Home' ? 0 : e.key === 'End' ? ks.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + ks.length) % ks.length; A.agTab(app, { dataset: { arg: ks[n] } }); app.root.querySelector(`#agt-${ks[n]}`).focus(); }); }
      const sel = t && t.querySelector('[aria-selected="true"]'); if (sel && t.scrollWidth > t.clientWidth) { const l = sel.offsetLeft, r = l + sel.offsetWidth; if (l < t.scrollLeft || r > t.scrollLeft + t.clientWidth) t.scrollLeft = Math.max(0, l - 24); }
      AG.tick(app);
    }
  };

  /* ── Activity: the screen card, what it does now, its conversations ── */
  AG.screenCard = (app, a, big) => {
    const s = st(app), sc = a.screen, mine = s.control === a.id, other = a.id === 'ads' && !mine && s.otherCtl !== false;
    const canWake = GW.atLeast('writer'), viewer = !GW.atLeast('writer');
    const chip = { asleep: 'Asleep', waking: 'Waking up', awake: 'Awake' }[sc];
    const frame = sc === 'awake' ? `<div class="scr-frame${mine ? ' is-mine' : ''}" aria-label="${esc(a.n)}’s screen, live"><div class="scr-win"><div class="scr-bar"><i></i><i></i><i></i><span>${a.id === 'ads' ? 'business.facebook.com · Ads Manager' : a.id === 'copy' ? 'pqlearn.example/courses/year-end · editing' : a.id === 'seo' ? 'wordpress.pqlearn.example · New post' : 'Content Calendar · gtmworks'}</span></div><div class="scr-body">${[72, 54, 88, 40, 66].map((w, i) => `<span class="scr-line" style="--w:${w}%;--d:${i * .4}s"></span>`).join('')}<span class="scr-type">${esc(a.id === 'ads' ? 'Reels CPA EGP 61 · Carousels EGP 74' : a.id === 'copy' ? 'Early-bird ends Dec 20 — save 30%' : 'Drafting…')}</span><div class="scr-grid">${(a.id === 'ads' ? [['<b>Campaign</b>', '<b>Spend</b>', '<b>CPA</b>'], ['Year-end reels', 'EGP 4,120', 'EGP 61'], ['Carousels · Excel', 'EGP 2,380', 'EGP 74'], ['Retargeting', 'EGP 960', 'EGP 52'], ['Lead form · course', 'EGP 1,500', 'EGP 66']] : [['<b>Section</b>', '<b>Words</b>', '<b>State</b>'], ['Hero', '18', 'Rewriting'], ['Price block', '42', 'Done'], ['FAQ', '210', 'Next'], ['Footer', '35', 'Kept']]).map(r => r.map(c => `<span>${c}</span>`).join('')).join('')}</div></div></div><span class="scr-cursor" aria-hidden="true"></span><span class="scr-age" data-scr-age>Picture from 1 s ago</span>${other ? '<span class="scr-ctl">Mona has control</span>' : ''}${mine ? '<span class="scr-ctl is-mine">You have control</span>' : ''}</div>`
      : `<div class="scr-frame is-off"><span class="muted">${sc === 'waking' ? 'Waking up… the picture comes in a few seconds.' : `${esc(a.n)}’s screen is asleep.`}</span></div>`;
    const acts = sc === 'awake' ? `${big ? '' : `<button class="btn m-press" data-act="agWatch" data-arg="${a.id}">${icon('eye', 14)}Watch</button>`}${viewer || other ? '<span class="muted t-12">Watching only</span>' : mine ? `<button class="btn btn-solid m-press" data-act="agDone" data-arg="${a.id}">Done, give control back</button>` : `<button class="btn m-press" data-act="agTake" data-arg="${a.id}">Take control</button>`}${big ? `<button class="btn m-press" data-act="closeModal">Close</button>` : ''}`
      : canWake ? `<button class="btn btn-fill m-press" data-act="agWake" data-arg="${a.id}"${sc === 'waking' ? ' disabled' : ''}>${icon('play', 14)}Wake it</button>` : '<span class="muted t-12">Only Contributors and up can wake it.</span>';
    return `<div class="scr-card"><div class="od-row"><span class="ag-state ${sc === 'awake' ? 'ok' : sc === 'waking' ? 'mid' : ''}">${chip}</span><span class="grow"></span>${acts}</div>${frame}
      ${s.confirm === 'take:' + a.id ? U.confirm(`Take control from ${esc(a.n)}? It pauses while you drive, and continues when you press Done.`, 'agTakeGo', a.id, 'Allow for this session', false, 'agCancel') : ''}
      <p class="muted t-12">The screen goes to sleep after 30 idle minutes. ${GW.atLeast('admin') ? `<button class="linkbtn" data-act="agChrome" data-arg="${a.id}">Use your own Chrome instead…</button>` : ''}</p></div>`;
  };
  AG.parts.activity = (app, a) => {
    const convos = GW.agentConvos[a.id] || [];
    return U.sec(`${a.n}’s screen`, AG.screenCard(app, a), { icon: 'screen', id: 'ag-screen' }) +
      U.sec('Latest activity', `${a.paused ? `<div class="ag-now">${icon('pause', 14)}<span class="grow">${esc(a.pausedAt || 'Paused')}. Nothing new starts until it is resumed.</span></div>` : ''}${!a.paused && a.state === 'Working' ? `<div class="ag-now"><span class="dot dot-live"></span><span class="grow">Working now · started 10:31 AM</span></div>` : a.state === 'Waiting on you' ? `<div class="ag-now"><span class="dot dot-wait"></span><span class="grow">Waiting on you: an approval in the Inbox.</span><button class="btn btn-sm m-press" data-act="nav" data-arg="inbox">Open Inbox</button></div>` : ''}<ul class="ag-lines">${GW.agentLog(a.id).slice(0, 3).map(([d, t]) => `<li><span class="muted t-12">${d}</span> ${esc(t)}</li>`).join('')}</ul>`, { icon: 'history' }) +
      U.sec('Conversations', convos.length ? convos.map(c => GW.AG.gauge(app, a, c)).join('') : U.empty(`${esc(a.n)} has no open conversation.`), { icon: 'chat', count: convos.length, sub: 'How full each conversation’s memory of the chat is, what it has used, and what it cost.' }) +
      U.sec('At a glance', `<div class="ag-glance">${[['routines', `${GW.routines.filter(r => r.agent === a.id).length} routines`, 'repeat'], ['tools', `${(GW.agentTools[a.id] || []).length} tools · ${(GW.permissions[a.id] || []).length} permissions`, 'shield'], ['memory', `${GW.memory[a.id].notes.length} notes`, 'brain'], ['learning', `${(GW.learning[a.id] || []).length} things learned`, 'lightbulb']].map(([k, n, i]) => `<button class="btn m-press" data-act="agTab" data-arg="${k}">${icon(i, 14)}${n}</button>`).join('')}</div>`);
  };

  /* ── Tasks, Files, Log ── */
  AG.parts.tasks = (app, a) => {
    const t = GW.agentTasks[a.id] || [];
    return U.sec('On the board', t.length ? `<div class="ag-cols">${[...new Set(t.map(x => x[0]))].map(col => `<div class="ag-col"><p class="field-label">${esc(col)}</p>${t.filter(x => x[0] === col).map(x => `<button class="ag-task m-press" data-act="nav" data-arg="kanban">${esc(x[1])}</button>`).join('')}</div>`).join('')}</div>` : U.empty('No tasks on the board for this agent yet.'), { icon: 'kanban', right: `<button class="btn btn-sm m-press" data-act="nav" data-arg="kanban">Open the board</button>` }) +
      U.sec('How it takes tasks', `${U.sw(a.swarm, 'agFlag', a.id + '|swarm', 'Let several Agents share one big card', 'A swarm: Lead splits the card and the others work on the parts at once.', !GW.atLeast('manager'))}${U.sw(a.prAccept, 'agFlag', a.id + '|prAccept', 'Accept code changes from finished tasks', 'When a task ends with changed files, they are merged after a Manager approves in the Inbox.', !GW.atLeast('manager'))}
        <div class="od-field">${U.sel(`ag-alert-${a.id}`, 'When a task is blocked, tell', [['team', 'The Team chat'], ['private', 'Me, in a private chat'], ['email', 'Me, by email'], ['off', 'Nobody']], a.alerts || 'team', `ag.${a.id}.alerts`, !GW.atLeast('manager'))}</div>`, { icon: 'bell' });
  };
  AG.parts.files = (app, a) => {
    if (!GW.atLeast('manager')) return U.sec(`Library of ${a.n}`, `<p class="refused">${icon('lock', 14)}<span>The Library is for Managers and up. Ask a Manager for a file, or ask ${esc(a.n)} in the chat.</span></p>`, { icon: 'folder' });
    const f = GW.agentFiles[a.id], s = st(app), cps = GW.checkpoints[a.id] || [];
    return U.sec(`Library of ${a.n}`, `<div class="od-row"><button class="btn btn-fill m-press" data-act="agFileAdd" data-arg="${a.id}">${icon('upload', 14)}Add</button><button class="btn m-press" data-act="agFolder" data-arg="${a.id}">${icon('folder', 14)}New folder</button><span class="muted t-12">Up to 25 MB a file</span></div>
      ${s.folder === a.id ? `<div class="od-row"><label class="sr-only" for="ag-fn">Folder name</label><input class="input input-sm" id="ag-fn" placeholder="Folder name" data-ag-folder><button class="btn btn-sm btn-solid m-press" data-act="agFolderGo" data-arg="${a.id}">Make folder</button></div>` : ''}
      ${['Work folder', 'Generated images', 'Generated videos'].map((root, ri) => `<details class="ag-root"${ri ? '' : ' open'}><summary>${icon('folder', 14)} ${root}</summary>${(ri ? [] : f).map(n => `<div class="ag-file">${icon('desc', 14)}<span class="grow">${esc(n)}</span><button class="btn btn-sm m-press" data-act="agDl" data-arg="${esc(n)}">Download</button><button class="btn btn-sm m-press btn-danger" data-act="agDel" data-arg="${a.id}|${esc(n)}">Delete</button></div>`).join('') || '<p class="muted t-12 ag-file">Empty.</p>'}</details>`).join('')}
      ${s.confirm && s.confirm.startsWith('del:') ? U.confirm(`Delete “${esc(s.confirm.split('|')[1])}”? It is deleted from ${esc(a.n)}’s Library for good.`, 'agDelGo', s.confirm.slice(4), 'Delete for good', true, 'agCancel') : ''}
      <p class="muted t-12">Every agent of the company can read and change these files.</p>`, { icon: 'folder' }) +
      U.sec('Undo its file edits', cps.length ? cps.map(c => `<div class="ag-row"><div class="grow"><p>${esc(c.note)}</p><p class="muted t-12">${esc(c.when)} · ${esc(c.convo)} · ${c.files.map(esc).join(', ')}</p></div><button class="btn btn-sm m-press" data-act="agRollback" data-arg="${a.id}|${c.id}">${icon('rewind', 14)}Roll back to here</button></div>`).join('') + (s.confirm && s.confirm.startsWith('rb:') ? U.confirm(`Roll ${esc(a.n)}’s files back to this point? ${cps.find(c => c.id === s.confirm.split('|')[1]).files.length} file(s) go back; a new checkpoint is kept first, so you can undo this too.`, 'agRollbackGo', s.confirm.slice(3), 'Roll back', false, 'agCancel') : '') : U.empty(`${esc(a.n)} hasn’t changed any file yet.`), { icon: 'rewind', sub: 'Before it changes files, the Agent keeps a checkpoint. Roll back to one to undo its edits.' }) +
      U.sec('Code work', `<div class="od-row ag-wrap">${[['Review its changes', 'review'], ['See the diff', 'diff'], ['Worktrees', 'worktree'], ['Start a project file (AGENTS.md)', 'init']].map(([n, k]) => `<button class="btn m-press" data-act="agCode" data-arg="${k}">${n}</button>`).join('')}</div>${s.code ? `<pre class="ag-pre">${esc(s.code)}</pre>` : ''}`, { icon: 'terminal' });
  };
  AG.parts.log = (app, a) => {
    const lines = GW.agentLog(a.id), days = [...new Set(lines.map(x => x[0]))];
    return U.sec(`Log ${lines.length}`, days.map(d => `<p class="field-label">${d}</p><ul class="ag-lines">${lines.filter(x => x[0] === d).map(x => `<li>${esc(x[1])}</li>`).join('')}</ul>`).join('') + `<p class="muted t-12">Nothing in the log is ever deleted, not even by an Administrator.</p>`, { icon: 'history', right: `<button class="btn btn-sm m-press" data-act="toastArg" data-arg="The activity log opens filtered to ${esc(a.n)}.">Open the activity log</button>` });
  };

  /* ── the look window (Administrator) ── */
  AG.look = (app, a) => `<div class="pop-head"><span class="pop-title">Change ${esc(a.n)}’s look</span><button class="btn btn-icon m-press" data-act="closeModal" aria-label="Close">${icon('x')}</button></div>
    <div class="pop-pad ag-look"><button class="ag-big m-press" data-act="agHop" aria-label="Press ${esc(a.n)}’s face">${AG.face(a, 72)}</button><p class="muted t-12">Press ${esc(a.n)}’s face. Every choice saves at once and shows on every face.</p>
      ${[['Shape', 'shapes', 'shape'], ['Colour', 'colours', 'colour'], ['Temperament', 'tempers', 'temper']].map(([n, k, f]) => `<div class="od-field"><span class="field-label" id="lk-${f}">${n}</span><div class="ag-look-g" role="radiogroup" aria-labelledby="lk-${f}">${GW.LOOK[k].map(([v, l, d]) => `<button role="radio" aria-checked="${!a.look.auto && a.look[f] === v}" tabindex="${a.look[f] === v ? 0 : -1}" class="ag-look-o m-press${f === 'colour' ? ' is-swatch' : ''}" data-act="agLookSet" data-arg="${a.id}|${f}|${v}"${f === 'colour' ? ` style="--c:var(--agent-${v})"` : ''} title="${esc(d || l)}">${f === 'colour' ? `<span class="sw" aria-hidden="true"></span>` : ''}<span>${esc(l)}</span></button>`).join('')}</div></div>`).join('')}
      <div class="od-row"><button class="btn m-press" data-act="agLookReset" data-arg="${a.id}">Reset to automatic</button><span class="grow"></span><button class="btn m-press" data-act="agOpen" data-arg="${a.id}|settings">All of ${esc(a.n)}’s settings</button></div></div>`;

  /* the live picture's age ticks, and the face hops */
  AG.tick = app => { clearInterval(AG._t); const el = () => document.querySelectorAll('[data-scr-age]'); if (!el().length) return; let n = 1; AG._t = setInterval(() => { if (!el().length) { clearInterval(AG._t); return; } n = n >= 2 ? 0 : n + 1; el().forEach(x => { x.textContent = n ? `Picture from ${n} s ago` : 'Picture from now'; }); }, 1000); };

  const baseNav = A.nav;
  A.nav = (app, el) => { if (el.dataset.arg === 'agents') { app.mem.ag = { tab: 'activity' }; app.go('agents', { agent: null }, '#/agents'); return; } baseNav(app, el); };
  Object.assign(A, {
    agOpen(app, el) { const [id, tab, anchor] = el.dataset.arg.split('|'); app.closePop(false); if (app.modal) app.closeModal(false); app.mem.ag = { tab: tab || 'activity' }; app.go('agents', { agent: id }, `#/agents/${id}${tab ? '/' + tab : ''}`); if (anchor) setTimeout(() => { const n = app.root.querySelector('#ag-' + anchor); if (n) n.scrollIntoView({ block: 'start' }); }, 40); },
    agAll(app) { app.go('agents', { agent: null }, '#/agents'); },
    agTab(app, el) { st(app).tab = el.dataset.arg; st(app).confirm = null; app.update('body'); try { history.replaceState(null, '', `#/agents/${app.s.agent}/${el.dataset.arg}`); } catch (e) { /* sandboxed */ } },
    agChat(app, el) { app.closePop(false); app.s.dockAgent = el.dataset.arg; if (!app.s.dock) app.toggleDock(el.dataset.arg); else app.render(); },
    agCancel(app) { st(app).confirm = null; app.update('body'); },
    agHop(app, el) { const f = el.querySelector('.ag-face'); if (!f) return; f.classList.remove('is-hop'); void f.offsetWidth; f.classList.add('is-hop'); },
    agWake(app, el) { const a = GW.agent(el.dataset.arg); a.screen = 'waking'; app.update('body'); setTimeout(() => { a.screen = 'awake'; if (app.s.route === 'agents') app.update('body'); app.toast(`${a.n}’s screen is awake.`); }, 1400); },
    agWatch(app, el) { const a = GW.agent(el.dataset.arg); app.openModal(`<div class="pop-head"><span class="pop-title">${icon('screen', 16)} ${esc(a.n)}’s screen</span><button class="btn btn-icon m-press" data-act="closeModal" aria-label="Close">${icon('x')}</button></div><div class="pop-pad scr-big" data-scr-modal="${a.id}">${AG.screenCard(app, a, true)}</div>`, { cls: 'modal scr-modal', label: `${a.n}’s screen`, ret: el }); AG.tick(app); },
    agTake(app, el) { st(app).confirm = 'take:' + el.dataset.arg; AG.redrawScreen(app); },
    agTakeGo(app, el) { const s = st(app); s.confirm = null; s.control = el.dataset.arg; AG.redrawScreen(app); app.toast('You have control for this session only. Press Done to give it back.'); },
    agDone(app, el) { const s = st(app); s.control = null; AG.redrawScreen(app); app.toast(`Gave control back to ${GW.agent(el.dataset.arg).n}. It carries on from where you stopped.`); },
    agChrome(app, el) { const a = GW.agent(el.dataset.arg); app.toast(`To lend ${a.n} your own Chrome: start Chrome with remote debugging on, then give its address in Settings › Apps › Your own tool. Until then it uses its own screen.`); },
    agPause(app, el) { const a = GW.agent(el.dataset.arg); a.paused = !a.paused; if (a.paused) { a.wasState = a.state; a.state = 'Paused'; a.screen = 'asleep'; a.pausedAt = `Paused by ${GW.people[GW.me].n} · just now`; } else { a.state = 'Idle'; a.pausedAt = null; } GW.routines.filter(r => r.agent === a.id).forEach(r => { r.pausedByStop = a.paused; }); app.render(); app.toast(a.paused ? `${a.n} is paused: no new work, no routines. Runs in progress were stopped.` : `${a.n} is back: it takes new work and its routines run again.`, a.paused ? () => { a.paused = false; a.state = a.wasState || 'Idle'; a.pausedAt = null; app.render(); } : null); },
    agStop(app, el) { const a = GW.agent(el.dataset.arg), was = a.state; if (a.state === 'Working') a.state = 'Idle'; app.render(); app.toast(was === 'Working' ? `Stopped ${a.n}’s current run. Its routines still run on time.` : `${a.n} isn’t running anything right now.`); },
    agFlag(app, el) { const [id, k] = el.dataset.arg.split('|'); const a = GW.agent(id); a[k] = !a[k]; app.update('body'); app.toast('Saved.'); },
    agFileAdd(app) { app.toast('Choose files to add. Up to 25 MB a file.'); },
    agFolder(app, el) { st(app).folder = el.dataset.arg; app.update('body'); setTimeout(() => { const i = app.root.querySelector('[data-ag-folder]'); i && i.focus(); }, 30); },
    agFolderGo(app, el) { const i = app.root.querySelector('[data-ag-folder]'); if (!i.value.trim()) { i.setAttribute('aria-invalid', 'true'); i.focus(); return; } GW.agentFiles[el.dataset.arg].push(i.value.trim() + '/'); st(app).folder = null; app.update('body'); app.toast(`Folder “${i.value.trim()}” made.`); },
    agDl(app, el) { app.toast(`Downloading ${el.dataset.arg}.`); },
    agDel(app, el) { st(app).confirm = 'del:' + el.dataset.arg; app.update('body'); },
    agDelGo(app, el) { const [id, n] = el.dataset.arg.split('|'); const f = GW.agentFiles[id]; f.splice(f.indexOf(n), 1); st(app).confirm = null; app.update('body'); app.toast(`Deleted “${n}” for good.`); },
    agRollback(app, el) { st(app).confirm = 'rb:' + el.dataset.arg; app.update('body'); },
    agRollbackGo(app, el) { const [id, k] = el.dataset.arg.split('|'); const c = GW.checkpoints[id].find(x => x.id === k); st(app).confirm = null; GW.checkpoints[id].unshift({ id: 'k' + Date.now(), when: 'Just now', files: c.files, convo: c.convo, note: `Before rolling back to “${c.note}”` }); app.update('body'); app.toast(`${c.files.length} file(s) rolled back to ${c.when}. A checkpoint of the newer version was kept.`, () => app.toast('Use the checkpoint at the top to go forward again.')); },
    agCode(app, el) { st(app).code = { review: 'Review: 2 files changed, 34 lines added, 12 removed.\nlanding/index.html — the hero and the price block were rewritten.\nNo secrets found. No failing build.', diff: '--- landing/pricing.md\n+++ landing/pricing.md\n- Early-bird: EGP 2,400\n+ Early-bird: EGP 2,100 until Dec 20', worktree: 'Worktrees: main (in use), landing-rewrite (Copywriter, 2 changes).\nA worktree lets an Agent try changes without touching the main copy.', init: 'AGENTS.md made in the work folder: how this project is built and tested, for every Agent.' }[el.dataset.arg]; app.update('body'); },
    agLook(app, el) { const a = GW.agent(el.dataset.arg); app.openModal(AG.look(app, a), { cls: 'modal ag-look-modal', label: `Change ${a.n}’s look`, ret: el }); AG.lookKeys(app); },
    agLookSet(app, el) { const [id, f, v] = el.dataset.arg.split('|'); const a = GW.agent(id); a.look.auto = false; a.look[f] = v; if (f === 'colour') a.c = `var(--agent-${v})`; const box = GW.host(app).querySelector('.modal'); if (box) { box.innerHTML = AG.look(app, a); AG.lookKeys(app); const b = box.querySelector(`[data-arg="${id}|${f}|${v}"]`); b && b.focus(); } app.update('head', 'body'); },
    agLookReset(app, el) { const a = GW.agent(el.dataset.arg); a.look = { shape: 'circle', colour: 'indigo', temper: 'calm', auto: true }; a.c = { lead: 'var(--agent-indigo)', copy: 'var(--agent-sky)', ads: 'var(--agent-rose)', seo: 'var(--agent-teal)' }[a.id] || 'var(--agent-indigo)'; app.closeModal(); app.render(); app.toast(`${a.n}’s look is automatic again.`); }
  });
  AG.redrawScreen = app => { const m = GW.host(app).querySelector('[data-scr-modal]'); if (m) { m.innerHTML = AG.screenCard(app, GW.agent(m.dataset.scrModal), true); AG.tick(app); } if (app.s.route === 'agents') app.update('body'); };
  AG.lookKeys = app => { const box = app.modal && app.modal.wrap; if (!box) return; box.querySelectorAll('[role="radiogroup"]').forEach(g => g.addEventListener('keydown', e => { const r = [...g.querySelectorAll('[role="radio"]')], i = r.indexOf(document.activeElement); if (i < 0) return; let n = null; if (e.key === 'ArrowRight' || e.key === 'ArrowDown') n = (i + 1) % r.length; if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') n = (i - 1 + r.length) % r.length; if (e.key === 'Home') n = 0; if (e.key === 'End') n = r.length - 1; if (n == null) return; e.preventDefault(); r[n].click(); })); };

  /* ── More: every place that used to say "a later round" now opens its home ── */
  GW.pops.more = () => { const to = { Agents: ['nav', 'agents', 'bot'], Numbers: ['nav', 'numbers', 'numbers'], Routines: ['stOpen', 'routines', 'repeat'], 'Company knowledge': ['stOpen', 'knowledge', 'book'], Skills: ['stOpen', 'learning', 'wand'], Usage: ['stOpen', 'usage', 'gauge'], 'Connect apps': ['stOpen', 'apps', 'plug'], 'All conversations': ['nav', 'conversations', 'chat'], 'Activity log': ['nav', 'log', 'history'], Library: ['nav', 'files', 'library'], 'Import a board': ['importBoard', '', 'upload'], Home: ['hmPage', 'home', 'work'], 'Customize the sidebar': ['toastArg', 'Drag places in the rail to reorder them.', 'sliders'] };
    return { label: 'More sections', html: `<div class="pop-body">${['Agents', 'Numbers', ...GW.more.filter(n => n !== 'Agents'), 'Import a board'].map(n => { const [act, arg, i] = to[n] || ['toastArg', n, 'dots']; return GW.mi({ n, i, act, arg }); }).join('')}<div class="menu-sep"></div>${GW.mi({ n: 'Approvals are in Inbox', i: 'inbox', act: 'navArg', arg: 'inbox' })}</div>` }; };

  /* ── Lead's dock: its name opens Lead's page ── */
  const baseDock = P.dock;
  P.dock = function () { const a = GW.agent(this.s.dockAgent); return baseDock.call(this).replace('<div class="who"><span class="semi">', `<div class="who"><button class="linkbtn semi" data-act="agOpen" data-arg="${a.id}" title="Open ${esc(a.n)}’s page">`).replace(/(<div class="who"><button[^>]*>[^<]*)<\/span>/, '$1</button>'); };
})();
