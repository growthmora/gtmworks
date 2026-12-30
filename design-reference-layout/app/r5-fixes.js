/* gtmworks · round 5 · part A: the rest of critique/round-4.md for the Agents and Settings.
   Viewers see only their Agents; the save guard catches real typing; Find a setting reaches Agent pages; list bars
   sort and filter; the Missing Agent state; voice errors; app sheet and Providers details; the update banner;
   skills reach, bundles, the vault, Usage per day, where to get a key, hooks, egress and the wake word. */
(function () {
  const GW = window.GW, A = GW.acts, esc = GW.esc, icon = GW.icon, U = GW.u, S = GW.screens, ST = GW.st, AG = GW.AG;
  const SS = app => (app.mem.st = app.mem.st || {});
  const redraw = app => GW.r4.redraw(app);

  /* ── Fix 2: a Viewer sees only the Agents they work with ── */
  GW.mayWork = id => { const a = GW.agent(id); if (!a) return false; if (GW.atLeast('writer') || a.main) return true; const m = (GW.members || []).find(x => x.id === GW.me); return !!(m && m.agents.includes(id)); };
  const baseBody = S.agents.body, baseHead = S.agents.head;
  const withMine = fn => app => { const all = GW.agents; GW.agents = all.filter(a => GW.mayWork(a.id)); try { return fn(app); } finally { GW.agents = all; } };
  S.agents.body = app => (app.s.agent && !GW.mayWork(app.s.agent) ? `<div class="ag-page"><div class="ag-in"><div class="ag-empty"><p>You don’t work with this agent. Ask a Manager for access.</p><button class="btn m-press" data-act="agAll">All agents</button></div></div></div>` : withMine(baseBody)(app));
  S.agents.head = app => (app.s.agent && !GW.mayWork(app.s.agent) ? `<div class="ph-left"><button class="btn btn-icon m-press" data-act="agAll" aria-label="All agents">${icon('chevl')}</button><h1 class="ph-title">Agents</h1></div>` : baseHead(app));

  /* ── Fix 4: the save guard catches typing, not only blur ── */
  document.addEventListener('input', e => { const t = e.target, k = t.dataset && t.dataset.set; if (!k || !GW.app || !/^(co|pf)\.(name|website|desc|n|user|bio)$/.test(k)) return; GW.r4.set[k.slice(0, 2)](GW.app, k.slice(3), t.value, t); });

  /* ── Fix 11: Find a setting reaches Agent pages ── */
  GW.AGENT_FIND = [['Personality', 'settings'], ['Time zone', 'settings'], ['Model', 'settings'], ['Standing instructions', 'settings'], ['Quick commands', 'settings'], ['Voice and speed', 'settings'], ['Archive idle conversations', 'settings'], ['Advanced settings', 'settings'], ['Pause', 'tools'], ['Emergency stop', 'tools'], ['Approval policy', 'tools'], ['Webhooks', 'tools'], ['Saved site logins (vault)', 'tools'], ['Standing permissions', 'tools'], ['Safety and network', 'tools'], ['Memory', 'memory'], ['Long-term memory', 'memory'], ['Routines', 'routines'], ['Rollback of file edits', 'files'], ['Learning and skills', 'learning'], ['Curator', 'learning']];

  /* ── Settings › Agents: sort, filter and the Missing state ── */
  GW.missingAgents = [{ id: 'social', n: 'Social Bot', about: 'Posted to Instagram. Its profile is gone from the Engine.' }];
  ST.sec.agents = app => {
    const q = GW.r4q('st-ag').toLowerCase(), sort = GW.r4.sort['st-ag'] || 'main', f = SS(app).agF || 'all';
    const mine = GW.agents.filter(a => GW.mayWork(a.id)), rows = mine.filter(a => (!q || (a.n + a.about).toLowerCase().includes(q)) && (f === 'all' || (f === 'paused' ? a.paused : f === 'working' ? a.state === 'Working' : a.state !== 'Working' && !a.paused))).sort((x, y) => sort === 'name' ? x.n.localeCompare(y.n) : (y.main ? 1 : 0) - (x.main ? 1 : 0));
    return `<div class="od-row ag-wrap">${GW.atLeast('admin') ? `<button class="btn btn-fill m-press" data-act="newAgent">${GW.orb('lead', 16)}Ask Lead for an agent</button>` : ''}</div>${GW.atLeast('writer') ? '' : '<p class="muted t-12">You see the Agents you work with.</p>'}
      <div class="ag-listbar">${U.listBar('st-ag', 'Search agents', [['main', 'Main agent first'], ['name', 'Name']], sort, rows.length, mine.length)}${U.sel('st-agf', 'Filter', [['all', 'Every state'], ['working', 'Working'], ['idle', 'Idle or waiting'], ['paused', 'Paused']], f, 'r5.agF', false, true)}${f !== 'all' ? `<button class="btn btn-sm m-press" data-act="r5Clear" data-arg="agF">Clear filter</button>` : ''}</div>
      ${rows.map(a => `<div class="ag-row">${AG.face(a, 28)}<span class="grow"><span class="semi">${esc(a.n)}</span>${a.main ? ' <span class="tag">Main</span>' : ''}<br><span class="muted t-12">${esc(a.about)} · ${esc(a.paused ? 'Paused' : a.state)}</span></span>${GW.atLeast('writer') ? `<button class="btn btn-sm m-press" data-act="agChat" data-arg="${a.id}">Talk to ${esc(a.n)}</button>` : ''}<button class="btn btn-sm m-press" data-act="agOpen" data-arg="${a.id}|settings">Settings</button></div>`).join('') || U.empty('No agent matches.')}
      ${GW.atLeast('admin') ? GW.missingAgents.map(m => `<div class="ag-row is-missing"><span class="ag-miss" aria-hidden="true">?</span><span class="grow"><span class="semi">${esc(m.n)}</span> ${U.state('Missing')}<br><span class="muted t-12">${esc(m.about)} Restore the engine’s backup, or remove the agent.</span></span><button class="btn btn-sm m-press" data-act="stOpen" data-arg="backups">Restore a backup</button><button class="btn btn-sm btn-danger m-press" data-act="r5RmMissing" data-arg="${m.id}">Remove the agent</button></div>`).join('') : ''}
      ${AG.profiles(app)}`;
  };
  GW.r4on('r5', (app, key, val) => { SS(app)[key] = val; redraw(app); });

  /* ── Learning: skills sort and filter, reach, bundles that work ── */
  const baseLearn = ST.sec.learning;
  ST.sec.learning = app => {
    let h = baseLearn(app);
    h = h.replace(`${U.listBar('st-sk', 'Search skills', null, null, 0, 0).slice(0, 40)}`, '$&');
    const reach = n => { const on = GW.agents.filter(a => (GW.skills[a.id] || []).some(x => x[0] === n && x[1])).length; return on === GW.agents.length ? 'On all agents' : on ? `On ${on} of ${GW.agents.length}` : 'Off for everyone'; };
    h = h.replace(/(<span class="grow">)([a-z0-9-]+)( <span class="muted t-12">· )([^<]+)(<\/span><\/span><button class="mi m-press ag-sw" role="switch")/g, (m, a1, n, a3, who, rest) => `${a1}${n}${a3}${who} · ${reach(n)}${rest}`);
    return h;
  };
  A.r5Clear = (app, el) => { SS(app)[el.dataset.arg] = 'all'; redraw(app); };
  A.r5RmMissing = (app, el) => { const i = GW.missingAgents.findIndex(m => m.id === el.dataset.arg); if (i < 0) return; const m = GW.missingAgents.splice(i, 1)[0]; redraw(app); app.toast(`${m.n} was removed. Its chats stay in All conversations.`, () => { GW.missingAgents.splice(i, 0, m); redraw(app); }); };

  /* ── Apps: the sheet's guide, keys and needed fields; per-Agent sign-in and Remove; MCP who and the tool list ── */
  const baseApps = ST.sec.apps;
  ST.sec.apps = app => {
    let h = baseApps(app); const s = SS(app), x = s.app && GW.apps.find(y => y[0] === s.app), admin = ST.canChange('apps');
    if (x) {
      const extra = `<div class="st-appx">${x[0] === 'Google Ads' ? `<p class="refused">${icon('info', 14)}<span>Google Ads needs this install’s own Google app. <button class="linkbtn" data-act="toastArg" data-arg="The guide: make a Google Cloud app, add the Ads API, paste its client ID and secret below.">Read the guide</button></span></p>` : ''}
        ${x[3] === 'Token' ? '' : `<p class="field-label">Needed to connect</p><div class="st-grid">${U.field('apx-id', 'Client ID', '', 'r5x.id', { dis: !admin })}${U.field('apx-sec', 'Client secret', '', 'r5x.sec', { type: 'password', dis: !admin })}</div>`}
        ${admin ? `<div class="od-row ag-wrap">${x[3] === 'Token' ? `<button class="btn btn-sm m-press" data-act="r5AppKeys" data-arg="${esc(x[0])}">Replace values</button>` : ''}${x[4].map(a => `<button class="btn btn-sm m-press" data-act="r5AppSign" data-arg="${esc(x[0])}|${a}">Sign in for ${esc(GW.agent(a) ? GW.agent(a).n : a)}</button>`).join('')}<button class="btn btn-sm btn-danger m-press" data-act="r5AppRm" data-arg="${esc(x[0])}">Remove</button></div>` : ''}</div>`;
      h = h.replace('<p class="muted t-12">Money and customers', extra + '<p class="muted t-12">Money and customers');
    }
    if (s.mcp) h = h.replace('<div class="od-row"><button class="btn m-press" data-act="mcTest">', `<p class="field-label">Who gets access</p><div class="rt-ticks">${GW.agents.map(a => `<label class="frow"><input type="checkbox" class="check"${a.main ? ' checked' : ''}>${esc(a.n)}</label>`).join('')}</div><div class="od-row"><button class="btn m-press" data-act="mcTest">`);
    if (s.mcpTools) h = h.replace(/<p class="muted t-12" role="status">[^<]*<\/p>/, `<div class="ag-setup"><p class="semi">Tools it lists (4)</p><ul class="ag-lines"><li><code>search_contacts</code> · find people by name or email</li><li><code>create_deal</code> · open a deal in a pipeline</li><li><code>add_note</code> · note on a contact</li><li><code>list_pipelines</code></li></ul><p class="muted t-12">A sample answer: this prototype can’t reach the server, so the list shows what a CRM usually offers.</p></div>`);
    return h;
  };
  GW.r4on('r5x', () => {});
  Object.assign(A, {
    r5AppKeys(app, el) { app.toast(`New values for ${el.dataset.arg} replace the old ones for every agent. They are never shown again.`); },
    r5AppSign(app, el) { const [n, a] = el.dataset.arg.split('|'); app.toast(`Sign-in for ${GW.agent(a).n} opens ${n}’s own page; ${GW.agent(a).n} uses its own account there.`); },
    r5AppRm(app, el) { const i = GW.apps.findIndex(y => y[0] === el.dataset.arg); if (i < 0) return; const x = GW.apps.splice(i, 1)[0]; SS(app).app = null; redraw(app); app.toast(`${x[0]} was removed for every agent.`, () => { GW.apps.splice(i, 0, x); redraw(app); }); }
  });
  const baseMcTest = A.mcTest; A.mcTest = app => { SS(app).mcpTools = true; baseMcTest(app); };

  /* ── Providers: banner actions, account details, Place, models it offers, speech-to-text rows ── */
  const baseProv = ST.sec.providers;
  ST.sec.providers = app => {
    const ad = ST.canChange('providers'), s = SS(app);
    let h = baseProv(app);
    h = h.replace('data-act="pvCheck">Check now</button>', `data-act="pvCheck">Check now</button><button class="btn btn-sm m-press" data-act="pvAdd">Add an OpenAI account</button><button class="btn btn-sm m-press" data-act="r5Try">Try again</button>`);
    h = h.replace(/(<div class="ag-row"><span class="grow"><span class="semi">(Deepgram|OpenAI|Groq)<\/span>[\s\S]*?)(<\/div>)/g, (m, a, n, c) => `${a}${ad ? `<button class="btn btn-sm m-press" data-act="kyGive" data-arg="Voice|1">Replace key</button><button class="btn btn-sm m-press" data-act="r5SttRm" data-arg="${n}">Remove</button>` : ''}${c}`);
    const details = GW.accounts.map((x, i) => `<details class="st-each"${s.acct === i ? ' open' : ''}><summary>${esc(x.display || x.n)} <span class="muted t-12">· ${esc(x.kind)}</span></summary>
      <div class="st-grid"><div class="od-field"><label class="field-label" for="dn-${i}">Display name</label><div class="od-row"><input class="input input-sm" id="dn-${i}" maxlength="60" value="${esc(x.display || x.n)}" data-dn="${i}"${ad ? '' : ' disabled'}>${ad ? `<button class="btn btn-sm m-press" data-act="r5Name" data-arg="${i}">Save name</button>` : ''}</div></div>
      <div class="od-field">${U.sel(`pl-${i}`, 'Place in the order', GW.accounts.map((_, j) => [j, `${j + 1}${j === 0 ? ' (first)' : ''}`]), i, `r5p.${i}`, !ad)}</div>
      <div class="od-field"><span class="field-label">Name in the agent engine</span><code class="t-12">${esc((x.n.split(' ')[0] || '').toLowerCase())}${i ? '-' + (i + 1) : ''}</code></div></div>
      <p class="field-label">Models it offers (${(x.models || (x.n.startsWith('Anthropic') ? ['claude-sonnet-4.5', 'claude-opus-4.1', 'claude-haiku-4.5'] : x.n.startsWith('OpenAI') ? ['gpt-5', 'gpt-5-mini', 'gpt-image-1', 'whisper-1'] : ['gemini-2.5-pro', 'gemini-2.5-flash'])).length})</p><div class="ag-chips">${(x.n.startsWith('Anthropic') ? ['claude-sonnet-4.5', 'claude-opus-4.1', 'claude-haiku-4.5'] : x.n.startsWith('OpenAI') ? ['gpt-5', 'gpt-5-mini', 'gpt-image-1', 'whisper-1'] : ['gemini-2.5-pro', 'gemini-2.5-flash']).map(m => `<span class="chip">${esc(m)}</span>`).join('')}</div></details>`).join('');
    return h + U.sec('Account details', details, { icon: 'key', find: 'Display name' });
  };
  GW.r4on('r5p', (app, key, val) => { const i = +key, j = +val; const x = GW.accounts.splice(i, 1)[0]; GW.accounts.splice(j, 0, x); redraw(app); app.toast(`${x.n} is now number ${j + 1} in the order.`); });
  Object.assign(A, {
    r5Try(app) { app.toast('Tried again: OpenAI still answers “limit reached”. Back at 6:00 PM.'); },
    r5SttRm(app, el) { app.toast(`${el.dataset.arg}’s speech key was removed. Dictation uses the next provider with a key.`); },
    r5Name(app, el) { const i = +el.dataset.arg, v = GW.host(app).querySelector(`[data-dn="${i}"]`).value.trim(); if (!v) return; GW.accounts[i].display = v.slice(0, 60); SS(app).acct = i; redraw(app); app.toast('Name saved.'); }
  });

  /* ── Voice errors on an Agent's Listen ── */
  const baseListen = A.asListen;
  A.asListen = (app, el) => { const a = GW.agent(el.dataset.arg); if (/^eleven/.test(a.voice)) { app.toast('ElevenLabs has no key yet. An Administrator gives one in Settings › Tools’ keys › Voice.'); return; } if (/^openai/.test(a.voice)) { app.toast('OpenAI gave no voice list for this key. Try again later, or pick a Microsoft voice.'); return; } if (GW.engineDown) { app.toast('The Engine can’t be reached, so Listen can’t play. It works again when the Engine is back.'); return; } baseListen(app, el); };
  const baseSettingsTab = AG.parts.settings;
  AG.parts.settings = (app, a) => baseSettingsTab(app, a).replace("<option value=\"ar-EG-ShakirNeural\"", "<option value=\"eleven-rachel\"" + (a.voice === 'eleven-rachel' ? ' selected' : '') + ">Rachel · ElevenLabs</option><option value=\"openai-alloy\"" + (a.voice === 'openai-alloy' ? ' selected' : '') + ">Alloy · OpenAI</option><option value=\"ar-EG-ShakirNeural\"");

  /* ── Bundles work; the vault asks for the site; Live Chrome; egress lists are editable; hooks toggle and add ── */
  A.toastBundle = null;
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-act="toastArg"]'); if (!b || !/^Bundle “/.test(b.dataset.arg || '')) return; e.stopImmediatePropagation(); e.preventDefault(); const n = /Bundle “([^”]+)”/.exec(b.dataset.arg)[1], who = /for (.+)\.$/.exec(b.dataset.arg)[1], a = GW.agents.find(x => x.n === who), bd = GW.bundles.find(x => x[0] === n); bd[1].split(', ').forEach(sk => { const L = (GW.skills[a.id] = GW.skills[a.id] || []), f = L.find(x => x[0] === sk); if (f) f[1] = true; else L.push([sk, true, false]); }); redraw(GW.app); GW.app.toast(`Bundle “${n}” is on for ${a.n}: ${bd[1]}.`); }, true);
  A.vaultAdd = (app, el) => { const s = (app.mem.ag = app.mem.ag || {}); s.vault = el.dataset.arg; redraw(app); };
  const baseTools = AG.parts.tools;
  AG.parts.tools = (app, a) => { let h = baseTools(app, a); const s = app.mem.ag || {};
    if (s.vault === a.id) h = h.replace(/<button class="btn btn-sm m-press ag-start" data-act="vaultAdd"[^>]*>[\s\S]*?<\/button>/, `<div class="ag-setup">${U.field('vt-s', 'Site', '', 'vt.s', { ph: 'canva.com' })}${U.field('vt-u', 'User', '', 'vt.u', { ph: 'design@pqlearn.example' })}${U.field('vt-p', 'Password', '', 'vt.p', { type: 'password' })}${U.seg('Kept in', [['engine', 'The Engine’s vault'], ['1password', '1Password']], s.vaultIn || 'engine', 'vt.in')}${(s.vaultIn || 'engine') === '1password' ? U.field('vt-op', '1Password item', '', 'vt.op', { ph: 'op://Marketing/Canva' }) : ''}<div class="od-row"><button class="btn btn-solid m-press" data-act="r5VaultGo" data-arg="${a.id}">Save login</button><button class="btn m-press" data-act="r5VaultCancel">Cancel</button></div></div>`);
    h = h.replace(/(<span class="field-label">Sites it never opens<\/span><div class="ag-chips">)([\s\S]*?)(<\/div><\/div>)/, (m, x, chips, z) => `${x}${GW.safety.blocked.map((b, i) => `<span class="chip">${esc(b)}${GW.atLeast('admin') ? `<button class="btn btn-icon btn-sm m-press" data-act="r5Safe" data-arg="blocked|${i}" aria-label="Remove ${esc(b)}">${icon('x', 12)}</button>` : ''}</span>`).join('')}</div>${GW.atLeast('admin') ? `<div class="od-row"><label class="sr-only" for="sb-n">Site</label><input class="input input-sm" id="sb-n" placeholder="A site, e.g. *.example.com" data-sb="blocked"><button class="btn btn-sm m-press" data-act="r5SafeAdd" data-arg="blocked">Add</button></div>` : ''}</div>`);
    if (GW.safety.egress === 'listed') h = h.replace(/(<\/select><\/div>\s*)<div class="ag-chips">([\s\S]*?)<\/div>/, (m, x) => `${x}<div class="ag-chips">${GW.safety.allowed.map((b, i) => `<span class="chip">${esc(b)}${GW.atLeast('admin') ? `<button class="btn btn-icon btn-sm m-press" data-act="r5Safe" data-arg="allowed|${i}" aria-label="Remove ${esc(b)}">${icon('x', 12)}</button>` : ''}</span>`).join('')}</div>${GW.atLeast('admin') ? `<div class="od-row"><label class="sr-only" for="sa-n">Allowed site</label><input class="input input-sm" id="sa-n" placeholder="An allowed site" data-sb="allowed"><button class="btn btn-sm m-press" data-act="r5SafeAdd" data-arg="allowed">Add</button></div>` : ''}`);
    return h; };
  GW.r4on('vt', (app, key, val) => { const s = (app.mem.ag = app.mem.ag || {}); (s.vt = s.vt || {})[key] = val; if (key === 'in') { s.vaultIn = val; redraw(app); } });
  Object.assign(A, {
    r5VaultGo(app, el) { const s = app.mem.ag, v = s.vt || {}; if (!(v.s || '').trim() || !(v.u || '').trim()) { const i = document.getElementById(!(v.s || '').trim() ? 'vt-s' : 'vt-u'); i.setAttribute('aria-invalid', 'true'); i.focus(); return; } GW.vault.push({ site: v.s.trim(), user: v.u.trim(), agent: el.dataset.arg, added: 'Just now' }); s.vault = null; s.vt = {}; redraw(app); app.toast(`Login for ${v.s.trim()} saved ${s.vaultIn === '1password' ? 'as a 1Password reference' : 'to the vault'}. The password is never shown again.`); },
    r5VaultCancel(app) { app.mem.ag.vault = null; redraw(app); },
    r5Safe(app, el) { const [k, i] = el.dataset.arg.split('|'); GW.safety[k].splice(+i, 1); redraw(app); },
    r5SafeAdd(app, el) { const k = el.dataset.arg, i = document.querySelector(`[data-sb="${k}"]`), v = i.value.trim(); if (!/^[*a-z0-9.-]+\.[a-z]{2,}$/i.test(v)) { i.setAttribute('aria-invalid', 'true'); app.toast('Give a site like example.com or *.example.com.'); return; } GW.safety[k].push(v); redraw(app); },
    agChrome(app, el) { const a = GW.agent(el.dataset.arg); app.openModal(`<div class="pop-head"><span class="pop-title">Lend ${esc(a.n)} your Chrome</span><button class="btn btn-icon m-press" data-act="closeModal" aria-label="Close">${icon('x')}</button></div><div class="pop-pad"><ol class="ag-steps"><li>Quit Chrome, then start it with remote debugging: <code>chrome --remote-debugging-port=9222</code></li><li>Paste its address here.</li><li>${esc(a.n)} uses your signed-in Chrome until you press Disconnect.</li></ol>${U.field('cr-u', 'Address', 'http://127.0.0.1:9222', 'cr.u')}<div class="od-row"><button class="btn btn-solid m-press" data-act="r5Chrome" data-arg="${a.id}">Connect</button><button class="btn m-press" data-act="closeModal">Cancel</button></div></div>`, { cls: 'modal r5-dialog', label: `Lend ${a.n} your Chrome`, ret: el }); },
    r5Chrome(app, el) { app.closeModal(); app.toast(`This prototype can’t reach a Chrome. On a real install ${GW.agent(el.dataset.arg).n} drives your Chrome tab by tab, and you see each step in the chat.`); }
  });
  GW.r4on('cr', () => {});

  /* ── Engine logs: hooks toggle and add; trajectories really switch ── */
  GW.hooks = [['before_tool', 'scripts/block_prod_db.sh', true], ['after_run', 'scripts/notify_n8n.sh', false]];
  const baseEngine = ST.sec.engine;
  ST.sec.engine = app => baseEngine(app)
    .replace(/<p class="ink2 t-12">Scripts the Engine runs around events[\s\S]*?(<\/section>)/, `<p class="ink2 t-12">Scripts the Engine runs around events, like “before a tool runs”.</p>${GW.hooks.map(([e, s, on], i) => `<div class="ag-row"><code>${e}</code><span class="grow muted t-12">${esc(s)}</span><button class="mi m-press ag-sw" role="switch" aria-checked="${on}" data-act="r5Hook" data-arg="${i}" aria-label="${e} on or off"><span class="switch" aria-hidden="true"></span></button></div>`).join('')}<div class="od-row ag-wrap">${U.sel('hk-e', 'Event', ['before_tool', 'after_tool', 'before_run', 'after_run', 'on_error'], 'after_tool', 'hk.e', false, true)}<label class="sr-only" for="hk-s">Script</label><input class="input input-sm" id="hk-s" placeholder="scripts/…" data-hk><button class="btn btn-sm m-press" data-act="r5HookAdd">Add a hook</button></div>$1`)
    .replace(/data-act="toastArg" data-arg="Saving trajectories stays off on this install\."/, `data-act="r5Traj"`).replace(/role="switch" aria-checked="false" data-act="r5Traj"/, `role="switch" aria-checked="${!!GW.traj}" data-act="r5Traj"`);
  GW.r4on('hk', (app, key, val) => { SS(app).hkE = val; });
  Object.assign(A, {
    r5Hook(app, el) { const h = GW.hooks[+el.dataset.arg]; h[2] = !h[2]; redraw(app); app.toast(`${h[0]} is ${h[2] ? 'on' : 'off'}.`); },
    r5HookAdd(app) { const i = document.querySelector('[data-hk]'); if (!/^[\w./-]+\.(sh|py|js)$/.test(i.value.trim())) { i.setAttribute('aria-invalid', 'true'); app.toast('Give a script in the work folder, like scripts/check.sh.'); return; } GW.hooks.push([SS(app).hkE || 'after_tool', i.value.trim(), true]); redraw(app); },
    r5Traj(app) { GW.traj = !GW.traj; redraw(app); app.toast(GW.traj ? 'Each run’s steps are saved for training, in the work folder’s trajectories/.' : 'Trajectories are no longer saved.'); }
  });

  /* ── Usage per day; Tools’ keys where to get it and who still has it ── */
  const baseUsage = ST.sec.usage;
  ST.sec.usage = app => { const p = SS(app).period || 7, f = p === 7 ? 1 : 4.1, days = p === 7 ? ['Dec 11', 'Dec 12', 'Dec 13', 'Dec 14', 'Dec 15', 'Dec 16', 'Dec 17'] : ['Nov 18–24', 'Nov 25–Dec 1', 'Dec 2–8', 'Dec 9–15', 'Dec 16–17'], base = [310, 402, 120, 95, 520, 611, 673];
    return baseUsage(app).replace('<section class="ag-sec" data-find="Per model">', `${U.sec('Per day', `<table class="wtable st-table"><thead><tr><th scope="col">${p === 7 ? 'Day' : 'Week'}</th><th scope="col">Tokens</th><th scope="col">Runs</th></tr></thead><tbody>${days.map((d, i) => `<tr><td>${d}</td><td>${Math.round(base[i % 7] * 1000 * (p === 7 ? 1 : f * 1.4)).toLocaleString('en-US')}</td><td>${Math.round((base[i % 7] / 25) * (p === 7 ? 1 : f * 1.4))}</td></tr>`).join('')}</tbody></table>`, { find: 'Per day' })}<section class="ag-sec" data-find="Per model">`); };
  ST.controls.usage = (ST.controls.usage || []).concat(['Per day']);
  const WHERE = { 'Brave Search': 'brave.com/search/api', Tavily: 'tavily.com', Firecrawl: 'firecrawl.dev', Browserbase: 'browserbase.com', fal: 'fal.ai/dashboard/keys', Replicate: 'replicate.com/account', ElevenLabs: 'elevenlabs.io', Deepgram: 'console.deepgram.com', Hindsight: 'hindsight docs', Honcho: 'honcho.dev', mem0: 'app.mem0.ai', Supermemory: 'supermemory.ai', GitHub: 'github.com/settings/tokens' };
  const baseKeys = ST.sec.keys;
  ST.sec.keys = app => baseKeys(app).replace(/<span class="semi">([^<]+)<\/span> (<span class="ag-state[^"]*">[^<]*<\/span>|<span class="muted t-12">No key yet<\/span>)/g, (m, n, st) => `<span class="semi">${n}</span> ${st}<br><span class="muted t-12">Where to get it: ${esc(WHERE[n] || 'the provider’s site')}${/ok/.test(st) ? (n === 'Firecrawl' ? ' · Not on Lead yet: it picks the key up at its next job' : ' · On every agent that uses it') : ''}</span>`);

  /* ── Your voice: the wake word ── */
  const baseYV = ST.sec.yourvoice;
  ST.sec.yourvoice = app => baseYV(app) + U.sec('Wake word', `${U.sw(GW.wake, 'r5Wake', '', 'Say “Hey Lead” to start talking', 'Listens on this device only while gtmworks is open. Nothing is sent until the wake word is heard.')}${GW.wake ? `<div class="od-field">${U.sel('ww-a', 'Who answers', GW.agents.map(a => [a.id, a.n]), GW.wakeAgent || 'lead', 'ww.a')}</div>` : ''}`, { icon: 'mic', find: 'Wake word' });
  ST.controls.yourvoice = (ST.controls.yourvoice || []).concat(['Wake word']);
  GW.r4on('ww', (app, key, val) => { GW.wakeAgent = val; app.toast(`“Hey ${GW.agent(val).n.split(' ')[0]}” wakes ${GW.agent(val).n}.`); });
  A.r5Wake = app => { GW.wake = !GW.wake; redraw(app); };

  /* ── The install owner's update banner (Settings and About) ── */
  GW.update = { from: '0.9.4', to: '0.9.5', state: 'ready' };
  const banner = () => (GW.installOwner() && GW.atLeast('admin') && GW.update.state !== 'done' ? `<div class="r5-update" role="status">${icon('download', 16)}<span class="grow">${GW.update.state === 'running' ? `Updating to gtmworks ${GW.update.to}… the Agents keep working; chats reconnect in a minute.` : `gtmworks ${GW.update.to} is ready. What’s new: Agents pages, Numbers and Search.`}</span>${GW.update.state === 'ready' ? `<button class="btn btn-sm btn-solid m-press" data-act="r5Update">Update now</button>` : ''}</div>` : '');
  const baseStDraw = ST.draw;
  ST.draw = app => { baseStDraw(app); const m = GW.host(app).querySelector('.st-main'); if (m && !m.querySelector('.r5-update') && banner()) m.insertAdjacentHTML('afterbegin', banner()); };
  A.r5Update = app => { GW.update.state = 'running'; ST.draw(app); setTimeout(() => { GW.update.state = 'done'; GW.update.from = GW.update.to; if (ST.isOpen(app)) ST.draw(app); app.toast(`Updated to gtmworks ${GW.update.to}.`); }, 1500); };

  /* ── Quick wins: the screen's typed line fits its text ── */
  const baseCard = AG.screenCard;
  AG.screenCard = (app, a, big) => baseCard(app, a, big).replace(/<span class="scr-type">([^<]*)<\/span>/, (m, t) => `<span class="scr-type" style="--tw:${t.length + 1}ch">${t}</span>`);
})();

