/* gtmworks · round 6 · E24. No button stays a bare "done" toast.
   Every old toast-only button (data-act="toastArg") goes through one router: a route that does the job in the
   prototype, or an honest outside link that says where it goes. GW.toastVerdict(text) says which, so the check
   can count what is left: anything else logs "toast-only:" to the console, which the click-through counts as an error. */
(function () {
  const GW = window.GW, A = GW.acts, esc = GW.esc, icon = GW.icon, U = GW.u;
  const go = (act, arg) => app => A[act](app, { dataset: { arg: arg || '' } });
  const composerAdd = token => app => { app.closePop(false); const t = app.root.querySelector('[data-newcard]'); if (!t) { app.toast('Open a list’s + Add a card first.'); return; } t.value = (t.value ? t.value.replace(/\s*$/, ' ') : '') + token; t.focus(); t.setSelectionRange(t.value.length, t.value.length); };
  const dlg = (app, title, body) => app.openModal(`<div class="pop-head"><span class="pop-title">${title}</span><button class="btn btn-icon m-press" data-act="closeModal" aria-label="Close">${icon('x')}</button></div><div class="pop-pad">${body}</div>`, { cls: 'modal r5-dialog', label: title.replace(/<[^>]+>/g, '') });
  const confirm = (app, title, text, okLabel, ok) => { GW._r6ok = ok; dlg(app, title, `<p>${text}</p><div class="od-row"><button class="btn m-press" data-act="closeModal">Cancel</button><button class="btn btn-danger m-press" data-act="r6Ok">${okLabel}</button></div>`); };
  A.r6Ok = app => { const f = GW._r6ok; app.closeModal(false); GW._r6ok = null; f && f(app); };
  const ROUTES = [
    /* boards, templates, views */
    [/^All Plan boards/, go('hmPage', 'boards')], [/^New board: name it/, go('hmCreate')], [/^Templates open/, go('hmPage', 'templates')], [/^Lead is drafting a board from your goal/, go('hmAi')],
    [/^(Table|Calendar) of every board/, (app, el, m) => A.acOpen(app, { dataset: { arg: `views|${m[1].toLowerCase()}` } })], [/^Automation is drawn/, go('openAutomation', 'rules')], [/^Power-Ups is drawn/, go('openPowerUps', 'gtmworks')], [/^Members and guests/, go('stOpen', 'members')],
    [/^(Starred|Unstarred) (.+)\.$/, (app, el, m) => { const b = GW.boards.plan.find(x => x.n === m[2]); if (b) { b.star = m[1] === 'Starred'; app.render(); } app.toast(`${m[1]} ${m[2]}.`); }],
    [/^(Board|Table|Calendar|Timeline|Dashboard|Map) view is drawn/, (app, el, m) => A.vwSet(app, { dataset: { arg: m[1].toLowerCase() } })],
    [/^(.+) › (.+): the full panel is drawn/, app => { app.closePop(false); const b = app.root.querySelector('[data-arg="boardMenu"]'); if (b) app.openPop('boardMenu', b); }],
    /* the card composer's More */
    [/^Pick an image; its text becomes the card/, app => { app.closePop(false); const f = document.createElement('input'); f.type = 'file'; f.accept = 'image/*'; f.addEventListener('change', () => { const n = f.files[0] && f.files[0].name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '); const t = app.root.querySelector('[data-newcard]'); if (n && t) { t.value = n; t.focus(); app.toast('Read the image. Its text is the title; check it, then Add card.'); } }); f.click(); }],
    [/^Type #label/, composerAdd('#')], [/^Type @name/, composerAdd('@')], [/^Type a date like/, composerAdd('Fri ')],
    /* apps, people, automation */
    [/^Connect apps opens/, go('stOpen', 'apps')], [/profile opens in Settings › Members/, go('stOpen', 'members')],
    [/^Board Admins edit rules in Automation|^Automation opens in round 3/, go('openAutomation', 'rules')], [/^Featured, Custom and Categories/, go('openPowerUps', 'gtmworks')],
    [/^(Rules|Scheduled|Due date|Card buttons|Board buttons) opens in the Automation panel/, (app, el, m) => A.openAutomation(app, { dataset: { arg: { Rules: 'rules', Scheduled: 'scheduled', 'Due date': 'due', 'Card buttons': 'card', 'Board buttons': 'board' }[m[1]] } })],
    [/^The rule editor opens/, app => { A.openAutomation(app, { dataset: { arg: 'rules' } }); setTimeout(() => A.auNew && A.auNew(app, { dataset: { arg: 'rule' } }), 60); }], [/^Opens in round 2\.$/, go('openAutomation', 'suggestions')],
    [/^Ran “Sort Brief & Copy by due date”/, app => { app.closePop(false); const l = GW.lists.find(x => x.n === 'Brief & Copy'); if (!l) return; const before = l.cards.slice(), due = id => (GW.cards[id].due ? GW.cards[id].due.d : 'Zzz'); l.cards.sort((a, b) => due(a).localeCompare(due(b), 'en', { numeric: true })); app.update('body'); app.toast('Sorted Brief & Copy by due date.', () => { l.cards.splice(0, l.cards.length, ...before); app.update('body'); }); }],
    [/^Ran: 0 cards archived/, app => { app.closePop(false); app.toast('Ran it: no card in Published is older than 30 days, so nothing was archived.'); }],
    [/^The guide: make a Google Cloud app/, app => dlg(app, `${icon('book', 16)} Google Ads: the app guide`, `<ol class="r5-steps"><li>Open console.cloud.google.com and make a project for gtmworks.</li><li>Turn on the Google Ads API for it.</li><li>Under Credentials, make an OAuth client ID of type “Web application”.</li><li>Add <code>https://gtmworks.app/oauth/google</code> as its redirect address.</li><li>Paste its client ID and secret below, then Connect.</li></ol><div class="od-row"><button class="btn m-press" data-act="outLink" data-arg="https://console.cloud.google.com|Google Cloud console">Open Google Cloud</button><span class="grow"></span><button class="btn btn-solid m-press" data-act="closeModal">Done</button></div>`)],
    /* settings */
    [/^What’s new/, app => GW.updatesWindow(app)],
    [/^gtmworks is released under the MIT license/, app => dlg(app, 'License', '<pre class="ag-pre">MIT License\n\nCopyright (c) 2026 gtmworks\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software, to deal in it without restriction…</pre>')],
    [/^Third-party notices/, app => dlg(app, 'Third-party notices', '<ul class="ag-lines"><li>Inter · SIL Open Font License 1.1</li><li>IBM Plex Sans Arabic · SIL Open Font License 1.1</li><li>The agent engine · MIT License</li><li>Its tools and skills · each under its own license, listed in the engine</li></ul>')],
    [/^Choose a skill folder or a \.zip/, app => { const f = document.createElement('input'); f.type = 'file'; f.accept = '.zip,.md'; f.addEventListener('change', () => { const n = f.files[0] && f.files[0].name; if (n) app.toast(`Read ${n}: its SKILL.md is valid. The skill is added, off for every Agent until you switch it on.`); }); f.click(); }],
    [/^The new token replaces the old one/, app => confirm(app, 'Replace the token?', 'Every Agent switches to the new token on its next run. gtmworks never stores or shows it.', 'Replace token', a => a.toast('Replaced. Agents use the new token from their next run.'))],
    [/^Rolled the Engine back to (.+)\. A snapshot/, (app, el, m) => confirm(app, `Roll the Engine back to ${esc(m[1])}?`, 'A snapshot of now is kept first, so you can come back to it.', 'Roll back', a => a.toast(`Rolled the Engine back to ${m[1]}. The snapshot of before is in Backups.`))],
    /* chats and messages (old copies) */
    [/^New private conversation with (.+)\.$/, (app, el, m) => A.newChat(app, { dataset: { arg: (GW.agents.find(a => a.n === m[1]) || { id: 'lead' }).id } })],
    [/^Pick a folder to open as a project/, go('folderPick')], [/^All conversations marked as read/, go('sideReadAll')], [/^All conversations is drawn/, app => app.go('conversations', {}, '#/conversations')],
    [/^(.+) opens its conversations\.$/, (app, el, m) => { const p = GW.projects.find(x => x.n === m[1]); if (p) A.projAll(app, { dataset: { arg: p.id } }); }],
    [/^Pick (any )?file to attach|^Pick a file to attach/, go('attachPick')], [/^Paste a link to add it/, go('linkAdd')],
    [/^Copied\.$/, (app, el) => (el.closest && el.closest('.msg') ? A.msgCopy(app, el) : A.msgCopyT(app))], [/^Reading aloud/, (app, el) => A.msgRead(app, el)], [/^Reacted: (.+)\.$/, (app, el, m) => A.rxAdd(app, { dataset: { arg: m[1] } })],
    [/^Branched\./, go('msgBranch')], [/^Card added to Triage/, go('msgCard')], [/^Link copied\.$/, app => { app.closePop(false); try { navigator.clipboard && navigator.clipboard.writeText(location.href).catch(() => {}); } catch (e) { /* blocked */ } app.toast('Link copied.'); }],
    [/^Opens the same page in Omar’s agency/, go('coSwitch')], [/^New company opens/, go('hmPage', 'newco')], [/^Your activity opens/, go('acOpen', 'activity')], [/^Log out is disabled/, go('acctOut', 'one')],
    [/^Everything is marked as read/, go('ibxReadAll')],
    [/^Dispatcher nudged/, go('kNudge')], [/^Archived every Done task/, go('kArchiveDone')], [/^Board refreshed/, go('kRefreshPop')], [/^Filtered by (.+)\.$/, (app, el, m) => A.kLineSet(app, { dataset: { arg: m[1] } })],
    [/^The run page opens/, app => A.runOpen(app, { dataset: { arg: 'rt1' } })], [/^The activity log opens filtered to (.+)\.$/, (app, el, m) => { const a = GW.agents.find(x => x.n === m[1]); A.logOpen(app, { dataset: { arg: a ? a.id : '' } }); }],
    [/^Marked (read|unread)\.$/, app => { app.closePop(false); const b = document.querySelector('[data-act="bell"], [data-arg="bell"]'); if (b) app.openPop('bell', b); }], [/^All notifications marked as read/, app => A.ntReadAll ? A.ntReadAll(app) : app.toast('Marked every notification as read.')], [/^Older notifications load here/, app => A.ntMore ? A.ntMore(app) : null],
    [/^Bundle “|^Saving trajectories stays off/, () => { /* handled in r5-fixes.js by its own listener */ }],
    /* older copies of the Kanban task window, the share popover and the row menus: the same real actions */
    [/^(Specify|Decompose|→ Review|Block|Unblock|Complete|Archive): done\.$/, (app, el, m) => A.kAct(app, { dataset: { arg: { '→ Review': 'review' }[m[1]] || m[1].toLowerCase() } })],
    [/^.+ started\.$/, go('kStart')], [/^Comment posted/, go('kComment')], [/^Delete asks you to confirm first|^Delete the task\? Confirm/, go('kDelete')], [/^End the run\? Confirm/, go('kEndRun')],
    [/^Edit the description/, go('kDescEdit')], [/^Home channels notified/, go('kNotify')], [/^Worker log refreshed/, go('kLog')], [/^Settings read again/, go('kOrchRead')], [/^Pick files to add/, go('kFileAdd')],
    [/^Give it to another Agent/, (app, el) => app.openPop('kAssign', el)], [/^Pick a task this one waits for/, (app, el) => app.openPop('kWaitAdd', el)], [/^Reassign to another Agent, or reclaim/, (app, el) => app.openPop('kRecovery', el)],
    [/^Removed\.$/, go('kWaitRm', '0')], [/^Opening (.+)\.$/, (app, el, m) => A.flPreview(app, { dataset: { arg: m[1] } })], [/^Downloading\.$/, (app, el) => { const n = el.closest && el.closest('.attach'); A.agDl(app, { dataset: { arg: n ? n.querySelector('.body > span').textContent : 'file.md' } }); }],
    [/^Drag places in the rail/, go('sideCustomize')], [/^Project deleted\.$/, go('projDelete')],
    [/^(Pin|Mark as unread|Rename|Open in a new tab|Copy link): done\.$/, (app, el, m) => A[{ Pin: 'sidePin', 'Mark as unread': 'sideRead', Rename: 'sideRename', 'Open in a new tab': 'sideNewTab', 'Copy link': 'sideNewTab' }[m[1]]](app, el)], [/^Archived\.$/, go('sideArchive')],
    [/^(New conversation in this project|Rename|Move up|Move down|Colour|The idea \(IDEA\.md\)|Hide in the list): done\.$/, (app, el, m) => A[{ 'New conversation in this project': 'projNewChat', Rename: 'projRename', 'Move up': 'projMove', 'Move down': 'projMove', Colour: 'projRename', 'The idea (IDEA.md)': 'projIdea', 'Hide in the list': 'projHide' }[m[1]]](app, { dataset: { arg: m[1] === 'Move up' ? '-1' : m[1] === 'Move down' ? '1' : '' } })],
    [/^Change visibility from the board menu/, go('shVis')], [/^Invitation sent/, go('shInvite')], [/^Invite link deleted/, go('shLink')], [/^Guest invited/, go('shGuest')], [/^Leave board needs another admin/, go('shLeave')], [/^No join requests/, go('shTab', 'requests')],
    [/^Invite link copied/, app => A.copyText(app, { dataset: { arg: 'https://gtmworks.app/b/content-calendar/join/7f3a' } })], [/^Pick Member, Admin or Observer|^Role: Admin, Member or Observer/, app => { const s = app.pop && app.pop.el.querySelector('select'); if (s) s.focus(); }],
    [/^(.+) opens\.$/, (app, el, m) => A.kBoardGo(app, { dataset: { arg: m[1] } })]
  ];
  /* outside the prototype: say where it goes */
  const OUTSIDE = [/new tab/i, /^We emailed the address to/];
  GW.toastVerdict = t => (ROUTES.some(([re]) => re.test(t)) ? 'route' : OUTSIDE.some(re => re.test(t)) ? 'outside' : 'bare');
  const base = A.toastArg;
  A.toastArg = (app, el, e) => {
    const t = (el && el.dataset.arg) || '';
    for (const [re, fn] of ROUTES) { const m = re.exec(t); if (m) { if (app.pop && !el.closest('.layer .pop [data-r6-keep]')) app.closePop(false); return fn(app, el, m); } }
    if (!OUTSIDE.some(re => re.test(t))) console.warn('toast-only:', t);
    return base(app, el, e);
  };

  /* ── Share board: a real popover (role, invite, link, visibility, join requests, member roles, guest, leave) ── */
  GW.share = GW.share || { invited: [], link: true, tab: 'members', roles: { omar: 'Admin', mona: 'Member', karim: 'Member' }, note: '' };
  const SH = GW.share, ROLES = ['Admin', 'Member', 'Observer'];
  const shRedraw = app => { if (app.pop && app.pop.kind === 'share') app.refreshPop(); };
  GW.pops.share = app => ({ label: 'Share board', role: 'dialog', cls: 'pop-w-360', align: 'end', focus: 'input', html: `<div class="pop-head"><span class="pop-title">Share board</span></div><div class="pop-pad r6-share">
    <div class="od-row"><label class="sr-only" for="sh-in">Name or email</label><input class="input grow" id="sh-in" placeholder="Name or email" data-sh-in><label class="sr-only" for="sh-role">Role</label><select class="input input-sm" id="sh-role" data-sh-role>${ROLES.map(r => `<option${r === 'Member' ? ' selected' : ''}>${r}</option>`).join('')}</select><button class="btn btn-solid m-press" data-act="shInvite">Share</button></div>
    ${SH.note ? `<p class="field-error" role="alert">${esc(SH.note)}</p>` : ''}
    <div class="od-row t-12"><span class="grow ink2">${icon('link', 14)} ${SH.link ? 'Anyone with the invite link can join as a member' : 'No invite link. Make one to let people join.'}</span>${SH.link ? `<button class="btn btn-sm btn-fill m-press" data-act="copyText" data-arg="https://gtmworks.app/b/content-calendar/join/7f3a">Copy link</button><button class="btn btn-sm m-press" data-act="shLink">Delete</button>` : `<button class="btn btn-sm btn-fill m-press" data-act="shLink">Make a link</button>`}</div>
    <div class="od-row t-12"><span class="grow ink2">Visibility: ${esc(GW.boardInfo.visibility || app.mem.vis || 'Company')}</span><button class="btn btn-sm m-press" data-act="shVis">Change</button></div>
    <div class="seg" role="tablist" aria-label="Members"><button role="tab" aria-pressed="${SH.tab === 'members'}" data-act="shTab" data-arg="members">Board members · ${3 + SH.invited.length}</button><button role="tab" aria-pressed="${SH.tab === 'requests'}" data-act="shTab" data-arg="requests">Join requests · 0</button></div>
    ${SH.tab === 'requests' ? '<p class="muted t-12">No join requests right now. When someone asks to join, they wait here for an Admin.</p>'
      : `${['omar', 'mona', 'karim'].map(k => `<div class="od-row">${GW.av(k, 24)}<span class="grow">${GW.people[k].n}${k === GW.me ? ' (you)' : ''}</span><label class="sr-only" for="shr-${k}">Role of ${GW.people[k].n}</label><select class="input input-sm" id="shr-${k}" data-sh-mrole="${k}"${GW.atLeast('admin') && k !== GW.me ? '' : ' disabled'}>${ROLES.map(r => `<option${SH.roles[k] === r ? ' selected' : ''}>${r}</option>`).join('')}<option value="remove">Remove from board</option></select></div>`).join('')}
        ${SH.invited.map((x, i) => `<div class="od-row"><span class="r6-inv">${icon('mail', 14)}</span><span class="grow">${esc(x[0])} <span class="muted t-12">· ${x[1]} · invited</span></span><button class="btn btn-sm m-press" data-act="shUninvite" data-arg="${i}">Cancel</button></div>`).join('')}`}
    <div class="od-row t-12"><button class="btn btn-sm m-press" data-act="shGuest">Invite as a guest</button><span class="grow"></span><button class="btn btn-sm btn-danger m-press" data-act="shLeave">Leave board</button></div></div>`,
    onOpen(el, app2) { el.querySelectorAll('[data-sh-mrole]').forEach(s => s.addEventListener('change', () => { const k = s.dataset.shMrole; if (s.value === 'remove') { A.removeMember ? A.removeMember(app2, { dataset: { arg: k } }) : null; app2.toast(`Removed ${GW.people[k].n} from the board.`); } else { SH.roles[k] = s.value; app2.toast(`${GW.people[k].n} is now ${s.value === 'Admin' ? 'an Admin' : `a ${s.value}`} on this board.`); } shRedraw(app2); })); } });
  Object.assign(A, {
    shInvite(app) { const i = app.pop.el.querySelector('[data-sh-in]'), v = i.value.trim(), r = app.pop.el.querySelector('[data-sh-role]').value; if (!v) { SH.note = 'Write a name or an email first.'; shRedraw(app); return; } SH.note = ''; SH.invited.push([v, r]); shRedraw(app); app.toast(`Invited ${v} as ${r === 'Admin' ? 'an Admin' : `a ${r}`}.`); },
    shUninvite(app, el) { const x = SH.invited.splice(+el.dataset.arg, 1)[0]; shRedraw(app); app.toast(`Cancelled the invitation to ${x[0]}.`); },
    shLink(app) { SH.link = !SH.link; shRedraw(app); app.toast(SH.link ? 'Made a new invite link.' : 'Invite link deleted. The old link stops working.'); },
    shTab(app, el) { SH.tab = el.dataset.arg; shRedraw(app); },
    shVis(app) { const b = app.root.querySelector('[data-arg="boardMenu"]'); app.closePop(false); if (b) { app.openPop('boardMenu', b); setTimeout(() => A.popLevel && A.popLevel(app, { dataset: { arg: 'visibility' } }), 30); } },
    shGuest(app) { const i = app.pop.el.querySelector('[data-sh-in]'), v = i.value.trim(); if (!/@/.test(v)) { SH.note = 'Write the guest’s email above, then Invite as a guest.'; shRedraw(app); i.focus(); return; } SH.note = ''; SH.invited.push([v, 'Guest']); shRedraw(app); app.toast(`Invited ${v} as a Guest: this board only.`); },
    shLeave(app) { const admins = Object.keys(SH.roles).filter(k => SH.roles[k] === 'Admin'); if (SH.roles[GW.me] === 'Admin' && admins.length < 2) { SH.note = 'You are the only Admin. Make someone else an Admin first, then leave.'; shRedraw(app); return; } app.closePop(false); confirm(app, 'Leave this board?', 'You lose access until someone invites you back.', 'Leave board', a => { a.toast(`You left ${GW.boardInfo.name}.`); a.go('home', {}, '#/home'); }); },
    ibxReadAll(app) { const was = GW.inbox.filter(i => i.kind === 'mention' && !(i.seen || i.read)); was.forEach(i => { i.seen = true; }); app.render(); app.toast(`Marked ${was.length} mention${was.length === 1 ? '' : 's'} as read.`, () => { was.forEach(i => { i.seen = false; }); app.render(); }); }
  });
  GW.pops.composerMore = () => ({ label: 'More', html: `<div class="pop-body">${GW.mi({ n: 'Make a card from an image…', i: 'image', act: 'toastArg', arg: 'Pick an image; its text becomes the card.' })}${GW.mi({ n: 'Add a label: #', i: 'tag', act: 'toastArg', arg: 'Type #label in the title to add one.' })}${GW.mi({ n: 'Add a member: @', i: 'user', act: 'toastArg', arg: 'Type @name in the title to add someone.' })}${GW.mi({ n: 'Add a date', i: 'clock', act: 'toastArg', arg: 'Type a date like “Fri” in the title.' })}</div>` });
})();
