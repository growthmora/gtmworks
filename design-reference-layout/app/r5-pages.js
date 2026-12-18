/* gtmworks · round 5 · part B: one container per idea.
   PAGE: a place you go to and stay, with its own address and side menu (Agents, Settings, Automation, Power-Ups,
   Numbers, Activity log, Conversations, Files, Search, Home, My cards).
   SIDE PANEL: one object's details while its list stays in view (the card, the task, Lead's dock).
   POPOVER: choices anchored to the control that opened them (board ⋯ and list ⋯ panels, filters, pickers, the bell).
   DIALOG: one short task that blocks until it is done, sized to its content (confirm, create a board, the look
   window, the screen viewer, import, keyboard shortcuts).
   Settings, Automation and Power-Ups were wide dialogs; here they become pages that reuse the same panels. */
(function () {
  const GW = window.GW, A = GW.acts, S = GW.screens, esc = GW.esc, icon = GW.icon;
  const AU = GW.automation, PU = GW.powerUps, ST = GW.st;
  GW.host = app => (app.modal && app.modal.wrap) || app.root;

  /* open a panel as a page: navigate first, then let the panel's own opener fill the page (its openModal is skipped) */
  const asPage = (route, opener) => function (app, ...args) {
    const from = app.s.route === route ? app.mem.pageFrom : { route: app.s.route, agent: app.s.agent };
    if (app.s.route !== route) { app.go(route, {}, `#/${route}`); }
    app.mem.pageFrom = from && from.route !== route ? from : { route: 'plan' };
    const om = app.openModal; app.openModal = () => {}; try { opener(app, ...args); } finally { app.openModal = om; }
    if (!app.phone && GW.strip) GW.strip.sync(app);
  };
  const back = app => { const f = app.mem.pageFrom || { route: 'plan' }; app.go(f.route, f.agent ? { agent: f.agent } : {}); };
  A.pageBack = app => back(app);

  const baseAU = AU.open, basePU = PU.directory, baseST = ST.open;
  AU.open = asPage('automation', baseAU);
  PU.directory = asPage('powerups', basePU);
  ST.open = asPage('settings', (app, key, ret) => baseST(app, key, ret));
  AU.isOpen = app => app.s.route === 'automation';
  PU.isOpen = app => app.s.route === 'powerups';
  ST.isOpen = app => app.s.route === 'settings';

  const fromLabel = app => { const f = app.mem.pageFrom || {}; return f.route === 'agents' ? 'Agents' : f.route === 'chats' ? 'Chats' : f.route === 'kanban' ? 'Kanban' : f.route === 'plan' || !f.route ? GW.boardInfo.name : (S[f.route] || {}).title || 'Back'; };
  const head = (title, ic, extra = '') => app => `<div class="ph-left"><button class="btn btn-icon m-press" data-act="pageBack" aria-label="Back to ${esc(fromLabel(app))}" title="Back to ${esc(fromLabel(app))}">${icon('chevl')}</button>${icon(ic, 16)}<h1 class="ph-title">${title(app)}</h1>${extra ? extra(app) : ''}</div>`;
  S.automation = { title: 'Automation', noPanel: true, mtitle: () => 'Automation',
    head: head(() => `Automation <span class="muted">· ${esc(GW.boardInfo.name)}</span>`, 'bolt', () => (GW.can('automation') ? '' : '<span class="tag">View only</span>')),
    body: () => '<div class="auto-panel is-page" data-auto></div>',
    after(app) { const b = app.root.querySelector('[data-auto]'); if (b && !b.children.length && app.mem.au) AU.draw(app); } };
  S.powerups = { title: 'Power-Ups', noPanel: true, mtitle: () => 'Power-Ups',
    head: head(() => `Power-Ups <span class="muted">· ${esc(GW.boardInfo.name)}</span>`, 'plug'),
    body: () => '<div class="pu-panel is-page" data-pu></div>',
    after(app) { const b = app.root.querySelector('[data-pu]'); if (b && !b.children.length && app.mem.pu) PU.draw(app); } };
  S.settings = { title: 'Settings', noPanel: true, mtitle: () => 'Settings',
    head: app => `<div class="ph-left"><button class="btn btn-icon m-press st-pageback" data-act="stBackNav" aria-label="Back">${icon('chevl')}</button>${icon('gear', 16)}<h1 class="ph-title">Settings</h1>${app.mem.st && !ST.canChange(app.mem.st.cur) ? '<span class="tag">Read only</span>' : ''}</div>`,
    body: () => '<div class="st-panel is-page" data-st></div>',
    after(app) { const b = app.root.querySelector('[data-st]'); if (b && !b.children.length && app.mem.st) ST.draw(app); } };
  /* the phone shows the section list, then a section; Back steps up, then leaves Settings */
  A.stBackNav = app => { const s = app.mem.st || {}; if (app.root.offsetWidth <= 720 && s.view === 'page') { s.view = 'nav'; ST.draw(app); return; } if (s.dirty) { s.guard = true; ST.draw(app); return; } GW.r4.q.stfind = ''; back(app); };
  A.stClose = A.stBackNav;
  const baseDraw = ST.draw;
  ST.draw = app => { baseDraw(app); app.update && app.root.querySelector('[data-region="head"]') && (app.root.querySelector('[data-region="head"]').innerHTML = S.settings.head(app)); };

  /* Esc on these pages steps back inside them (editor → list, detail → directory, section → list); it never leaves the page */
  const P = GW.App.prototype, baseEsc = P.escape;
  P.escape = function () {
    if (baseEsc.call(this)) return true;
    const r = this.s.route;
    if (r === 'automation') return AU.back(this);
    if (r === 'powerups') { const s = this.mem.pu; if (s && /^(detail|settings)\|/.test(s.page)) { s.page = s.back || 'featured'; PU.draw(this); return true; } return false; }
    if (r === 'settings') { const s = this.mem.st || {}; if (GW.r4.q.stfind) { GW.r4.q.stfind = ''; s.find = ''; ST.draw(this); return true; } if (this.root.offsetWidth <= 720 && s.view === 'page') { s.view = 'nav'; ST.draw(this); return true; } return false; }
    return false;
  };
  /* leaving Settings clears "Find a setting" */
  const baseGo = P.go;
  P.go = function (route, ...rest) { if (this.s.route === 'settings' && route !== 'settings') { GW.r4.q.stfind = ''; if (this.mem.st) this.mem.st.find = ''; } return baseGo.call(this, route, ...rest); };

  GW.cbLink = () => `<button class="mi m-press" data-act="stOpen" data-arg="appearance"><span class="mi-label mi-two"><span>Colour-blind friendly mode: ${GW.boardInfo.colourBlind ? 'on' : 'off'}</span><span class="sub">Yours, for every board. Change it in Settings › Appearance.</span></span>${icon('chevr', 14)}</button>`;
  /* one home per setting: an Agent's model lives on its page; Providers › Each agent links there */
  GW.oneHome = { model: id => `<div class="ag-row"><span class="grow"><span class="field-label">Model</span><br>${esc(GW.agent(id).model)}</span><button class="btn btn-sm m-press" data-act="agOpen" data-arg="${id}|settings">Change on ${esc(GW.agent(id).n)}’s page</button></div>` };
})();
