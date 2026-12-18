/* gtmworks · round 4 · an Agent's Memory and Learning tabs.
   Memory: notes (MEMORY.md) and what it knows about each person (USER.md) as two lists with Add, Search, Edit,
   Forget with Undo, Reset with a confirm; the memory switches, sizes and nudge as plain choices; Company knowledge;
   and the long-term memory choice (Hindsight, Honcho, mem0, Supermemory) with its setup.
   Learning: what it learned and when, the curator's upkeep, Skills, bundles, "make a skill from…". */
(function () {
  const GW = window.GW, A = GW.acts, esc = GW.esc, icon = GW.icon, U = GW.u, AG = GW.AG;
  const st = app => (app.mem.ag = app.mem.ag || { tab: 'memory' });
  const chars = list => list.reduce((n, x) => n + x.t.length + 3, 0);

  AG.parts.memory = (app, a) => {
    const m = GW.memory[a.id], s = st(app), view = s.memView || 'notes', q = GW.r4q('mem').toLowerCase();
    const canEdit = GW.atLeast('manager'), canForget = GW.atLeast('admin');
    const list = view === 'notes' ? m.notes : m.people;
    const rows = list.filter(x => !q || (x.t + (x.who ? GW.people[x.who].n : '')).toLowerCase().includes(q));
    const row = x => s.memEdit === x.id
      ? `<div class="ag-note is-edit"><label class="sr-only" for="me-${x.id}">Edit note</label><textarea class="textarea" id="me-${x.id}" rows="2" maxlength="${view === 'notes' ? m.limit : m.peopleLimit}" data-mem-edit>${esc(x.t)}</textarea>${s.memErr ? `<p class="field-error" role="alert">${esc(s.memErr)}</p>` : ''}<div class="od-row"><button class="btn btn-sm btn-solid m-press" data-act="memSave" data-arg="${a.id}|${view}|${x.id}">Save</button><button class="btn btn-sm m-press" data-act="memCancel">Cancel</button></div></div>`
      : `<div class="ag-note">${x.who ? `<span class="ag-note-who">${GW.av(x.who, 20)}<span class="semi t-12">${esc(GW.people[x.who].n)}</span></span>` : ''}<p class="grow" dir="auto">${esc(x.t)}${x.legacy ? ' <span class="tag">From the shared memory</span>' : ''}</p><span class="muted t-12 od-nowrap">${esc(x.when)}</span>${canEdit ? `<button class="btn btn-sm m-press" data-act="memEdit" data-arg="${x.id}">Edit</button>` : ''}${canForget ? `<button class="btn btn-sm m-press" data-act="memForget" data-arg="${a.id}|${view}|${x.id}">Forget this</button>` : ''}</div>`;
    const add = s.memAdd ? `<div class="ag-note is-edit">${view === 'people' ? `<div class="od-field">${U.sel('mem-who', 'About', Object.keys(GW.people).map(k => [k, GW.people[k].n]), s.memWho || 'omar', 'mem.who')}</div>` : ''}<label class="sr-only" for="mem-new">New note</label><textarea class="textarea" id="mem-new" rows="2" placeholder="${view === 'notes' ? 'What should it always remember? e.g. Mona approves copy.' : 'What should it know about this person?'}" data-mem-new></textarea>${s.memErr ? `<p class="field-error" role="alert">${esc(s.memErr)}</p>` : ''}<div class="od-row"><button class="btn btn-sm btn-solid m-press" data-act="memAddGo" data-arg="${a.id}|${view}">Add note</button><button class="btn btn-sm m-press" data-act="memCancel">Cancel</button></div></div>` : '';
    const used = chars(m.notes), usedP = chars(m.people);
    const prov = GW.MEMORY_PROVIDERS.find(p => p[0] === (s.memProv || m.provider));
    return U.sec(`What ${a.n} remembers`, `<p class="ink2">Notes ${esc(a.n)} comes back to on every job. One Agent has one memory for everyone who works with it.${a.main ? ' As the main Agent, its memory also holds what Agents remembered before each got its own.' : ''}</p>
        <div class="od-row ag-wrap">${U.seg('Show', [['notes', `Notes · ${m.notes.length}`], ['people', `About people · ${m.people.length}`]], view, 'mem.view')}<span class="grow"></span>${canEdit && !s.memAdd ? `<button class="btn btn-fill m-press" data-act="memAdd">${icon('plus', 14)}Add</button>` : ''}</div>
        ${U.listBar('mem', 'Search memory', null, null, rows.length, list.length)}
        ${add}${rows.map(row).join('') || (q ? U.empty(`Nothing in ${esc(a.n)}’s memory matches “${esc(q)}”.`, `<button class="btn btn-sm m-press" data-act="uClearQ" data-arg="mem">Clear search</button>`) : U.empty(view === 'notes' ? `Nothing yet. What ${esc(a.n)} learns from its work shows here.` : `${esc(a.n)} hasn’t noted anything about people yet.`))}
        ${canForget ? (s.confirm === 'reset:' + a.id ? U.confirm(`Reset the memory of ${esc(a.n)}? Its ${m.notes.length + m.people.length} notes are deleted and can’t be brought back.`, 'memResetGo', a.id, 'Reset memory', true, 'agCancel') : `<button class="btn btn-sm btn-danger m-press ag-start" data-act="memReset" data-arg="${a.id}">Reset memory…</button>`) : ''}
        ${!canEdit ? `<p class="muted t-12">${GW.roleNote('manager')} Forgetting and resetting are for Administrators.</p>` : ''}`, { icon: 'brain', id: 'ag-mem' }) +
      U.sec('How its memory works', `${U.ro('admin')}
        ${U.sw(m.on, 'memFlag', a.id + '|on', 'Keep notes', 'It saves what it learns and reads the notes before each job.', !GW.atLeast('admin'))}
        ${U.sw(m.peopleOn, 'memFlag', a.id + '|peopleOn', 'Remember people', 'It keeps a short profile of each person it works with.', !GW.atLeast('admin'))}
        <div class="ag-size"><div class="od-row"><span class="grow">Notes space</span><span class="muted t-12">${used.toLocaleString('en-US')} of ${(+m.limit).toLocaleString('en-US')} characters</span></div>${U.meter(used, m.limit, 'Notes space used')}
          <div class="od-row ag-wrap">${U.seg('Notes space', [['1100', 'Small'], ['2200', 'Normal'], ['4400', 'Large']], String(m.limit), `mem.${a.id}.limit`, !GW.atLeast('admin'))}<span class="muted t-12">Bigger remembers more, and every job reads it, so it costs a little more.</span></div></div>
        <div class="ag-size"><div class="od-row"><span class="grow">People space</span><span class="muted t-12">${usedP.toLocaleString('en-US')} of ${(+m.peopleLimit).toLocaleString('en-US')} characters</span></div>${U.meter(usedP, m.peopleLimit, 'People space used')}</div>
        <div class="od-field">${U.sel(`mem-nudge-${a.id}`, 'Reminds itself to save what it learned', [[5, 'Every 5 turns'], [10, 'Every 10 turns (default)'], [15, 'Every 15 turns'], [30, 'Every 30 turns'], [0, 'Never; only when asked']], m.nudge, `mem.${a.id}.nudge`, !GW.atLeast('admin'))}</div>`, { icon: 'sliders' }) +
      U.sec('Long-term memory', `<p class="ink2">Notes stay small on purpose. For months of work, add a long-term memory that recalls by meaning.</p>
        <div class="ag-choices" role="radiogroup" aria-label="Long-term memory">${GW.MEMORY_PROVIDERS.map(([k, n, d]) => `<button role="radio" aria-checked="${(s.memProv || m.provider) === k}" class="ag-choice m-press" data-act="memProv" data-arg="${a.id}|${k}"${GW.atLeast('admin') ? '' : ' disabled'}><span class="semi">${esc(n)}</span><span class="muted t-12">${esc(d)}</span>${m.provider === k ? '<span class="tag">In use</span>' : ''}</button>`).join('')}</div>
        ${prov && prov[3].length ? `<div class="ag-setup"><p class="semi">Set up ${esc(prov[1])}</p>${prov[3].map((f, i) => U.field(`mp-${i}`, f, '', `mem.prov.${i}`, { type: /key/i.test(f) ? 'password' : 'text', ph: /address/i.test(f) ? 'https://hindsight.example.com' : '' })).join('')}<p class="muted t-12">Its key is kept with the Engine’s keys (Settings › Tools’ keys › Memory) and is never shown again.</p>
          <div class="od-row"><button class="btn btn-solid m-press" data-act="memProvTest" data-arg="${a.id}|${prov[0]}">Test, then use it</button><button class="btn m-press" data-act="memProv" data-arg="${a.id}|${m.provider}">Cancel</button></div>${s.provMsg ? `<p class="${s.provOk ? 'ok-note' : 'field-error'}" role="status">${esc(s.provMsg)}</p>` : ''}</div>` : ''}`, { icon: 'globe' }) +
      U.sec('Company knowledge', `<p class="ink2">Brand voice, audience, prices, banned claims and decisions live in Company knowledge, which every Agent reads. Change them there, not in one Agent’s notes.</p>${GW.atLeast('writer') ? `<button class="btn m-press ag-start" data-act="stOpen" data-arg="knowledge">${icon('book', 14)}Open company knowledge</button>` : ''}`, { icon: 'book' }) +
      U.sec('Asking before it saves', U.held(GW.HELD[0][0], GW.HELD[0][1]), { icon: 'lock' });
  };

  /* ── Learning ── */
  AG.parts.learning = (app, a) => {
    const L = GW.learning[a.id] || [], sk = GW.skills[a.id] || [], s = st(app), q = GW.r4q('skills').toLowerCase();
    const kind = { 'skill-new': ['Made a skill', 'sparkle'], 'skill-change': ['Improved a skill', 'pen'], note: ['Saved a note', 'brain'], curator: ['Curator', 'archive'] };
    const canW = GW.atLeast('manager');
    return U.sec('What it learned, and when', L.length ? `<ol class="ag-journey">${L.map(x => `<li class="${x.undone ? 'is-undone' : ''}"><span class="ag-jdot">${icon(kind[x.kind][1], 14)}</span><div class="grow"><p class="semi t-12">${kind[x.kind][0]} · <span class="muted">${esc(x.when)}</span></p><p>${esc(x.t)}</p>${x.undone ? '<p class="muted t-12">Undone. The earlier version is back.</p>' : ''}</div>${x.undo && canW && !x.undone ? `<button class="btn btn-sm m-press" data-act="lrnUndo" data-arg="${a.id}|${x.id}">${x.kind === 'curator' ? 'Bring it back' : x.kind === 'skill-new' ? 'Remove the skill' : 'Undo this change'}</button>` : ''}</li>`).join('')}</ol>` : U.empty(`Nothing yet. As ${esc(a.n)} works, the skills it makes and the notes it saves show here, with their dates.`), { icon: 'lightbulb', sub: `${esc(a.n)} learns by itself: it saves notes and writes or improves its skills after a job. Each step is written in the log.` }) +
      U.sec('Teach it now', `<div class="od-row ag-wrap"><button class="btn m-press" data-act="lrnRefine" data-arg="${a.id}"${GW.atLeast('writer') ? '' : ' disabled'}>${icon('refresh', 14)}Review today’s chats and save lessons</button></div>
        <div class="od-field"><label class="field-label" for="lrn-src">Make a skill from</label><div class="od-row ag-wrap"><select class="input input-sm" id="lrn-src" data-set="lrn.src">${[['chat', 'This week’s chats'], ['url', 'A web address'], ['folder', 'A folder in its Library'], ['notes', 'Its notes']].map(([v, n]) => `<option value="${v}"${(s.lrnSrc || 'chat') === v ? ' selected' : ''}>${n}</option>`).join('')}</select>${(s.lrnSrc || 'chat') === 'url' || s.lrnSrc === 'folder' ? `<label class="sr-only" for="lrn-x">Where</label><input class="input input-sm" id="lrn-x" placeholder="${s.lrnSrc === 'url' ? 'https://…' : 'newsletter/'}">` : ''}<button class="btn btn-solid m-press" data-act="lrnLearn" data-arg="${a.id}"${GW.atLeast('writer') ? '' : ' disabled'}>Make the skill</button></div></div>`, { icon: 'wand' }) +
      U.sec('Skills', `${U.listBar('skills', 'Search skills', [['listed', 'As it lists them'], ['name', 'Name']], GW.r4.sort.skills || 'listed', sk.filter(x => !q || x[0].includes(q)).length, sk.length)}
        ${sk.filter(x => !q || x[0].includes(q)).sort((x, y) => GW.r4.sort.skills === 'name' ? x[0].localeCompare(y[0]) : 0).map(([n, on, own]) => `<div class="ag-row"><button class="mi m-press ag-sw grow" role="switch" aria-checked="${on}" data-act="skToggle" data-arg="${a.id}|${n}"${canW ? '' : ' disabled'}><span class="mi-label mi-two"><span>${esc(n)}${own ? ' <span class="tag">Learned on its own</span>' : ''}${GW.curator.pinned.includes(n) ? ' <span class="tag">Pinned</span>' : ''}</span></span><span class="switch" aria-hidden="true"></span></button><button class="btn btn-sm m-press" data-act="skSteps" data-arg="${esc(n)}">See the steps</button>${canW ? `<button class="btn btn-sm m-press" data-act="skPin" data-arg="${esc(n)}">${GW.curator.pinned.includes(n) ? 'Unpin' : 'Pin'}</button>` : ''}</div>`).join('') || U.empty(`No skills yet. Tell ${esc(a.n)} in the chat what it does, and it writes its own.`)}
        ${s.steps ? `<div class="ag-setup"><p class="semi">${esc(s.steps)} · Steps</p><ol class="ag-steps"><li>Read the request and the card it came from.</li><li>Check Company knowledge for the brand voice and banned claims.</li><li>Draft, then check the draft against the rules.</li><li>Post the result where the request came from.</li></ol><button class="btn btn-sm m-press" data-act="skSteps" data-arg="">Close</button></div>` : ''}
        <p class="field-label">Bundles</p>${GW.bundles.map(([n, d]) => `<div class="ag-row"><span class="grow"><span class="semi">${esc(n)}</span> <span class="muted t-12">${esc(d)}</span></span><button class="btn btn-sm m-press" data-act="toastArg" data-arg="Bundle “${esc(n)}” is on for ${esc(a.n)}."${canW ? '' : ' disabled'}>Use for ${esc(a.n)}</button></div>`).join('')}`, { icon: 'sparkle' }) +
      U.sec('The curator’s upkeep', `<p class="ink2">Once a day the curator tidies skills: it merges duplicates and archives the ones nobody used for 45 days. A pinned skill is never archived.</p>
        ${U.kv([['State', U.state(GW.curator.on ? 'On' : 'Paused')], ['Runs', `Every day at ${GW.curator.time}`], ['Last run', esc(GW.curator.last)], ['Pinned', GW.curator.pinned.map(esc).join(', ') || 'None']])}
        <div class="od-row"><button class="btn m-press" data-act="curRun"${canW ? '' : ' disabled'}>Run now</button><button class="btn m-press" data-act="curPause"${canW ? '' : ' disabled'}>${GW.curator.on ? 'Pause' : 'Resume'}</button></div>`, { icon: 'archive' }) +
      U.sec('Asking before it learns', U.held(GW.HELD[0][0], GW.HELD[0][1]) + `<p class="muted t-12">Without asking, written in the log: its own memory notes, and skills it learned or improved. Only with an Administrator’s OK, as a card that waits on you: its model, its tools and apps, and its core instructions.</p>`, { icon: 'lock' });
  };

  /* memory and learning actions */
  GW.r4on('mem', (app, key, val) => {
    const s = st(app);
    if (key === 'view') { s.memView = val; s.memAdd = false; s.memEdit = null; }
    else if (key === 'who') s.memWho = val;
    else if (key.startsWith('prov.')) return;
    else { const [id, f] = key.split('.'); GW.memory[id][f] = +val; app.toast('Saved. It applies from the next job.'); }
    GW.r4.redraw(app);
  });
  GW.r4on('lrn', (app, key, val) => { st(app).lrnSrc = val; GW.r4.redraw(app); });
  const pick = (app, arg) => { const [id, view, nid] = arg.split('|'); const list = GW.memory[id][view]; return { id, view, list, i: list.findIndex(x => x.id === nid) }; };
  Object.assign(A, {
    memAdd(app) { st(app).memAdd = true; st(app).memErr = null; GW.r4.redraw(app); setTimeout(() => { const t = app.root.querySelector('[data-mem-new]'); t && t.focus(); }, 30); },
    memAddGo(app, el) { const [id, view] = el.dataset.arg.split('|'), t = app.root.querySelector('[data-mem-new]'), v = t.value.trim(), m = GW.memory[id], s = st(app);
      if (!v) { s.memErr = 'Write the note first.'; GW.r4.redraw(app); return; }
      if (/(sk-|ghp_|AKIA)[A-Za-z0-9]{8,}/.test(v)) { s.memErr = 'That looks like a secret. Keys go in Settings › Tools’ keys, never in memory.'; GW.r4.redraw(app); return; }
      const list = m[view], lim = view === 'notes' ? m.limit : m.peopleLimit; if (chars(list) + v.length > lim) { s.memErr = `There’s no room: the ${view === 'notes' ? 'notes' : 'people'} space is full. Forget an old note or make the space larger.`; GW.r4.redraw(app); return; }
      list.unshift(Object.assign({ id: 'n' + Date.now().toString(36), t: v, when: 'Just now' }, view === 'people' ? { who: s.memWho || 'omar' } : {})); s.memAdd = false; s.memErr = null; GW.r4.redraw(app); app.toast(`${GW.agent(id).n} will remember this from its next job.`); },
    memEdit(app, el) { st(app).memEdit = el.dataset.arg; st(app).memErr = null; GW.r4.redraw(app); setTimeout(() => { const t = app.root.querySelector('[data-mem-edit]'); t && t.focus(); }, 30); },
    memCancel(app) { const s = st(app); s.memEdit = null; s.memAdd = false; s.memErr = null; GW.r4.redraw(app); },
    memSave(app, el) { const p = pick(app, el.dataset.arg), v = app.root.querySelector('[data-mem-edit]').value.trim(); if (!v) { st(app).memErr = 'A note can’t be empty. To remove it, use Forget this.'; GW.r4.redraw(app); return; } p.list[p.i].t = v; p.list[p.i].when = 'Just now'; st(app).memEdit = null; GW.r4.redraw(app); app.toast('Note saved.'); },
    memForget(app, el) { const p = pick(app, el.dataset.arg), x = p.list.splice(p.i, 1)[0], n = GW.agent(p.id).n; GW.r4.redraw(app); app.toast(`${n} forgot this note.`, () => { p.list.splice(p.i, 0, x); GW.r4.redraw(app); app.toast('Note restored.'); }); },
    memReset(app, el) { st(app).confirm = 'reset:' + el.dataset.arg; GW.r4.redraw(app); },
    memResetGo(app, el) { const m = GW.memory[el.dataset.arg]; m.notes = []; m.people = []; st(app).confirm = null; GW.r4.redraw(app); app.toast(`${GW.agent(el.dataset.arg).n}’s memory was reset.`); },
    memFlag(app, el) { const [id, f] = el.dataset.arg.split('|'); GW.memory[id][f] = !GW.memory[id][f]; GW.r4.redraw(app); app.toast('Saved. It applies from the next job.'); },
    memProv(app, el) { const [id, k] = el.dataset.arg.split('|'), s = st(app); s.memProv = k; s.provMsg = null; if (k === 'builtin' && GW.memory[id].provider !== 'builtin') { GW.memory[id].provider = 'builtin'; app.toast('Back to the built-in memory only.'); } GW.r4.redraw(app); },
    memProvTest(app, el) { const [id, k] = el.dataset.arg.split('|'), s = st(app), box = app.root.querySelectorAll('.ag-setup input'), empty = [...box].some(i => !i.value.trim()), n = GW.MEMORY_PROVIDERS.find(p => p[0] === k)[1];
      if (empty) { s.provOk = false; s.provMsg = 'Fill in every field first.'; GW.r4.redraw(app); return; }
      s.provOk = false; s.provMsg = 'Testing: sending one note and reading it back…'; GW.r4.redraw(app);
      setTimeout(() => { s.provOk = false; s.provMsg = `This prototype can’t reach ${n}. On a real Engine the test writes one note, reads it back, and then ${GW.agent(id).n} uses ${n} from its next job.`; GW.r4.redraw(app); }, 700); },
    lrnUndo(app, el) { const [id, lid] = el.dataset.arg.split('|'), x = GW.learning[id].find(l => l.id === lid); x.undone = true; GW.r4.redraw(app); app.toast('Undone.', () => { x.undone = false; GW.r4.redraw(app); }); },
    lrnRefine(app, el) { app.toast(`${GW.agent(el.dataset.arg).n} is reviewing today’s chats. New lessons show here when it’s done.`); setTimeout(() => { GW.learning[el.dataset.arg].unshift({ id: 'l' + Date.now(), kind: 'note', t: 'Saved a note from today’s review: drafts go to Mona by 4 PM.', when: 'Just now' }); if (app.s.route === 'agents') GW.r4.redraw(app); }, 1200); },
    lrnLearn(app, el) { const id = el.dataset.arg, src = st(app).lrnSrc || 'chat'; app.toast(`${GW.agent(id).n} is writing a skill from ${{ chat: 'this week’s chats', url: 'that page', folder: 'that folder', notes: 'its notes' }[src]}.`); setTimeout(() => { GW.learning[id].unshift({ id: 'l' + Date.now(), kind: 'skill-new', t: 'Made the skill “from-this-week”: the steps it repeated most.', when: 'Just now', undo: true }); (GW.skills[id] = GW.skills[id] || []).push(['from-this-week', true, true]); if (app.s.route === 'agents') GW.r4.redraw(app); }, 1200); },
    skToggle(app, el) { const [id, n] = el.dataset.arg.split('|'), x = GW.skills[id].find(s => s[0] === n); x[1] = !x[1]; GW.r4.redraw(app); app.toast(`${n} is ${x[1] ? 'on' : 'off'} for ${GW.agent(id).n}.`, () => { x[1] = !x[1]; GW.r4.redraw(app); }); },
    skSteps(app, el) { st(app).steps = el.dataset.arg || null; GW.r4.redraw(app); },
    skPin(app, el) { const n = el.dataset.arg, p = GW.curator.pinned, i = p.indexOf(n); i < 0 ? p.push(n) : p.splice(i, 1); GW.r4.redraw(app); app.toast(i < 0 ? `“${n}” is pinned: the curator never archives it.` : `“${n}” is unpinned.`); },
    curRun(app) { GW.curator.last = 'Just now'; GW.r4.redraw(app); app.toast('The curator ran: nothing to merge, nothing unused for 45 days.'); },
    curPause(app) { GW.curator.on = !GW.curator.on; GW.r4.redraw(app); app.toast(GW.curator.on ? 'The curator runs again every day.' : 'The curator is paused. Skills stay as they are.'); }
  });
})();
