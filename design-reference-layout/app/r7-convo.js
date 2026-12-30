/* gtmworks · round 7 · D24–D26. The private conversation page, finished (FEATURES 2a): the transcript's cards
   (Question, Artifact, Routine created, Task made, App sign-in, Rate limit, Stopped, Not sent, Branched from, Sub-agent),
   the Details panel, the shelf, the floating box, Edit on your messages, a queue you can steer, "@" references and
   "?" Quick help, Scroll to bottom with a count, Stop and Live voice, a real Export. The new-chat page (2b) and the bell. */
(function () {
  const GW = window.GW, A = GW.acts, S = GW.screens, esc = GW.esc, icon = GW.icon, U = GW.u;
  const CV = id => (GW.allConvos || []).find(c => c.id === id);
  const T = (app, id) => (app.mem.cp || {})[id];
  const agentN = id => (GW.agent(id) || { n: 'the Agent' }).n;
  GW.iconPaths.ear = GW.iconPaths.ear || 'M6 9a6 6 0 1 1 12 0c0 3-2 4-3 5s-1 3-3 4a3 3 0 0 1-4-2M9 9a3 3 0 0 1 6 0';
  GW.iconPaths.stop = GW.iconPaths.stop || 'M7 7h10v10H7z';

  /* ── the transcript's cards ── */
  const box = (cls, inner) => `<div class="r7-tcard ${cls}" role="group">${inner}</div>`;
  const CARDS = {
    question: (app, m, i, c) => { const picked = m.picked || []; return box('is-q', `<p class="semi">${GW.orb(c.a, 16)} ${esc(agentN(c.a))} asks: ${esc(m.text)}</p>${m.answered ? `<p class="muted t-12">You picked ${esc(m.answered)}.</p>` : `<div class="ag-chips">${m.opts.map((o, j) => `<button class="chip m-press" aria-pressed="${picked.includes(j)}" data-act="cqPick" data-arg="${i}|${j}">${String.fromCharCode(65 + j)} · ${esc(o)}</button>`).join('')}</div><div class="od-row"><button class="btn btn-sm btn-solid m-press" data-act="cqSend" data-arg="${i}"${picked.length ? '' : ' disabled'}>Send picks</button><button class="btn btn-sm m-press" data-act="cqSkip" data-arg="${i}">Skip, answer it yourself</button></div>`}`); },
    artifact: (app, m, i, c) => box('is-art', `<div class="od-row">${icon('desc', 16)}<span class="grow semi">${esc(m.name)}</span><span class="muted t-12">${esc(m.size)}</span></div>${m.open ? `<pre class="ag-pre r7-art-pre">${esc(m.body)}</pre>` : ''}<div class="od-row"><button class="btn btn-sm m-press" data-act="ctArt" data-arg="${i}">${m.open ? 'Close' : 'Open'}</button><button class="btn btn-sm m-press" data-act="agDl" data-arg="${esc(m.name)}">Download</button>${m.open ? '' : `<button class="btn btn-sm m-press" data-act="ctArt" data-arg="${i}">Show all</button>`}</div>`),
    routine: (app, m) => box('is-line', `${icon('repeat', 14)}<span class="grow">Routine created: “${esc(m.name)}” · ${esc(m.when)}</span><button class="btn btn-sm m-press" data-act="runOpen" data-arg="${m.rt}">See it in details</button>`),
    task: (app, m) => box('is-line', `${icon('kanban', 14)}<span class="grow">Task made: “${esc(m.name)}” · Kanban › Todo</span><button class="btn btn-sm m-press" data-act="openTaskId" data-arg="${m.task}">Open the task</button>`),
    signin: (app, m, i) => box('is-line', `${icon('plug', 14)}<span class="grow">${m.done ? `Signed in to ${esc(m.app)}.` : `${esc(m.app)} needs your sign-in before ${esc(m.why)}.`}</span>${m.done ? '' : `<button class="btn btn-sm btn-fill m-press" data-act="ctSignIn" data-arg="${i}">Sign in</button>`}`),
    rate: (app, m, i) => box('is-note', `${icon('clock', 14)}<span class="grow">${m.wait ? `Waiting for the limit to reset at ${esc(m.at)}. It retries then.` : `The model’s limit was reached. It resets at ${esc(m.at)}.`}</span>${m.wait ? `<button class="btn btn-sm m-press" data-act="ctRate" data-arg="${i}|cancel">Cancel</button>` : `<button class="btn btn-sm m-press" data-act="ctRate" data-arg="${i}|wait">Retry when it resets</button>`}`),
    stopped: (app, m, i) => box('is-note', `${icon('stop', 14)}<span class="grow">Stopped by you · ${esc(m.when)}</span><button class="btn btn-sm m-press" data-act="ctAgain" data-arg="${i}">Try again</button>`),
    unsent: (app, m, i) => box('is-note is-bad', `${icon('info', 14)}<span class="grow">Not sent: “${esc(m.text)}”. The connection dropped.</span><button class="btn btn-sm m-press" data-act="ctSend" data-arg="${i}">Send again</button>`),
    branched: (app, m) => box('is-line', `${icon('merge', 14)}<span class="grow">Branched from “${esc(m.from)}”</span><button class="btn btn-sm m-press" data-act="cvOpen" data-arg="${m.id}">Open the original</button>`),
    sub: (app, m, i) => box('is-sub', `<div class="od-row">${icon('cpu', 14)}<span class="grow">Sub-agent: ${esc(m.name)} · ${m.done ? 'finished' : 'running'}</span><button class="btn btn-sm m-press" data-act="ctSub" data-arg="${i}">${m.open ? 'Hide' : 'Show the last 3 lines'}</button></div>${m.open ? `<pre class="ag-pre">${m.lines.map(esc).join('\n')}</pre>` : ''}`)
  };
  GW.cpCard = (app, m, i, c) => (CARDS[m.kind] ? CARDS[m.kind](app, m, i, c) : '');
  const EXTRA = { c1: [
    { kind: 'question', text: 'Which month should the cash-flow reel series start?', opts: ['January', 'February', 'March'] },
    { kind: 'artifact', name: 'q1-themes.md', size: '2 KB', body: '# Q1 themes\n\nJanuary · Closing the year\nFebruary · VAT returns\nMarch · Cash flow\n\nEach month: 4 posts, 2 reels, 1 email.' },
    { kind: 'routine', name: 'Monday content check', when: 'every Monday 9:00', rt: 'rt1' },
    { kind: 'task', name: 'Draft the January reels', task: 't3' },
    { kind: 'signin', app: 'Google Ads', why: 'Lead can read last quarter’s search terms' },
    { kind: 'rate', at: '14:00' },
    { kind: 'stopped', when: '10:05' },
    { kind: 'unsent', text: 'Add one Arabic reel a month.' },
    { kind: 'branched', from: 'December newsletter outline', id: 'c4' },
    { kind: 'sub', name: 'SEO Writer checks keywords for each theme', lines: ['read 42 keywords', 'kept 12 worth writing', 'wrote keywords.csv'] }
  ] };
  const baseBody = S.convo.body;
  S.convo.body = app => { const c = CV(app.s.convo); let h = baseBody(app); const t = c && T(app, c.id);
    if (t && !t.r7) { t.r7 = true; (EXTRA[c.id] || []).forEach((x, j) => t.msgs.push(Object.assign({ key: `${c.id}-x${j}` }, x))); t.tokIn = t.tokIn || c.tok * 700; t.tokOut = t.tokOut || c.tok * 300; t.goal = t.goal || ''; t.todo = t.todo || []; t.jobs = (t.jobs && t.jobs.length) ? t.jobs : (c.id === 'c1' ? [['SEO Writer · keyword check', 'sub']] : []); if (c.id === 'c1' && !t.todo.length) t.todo = [['Pick the reel month', false], ['Draft the January reels', false]]; h = baseBody(app); }
    return h.replace('<div class="chat-scroll" data-chat-scroll>', '<div class="chat-scroll" data-chat-scroll><button class="btn r7-tobottom m-press" data-act="cpBottom" hidden>' + icon('chevd', 14) + '<span data-tob>Scroll to bottom</span></button>'); };
  const baseAfter = S.convo.after;
  S.convo.after = app => { baseAfter(app); const sc = app.root.querySelector('[data-chat-scroll]'), btn = sc && sc.querySelector('.r7-tobottom');
    if (sc && btn && !sc._r7) { sc._r7 = true; sc.addEventListener('scroll', () => { const r = sc.getBoundingClientRect(), below = [...sc.querySelectorAll('[data-msgs] > *')].filter(m => m.getBoundingClientRect().top > r.bottom).length; btn.hidden = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 40; btn.querySelector('[data-tob]').textContent = below ? `${below} new below` : 'Scroll to bottom'; }, { passive: true }); }
    const t = app.root.querySelector('[data-cp-in]');
    if (t && !t._r7) { t._r7 = true;
      t.addEventListener('input', () => { if (t.value.endsWith('@') && (t.value.length === 1 || /\s@$/.test(t.value))) app.openPop('cpRefs', t.closest('.composer')); if (t.value === '?') { t.value = ''; app.openPop('cpHelp', t.closest('.composer')); } });
      t.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); A.cpSteer(app); } if (e.key === 'Escape' && app.mem.cpFloat) { e.stopPropagation(); A.cpFloat(app); } }); }
    const ed = app.root.querySelector('[data-cp-ed]'); if (ed && !ed._r7) { ed._r7 = true; ed.focus(); ed.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); A.cpEditCancel(app); } }); } };

  /* ── the shelf (goal, to-dos, background processes) and the Details panel ── */
  GW.cpShelf = (app, c, t) => { if (t) { t.todo = t.todo || []; t.jobs = t.jobs || []; t.goal = t.goal || ''; } if (!t || (!t.goal && !t.todo.length && !t.jobs.length && !app.mem.cpShelfOpen)) return `<button class="linkbtn t-12 r7-shelf-show" data-act="cpShelfOpen">Show ${esc(agentN(c.a))}’s work</button>`;
    return `<div class="r5-shelf r7-shelf"><div class="od-row"><span class="field-label grow">${esc(agentN(c.a))}’s work</span><button class="linkbtn t-12" data-act="cpShelfOpen">Hide</button></div>
      <div class="od-row">${icon('flag', 14)}<label class="sr-only" for="cs-goal">Goal</label><input class="input input-sm grow" id="cs-goal" placeholder="A goal for this conversation" value="${esc(t.goal)}" data-cs-goal><button class="btn btn-sm m-press" data-act="csGoal">${t.goal ? 'Save' : 'Set goal'}</button>${t.goal ? `<button class="btn btn-sm m-press" data-act="csGoalClear">Clear</button>` : ''}</div>
      ${t.todo.map((x, i) => `<label class="frow"><input type="checkbox" class="check" data-act="csTodo" data-arg="${i}"${x[1] ? ' checked' : ''}><span class="${x[1] ? 'r5-done' : ''}">${esc(x[0])}</span></label>`).join('')}
      <div class="od-row"><label class="sr-only" for="cs-todo">New to-do</label><input class="input input-sm grow" id="cs-todo" placeholder="Add a step" data-cs-todo><button class="btn btn-sm m-press" data-act="csTodoAdd">Add</button></div>
      ${t.jobs.map((j, i) => `<div class="ag-row"><span class="dot dot-live"></span><span class="grow t-13">${esc(j[0])}</span><button class="btn btn-sm m-press" data-act="csStop" data-arg="${i}">Stop</button></div>`).join('')}</div>`; };
  GW.cpDetails = (app, c, t) => { const a = GW.agent(c.a) || {};
    return `<section class="r7-details" aria-label="Details: ${esc(agentN(c.a))}"><div class="od-row">${GW.orb(c.a, 24, true)}<span class="semi grow">${esc(agentN(c.a))}</span><button class="btn btn-icon btn-sm m-press" data-act="cpDetails" aria-label="Close details">${icon('x', 14)}</button></div>
      <dl class="r7-dl"><dt>State</dt><dd>${esc(a.state || 'Idle')}</dd><dt>Model</dt><dd>${esc(a.model || 'Not set')}</dd><dt>Started</dt><dd>${esc(c.time)} by ${esc(GW.people[c.by] ? GW.people[c.by].n : c.by)}</dd><dt>Tokens</dt><dd>${(((t && (t.tokIn + t.tokOut)) || 0) / 1000).toFixed(1)}k</dd><dt>Session</dt><dd><code>sess_${esc(c.id)}</code></dd></dl>
      <button class="btn btn-sm m-press" data-act="agOpen" data-arg="${c.a}">Open ${esc(agentN(c.a))}’s page</button></section>`; };

  /* ── popovers: "@" references and "?" Quick help ── */
  GW.pops.cpRefs = () => ({ label: 'References', html: `<div class="pop-body"><div class="menu-label">Files</div>${(GW.library || []).slice(0, 4).map(f => GW.mi({ n: f[0], i: 'desc', act: 'cpRef', arg: f[0] })).join('')}<div class="menu-label">Folders</div>${GW.mi({ n: 'landing/', i: 'folder', act: 'cpRef', arg: 'landing/' })}<div class="menu-label">Links</div>${GW.mi({ n: 'pqlearn.example/courses', i: 'link', act: 'cpRef', arg: 'https://pqlearn.example/courses' })}<div class="menu-label">Images</div>${GW.mi({ n: 'cover-cashflow.png', i: 'image', act: 'cpRef', arg: 'cover-cashflow.png' })}<div class="menu-label">Tools</div>${GW.mi({ n: 'Browser', i: 'globe', act: 'cpRef', arg: 'tool:browser' })}${GW.mi({ n: 'Google Sheets', i: 'table', act: 'cpRef', arg: 'tool:sheets' })}</div>` });
  GW.pops.cpHelp = () => ({ label: 'Quick help', role: 'dialog', html: `<div class="pop-head"><span class="pop-title">Quick help</span></div><div class="pop-body"><ul class="ag-lines t-13"><li><b>/</b> commands and skills</li><li><b>@</b> a file, folder, link, image or tool</li><li><b>Enter</b> sends · <b>Shift+Enter</b> a new line</li><li><b>Ctrl+Enter</b> steers while it works</li><li><b>⌘⇧Space</b> dictates</li><li><b>Esc</b> docks a floating box</li></ul></div>` });

  const sameTurns = app => T(app, app.s.convo);
  const redraw = app => app.update('head', 'body');
  Object.assign(A, {
    cpRef(app, el) { app.closePop(false); const i = app.root.querySelector('[data-cp-in]'); if (!i) return; i.value = i.value.replace(/@$/, '') + `@${el.dataset.arg} `; i.focus(); },
    cpBottom(app) { const sc = app.root.querySelector('[data-chat-scroll]'); if (sc) sc.scrollTop = sc.scrollHeight; },
    cpDetails(app) { if (app.root.offsetWidth <= 1100) { const c = CV(app.s.convo); app.openModal(`<div class="pop-head"><span class="pop-title">${esc(c.t)} · Details</span><button class="btn btn-icon m-press" data-act="closeModal" aria-label="Close">${icon('x')}</button></div><div class="pop-pad">${GW.cpDetails(app, c, sameTurns(app)).replace(/<button class="btn btn-icon btn-sm m-press" data-act="cpDetails"[^>]*>[\s\S]*?<\/button>/, '')}</div>`, { cls: 'modal r5-dialog', label: 'Details' }); return; } app.mem.cpDetails = !app.mem.cpDetails; redraw(app); },
    cpEar(app) { GW.wakeOn = !GW.wakeOn; app.update('head'); app.toast(GW.wakeOn ? 'Listening for “hey Lead”. Say it, then speak.' : 'Wake word off.'); },
    cpFloat(app) { app.mem.cpFloat = !app.mem.cpFloat; app.update('body'); const i = app.root.querySelector('[data-cp-in]'); i && i.focus(); },
    cpStop(app) { const c = CV(app.s.convo), t = sameTurns(app); t.working = false; t.queue = t.queue || []; t.msgs.push({ kind: 'stopped', when: 'now', key: `${c.id}-st${Date.now()}` }); c.st = 'Idle'; redraw(app); app.toast(`${agentN(c.a)} stopped. What it wrote so far is kept.`); },
    cpLive(app) { const c = CV(app.s.convo); app.openModal(`<div class="pop-head"><span class="pop-title">${GW.orb(c.a, 16)} Talk with ${esc(agentN(c.a))}</span></div><div class="pop-pad r7-live"><p class="ink2" aria-live="polite" data-live-st>Listening… speak, then press Stop listening and send.</p><div class="od-row"><button class="btn btn-solid m-press" data-act="cpLiveSend">Stop listening and send</button><button class="btn m-press" data-act="cpLiveMute" aria-pressed="false">Mute</button><button class="btn btn-danger m-press" data-act="closeModal">End</button></div></div>`, { cls: 'modal r5-dialog', label: 'Live voice' }); },
    cpLiveMute(app, el) { const on = el.getAttribute('aria-pressed') !== 'true'; el.setAttribute('aria-pressed', on); el.textContent = on ? 'Unmute' : 'Mute'; app.modal.wrap.querySelector('[data-live-st]').textContent = on ? 'Muted. Unmute to talk.' : 'Listening… speak, then press Stop listening and send.'; },
    cpLiveSend(app) { app.closeModal(false); const i = app.root.querySelector('[data-cp-in]'); if (i) { i.value = 'Can we keep the reels under 40 seconds?'; A.cpSend(app); } },
    cpEdit(app, el) { app.mem.cpEdit = el.dataset.arg; app.update('body'); },
    cpEditCancel(app) { app.mem.cpEdit = null; app.update('body'); },
    cpEditSave(app, el) { const t = sameTurns(app), i = +el.dataset.arg, v = app.root.querySelector('[data-cp-ed]').value.trim(); if (!v) return; const old = t.msgs.slice(); t.msgs[i] = Object.assign({}, t.msgs[i], { text: v }); app.mem.cpEdit = null; A.cpRerun(app, { dataset: { arg: String(i) } }); app.lastUndo && (app.lastUndo.undoText = old); },
    cpQSteer(app, el) { const t = sameTurns(app), q = t.queue.splice(+el.dataset.arg, 1)[0], i = app.root.querySelector('[data-cp-in]'); if (i) { i.value = q; A.cpSteer(app); } else redraw(app); },
    cpQNext(app, el) { const t = sameTurns(app), q = t.queue.splice(+el.dataset.arg, 1)[0]; t.queue.unshift(q); app.update('body'); app.toast('It goes next.'); },
    cpQEdit(app, el) { const t = sameTurns(app), q = t.queue.splice(+el.dataset.arg, 1)[0], i = app.root.querySelector('[data-cp-in]'); app.update('body'); const j = app.root.querySelector('[data-cp-in]'); if (j) { j.value = q; j.focus(); } app.toast('Back in the box to edit. Queue it again when ready.'); },
    cpShelfOpen(app) { app.mem.cpShelfOpen = !app.mem.cpShelfOpen; app.update('body'); },
    csGoal(app) { const t = sameTurns(app); t.goal = app.root.querySelector('[data-cs-goal]').value.trim(); app.mem.cpShelfOpen = true; app.update('body'); app.toast(t.goal ? 'Goal set. Each step is checked against it.' : 'Goal cleared.'); },
    csGoalClear(app) { const t = sameTurns(app), g = t.goal; t.goal = ''; app.update('body'); app.toast('Goal cleared.', () => { t.goal = g; app.update('body'); }); },
    csTodo(app, el) { const x = sameTurns(app).todo[+el.dataset.arg]; x[1] = !x[1]; app.update('body'); },
    csTodoAdd(app) { const i = app.root.querySelector('[data-cs-todo]'), v = i.value.trim(); if (!v) { i.focus(); return; } sameTurns(app).todo.push([v, false]); app.mem.cpShelfOpen = true; app.update('body'); },
    csStop(app, el) { const j = sameTurns(app).jobs.splice(+el.dataset.arg, 1)[0]; app.update('body'); app.toast(`Stopped: ${j[0]}.`); },
    cqPick(app, el) { const [i, j] = el.dataset.arg.split('|').map(Number), m = sameTurns(app).msgs[i], p = (m.picked = m.picked || []), k = p.indexOf(j); if (k >= 0) p.splice(k, 1); else p.push(j); app.update('body'); },
    cqSend(app, el) { const c = CV(app.s.convo), m = sameTurns(app).msgs[+el.dataset.arg]; m.answered = m.picked.map(j => m.opts[j]).join(', '); sameTurns(app).msgs.push({ who: c.a, text: `${agentN(c.a)}: Starting the series in ${m.answered}.`, time: 'now', key: `${c.id}-qa${Date.now()}` }); app.update('body'); },
    cqSkip(app, el) { const m = sameTurns(app).msgs[+el.dataset.arg]; m.answered = 'to answer in the box'; app.update('body'); const i = app.root.querySelector('[data-cp-in]'); i && i.focus(); },
    ctArt(app, el) { const m = sameTurns(app).msgs[+el.dataset.arg]; m.open = !m.open; app.update('body'); },
    ctSignIn(app, el) { const m = sameTurns(app).msgs[+el.dataset.arg]; m.done = true; app.update('body'); app.toast(`Signed in to ${m.app}. Lead carries on.`); },
    ctRate(app, el) { const [i, how] = el.dataset.arg.split('|'), m = sameTurns(app).msgs[+i]; m.wait = how === 'wait'; app.update('body'); app.toast(m.wait ? `It retries by itself at ${m.at}.` : 'Cancelled. Nothing retries.'); },
    ctAgain(app, el) { const c = CV(app.s.convo), t = sameTurns(app), last = [...t.msgs].reverse().find(m => m.who === c.by); t.msgs.splice(+el.dataset.arg, 1); if (last) { const i = app.root.querySelector('[data-cp-in]'); if (i) { i.value = last.text; A.cpSend(app); } } else app.update('body'); },
    ctSend(app, el) { const t = sameTurns(app), m = t.msgs.splice(+el.dataset.arg, 1)[0], i = app.root.querySelector('[data-cp-in]'); if (i) { i.value = m.text; A.cpSend(app); } },
    ctSub(app, el) { const m = sameTurns(app).msgs[+el.dataset.arg]; m.open = !m.open; app.update('body'); },
    /* Export makes a real Markdown file of the conversation */
    cvExport(app, el) { app.closePop(false); const c = CV(el.dataset.arg) || CV(app.s.convo), t = T(app, c.id), lines = [`# ${c.t}`, '', `Private conversation with ${agentN(c.a)} · started by ${GW.people[c.by] ? GW.people[c.by].n : c.by}`, '']; ((t && t.msgs) || [{ who: c.a, text: c.line }]).forEach(m => { if (m.text && !m.kind) lines.push(`**${GW.people[m.who] ? GW.people[m.who].n : agentN(m.who)}:** ${m.text}`, ''); else if (m.kind) lines.push(`> ${m.kind}: ${m.text || m.name || m.app || m.from || ''}`, ''); }); GW.download(`${c.t.replace(/[^\w\- ]+/g, '').replace(/\s+/g, '-').toLowerCase()}.md`, lines.join('\n')); app.toast(`Exported “${c.t}” as a Markdown file.`); }
  });
  /* the archived line: writing brings it back */
  const baseSend = A.cpSend; A.cpSend = (app, ...r) => { const c = CV(app.s.convo), was = c && c.arch; const out = baseSend(app, ...r); if (was && c && !c.arch) return out; if (was && c && app.root.querySelector('[data-msgs]')) { c.arch = false; app.toast('Back in your current conversations.'); } return out; };
  /* "Answered by …" is noise on a private page: only one Agent answers there */
  const baseMsg = GW.msgHTML; GW.msgHTML = (m, i) => { const h = baseMsg(m, i); return GW.app && GW.app.s.route === 'convo' ? h.replace(/<span class="meta">Answered by [^<]*<\/span>/, '') : h; };

  /* ═════ 2b. The new-chat page ═════ */
  const DOC_CHIPS = ['New SEO article', 'Make a new agent', 'Who is waiting on what?', 'Tell me what you can do', 'Start with a first job'];
  const READY = [['Community manager', 'Answers comments and DMs in your voice'], ['Email marketer', 'Writes and schedules newsletters'], ['Designer', 'Makes covers and reel frames'], ['Analyst', 'Reads Numbers and suggests the next step']];
  const baseNc = S.newchat.body, baseNcHead = S.newchat.head;
  S.newchat.head = app => { const pj = (GW.projects || []).find(p => p.id === app.s.ncProj); return baseNcHead(app).replace('<h1 class="ph-title">New chat</h1>', `<button class="r7-titlepill m-press" data-act="ncDetails" aria-pressed="${!!app.mem.ncDetails}" aria-label="Details">${GW.orb(app.s.ncAgent || 'lead', 18)}<h1 class="ph-title">${pj ? `New Conversation in ${esc(pj.n)}` : 'New chat'}</h1></button>`); };
  S.newchat.body = app => { let h = baseNc(app); const ag = app.s.ncAgent && GW.mayWork(app.s.ncAgent) ? app.s.ncAgent : 'lead', a = GW.agent(ag) || {}, can = GW.atLeast('writer');
    const lim = (GW.accounts || []).find(x => /limit/i.test(x.status) && (x.agents || []).includes(ag));
    h = h.replace(/<h2 class="t-20 semi">What should [^<]* do\?<\/h2>/, '<h2 class="t-20 semi">What should we work on today?</h2>')
      .replace(/<div class="r5-bar"><div class="od-field">[\s\S]*?<\/div>(<\/div>|<span)/, (m0, tail) => `<div class="r5-bar"><div class="ag-chips" role="radiogroup" aria-label="Pick an agent">${GW.agents.filter(x => GW.mayWork(x.id)).map(x => `<button class="chip m-press" role="radio" aria-checked="${x.id === ag}" data-act="ncPick" data-arg="${x.id}">${GW.orb(x.id, 16)} ${esc(x.n)}</button>`).join('')}</div>${tail}`);
    const notice = lim ? `<p class="refused r7-nomodel">${icon('info', 14)}<span class="grow">${esc(a.n)}’s model (${esc(lim.n)}) has hit its limit, so it can’t answer now.</span><button class="btn btn-sm m-press" data-act="stOpen" data-arg="providers">Connect one in Providers</button></p>` : '';
    const ready = app.mem.ncReady ? `<div class="r7-ready"><p class="semi">Describe the new agent in the box, or pick a ready-made one:</p><div class="r7-ready-g">${READY.map(([n, d]) => `<button class="r7-ready-i m-press" data-act="ncReadyPick" data-arg="${esc(n)}"><span class="semi">${esc(n)}</span><span class="muted t-12">${esc(d)}</span></button>`).join('')}</div></div>` : '';
    if (can) h = h.replace(/<p class="field-label">Start from<\/p><div class="ag-chips">[\s\S]*?<\/div>/, `<p class="field-label">Start from</p><div class="ag-chips">${DOC_CHIPS.map(s => `<button class="chip m-press" data-act="ncDoc" data-arg="${esc(s)}">${esc(s)}</button>`).join('')}</div>${ready}<p class="muted t-12">Ready-made roles: ${READY.map(r => r[0]).join(', ')}. Ask for one by name.</p>`);
    h = h.replace('<div class="r6-nc-hero">', `${notice}<div class="r6-nc-hero">`);
    if (app.mem.ncDetails) h = h.replace(/<\/div><\/div>$/, `${GW.cpDetails(app, { id: 'new', a: ag, t: 'New chat', time: 'not started', by: GW.me }, null).replace(/data-act="cpDetails"/, 'data-act="ncDetails"')}</div></div>`);
    return h; };
  Object.assign(A, {
    ncPick(app, el) { app.s.ncAgent = el.dataset.arg; app.update('body', 'head'); },
    ncDetails(app) { app.mem.ncDetails = !app.mem.ncDetails; app.update('body', 'head'); },
    ncDoc(app, el) { const s = el.dataset.arg; if (s === 'Make a new agent') { app.mem.ncReady = true; app.update('body'); } const i = app.root.querySelector('[data-nc-in]'); if (i) { i.value = s === 'Make a new agent' ? 'Make a new agent that ' : s; i.focus(); } },
    ncReadyPick(app, el) { const i = app.root.querySelector('[data-nc-in]'); if (i) { i.value = `Make a new agent: ${el.dataset.arg}, from the ready-made role.`; i.focus(); } },
    ncImport(app) { app.mem.ncImp = app.mem.ncImp || { src: 'claude' }; const f = app.mem.ncImp;
      app.openModal(`<div class="pop-head"><span class="pop-title">${icon('upload', 16)} Continue from Claude Code or Codex</span><button class="btn btn-icon m-press" data-act="closeModal" aria-label="Close">${icon('x')}</button></div><div class="pop-pad r7-imp">
        <p class="field-label" id="imp-src">It came from</p><div class="seg" role="radiogroup" aria-labelledby="imp-src">${[['claude', 'Claude Code'], ['codex', 'Codex']].map(([k, n]) => `<button role="radio" aria-pressed="${f.src === k}" aria-checked="${f.src === k}" data-act="ncImpSrc" data-arg="${k}">${n}</button>`).join('')}</div>
        <p class="field-label">Sessions found on this computer</p>${[['Claude Code', 'refactor the pricing page', '38 messages · 2 days ago', 0], ['Claude Code', 'VAT article outline', '12 messages · last week', 1], ['Codex', 'fix the signup form', '21 messages · yesterday', 2]].filter(x => (f.src === 'codex') === (x[0] === 'Codex')).map(([src, t, m, k]) => `<button class="ag-row r6-pick m-press" data-act="ncImportGo" data-arg="${k}"><span class="grow"><span class="semi">${esc(t)}</span><br><span class="muted t-12">${src} · ${m}</span></span>${icon('chevr', 14)}</button>`).join('')}
        <label class="field-label" for="imp-file">Or a session file</label><input class="input" type="file" id="imp-file" accept=".jsonl,.json" data-imp-file>
        <div class="od-row"><button class="btn m-press" data-act="closeModal">Cancel</button><button class="btn btn-solid m-press" data-act="ncImportFile">Import</button></div></div>`, { cls: 'modal r5-dialog', label: 'Continue from Claude Code or Codex' }); },
    ncImpSrc(app, el) { app.mem.ncImp.src = el.dataset.arg; app.closeModal(false); A.ncImport(app); },
    ncImportFile(app) { const f = app.modal.wrap.querySelector('[data-imp-file]'), n = f.files && f.files[0] && f.files[0].name; if (!n) { f.setAttribute('aria-invalid', 'true'); app.toast('Pick a session file first, or one of the sessions found.'); return; } A.ncImportGo(app, { dataset: { arg: app.mem.ncImp.src === 'codex' ? '2' : '0' } }); }
  });

  /* ═════ D26. The bell: Mark all read per card, and Show more ═════ */
  if (GW.pops.bell && GW.notes) {
    const baseBell = GW.pops.bell;
    GW.pops.bell = (app, ...r) => { const s = baseBell(app, ...r), more = app.mem.ntMore; let h = s.html;
      h = h.replace(/<div class="menu-label">([^<]+)<\/div>/g, (m, b) => { const un = GW.notes.filter(n => n.board === b && n.unread).length; return `<div class="menu-label od-row r7-ntgrp"><span class="grow">${b}</span>${un ? `<button class="linkbtn t-12" data-act="ntGroupRead" data-arg="${esc(b)}">Mark all read</button>` : ''}</div>`; });
      h = h.replace(/<span class="grow"><\/span><button class="btn btn-sm m-press" data-act="ntPrefs">/, `<button class="btn btn-sm m-press" data-act="ntMore">${more ? 'Show fewer' : 'Show more'}</button><span class="grow"></span><button class="btn btn-sm m-press" data-act="ntPrefs">`);
      s.html = h; return s; };
    const OLDER = [{ id: 'n-old1', k: 'comments', board: 'Content Calendar', who: 'mona', t: 'Mona commented on “VAT deadlines reel”', when: 'Dec 9', unread: false, for: 'omar' }, { id: 'n-old2', k: 'due', board: 'Course launch · Dec', who: 'lead', t: '“Webinar slides” was due Dec 8', when: 'Dec 8', unread: false, for: 'omar' }]; GW.notesOlder = OLDER; /* round 10: the older notifications are part of the store, each with its owner */
    Object.assign(A, {
      ntGroupRead(app, el) { const b = el.dataset.arg, was = GW.notes.filter(n => n.board === b && n.unread); was.forEach(n => { n.unread = false; }); app.refreshPop(); const c = app.root.querySelector('.bell .count'); if (c) { const k = GW.notes.filter(n => n.unread).length; c.textContent = k || ''; c.hidden = !k; } app.toast(`Marked ${was.length} on ${b} as read.`, () => { was.forEach(n => { n.unread = true; }); app.refreshPop(); }); },
      ntMore(app) { app.mem.ntMore = !app.mem.ntMore; if (app.mem.ntMore) OLDER.forEach(o => { if (!GW.notes.some(n => n.id === o.id)) GW.notes.push(o); }); else GW.notes = GW.notes.filter(n => !OLDER.some(o => o.id === n.id)); app.refreshPop(); }
    });
  }
})();
