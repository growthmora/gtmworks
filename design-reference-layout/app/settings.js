/* gtmworks · round 4 · part C: the Settings frame. 21 sections in three groups, each visible only to the Role that
   may open it ("View as"), a read-only note and chip where a Role may only look, "Find a setting" across section names
   and every control, a save guard, and closing back to where it opened. On a phone: the list, then a page with Back. */
(function () {
  const GW = window.GW, A = GW.acts, esc = GW.esc, icon = GW.icon, U = GW.u;
  const ST = GW.st = { sec: {} };
  /* [key, name, group, who may open, who changes, search words] */
  ST.LIST = [
    ['company', 'Company', 'Company', 'writer', 'admin', 'name website description logo AI switch boards create delete outsiders guests details'],
    ['members', 'Members', 'Company', 'viewer', 'manager', 'team role remove invite link deactivate last active boards join requests leave assistants change log'],
    ['knowledge', 'Company knowledge', 'Company', 'writer', 'manager', 'brand voice audience products prices banned claims decisions'],
    ['lines', 'Business lines', 'Company', 'viewer', 'admin', 'line slug tasks'],
    ['addons', 'Add-ons', 'Company', 'admin', 'admin', 'install update remove plan board version delete data'],
    ['planboard', 'Plan board', 'Company', 'writer', 'boardAdmin', 'board preferences export attachments company tools'],
    ['agents', 'Agents', 'Agents and Engine', 'viewer', 'manager', 'agent list main talk new agent'],
    ['learning', 'Learning', 'Agents and Engine', 'writer', 'manager', 'skills learned curator'],
    ['routines', 'Routines', 'Agents and Engine', 'writer', 'manager', 'schedule cron routine run now'],
    ['apps', 'Apps', 'Agents and Engine', 'writer', 'admin', 'connect sign in mcp own tool plugins editor api acp'],
    ['providers', 'Providers', 'Agents and Engine', 'writer', 'admin', 'model account key subscription fallback images videos side jobs sub-agents speech custom endpoint local ollama lm studio limits'],
    ['voice', 'Voice', 'Agents and Engine', 'manager', 'admin', 'transcribe language vocabulary silence live gpt-live'],
    ['keys', 'Tools’ keys', 'Agents and Engine', 'admin', 'admin', 'web search browser images video memory keys backend'],
    ['usage', 'Usage', 'Agents and Engine', 'manager', 'manager', 'tokens cost runs insights tool use activity hours'],
    ['engine', 'Engine logs and system', 'Agents and Engine', 'owner', 'owner', 'logs doctor security audit system stats prompt size hooks training dashboard pairing'],
    ['backups', 'Backups', 'Agents and Engine', 'owner', 'owner', 'backup restore snapshot commands'],
    ['profile', 'Your profile', 'You', 'viewer', 'viewer', 'name username bio photo'],
    ['account', 'Your account', 'You', 'viewer', 'viewer', 'role assistants email notifications password log out delete account note for the agents pair device'],
    ['yourvoice', 'Your voice', 'You', 'writer', 'writer', 'dictation shortcut recording live voice thinking sound'],
    ['appearance', 'Appearance', 'You', 'viewer', 'viewer', 'density compact comfortable colour-blind theme language pets'],
    ['about', 'About', 'You', 'viewer', 'viewer', 'version licenses what’s new third-party']
  ];
  ST.may = need => need === 'owner' ? GW.atLeast('admin') && GW.installOwner() : need === 'boardAdmin' ? GW.can('boardAdmin') : GW.atLeast(need);
  ST.visible = () => ST.LIST.filter(x => ST.may(x[3]) && (x[0] !== 'planboard' || GW.addons.plan.on));
  ST.canChange = key => { const x = ST.LIST.find(y => y[0] === key); return x ? ST.may(x[4]) : false; };
  ST.roNote = key => { const x = ST.LIST.find(y => y[0] === key); return ST.canChange(key) ? '' : `<p class="refused">${icon('lock', 14)}<span>${x[4] === 'admin' || x[4] === 'owner' ? 'Administrators change this.' : x[4] === 'boardAdmin' ? 'Only a board Admin can change these settings.' : x[4] === 'manager' ? 'Administrators and Managers change this.' : 'Contributors and up change this.'} You can read it.</span></p>`; };
  GW.addons = { plan: { on: true, v: '2.4.1', latest: '2.5.0' }, crm: { on: false, v: null, latest: '1.2.0' } };
  ST.isOpen = app => !!(GW.host(app).querySelector('[data-st]'));
  const S = app => (app.mem.st = app.mem.st || { cur: 'company', view: 'page' });

  ST.open = (app, key, ret) => {
    const s = S(app), vis = ST.visible().map(x => x[0]);
    s.refused = null; s.find = ''; s.dirty = false;
    if (key === 'find') { s.find = 'key'; key = s.cur && vis.includes(s.cur) ? s.cur : vis[0]; }
    if (!vis.includes(key)) { const x = ST.LIST.find(y => y[0] === key); s.refused = x ? x[1] : null; key = vis[0]; }
    s.cur = key; s.view = app.phone || app.root.offsetWidth <= 720 ? (s.refused || key ? 'page' : 'nav') : 'page';
    if (ST.isOpen(app)) { ST.draw(app); return; }
    app.openModal('<div class="st-panel" data-st></div>', { cls: 'modal auto-modal st-modal', label: 'Settings', ret: ret || document.activeElement, onEsc: () => ST.back(app) });
    ST.draw(app);
    const f = GW.host(app).querySelector(s.find ? '[data-st-find]' : '.st-main h2'); if (f) f.focus({ preventScroll: true });
  };
  ST.back = app => { const s = S(app); if (s.find) { s.find = ''; ST.draw(app); return true; } if (app.root.offsetWidth <= 720 && s.view === 'page') { s.view = 'nav'; ST.draw(app); return true; } if (s.dirty) { s.guard = true; ST.draw(app); return true; } return false; };

  /* "Find a setting": section names, groups, search words, and every control a section declares */
  const findResults = q => {
    q = q.toLowerCase().trim(); if (!q) return [];
    const out = [];
    ST.visible().forEach(([k, n, g, , , words]) => {
      if ((n + ' ' + g).toLowerCase().includes(q)) out.push([k, n, null]);
      (ST.controls[k] || []).filter(c => c.toLowerCase().includes(q)).forEach(c => out.push([k, n, c]));
      if (!out.some(o => o[0] === k) && words.includes(q)) out.push([k, n, null]);
    });
    if (GW.AGENT_FIND && GW.mayWork) GW.agents.filter(ag => GW.mayWork(ag.id)).forEach(ag => GW.AGENT_FIND.filter(([n]) => n.toLowerCase().includes(q) || (ag.n + ' ' + n).toLowerCase().includes(q)).forEach(([n, tab]) => { if (ag.main || q.length > 2) out.push(['@' + ag.id + '|' + tab, `${ag.n} › ${tab[0].toUpperCase() + tab.slice(1)}`, n]); }));
    return out.slice(0, 40);
  };
  ST.controls = {};

  ST.draw = app => {
    const s = S(app), box = GW.host(app).querySelector('[data-st]'); if (!box) return;
    const vis = ST.visible(), cur = ST.LIST.find(x => x[0] === s.cur), groups = [...new Set(vis.map(x => x[2]))];
    const scroll = box.querySelector('.st-main') ? box.querySelector('.st-main').scrollTop : 0;
    const res = s.find && GW.r4q('stfind') ? findResults(GW.r4q('stfind')) : null;
    box.dataset.view = s.view;
    box.innerHTML = `<div class="pop-head"><span class="pop-title">${icon('gear', 16)} Settings</span>${ST.canChange(s.cur) ? '' : '<span class="tag">Read only</span>'}<button class="btn btn-icon m-press" data-act="stClose" data-close-panel aria-label="Close Settings (Esc)">${icon('x', 0, 'ic-x')}${icon('chevl', 0, 'ic-back')}</button></div>
      <div class="auto-body st-body"><nav class="auto-nav st-nav" aria-label="Settings sections"><label class="sr-only" for="st-find">Find a setting</label><input class="input input-sm" id="st-find" type="search" placeholder="Find a setting" data-q="stfind" data-st-find value="${esc(GW.r4q('stfind'))}">
        ${res ? `<div class="st-results" role="list">${res.length ? res.map(([k, n, c]) => `<button class="ctx-row m-press" role="listitem" data-act="${k[0] === '@' ? 'agOpen' : 'stGo'}" data-arg="${k[0] === '@' ? k.slice(1) : k + '|' + esc(c || '')}"><span class="ctx-lbl">${c ? `${esc(c)} <span class="muted t-12">· ${esc(n)}</span>` : esc(n)}</span></button>`).join('') : `<p class="muted t-12 st-none">No setting matches “${esc(GW.r4q('stfind'))}”.</p>`}</div>`
          : groups.map(g => `<div class="menu-label">${esc(g)}</div>${vis.filter(x => x[2] === g).map(([k, n]) => `<button class="ctx-row m-press" data-act="stGo" data-arg="${k}"${k === s.cur ? ' aria-current="page"' : ''}><span class="ctx-lbl">${esc(n)}</span>${ST.canChange(k) ? '' : `<span class="meta">${icon('lock', 12)}</span>`}</button>`).join('')}`).join('')}</nav>
      <section class="auto-main st-main" aria-labelledby="st-h">
        ${s.guard ? `<div class="ag-confirm" role="alertdialog" aria-label="Unsaved changes"><p>Save or discard your changes first.</p><div class="od-row"><button class="btn btn-solid m-press" data-act="stGuard" data-arg="save">Save</button><button class="btn m-press" data-act="stGuard" data-arg="discard">Discard</button><button class="btn m-press" data-act="stGuard" data-arg="stay">Keep editing</button></div></div>` : ''}
        ${s.refused ? `<p class="refused">${icon('info', 14)}<span>${esc(s.refused)} isn’t open to your Role, so Settings opened this page instead.</span></p>` : ''}
        <div class="od-row st-h"><button class="btn btn-icon m-press st-back" data-act="stNav" aria-label="All settings">${icon('chevl')}</button><h2 class="t-16 semi" id="st-h" tabindex="-1">${esc(cur[1])}</h2></div>
        ${ST.roNote(s.cur)}${(ST.sec[s.cur] || (() => U.empty('Coming up.')))(app)}</section></div>`;
    const m = box.querySelector('.st-main'); if (m && s.keepScroll) m.scrollTop = scroll; s.keepScroll = false;
    if (s.mark) { const t = [...box.querySelectorAll('[data-find]')].find(e => e.dataset.find === s.mark) || [...box.querySelectorAll('.ag-sec h3, .field-label, .mi-label > span:first-child, label')].find(e => e.textContent.trim().toLowerCase().startsWith(s.mark.toLowerCase())); s.mark = null; if (t) { const sec = t.closest('.ag-sec, .od-field, .mi, .ag-row') || t; sec.classList.add('st-hit'); requestAnimationFrame(() => { m.scrollTop = Math.max(0, sec.offsetTop - m.offsetTop - 16); }); setTimeout(() => sec.classList.remove('st-hit'), 1600); } }
    const nav = box.querySelector('.st-nav [aria-current]'); if (nav && app.root.offsetWidth > 720) { const n = box.querySelector('.st-nav'); if (nav.offsetTop < n.scrollTop || nav.offsetTop > n.scrollTop + n.clientHeight - 40) n.scrollTop = nav.offsetTop - 80; }
    if (GW.strip && !app.phone) GW.strip.sync(app);
  };
  ST.redrawKeep = app => { S(app).keepScroll = true; ST.draw(app); };

  Object.assign(A, {
    settings(app, el, e, section) { app.closePop(false); ST.open(app, section ? ({ 'Plan board': 'planboard', Appearance: 'appearance', 'Your account': 'account', Providers: 'providers' }[section] || ST.LIST.find(x => x[1] === section)?.[0] || 'company') : S(app).cur || 'company', el); },
    settingsArg(app, el) { app.closePop(false); const a = el.dataset.arg, x = ST.LIST.find(y => y[1] === a || y[0] === a); ST.open(app, x ? x[0] : 'company', el); },
    stOpen(app, el) { const ret = el.closest('.pop') && app.pop ? app.pop.anchor : el; app.closePop(false); ST.open(app, el.dataset.arg, ret); },
    stGo(app, el) { const s = S(app), [k, mark] = el.dataset.arg.split('|'); if (s.dirty && k !== s.cur) { s.guard = true; s.pending = k; ST.draw(app); return; } s.cur = k; s.view = 'page'; s.refused = null; s.guard = false; s.mark = mark || null; if (s.find) { s.find = ''; GW.r4.q.stfind = ''; } ST.draw(app); const h = GW.host(app).querySelector('#st-h'); if (h && !mark) h.focus({ preventScroll: true }); },
    stNav(app) { S(app).view = 'nav'; ST.draw(app); },
    stClose(app) { if (app.root.offsetWidth <= 720 && S(app).view === 'page') { A.stNav(app); return; } if (S(app).dirty) { S(app).guard = true; ST.draw(app); return; } app.closeModal(); },
    stGuard(app, el) { const s = S(app), v = el.dataset.arg; s.guard = false; if (v === 'stay') { ST.draw(app); return; } if (v === 'save' && ST.save[s.cur]) ST.save[s.cur](app); if (v === 'discard' && ST.discard[s.cur]) ST.discard[s.cur](app); s.dirty = false; if (s.pending) { s.cur = s.pending; s.pending = null; } ST.draw(app); }
  });
  ST.save = {}; ST.discard = {};
  ST.mark = (app, on = true) => { S(app).dirty = on; };

  /* "/" opens Find a setting while Settings is open */
  document.addEventListener('keydown', e => { const app = GW.app; if (!app || !ST.isOpen(app) || e.key !== '/' || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return; e.preventDefault(); S(app).find = 'key'; ST.draw(app); const f = GW.host(app).querySelector('[data-st-find]'); f && f.focus(); });
  document.addEventListener('focusin', e => { const app = GW.app; if (app && e.target.matches && e.target.matches('[data-st-find]') && !S(app).find) S(app).find = 'key'; });
})();