/* /suggestions: routines Lead suggests from what the team repeats, on every Routines list */
(function () {
  const GW = window.GW, U = GW.u, esc = GW.esc, A = GW.acts;
  GW.SUGGEST = [['Every Monday at 9, summarise last week’s leads', 'You asked Lead for this on the last 3 Mondays.'], ['Watch the competitor’s pricing page every day', 'Ads Analyst checked it by hand 4 times this month.']];
  const baseList = GW.RT.list;
  GW.RT.list = (app, agentId) => baseList(app, agentId) + (GW.atLeast('manager') && GW.SUGGEST.length ? `<p class="field-label">Suggested from your work</p>${GW.SUGGEST.map(([t, why], i) => `<div class="ag-row"><span class="grow"><span>${esc(t)}</span><br><span class="muted t-12">${esc(why)}</span></span><button class="btn btn-sm m-press" data-act="rtSuggest" data-arg="${i}|${agentId || 'lead'}">Add</button><button class="btn btn-sm m-press" data-act="rtSuggestNo" data-arg="${i}">Not now</button></div>`).join('')}` : '');
  A.rtSuggest = (app, el) => { const [i, ag] = el.dataset.arg.split('|'), t = GW.SUGGEST[+i][0], box = { value: t }; GW.SUGGEST.splice(+i, 1); const inp = document.querySelector('[data-rt-say]'); if (inp) { inp.value = t; A.rtSay(app, { dataset: { arg: ag } }); } else GW.r4.redraw(app); };
  A.rtSuggestNo = (app, el) => { const x = GW.SUGGEST.splice(+el.dataset.arg, 1)[0]; GW.r4.redraw(app); app.toast('Hidden. Lead won’t suggest it again.', () => { GW.SUGGEST.splice(+el.dataset.arg, 0, x); GW.r4.redraw(app); }); };
})();
