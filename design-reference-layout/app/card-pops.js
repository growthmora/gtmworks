/* gtmworks · round 2 · every popover the card window opens. Built on .pop, .mi, .frow, .swatches and motion.css. */
(function () {
  const GW = window.GW, esc = GW.esc, icon = GW.icon, mi = GW.mi, A = GW.acts, P = GW.pops, H = GW.h, C = GW.card;
  GW.powerups = GW.powerups || { fields: true, voting: true, aging: false, calendar: true, map: true };
  const cid = (app, arg) => H.cardIdOf(app, arg);
  const d = (app, arg) => C.d(cid(app, arg));
  const head = H.head, back = H.back;
  const lvl = (a, arg) => (arg && typeof arg === 'object' && 'level' in arg ? arg.level : (a && a.dataset && a.dataset.level)) || null;
  const swapBack = to => `<div class="pop-head"><button class="btn btn-icon btn-sm m-press" data-act="popSwap" data-arg="${to}" data-back aria-label="Back">${icon('chevl')}</button>`;
  /* open another panel from the same anchor, keeping a way back */
  A.popSwap = (app, el, arg) => { const a = app.pop && app.pop.anchor, k = typeof el === 'string' ? el : el.dataset.arg, ar = arg || (app.pop && { id: cid(app, app.pop.arg) }); app.closePop(false); app.openPop(k, a, ar); };
  const swap = (app, k, arg) => A.popSwap(app, k, arg);
  const sw = (on, act, arg, label, sub) => `<button class="mi${sub ? ' mi-tall' : ''} m-press" role="menuitemcheckbox" aria-checked="${!!on}" data-act="${act}" data-arg="${esc(arg)}"><span class="mi-label${sub ? ' mi-two' : ''}">${sub ? `<span>${label}</span><span class="sub" style="white-space:normal">${sub}</span>` : label}</span><span class="switch" aria-hidden="true"></span></button>`;
  const dateIn = (id, v, lab, dataAttr = '') => `<input class="input" id="${id}" type="date" value="${esc(v || '')}" aria-label="${lab}" ${dataAttr}>`;

  /* ═════ Add to card ═════ */
  Object.assign(P, {
    cardAdd: (app, a) => ({ label: 'Add to card', cls: 'pop-w-280', html: `${head('Add to card')}<div class="pop-body">
      ${[['labels', 'Labels', 'tag', 'L'], ['dates', 'Dates', 'clock', 'D'], ['checklistAdd', 'Checklist', 'checksq', '−'], ['members', 'Members', 'user', 'M'], ['attach', 'Attachment', 'clip'], ['cover', 'Cover', 'image'], ['fieldsPop', 'Custom Fields', 'field'], ['location', 'Location', 'pinmap'], ['stickers', 'Stickers', 'smile']].map(([k, n, i, kb]) => mi({ n, i, k: kb, act: 'popSwap', arg: k })).join('')}
      <div class="menu-sep"></div>${mi({ n: (GW.cards[app.s.card].m || []).includes(GW.me) ? 'Leave' : 'Join', i: 'user', k: 'Space', act: 'joinCardPop' })}${mi({ n: GW.cards[app.s.card].watch ? 'Stop watching' : 'Watch', i: 'eye', k: 'S', act: 'watchCardPop' })}</div>` }),

    /* ═════ Members ═════ */
    members: (app, a, arg) => {
      const id = cid(app, arg), c = GW.cards[id], q = (app.mem.memQ || '').toLowerCase();
      const ppl = GW.boardInfo.members.map(m => m.id).filter(k => !q || GW.people[k].n.toLowerCase().includes(q));
      return { label: 'Members', role: 'dialog', cls: 'pop-w-300', focus: 'input', html: `${head('Members')}<div class="pop-pad">
        <input class="input" type="search" placeholder="Search members" aria-label="Search members" value="${esc(app.mem.memQ || '')}" data-q="memQ">
        <div class="field-label">Board members</div>
        ${ppl.map(k => `<button class="frow m-press" role="menuitemcheckbox" aria-checked="${(c.m || []).includes(k)}" data-act="memToggle" data-arg="${id}|${k}">${GW.av(k)}<span class="grow">${GW.people[k].n}</span><span class="muted t-12">${GW.people[k].r}</span>${(c.m || []).includes(k) ? icon('check', 14) : '<span style="width:14px"></span>'}</button>`).join('') || '<p class="muted">Nothing matches that.</p>'}</div>`,
        onOpen: liveQ('memQ'), onClose: a2 => { a2.mem.memQ = ''; } };
    },
    memberCard: (app, a, arg) => {
      const k = a.dataset.person, p = GW.people[k], m = GW.boardInfo.members.find(x => x.id === k) || { role: 'Member' };
      if (lvl(a, arg) === 'remove') return { label: 'Remove from board', role: 'dialog', cls: 'pop-w-300', html: `${back('Remove ' + p.n + '?')}<div class="pop-pad"><p class="ink2">${p.n} leaves Content Calendar and comes off its cards. They keep their gtmworks account.</p><button class="btn btn-danger btn-fill m-press" data-act="removeMember" data-arg="${k}">Remove from board</button></div>` };
      return { label: p.n, role: 'dialog', cls: 'pop-w-280', html: `<div class="pop-pad" style="flex-direction:row;align-items:center">${GW.av(k, 40)}<div class="od-field"><span class="semi t-14">${p.full || p.n}</span><span class="muted t-12">@${k} · ${m.role} on this board · ${p.r} in PQ Learning</span></div></div><div class="pop-body">${mi({ n: 'View profile', i: 'user', act: 'toastArg', arg: `${p.n}’s profile opens in Settings › Members.` })}${k === 'omar' ? '' : mi({ n: 'Remove from board', i: 'x', danger: true, act: 'popLevel', arg: 'remove' })}</div>` };
    },

    /* ═════ Labels: list, edit, create; 30 colours + none; colour-blind mode ═════ */
    labels: (app, a, arg) => {
      const id = cid(app, arg), c = GW.cards[id] || { l: [] }, onCard = !!GW.cards[id], level = lvl(a, arg);
      if (level === 'edit' || level === 'create') {
        const L = level === 'edit' ? GW.label(arg.lid) : null;
        if (level === 'edit' && !L) return { label: 'Label', html: `${back('Edit label')}<div class="pop-pad"><p class="err">${icon('info')}That label was deleted meanwhile, so nothing was saved.</p></div>` };
        const f = (app.mem.lbForm = app.mem.lbForm && app.mem.lbForm.for === (L ? L.id : 'new') ? app.mem.lbForm : { for: L ? L.id : 'new', n: L ? L.n : (app.mem.lbQ || ''), c: L ? L.c : 'green-2', del: false });
        return { label: L ? 'Edit label' : 'Create a label', role: 'dialog', cls: 'pop-w-320', focus: 'input', html: `${back(L ? 'Edit label' : 'Create a label')}<div class="pop-pad">
          <div class="lb-preview">${GW.lblChip({ n: f.n || '', c: f.c }, ' is-named')}</div>
          <div class="od-field"><label class="field-label" for="lb-n">Title</label><input class="input" id="lb-n" maxlength="100" value="${esc(f.n)}" data-lb-name></div>
          <div class="od-field"><span class="field-label">Select a colour</span><div class="swatches" role="radiogroup" aria-label="Colour">${GW.palette.map(p => `<button class="swatch m-press" role="radio" style="--c:${GW.lblColor(p)}" data-hue="${p.split('-')[0]}" aria-checked="${f.c === p}" aria-pressed="${f.c === p}" data-act="lbColour" data-arg="${p}" aria-label="${p.replace('-1', ', subtle').replace('-2', '').replace('-3', ', bold')}"></button>`).join('')}</div>
            <button class="btn btn-sm m-press" data-act="lbColour" data-arg="none" aria-pressed="${f.c === 'none'}" style="align-self:flex-start">${icon('x', 14)}No colour</button></div>
          ${f.del ? `<div class="err" role="alert">${icon('info')}<span>Delete “${esc(L.n)}”? It comes off every card. There is no undo. <button class="linkbtn" data-act="lbDelete" data-arg="${L.id}">Delete</button></span></div>` : ''}
          <div class="od-row"><button class="btn btn-solid m-press" data-act="lbSave" data-arg="${id}">${L ? 'Save' : 'Create'}</button>${L ? `<span class="grow"></span><button class="btn btn-danger m-press" data-act="lbAskDelete">Delete</button>` : ''}</div></div>`,
          onOpen(el, a2) { const i = el.querySelector('[data-lb-name]'); i.addEventListener('input', () => { a2.mem.lbForm.n = i.value; el.querySelector('.lb-preview span span').textContent = i.value || ' '; }); i.addEventListener('keydown', e => { if (e.key === 'Enter') A.lbSave(a2, { dataset: { arg: id } }); }); } };
      }
      const q = (app.mem.lbQ || '').toLowerCase();
      return { label: 'Labels', role: 'dialog', cls: 'pop-w-300', focus: 'input', html: `${head('Labels', `<button class="btn btn-icon btn-sm m-press" data-act="closePopBtn" aria-label="Close">${icon('x')}</button>`)}<div class="pop-pad">
        <input class="input" type="search" placeholder="Search labels…" aria-label="Search labels" value="${esc(app.mem.lbQ || '')}" data-q="lbQ">
        <div class="field-label">Labels</div>
        <div style="display:flex;flex-direction:column;gap:4px">${GW.labels.filter(L => !q || (L.n || '').toLowerCase().includes(q)).map(L => `<div class="lb-row">${onCard ? `<input type="checkbox" class="check" ${(c.l || []).includes(L.id) ? 'checked' : ''} data-act="lbToggle" data-arg="${id}|${L.id}" aria-label="${esc(L.n || 'No name')}">` : ''}<button class="lb-pick m-press" data-act="${onCard ? 'lbToggleRow' : 'lbEdit'}" data-arg="${onCard ? id + '|' : ''}${L.id}" tabindex="-1">${GW.lblChip(L, ' is-named')}</button><button class="btn btn-icon btn-sm m-press" data-act="lbEdit" data-arg="${L.id}" aria-label="Edit the label ${esc(L.n || L.c)}">${icon('pen', 14)}</button></div>`).join('') || '<p class="muted">No label matches. Create it below.</p>'}</div>
        <button class="btn btn-fill m-press" data-act="popLevel" data-arg="create">Create a new label</button>
        ${GW.cbLink ? GW.cbLink() : ''}
        ${sw(app.s.labelNames, 'lbNames', '', 'Show label names on cards <span class="kbd">;</span>')}</div>`,
        onOpen: liveQ('lbQ'), onClose: a2 => { a2.mem.lbQ = ''; a2.mem.lbForm = null; } };
    },

    /* ═════ Dates: month calendar, start, due + time, repeats, 9 reminders ═════ */
    dates: (app, a, arg) => {
      const id = cid(app, arg), dd = d(app, arg).dates;
      const s = (app.mem.dp = app.mem.dp && app.mem.dp.id === id ? app.mem.dp : {
        id, startOn: !!(dd && dd.start), dueOn: !dd || !!dd.due, start: dd && dd.start || '', due: dd && dd.due || '2026-12-18', time: dd && dd.time || '12:00',
        repeat: dd ? dd.repeat : 'Never', reminder: dd ? dd.reminder : '1 day before', focus: 'due', month: C.iso((dd && (dd.due || dd.start)) || '2026-12-18'), err: '' });
      const m = new Date(s.month.getFullYear(), s.month.getMonth(), 1), first = (m.getDay() + 6) % 7, days = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
      const cells = []; for (let i = 0; i < 42; i++) { const dt = new Date(m.getFullYear(), m.getMonth(), i - first + 1); cells.push(dt); }
      const iso = C.toIso, inRange = x => s.startOn && s.dueOn && s.start && s.due && x > s.start && x < s.due;
      return { label: 'Dates', role: 'dialog', cls: 'pop-w-320', focus: '.cal-day[tabindex="0"]', html: `${head('Dates')}<div class="pop-pad">
        <div class="cal">
          <div class="cal-head"><button class="btn btn-icon btn-sm m-press" data-act="dpMonth" data-arg="-1" aria-label="Previous month">${icon('chevl', 14)}</button><span class="grow semi" style="text-align:center">${m.toLocaleString('en', { month: 'long', year: 'numeric' })}</span><button class="btn btn-icon btn-sm m-press" data-act="dpMonth" data-arg="1" aria-label="Next month">${icon('chevr', 14)}</button></div>
          <div class="cal-grid" role="grid" aria-label="Pick a day; it fills the ${s.focus === 'start' ? 'start' : 'due'} date">${['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(x => `<span class="cal-wd" aria-hidden="true">${x}</span>`).join('')}
            ${cells.map(dt => { const v = iso(dt), out = dt.getMonth() !== m.getMonth(), sel = (s.startOn && v === s.start) || (s.dueOn && v === s.due), focus = v === (s.focus === 'start' ? (s.start || s.due) : s.due) || (!s.due && v === '2026-12-17'); return `<button class="cal-day m-press${out ? ' is-out' : ''}${v === '2026-12-17' ? ' is-today' : ''}${inRange(v) ? ' is-range' : ''}" role="gridcell" aria-selected="${sel}" data-act="dpDay" data-arg="${v}" tabindex="${focus ? 0 : -1}" aria-label="${dt.toDateString()}">${dt.getDate()}</button>`; }).join('')}</div>
        </div>
        <div class="od-field"><span class="field-label">Start date</span><div class="od-row"><input type="checkbox" class="check" ${s.startOn ? 'checked' : ''} data-act="dpToggle" data-arg="start" aria-label="Use a start date">${dateIn('dp-s', s.startOn ? s.start : '', 'Start date', `data-dp="start" ${s.startOn ? '' : 'disabled'}`)}</div></div>
        <div class="od-field"><span class="field-label">Due date</span><div class="od-row"><input type="checkbox" class="check" ${s.dueOn ? 'checked' : ''} data-act="dpToggle" data-arg="due" aria-label="Use a due date">${dateIn('dp-d', s.dueOn ? s.due : '', 'Due date', `data-dp="due" ${s.dueOn ? '' : 'disabled'}`)}<input class="input" type="time" value="${esc(s.time)}" data-dp="time" aria-label="Due time" style="width:112px" ${s.dueOn ? '' : 'disabled'}></div></div>
        <div class="od-field"><label class="field-label" for="dp-r">Repeats</label><select class="input" id="dp-r" data-dp="repeat">${['Never', 'Every day', 'Every week', 'Every month', 'Every year'].map(x => `<option${x === s.repeat ? ' selected' : ''}>${x}</option>`).join('')}</select></div>
        <div class="od-field"><label class="field-label" for="dp-m">Set due date reminder</label><select class="input" id="dp-m" data-dp="reminder" aria-describedby="dp-mh">${['None', 'At the time', '5 minutes before', '10 minutes before', '15 minutes before', '1 hour before', '2 hours before', '1 day before', '2 days before'].map(x => `<option${x === s.reminder ? ' selected' : ''}>${x}</option>`).join('')}</select><span class="muted t-12" id="dp-mh">The reminder reaches the card’s members and watchers.</span></div>
        ${s.err ? `<p class="field-error" role="alert">${esc(s.err)}</p>` : ''}
        <div class="od-row"><button class="btn btn-solid m-press" data-act="dpSave" data-arg="${id}">Save</button><button class="btn m-press" data-act="dpRemove" data-arg="${id}">Remove</button></div></div>`,
        onOpen(el, a2) {
          el.querySelectorAll('[data-dp]').forEach(i => { i.addEventListener('focus', () => { if (i.dataset.dp === 'start' || i.dataset.dp === 'due') a2.mem.dp.focus = i.dataset.dp; }); i.addEventListener('change', () => { a2.mem.dp[i.dataset.dp] = i.value; if ((i.dataset.dp === 'start' || i.dataset.dp === 'due') && i.value) a2.mem.dp.month = C.iso(i.value); a2.refreshPop(); }); });
          el.querySelector('.cal-grid').addEventListener('keydown', e => { const k = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]; if (!k) return; e.preventDefault(); const days = [...el.querySelectorAll('.cal-day')], i = days.indexOf(document.activeElement); const n = days[i + k]; if (n) { days.forEach(x => x.tabIndex = -1); n.tabIndex = 0; n.focus(); } });
        }, onClose: a2 => { a2.mem.dp = null; } };
    },

    /* ═════ Checklists ═════ */
    checklistAdd: (app, a, arg) => {
      const id = cid(app, arg), level = lvl(a, arg), ai = app.mem.clAi;
      const groups = Object.entries(GW.cardDetail).filter(([, x]) => x.checklists && x.checklists.length);
      if (level === 'ai') return { label: 'Suggest a checklist', role: 'dialog', cls: 'pop-w-320', focus: 'textarea', html: `${back('Suggest a checklist')}<div class="pop-pad">
        <div class="od-field"><label class="field-label" for="cl-ai">Describe it (optional)</label><textarea class="textarea" id="cl-ai" placeholder="For example: steps to publish a reel">${esc(ai && ai.q || '')}</textarea></div>
        ${ai && ai.s === 'working' ? `<div class="ask-result" aria-busy="true"><span class="skel m-skel" style="width:80%"></span><span class="skel m-skel" style="width:60%"></span></div>` : ai && ai.s === 'done' ? `<div class="ask-result">${ai.items.map(x => `<p>☐ ${esc(x)}</p>`).join('')}<div class="od-row"><button class="btn btn-sm btn-solid m-press" data-act="clAiAdd" data-arg="${id}">Add</button><button class="btn btn-sm m-press" data-act="clAiDismiss">Dismiss</button></div></div>` : ''}
        <button class="btn btn-fill m-press" data-act="clAiRun" ${ai && ai.s === 'working' ? 'disabled' : ''} style="align-self:flex-start">${GW.orb('lead', 14)}Suggest</button></div>`, onClose: a2 => { a2.mem.clAi = null; } };
      return { label: 'Add checklist', role: 'dialog', cls: 'pop-w-300', focus: 'input', html: `${head('Add checklist')}<div class="pop-pad">
        <div class="od-field"><label class="field-label" for="cl-t">Title</label><input class="input" id="cl-t" value="Checklist" data-cl-title></div>
        <div class="od-field"><label class="field-label" for="cl-c">Copy items from…</label><select class="input" id="cl-c" data-cl-copy><option value="">(none)</option>${groups.map(([k, x]) => `<optgroup label="${esc(GW.cards[k].t)}">${x.checklists.map((cl, i) => `<option value="${k}|${i}">${esc(cl.n)} · ${cl.items.length} items</option>`).join('')}</optgroup>`).join('')}</select></div>
        <div class="od-row"><button class="btn btn-solid m-press" data-act="clAdd" data-arg="${id}">Add</button><span class="grow"></span><button class="btn m-press" data-act="popLevel" data-arg="ai">${GW.orb('lead', 14)}Suggest a checklist</button></div></div>`,
        onOpen(el, a2) { const i = el.querySelector('[data-cl-title]'); i.select(); i.addEventListener('keydown', e => { if (e.key === 'Enter') A.clAdd(a2, { dataset: { arg: id } }); }); } };
    },
    checklistDelete: (app, a) => { const ci = +a.dataset.cl, cl = C.d(app.s.card).checklists[ci]; return { label: 'Delete checklist', role: 'dialog', cls: 'pop-w-280', html: `${head('Delete “' + cl.n + '”?')}<div class="pop-pad"><p class="ink2">Deleting a checklist is permanent. There is no undo.</p><button class="btn btn-danger btn-fill m-press" data-act="clDelete" data-arg="${ci}">Delete checklist</button></div>` }; },
    itemDue: (app, a) => { const [ci, i] = a.dataset.item.split('|').map(Number), it = C.d(app.s.card).checklists[ci].items[i]; return { label: 'Item due date', role: 'dialog', cls: 'pop-w-280', focus: 'input', html: `${head('Due date')}<div class="pop-pad"><div class="od-row">${dateIn('id-d', it.due || '2026-12-18', 'Due date', 'data-item-due')}<input class="input" type="time" value="${esc(it.time || '12:00')}" aria-label="Due time" data-item-time style="width:104px"></div><p class="muted t-12">A reminder goes a day before to the item’s person, or to the card’s members.</p><div class="od-row"><button class="btn btn-solid m-press" data-act="itemDueSave" data-arg="${ci}|${i}">Save</button><button class="btn m-press" data-act="itemDueRemove" data-arg="${ci}|${i}">Remove</button></div></div>` }; },
    itemAssign: (app, a) => { const [ci, i] = a.dataset.item.split('|').map(Number), it = C.d(app.s.card).checklists[ci].items[i], q = (app.mem.iaQ || '').toLowerCase(); return { label: 'Assign', role: 'dialog', cls: 'pop-w-280', focus: 'input', html: `${head('Assign')}<div class="pop-pad"><input class="input" type="search" placeholder="Search members" aria-label="Search members" value="${esc(app.mem.iaQ || '')}" data-q="iaQ">${GW.boardInfo.members.map(m => m.id).filter(k => !q || GW.people[k].n.toLowerCase().includes(q)).map(k => `<button class="frow m-press" role="menuitemradio" aria-checked="${it.who === k}" data-act="itemAssignGo" data-arg="${ci}|${i}|${k}">${GW.av(k)}<span class="grow">${GW.people[k].n}</span>${it.who === k ? icon('check', 14) : ''}</button>`).join('') || '<p class="muted">Nothing matches that.</p>'}${it.who ? `<button class="btn m-press" data-act="itemAssignGo" data-arg="${ci}|${i}|" style="align-self:flex-start">Remove member</button>` : ''}</div>`, onOpen: liveQ('iaQ'), onClose: a2 => { a2.mem.iaQ = ''; } }; },
    itemMore: (app, a) => { const it = a.dataset.item; return { label: 'Item actions', html: `<div class="pop-body">${mi({ n: 'Convert to card', i: 'checksq', act: 'itemConvert', arg: it })}${mi({ n: 'Move up', i: 'chevu', k: 'Alt ↑', act: 'itemMove', arg: it + '|-1' })}${mi({ n: 'Move down', i: 'chevd', k: 'Alt ↓', act: 'itemMove', arg: it + '|1' })}<div class="menu-sep"></div>${mi({ n: 'Delete', i: 'trash', danger: true, act: 'itemDelete', arg: it })}</div>` }; },

    /* ═════ Attach: file, link with preview, recent search ═════ */
    attach: (app, a, arg) => {
      const id = cid(app, arg), q = app.mem.atQ || '', isUrl = /^https?:\/\/\S+\.\S+/.test(q.trim()), looksUrl = /^(https?:|www\.)|:\/\/|^\S+\.\S+$/.test(q.trim()) || (/\./.test(q) && /\s/.test(q.trim()) && /^(https?|www)/i.test(q.trim()));
      const recent = GW.recent.filter(r => !q || (!looksUrl && r.n.toLowerCase().includes(q.toLowerCase())));
      let host = ''; try { host = isUrl ? new URL(q.trim()).hostname.replace(/^www\./, '') : ''; } catch (e) { /* not a link */ }
      return { label: 'Attach', role: 'dialog', cls: 'pop-w-320', focus: 'input', html: `${head('Attach')}<div class="pop-pad">
        <button class="btn btn-fill m-press" data-act="attFiles" style="align-self:flex-start">${icon('upload', 14)}Choose a file</button>
        <p class="muted t-12">You can also drag files onto the card or paste one. Up to 10 MB each.</p>
        <div class="od-field"><label class="field-label" for="at-q">Search or paste a link</label><input class="input" id="at-q" value="${esc(q)}" placeholder="Search recent cards and links, or paste a link" data-q="atQ" ${looksUrl && !isUrl && app.mem.atTried ? 'aria-invalid="true"' : ''}></div>
        ${isUrl ? `<div class="link-preview"><span class="thumb">${esc(host.slice(0, 1).toUpperCase())}</span><span class="od-field"><span class="semi">${esc(app.mem.atText || host)}</span><span class="muted t-12">${esc(host)}</span></span></div>
          <div class="od-field"><label class="field-label" for="at-t">Display text (optional)</label><input class="input" id="at-t" value="${esc(app.mem.atText || '')}" data-at-text></div>
          <button class="btn btn-solid m-press" data-act="attLink" data-arg="${id}" style="align-self:flex-start">Insert</button>`
        : looksUrl && (app.mem.atTried || /\s/.test(q.trim()) || /:\/\//.test(q) && !/^https?:\/\//.test(q.trim())) ? `<p class="field-error" role="alert">That doesn’t look like a link. Links start with https:// and have a dot, like https://pqlearn.example.</p>` : looksUrl ? `<button class="btn btn-fill m-press" data-act="attLink" data-arg="${id}" style="align-self:flex-start">Insert</button>` : ''}
        ${!looksUrl ? `<div class="field-label">Recent</div>${recent.map((r, i) => `<button class="frow m-press" data-act="attRecent" data-arg="${GW.recent.indexOf(r)}">${icon(r.kind === 'card' ? 'checksq' : r.kind === 'board' ? 'work' : 'link', 14)}<span class="grow" dir="auto">${esc(r.n)}</span><span class="muted t-12">${r.kind === 'card' ? 'Card' : r.kind === 'board' ? 'Board' : 'Link'}</span></button>`).join('') || `<p class="muted">No recent card or link matches “${esc(q)}”.</p>`}` : ''}</div>`,
        onOpen(el, a2) { liveQ('atQ')(el, a2); const t = el.querySelector('[data-at-text]'); if (t) t.addEventListener('input', () => { a2.mem.atText = t.value; el.querySelector('.link-preview .semi').textContent = t.value || host; }); },
        onClose: a2 => { a2.mem.atQ = ''; a2.mem.atText = ''; a2.mem.atTried = false; } };
    },
    attachMore: (app, a, arg) => {
      const aid = (arg && arg.aid) || a.dataset.att, at = C.d(app.s.card).attachments.find(x => x.id === aid), c = GW.cards[app.s.card];
      if (!at) return { label: 'Attachment', html: '<div class="pop-pad"><p class="muted">This attachment is gone.</p></div>' };
      if (lvl(a, arg) === 'delete') return { label: 'Delete attachment', role: 'dialog', cls: 'pop-w-280', html: `${back('Delete attachment?')}<div class="pop-pad"><p class="ink2">Deleting “${esc(at.n)}” is permanent. There is no undo.</p><button class="btn btn-danger btn-fill m-press" data-act="attDelete" data-arg="${aid}">Delete</button></div>` };
      const isCover = c.coverImg && c.coverImg.src === at.src;
      return { label: at.n, cls: 'pop-w-280', html: `<div class="pop-body">${at.kind === 'image' ? mi({ n: isCover ? 'Remove cover' : 'Make cover', i: 'image', act: 'attCover', arg: aid }) : ''}${mi({ n: 'Edit', i: 'pen', act: 'attEditGo', arg: aid })}${mi({ n: 'Comment', i: 'comment', act: 'attComment', arg: aid })}${at.kind === 'link' ? mi({ n: 'Copy link', i: 'link', act: 'toastArg', arg: 'Link copied.' }) : mi({ n: 'Download', i: 'upload', act: 'attDownloadPop', arg: aid })}<div class="menu-sep"></div>${mi({ n: 'Delete', i: 'trash', danger: true, act: 'popLevel', arg: 'delete' })}</div>` };
    },

    /* ═════ Cover ═════ */
    cover: (app, a, arg) => {
      const id = cid(app, arg), c = GW.cards[id], has = !!(c.cover || c.coverImg), imgs = C.d(id).attachments.filter(x => x.kind === 'image');
      const ph = app.mem.photo;
      return { label: 'Cover', role: 'dialog', cls: 'pop-w-320', html: `${head('Cover')}<div class="pop-pad">
        <div class="od-field"><span class="field-label">Size</span><div class="seg" role="group" aria-label="Cover size" ${has ? '' : 'title="Pick a colour or an image first."'}><button aria-pressed="${!c.coverFull}" data-act="coverSize" data-arg="half" ${has ? '' : 'disabled'}>Half</button><button aria-pressed="${!!c.coverFull}" data-act="coverSize" data-arg="full" ${has ? '' : 'disabled'}>Full</button></div>${has ? '' : '<span class="muted t-12">Pick a colour or an image first.</span>'}</div>
        ${has ? `<button class="btn btn-fill m-press" data-act="coverSet" data-arg="" style="align-self:flex-start">Remove cover</button>` : ''}
        <div class="field-label">Colours</div><div class="swatches">${GW.hues.map(h => `<button class="swatch m-press" style="--c:color-mix(in oklab, var(--lb-${h}-3) 38%, var(--bg-card))" aria-pressed="${c.cover === h && !c.coverImg}" data-act="coverSet" data-arg="${h}" aria-label="${h}"></button>`).join('')}</div>
        ${imgs.length ? `<div class="field-label">Attachments</div><div class="cover-imgs">${imgs.map(x => `<button class="cover-img m-press" aria-pressed="${c.coverImg && c.coverImg.src === x.src}" data-act="coverImg" data-arg="${x.id}" aria-label="Use ${esc(x.n)}"><img src="${x.src}" width="${x.w}" height="${x.h}" alt=""></button>`).join('')}</div>` : ''}
        <button class="btn m-press" data-act="coverUpload" style="align-self:flex-start">${icon('upload', 14)}Upload a cover image</button>
        ${GW.photoBlock ? GW.photoBlock(app, 'cover') : ''}
        <div class="od-field"><label class="field-label" for="ai-cv">Make a cover image with Lead</label><input class="input" id="ai-cv" placeholder="Describe the image (optional)"></div>
        ${app.mem.coverAi ? `<div class="err" role="alert">${icon('info')}<span>Lead can’t make images: no image model is connected. <button class="linkbtn" data-act="settingsArg" data-arg="Providers">Connect one in Providers</button></span></div>` : ''}
        <button class="btn btn-fill m-press" data-act="coverAi" style="align-self:flex-start">${GW.orb('lead', 14)}Make a cover image</button></div>`,
        onOpen(el, a2) { if (GW.photoBind) GW.photoBind(el, a2, 'cover'); },
        onClose: a2 => { a2.mem.photo = null; a2.mem.coverAi = false; } };
    },

    /* ═════ Custom Fields ═════ */
    fieldsPop: () => ({ label: 'Custom Fields', cls: 'pop-w-300', html: `${head('Custom Fields')}<div class="pop-body">${GW.powerups.fields ? GW.boardFields.map(f => `<button class="mi m-press" role="menuitem" data-act="fieldGo" data-arg="${f.id}">${icon({ text: 'desc', number: 'hash', date: 'calendar', checkbox: 'checksq', dropdown: 'chevd' }[f.type])}<span class="mi-label">${esc(f.n)}</span><span class="mi-hint">${{ text: 'Text', number: 'Number', date: 'Date', checkbox: 'Checkbox', dropdown: 'Dropdown' }[f.type]}</span></button>`).join('') : '<p class="muted" style="padding:8px">The Custom Fields Power-Up is off on this board.</p>'}<div class="menu-sep"></div>${mi({ n: 'Edit fields', i: 'sliders', act: 'openBoardPanel', arg: 'fields' })}</div>` }),
    fieldOptions: (app, a) => { const f = GW.boardFields.find(x => x.id === a.dataset.field), v = C.d(app.s.card).fields[f.id]; return { label: f.n, role: 'listbox', cls: 'pop-w-280', html: `<div class="pop-body">${f.options.map(o => `<button class="mi m-press" role="option" aria-selected="${v === o.id}" data-act="fieldPick" data-arg="${f.id}|${o.id}">${GW.lblChip({ n: o.n, c: o.c }, ' is-named')}<span class="grow"></span>${v === o.id ? icon('check', 14) : ''}</button>`).join('')}<div class="menu-sep"></div>${mi({ n: 'None', act: 'fieldPick', arg: f.id + '|' })}</div>` }; },

    /* ═════ Location (Map Power-Up) ═════ */
    location: (app) => {
      const s = app.mem.loc || { q: '', s: '' }, res = s.s === 'done' ? GW.places.filter(p => (p.n + ' ' + p.a).toLowerCase().includes(s.q.toLowerCase())) : [];
      return { label: 'Location', role: 'dialog', cls: 'pop-w-320', focus: 'input', html: `${head('Location')}<div class="pop-pad">
        ${GW.powerups.map && GW.mapCfg && GW.mapCfg.search === 'none' ? `<p class="refused">${icon('info')}<span>There is no place search on this server. Press the place on the map instead.</span></p><button class="locmap is-pick m-press" data-act="locMap" aria-label="Map of Cairo: press a place">${C.mapSvg(C.d(app.s.card).location)}</button>${C.d(app.s.card).location ? `<button class="btn m-press" data-act="removeLocation" style="align-self:flex-start">Remove location</button>` : ''}` : GW.powerups.map ? `<div class="od-row"><label class="sr-only" for="lc-q">Search for a place or address</label><input class="input grow" id="lc-q" placeholder="Search for a place or address" value="${esc(s.q)}" data-loc-q><button class="btn btn-fill btn-lg m-press" data-act="locSearch">Search</button></div>
        <p class="muted t-12" aria-live="polite">${s.s === 'busy' ? 'The place search is busy with another search. Try again in a moment.' : s.s === 'failed' ? 'The place search didn’t answer. Check the connection and try again.' : s.s === 'searching' ? 'Searching…' : s.s === 'done' ? (res.length ? `${res.length} place${res.length > 1 ? 's' : ''} found` : 'No place matches. Try a street or a district.') : 'Press Enter to search.'}</p>
        ${res.map(p => `<button class="frow m-press" data-act="locPick" data-arg="${GW.places.indexOf(p)}">${icon('pinmap', 14)}<span class="od-field grow"><span>${esc(p.n)}</span><span class="muted t-12">${esc(p.a)}</span></span></button>`).join('')}
        <span class="field-label">Or press the place on the map</span>
        <button class="locmap is-pick m-press" data-act="locMap" aria-label="Map of Cairo: press a place">${C.mapSvg(C.d(app.s.card).location)}</button>
        ${C.d(app.s.card).location ? `<button class="btn m-press" data-act="removeLocation" style="align-self:flex-start">Remove location</button>` : ''}` : '<p class="ink2">Location needs the Map Power-Up. Turn it on from Power-Ups at the foot of the card.</p>'}</div>`,
        onOpen(el, a2) { const i = el.querySelector('[data-loc-q]'); if (i) i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); a2.mem.loc = { q: i.value }; A.locSearch(a2); } }); },
        onClose: a2 => { a2.mem.loc = null; } };
    },

    /* ═════ Stickers ═════ */
    stickers: (app) => {
      const dd = C.d(app.s.card), mineSt = app.mem.ownStickers || [];
      return { label: 'Stickers', role: 'dialog', cls: 'pop-w-320', html: `${head('Stickers')}<div class="pop-pad">
        ${dd.stickers.length ? `<div class="field-label">On this card · ${dd.stickers.length} of 30</div>${dd.stickers.map((st, i) => `<div class="od-row sticker-row"><span class="sticker-chip">${GW.stickerGlyph(st)}</span><span class="grow"></span>${[['←', -1, 0], ['→', 1, 0], ['↑', 0, -1], ['↓', 0, 1]].map(([t, x, y]) => `<button class="btn btn-icon btn-sm m-press" data-act="stNudge" data-arg="${i}|${x}|${y}" aria-label="Nudge ${t === '←' ? 'left' : t === '→' ? 'right' : t === '↑' ? 'up' : 'down'}">${t}</button>`).join('')}<button class="btn btn-icon btn-sm m-press" data-act="stRotate" data-arg="${i}|-15" aria-label="Rotate left 15°">↺</button><button class="btn btn-icon btn-sm m-press" data-act="stRotate" data-arg="${i}|15" aria-label="Rotate right 15°">↻</button><button class="btn btn-icon btn-sm m-press" data-act="stOff" data-arg="${i}" aria-label="Take ${esc(st.k)} off">${icon('x', 14)}</button></div>`).join('')}<p class="muted t-12">Drag a sticker on the card front to move it.</p>` : ''}
        <div class="field-label">gtmworks stickers</div><div class="sticker-grid">${GW.stickerSet.map(s => `<button class="sticker-pick m-press" data-act="stAdd" data-arg="${s.k}" aria-label="Add ${s.n}" title="${s.n}">${GW.stickerGlyph(s)}</button>`).join('')}</div>
        <div class="field-label">Team pack</div><div class="sticker-grid">${GW.teamStickers.map(s => `<button class="sticker-pick m-press" data-act="stAdd" data-arg="${s.k}" aria-label="Add ${s.n}" title="${s.n}">${GW.stickerGlyph(s)}</button>`).join('')}</div>
        <div class="field-label">Your stickers</div>${mineSt.length ? `<div class="sticker-grid">${mineSt.map((s, i) => `<span class="own-sticker"><button class="sticker-pick m-press" data-act="stAddOwn" data-arg="${i}" aria-label="Add ${esc(s.n)}">${GW.stickerGlyph(s)}</button><button class="btn btn-icon btn-sm m-press" data-act="stDelOwn" data-arg="${i}" aria-label="Delete ${esc(s.n)} everywhere">${icon('trash', 12)}</button></span>`).join('')}</div>` : '<p class="muted t-12">None yet.</p>'}
        <button class="btn btn-fill m-press" data-act="stUpload" style="align-self:flex-start">${icon('upload', 14)}Upload a sticker</button></div>` };
    },

    /* ═════ Move · Copy · Mirror · Merge · Template · Share ═════ */
    moveCard: (app, a, arg) => {
      const id = cid(app, arg), mode = (arg && arg.mode) || 'move', l = H.listOf(id), dd = C.d(id), c = GW.cards[id];
      const st = (app.mem.mv = app.mem.mv && app.mem.mv.id === id && app.mem.mv.mode === mode ? app.mem.mv : { id, mode, board: 'cc', list: l ? l.id : GW.lists[0].id, pos: 'end', title: mode === 'copy' ? c.t : '', keep: { checklists: true, labels: true, members: true, attachments: true, comments: false, fields: true } });
      const tl = GW.lists.find(x => x.id === st.list) || GW.lists[0], n = tl.cards.length + (tl === l ? 0 : 1);
      const counts = { checklists: dd.checklists.length, labels: (c.l || []).length, members: (c.m || []).length, attachments: dd.attachments.length, comments: dd.comments.length, fields: Object.values(dd.fields).filter(v => v !== '' && v !== false).length };
      const title = mode === 'copy' ? 'Copy card' : mode === 'mirror' ? 'Mirror card' : 'Move card';
      return { label: title, role: 'dialog', cls: 'pop-w-320', focus: 'input, select', html: `${arg && arg.back ? swapBack(arg.back) + `<span class="pop-title">${title}</span></div>` : head(title)}<div class="pop-pad">
        ${mode === 'copy' ? `<div class="od-field"><label class="field-label" for="mv-t">Card title</label><textarea class="textarea" id="mv-t" rows="2" dir="auto" data-mv-title>${esc(st.title)}</textarea></div>
          ${Object.entries(counts).filter(([, v]) => v).length ? `<div class="field-label">Keep…</div>${Object.entries(counts).filter(([, v]) => v).map(([k, v]) => `<label class="frow"><input type="checkbox" class="check" ${st.keep[k] ? 'checked' : ''} data-act="mvKeep" data-arg="${k}">${{ checklists: 'Checklists', labels: 'Labels', members: 'Members', attachments: 'Attachments', comments: 'Comments', fields: 'Custom Fields' }[k]} (${v})</label>`).join('')}<p class="muted t-12">Stickers are always kept.</p>` : ''}
          <div class="field-label">Copy to…</div>` : mode === 'mirror' ? `<p class="ink2 t-12">A mirror shows this card on another list or board. Changes on either one show on both.</p><div class="field-label">Select destination</div>` : '<div class="field-label">Select destination</div>'}
        <div class="od-field"><label class="field-label" for="mv-b">Board</label><select class="input" id="mv-b" data-mv="board">${GW.boards.plan.map(b => `<option value="${b.id}"${b.id === st.board ? ' selected' : ''}>${esc(b.n)}</option>`).join('')}</select></div>
        ${st.board === 'cc' ? `<div class="od-row"><div class="od-field grow"><label class="field-label" for="mv-l">List</label><select class="input" id="mv-l" data-mv="list">${GW.lists.map(x => `<option value="${x.id}"${x.id === st.list ? ' selected' : ''}>${esc(x.n)}</option>`).join('')}</select></div><div class="od-field" style="width:96px"><label class="field-label" for="mv-p">Position</label><select class="input" id="mv-p" data-mv="pos">${Array.from({ length: n }, (_, i) => `<option value="${i}"${String(i) === String(st.pos) || (st.pos === 'end' && i === n - 1) ? ' selected' : ''}>${i + 1}</option>`).join('')}</select></div></div>` : `<p class="muted t-12">The card goes to the first list of that board, at the top.</p>`}
        <button class="btn btn-solid m-press" data-act="mvGo" data-arg="${id}" style="align-self:flex-start">${mode === 'copy' ? 'Create card' : mode === 'mirror' ? 'Mirror' : 'Move'}</button></div>`,
        onOpen(el, a2) { el.querySelectorAll('[data-mv]').forEach(s => s.addEventListener('change', () => { a2.mem.mv[s.dataset.mv] = s.value; if (s.dataset.mv !== 'pos') a2.mem.mv.pos = 'end'; a2.refreshPop(); })); const t = el.querySelector('[data-mv-title]'); if (t) { t.addEventListener('input', () => { a2.mem.mv.title = t.value; }); t.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); A.mvGo(a2, { dataset: { arg: id } }); } }); } },
        onClose: a2 => { a2.mem.mv = null; } };
    },
    merge: (app, a, arg) => {
      const id = cid(app, arg), q = (app.mem.mgQ || '').trim().toLowerCase(), pick = app.mem.mgPick;
      if (pick) { const o = GW.cards[pick]; return { label: 'Merge cards', role: 'dialog', cls: 'pop-w-320', html: `${swapBack('cardActions')}<span class="pop-title">Merge cards</span></div><div class="pop-pad"><p class="ink2">Merge “${esc(o.t)}” into this card? It is archived; its members, labels and votes move here${C.d(id).dates ? '' : ', and its dates too'}.</p><div class="od-row"><button class="btn btn-solid m-press" data-act="mgGo" data-arg="${id}">Merge</button><button class="btn m-press" data-act="mgPickClear">Choose another</button></div></div>` }; }
      const res = Object.keys(GW.cards).filter(k => k !== id && !GW.cards[k].sep && !GW.cards[k].archived && H.listOf(k) && (!q || GW.cards[k].t.toLowerCase().includes(q.replace(/^#/, '')) || ('#' + C.d(k).num) === q)).slice(0, 8);
      return { label: 'Merge cards', role: 'dialog', cls: 'pop-w-320', focus: 'input', html: `${swapBack('cardActions')}<span class="pop-title">Merge cards</span></div><div class="pop-pad"><input class="input" type="search" placeholder="Search by name or #number" aria-label="Search cards by name or number" value="${esc(app.mem.mgQ || '')}" data-q="mgQ">${res.map(k => `<button class="frow m-press" data-act="mgPick" data-arg="${k}"><span class="muted t-12">#${C.d(k).num}</span><span class="grow" dir="auto">${esc(GW.cards[k].t)}</span></button>`).join('') || '<p class="muted">No card matches that.</p>'}</div>`, onOpen: liveQ('mgQ'), onClose: a2 => { a2.mem.mgQ = ''; a2.mem.mgPick = null; } };
    },
    cardActions: (app, a, arg) => {
      const id = cid(app, arg), c = GW.cards[id];
      if (lvl(a, arg) === 'delete') return { label: 'Delete card', role: 'dialog', cls: 'pop-w-300', align: 'end', html: `${c.archived ? head('Delete card?') : back('Delete card?')}<div class="pop-pad"><p class="ink2">All its comments and activity go with it, and you can’t reopen it. There is no undo.${c.archived ? '' : ' To keep it out of sight instead, archive it.'}</p><button class="btn btn-danger btn-fill m-press" data-act="deleteCardGo" data-arg="${id}">Delete for good</button></div>` };
      if (c.archived) return { label: 'Card actions', cls: 'pop-w-280', align: 'end', html: `<div class="pop-body">${mi({ n: 'Restore', i: 'refresh', act: 'restoreCard' })}${mi({ n: 'Send to board', i: 'work', act: 'restoreCard', arg: 'send' })}<div class="menu-sep"></div>${mi({ n: 'Delete', i: 'trash', danger: true, act: 'popLevel', arg: 'delete' })}</div>` };
      const joined = (c.m || []).includes(GW.me);
      return { label: 'Card actions', cls: 'pop-w-280', align: 'end', html: `<div class="pop-body">
        ${mi({ n: joined ? 'Leave' : 'Join', i: 'user', k: 'Space', act: 'joinCardPop' })}${GW.mi({ n: 'Watch', i: 'eye', toggle: true, on: !!c.watch, act: 'watchCardPop' })}
        <div class="menu-sep"></div>${mi({ n: 'Move', i: 'move', act: 'popSwapMode', arg: 'move' })}${mi({ n: 'Copy', i: 'copy', act: 'popSwapMode', arg: 'copy' })}${mi({ n: 'Mirror', i: 'mirror', act: 'popSwapMode', arg: 'mirror' })}${mi({ n: c.tpl ? 'Convert to card' : 'Make template', i: 'template', act: 'tplToggle' })}${mi({ n: 'Merge cards', i: 'merge', act: 'popSwap', arg: 'merge' })}
        <div class="menu-sep"></div>${mi({ n: 'Share and more…', i: 'upload', act: 'popSwapBack', arg: 'shareCard' })}
        <div class="menu-sep"></div>${mi({ n: 'Archive', i: 'archive', k: 'C', act: 'archiveCard' })}${mi({ n: 'Delete', i: 'trash', danger: true, act: 'popLevel', arg: 'delete' })}</div>` };
    },
    fromTemplate: (app, a, arg) => {
      const id = cid(app, arg), c = GW.cards[id], st = (app.mem.ft = app.mem.ft || { t: c.t.replace(/template/i, '').trim() || 'New card', list: (H.listOf(id) || GW.lists[0]).id, keep: { checklists: true, labels: true, members: false, fields: true } });
      return { label: 'Create card from template', role: 'dialog', cls: 'pop-w-320', focus: 'textarea', html: `${head('Create card from template')}<div class="pop-pad">
        <div class="od-field"><label class="field-label" for="ft-t">Title</label><textarea class="textarea" id="ft-t" rows="2" dir="auto" data-ft-title>${esc(st.t)}</textarea></div>
        <div class="field-label">Keep…</div>${Object.keys(st.keep).map(k => `<label class="frow"><input type="checkbox" class="check" ${st.keep[k] ? 'checked' : ''} data-act="ftKeep" data-arg="${k}">${k === 'fields' ? 'Custom Fields' : k[0].toUpperCase() + k.slice(1)}</label>`).join('')}
        <div class="od-field"><label class="field-label" for="ft-l">List</label><select class="input" id="ft-l" data-ft-list>${GW.lists.map(x => `<option value="${x.id}"${x.id === st.list ? ' selected' : ''}>${esc(x.n)}</option>`).join('')}</select></div>
        <button class="btn btn-solid m-press" data-act="ftGo" data-arg="${id}" style="align-self:flex-start">Create card</button></div>`,
        onOpen(el, a2) { el.querySelector('[data-ft-title]').addEventListener('input', e => { a2.mem.ft.t = e.target.value; }); el.querySelector('[data-ft-list]').addEventListener('change', e => { a2.mem.ft.list = e.target.value; }); }, onClose: a2 => { a2.mem.ft = null; } };
    },
    shareCard: (app, a, arg) => {
      const id = cid(app, arg), dd = C.d(id), link = `https://gtmworks.app/c/${dd.num}`;
      return { label: 'Share and more', role: 'dialog', cls: 'pop-w-320', align: 'end', html: `${arg && arg.back ? swapBack(arg.back) + '<span class="pop-title">Share and more…</span></div>' : head('Share and more…')}<div class="pop-pad">
        <div class="od-row"><button class="btn btn-fill m-press" data-act="printCard">${icon('upload', 14)}Print…</button><button class="btn btn-fill m-press" data-act="exportCard" data-arg="${id}">Export JSON</button></div>
        <div class="od-field"><label class="field-label" for="sh-l">Link to this card</label><div class="od-row"><input class="input" id="sh-l" readonly value="${link}"><button class="btn btn-fill btn-lg m-press" data-act="copyText" data-arg="${link}">Copy</button></div></div>
        <button class="btn m-press" data-act="qrToggle" aria-expanded="${!!app.mem.qr}" style="align-self:flex-start">${app.mem.qr ? 'Hide QR code' : 'Show QR code'}</button>
        ${app.mem.qr ? `<div class="qr-box">${GW.qrSvg(link)}<span class="muted t-11">${GW.boardInfo.vis === 'Public' ? 'This board is public: anyone who scans it can open the card.' : 'Only people who can see this board can open the card.'}</span><button class="btn btn-sm m-press" data-act="qrDownload" data-arg="${link}|card-${dd.num}-qr.svg">Download</button></div>` : ''}
        <div class="od-field"><label class="field-label" for="sh-e">Embed this card</label><textarea class="textarea" id="sh-e" readonly rows="2">&lt;iframe src="${link}/embed" width="400" height="300" frameborder="0"&gt;&lt;/iframe&gt;</textarea><button class="btn btn-sm btn-fill m-press" data-act="copyText" data-arg='<iframe src="${link}/embed" width="400" height="300" frameborder="0"></iframe>' style="align-self:flex-start">Copy embed code</button></div>
        ${GW.boardInfo.email ? `<div class="od-field"><label class="field-label" for="sh-m">Email for this card</label><div class="od-row"><input class="input" id="sh-m" readonly value="c${dd.num}+${GW.boardInfo.email}"><button class="btn btn-fill btn-lg m-press" data-act="copyText" data-arg="c${dd.num}+${GW.boardInfo.email}">Copy</button></div><span class="muted t-12">An email to this address becomes a comment.</span></div>` : ''}
        <p class="muted t-12">Card #${dd.num} · Added ${esc(dd.added)}</p></div>`, onClose: a2 => { a2.mem.qr = false; } };
    },

    /* ═════ Power-Ups and Automation at the card's foot ═════ */
    cardPowerups: () => ({ label: 'Power-Ups on this card', cls: 'pop-w-300', html: `${head('Power-Ups')}<div class="pop-body">${[['fields', 'Custom Fields'], ['voting', 'Voting'], ['aging', 'Card aging'], ['calendar', 'Calendar sync'], ['map', 'Map']].map(([k, n]) => `<button class="mi m-press" role="menuitemcheckbox" aria-checked="${!!GW.powerups[k]}" data-act="puToggle" data-arg="${k}"><span class="mi-label">${n}</span><span class="mi-hint">${GW.powerups[k] ? 'On' : 'Off'}</span><span class="switch" aria-hidden="true"></span></button>`).join('')}<div class="menu-sep"></div>${mi({ n: 'Stickers', i: 'smile', act: 'popSwap', arg: 'stickers' })}${mi({ n: 'Open the board’s Power-Ups', i: 'plug', act: 'openPowerUps', arg: 'enabled' })}</div>` }),
    cardAutomations: (app, a, arg) => {
      const dd = C.d(app.s.card);
      if (lvl(a, arg) === 'add') { const f = (app.mem.btnForm = app.mem.btnForm || { t: '', icon: 'bolt', act: 'review', close: false }); return { label: 'Add a card button', role: 'dialog', cls: 'pop-w-320', focus: 'input', html: `${a.dataset.level ? head('Add a card button') : back('Add a card button')}<div class="pop-pad">
        <div class="od-field"><label class="field-label" for="bt-t">Title</label><input class="input" id="bt-t" value="${esc(f.t)}" placeholder="For example: Ready for Mona" data-bt-t></div>
        <div class="od-field"><span class="field-label">Icon</span><div class="sticker-grid">${['bolt', 'check', 'star', 'flag', 'clock', 'user', 'move', 'tag', 'archive', 'mail', 'calendar', 'sparkle'].map(i => `<button class="sticker-pick m-press" aria-pressed="${f.icon === i}" data-act="btIcon" data-arg="${i}" aria-label="${i}">${icon(i)}</button>`).join('')}</div></div>
        <div class="od-field"><label class="field-label" for="bt-a">When pressed</label><select class="input" id="bt-a" data-bt-a>${[['review', 'Move the card to Review'], ['mona', 'Add Mona to the card'], ['due', 'Set the due date to next Friday'], ['done', 'Mark the card complete']].map(([v, n]) => `<option value="${v}"${f.act === v ? ' selected' : ''}>${n}</option>`).join('')}</select></div>
        <label class="frow"><input type="checkbox" class="check" ${f.close ? 'checked' : ''} data-act="btClose">Close the card after running</label>
        <button class="btn btn-solid m-press" data-act="btSave" style="align-self:flex-start">Save button</button></div>`,
        onOpen(el, a2) { el.querySelector('[data-bt-t]').addEventListener('input', e => { a2.mem.btnForm.t = e.target.value; }); el.querySelector('[data-bt-a]').addEventListener('change', e => { a2.mem.btnForm.act = e.target.value; }); }, onClose: a2 => { a2.mem.btnForm = null; } }; }
      return { label: 'Automations on this card', cls: 'pop-w-320', html: `${head('Automation')}<div class="pop-body"><div class="menu-label">Card buttons</div>${dd.buttons.map((n, i) => mi({ n, i: 'bolt', act: 'runButtonPop', arg: i })).join('') || '<p class="muted" style="padding:4px 8px">No card buttons yet.</p>'}${mi({ n: 'Add button', i: 'plus', act: 'popLevel', arg: 'add' })}<div class="menu-label">Rules that act on this card</div>${mi({ n: 'When a card moves to Review, add Mona', i: 'repeat', act: 'toastArg', arg: 'Board Admins edit rules in Automation (round 3).' })}${mi({ n: 'Every Monday 09:00, sort Brief & Copy by due date', i: 'repeat', act: 'toastArg', arg: 'Board Admins edit rules in Automation (round 3).' })}<div class="menu-sep"></div>${mi({ n: 'Open Automation', i: 'ext', act: 'toastArg', arg: 'Automation opens in round 3.' })}</div>` };
    },

    /* ═════ Comments, editor helpers: reactions, emoji, mentions, "/" blocks, styles ═════ */
    react8: (app, a) => ({ label: 'Add reaction', cls: 'pop-w-280', html: `<div class="pop-pad" style="padding:8px"><div class="react-row">${GW.quickReactions.map(e => `<button class="react-pick m-press" data-act="react" data-arg="${a.dataset.cm}|${e}" aria-label="React ${e}">${e}</button>`).join('')}</div><button class="btn btn-sm m-press" data-act="popSwap" data-arg="emojiPick" style="align-self:flex-start">More emoji…</button></div>`, onOpen(el, a2) { a2.mem.emojiFor = { react: a.dataset.cm }; } }),
    emojiPick: (app, a) => {
      const q = (app.mem.emQ || '').toLowerCase(), list = GW.emoji.filter(([k]) => !q || k.includes(q));
      if (a && a.dataset.target) app.mem.emojiFor = { target: a.dataset.target };
      return { label: 'Emoji', role: 'dialog', cls: 'pop-w-320', focus: 'input', html: `${head('Emoji')}<div class="pop-pad"><input class="input" type="search" placeholder="Search emoji" aria-label="Search emoji" value="${esc(app.mem.emQ || '')}" data-q="emQ"><div class="emoji-grid" role="grid">${list.map(([k, e]) => `<button class="react-pick m-press" data-act="emojiGo" data-arg="${e}" title=":${k}:" aria-label="${k.replace(/_/g, ' ')}">${e}</button>`).join('') || '<p class="muted">No emoji matches.</p>'}</div></div>`, onOpen: liveQ('emQ'), onClose: a2 => { a2.mem.emQ = ''; } };
    },
    emojiSuggest: (app, a, arg) => { const list = GW.emoji.filter(([k]) => k.startsWith(arg.q) || k.includes(arg.q)).slice(0, 6); return { label: 'Emoji suggestions', role: 'listbox', cls: 'pop-w-280', focus: 'none', html: `<div class="pop-body">${list.map(([k, e]) => `<button class="mi m-press" role="option" data-act="emojiSuggestGo" data-arg="${k}"><span>${e}</span><span class="mi-label">:${k}:</span></button>`).join('') || `<p class="muted" style="padding:8px">No emoji for “:${esc(arg.q)}”.</p>`}</div>` }; },
    mentions: (app, a, arg) => {
      const q = ((arg && arg.q) || '').toLowerCase(), m = s => !q || s.toLowerCase().includes(q);
      const target = (arg && arg.target) || (a && a.dataset.target) || 'comment';
      const row = (txt, face, sub) => `<button class="mi m-press" role="option" data-act="mentionGo" data-arg="${esc(txt)}" data-target="${target}" data-inline="${arg && arg.inline ? 1 : 0}">${face}<span class="mi-label">${esc(txt)}</span><span class="mi-hint">${sub}</span></button>`;
      const people = GW.boardInfo.members.map(x => x.id).filter(k => m(GW.people[k].n));
      const agents = GW.agents.filter(x => m(x.n)).slice(0, 4);
      const cards = Object.keys(GW.cards).filter(k => !GW.cards[k].sep && !GW.cards[k].link && H.listOf(k) && q && m(GW.cards[k].t)).slice(0, 3);
      const boards = GW.boards.plan.filter(b => q && m(b.n)).slice(0, 2);
      return { label: 'Mention', role: 'listbox', cls: 'pop-w-320', focus: arg && arg.inline ? 'none' : 'button', html: `<div class="pop-body">
        ${m('card') ? row('@card', icon('checksq'), 'Everyone on this card') : ''}${m('board') ? row('@board', icon('work'), 'Everyone on this board') : ''}
        ${people.length ? `<div class="menu-label">People</div>${people.map(k => row('@' + GW.people[k].n, GW.av(k, 20), GW.people[k].r)).join('')}` : ''}
        ${agents.length ? `<div class="menu-label">Agents</div>${agents.map(x => row('@' + x.n.split(' ')[0], GW.orb(x.id, 18), x.role)).join('')}` : ''}
        ${cards.length ? `<div class="menu-label">Cards</div>${cards.map(k => row(GW.cards[k].t, icon('checksq'), 'Card on Content Calendar')).join('')}` : ''}
        ${boards.length ? `<div class="menu-label">Boards</div>${boards.map(b => row(b.n, icon('work'), 'Board')).join('')}` : ''}
        <p class="muted t-12" style="padding:8px">Someone of the Company not on this board? Add them from Share.</p></div>` };
    },
    slash: () => ({ label: 'Insert a block', role: 'listbox', cls: 'pop-w-280', html: `<div class="pop-body">${[['# ', 'Heading 1'], ['## ', 'Heading 2'], ['### ', 'Heading 3'], ['- ', 'Bulleted list'], ['1. ', 'Numbered list'], ['> ', 'Quote'], ['```\n\n```', 'Code block'], ['---\n', 'Divider'], ['[text](https://)', 'Link'], ['@', 'Mention'], [':', 'Emoji'], ['img', 'Image']].map(([v, n]) => `<button class="mi m-press" role="option" data-act="slashGo" data-arg="${esc(v)}"><span class="mi-label">${n}</span><span class="mi-hint">${esc(v.split('\n')[0] === 'img' ? '' : v.split('\n')[0])}</span></button>`).join('')}</div>` }),
    textStyle: () => ({ label: 'Text style', cls: 'pop-w-280', html: `<div class="pop-body">${[['', 'Normal text'], ['# ', 'Heading 1'], ['## ', 'Heading 2'], ['### ', 'Heading 3']].map(([v, n]) => `<button class="mi m-press" role="menuitem" data-act="styleGo" data-arg="${v}"><span class="mi-label ${v ? 'semi' : ''}">${n}</span><span class="mi-hint">${v.trim()}</span></button>`).join('')}</div>` }),
    moreFormat: () => ({ label: 'More formatting', cls: 'pop-w-280', html: `<div class="pop-body">${mi({ n: 'Strikethrough', act: 'fmtPop', arg: '~~' })}${mi({ n: 'Code', act: 'fmtPop', arg: '`' })}<div class="menu-sep"></div>${mi({ n: 'Clear formatting', i: 'x', act: 'clearFmt' })}${mi({ n: 'Formatting help', i: 'help', act: 'fmtHelpPop' })}</div>` }),
    cmDelete: (app, a) => ({ label: 'Delete comment', role: 'dialog', cls: 'pop-w-280', html: `${head('Delete comment?')}<div class="pop-pad"><p class="ink2">Deleting a comment is permanent. There is no undo.</p><button class="btn btn-danger btn-fill m-press" data-act="cmDeleteGo" data-arg="${a.dataset.cm}">Delete comment</button></div>` })
  });

  /* live search inside a popover keeps the caret */
  function liveQ(key) { return (el, app) => { const i = el.querySelector(`[data-q="${key}"]`); if (!i) return; i.addEventListener('input', () => { app.mem[key] = i.value; const s = i.selectionStart; app.refreshPop(); const j = app.pop && app.pop.el.querySelector(`[data-q="${key}"]`); if (j) { j.focus(); j.setSelectionRange(s, s); } }); if (key === 'atQ') i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); A.attLink(app, { dataset: { arg: app.s.card } }); } }); }; }

  /* ═════ actions ═════ */
  const R = app => C.redraw(app);
  const id0 = app => app.s.card;
  Object.assign(A, {
    popSwapMode(app, el) { swap(app, 'moveCard', { id: id0(app), mode: el.dataset.arg, back: 'cardActions' }); },
    popSwapBack(app, el) { swap(app, el.dataset.arg, { id: id0(app), back: 'cardActions' }); },
    joinCardPop(app) { app.closePop(false); A.joinCard(app); },
    watchCardPop(app) { app.closePop(false); A.watchCard(app); },
    memToggle(app, el) { const [id, k] = el.dataset.arg.split('|'), c = GW.cards[id]; c.m = c.m || []; H.tog(c.m, k); C.sync(id); C.keep(app, () => app.update('body')); app.refreshPop(); },
    removeMember(app, el) { const k = el.dataset.arg; GW.boardInfo.members = GW.boardInfo.members.filter(m => m.id !== k); Object.values(GW.cards).forEach(c => { if (c.m) c.m = c.m.filter(x => x !== k); }); app.closePop(false); app.update('head', 'body'); app.toast(`${GW.people[k].n} was removed from the board.`); },
    lbToggle(app, el) { const [id, L] = el.dataset.arg.split('|'), c = GW.cards[id]; c.l = c.l || []; H.tog(c.l, L); C.keep(app, () => app.update('body')); app.refreshPop(); },
    lbToggleRow(app, el) { A.lbToggle(app, el); },
    lbEdit(app, el) { app.mem.lbForm = null; app.pop.arg = { id: cid(app, app.pop.arg), level: 'edit', lid: el.dataset.arg }; app.refreshPop(); },
    lbColour(app, el) { app.mem.lbForm.c = el.dataset.arg; app.refreshPop(); },
    lbAskDelete(app) { app.mem.lbForm.del = true; app.refreshPop(); },
    lbDelete(app, el) { const L = GW.label(el.dataset.arg), ix = GW.labels.indexOf(L), on = Object.entries(GW.cards).filter(([, c]) => (c.l || []).includes(L.id)).map(([k]) => k); GW.labels.splice(ix, 1); on.forEach(k => { GW.cards[k].l = GW.cards[k].l.filter(x => x !== L.id); }); app.mem.lbForm = null; A.popBack(app); C.keep(app, () => app.update('body')); app.toast(`Label “${L.n || L.c}” deleted.`, () => { GW.labels.splice(ix, 0, L); on.forEach(k => GW.cards[k].l.push(L.id)); app.update('body'); }); },
    lbSave(app, el) {
      const f = app.mem.lbForm, id = el.dataset.arg;
      if (f.for !== 'new' && !GW.label(f.for)) { app.refreshPop(); return; }
      if (f.for === 'new') { const nid = 'u' + Date.now().toString(36); GW.labels.push({ id: nid, n: f.n.trim(), c: f.c }); const c = GW.cards[id]; if (c) (c.l = c.l || []).push(nid); app.toast(`Label “${f.n.trim() || 'No name'}” created${c ? ' and added' : ''}.`); }
      else { Object.assign(GW.label(f.for), { n: f.n.trim(), c: f.c }); app.toast('Label saved.'); }
      app.mem.lbForm = null; app.mem.lbQ = ''; A.popBack(app); C.keep(app, () => app.update('body'));
    },
    lbColourBlind(app, el) { GW.boardInfo.colourBlind = !GW.boardInfo.colourBlind; document.documentElement.classList.toggle('cb-mode', GW.boardInfo.colourBlind); try { localStorage.setItem('gw-cb', GW.boardInfo.colourBlind ? '1' : '0'); } catch (e) { /* memory only */ } if (el && el.setAttribute) el.setAttribute('aria-checked', GW.boardInfo.colourBlind); app.refreshPop(); app.toast(GW.boardInfo.colourBlind ? 'Colour-blind friendly mode on: labels carry patterns.' : 'Colour-blind friendly mode off.'); },
    lbNames(app) { A.labelNames(app); app.refreshPop(); },
    dpMonth(app, el) { const m = app.mem.dp.month; app.mem.dp.month = new Date(m.getFullYear(), m.getMonth() + +el.dataset.arg, 1); app.refreshPop(); },
    dpDay(app, el) { const s = app.mem.dp, v = el.dataset.arg; if (s.focus === 'start') { s.start = v; s.startOn = true; s.focus = 'due'; } else { s.due = v; s.dueOn = true; } s.err = ''; app.refreshPop(); },
    dpToggle(app, el) { const k = el.dataset.arg; app.mem.dp[k + 'On'] = el.checked; if (el.checked && !app.mem.dp[k]) app.mem.dp[k] = k === 'start' ? '2026-12-17' : '2026-12-18'; app.mem.dp.focus = k; app.refreshPop(); },
    dpSave(app, el) {
      const s = app.mem.dp, dd = C.d(el.dataset.arg);
      if (s.startOn && !s.start || s.dueOn && !s.due) { s.err = 'Write the date as month/day/year, or pick a day on the calendar.'; app.refreshPop(); return; }
      if (s.startOn && s.dueOn && s.start > s.due) { s.err = 'The start date must be on or before the due date.'; app.refreshPop(); return; }
      if (!s.startOn && !s.dueOn) { A.dpRemove(app, el); return; }
      const old = dd.dates; dd.dates = { start: s.startOn ? s.start : null, due: s.dueOn ? s.due : null, time: s.time, repeat: s.repeat, reminder: s.reminder, done: old ? old.done : false };
      app.closePop(false); R(app); app.toast('Dates saved.', () => { dd.dates = old; R(app); });
    },
    dpRemove(app, el) { const dd = C.d(el.dataset.arg), old = dd.dates; dd.dates = null; app.closePop(false); R(app); app.toast('Dates removed.', () => { dd.dates = old; R(app); }); },
    clAdd(app, el) { const dd = C.d(el.dataset.arg); if (dd.checklists.length >= 500) { app.toast('A card holds up to 500 checklists.'); return; } const t = app.pop.el.querySelector('[data-cl-title]').value.trim() || 'Checklist', cp = app.pop.el.querySelector('[data-cl-copy]').value; let items = []; if (cp) { const [k, i] = cp.split('|'); items = (((GW.cardDetail[k] || {}).checklists || [])[+i] || { items: [] }).items.map(x => ({ t: x.t, d: false })); } dd.checklists.push({ id: 'cl' + Date.now().toString(36), n: t, items }); app.mem.itemAdd = dd.checklists.length - 1; app.closePop(false); R(app); const sec = app.root.querySelector(`[data-sec="cl-${dd.checklists[dd.checklists.length - 1].id}"]`); C.scrollTo(app, sec); },
    clAiRun(app) { const q = app.pop.el.querySelector('#cl-ai').value; app.mem.clAi = { q, s: 'working' }; app.refreshPop(); setTimeout(() => { if (!app.mem.clAi) return; app.mem.clAi = { q, s: 'done', items: ['Write the hook in Arabic', 'Record the voice-over', 'Cut to 60 seconds', 'Add captions and the early-bird link'] }; app.refreshPop(); }, 1000); },
    clAiAdd(app, el) { const dd = C.d(el.dataset.arg); dd.checklists.push({ id: 'cl' + Date.now().toString(36), n: 'Suggested by Lead', items: app.mem.clAi.items.map(t => ({ t, d: false })) }); app.mem.clAi = null; app.closePop(false); R(app); app.toast('Checklist added.'); },
    clAiDismiss(app) { app.mem.clAi = null; app.refreshPop(); },
    clDelete(app, el) { const dd = C.d(app.s.card), ci = +el.dataset.arg, cl = dd.checklists.splice(ci, 1)[0]; app.closePop(false); R(app); app.toast(`Checklist “${cl.n}” deleted.`); },
    itemDueSave(app, el) { const [ci, i] = el.dataset.arg.split('|').map(Number), it = C.d(app.s.card).checklists[ci].items[i]; it.due = app.pop.el.querySelector('[data-item-due]').value || null; it.time = app.pop.el.querySelector('[data-item-time]').value; app.closePop(false); R(app); app.toast('Item due date saved.'); },
    itemDueRemove(app, el) { const [ci, i] = el.dataset.arg.split('|').map(Number); C.d(app.s.card).checklists[ci].items[i].due = null; app.closePop(false); R(app); },
    itemAssignGo(app, el) { const [ci, i, k] = el.dataset.arg.split('|'); C.d(app.s.card).checklists[+ci].items[+i].who = k || null; app.closePop(false); R(app); app.toast(k ? `Assigned to ${GW.people[k].n}.` : 'Member removed from the item.'); },
    itemConvert(app, el) { const [ci, i] = el.dataset.arg.split('|').map(Number), cl = C.d(app.s.card).checklists[ci], it = cl.items.splice(i, 1)[0], nid = 'n' + Date.now().toString(36), l = H.listOf(app.s.card); GW.cards[nid] = { t: it.t, m: it.who ? [it.who] : [] }; if (it.due) GW.cardDetail[nid] = Object.assign(C.d(nid), { dates: { start: null, due: it.due, time: it.time || '12:00', repeat: 'Never', reminder: 'None', done: false } }); l.cards.push(nid); C.sync(nid); app.closePop(false); R(app); app.toast(`“${it.t}” is now a card at the end of ${l.n}.`); },
    itemMove(app, el) { const [ci, i, dir] = el.dataset.arg.split('|').map(Number), items = C.d(app.s.card).checklists[ci].items, j = i + dir; if (j < 0 || j >= items.length) { app.closePop(false); return; } [items[i], items[j]] = [items[j], items[i]]; app.closePop(false); R(app); },
    itemDelete(app, el) { const [ci, i] = el.dataset.arg.split('|').map(Number), items = C.d(app.s.card).checklists[ci].items, it = items.splice(i, 1)[0]; app.closePop(false); R(app); app.toast('Item deleted.', () => { items.splice(i, 0, it); R(app); }); },
    attFiles(app) { app.closePop(false); C.pickFiles(app); },
    attLink(app, el) {
      const q = (app.mem.atQ || '').trim(); let u = null; try { u = /^https?:\/\/\S+\.\S+/.test(q) ? new URL(q) : null; } catch (e) { u = null; }
      if (!u) { app.mem.atTried = true; app.refreshPop(); return; }
      const dd = C.d(el.dataset.arg), host = u.hostname.replace(/^www\./, ''); dd.attachments.unshift({ id: 'a' + Date.now().toString(36), kind: 'link', n: app.mem.atText || host, url: q, meta: host, when: 'just now' }); app.closePop(false); R(app); app.toast('Link attached.');
    },
    attRecent(app, el) { const r = GW.recent[+el.dataset.arg], dd = C.d(app.s.card); dd.attachments.unshift({ id: 'a' + Date.now().toString(36), kind: 'link', n: r.n, url: r.url || '#', meta: r.kind === 'card' ? 'Card on Content Calendar' : r.kind === 'board' ? 'Board' : new URL(r.url).hostname, when: 'just now' }); app.closePop(false); R(app); app.toast(`${r.n} attached.`); },
    attCover(app, el) { const a = C.d(app.s.card).attachments.find(x => x.id === el.dataset.arg), c = GW.cards[app.s.card], on = c.coverImg && c.coverImg.src === a.src; C.d(app.s.card).attachments.forEach(x => { x.cover = false; }); if (on) c.coverImg = null; else { c.coverImg = { src: a.src, w: a.w, h: a.h, n: a.n }; a.cover = true; c.cover = null; } app.closePop(false); R(app); app.toast(on ? 'Cover removed.' : 'Cover set.'); },
    attEditGo(app, el) { app.mem.attEdit = el.dataset.arg; app.closePop(false); C.keep(app, () => app.update('body')); },
    attComment(app, el) { const a = C.d(app.s.card).attachments.find(x => x.id === el.dataset.arg); app.mem.cmAbout = a.n; app.mem.cmDraft = ''; app.mem.cmFocus = true; app.closePop(false); if (app.s.cardFull && !app.s.sideOpen) app.s.sideOpen = true; C.keep(app, () => app.update('body')); const t = app.root.querySelector('[data-comment]'); if (t) { t.placeholder = `Comment about ${a.n}…`; if (!app.s.cardFull) C.scrollTo(app, t.closest('.comment-new')); } },
    attDownloadPop(app, el) { app.closePop(false); A.attDownload(app, el); },
    attDelete(app, el) { const dd = C.d(app.s.card), ix = dd.attachments.findIndex(x => x.id === el.dataset.arg); if (ix < 0) return; const a = dd.attachments.splice(ix, 1)[0]; const c = GW.cards[app.s.card]; if (c.coverImg && c.coverImg.src === a.src) c.coverImg = null; app.closePop(false); R(app); app.toast(`${a.n} deleted.`); },
    coverSize(app, el) { GW.cards[app.s.card].coverFull = el.dataset.arg === 'full'; R(app); app.refreshPop(); },
    coverSet(app, el) { const c = GW.cards[app.s.card], old = [c.cover, c.coverImg]; c.cover = el.dataset.arg || null; c.coverImg = null; if (!c.cover) c.coverFull = false; R(app); app.refreshPop(); app.toast(c.cover ? 'Cover colour set.' : 'Cover removed.', () => { [c.cover, c.coverImg] = old; R(app); }); },
    coverImg(app, el) { A.attCover(app, el); },
    coverUpload(app) { C.pickFiles(app, { single: true, accept: 'image/*', on: fl => { const f = fl[0]; if (!f) return; if (f.size > 10 * 1024 * 1024) { app.toast(`${f.name} is larger than 10 MB.`); return; } const url = URL.createObjectURL(f), im = new Image(); im.onload = () => { const dd = C.d(app.s.card); dd.attachments.unshift({ id: 'a' + Date.now().toString(36), kind: 'image', n: f.name, src: url, w: im.naturalWidth, h: im.naturalHeight, meta: `${Math.round(f.size / 1024)} KB`, when: 'just now', cover: true }); GW.cards[app.s.card].coverImg = { src: url, w: im.naturalWidth, h: im.naturalHeight, n: f.name }; R(app); app.toast('Cover uploaded.'); }; im.src = url; } }); },
    coverAi(app) { app.mem.coverAi = true; app.refreshPop(); },
    fieldGo(app, el) { app.closePop(false); const row = app.root.querySelector(`[data-field-row="${el.dataset.arg}"]`); C.scrollTo(app, row); const f = row && row.querySelector('input, button'); f && f.focus({ preventScroll: true }); },
    fieldPick(app, el) { const [fid, v] = el.dataset.arg.split('|'); C.d(app.s.card).fields[fid] = v; app.closePop(false); R(app); app.refocus({ dataset: { fid: 'fd-' + fid } }); },
    fieldCheck(app, el) { const [id, fid] = el.dataset.arg.split('|'); C.d(id).fields[fid] = el.checked; R(app); },
    locSearch(app) { const i = app.pop && app.pop.el.querySelector('[data-loc-q]'); app.mem.loc = { q: i ? i.value : '', s: 'searching' }; app.refreshPop(); setTimeout(() => { if (app.mem.loc) { app.mem.loc.s = 'done'; app.refreshPop(); } }, 500); },
    locPick(app, el) { const p = GW.places[+el.dataset.arg]; C.d(app.s.card).location = Object.assign({}, p); GW.powerups.map = true; app.closePop(false); R(app); app.toast(`Location set: ${p.n}.`); },
    locMap(app, el, e) { const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 100, y = (e.clientY - r.top) / r.height * 100; const p = GW.places.reduce((best, q) => Math.hypot(q.x - x, q.y - y) < Math.hypot(best.x - x, best.y - y) ? q : best, GW.places[0]); C.d(app.s.card).location = Object.assign({}, p); app.closePop(false); R(app); app.toast(`Location set: ${p.n} (nearest to where you pressed).`); },
    stAdd(app, el) { const dd = C.d(app.s.card); if (dd.stickers.length >= 30) { app.toast('A card holds up to 30 stickers.'); return; } dd.stickers.push({ k: el.dataset.arg, x: 30 + Math.round(Math.random() * 40), y: 30 + Math.round(Math.random() * 40), r: Math.round(Math.random() * 30 - 15) }); GW.cards[app.s.card].stickers = dd.stickers; R(app); app.refreshPop(); },
    stAddOwn(app, el) { const s = app.mem.ownStickers[+el.dataset.arg], dd = C.d(app.s.card); dd.stickers.push({ k: 'own', src: s.src, n: s.n, x: 50, y: 50, r: 0 }); GW.cards[app.s.card].stickers = dd.stickers; R(app); app.refreshPop(); },
    stNudge(app, el) { const [i, x, y] = el.dataset.arg.split('|').map(Number), s = C.d(app.s.card).stickers[i]; s.x = Math.min(95, Math.max(5, s.x + x * 5)); s.y = Math.min(95, Math.max(5, s.y + y * 5)); R(app); app.refreshPop(); },
    stRotate(app, el) { const [i, r] = el.dataset.arg.split('|').map(Number), s = C.d(app.s.card).stickers[i]; s.r += r; R(app); app.refreshPop(); },
    stOff(app, el) { const dd = C.d(app.s.card), s = dd.stickers.splice(+el.dataset.arg, 1)[0]; GW.cards[app.s.card].stickers = dd.stickers; R(app); app.refreshPop(); app.toast(`Took ${s.k} off.`); },
    stUpload(app) { C.pickFiles(app, { single: true, accept: 'image/*', on: fl => { const f = fl[0]; if (!f) return; if (f.size > 10 * 1024 * 1024) { app.toast('Stickers can be up to 10 MB.'); return; } (app.mem.ownStickers = app.mem.ownStickers || []).push({ n: f.name, src: URL.createObjectURL(f) }); app.refreshPop(); app.toast(`${f.name} added to your stickers.`); } }); },
    stDelOwn(app, el) { const s = app.mem.ownStickers.splice(+el.dataset.arg, 1)[0]; Object.values(GW.cardDetail).forEach(x => { x.stickers = (x.stickers || []).filter(y => y.src !== s.src); }); R(app); app.refreshPop(); app.toast(`${s.n} deleted from every card.`); },
    mvKeep(app, el) { app.mem.mv.keep[el.dataset.arg] = el.checked; },
    mvGo(app, el) {
      const id = el.dataset.arg, st = app.mem.mv, c = GW.cards[id], from = H.listOf(id), bname = GW.boards.plan.find(b => b.id === st.board).n;
      if (st.mode === 'copy' && !st.title.trim()) { const t = app.pop.el.querySelector('[data-mv-title]'); t.setAttribute('aria-invalid', 'true'); t.focus(); return; }
      app.closePop(false);
      if (st.board !== 'cc') {
        if (st.mode === 'move') { from.cards.splice(from.cards.indexOf(id), 1); app.s.card = null; app.root.querySelector('.shell').dataset.peek = 0; app.update('body'); app.toast(`Card moved to ${bname}.`, () => { from.cards.push(id); app.update('body'); }); }
        else app.toast(st.mode === 'copy' ? `Card copied to ${bname}.` : `Card mirrored on ${bname}.`);
        return;
      }
      const to = GW.lists.find(x => x.id === st.list), pos = st.pos === 'end' ? to.cards.length : +st.pos;
      app.flip('[data-flip]', () => {
        if (st.mode === 'move') { const oi = from.cards.indexOf(id); from.cards.splice(oi, 1); to.cards.splice(Math.min(pos, to.cards.length), 0, id); }
        else {
          const nid = 'n' + Date.now().toString(36), src = C.d(id);
          if (st.mode === 'mirror') GW.cards[nid] = { t: c.t, mirrorOf: id, mirror: true, l: c.l, m: c.m };
          else {
            GW.cards[nid] = { t: st.title.trim(), l: st.keep.labels ? (c.l || []).slice() : [], m: st.keep.members ? (c.m || []).slice() : [], stickers: (c.stickers || []).slice(), cover: c.cover };
            GW.cardDetail[nid] = Object.assign(C.d(nid), { desc: src.desc, checklists: st.keep.checklists ? JSON.parse(JSON.stringify(src.checklists)) : [], attachments: st.keep.attachments ? src.attachments.slice() : [], comments: st.keep.comments ? src.comments.slice() : [], fields: st.keep.fields ? Object.assign({}, src.fields) : {}, stickers: (src.stickers || []).slice() });
            C.sync(nid);
          }
          to.cards.splice(Math.min(pos, to.cards.length), 0, nid);
        }
        C.keep(app, () => app.update('body'));
      });
      app.toast(st.mode === 'move' ? `Card moved to ${to.n}.` : st.mode === 'copy' ? `Card copied.` : `Card mirrored on ${to.n}.`);
    },
    mgPick(app, el) { app.mem.mgPick = el.dataset.arg; app.refreshPop(); },
    mgPickClear(app) { app.mem.mgPick = null; app.refreshPop(); },
    mgGo(app, el) {
      const id = el.dataset.arg, o = app.mem.mgPick, c = GW.cards[id], oc = GW.cards[o], dd = C.d(id), od = C.d(o);
      c.m = Array.from(new Set((c.m || []).concat(oc.m || []))); c.l = Array.from(new Set((c.l || []).concat(oc.l || [])));
      dd.voters = Array.from(new Set(dd.voters.concat(od.voters))); dd.votes = dd.voters.length + (dd.votes > dd.voters.length ? dd.votes - dd.voters.length : 0);
      if (!dd.dates && od.dates) dd.dates = od.dates;
      const l = H.listOf(o); if (l) l.cards.splice(l.cards.indexOf(o), 1); oc.archived = true; GW.archive.cards.unshift({ id: o, t: oc.t, list: l ? l.id : 'l1' });
      dd.activity.unshift({ who: GW.me, time: 'just now', text: `merged “${oc.t}” into this card` });
      app.closePop(false); R(app); app.toast(`“${oc.t}” was merged into this card.`);
    },
    tplToggle(app) { const c = GW.cards[app.s.card]; c.tpl = !c.tpl; app.closePop(false); R(app); app.toast(c.tpl ? 'This card is now a template.' : 'Converted back to a card.', () => { c.tpl = !c.tpl; R(app); }); },
    ftKeep(app, el) { app.mem.ft.keep[el.dataset.arg] = el.checked; },
    ftGo(app, el) {
      const id = el.dataset.arg, st = app.mem.ft, c = GW.cards[id], src = C.d(id), to = GW.lists.find(x => x.id === st.list), nid = 'n' + Date.now().toString(36);
      if (!st.t.trim()) { app.pop.el.querySelector('[data-ft-title]').setAttribute('aria-invalid', 'true'); return; }
      GW.cards[nid] = { t: st.t.trim(), l: st.keep.labels ? (c.l || []).slice() : [], m: st.keep.members ? (c.m || []).slice() : [] };
      GW.cardDetail[nid] = Object.assign(C.d(nid), { checklists: st.keep.checklists ? JSON.parse(JSON.stringify(src.checklists)) : [], fields: st.keep.fields ? Object.assign({}, src.fields) : {}, desc: src.desc });
      to.cards.push(nid); C.sync(nid); app.closePop(false); app.toast(`Card created in ${to.n}.`, () => { to.cards.splice(to.cards.indexOf(nid), 1); app.update('body'); });
      A.openCard(app, { dataset: { arg: nid } });
    },
    deleteCardGo(app, el) { const id = el.dataset.arg, l = H.listOf(id); if (l) l.cards.splice(l.cards.indexOf(id), 1); GW.archive.cards = GW.archive.cards.filter(x => x.id !== id); GW.cards[id].deleted = true; app.closePop(false); app.s.card = null; app.root.querySelector('.shell').dataset.peek = 0; app.update('body'); app.toast('Card deleted.'); },
    printCard(app) { app.closePop(false); try { window.print(); } catch (e) { app.toast('Printing is blocked in this preview.'); } },
    exportCard(app, el) { const id = el.dataset.arg, data = { id, number: C.d(id).num, card: GW.cards[id], detail: C.d(id) }; const a = document.createElement('a'); a.href = 'data:application/json,' + encodeURIComponent(JSON.stringify(data, null, 2)); a.download = `card-${C.d(id).num}.json`; a.click(); app.toast(`card-${C.d(id).num}.json downloaded.`); },
    copyText(app, el) { try { (navigator.clipboard && navigator.clipboard.writeText(el.dataset.arg).catch(() => {})); } catch (e) { /* clipboard blocked */ } app.toast('Copied.'); },
    qrToggle(app) { app.mem.qr = !app.mem.qr; app.refreshPop(); },
    puToggle(app, el) { const k = el.dataset.arg; GW.powerups[k] = !GW.powerups[k]; app.refreshPop(); C.keep(app, () => app.update('body')); app.toast(`${el.querySelector('.mi-label').textContent}: ${GW.powerups[k] ? 'on' : 'off'}.`); },
    runButtonPop(app, el) { app.closePop(false); const b2 = app.root.querySelector(`[data-act="runButton"][data-arg="${el.dataset.arg}"]`); if (b2) A.runButton(app, b2); },
    btIcon(app, el) { app.mem.btnForm.icon = el.dataset.arg; app.refreshPop(); },
    btClose(app, el) { app.mem.btnForm.close = el.checked; },
    btSave(app) { const f = app.mem.btnForm; if (!f.t.trim()) { const i = app.pop.el.querySelector('[data-bt-t]'); i.setAttribute('aria-invalid', 'true'); i.focus(); return; } C.d(app.s.card).buttons.push(f.t.trim()); app.closePop(false); R(app); app.toast(`Card button “${f.t.trim()}” added.`); },
    emojiGo(app, el) {
      const f = app.mem.emojiFor || {};
      if (f.react) { app.closePop(false); A.react(app, { dataset: { arg: `${f.react}|${el.dataset.arg}` } }); return; }
      app.closePop(false); const t = f.target === 'desc' ? app.root.querySelector('[data-desc-input]') : app.root.querySelector('[data-comment]'); C.insert(t, el.dataset.arg);
    },
    emojiSuggestGo(app, el) { const t = app.root.querySelector('[data-desc-input]'); app.closePop(false); const pos = t.selectionStart, before = t.value.slice(0, pos).replace(/:([a-z_]{2,})$/, ''); t.value = before + `:${el.dataset.arg}: ` + t.value.slice(pos); t.focus(); t.setSelectionRange(before.length + el.dataset.arg.length + 3, before.length + el.dataset.arg.length + 3); app.mem.descDraft = t.value; },
    mentionGo(app, el) {
      const t = el.dataset.target === 'desc' ? app.root.querySelector('[data-desc-input]') : app.root.querySelector('[data-comment]'); app.closePop(false); if (!t) return;
      const txt = el.dataset.arg.startsWith('@') ? el.dataset.arg : `[${el.dataset.arg}](#card)`;
      if (el.dataset.inline === '1') { const pos = t.selectionStart, before = t.value.slice(0, pos).replace(/@\w*$/, ''); t.value = before + txt + ' ' + t.value.slice(pos); t.focus(); t.setSelectionRange(before.length + txt.length + 1, before.length + txt.length + 1); t.dispatchEvent(new Event('input')); }
      else C.insert(t, txt + ' ');
      if (el.dataset.target === 'comment') app.mem.cmDraft = t.value;
    },
    slashGo(app, el) {
      const t = app.root.querySelector('[data-desc-input]'), v = el.dataset.arg; app.closePop(false);
      const pos = t.selectionStart; t.value = t.value.slice(0, pos - 1) + t.value.slice(pos); t.setSelectionRange(pos - 1, pos - 1);
      if (v === 'img') { A.descImage(app); return; } if (v === '@') { C.insert(t, '@'); app.openPop('mentions', t, { q: '', target: 'desc', inline: true }); return; } if (v === ':') { app.openPop('emojiPick', t); app.mem.emojiFor = { target: 'desc' }; return; }
      C.insert(t, v);
    },
    styleGo(app, el) { app.closePop(false); C.linePrefix(app.root.querySelector('[data-desc-input]'), el.dataset.arg); },
    fmtPop(app, el) { app.closePop(false); C.wrap(app.root.querySelector('[data-desc-input]'), el.dataset.arg); },
    clearFmt(app) { app.closePop(false); const t = app.root.querySelector('[data-desc-input]'); const s = t.selectionStart, e = t.selectionEnd, has = e > s; const strip = x => x.replace(/(\*\*|~~|`|\*)/g, '').replace(/^(#{1,3} |[-*] |\d+\. |> )/gm, ''); if (has) t.value = t.value.slice(0, s) + strip(t.value.slice(s, e)) + t.value.slice(e); else { const ls = t.value.lastIndexOf('\n', s - 1) + 1, le = t.value.indexOf('\n', s); const end = le < 0 ? t.value.length : le; t.value = t.value.slice(0, ls) + strip(t.value.slice(ls, end)) + t.value.slice(end); } t.focus(); app.mem.descDraft = t.value; app.toast('Formatting cleared.'); },
    fmtHelpPop(app) { const a = app.pop && app.pop.anchor; app.closePop(false); A.fmtHelp(app, a); },
    cmDeleteGo(app, el) { const dd = C.d(app.s.card), ix = dd.comments.findIndex(x => x.id === el.dataset.arg); if (ix < 0) { app.closePop(false); return; } const cm = dd.comments.splice(ix, 1)[0]; app.closePop(false); R(app); app.toast('Comment deleted.', () => { dd.comments.splice(ix, 0, cm); R(app); }); },
    openBoardPanel(app, el) { app.closePop(false); const a = app.root.querySelector('[data-act="pop"][data-arg="boardMenu"]'); if (a) app.openPop('boardMenu', a, { level: el.dataset.arg }); },
    /* dictation: listening state, Finish, Esc cancels; the prototype has no speech-to-text provider */
    dictate(app, el) {
      const box = app.root.querySelector(el.dataset.arg === 'comment' ? '[data-dictation-comment]' : '[data-dictation]'); if (!box) return;
      const stop = (msg) => { box.innerHTML = msg ? `<div class="err" role="alert">${icon('info')}<span>${msg}</span></div>` : ''; document.removeEventListener('keydown', esc2, true); };
      const esc2 = e => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); stop(''); app.toast('Dictation cancelled. Nothing was recorded.'); } };
      box.innerHTML = `<div class="dictation" role="status"><span class="level" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="grow">Listening… speak now. Esc cancels.</span><button class="btn btn-sm btn-fill m-press" data-dict-finish>Finish dictating</button></div>`;
      document.addEventListener('keydown', esc2, true);
      box.querySelector('[data-dict-finish]').addEventListener('click', e => { e.stopPropagation(); stop('No speech-to-text provider is connected, so nothing was written. An Administrator connects one in Settings › Voice. Recordings are never kept.'); });
      box.querySelector('[data-dict-finish]').focus();
    }
  });
  try { if (localStorage.getItem('gw-cb') === '1') GW.boardInfo.colourBlind = true; if (localStorage.getItem('gw-ai') === '0') GW.aiOn = false; } catch (e) { /* storage blocked */ }
  try { if (GW.boardInfo.colourBlind) document.documentElement.classList.add('cb-mode'); } catch (e) { /* no board */ }
})();
