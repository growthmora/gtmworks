/* gtmworks · round 3 · Power-Ups: the header popover, the directory (Featured, Made by gtmworks, Enabled, Custom,
   11 categories, search, detail pages), each built-in's settings with Disable, and 13 outside services that go
   through gtmworks Connect. Turning one on or off changes the board and the open card at once. */
(function () {
  const GW = window.GW, esc = GW.esc, icon = GW.icon, A = GW.acts, P = GW.pops;
  const PU = (GW.powerUps = {});
  GW.powerups = Object.assign({ fields: true, voting: true, aging: false, calendar: true, map: true, listLimits: true }, GW.powerups || {});
  if (GW.powerups.listLimits === undefined) GW.powerups.listLimits = true;
  GW.boardInfo.hideVotes = GW.boardInfo.hideVotes !== undefined ? GW.boardInfo.hideVotes : true;
  GW.boardInfo.voteWho = GW.boardInfo.voteWho || 'members';
  GW.boardInfo.settings.aging = GW.boardInfo.settings.aging === 'off' ? 'fade' : GW.boardInfo.settings.aging;

  const CATS = ['Analytics and reporting', 'Automation', 'Board utilities', 'Communication and collaboration', 'Developer tools', 'File management', 'HR and operations', 'IT and project management', 'Marketing and social media', 'Product and design', 'Sales and support'];
  PU.CATS = CATS;
  const BUILT = [
    { id: 'fields', n: 'Custom Fields', i: 'field', cat: 'Board utilities', d: 'Add text, numbers, dates, checkboxes and dropdowns to cards.', o: 'Fields show in each card, and the ones marked “on the front” show as badges on the board. Five kinds: Text, Number, Date, Checkbox, Dropdown.', featured: true },
    { id: 'voting', n: 'Voting', i: 'vote', cat: 'Communication and collaboration', d: 'Let people vote on cards, and hide the counts until they do.', o: 'Adds a Votes row and a Vote button to cards, and a vote badge on fronts. Choose who may vote and whether counts stay hidden until you vote.', featured: true },
    { id: 'aging', n: 'Card aging', i: 'clock', cat: 'Board utilities', d: 'Cards nobody touched for a while fade or look worn.', o: 'After a week without activity a card starts to fade (or wear); after four weeks it is faint. Any change brings it back.' },
    { id: 'calendar', n: 'Calendar sync', i: 'calendar', cat: 'IT and project management', d: 'Send due dates to your own calendar app.', o: 'Makes a private, read-only calendar link for this board. Regenerate it to stop the old one.' },
    { id: 'map', n: 'Map', i: 'pinmap', cat: 'Board utilities', d: 'Give cards a place, and search for places.', o: 'Adds Location to cards and a pin badge on fronts. Place search uses the server’s place service when there is one.', featured: true },
    { id: 'listLimits', n: 'List Limits', i: 'gauge', cat: 'IT and project management', d: 'Set the most cards a list should hold.', o: 'A list over its limit shows its count in red. Nothing is blocked; set a limit from the list’s ⋯ menu.' }
  ].map(x => Object.assign(x, { builtIn: true }));
  const OUT = [['gdrive', 'Google Drive', 'File management'], ['slack', 'Slack', 'Communication and collaboration'], ['dropbox', 'Dropbox', 'File management'], ['miro', 'Miro', 'Product and design'], ['figma', 'Figma', 'Product and design'], ['github', 'GitHub', 'Developer tools'], ['zapier', 'Zapier', 'Automation'], ['hubspot', 'HubSpot', 'Sales and support'], ['gcal', 'Google Calendar', 'IT and project management'], ['canva', 'Canva', 'Marketing and social media'], ['buffer', 'Buffer', 'Marketing and social media'], ['bamboo', 'BambooHR', 'HR and operations'], ['gsheets', 'Google Sheets', 'Analytics and reporting']]
    .map(([id, n, cat]) => ({ id, n, cat, i: 'plug', d: `Attach and preview ${n} items on cards. Connects through gtmworks Connect.`, o: `${n} connects once for the whole Company, in gtmworks Settings › Apps. After that, cards here can link to ${n} items and show their previews.`, outside: true, featured: ['slack', 'gdrive', 'canva'].includes(id) }));
  PU.ALL = BUILT.concat(OUT);
  PU.connect = {};
  const on = p => p.builtIn ? !!GW.powerups[p.id] : !!PU.connect[p.id];
  PU.count = () => PU.ALL.filter(on).length;

  /* ── the header popover ── */
  P.powerups = app => {
    const list = PU.ALL.filter(on);
    return { label: 'Power-Ups', align: 'end', cls: 'pop-w-320', html: `<div class="pop-head"><span class="pop-title">Power-Ups</span><span class="muted t-12">${list.length} on</span></div><div class="pop-body">
      ${list.length ? list.map(p => `<div class="panel-row"><span class="pu-ico" aria-hidden="true">${icon(p.i)}</span><span class="grow">${esc(p.n)}${p.outside ? ` <span class="tag">${PU.connect[p.id] === 'waiting' ? 'Waiting for sign-in' : 'Connected'}</span>` : ''}</span><button class="btn btn-icon btn-sm m-press" data-act="puOpen" data-arg="settings|${p.id}" aria-label="${esc(p.n)} settings">${icon('gear', 14)}</button></div>`).join('')
        : `<div class="au-empty" style="text-align:center"><span class="pu-empty" aria-hidden="true">${icon('plug', 28)}</span><p>No Power-Ups on this board yet. They add fields, votes, maps and apps to cards.</p></div>`}
      <div class="menu-sep"></div>${GW.mi({ n: 'Add Power-Ups', i: 'plus', act: 'puOpen', arg: 'featured' })}</div>` };
  };

  /* ── the directory, in a dialog with its own side menu ── */
  PU.isOpen = app => !!(GW.host(app).querySelector('.pu-panel'));
  PU.directory = (app, page, ret) => {
    app.closePop(false);
    const pg = page === 'detail' ? 'detail|voting' : page === 'settings' ? 'settings|voting' : page === 'header' ? null : page || 'featured';
    if (page === 'header') { const a = app.root.querySelector('[data-act="pop"][data-arg="powerups"]'); if (a) app.openPop('powerups', a); if (!app.phone && GW.strip) GW.strip.sync(app); return; }
    app.mem.pu = { page: pg, q: '', confirm: null };
    app.openModal('<div class="pu-panel" data-pu></div>', { cls: 'modal auto-modal', label: 'Power-Ups', ret: ret || document.activeElement, onEsc: () => { const s = app.mem.pu; if (s && /^(detail|settings)\|/.test(s.page)) { s.page = s.back || 'featured'; PU.draw(app); return true; } return false; }, onClose: () => { if (!app.phone && GW.strip) setTimeout(() => GW.strip.sync(app), 0); } });
    PU.draw(app);
    if (!app.phone && GW.strip) GW.strip.sync(app);
  };
  const tile = p => `<article class="pu-tile"><div class="od-row"><span class="pu-ico" aria-hidden="true">${icon(p.i)}</span><span class="grow"><span class="semi">${esc(p.n)}</span><span class="muted t-11 pu-by">${p.builtIn ? 'Made by gtmworks' : 'Through gtmworks Connect'}</span></span>${on(p) ? '<span class="tag tag-ok">On</span>' : ''}</div>
      <p class="t-12 ink2">${esc(p.d)}</p>
      <div class="od-row"><button class="btn btn-sm m-press" data-act="puOpen" data-arg="detail|${p.id}">Details</button><span class="grow"></span>${GW.can('powerups') ? (on(p) ? `<button class="btn btn-sm m-press" data-act="puToggleBoard" data-arg="${p.id}">Remove</button>` : `<button class="btn btn-sm btn-fill m-press" data-act="puToggleBoard" data-arg="${p.id}">Add</button>`) : ''}</div></article>`;
  PU.draw = app => {
    const box = GW.host(app).querySelector('[data-pu]'); if (!box) return;
    const s = app.mem.pu, ae = document.activeElement, key = ae && ae.dataset ? (ae.dataset.act || '') + '|' + (ae.dataset.arg || '') : '';
    const nav = [['featured', 'Featured'], ['gtmworks', 'Made by gtmworks'], ['enabled', `Enabled · ${PU.count()}`], ['custom', 'Custom']];
    let main = '';
    const [pg, id] = (s.page || 'featured').split('|');
    const q = s.q.trim().toLowerCase(), match = p => !q || (p.n + ' ' + p.d + ' ' + p.cat).toLowerCase().includes(q);
    const grid = (items, empty) => items.length ? `<div class="pu-grid">${items.map(tile).join('')}</div>` : `<div class="au-empty"><p>${empty}</p></div>`;
    const ro = GW.can('powerups') ? '' : `<p class="refused" role="note">${icon('lock')}<span>${GW.refusal('powerups')}</span></p>`;
    if (q && pg !== 'detail' && pg !== 'settings') main = `<h2 class="t-16 semi" tabindex="-1">Results for “${esc(s.q)}”</h2>${grid(PU.ALL.filter(match), `No Power-Up matches “${esc(s.q)}”. Try “files”, “vote” or “Slack”.`)}`;
    else if (pg === 'featured') main = `<h2 class="t-16 semi" tabindex="-1">Featured</h2>${ro}${grid(PU.ALL.filter(p => p.featured), '')}`;
    else if (pg === 'gtmworks') main = `<h2 class="t-16 semi" tabindex="-1">Made by gtmworks</h2><p class="ink2">Built in. Nothing leaves your server.</p>${ro}${grid(BUILT, '')}`;
    else if (pg === 'enabled') main = `<h2 class="t-16 semi" tabindex="-1">Enabled on this board</h2>${ro}${grid(PU.ALL.filter(on), 'Nothing is on yet. Start with Featured.')}`;
    else if (pg === 'custom') main = GW.r10PuCustom ? GW.r10PuCustom() : '';
    else if (pg === 'cat') main = `<h2 class="t-16 semi" tabindex="-1">${esc(id)}</h2>${grid(PU.ALL.filter(p => p.cat === id), `No Power-Up in ${esc(id)} yet.`)}`;
    else if (pg === 'detail') { const p = PU.ALL.find(x => x.id === id); main = `<div class="au-head"><button class="btn btn-icon m-press" data-act="puBack" aria-label="Back">${icon('back')}</button><span class="pu-ico lg" aria-hidden="true">${icon(p.i, 20)}</span><h2 class="t-16 semi" tabindex="-1">${esc(p.n)}</h2>${on(p) ? '<span class="tag tag-ok">On</span>' : ''}</div>
        <p class="muted t-12">${esc(p.cat)} · ${p.builtIn ? 'Made by gtmworks' : 'Through gtmworks Connect'}</p><h3 class="semi">Overview</h3><p class="ink2 pu-overview">${esc(p.o)}</p>${GW.puPreview ? GW.puPreview(p) : ''}${ro}
        <div class="od-row">${GW.can('powerups') ? (on(p) ? `<button class="btn btn-fill m-press" data-act="puToggleBoard" data-arg="${p.id}">Remove from this board</button>${p.builtIn ? `<button class="btn m-press" data-act="puOpen" data-arg="settings|${p.id}">Settings</button>` : ''}` : `<button class="btn btn-solid m-press" data-act="puToggleBoard" data-arg="${p.id}">Add to this board</button>`) : ''}</div>`; }
    else if (pg === 'settings') main = settings(app, id);
    box.innerHTML = `<div class="pop-head"><span class="pop-title">${icon('plug', 16)} Power-Ups · ${esc(GW.boardInfo.name)}</span><button class="btn btn-icon m-press" data-act="closeModal" data-close-panel aria-label="Close Power-Ups (Esc)">${icon('x', 0, 'ic-x')}${icon('chevl', 0, 'ic-back')}</button></div>
      <div class="auto-body"><nav class="auto-nav" aria-label="Power-Ups sections"><label class="sr-only" for="pu-q">Search Power-Ups</label><input class="input" id="pu-q" type="search" placeholder="Search Power-Ups" value="${esc(s.q)}" data-pu-q>
        ${nav.map(([k, n]) => `<button class="ctx-row m-press" data-act="puPage" data-arg="${k}"${pg === k && !q ? ' aria-current="page"' : ''}><span class="ctx-lbl">${n}</span></button>`).join('')}
        <div class="menu-label">Categories</div>${CATS.map(c => `<button class="ctx-row m-press" data-act="puPage" data-arg="cat|${c}"${pg === 'cat' && id === c && !q ? ' aria-current="page"' : ''}><span class="ctx-lbl">${c}</span></button>`).join('')}</nav>
      <section class="auto-main">${main}</section></div>`;
    const i = box.querySelector('[data-pu-q]'); i.addEventListener('input', () => { s.q = i.value; const p0 = i.selectionStart; PU.draw(app); const j = box.querySelector('[data-pu-q]'); j.focus({ preventScroll: true }); j.setSelectionRange(p0, p0); });
    box.querySelectorAll('[data-pu-set]').forEach(sel => sel.addEventListener('change', () => { const [k, v] = [sel.dataset.puSet, sel.value]; if (k === 'search') GW.mapCfg.search = v; PU.draw(app); app.toast('Setting saved.'); }));
    const again = key && [...box.querySelectorAll('[data-act]')].find(x => (x.dataset.act || '') + '|' + (x.dataset.arg || '') === key);
    if (again) again.focus({ preventScroll: true }); else if (!box.contains(document.activeElement)) (box.querySelector('.auto-main h2') || box).focus({ preventScroll: true });
  };
  function settings(app, id) {
    const p = PU.ALL.find(x => x.id === id), dis = !GW.can('powerups');
    const radio = (k, v, n, cur, sub) => `<button class="mi${sub ? ' mi-tall' : ''} m-press" role="menuitemradio" aria-checked="${cur === v}" data-act="puSet" data-arg="${k}|${v}" ${dis ? 'disabled' : ''}><span class="mi-label${sub ? ' mi-two' : ''}">${sub ? `<span>${n}</span><span class="sub">${sub}</span>` : n}</span>${cur === v ? icon('check', 14) : ''}</button>`;
    const body = {
      aging: () => `<div class="menu-label">How old cards look</div>${radio('aging', 'fade', 'Fade', GW.boardInfo.settings.aging, 'Old cards grow see-through.')}${radio('aging', 'wear', 'Wear', GW.boardInfo.settings.aging, 'Old cards get a dashed, worn edge.')}<p class="muted t-12">Cards fade after 1, 2 and 4 weeks without activity.</p>`,
      voting: () => `<div class="menu-label">Who may vote</div>${radio('voteWho', 'members', 'Board members', GW.boardInfo.voteWho)}${radio('voteWho', 'company', 'Members of the Company', GW.boardInfo.voteWho, 'Also people who only observe this board.')}<div class="menu-sep"></div><button class="mi m-press" role="menuitemcheckbox" aria-checked="${!!GW.boardInfo.hideVotes}" data-act="puHideVotes" ${dis ? 'disabled' : ''}><span class="mi-label mi-two"><span>Hide vote counts until you vote</span><span class="sub">Nobody sees the count, or who voted, before voting.</span></span><span class="switch" aria-hidden="true"></span></button>`,
      listLimits: () => `<p class="ink2">Set a limit from each list’s ⋯ › Set card limit. A list over its limit shows its count in red; nothing is blocked.</p><p class="muted t-12">Lists with a limit now: ${GW.lists.filter(l => l.limit).map(l => `${esc(l.n)} (${l.limit})`).join(', ') || 'none'}.</p>`,
      fields: () => `<p class="ink2">${GW.boardFields.length} fields on this board.</p><button class="btn btn-fill m-press" data-act="puGoFields" style="align-self:flex-start">Open Custom Fields</button>`,
      calendar: () => `<p class="ink2">${GW.boardInfo.calendarLink ? 'A calendar link is on.' : 'No calendar link yet.'}</p><button class="btn btn-fill m-press" data-act="puGoCalendar" style="align-self:flex-start">${GW.boardInfo.calendarLink ? 'Open the calendar link' : 'Make a calendar link'}</button>`,
      map: () => `<label class="field-label" for="pu-map">Place search</label><select class="input" id="pu-map" data-pu-set="search" ${dis ? 'disabled' : ''}><option value="builtin"${GW.mapCfg.search !== 'none' ? ' selected' : ''}>The server’s place search</option><option value="none"${GW.mapCfg.search === 'none' ? ' selected' : ''}>None on this server (press the map instead)</option></select><p class="muted t-12">Without place search, people pick a place by pressing the map.</p>`
    }[id];
    return `<div class="au-head"><button class="btn btn-icon m-press" data-act="puBack" aria-label="Back">${icon('back')}</button><span class="pu-ico lg" aria-hidden="true">${icon(p.i, 20)}</span><h2 class="t-16 semi" tabindex="-1">${esc(p.n)} settings</h2></div>
      ${dis ? `<p class="refused" role="note">${icon('lock')}<span>${GW.refusal('powerups')}</span></p>` : ''}
      ${!on(p) ? `<div class="pu-off"><p class="refused">${icon('info')}<span>${esc(p.n)} is off on this board.</span></p>${dis ? '' : `<button class="btn btn-fill m-press" data-act="puToggleBoard" data-arg="${p.id}">Turn it on</button>`}</div>` : `<div class="pu-settings">${body ? body() : ''}</div>${dis ? '' : `<div class="menu-sep"></div><button class="btn btn-danger m-press" data-act="puToggleBoard" data-arg="${p.id}" style="align-self:flex-start">Disable Power-Up</button>`}`}`;
  }

  /* what turning one on or off does to the board and the open card, right away */
  PU.apply = app => {
    app.update('head', 'body');
    if (GW.phoneApp && GW.phoneApp.root.isConnected) GW.phoneApp.render();
  };
  Object.assign(A, {
    puOpen(app, el) { const [pg, id] = el.dataset.arg.split('|'); const anchor = app.pop && app.pop.anchor; app.closePop(false); if (!PU.isOpen(app)) PU.directory(app, null, anchor); app.mem.pu.back = app.mem.pu.page && !/^(detail|settings)/.test(app.mem.pu.page) ? app.mem.pu.page : 'featured'; app.mem.pu.page = id ? `${pg}|${id}` : pg; app.mem.pu.q = ''; PU.draw(app); },
    puPage(app, el) { app.mem.pu.page = el.dataset.arg; app.mem.pu.q = ''; PU.draw(app); },
    puBack(app) { app.mem.pu.page = app.mem.pu.back || 'featured'; PU.draw(app); },
    puToggleBoard(app, el) {
      if (!GW.can('powerups')) { app.toast(GW.refusal('powerups')); return; }
      const p = PU.ALL.find(x => x.id === el.dataset.arg), was = on(p);
      if (p.builtIn) GW.powerups[p.id] = !was;
      else if (was) delete PU.connect[p.id];
      else { PU.connect[p.id] = 'waiting'; }
      PU.apply(app); if (PU.isOpen(app)) PU.draw(app);
      app.toast(p.outside && !was ? `${p.n} is on, waiting for an Administrator to sign in to it in gtmworks Settings › Apps.` : `${p.n} ${was ? 'removed' : 'added'}.${p.id === 'map' ? (was ? ' Location is hidden on cards.' : ' Cards show Location.') : p.id === 'voting' ? (was ? ' Votes are hidden.' : ' Cards show Votes.') : p.id === 'aging' ? (was ? ' Cards stop fading.' : ' Old cards fade.') : p.id === 'listLimits' ? (was ? ' Lists stop showing limits.' : ' Lists show their limits.') : ''}`, () => { if (p.builtIn) GW.powerups[p.id] = was; else if (was) PU.connect[p.id] = 'waiting'; else delete PU.connect[p.id]; PU.apply(app); if (PU.isOpen(app)) PU.draw(app); });
    },
    puSet(app, el) { const [k, v] = el.dataset.arg.split('|'); if (k === 'aging') GW.boardInfo.settings.aging = v; else GW.boardInfo[k] = v; PU.apply(app); PU.draw(app); app.toast('Setting saved.'); },
    puHideVotes(app) { GW.boardInfo.hideVotes = !GW.boardInfo.hideVotes; PU.apply(app); PU.draw(app); app.toast(GW.boardInfo.hideVotes ? 'Vote counts stay hidden until you vote.' : 'Vote counts show to everyone.'); },
    puGoFields(app) { app.closeModal(false); A.openBoardPanel(app, { dataset: { arg: 'fields' } }); },
    puGoCalendar(app) { app.closeModal(false); A.openBoardPanel(app, { dataset: { arg: 'calendar' } }); },
    openPowerUps(app, el) { PU.directory(app, el.dataset.arg || 'featured', el.closest('.pop') && app.pop ? app.pop.anchor : el); }
  });
})();
