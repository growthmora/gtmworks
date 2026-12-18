/* gtmworks · round 4 · Routines, on an Agent's page and in Settings › Routines (all Agents).
   Every schedule Hermes has: hourly, daily, weekly, monthly, once, repeat N times, a watcher on a web address or
   script, script only, after another routine, and a loop in a chat; catch-up after downtime; effort, tools and
   folder per routine; where the result goes and where failures go; Run now, last result, Edit, Delete. */
(function () {
  const GW = window.GW, A = GW.acts, esc = GW.esc, icon = GW.icon, U = GW.u, AG = GW.AG;
  const R = GW.RT = {};
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const store = app => (app.mem.rt = app.mem.rt || {});

  const ord = n => n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th');
  R.when = r => { const s = r.sched; return ({
    hourly: () => `Every hour at :${s.min || '00'}`, daily: () => `Every day at ${s.time}`, weekly: () => `Every ${s.day} at ${s.time}`, monthly: () => `Every month on the ${ord(+s.dom || 1)} at ${s.time}`,
    once: () => `Once, on ${new Date(s.date + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} at ${s.time}`, repeat: () => `Every ${s.every || 30} minutes, ${s.times || 5} times`,
    watch: () => `Watches ${s.script ? 'a script’s output' : (s.url || '').replace(/^https?:\/\//, '').slice(0, 40)} every ${s.every} min; wakes ${(GW.agent(r.agent) || { n: 'it' }).n} only when it changes`,
    script: () => `Runs “${s.script || 'a script'}” every ${s.every || 60} min, with no Agent`, chain: () => `After “${(GW.routines.find(x => x.id === s.after) || { name: '…' }).name}” finishes`, loop: () => `In “${s.chat || 'a chat'}”, every ${s.every || 10} minutes until stopped` }[s.kind] || (() => s.kind))(); };
  const dest = d => d.to === 'team' ? 'the Team chat' : d.to === 'private' ? 'a private conversation with you' : d.to === 'card' ? `a card in “${(GW.lists.find(l => l.id === d.list) || { n: 'Triage' }).n}”` : d.to === 'email' ? (d.email || 'email') : 'nowhere (silent)';

  const row = (app, r) => {
    const a = GW.agent(r.agent), s = store(app), canW = GW.atLeast('manager'), paused = a.paused;
    if (s.edit === r.id) return R.editor(app, r);
    return `<article class="rt-row${r.on && !paused ? '' : ' is-off'}">
      <button class="au-switch m-press" role="switch" aria-checked="${r.on}" data-act="rtToggle" data-arg="${r.id}" aria-label="${r.on ? 'Turn off' : 'Turn on'} “${esc(r.name)}”"${canW ? '' : ' disabled'}><span class="switch" aria-hidden="true"></span></button>
      <div class="rt-t"><p><span class="semi">${esc(r.name)}</span>${s.all ? ` · ${GW.orb(a.id, 14)} ${esc(a.n)}` : ''}</p><p class="ink2 t-12">${esc(r.what)}</p>
        <p class="muted t-12">${paused ? `Paused with ${esc(a.n)}` : r.on ? `Next: ${esc(R.when(r))}` : 'Paused · won’t run until you turn it back on'} · Last run ${esc(r.last)}${r.ok ? '' : ' · <span class="bad-ink">didn’t finish</span>'}</p>
        <p class="muted t-12">Sends to ${esc(dest(r.deliver))}${r.fail ? ` · failures to ${esc(dest(r.fail))}` : ''} · Effort ${esc(r.effort)}${r.model ? ` · Model ${esc(r.model)}` : ''}${r.skills.length ? ` · Skills ${r.skills.map(esc).join(', ')}` : ''}${r.dir ? ` · Folder ${esc(r.dir)}` : ''}${r.catchUp ? ' · Catches up after downtime' : ''}</p>
        ${s.result === r.id ? `<div class="rt-result">${r.result ? `<p dir="auto">${esc(r.result)}</p>` : '<p class="muted">The last run finished silently: it had nothing to say.</p>'}<button class="btn btn-sm m-press" data-act="toastArg" data-arg="The run page opens with what it was asked, its steps and the final text.">Open the run</button></div>` : ''}
        ${s.confirm === r.id ? U.confirm(`Delete the routine “${esc(r.name)}”? It stops for good; its past runs stay in the log.`, 'rtDelGo', r.id, 'Delete routine', true, 'rtCancel') : ''}</div>
      <div class="au-acts">${GW.atLeast('manager') ? `<button class="btn btn-sm m-press" data-act="rtRun" data-arg="${r.id}"${paused ? ' disabled title="Resume the Agent first"' : ''}>Run now</button>` : ''}<button class="btn btn-sm m-press" data-act="rtResult" data-arg="${r.id}" aria-expanded="${s.result === r.id}">Last result</button>${canW ? `<button class="btn btn-sm m-press" data-act="rtEdit" data-arg="${r.id}">Edit</button><button class="btn btn-sm btn-danger m-press" data-act="rtDel" data-arg="${r.id}">Delete</button>` : ''}</div></article>`;
  };

  /* the editor: one form, the schedule kind first */
  R.editor = (app, r) => {
    const s = r.sched, k = s.kind, f = (id, label, val, set, o) => U.field(`rt-${id}`, label, val, `rt.${r.id}.${set}`, o);
    const whenForm = {
      hourly: () => U.sel('rt-min', 'At minute', ['00', '15', '30', '45'], s.min || '00', `rt.${r.id}.sched.min`),
      daily: () => f('time', 'Time', s.time || '09:00', 'sched.time', { type: 'time' }),
      weekly: () => `${U.sel('rt-day', 'Day', days, s.day || 'Mon', `rt.${r.id}.sched.day`)}${f('time', 'Time', s.time || '09:00', 'sched.time', { type: 'time' })}`,
      monthly: () => `${U.sel('rt-dom', 'Day of the month', Array.from({ length: 28 }, (_, i) => [i + 1, String(i + 1)]), s.dom || 1, `rt.${r.id}.sched.dom`)}${f('time', 'Time', s.time || '09:00', 'sched.time', { type: 'time' })}`,
      once: () => `${f('date', 'Date', s.date || '2026-12-20', 'sched.date', { type: 'date' })}${f('time', 'Time', s.time || '09:00', 'sched.time', { type: 'time' })}`,
      repeat: () => `${f('every', 'Every (minutes)', s.every || 30, 'sched.every', { type: 'number', min: 5 })}${f('times', 'How many times', s.times || 5, 'sched.times', { type: 'number', min: 2 })}`,
      watch: () => `${U.seg('Watch', [['url', 'A web address'], ['script', 'A script’s output']], s.script ? 'script' : 'url', `rt.${r.id}.sched.watchKind`)}${s.script ? f('script', 'Script in the work folder', s.script, 'sched.script', { ph: 'scripts/check_stock.py' }) : f('url', 'Web address', s.url || '', 'sched.url', { type: 'url', ph: 'https://…' })}${f('every', 'Check every (minutes)', s.every || 60, 'sched.every', { type: 'number', min: 5 })}<p class="muted t-12">Checking costs nothing; ${esc(GW.agent(r.agent).n)} wakes only when the result changes.</p>`,
      script: () => `${f('script', 'Script in the work folder', s.script || '', 'sched.script', { ph: 'scripts/export_leads.sh' })}${f('every', 'Every (minutes)', s.every || 60, 'sched.every', { type: 'number', min: 5 })}<p class="muted t-12">No Agent runs and no model is used. The script’s output is sent where you choose below.</p>`,
      chain: () => `${U.sel('rt-after', 'After this routine finishes', GW.routines.filter(x => x.id !== r.id).map(x => [x.id, `${x.name} (${GW.agent(x.agent).n})`]), s.after, `rt.${r.id}.sched.after`)}<p class="muted t-12">It starts with the first routine’s result as its context.</p>`,
      loop: () => `${U.sel('rt-chat', 'In the chat', (GW.agentConvos[r.agent] || []).map(c => c.t).concat(['Team chat']), s.chat || 'Team chat', `rt.${r.id}.sched.chat`)}${f('every', 'Every (minutes)', s.every || 10, 'sched.every', { type: 'number', min: 1 })}<p class="muted t-12">A loop keeps going in that chat until someone writes “stop”.</p>`
    }[k] || (() => '');
    const d = r.deliver, fl = r.fail || { to: 'private' };
    const target = (pre, o) => `${U.sel(`rt-${pre}`, pre === 'to' ? 'Send the result to' : 'When it fails, tell', [['team', 'The Team chat'], ['private', 'A private conversation with me'], ['card', 'A card on Content Calendar'], ['email', 'Email'], ['none', pre === 'to' ? 'Nowhere (silent)' : 'Nobody']], o.to, `rt.${r.id}.${pre === 'to' ? 'deliver' : 'fail'}.to`)}${o.to === 'card' ? U.sel(`rt-${pre}-l`, 'In the list', GW.lists.map(l => [l.id, l.n]), o.list || 'l1', `rt.${r.id}.${pre === 'to' ? 'deliver' : 'fail'}.list`) : ''}${o.to === 'email' ? U.field(`rt-${pre}-e`, 'Email address', o.email || GW.people[GW.me].email || '', `rt.${r.id}.${pre === 'to' ? 'deliver' : 'fail'}.email`, { type: 'email' }) : ''}`;
    return `<article class="rt-row is-edit" aria-label="Edit routine"><div class="rt-form">
      ${U.field('name', 'Name', r.name, `rt.${r.id}.name`)}
      ${U.field('what', 'What to do', r.what, `rt.${r.id}.what`, { area: true, rows: 2 })}
      <div class="od-field">${U.sel('rt-agent', 'Agent', GW.agents.map(a => [a.id, a.n]), r.agent, `rt.${r.id}.agent`)}</div>
      <fieldset class="rt-fs"><legend class="field-label">When</legend>${U.sel('rt-kind', 'Kind', GW.SCHED_KINDS, k, `rt.${r.id}.sched.kind`, false, true)}<div class="rt-when">${whenForm()}</div>
        <p class="muted t-12">Times are in your time zone, Cairo (UTC+2).</p>
        ${U.sw(r.catchUp, 'rtFlag', r.id + '|catchUp', 'Catch up after downtime', 'If the Engine was down at run time, run once when it is back.')}${r.catchUp ? `<div class="od-field">${U.sel('rt-grace', 'Only if it is at most this late', [[15, '15 minutes'], [30, '30 minutes'], [60, '1 hour'], [120, '2 hours'], [1440, 'A day']], r.grace || 60, `rt.${r.id}.grace`)}</div>` : ''}</fieldset>
      <fieldset class="rt-fs"><legend class="field-label">How it works</legend>
        <div class="od-field">${U.sel('rt-effort', 'How much it thinks', GW.EFFORT, r.effort, `rt.${r.id}.effort`)}<span class="muted t-12">A cheaper effort is fine for a simple check.</span></div>
        <div class="od-field">${U.sel('rt-model', 'Model', [['', `The Agent’s model (${GW.agent(r.agent).model})`], ['gpt-5', 'gpt-5'], ['claude-sonnet-4.5', 'claude-sonnet-4.5'], ['gemini-2.5-flash', 'gemini-2.5-flash']], r.model, `rt.${r.id}.model`)}</div>
        <div class="od-field"><span class="field-label">Tools it may use</span><div class="rt-ticks">${GW.TOOLSETS.slice(0, 12).map(t => `<label class="frow"><input type="checkbox" class="check" data-set="rt.${r.id}.tool.${t}"${r.tools.includes(t) ? ' checked' : ''}>${esc(t)}</label>`).join('')}</div><span class="muted t-12">With none ticked it uses all of the Agent’s tools.</span></div>
        <div class="od-field"><span class="field-label">Skills</span><div class="rt-ticks">${(GW.skills[r.agent] || []).map(([n]) => `<label class="frow"><input type="checkbox" class="check" data-set="rt.${r.id}.skill.${n}"${r.skills.includes(n) ? ' checked' : ''}>${esc(n)}</label>`).join('') || '<span class="muted t-12">This Agent has no skills yet.</span>'}</div><span class="muted t-12">With none ticked it runs with the agent’s own skills.</span></div>
        ${U.field('dir', 'Work folder', r.dir, `rt.${r.id}.dir`, { ph: 'Its Library root', hint: 'Where it reads and writes files for this routine.' })}</fieldset>
      <fieldset class="rt-fs"><legend class="field-label">Where results go</legend><div class="od-field">${target('to', d)}</div><div class="od-field">${target('fail', fl)}</div><p class="muted t-12">Sending to the Team chat uses a little more of the Company’s subscription, because everyone’s Agents read it.</p></fieldset>
      ${store(app).err ? `<p class="field-error" role="alert">${esc(store(app).err)}</p>` : ''}
      <div class="od-row"><button class="btn btn-solid m-press" data-act="rtSave" data-arg="${r.id}">Save routine</button><button class="btn m-press" data-act="rtCancel" data-arg="${r.id}">Cancel</button></div></div></article>`;
  };

  /* the list, for one Agent or all of them */
  R.list = (app, agentId) => {
    const s = store(app); s.all = !agentId; const q = GW.r4q('rt').toLowerCase(), sort = GW.r4.sort.rt || 'listed';
    const all = GW.routines.filter(r => !agentId || r.agent === agentId);
    const rows = all.filter(r => !q || (r.name + r.what).toLowerCase().includes(q)).sort((x, y) => sort === 'name' ? x.name.localeCompare(y.name) : sort === 'next' ? (y.on - x.on) : 0);
    const canAdd = GW.atLeast('manager');
    return `${canAdd ? `<div class="au-lead"><label class="field-label" for="rt-say">${GW.orb('lead', 14)} Say what to repeat, and when</label><div class="od-row"><input class="input grow" id="rt-say" data-rt-say placeholder="e.g. leads summary every day at 8 in the morning"><button class="btn btn-fill btn-lg m-press" data-act="rtSay" data-arg="${agentId || ''}">Add</button></div>${s.sayErr ? `<p class="field-error" role="alert">${esc(s.sayErr)}</p>` : ''}<span class="muted t-12">Or <button class="linkbtn" data-act="rtNew" data-arg="${agentId || 'lead'}">use the form</button>. Each run uses the Company’s subscription.</span></div>` : U.ro('manager')}
      ${s.newId ? R.editor(app, GW.routines.find(r => r.id === s.newId)) : ''}
      ${U.listBar('rt', 'Search routines', [['listed', 'As listed'], ['name', 'Name'], ['next', 'Next run']], sort, rows.length, all.length)}
      ${rows.filter(r => r.id !== s.newId).map(r => row(app, r)).join('') || U.empty('No routines yet. Write what you want repeated in the chat, or above.', GW.atLeast('writer') ? `<button class="btn btn-sm m-press" data-act="rtTry">Try writing</button>` : '')}
      ${canAdd ? `<p class="field-label">Start from a blueprint</p><div class="rt-bp">${GW.BLUEPRINTS.map(([n, d]) => `<button class="rt-bp-o m-press" data-act="rtBlue" data-arg="${esc(n)}|${agentId || 'lead'}"><span class="semi">${esc(n)}</span><span class="muted t-12">${esc(d)}</span></button>`).join('')}</div>` : ''}`;
  };
  AG.parts.routines = (app, a) => U.sec('Routines', R.list(app, a.id), { icon: 'repeat', count: GW.routines.filter(r => r.agent === a.id).length, sub: `What ${esc(a.n)} does on a schedule or when something changes.` });

  const find = id => GW.routines.find(r => r.id === id);
  const redraw = app => GW.r4.redraw(app);
  GW.r4on('rt', (app, key, val, el) => {
    const [id, ...rest] = key.split('.'), r = find(id); if (!r) return;
    const path = rest.join('.');
    if (path === 'sched.kind') { r.sched = { kind: val, time: r.sched.time || '09:00', day: 'Mon', every: val === 'loop' ? 10 : 60 }; redraw(app); return; }
    if (path === 'sched.watchKind') { if (val === 'script') { r.sched.script = 'scripts/check.py'; } else delete r.sched.script; redraw(app); return; }
    if (rest[0] === 'tool') { const t = rest[1]; r.tools = el.checked ? r.tools.concat(t) : r.tools.filter(x => x !== t); return; }
    if (rest[0] === 'skill') { const t = rest.slice(1).join('.'); r.skills = el.checked ? r.skills.concat(t) : r.skills.filter(x => x !== t); return; }
    let o = r; for (let i = 0; i < rest.length - 1; i++) o = o[rest[i]] = o[rest[i]] || {};
    o[rest[rest.length - 1]] = val;
    if (/to$|kind$/.test(path)) redraw(app);
  });
  const parse = (text, agent) => {
    const t = text.toLowerCase(); if (!/(every|each|daily|weekly|monthly|hour|once|tomorrow|at \d)/.test(t)) return null;
    const tm = t.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm|in the morning|in the evening)?/); let h = tm ? +tm[1] : 9; if (tm && /pm|evening/.test(tm[3] || '') && h < 12) h += 12;
    const time = `${String(h).padStart(2, '0')}:${tm && tm[2] || '00'}`, d = days.find(x => t.includes(x.toLowerCase()) || t.includes({ Mon: 'monday', Tue: 'tuesday', Wed: 'wednesday', Thu: 'thursday', Fri: 'friday', Sat: 'saturday', Sun: 'sunday' }[x]));
    const sched = /hour/.test(t) ? { kind: 'hourly', min: '00' } : /month/.test(t) ? { kind: 'monthly', dom: 1, time } : d || /week/.test(t) ? { kind: 'weekly', day: d || 'Mon', time } : /once|tomorrow/.test(t) ? { kind: 'once', date: '2026-12-18', time } : { kind: 'daily', time };
    return { id: 'rt' + Date.now().toString(36), agent: agent || 'lead', name: text.replace(/\s+(every|each|daily|at|once|tomorrow).*$/i, '').replace(/^\w/, c => c.toUpperCase()).slice(0, 50) || 'New routine', what: text, sched, on: true, last: 'Never', ok: true, result: '', deliver: { to: 'team' }, fail: { to: 'private' }, effort: 'medium', model: '', skills: [], tools: [], dir: '', catchUp: true, grace: 60 };
  };
  Object.assign(A, {
    rtToggle(app, el) { const r = find(el.dataset.arg); r.on = !r.on; redraw(app); app.toast(r.on ? `“${r.name}” is on. Next: ${R.when(r)}.` : `“${r.name}” is paused.`, () => { r.on = !r.on; redraw(app); }); },
    rtRun(app, el) { const r = find(el.dataset.arg); el.textContent = 'Running…'; el.disabled = true; setTimeout(() => { r.last = 'Just now'; r.ok = true; if (r.sched.kind === 'watch') r.result = 'Checked once: nothing changed, so the Agent wasn’t woken.'; redraw(app); app.toast(`“${r.name}” started. Its result goes to ${dest(r.deliver)}.`); }, 600); },
    rtResult(app, el) { const s = store(app); s.result = s.result === el.dataset.arg ? null : el.dataset.arg; redraw(app); },
    rtEdit(app, el) { const s = store(app); s.edit = el.dataset.arg; s.backup = JSON.stringify(find(el.dataset.arg)); s.err = null; redraw(app); },
    rtCancel(app, el) { const s = store(app); if (s.newId) { GW.routines.splice(GW.routines.findIndex(r => r.id === s.newId), 1); s.newId = null; } else if (s.edit && s.backup) Object.assign(find(s.edit), JSON.parse(s.backup)); s.edit = null; s.confirm = null; s.err = null; redraw(app); },
    rtSave(app, el) { const r = find(el.dataset.arg), s = store(app);
      if (!r.name.trim()) { s.err = 'Give the routine a name.'; redraw(app); return; }
      if (r.sched.kind === 'watch' && !r.sched.script && !/^https?:\/\/\S+\.\S+/.test(r.sched.url || '')) { s.err = 'Give a web address that starts with https://.'; redraw(app); return; }
      if (r.deliver.to === 'email' && !/@/.test(r.deliver.email || '')) { s.err = 'Give an email address for the result.'; redraw(app); return; }
      s.edit = null; s.newId = null; s.err = null; redraw(app); app.toast(`Saved. “${r.name}”: ${R.when(r)}.`); },
    rtDel(app, el) { store(app).confirm = el.dataset.arg; redraw(app); },
    rtDelGo(app, el) { const i = GW.routines.findIndex(r => r.id === el.dataset.arg); if (i < 0) return; const r = GW.routines.splice(i, 1)[0]; store(app).confirm = null; redraw(app); app.toast(`Deleted “${r.name}”.`, () => { GW.routines.splice(i, 0, r); redraw(app); }); },
    rtFlag(app, el) { const [id, f] = el.dataset.arg.split('|'), r = find(id); r[f] = !r[f]; redraw(app); },
    rtNew(app, el) { const r = parse('every day at 9', el.dataset.arg); r.name = 'New routine'; r.what = ''; GW.routines.unshift(r); const s = store(app); s.newId = r.id; s.edit = r.id; s.backup = null; redraw(app); setTimeout(() => { const n = document.getElementById('rt-name'); n && n.focus(); }, 30); },
    rtSay(app, el) { const i = document.querySelector('[data-rt-say]'), v = i.value.trim(), s = store(app); if (!v) { i.focus(); return; } const r = parse(v, el.dataset.arg || 'lead'); if (!r) { s.sayErr = 'When should it run? Each run uses the Company’s subscription. Add a time, like “every Monday at 9”.'; redraw(app); return; } s.sayErr = null; GW.routines.unshift(r); redraw(app); app.toast(`Added “${r.name}”: ${R.when(r)}. Results go to the Team chat.`, () => { GW.routines.splice(GW.routines.indexOf(r), 1); redraw(app); }); },
    rtBlue(app, el) { const [n, agent] = el.dataset.arg.split('|'), d = GW.BLUEPRINTS.find(b => b[0] === n)[1], r = parse(d, agent) || parse('every day at 9', agent); r.name = n; r.what = d; if (/watch/i.test(d)) r.sched = { kind: 'watch', url: 'https://competitor.example.com/pricing', every: 60 }; GW.routines.unshift(r); const s = store(app); s.newId = r.id; s.edit = r.id; redraw(app); },
    rtTry(app) { app.go('chats'); setTimeout(() => { const c = app.root.querySelector('[data-composer], textarea'); if (c) { c.value = 'Every Monday at 9, summarise last week’s leads'; c.focus(); } }, 60); }
  });
})();
