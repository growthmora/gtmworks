/* gtmworks · round 2 · the board's ⋯ menu and every panel, the list ⋯ menu and its panels,
   Create from template, the member card, the watching eye. Automation and Power-Ups are round 3. */
(function () {
  const GW = window.GW, esc = GW.esc, icon = GW.icon, mi = GW.mi, A = GW.acts, P = GW.pops, H = GW.h;
  const BI = GW.boardInfo;
  const back = H.back, head = H.head;
  const close = `<button class="btn btn-icon btn-sm m-press" data-act="closePopBtn" aria-label="Close">${icon('x')}</button>`;
  const panelHead = t => `<div class="pop-head"><button class="btn btn-icon btn-sm m-press" data-act="popBack" data-back aria-label="Back">${icon('chevl')}</button><span class="pop-title">${esc(t)}</span>${close}</div>`;
  const sw = (on, act, arg, label, sub, dis) => `<button class="mi${sub ? ' mi-tall' : ''} m-press" role="menuitemcheckbox" aria-checked="${!!on}" data-act="${act}" data-arg="${esc(arg)}"${dis ? ' disabled' : ''}><span class="mi-label${sub ? ' mi-two' : ''}">${sub ? `<span>${label}</span><span class="sub" style="white-space:normal">${sub}</span>` : label}</span><span class="switch" aria-hidden="true"></span></button>`;
  const radio = (on, act, arg, label, sub) => `<button class="mi${sub ? ' mi-tall' : ''} m-press" role="menuitemradio" aria-checked="${!!on}" data-act="${act}" data-arg="${esc(arg)}"><span class="mi-label${sub ? ' mi-two' : ''}">${sub ? `<span>${label}</span><span class="sub" style="white-space:normal">${sub}</span>` : label}</span>${on ? icon('check', 14) : ''}</button>`;
  const BG = { colours: GW.hues.map(h => ({ id: h, n: h[0].toUpperCase() + h.slice(1), css: `color-mix(in oklab, var(--lb-${h}-1) 70%, var(--bg-sunken))` })), gradients: [
    { id: 'dawn', n: 'Dawn', css: 'linear-gradient(135deg, color-mix(in oklab, var(--lb-pink-1) 70%, #131313), color-mix(in oklab, var(--lb-purple-1) 70%, #131313))' },
    { id: 'ocean', n: 'Ocean', css: 'linear-gradient(135deg, color-mix(in oklab, var(--lb-blue-1) 70%, #131313), color-mix(in oklab, var(--lb-sky-1) 70%, #131313))' },
    { id: 'meadow', n: 'Meadow', css: 'linear-gradient(135deg, color-mix(in oklab, var(--lb-green-1) 70%, #131313), color-mix(in oklab, var(--lb-lime-1) 70%, #131313))' },
    { id: 'dusk', n: 'Dusk', css: 'linear-gradient(135deg, color-mix(in oklab, var(--lb-purple-1) 70%, #131313), color-mix(in oklab, var(--lb-black-1) 70%, #131313))' }] };
  GW.boardBg = () => { const b = BI.background; if (b.kind === 'colour') return (BG.colours.find(x => x.id === b.id) || {}).css; if (b.kind === 'gradient') return (BG.gradients.find(x => x.id === b.id) || {}).css; if (b.kind === 'image') return `center / cover no-repeat url("${b.src}")`; return ''; };

  /* ═════ the board ⋯ menu, grouped as PLAN-BOARD-OPTIONS §2 ═════ */
  const MENU = [
    [['share', 'Share', 'share']],
    [['about', 'About this board', 'info'], ['visibility', 'Visibility', 'lock'], ['export', 'Print and export', 'upload'], ['star', 'Starred', 'star', 'toggle']],
    [['settings', 'Settings', 'sliders'], ['background', 'Change background', 'image'], ['fields', 'Custom Fields', 'field']],
    [['automation', 'Automation', 'bolt'], ['powerups', 'Power-Ups', 'plug'], ['labels', 'Labels', 'tag'], ['stickers', 'Stickers', 'smile'], ['template', 'Make template', 'template'], ['calendar', 'Sync to personal calendar', 'calendar'], ['collections', 'Collections', 'folder']],
    [['activity', 'Activity', 'history'], ['archived', 'Archived items', 'archive']],
    [['watch', 'Watch', 'eye', 'toggle'], ['copy', 'Copy board', 'copy'], ['email', 'Email-to-board', 'mail'], ['close', 'Close board', 'x-circle']],
    [['abuse', 'Report abuse', 'flag']]
  ];
  const hint = k => ({ about: BI.desc ? BI.desc.slice(0, 40) + (BI.desc.length > 40 ? '…' : '') : 'Add a description', visibility: BI.vis, archived: String(GW.archive.cards.length + GW.archive.lists.length), fields: String(GW.boardFields.length), labels: String(GW.labels.length), automation: `${(GW.automation ? GW.automation.data.rules.filter(r => r.on && !r.stopped).length : 0)} on`, powerups: `${GW.powerUps ? GW.powerUps.count() : 0} on`, template: BI.template ? 'On' : '', collections: String(BI.collections.length) }[k] || '');

  P.boardMenu = (app, a, arg) => {
    const level = arg && arg.level;
    if (level && PANEL[level]) {
      const spec = Object.assign({ cls: 'pop-w-354', align: 'end', role: 'dialog', label: level }, PANEL[level](app, arg));
      /* Admin-only panels stay readable for everyone else, with the reason at the top and the controls off */
      if (['settings', 'visibility', 'background', 'fields', 'fieldEdit', 'template', 'collections', 'close', 'deleteBoard'].includes(level) && !GW.can('boardAdmin')) {
        spec.cls += ' is-readonly';
        spec.html = spec.html.replace(/(<\/div>)/, `$1<p class="refused" role="note">${icon('lock')}<span>Only a board Admin can change these settings.</span></p>`);
      }
      return spec;
    }
    return { label: 'Board menu', cls: 'pop-w-354', align: 'end', html: `<div class="pop-head"><span class="pop-title">${esc(BI.name)}</span><span class="kbd">]</span>${close}</div><div class="pop-body">${MENU.map((g, gi) => (gi ? '<div class="menu-sep" role="separator"></div>' : '') + g.map(([k, n, i, t]) => t ? `<button class="mi m-press" role="menuitemcheckbox" aria-checked="${k === 'star' ? !app.mem.unstar : BI.watch}" data-act="bmToggle" data-arg="${k}">${icon(i)}<span class="mi-label">${n}</span><span class="switch" aria-hidden="true"></span></button>`
      : mi({ n: k === 'close' && BI.closed ? 'Reopen board' : k === 'template' && BI.template ? 'Convert to board' : n, i, hint: hint(k), sub: !(k === 'close' && BI.closed), act: k === 'share' ? 'bmShare' : k === 'close' && BI.closed ? 'bmReopen' : k === 'automation' ? 'openAutomation' : k === 'powerups' ? 'openPowerUps' : 'popLevel', arg: k === 'automation' ? 'rules' : k === 'powerups' ? 'enabled' : k }) + (k === 'close' && BI.closed ? mi({ n: 'Delete board', i: 'trash', danger: true, sub: true, act: 'popLevel', arg: 'deleteBoard' }) : '')).join('')).join('')}</div>` };
  };

  const PANEL = {
    about: app => ({ label: 'About this board', html: `${panelHead('About this board')}<div class="pop-pad">
      <div class="od-field"><span class="field-label">Made by</span><span class="od-row">${GW.av(BI.made.by)}<span>${GW.people[BI.made.by].n} on ${esc(BI.made.on)}</span></span></div>
      <div class="od-field"><span class="field-label">Board admins</span>${BI.members.filter(m => m.role === 'Admin').map(m => `<span class="od-row">${GW.av(m.id)}<span>${GW.people[m.id].n}</span></span>`).join('')}</div>
      <p class="ink2">Your role on this board: <span class="semi">${GW.roles[GW.role].board}</span></p>
      ${GW.can('boardAdmin') ? `<div class="od-field"><label class="field-label" for="bm-desc">Description</label><textarea class="textarea" id="bm-desc" dir="auto" placeholder="Add a description to your board" data-bm-desc>${esc(BI.desc)}</textarea></div>
      <button class="btn btn-solid m-press" data-act="bmDescSave" style="align-self:flex-start">Save</button>` : `<div class="od-field"><span class="field-label">Description</span>${BI.desc ? `<p dir="auto">${esc(BI.desc)}</p>` : '<p class="muted">No description yet.</p>'}</div>`}</div>` }),
    visibility: () => ({ label: 'Visibility', html: `${panelHead('Visibility')}<div class="pop-body">${[['Private', 'Only board members see and change it.', 'lock'], ['Company', 'Everyone at RS Learning sees it. Board members change it.', 'share'], ['Public', 'Anyone with the link sees it. Search engines don’t list it.', 'ext']].map(([n, d2]) => radio(BI.vis === n, 'bmVis', n, n, d2)).join('')}<p class="muted t-12" style="padding:4px 8px">Only board Admins change visibility. There is no “Organization” level: nothing in gtmworks sits above a Company, so Company is the widest inside level.</p></div>` }),
    export: app => ({ label: 'Print and export', html: `${panelHead('Print and export')}<div class="pop-pad">
      <div class="od-field"><label class="field-label" for="bm-link">Link to this board</label><div class="od-row"><input class="input" id="bm-link" readonly value="https://gtmworks.app/b/content-calendar"><button class="btn btn-fill btn-lg m-press" data-act="copyText" data-arg="https://gtmworks.app/b/content-calendar">Copy</button></div></div>
      ${mi({ n: 'Print…', i: 'upload', act: 'printCard' })}${mi({ n: 'Export as CSV', i: 'table', hint: 'Every card', act: 'bmExport', arg: 'csv' })}${mi({ n: 'Export as JSON', i: 'copy', act: 'bmExport', arg: 'json' })}
      <button class="btn m-press" data-act="bmQr" style="align-self:flex-start">${app.mem.bmQr ? 'Hide QR code' : 'Show QR code'}</button>
      ${app.mem.bmQr ? `<div class="qr-box">${GW.qrSvg('https://gtmworks.app/b/content-calendar')}<span class="muted t-11">This board is ${BI.vis === 'Public' ? 'public: anyone who scans it can open it' : 'not public: only people who can already see it can open it'}.</span></div><button class="btn btn-sm m-press" data-act="qrDownload" data-arg="https://gtmworks.app/b/content-calendar|content-calendar-qr.svg" style="align-self:flex-start">Download</button>` : ''}</div>`, onClose: a2 => { a2.mem.bmQr = false; } }),
    settings: () => ({ label: 'Settings', html: `${panelHead('Settings')}<div class="pop-body">
      <div class="menu-label">Who can comment</div>${[['nobody', 'Nobody'], ['members', 'Board members'], ['observers', 'Board members and observers'], ['company', 'Every Member of the Company'], ['anyone', 'Anyone signed in who can see the board']].map(([v, n]) => radio(BI.settings.comment === v, 'bmSet', 'comment|' + v, n)).join('')}
      <div class="menu-label">Who can add and remove members</div>${[['admins', 'Admins only'], ['all', 'Admins and members']].map(([v, n]) => radio(BI.settings.addMembers === v, 'bmSet', 'addMembers|' + v, n)).join('')}
      <div class="menu-sep"></div>${sw(BI.settings.companyEditing, 'bmSwitch', 'companyEditing', 'Company editing', 'Any Member of RS Learning can edit and join this board.')}
      <div class="menu-label">Cards and lists</div>${sw(BI.settings.showComplete, 'bmSwitch', 'showComplete', 'Show complete status on card fronts')}${sw(BI.settings.covers, 'bmSwitch', 'covers', 'Card covers')}${sw(BI.settings.counts, 'bmSwitch', 'counts', 'Card counts on lists')}
      <div class="menu-label">Card aging</div>${GW.powerups.aging ? [['fade', 'Fade'], ['wear', 'Wear']].map(([v, n]) => radio(BI.settings.aging === v, 'bmSet', 'aging|' + v, n)).join('') : '<p class="muted t-12" style="padding:4px 8px">Turn on the Card aging Power-Up to choose Fade or Wear.</p>'}</div>` }),
    background: app => ({ label: 'Change background', html: `${panelHead('Change background')}<div class="pop-pad">
      <div class="bm-tile"><button class="btn btn-fill m-press" data-act="bmPhotos" style="height:56px">${icon('image')}Photos</button><button class="btn btn-fill m-press" data-act="bmUpload" style="height:56px">${icon('upload')}Upload an image</button></div>
      ${app.mem.bmPhotos && GW.photoBlock ? GW.photoBlock(app, 'bg') : ''}
      <div class="field-label">Colours</div><div class="swatches">${BG.colours.map(c => `<button class="bg-swatch m-press" style="--c:${c.css}" data-act="bmBg" data-arg="colour|${c.id}" aria-pressed="${BI.background.kind === 'colour' && BI.background.id === c.id}" aria-label="${c.n}"></button>`).join('')}</div>
      <div class="field-label">Gradients</div><div class="bm-tile">${BG.gradients.map(g => `<button class="bg-swatch m-press" style="--c:${g.css}" data-act="bmBg" data-arg="gradient|${g.id}" aria-pressed="${BI.background.kind === 'gradient' && BI.background.id === g.id}" aria-label="${g.n}"><span class="t-12 semi" style="padding:0 8px">${g.n}</span></button>`).join('')}</div>
      ${BI.background.kind !== 'none' ? `<button class="btn m-press" data-act="bmBg" data-arg="none|" style="align-self:flex-start">Remove background</button>` : ''}</div>`, onOpen(el, a2) { if (GW.photoBind) GW.photoBind(el, a2, 'bg'); }, onClose: a2 => { a2.mem.bmPhotos = false; a2.mem.photo = null; } }),
    fields: app => fieldsPanel(app),
    fieldEdit: (app, arg) => fieldEdit(app, arg),
    labels: app => { const q = (app.mem.bmLbQ || '').toLowerCase(); return { label: 'Labels', html: `${panelHead('Labels')}<div class="pop-pad"><input class="input" type="search" placeholder="Search labels…" aria-label="Search labels" value="${esc(app.mem.bmLbQ || '')}" data-bm-lbq>
      ${GW.labels.filter(L => !q || (L.n || '').toLowerCase().includes(q)).map(L => `<div class="lb-row">${GW.lblChip(L, ' is-named')}<span class="muted t-12">${Object.values(GW.cards).filter(c => (c.l || []).includes(L.id)).length} cards</span><button class="btn btn-icon btn-sm m-press" data-act="bmLabelEdit" data-arg="${L.id}" aria-label="Edit ${esc(L.n || L.c)}">${icon('pen', 14)}</button></div>`).join('') || '<p class="muted">No label matches.</p>'}
      <button class="btn btn-fill m-press" data-act="bmLabelNew">Create a new label</button>
      ${GW.cbLink ? GW.cbLink() : ''}</div>`, onOpen(el, a2) { const i = el.querySelector('[data-bm-lbq]'); i.addEventListener('input', () => { a2.mem.bmLbQ = i.value; const s = i.selectionStart; a2.refreshPop(); const j = a2.pop.el.querySelector('[data-bm-lbq]'); j.focus(); j.setSelectionRange(s, s); }); } }; },
    stickers: app => ({ label: 'Stickers', html: `${panelHead('Stickers')}<div class="pop-pad">
      <p class="ink2 t-12">Drag a sticker onto a card, or press one, then click a card. Esc lets go.</p>
      <div class="field-label">Standard</div><div class="sticker-grid">${GW.stickerSet.map(s => `<button class="sticker-pick m-press" draggable="true" data-sticker="${s.k}" data-act="bmArm" data-arg="${s.k}" aria-pressed="${app.mem.armed === s.k}" aria-label="${s.n}" title="${s.n}">${GW.stickerGlyph(s)}</button>`).join('')}</div>
      <div class="field-label">Team pack</div><div class="sticker-grid">${GW.teamStickers.map(s => `<button class="sticker-pick m-press" draggable="true" data-sticker="${s.k}" data-act="bmArm" data-arg="${s.k}" aria-pressed="${app.mem.armed === s.k}" aria-label="${s.n}" title="${s.n}">${GW.stickerGlyph(s)}</button>`).join('')}</div>
      <p class="muted t-12">People who can only view the board can look at stickers but not add them.</p></div>`, onOpen(el) { el.querySelectorAll('[data-sticker]').forEach(b => b.addEventListener('dragstart', e => { e.dataTransfer.setData('text/gw-sticker', b.dataset.sticker); e.dataTransfer.effectAllowed = 'copy'; })); } }),
    template: app => { const f = (app.mem.tplForm = app.mem.tplForm || { name: 'Content Calendar copy', vis: 'Company', keep: true }); return { label: 'Template', html: `${panelHead(BI.template ? 'Template' : 'Make template')}<div class="pop-pad">
      ${sw(BI.template, 'bmTemplate', '', 'This board is a template', 'A template banner shows on the board. Anyone who can see it can make a board from it.')}
      ${BI.template ? `<button class="btn m-press" data-act="bmTemplate" style="align-self:flex-start">${icon('refresh', 14)}Convert to board</button>` : ''}
      ${BI.template ? `<div class="od-field"><label class="field-label" for="tp-c">Category</label><select class="input" id="tp-c" data-tp-cat>${['No category', 'Business', 'Design', 'Education', 'Engineering', 'Marketing', 'Project management', 'Remote work'].map(c => `<option${c === BI.category ? ' selected' : ''}>${c}</option>`).join('')}</select></div>` : ''}
      <div class="menu-sep"></div><div class="field-label">Create board from template</div>
      <div class="od-field"><label class="field-label" for="tp-n">Board name</label><input class="input" id="tp-n" value="${esc(f.name)}" data-tp-name></div>
      <div class="od-field"><label class="field-label" for="tp-v">Visibility</label><select class="input" id="tp-v" data-tp-vis>${['Private', 'Company', 'Public'].map(v => `<option${v === f.vis ? ' selected' : ''}>${v}</option>`).join('')}</select></div>
      <label class="frow"><input type="checkbox" class="check" ${f.keep ? 'checked' : ''} data-act="tpKeep">Keep cards</label>
      <p class="muted t-12">Lists, labels, Custom Fields and Power-Ups come along${f.keep ? ', and every card with its checklists' : ''}. Comments and members don’t.</p>
      <div class="od-row"><button class="btn btn-solid m-press" data-act="tpCreate">Create board</button><span class="grow"></span><button class="btn btn-sm m-press" data-act="tpBuiltIn">Use “Campaign plan”</button></div></div>`,
      onOpen(el, a2) { const n = el.querySelector('[data-tp-name]'); n.addEventListener('input', () => { a2.mem.tplForm.name = n.value; }); el.querySelector('[data-tp-vis]').addEventListener('change', e => { a2.mem.tplForm.vis = e.target.value; }); const c = el.querySelector('[data-tp-cat]'); if (c) c.addEventListener('change', e => { BI.category = e.target.value; a2.toast(`Category: ${e.target.value}.`); }); }, onClose: a2 => { a2.mem.tplForm = null; } }; },
    calendar: () => ({ label: 'Sync to personal calendar', html: `${panelHead('Sync to personal calendar')}<div class="pop-pad">
      <p class="ink2 t-12">Cards with due dates show in your own calendar app. The link is read-only.</p>
      ${BI.calendarLink ? `<div class="od-row"><label class="sr-only" for="cal-l">Calendar link</label><input class="input" id="cal-l" readonly value="${esc(BI.calendarLink)}"><button class="btn btn-fill btn-lg m-press" data-act="copyText" data-arg="${esc(BI.calendarLink)}">Copy</button></div>
        <div class="od-row"><button class="btn btn-fill m-press" data-act="calLink" data-arg="new">Regenerate</button><button class="btn btn-danger m-press" data-act="calLink" data-arg="off">Switch off</button></div><p class="muted t-12">Regenerate makes a new link; the old one stops working.</p>`
      : `<button class="btn btn-solid m-press" data-act="calLink" data-arg="new" style="align-self:flex-start">Make a calendar link</button>`}</div>` }),
    collections: app => ({ label: 'Collections', html: `${panelHead('Collections')}<div class="pop-pad">
      ${BI.allCollections.map(c => `<label class="frow"><input type="checkbox" class="check" ${BI.collections.includes(c) ? 'checked' : ''} data-act="colToggle" data-arg="${esc(c)}">${esc(c)}</label>`).join('')}
      <div class="od-field"><label class="field-label" for="col-n">New collection</label><div class="od-row"><input class="input" id="col-n" placeholder="Name" data-col-name><button class="btn btn-fill btn-lg m-press" data-act="colMake">Make collection</button></div></div>
      <p class="muted t-12">Collections group RS Learning’s boards on the boards page. Guests don’t see them.</p></div>`, onOpen(el, a2) { el.querySelector('[data-col-name]').addEventListener('keydown', e => { if (e.key === 'Enter') A.colMake(a2); }); } }),
    activity: app => { const tab = app.mem.actTab || 'all', list = BI.activity.filter(x => tab === 'all' || x.comment), n = app.mem.actN || 5; return { label: 'Activity', html: `${panelHead('Activity')}<div class="pop-pad">
      <div class="seg" role="tablist" aria-label="Activity"><button role="tab" aria-pressed="${tab === 'all'}" aria-selected="${tab === 'all'}" data-act="actTab" data-arg="all">All</button><button role="tab" aria-pressed="${tab === 'comments'}" aria-selected="${tab === 'comments'}" data-act="actTab" data-arg="comments">Comments</button></div>
      ${list.slice(0, n).map(x => `<div class="comment is-activity"><span>${GW.face(x.who, 24)}</span><div><p class="text"><span class="semi">${GW.nameOf(x.who)}</span> ${esc(x.what)}</p><span class="muted t-11">${esc(x.when)}</span></div></div>`).join('') || `<p class="muted">${tab === 'comments' ? 'No comments on this board yet.' : 'Nothing has happened on this board yet.'}</p>`}
      ${list.length > n ? `<button class="btn btn-sm btn-fill m-press" data-act="actMore" style="align-self:flex-start">Show more</button>` : list.length ? '<p class="muted t-12">That is everything.</p>' : ''}</div>`, onClose: a2 => { a2.mem.actN = 5; } }; },
    archived: app => archivedPanel(app),
    copy: app => { const f = (app.mem.cpForm = app.mem.cpForm || { name: 'Content Calendar (copy)', vis: BI.vis, cards: true, tpl: true }); return { label: 'Copy board', html: `${panelHead('Copy board')}<div class="pop-pad">
      <div class="od-field"><label class="field-label" for="cp-n">Name</label><input class="input" id="cp-n" value="${esc(f.name)}" data-cp-name aria-describedby="cp-e"><span class="field-error" id="cp-e" hidden>Give the new board a name.</span></div>
      <div class="od-field"><label class="field-label" for="cp-v">Visibility</label><select class="input" id="cp-v" data-cp-vis>${['Private', 'Company', 'Public'].map(v => `<option${v === f.vis ? ' selected' : ''}>${v}</option>`).join('')}</select></div>
      <label class="frow"><input type="checkbox" class="check" ${f.cards ? 'checked' : ''} data-act="cpKeep" data-arg="cards">Keep cards</label>
      <label class="frow"><input type="checkbox" class="check" ${f.tpl ? 'checked' : ''} data-act="cpKeep" data-arg="tpl">Keep templates</label>
      <p class="muted t-12">Archived cards and lists are not copied. You become the new board’s Admin.</p>
      <button class="btn btn-solid m-press" data-act="cpGo" style="align-self:flex-start">Create board</button></div>`, onOpen(el, a2) { el.querySelector('[data-cp-name]').addEventListener('input', e => { a2.mem.cpForm.name = e.target.value; }); el.querySelector('[data-cp-vis]').addEventListener('change', e => { a2.mem.cpForm.vis = e.target.value; }); }, onClose: a2 => { a2.mem.cpForm = null; } }; },
    email: () => !GW.can('comment') ? ({ label: 'Email-to-board', html: `${panelHead('Email-to-board')}<div class="pop-pad"><p class="refused">${GW.icon('info')}<span>Email-to-board is off for you: you can’t comment on this board, so your emails can’t become cards or comments.</span></p></div>` })
      : !GW.people[GW.me].email ? ({ label: 'Email-to-board', html: `${panelHead('Email-to-board')}<div class="pop-pad"><p class="refused">${GW.icon('info')}<span>Your account has no email address, so the board can’t tell which emails are yours. <button class="linkbtn" data-act="settingsArg" data-arg="Your account">Add one in Settings › Your account</button>.</span></p></div>` })
      : ({ label: 'Email-to-board', html: `${panelHead('Email-to-board')}<div class="pop-pad">
      <div class="od-field"><label class="field-label" for="em-a">This board’s address</label><div class="od-row"><input class="input" id="em-a" readonly value="${esc(BI.email)}"><button class="btn btn-fill btn-lg m-press" data-act="copyText" data-arg="${esc(BI.email)}">Copy</button></div></div>
      <div class="od-row"><div class="od-field grow"><label class="field-label" for="em-l">Cards land in</label><select class="input" id="em-l" data-em="emailList">${GW.lists.map(l => `<option value="${l.id}"${l.id === BI.emailList ? ' selected' : ''}>${esc(l.n)}</option>`).join('')}</select></div><div class="od-field" style="width:104px"><label class="field-label" for="em-p">Position</label><select class="input" id="em-p" data-em="emailPos"><option value="top"${BI.emailPos === 'top' ? ' selected' : ''}>Top</option><option value="bottom"${BI.emailPos === 'bottom' ? ' selected' : ''}>Bottom</option></select></div></div>
      <p class="muted t-12">The subject becomes the card’s title. Write @member and #label in the subject to add them. An email to a card’s own address becomes a comment.</p>
      <div class="od-row"><button class="btn btn-fill m-press" data-act="emReset">Reset email address</button><button class="btn m-press" data-act="emMailMe">Email me this address</button></div>${BI.emailSent && BI.emailSent[GW.me] ? `<p class="muted t-12">Sent to ${esc(GW.people[GW.me].email)} ${esc(BI.emailSent[GW.me])}.</p>` : ''}</div>`,
      onOpen(el, a2) { el.querySelectorAll('[data-em]').forEach(s => s.addEventListener('change', () => { BI[s.dataset.em] = s.value; a2.toast('Email-to-board saved.'); })); } }),
    close: app => ({ label: 'Close board', html: `${panelHead('Close board?')}<div class="pop-pad"><p class="ink2">Nobody can change a closed board. You can reopen it from the banner, or from Boards › Closed boards. Delete is only for a closed board.</p><button class="btn btn-danger btn-fill m-press" data-act="bmClose" style="align-self:flex-start">Close board</button></div>` }),
    deleteBoard: () => ({ label: 'Delete board', html: `${panelHead('Delete board?')}<div class="pop-pad"><p class="ink2">All lists, cards and activity go with it. There is no undo.</p><button class="btn btn-danger btn-fill m-press" data-act="bmDelete" style="align-self:flex-start">Delete for good</button></div>` }),
    abuse: app => { const f = (app.mem.abuse = app.mem.abuse || { r: 'Spam', t: '', sent: false }); return { label: 'Report abuse', html: `${panelHead('Report abuse')}<div class="pop-pad">${f.sent ? `<p class="ink2">Thank you. An Administrator of gtmworks reads every report.</p><button class="btn btn-fill m-press" data-act="abuseAgain" style="align-self:flex-start">Send another report</button>` : `
      <div class="field-label">Reason</div>${['Spam', 'Harassment or hate', 'Inappropriate content', 'Someone’s private information', 'Something else'].map(r => `<label class="frow"><input type="radio" name="abuse" class="check round" ${f.r === r ? 'checked' : ''} data-act="abuseR" data-arg="${esc(r)}">${esc(r)}</label>`).join('')}
      <div class="od-field"><label class="field-label" for="ab-t">What’s wrong?</label><textarea class="textarea" id="ab-t" data-ab-t>${esc(f.t)}</textarea></div>
      <button class="btn btn-solid m-press" data-act="abuseSend" style="align-self:flex-start">Send</button>`}</div>`, onOpen(el, a2) { const t = el.querySelector('[data-ab-t]'); if (t) t.addEventListener('input', () => { a2.mem.abuse.t = t.value; }); } }; }
  };

  /* Custom Fields panel: rows, move, edit, new field, suggested fields, delete by typing the name */
  function fieldsPanel(app) {
    const nf = (app.mem.nf = app.mem.nf || { n: '', type: 'text', err: '' });
    return { label: 'Custom Fields', html: `${panelHead('Custom Fields')}<div class="pop-pad">
      ${GW.powerups.fields ? '' : '<p class="err">' + icon('info') + 'The Custom Fields Power-Up is off. Fields stay, but cards hide them.</p>'}
      ${GW.boardFields.map((f, i) => `<div class="panel-row"><span class="grow">${esc(f.n)} <span class="muted t-12">· ${{ text: 'Text', number: 'Number', date: 'Date', checkbox: 'Checkbox', dropdown: 'Dropdown' }[f.type]}${f.front ? ' · on the front' : ''}</span></span><button class="btn btn-icon btn-sm m-press" data-act="cfMove" data-arg="${i}|-1" aria-label="Move ${esc(f.n)} up" ${i ? '' : 'disabled'}>${icon('chevu', 14)}</button><button class="btn btn-icon btn-sm m-press" data-act="cfMove" data-arg="${i}|1" aria-label="Move ${esc(f.n)} down" ${i < GW.boardFields.length - 1 ? '' : 'disabled'}>${icon('chevd', 14)}</button><button class="btn btn-sm m-press" data-act="cfEdit" data-arg="${f.id}">Edit</button></div>`).join('')}
      <div class="menu-sep"></div><div class="field-label">New field</div>
      <div class="od-row"><label class="sr-only" for="nf-n">Field name</label><input class="input grow" id="nf-n" placeholder="Field name" value="${esc(nf.n)}" data-nf-n maxlength="60" aria-describedby="nf-e"${nf.err ? ' aria-invalid="true"' : ''}><label class="sr-only" for="nf-t">Type</label><select class="input" id="nf-t" data-nf-t style="width:120px">${['text', 'number', 'date', 'checkbox', 'dropdown'].map(t => `<option value="${t}"${nf.type === t ? ' selected' : ''}>${t[0].toUpperCase() + t.slice(1)}</option>`).join('')}</select></div>
      ${nf.err ? `<span class="field-error" id="nf-e">${esc(nf.err)}</span>` : ''}
      <button class="btn btn-fill m-press" data-act="cfNew" style="align-self:flex-start">${icon('plus', 14)}New field</button>
      <div class="field-label">Suggested fields</div><div class="actrow">${GW.suggestedFields.filter(s => !GW.boardFields.some(f => f.n.toLowerCase() === s.n.toLowerCase())).map(s => `<button class="chip m-press" data-act="cfSuggest" data-arg="${esc(s.n)}">${icon('plus', 14)}${esc(s.n)}</button>`).join('') || '<span class="muted t-12">All suggested fields are on this board.</span>'}</div>
      <p class="muted t-12">Up to 50 fields, 50 options each.</p></div>`,
      onOpen(el, a2) { el.querySelector('[data-nf-n]').addEventListener('input', e => { a2.mem.nf.n = e.target.value; }); el.querySelector('[data-nf-t]').addEventListener('change', e => { a2.mem.nf.type = e.target.value; }); el.querySelector('[data-nf-n]').addEventListener('keydown', e => { if (e.key === 'Enter') A.cfNew(a2); }); }, onClose: a2 => { a2.mem.nf = null; } };
  }
  function fieldEdit(app, arg) {
    const f = GW.boardFields.find(x => x.id === arg.fid); if (!f) return { label: 'Field', html: `${panelHead('Edit field')}<div class="pop-pad"><p class="muted">This field was deleted.</p></div>` };
    const del = app.mem.cfDel || '';
    return { label: 'Edit field', html: `${panelHead('Edit field')}<div class="pop-pad">
      <div class="od-field"><label class="field-label" for="cf-n">Name</label><input class="input" id="cf-n" value="${esc(f.n)}" data-cf-n></div>
      <p class="muted t-12">Type: ${f.type[0].toUpperCase() + f.type.slice(1)}. The type can’t change once a field exists.</p>
      ${sw(f.front, 'cfFront', f.id, 'Show on card front')}
      ${f.type === 'dropdown' ? `<div class="field-label">Options</div>${f.options.map((o, i) => `<div class="od-row"><label class="sr-only" for="op-${i}">Option ${i + 1}</label><input class="input input-sm grow" id="op-${i}" value="${esc(o.n)}" data-op-n="${i}"><label class="sr-only" for="opc-${i}">Colour</label><select class="input input-sm" id="opc-${i}" data-op-c="${i}" style="width:96px"><option value="none">No colour</option>${GW.hues.map(h => `<option value="${h}-2"${o.c === h + '-2' ? ' selected' : ''}>${h}</option>`).join('')}</select><button class="btn btn-icon btn-sm m-press" data-act="opMove" data-arg="${i}|-1" aria-label="Move up" ${i ? '' : 'disabled'}>${icon('chevu', 14)}</button><button class="btn btn-icon btn-sm m-press" data-act="opDel" data-arg="${i}" aria-label="Remove ${esc(o.n)}">${icon('x', 14)}</button></div>`).join('')}<button class="btn btn-sm btn-fill m-press" data-act="opAdd" style="align-self:flex-start">${icon('plus', 14)}Add option</button>` : ''}
      <button class="btn btn-solid m-press" data-act="cfSave" data-arg="${f.id}" style="align-self:flex-start">Save</button>
      <div class="menu-sep"></div><div class="od-field"><label class="field-label" for="cf-d">To delete it, type “${esc(f.n)}”</label><input class="input" id="cf-d" value="${esc(del)}" data-cf-del></div>
      <button class="btn btn-danger btn-fill m-press" data-act="cfDelete" data-arg="${f.id}" ${del === f.n ? '' : 'disabled'} style="align-self:flex-start">Delete field</button></div>`,
      onOpen(el, a2) { el.querySelector('[data-cf-del]').addEventListener('input', e => { a2.mem.cfDel = e.target.value; el.querySelector('[data-act="cfDelete"]').disabled = e.target.value !== f.n; }); }, onClose: a2 => { a2.mem.cfDel = ''; } };
  }
  function archivedPanel(app) {
    const tab = app.mem.arTab || 'cards', q = (app.mem.arQ || '').toLowerCase(), sel = (app.mem.arSel = app.mem.arSel || []);
    const listName = lid => { const l = GW.lists.find(x => x.id === lid); if (l) return { n: l.n, gone: false }; const z = GW.archive.lists.find(x => x.id === lid); return { n: z ? z.n : 'a list', gone: true }; };
    const items = tab === 'cards' ? GW.archive.cards.filter(c => !q || c.t.toLowerCase().includes(q)) : GW.archive.lists.filter(l => !q || l.n.toLowerCase().includes(q));
    const confirm = app.mem.arConfirm;
    return { label: 'Archived items', html: `${panelHead('Archived items')}<div class="pop-pad">
      <input class="input" type="search" placeholder="Search archive" aria-label="Search archive" value="${esc(app.mem.arQ || '')}" data-ar-q>
      <div class="seg" role="tablist" aria-label="Archived"><button role="tab" aria-pressed="${tab === 'cards'}" aria-selected="${tab === 'cards'}" data-act="arTab" data-arg="cards">Cards · ${GW.archive.cards.length}</button><button role="tab" aria-pressed="${tab === 'lists'}" aria-selected="${tab === 'lists'}" data-act="arTab" data-arg="lists">Lists · ${GW.archive.lists.length}</button></div>
      ${items.length ? `<div class="od-row"><label class="frow" style="padding:0"><input type="checkbox" class="check" ${sel.length && sel.length === items.length ? 'checked' : ''} data-act="arAll">Select all</label><span class="grow muted t-12">${sel.length ? `${sel.length} selected` : ''}</span>${sel.length ? `<button class="btn btn-sm btn-fill m-press" data-act="arRestoreSel">Restore selected</button><button class="btn btn-sm btn-danger m-press" data-act="arDelSel">Delete selected…</button>` : ''}</div>` : ''}
      ${confirm ? `<div class="err" role="alert">${icon('info')}<span>Delete ${confirm.length} item${confirm.length > 1 ? 's' : ''} for good? There is no undo. <button class="linkbtn" data-act="arDelGo">Delete for good</button> · <button class="linkbtn" data-act="arDelCancel">Cancel</button></span></div>` : ''}
      ${items.map(x => { const ln = tab === 'cards' ? listName(x.list) : null; return `<div class="panel-row"><input type="checkbox" class="check" ${sel.includes(x.id) ? 'checked' : ''} data-act="arSel" data-arg="${x.id}" aria-label="Select ${esc(x.t || x.n)}"><span class="grow od-field" style="white-space:normal">${tab === 'cards' ? `<button class="linkbtn" data-act="arOpen" data-arg="${x.id}" dir="auto">${esc(x.t)}</button><span class="muted t-11">in ${esc(ln.n)}${ln.gone ? ' (archived list)' : ''}</span>` : `<span dir="auto">${esc(x.n)}</span><span class="muted t-11">${x.cards.length} card${x.cards.length === 1 ? '' : 's'}</span>`}</span><button class="btn btn-sm m-press" data-act="arRestore" data-arg="${x.id}">Restore</button><button class="btn btn-sm btn-danger m-press" data-act="arDelOne" data-arg="${x.id}">Delete</button></div>`; }).join('') || `<p class="muted">${q ? 'Nothing archived matches.' : tab === 'cards' ? 'No archived cards.' : 'No archived lists.'}</p>`}</div>`,
      onOpen(el, a2) { const i = el.querySelector('[data-ar-q]'); let tmr; i.addEventListener('input', () => { clearTimeout(tmr); tmr = setTimeout(() => { a2.mem.arQ = i.value; const s = i.selectionStart; a2.refreshPop(); const j = a2.pop.el.querySelector('[data-ar-q]'); j.focus(); j.setSelectionRange(s, s); }, 200); }); }, onClose: a2 => { a2.mem.arSel = []; a2.mem.arConfirm = null; a2.mem.arQ = ''; } };
  }

  /* ═════ list ⋯ menu and its panels ═════ */
  const LIST_COLOURS = GW.hues;
  P.listMenu = (app, a, arg) => {
    const lid = (arg && arg.list) || a.dataset.list, l = GW.lists.find(x => x.id === lid), level = arg && arg.level;
    if (!l) return { label: 'List', html: '<div class="pop-pad"><p class="muted">This list is gone.</p></div>' };
    const pb = t => `<div class="pop-head"><button class="btn btn-icon btn-sm m-press" data-act="popBack" data-back aria-label="Back">${icon('chevl')}</button><span class="pop-title">${esc(t)}</span>${close}</div>`;
    const n = l.cards.filter(id => !GW.cards[id].sep).length;
    if (level === 'copylist') return { label: 'Copy list', role: 'dialog', cls: 'pop-w-300', focus: 'textarea', html: `${pb('Copy list')}<div class="pop-pad"><div class="od-field"><label class="field-label" for="cl-n">Name</label><textarea class="textarea" id="cl-n" rows="2" dir="auto" data-lm-name>${esc(l.n)}</textarea></div><button class="btn btn-solid m-press" data-act="lmCopy" data-arg="${lid}" style="align-self:flex-start">Create list</button></div>` };
    if (level === 'movelist') return { label: 'Move list', role: 'dialog', cls: 'pop-w-300', html: `${pb('Move list')}<div class="pop-pad"><div class="od-field"><label class="field-label" for="ml-b">Board</label><select class="input" id="ml-b" data-lm-board>${GW.boards.plan.map(b => `<option value="${b.id}">${esc(b.n)}</option>`).join('')}</select></div><div class="od-field"><label class="field-label" for="ml-p">Position</label><select class="input" id="ml-p" data-lm-pos>${GW.lists.map((x, i) => `<option value="${i}"${x === l ? ' selected' : ''}>${i + 1}${x === l ? ' (current)' : ''}</option>`).join('')}</select></div><button class="btn btn-solid m-press" data-act="lmMove" data-arg="${lid}" style="align-self:flex-start">Move</button></div>` };
    if (level === 'moveall') return { label: 'Move all cards', role: 'dialog', cls: 'pop-w-300', html: `${pb('Move all cards in this list')}<div class="pop-body">${GW.lists.map(x => `<button class="mi m-press" role="menuitem" data-act="lmMoveAll" data-arg="${lid}|${x.id}" ${x === l ? 'disabled' : ''}><span class="mi-label">${esc(x.n)}</span>${x === l ? '<span class="mi-hint">current</span>' : ''}</button>`).join('')}</div>` };
    if (level === 'sort') return { label: 'Sort list', cls: 'pop-w-300', html: `${pb('Sort by…')}<div class="pop-body">${[['new', 'Date created, newest first'], ['old', 'Date created, oldest first'], ['name', 'Card name, A to Z'], ['due', 'Due date']].map(([k, nm]) => mi({ n: nm, act: 'sortList', arg: lid + '|' + k })).join('')}<div class="menu-sep"></div>${mi({ n: 'Sort every day at 09:00 by due date', i: 'repeat', act: 'auSortDaily', arg: lid })}</div>` };
    if (level === 'limit' && GW.powerups.listLimits === false) return { label: 'Set card limit', role: 'dialog', cls: 'pop-w-300', html: `${pb('Set card limit')}<div class="pop-pad"><p class="refused">${icon('info')}<span>Card limits need the List Limits Power-Up.</span></p><button class="btn btn-fill m-press" data-act="openPowerUps" data-arg="gtmworks" style="align-self:flex-start">Open Power-Ups</button></div>` };
    if (level === 'limit') return { label: 'Set card limit', role: 'dialog', cls: 'pop-w-300', focus: 'input', html: `${pb('Set card limit')}<div class="pop-pad"><div class="od-field"><label class="field-label" for="lim">Card limit</label><input class="input" id="lim" type="number" min="1" max="100" value="${l.limit || Math.max(n, 5)}" data-limit></div><p class="muted t-12">The count turns red when the list holds more cards than this. Nothing is blocked.</p><div class="od-row"><button class="btn btn-solid m-press" data-act="setLimit" data-arg="${lid}">Save</button>${l.limit ? `<button class="btn m-press" data-act="setLimit" data-arg="${lid}|x">Remove limit</button>` : ''}</div></div>` };
    if (level === 'colour') return { label: 'List colour', cls: 'pop-w-300', html: `${pb('List colour')}<div class="pop-pad"><div class="swatches">${LIST_COLOURS.map(h => `<button class="swatch m-press" style="--c:var(--lb-${h}-2)" data-hue="${h}" aria-pressed="${l.colour === h}" data-act="lmColour" data-arg="${lid}|${h}" aria-label="${h}"></button>`).join('')}</div><button class="btn m-press" data-act="lmColour" data-arg="${lid}|" style="align-self:flex-start">No colour</button></div>` };
    if (level === 'archiveall' || level === 'archivedone') { const done = l.cards.filter(id => GW.cards[id].done).length, all = level === 'archiveall'; return { label: 'Archive cards', role: 'dialog', cls: 'pop-w-300', html: `${pb(all ? 'Archive all cards in this list?' : 'Archive completed cards?')}<div class="pop-pad"><p class="ink2">${all ? `All ${n} cards in ${esc(l.n)} go to Archived items. You can restore them from the board menu.` : done ? `${done} completed card${done > 1 ? 's' : ''} in ${esc(l.n)} go to Archived items.` : 'No card in this list is marked complete.'}</p>${all || done ? `<button class="btn btn-solid m-press" data-act="lmArchiveCards" data-arg="${lid}|${all ? 'all' : 'done'}" style="align-self:flex-start">Archive ${all ? 'all' : done}</button>` : ''}</div>` }; }
    if (level === 'auto') return { label: 'List automation', cls: 'pop-w-300', html: `${pb('Automation')}<div class="pop-body">${mi({ n: 'When a card is added to this list…', i: 'bolt', act: 'lmRule', arg: lid + '|added' }) + mi({ n: 'When a card is moved into this list…', i: 'bolt', act: 'lmRule', arg: lid + '|moved-into' }) + mi({ n: 'Every day, sort the list by due date', i: 'repeat', act: 'auSortDaily', arg: lid }) + mi({ n: 'Every Monday, sort the list…', i: 'repeat', act: 'lmRule', arg: lid + '|monday' }) + mi({ n: 'Make a rule…', i: 'plus', act: 'lmRule', arg: lid + '|new' })}</div>` };
    const item = (k, nm, i, o = {}) => mi(Object.assign({ n: nm, i, act: o.sub ? 'lmLevel' : 'lmAct', arg: lid + '|' + k, sub: o.sub, k: o.k, toggle: o.toggle, on: o.on }, o.toggle ? { act: 'lmAct' } : {}));
    return { label: 'List actions: ' + l.n, cls: 'pop-w-300', html: `<div class="pop-head"><span class="pop-title" dir="auto">${esc(l.n)}</span>${close}</div><div class="pop-body">
      ${item('add', 'Add card', 'plus', { k: 'N' })}${item('copylist', 'Copy list…', 'copy', { sub: 1 })}${item('movelist', 'Move list…', 'move', { sub: 1 })}${item('moveall', 'Move all cards in this list…', 'move', { sub: 1 })}${item('sort', 'Sort by…', 'sort', { sub: 1 })}
      <div class="menu-sep"></div>${item('pin', 'Pin list', 'pin', { toggle: 1, on: !!l.pinned })}${item('watchlist', 'Watch', 'eye', { toggle: 1, on: !!l.watch })}${item('collapse', 'Collapse list', 'collapse')}${item('limit', 'Set card limit…', 'gauge', { sub: 1 })}${item('colour', 'List colour', 'palette', { sub: 1 })}
      <div class="menu-sep"></div>${item('auto', 'Automation', 'bolt', { sub: 1 })}
      <div class="menu-sep"></div>${item('archivelist', 'Archive this list', 'archive')}${item('archiveall', 'Archive all cards in this list…', 'archive', { sub: 1 })}${item('archivedone', 'Archive completed cards…', 'archive', { sub: 1 })}</div>` };
  };

  /* ═════ Create from template (list composer) ═════ */
  P.cardTemplates = (app, a) => {
    const lid = a.dataset.list, tpls = Object.keys(GW.cards).filter(k => GW.cards[k].tpl && H.listOf(k));
    return { label: 'Card templates', cls: 'pop-w-300', html: `${head('Card templates')}<div class="pop-body">${tpls.map(k => `<button class="mi mi-tall m-press" role="menuitem" data-act="tplUse" data-arg="${lid}|${k}">${icon('template')}<span class="mi-label mi-two"><span dir="auto">${esc(GW.cards[k].t)}</span><span class="sub">in ${esc(H.listOf(k).n)}</span></span></button>`).join('') || '<p class="muted" style="padding:8px">No template cards on this board yet.</p>'}<div class="menu-sep"></div>${mi({ n: 'Create a new template', i: 'plus', act: 'tplNew', arg: lid })}</div>` };
  };

  /* ═════ actions ═════ */
  const redraw = app => { app.update('head', 'body'); };
  Object.assign(A, {
    bmShare(app) { const a = app.root.querySelector('[data-act="pop"][data-arg="share"]') || app.pop.anchor; app.closePop(false); app.openPop('share', a); },
    bmToggle(app, el) { const k = el.dataset.arg; if (k === 'star') { app.mem.unstar = !app.mem.unstar; app.toast(app.mem.unstar ? 'Board unstarred.' : 'Board starred.'); } else { BI.watch = !BI.watch; app.toast(BI.watch ? 'You are watching this board.' : 'You stopped watching this board.'); } app.update('head'); app.refreshPop(); },
    bmDescSave(app) { const old = BI.desc; BI.desc = app.pop.el.querySelector('[data-bm-desc]').value; app.toast('Description saved.', () => { BI.desc = old; }); A.popBack(app); },
    bmVis(app, el) { const old = BI.vis; BI.vis = el.dataset.arg; app.mem.vis = BI.vis; app.refreshPop(); app.toast(`Visibility: ${BI.vis}.`, () => { BI.vis = old; app.mem.vis = old; }); },
    bmExport(app, el) {
      const rows = [['Card ID', 'Number', 'Name', 'Link', 'Description', 'List', 'Labels', 'Members', 'Start', 'Due', 'Complete', 'Archived', 'Checklist done', 'Checklist total', 'Attachments', 'Comments', 'Votes']];
      GW.lists.forEach(l => l.cards.filter(id => !GW.cards[id].sep).forEach(id => { const c = GW.cards[id], d = GW.card.d(id); rows.push([id, d.num, c.t, `https://gtmworks.app/c/${d.num}`, d.desc, l.n, (c.l || []).map(x => (GW.label(x) || {}).n).join('; '), (c.m || []).map(GW.nameOf).join('; '), d.dates && d.dates.start || '', d.dates && d.dates.due || '', c.done ? 'yes' : 'no', 'no', c.ck ? c.ck[0] : 0, c.ck ? c.ck[1] : 0, d.attachments.length, d.comments.length, d.votes]); }));
      GW.archive.cards.forEach(x => { const c = GW.cards[x.id] || { t: x.t }, d = GW.card && GW.cards[x.id] ? GW.card.d(x.id) : { attachments: [], comments: [] }; rows.push([x.id, d.num || '', x.t, d.num ? `https://gtmworks.app/c/${d.num}` : '', d.desc || '', (GW.lists.find(l => l.id === x.list) || {}).n || '', (c.l || []).map(y => (GW.label(y) || {}).n).join('; '), (c.m || []).map(GW.nameOf).join('; '), '', '', c.done ? 'yes' : 'no', 'yes', '', '', d.attachments.length, d.comments.length, d.votes || 0]); });
      const csv = rows.map(r => r.map(v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`).join(',')).join('\n');
      const json = JSON.stringify({ board: BI.name, lists: GW.lists.map(l => ({ name: l.n, cards: l.cards.map(id => ({ id, card: GW.cards[id], detail: GW.cardDetail[id] || null })) })) }, null, 2);
      const a = document.createElement('a'); a.href = el.dataset.arg === 'csv' ? 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv) : 'data:application/json,' + encodeURIComponent(json); a.download = `content-calendar.${el.dataset.arg}`; a.click();
      app.toast(`content-calendar.${el.dataset.arg} downloaded, ${rows.length - 1} cards.`);
    },
    bmQr(app) { app.mem.bmQr = !app.mem.bmQr; app.refreshPop(); },
    bmSet(app, el) { const [k, v] = el.dataset.arg.split('|'); BI.settings[k] = v; app.refreshPop(); app.toast('Setting saved.'); },
    bmSwitch(app, el) { const k = el.dataset.arg; BI.settings[k] = !BI.settings[k]; if (k === 'showComplete') app.mem.showDone = BI.settings[k]; app.refreshPop(); app.update('body'); app.toast('Setting saved.'); },
    bmPhotos(app) { app.mem.bmPhotos = true; app.refreshPop(); },
    bmUpload(app) { GW.card.pickFiles(app, { single: true, accept: 'image/*', on: fl => { const f = fl[0]; if (!f) return; app.toast(`Uploading ${f.name}…`); const old = BI.background; BI.background = { kind: 'image', src: URL.createObjectURL(f) }; setTimeout(() => { app.update('body'); app.toast('Background changed.', () => { BI.background = old; app.update('body'); }); }, 500); } }); },
    bmBg(app, el) { const [kind, id] = el.dataset.arg.split('|'), old = BI.background; BI.background = kind === 'none' ? { kind: 'none' } : { kind, id }; app.update('body'); app.refreshPop(); app.toast(kind === 'none' ? 'Background removed.' : 'Background changed.', () => { BI.background = old; app.update('body'); }); },
    bmLabelEdit(app, el) { A.popSwap(app, 'labels', { id: null, level: 'edit', lid: el.dataset.arg }); },
    bmLabelNew(app) { A.popSwap(app, 'labels', { id: null, level: 'create' }); },
    bmArm(app, el) { app.mem.armed = app.mem.armed === el.dataset.arg ? null : el.dataset.arg; app.refreshPop(); if (app.mem.armed) { app.closePop(false); app.toast('Click a card to put the sticker on it. Esc lets go.'); app.root.classList.add('is-armed'); } },
    bmTemplate(app) { BI.template = !BI.template; app.refreshPop(); app.update('body'); app.toast(BI.template ? 'This board is now a template.' : 'Converted back to a board.'); },
    tpKeep(app, el) { app.mem.tplForm.keep = el.checked; app.refreshPop(); },
    tpCreate(app) { const f = app.mem.tplForm; if (!f.name.trim()) { app.pop.el.querySelector('[data-tp-name]').setAttribute('aria-invalid', 'true'); return; } GW.boards.plan.push({ id: 'b' + Date.now().toString(36), n: f.name.trim() }); app.closePop(false); app.toast(`Board “${f.name.trim()}” made from this template${f.keep ? ', with its cards' : ''}. It opens from the board switcher.`); },
    tpBuiltIn(app) { GW.boards.plan.push({ id: 'b' + Date.now().toString(36), n: 'Campaign plan' }); app.closePop(false); app.toast('Board “Campaign plan” made from the built-in template: Ideas, Brief, Production, Review, Live, Results.'); },
    calLink(app, el) { BI.calendarLink = el.dataset.arg === 'off' ? null : `webcal://gtmworks.app/cal/${Math.random().toString(36).slice(2, 10)}.ics`; app.refreshPop(); app.toast(el.dataset.arg === 'off' ? 'Calendar link switched off.' : 'New calendar link made. The old one stopped working.'); },
    colToggle(app, el) { H.tog(BI.collections, el.dataset.arg); app.toast(el.checked ? `Added to ${el.dataset.arg}.` : `Removed from ${el.dataset.arg}.`); },
    emMailMe(app) { const e = GW.people[GW.me].email; (BI.emailSent = BI.emailSent || {})[GW.me] = 'just now'; app.refreshPop(); app.toast(`We emailed this board’s address to ${e}.`); },
    colMake(app) { const i = app.pop.el.querySelector('[data-col-name]'), v = i.value.trim(); if (!v) { i.setAttribute('aria-invalid', 'true'); i.focus(); app.toast('Name the collection first.'); return; } if (BI.allCollections.includes(v)) { app.toast(`${v} already exists.`); return; } BI.allCollections.push(v); BI.collections.push(v); app.refreshPop(); app.toast(`Collection “${v}” made, with this board in it.`); },
    actTab(app, el) { app.mem.actTab = el.dataset.arg; app.mem.actN = 5; app.refreshPop(); },
    actMore(app) { app.mem.actN = (app.mem.actN || 5) + 50; app.refreshPop(); },
    arTab(app, el) { app.mem.arTab = el.dataset.arg; app.mem.arSel = []; app.refreshPop(); },
    arSel(app, el) { H.tog(app.mem.arSel, el.dataset.arg); app.refreshPop(); },
    arAll(app, el) { const tab = app.mem.arTab || 'cards'; app.mem.arSel = el.checked ? (tab === 'cards' ? GW.archive.cards : GW.archive.lists).map(x => x.id) : []; app.refreshPop(); },
    arOpen(app, el) { const z = GW.archive.cards.find(x => x.id === el.dataset.arg); if (!GW.cards[z.id]) GW.cards[z.id] = { t: z.t, archived: true }; GW.cards[z.id].archived = true; app.closePop(false); app.s.card = z.id; app._peekAnim = true; app.root.querySelector('.shell').dataset.peek = 1; app.update('body'); },
    arRestore(app, el) { restore(app, [el.dataset.arg]); },
    arRestoreSel(app) { restore(app, app.mem.arSel.slice()); app.mem.arSel = []; },
    arDelOne(app, el) { app.mem.arConfirm = [el.dataset.arg]; app.refreshPop(); },
    arDelSel(app) { app.mem.arConfirm = app.mem.arSel.slice(); app.refreshPop(); },
    arDelCancel(app) { app.mem.arConfirm = null; app.refreshPop(); },
    arDelGo(app) { const ids = app.mem.arConfirm; GW.archive.cards = GW.archive.cards.filter(x => !ids.includes(x.id)); GW.archive.lists = GW.archive.lists.filter(x => !ids.includes(x.id)); app.mem.arConfirm = null; app.mem.arSel = []; app.refreshPop(); app.toast(`${ids.length} item${ids.length > 1 ? 's' : ''} deleted for good.`); },
    cpKeep(app, el) { app.mem.cpForm[el.dataset.arg] = el.checked; },
    cpGo(app) { const f = app.mem.cpForm; if (!f.name.trim()) { app.pop.el.querySelector('[data-cp-name]').setAttribute('aria-invalid', 'true'); app.pop.el.querySelector('#cp-e').hidden = false; return; } GW.boards.plan.push({ id: 'b' + Date.now().toString(36), n: f.name.trim() }); app.closePop(false); app.toast(`“${f.name.trim()}” created${f.cards ? ' with its cards' : ''}${f.tpl ? ' and templates' : ''}. It opens from the board switcher.`); },
    emReset(app) { BI.email = `content-calendar-${Math.random().toString(36).slice(2, 7)}@boards.gtmworks.app`; app.refreshPop(); app.toast('New address made. The old one stopped working.'); },
    bmClose(app) { BI.closed = true; app.closePop(false); redraw(app); app.toast('Board closed. Nobody can change it until it is reopened.', () => { BI.closed = false; redraw(app); }); },
    bmReopen(app) { BI.closed = false; app.closePop(false); redraw(app); app.toast('Board reopened.'); },
    bmAskDelete(app) { const a = app.root.querySelector('[data-act="pop"][data-arg="boardMenu"]'); app.closePop(false); app.openPop('boardMenu', a, { level: 'deleteBoard' }); },
    bmDelete(app) { BI.deleted = true; app.closePop(false); redraw(app); app.toast('Board deleted.', () => { BI.deleted = false; redraw(app); }); },
    abuseR(app, el) { app.mem.abuse.r = el.dataset.arg; },
    abuseSend(app) { app.mem.abuse.sent = true; app.refreshPop(); },
    abuseAgain(app) { app.mem.abuse = null; app.refreshPop(); },
    cfMove(app, el) { const [i, dir] = el.dataset.arg.split('|').map(Number), j = i + dir, f = GW.boardFields; [f[i], f[j]] = [f[j], f[i]]; app.refreshPop(); app.update('body'); },
    cfEdit(app, el) { app.pop.arg = { level: 'fieldEdit', fid: el.dataset.arg }; app.refreshPop(); },
    cfNew(app) { const nf = app.mem.nf, n = nf.n.trim(); if (!n) nf.err = 'Give the field a name.'; else if (GW.boardFields.some(f => f.n.toLowerCase() === n.toLowerCase())) nf.err = `There is already a field called ${n}.`; else if (GW.boardFields.length >= 50) nf.err = 'A board holds up to 50 fields.'; else { GW.boardFields.push({ id: 'f' + Date.now().toString(36), n, type: nf.type, options: nf.type === 'dropdown' ? [{ id: 'o1', n: 'Option 1', c: 'blue-2' }] : undefined }); app.mem.nf = null; app.toast(`Field “${n}” added.`); app.update('body'); } app.refreshPop(); },
    cfSuggest(app, el) { const s = GW.suggestedFields.find(x => x.n === el.dataset.arg); GW.boardFields.push({ id: 'f' + Date.now().toString(36), n: s.n, type: s.type, options: s.options ? s.options.map((o, i) => ({ id: 'o' + i, n: o, c: GW.hues[i % 10] + '-2' })) : undefined }); app.refreshPop(); app.update('body'); app.toast(`Field “${s.n}” added${s.options ? ' with ' + s.options.length + ' options' : ''}.`); },
    cfFront(app, el) { const f = GW.boardFields.find(x => x.id === el.dataset.arg); f.front = !f.front; Object.keys(GW.cardDetail).forEach(id => GW.cards[id] && GW.card.sync(id)); app.refreshPop(); app.update('body'); },
    cfSave(app, el) { const f = GW.boardFields.find(x => x.id === el.dataset.arg), p = app.pop.el, n = p.querySelector('[data-cf-n]').value.trim(); if (n) f.n = n; if (f.type === 'dropdown') { p.querySelectorAll('[data-op-n]').forEach(i => { f.options[+i.dataset.opN].n = i.value.trim() || f.options[+i.dataset.opN].n; }); p.querySelectorAll('[data-op-c]').forEach(s => { f.options[+s.dataset.opC].c = s.value; }); } Object.keys(GW.cardDetail).forEach(id => GW.cards[id] && GW.card.sync(id)); app.update('body'); A.popBack(app); app.pop.arg = { level: 'fields' }; app.refreshPop(); app.toast('Field saved.'); },
    opAdd(app) { const f = GW.boardFields.find(x => x.id === app.pop.arg.fid); if (f.options.length >= 50) { app.toast('A field holds up to 50 options.'); return; } f.options.push({ id: 'o' + Date.now().toString(36), n: `Option ${f.options.length + 1}`, c: 'none' }); app.refreshPop(); },
    opDel(app, el) { const f = GW.boardFields.find(x => x.id === app.pop.arg.fid); f.options.splice(+el.dataset.arg, 1); app.refreshPop(); },
    opMove(app, el) { const f = GW.boardFields.find(x => x.id === app.pop.arg.fid), [i, d2] = el.dataset.arg.split('|').map(Number); [f.options[i], f.options[i + d2]] = [f.options[i + d2], f.options[i]]; app.refreshPop(); },
    cfDelete(app, el) { const i = GW.boardFields.findIndex(x => x.id === el.dataset.arg); if (i < 0) return; const f = GW.boardFields.splice(i, 1)[0]; app.mem.cfDel = ''; app.pop.arg = { level: 'fields' }; app.refreshPop(); app.update('body'); app.toast(`Field “${f.n}” deleted.`); },
    lmLevel(app, el) { const [lid, k] = el.dataset.arg.split('|'); app.pop.arg = { list: lid, level: k }; app.refreshPop(); },
    lmAct(app, el) {
      const [lid, k] = el.dataset.arg.split('|'), l = GW.lists.find(x => x.id === lid);
      if (k === 'add') { app.closePop(false); A.addCard(app, { dataset: { arg: lid } }); return; }
      if (k === 'pin') { l.pinned = !l.pinned; app.update('body'); app.pop.arg = { list: lid }; app.refreshPop(); app.toast(l.pinned ? 'List pinned.' : 'List unpinned.'); return; }
      if (k === 'watchlist') { l.watch = !l.watch; app.update('body'); app.pop.arg = { list: lid }; app.refreshPop(); app.toast(l.watch ? 'You are watching this list.' : 'You stopped watching this list.'); return; }
      if (k === 'collapse') { l.collapsed = true; app.closePop(false); app.update('body'); app.toast(`${l.n} collapsed.`, () => { l.collapsed = false; app.update('body'); }); return; }
      if (k === 'archivelist') { const ix = GW.lists.indexOf(l); app.closePop(false); GW.lists.splice(ix, 1); GW.archive.lists.unshift(l); app.update('body'); app.toast(`“${l.n}” archived.`, () => { GW.lists.splice(ix, 0, l); GW.archive.lists = GW.archive.lists.filter(x => x !== l); app.update('body'); }); }
    },
    lmCopy(app, el) { const l = GW.lists.find(x => x.id === el.dataset.arg), n = app.pop.el.querySelector('[data-lm-name]').value.trim() || l.n; const copy = { id: 'l' + Date.now().toString(36), n, cards: l.cards.map(id => { const nid = id + 'c' + Date.now().toString(36).slice(-3); GW.cards[nid] = JSON.parse(JSON.stringify(GW.cards[id])); return nid; }) }; GW.lists.splice(GW.lists.indexOf(l) + 1, 0, copy); app.closePop(false); app.update('body'); app.toast(`List “${n}” copied.`, () => { GW.lists.splice(GW.lists.indexOf(copy), 1); app.update('body'); }); },
    lmMove(app, el) { const l = GW.lists.find(x => x.id === el.dataset.arg), b = app.pop.el.querySelector('[data-lm-board]').value, p = +app.pop.el.querySelector('[data-lm-pos]').value, from = GW.lists.indexOf(l); app.closePop(false); if (b !== 'cc') { GW.lists.splice(from, 1); app.update('body'); app.toast(`List moved to ${GW.boards.plan.find(x => x.id === b).n}.`, () => { GW.lists.splice(from, 0, l); app.update('body'); }); return; } app.flip('.list[data-list]', () => { GW.lists.splice(from, 1); GW.lists.splice(p, 0, l); app.update('body'); }); app.toast('List moved.'); },
    lmMoveAll(app, el) { const [a, b] = el.dataset.arg.split('|'), la = GW.lists.find(x => x.id === a), lb = GW.lists.find(x => x.id === b), moved = la.cards.slice(); app.closePop(false); app.flip('[data-flip]', () => { lb.cards.push(...la.cards); la.cards = []; app.update('body'); }); app.toast(`${moved.length} cards moved to ${lb.n}.`, () => { lb.cards = lb.cards.filter(x => !moved.includes(x)); la.cards = moved; app.update('body'); }); },
    lmColour(app, el) { const [lid, h] = el.dataset.arg.split('|'), l = GW.lists.find(x => x.id === lid); l.colour = h || null; app.update('body'); app.pop.arg = { list: lid, level: 'colour' }; app.refreshPop(); },
    lmArchiveCards(app, el) { const [lid, k] = el.dataset.arg.split('|'), l = GW.lists.find(x => x.id === lid), out = l.cards.filter(id => !GW.cards[id].sep && (k === 'all' || GW.cards[id].done)); app.closePop(false); app.flip('[data-flip]', () => { l.cards = l.cards.filter(id => !out.includes(id)); out.forEach(id => GW.archive.cards.unshift({ id, t: GW.cards[id].t, list: lid })); app.update('body'); }); app.toast(`${out.length} card${out.length > 1 ? 's' : ''} archived.`, () => { l.cards.push(...out); GW.archive.cards = GW.archive.cards.filter(x => !out.includes(x.id)); app.update('body'); }); },
    sortList(app, el) {
      const [lid, k] = el.dataset.arg.split('|'), l = GW.lists.find(x => x.id === lid), before = l.cards.slice();
      app.closePop(false);
      const due = id => { const d = GW.cardDetail[id] && GW.cardDetail[id].dates; return d && d.due ? d.due : GW.cards[id].due ? '2026-12-' + GW.cards[id].due.d.replace(/\D/g, '').padStart(2, '0') : '9999'; };
      const by = { name: (a, b) => GW.cards[a].t.localeCompare(GW.cards[b].t), due: (a, b) => due(a).localeCompare(due(b)) }[k];
      app.flip('[data-flip]', () => { if (k === 'new') l.cards.reverse(); else if (by) l.cards.sort(by); app.update('body'); });
      app.toast(`${l.n} sorted.`, () => { app.flip('[data-flip]', () => { l.cards = before; app.update('body'); }); });
    },
    setLimit(app, el) { const [lid, x] = el.dataset.arg.split('|'), l = GW.lists.find(y => y.id === lid); l.limit = x ? null : Math.max(1, +app.pop.el.querySelector('[data-limit]').value) || null; app.closePop(false); app.update('body'); app.toast(l.limit ? `Card limit set to ${l.limit}.` : 'Card limit removed.'); },
    lmRule(app, el) { const [lid, k] = el.dataset.arg.split('|'); app.closePop(false); if (!GW.can('automation')) { app.toast(GW.refusal('automation')); return; } GW.automation.open(app, 'rules'); GW.autoEditor.start(app, k === 'monday' ? { kind: 'scheduled', trigger: { t: 'schedule', every: 'weekdays', days: ['Mon'], time: '09:00', list: lid }, actions: [{ t: 'sort', key: 'due', dir: 'asc' }] } : { kind: 'rule', trigger: { t: 'card', ev: k === 'new' ? 'moved-into' : k, list: lid, by: 'anyone' } }, k === 'monday' ? 2 : k === 'new' ? 1 : 2); GW.automation.draw(app); },
    tplUse(app, el) { const [lid, k] = el.dataset.arg.split('|'); const anchor = app.pop.anchor; app.closePop(false); app.mem.ft = { t: GW.cards[k].t.replace(/template/i, '').trim() || 'New card', list: lid, keep: { checklists: true, labels: true, members: false, fields: true } }; app.openPop('fromTemplate', anchor, { id: k }); },
    tplNew(app, el) { const lid = el.dataset.arg, nid = 'n' + Date.now().toString(36); GW.cards[nid] = { t: 'New template', tpl: true }; GW.lists.find(x => x.id === lid).cards.push(nid); app.closePop(false); app.update('body'); A.openCard(app, { dataset: { arg: nid } }); app.toast('Template card made. Give it a title, a checklist and labels.'); }
  });
  function restore(app, ids) {
    const lists = [], cards = [];
    ids.forEach(id => {
      const zl = GW.archive.lists.find(x => x.id === id);
      if (zl) { GW.archive.lists = GW.archive.lists.filter(x => x !== zl); GW.lists.push(zl); lists.push(zl.n); return; }
      const z = GW.archive.cards.find(x => x.id === id); if (!z) return;
      const l = GW.lists.find(x => x.id === z.list);
      if (!l) { app.toast('Restore its list first, then restore the card.'); return; }
      if (!GW.cards[id]) GW.cards[id] = { t: z.t }; GW.cards[id].archived = false; l.cards.push(id); GW.archive.cards = GW.archive.cards.filter(x => x.id !== id); cards.push(z.t);
    });
    app.refreshPop(); app.update('body');
    if (cards.length || lists.length) app.toast(`Restored ${cards.length + lists.length} item${cards.length + lists.length > 1 ? 's' : ''}.`);
  }

  /* stickers: armed click or drag onto a card front lands where it is dropped */
  document.addEventListener('click', e => {
    const app = GW.app; if (!app || !app.mem.armed) return;
    const card = e.target.closest && e.target.closest('.card[data-card]');
    if (!card || !app.root.contains(card)) return;
    e.preventDefault(); e.stopPropagation();
    putSticker(app, card, e.clientX, e.clientY, app.mem.armed); app.mem.armed = null; app.root.classList.remove('is-armed');
  }, true);
  document.addEventListener('dragover', e => { if ([...(e.dataTransfer && e.dataTransfer.types || [])].includes('text/gw-sticker') && e.target.closest && e.target.closest('.card[data-card]')) e.preventDefault(); });
  document.addEventListener('drop', e => { const k = e.dataTransfer && e.dataTransfer.getData('text/gw-sticker'); const card = k && e.target.closest && e.target.closest('.card[data-card]'); if (!card) return; e.preventDefault(); putSticker(GW.app, card, e.clientX, e.clientY, k); });
  document.addEventListener('keydown', e => { const app = GW.app; if (e.key === 'Escape' && app && app.mem.armed) { app.mem.armed = null; app.root.classList.remove('is-armed'); app.toast('Sticker put away.'); e.stopPropagation(); } }, true);
  function putSticker(app, card, x, y, k) {
    const id = card.dataset.card, r = card.getBoundingClientRect(), d = GW.card.d(id);
    if (d.stickers.length >= 30) { app.toast('A card holds up to 30 stickers.'); return; }
    d.stickers.push({ k, x: Math.round((x - r.left) / r.width * 100), y: Math.round((y - r.top) / r.height * 100), r: Math.round(Math.random() * 30 - 15) });
    GW.cards[id].stickers = d.stickers; app.update('body'); app.toast('Sticker added.', () => { d.stickers.pop(); app.update('body'); });
  }
})();
