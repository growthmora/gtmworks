/* gtmworks · round 2 · the card window (side peek and open full).
   Every section of PLAN-BOARD-OPTIONS.md §1 and FEATURES.md "Card detail window". Popovers live in card-pops.js. */
(function () {
  const GW = window.GW, esc = GW.esc, icon = GW.icon, A = GW.acts, H = GW.h;
  const C = (GW.card = {});
  const TODAY = new Date(2026, 11, 17);
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  /* ── data ── */
  C.d = id => GW.cardDetail[id] || (GW.cardDetail[id] = { added: 'Dec 17', num: 40 + Object.keys(GW.cardDetail).length, dates: null, desc: '', checklists: [], attachments: [], fields: {}, location: null, votes: GW.cards[id] && GW.cards[id].votes || 0, voters: [], stickers: [], buttons: [], comments: [], activity: [{ who: 'omar', time: 'Dec 17', text: 'added this card' }] });
  C.iso = s => { if (!s) return null; const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  C.toIso = dt => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  C.short = s => { const d = C.iso(s); return d ? `${MON[d.getMonth()]} ${d.getDate()}` : ''; };
  C.time12 = t => { if (!t) return ''; let [h, m] = t.split(':').map(Number); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return `${h}:${String(m).padStart(2, '0')} ${ap}`; };
  C.dueState = dt => { if (!dt || !dt.due) return null; if (dt.done) return 'done'; const d = C.iso(dt.due), days = Math.round((d - TODAY) / 864e5); return days < 0 ? 'over' : days <= 2 ? 'soon' : 'later'; };
  /* the card front reads from the detail, so every change shows on the board */
  C.sync = id => {
    const c = GW.cards[id], d = C.d(id);
    const items = d.checklists.reduce((a, cl) => a.concat(cl.items), []);
    c.ck = items.length ? [items.filter(i => i.d).length, items.length] : null;
    c.att = d.attachments.length || null;
    c.com = d.comments.length || null;
    c.desc = d.desc ? 1 : null;
    c.loc = !!d.location;
    c.votes = d.votes || null;
    c.stickers = d.stickers.length ? d.stickers : c.stickers;
    const st = C.dueState(d.dates);
    c.due = st ? { d: C.short(d.dates.due), s: st } : null;
    c.cf = GW.boardFields.filter(f => f.front && d.fields[f.id] !== undefined && d.fields[f.id] !== '' && d.fields[f.id] !== false).map(f => ({ n: f.n, v: C.fieldText(f, d.fields[f.id]) }));
  };
  C.fieldText = (f, v) => f.type === 'dropdown' ? ((f.options.find(o => o.id === v) || {}).n || '') : f.type === 'checkbox' ? (v ? 'Yes' : 'No') : f.type === 'date' ? C.short(v) : String(v);
  Object.keys(GW.cardDetail).forEach(id => GW.cards[id] && (GW.cards[id].stickers = GW.cards[id].stickers || []));
  ['k4', 'k1'].forEach(id => GW.cards[id] && C.sync(id));

  /* ── tiny Markdown: headings, lists, quote, code, divider, bold, italic, strike, code, links, images, emoji, mentions ── */
  const inline = t => esc(t)
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img class="md-img" src="$2" alt="$1">')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a class="linkbtn" href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/~~([^~]+)~~/g, '<s>$1</s>')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>').replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/:([a-z_]{2,}):/g, (m, k) => { const e = GW.emoji.find(x => x[0] === k); return e ? e[1] : m; })
    .replace(/(^|\s)@(card|board|[A-Z][a-z]+(?: [A-Z][a-z]+)?)/g, '$1<span class="mention">@$2</span>');
  C.md = src => {
    const out = [], lines = String(src || '').split('\n');
    let list = null, code = null;
    const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
    lines.forEach(ln => {
      if (code !== null) { if (ln.startsWith('```')) { out.push(`<pre class="md-code"><code>${esc(code)}</code></pre>`); code = null; } else code += (code ? '\n' : '') + ln; return; }
      if (ln.startsWith('```')) { close(); code = ''; return; }
      let m;
      if ((m = ln.match(/^(#{1,3}) (.*)/))) { close(); out.push(`<h${m[1].length + 2} class="md-h${m[1].length}">${inline(m[2])}</h${m[1].length + 2}>`); return; }
      if (/^---+$/.test(ln.trim())) { close(); out.push('<hr class="md-hr">'); return; }
      if ((m = ln.match(/^> ?(.*)/))) { close(); out.push(`<blockquote class="md-quote">${inline(m[1])}</blockquote>`); return; }
      if ((m = ln.match(/^[-*] (.*)/))) { if (list !== 'ul') { close(); out.push('<ul class="md-ul">'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); return; }
      if ((m = ln.match(/^\d+\. (.*)/))) { if (list !== 'ol') { close(); out.push('<ol class="md-ol">'); list = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); return; }
      close();
      if (ln.trim()) out.push(`<p>${inline(ln)}</p>`);
    });
    close(); if (code !== null) out.push(`<pre class="md-code"><code>${esc(code)}</code></pre>`);
    return out.join('');
  };

  /* ── render ── */
  const sec = (ic, title, right, body, id) => `<section class="sec"${id ? ` data-sec="${id}"` : ''}><div class="sec-head">${icon(ic)}<h3 dir="auto">${title}</h3>${right || ''}</div><div class="sec-body">${body}</div></section>`;
  const b = (act, label, o = {}) => `<button class="btn ${o.cls || 'btn-sm'} m-press" data-act="${act}"${o.arg != null ? ` data-arg="${esc(o.arg)}"` : ''}${o.pop ? ` data-act="pop" data-arg="${o.pop}"` : ''}${o.label ? ` aria-label="${esc(o.label)}"` : ''}${o.pressed != null ? ` aria-pressed="${o.pressed}"` : ''}${o.fid ? ` data-fid="${o.fid}"` : ''}${o.disabled ? ' disabled' : ''}>${o.i ? icon(o.i, 14) : ''}${label}</button>`;
  const pop = (kind, label, o = {}) => `<button class="btn ${o.cls || 'btn-sm'} m-press" data-act="pop" data-arg="${kind}"${o.data ? ' ' + o.data : ''}${o.label ? ` aria-label="${esc(o.label)}"` : ''}${o.fid ? ` data-fid="${o.fid}"` : ''} aria-haspopup="dialog">${o.i ? icon(o.i, 14) : ''}${label}</button>`;

  C.peek = app => {
    const id = app.s.card, c = GW.cards[id], d = C.d(id), full = app.s.cardFull, l = H.listOf(id);
    if (!c) return '';
    if (c.mirrorOf) return mirrorWindow(app, id);
    const cover = c.coverImg ? `<div class="peek-cover is-img" style="--cover:var(--bg-sunken)"><img src="${c.coverImg.src}" width="${c.coverImg.w}" height="${c.coverImg.h}" alt="Cover: ${esc(c.coverImg.n || '')}">${pop('cover', 'Cover', { i: 'image', cls: 'btn-sm btn-fill' })}</div>`
      : c.cover ? `<div class="peek-cover" style="--cover:var(--lb-${c.cover}-3)">${pop('cover', 'Cover', { i: 'image', cls: 'btn-sm btn-fill' })}</div>` : '<div hidden></div>';
    const banner = c.archived ? `<div class="card-banner is-archived" role="status">${icon('archive', 16)}<span class="grow">This card is archived.</span>${b('restoreCard', 'Restore', { cls: 'btn-sm btn-fill' })}${b('restoreCard', 'Send to board', { arg: 'send' })}${pop('cardActions', 'Delete', { cls: 'btn-sm btn-danger', data: 'data-level="delete"' })}</div>`
      : c.tpl ? `<div class="card-banner" role="status">${icon('template', 16)}<span class="grow">This card is a template. New cards made from it copy its checklists, labels and fields.</span>${pop('fromTemplate', 'Create card from template', { cls: 'btn-sm btn-fill' })}</div>` : '';
    return `<section class="peek${full ? ' is-full' : ''}${full && !app.s.sideOpen ? ' no-side' : ''}" role="dialog" aria-label="Card: ${esc(c.t)}" data-peek="${id}">
      <header class="peek-head">
        <button class="btn btn-icon peek-back m-press" data-act="closeCard" aria-label="Back to the board">${icon('back')}</button>
        ${pop('moveCard', `${esc(l ? l.n : 'Archived')}${icon('chevd', 12)}`, { cls: 'btn-sm btn-fill', label: `In list ${l ? l.n : ''}. Move card` })}
        <span class="grow"></span>
        <button class="btn btn-icon m-press" data-act="watchCard" aria-pressed="${!!c.watch}" aria-label="${c.watch ? 'Stop watching' : 'Watch'} this card (S)" title="${c.watch ? 'Watching' : 'Watch'}">${icon('eye')}</button>
        <button class="btn m-press ph-hide-m" data-act="cardFull" aria-pressed="${full}" title="${full ? 'Back to the side peek' : 'Open full'}">${icon(full ? 'shrink' : 'expand')}<span>${full ? 'Side peek' : 'Open full'}</span></button>
        <button class="btn btn-icon m-press" data-act="pop" data-arg="cardActions" aria-haspopup="menu" aria-label="Card actions" data-fid="card-actions">${icon('dots')}</button>
        <button class="btn btn-icon m-press" data-act="closeCard" aria-label="Close the card (Esc)">${icon('x')}</button>
      </header>
      ${cover}
      <div class="peek-body">
        <div class="peek-main" data-peek-main>
          <div class="compact-band" data-compact aria-hidden="true"><label class="hit" data-act="noop"><input type="checkbox" class="check round" ${c.done ? 'checked' : ''} data-act="toggleDoneBig" tabindex="-1" aria-label="Mark complete"></label><span class="grow od-truncate semi" dir="auto">${esc(c.t)}</span>${pop('cardAdd', 'Add', { i: 'plus', cls: 'btn-sm btn-fill' })}</div>
          ${banner}
          <div class="card-title-big"><label class="hit" data-act="noop"><input type="checkbox" class="check round" ${c.done ? 'checked' : ''} data-act="toggleDoneBig" aria-label="Mark complete"></label><h2 tabindex="-1" dir="auto" contenteditable="${GW.can('editCards')}" spellcheck="false" data-title-edit aria-label="Card title. Enter saves, Esc undoes">${esc(c.t)}</h2></div>
          ${c.watch ? '<p class="muted t-12" style="margin-top:-12px">You are watching this card.</p>' : ''}
          ${GW.can('editCards') ? `<div class="actrow">
            ${pop('cardAdd', 'Add', { i: 'plus', cls: 'btn btn-fill', fid: 'card-add' })}
            ${pop('checklistAdd', 'Checklist', { i: 'checksq', cls: 'btn' })}
            ${pop('members', 'Members', { i: 'user', cls: 'btn' })}
            ${pop('attach', 'Attachment', { i: 'clip', cls: 'btn', fid: 'card-attach' })}
          </div>` : `<p class="refused" role="note">${icon('eye')}<span>You can look at this card. Only board members change it; an Admin can make you a member from Share.</span></p>`}
          ${props(app, id, c, d)}
          ${descSection(app, id, d)}
          ${fieldsSection(app, id, d)}
          ${d.location && GW.powerups.map ? sec('pinmap', 'Location', `${pop('location', 'Change')}${b('removeLocation', 'Remove')}`, `<div class="locmap" aria-label="Map of ${esc(d.location.n)}">${mapSvg(d.location)}</div><div class="od-field"><span class="semi" dir="auto">${esc(d.location.n)}</span><span class="muted t-12" dir="auto">${esc(d.location.a)}</span></div>`, 'location') : ''}
          ${attachSection(app, id, d)}
          ${d.checklists.map((cl, ci) => checklist(app, id, cl, ci)).join('')}
          ${sec('bolt', 'Card buttons', pop('cardAutomations', 'Edit', { label: 'Card buttons and rules' }), `<div class="actrow">${d.buttons.map((n, i) => `<button class="btn btn-sm m-press" data-act="runButton" data-arg="${i}">${icon('bolt', 14)}${esc(n)}</button>`).join('') || '<span class="muted t-12">No card buttons yet.</span>'}${pop('cardAutomations', 'Add button', { i: 'plus', data: 'data-level="add"' })}</div>`)}
          ${askSection(app, id)}
          <div class="peek-inline-side" data-comments-inline>${full && !(app.phone || (app.root && app.root.offsetWidth <= 720)) ? '' : side(app, id, d)}</div>
        </div>
        <aside class="peek-side" aria-label="Comments and activity">${full && !(app.phone || (app.root && app.root.offsetWidth <= 720)) ? side(app, id, d) : ''}</aside>
      </div>
      <footer class="peek-foot">
        ${pop('cardPowerups', 'Power-Ups', { i: 'plug', cls: 'btn' })}
        ${pop('cardAutomations', 'Automations', { i: 'bolt', cls: 'btn' })}
        <button class="btn m-press" data-act="toggleComments" aria-pressed="${full ? app.s.sideOpen : false}">${icon('comment')}Comments<span class="count">${d.comments.length}</span></button>
        <span class="grow"></span><span class="muted t-12 ph-hide-m">Card #${d.num}</span>
      </footer>
      <div class="drop-cover" data-drop hidden><span>${icon('clip', 20)}Drop files to attach them</span></div>
    </section>`;
  };

  function props(app, id, c, d) {
    const labels = (c.l || []).filter(x => GW.label(x)).map(x => GW.lblChip(GW.label(x))).join('');
    const dt = d.dates, st = C.dueState(dt);
    const tag = st === 'over' ? '<span class="tag tag-danger">Overdue</span>' : st === 'soon' ? '<span class="tag">Due soon</span>' : st === 'done' ? '<span class="tag tag-ok">Complete</span>' : '';
    const dateText = dt ? [dt.start ? C.short(dt.start) : '', dt.due ? `${C.short(dt.due)}${dt.time ? ', ' + C.time12(dt.time) : ''}` : ''].filter(Boolean).join(' → ') : '';
    const voted = d.voters.includes(GW.me);
    const hidden = GW.boardInfo.hideVotes && !voted;
    const stickers = d.stickers.length ? `<dt>Stickers</dt><dd>${d.stickers.map(st => `<span class="sticker-chip" title="${esc(st.k)}">${GW.stickerGlyph(st)}</span>`).join('')}${pop('stickers', '', { i: 'pen', cls: 'btn-icon btn-sm btn-fill', label: 'Edit stickers' })}</dd>` : '';
    return `<dl class="props">
      <dt>Members</dt><dd>${(c.m || []).map(m => `<button class="btn btn-sm m-press" data-act="pop" data-arg="memberCard" data-person="${m}" aria-label="${GW.people[m].n}, ${GW.people[m].r}">${GW.av(m, 20)}<span>${GW.people[m].n}</span></button>`).join('')}${pop('members', '', { i: 'plus', cls: 'btn-icon btn-sm btn-fill', label: 'Add member (M)' })}</dd>
      <dt>Labels</dt><dd>${labels}${pop('labels', '', { i: 'plus', cls: 'btn-icon btn-sm btn-fill', label: 'Edit labels (L)', fid: 'peek-labels' })}</dd>
      <dt>Dates</dt><dd>${dt ? `${pop('dates', `<span class="od-nowrap">${dateText}</span>`, { cls: 'btn-sm btn-fill', label: 'Edit dates (D)' })}${tag}<label class="frow" style="min-height:24px;padding:0 4px"><input type="checkbox" class="check" ${dt.done ? 'checked' : ''} data-act="dueDone">Complete</label>` : pop('dates', 'Add dates', { cls: 'btn-sm btn-fill' })}</dd>
      ${dt && (dt.repeat !== 'Never' || dt.reminder !== 'None') ? `<dt></dt><dd class="muted t-12">${dt.repeat !== 'Never' ? `Repeats ${esc(dt.repeat.toLowerCase())} · ` : ''}Reminder ${esc(dt.reminder.toLowerCase())}</dd>` : ''}
      ${GW.powerups.voting ? `<dt>Votes</dt><dd><span class="t-12 ink2">${hidden ? 'Vote to see the votes' : `${d.votes} vote${d.votes === 1 ? '' : 's'}`}</span>${GW.can('vote') ? `<button class="btn btn-sm m-press" data-act="vote" aria-pressed="${voted}" title="Only the people this board lets vote may vote">${icon('vote', 14)}${voted ? 'Remove vote' : 'Vote'}</button>` : '<span class="muted t-12">Only the people this board lets vote may vote.</span>'}${!hidden && d.voters.length ? `<span class="facepile">${d.voters.map(v => GW.av(v, 20)).join('')}</span>` : ''}</dd>` : ''}
      ${stickers}
    </dl>`;
  }

  function descSection(app, id, d) {
    if (app.mem.descEdit === id) return sec('desc', 'Description', '', descEditor(app, d), 'desc');
    const long = d.desc.length > 320, open = app.mem.descOpen === id;
    const body = d.desc ? `<div class="desc md${long && !open ? ' is-folded' : ''}" dir="auto" data-act="editDesc" title="Click to edit">${C.md(d.desc)}</div>${long ? `<button class="btn btn-sm m-press" data-act="descFold" aria-expanded="${open}" style="align-self:flex-start">${open ? 'Show less' : 'Show more'}</button>` : ''}`
      : `<button class="desc-empty m-press" data-act="editDesc">Add a more detailed description…</button>`;
    return sec('desc', 'Description', d.desc && GW.can('editCards') ? b('editDesc', 'Edit', { cls: 'btn-sm' }) : '', GW.can('editCards') || d.desc ? body : '<p class="muted">No description yet.</p>', 'desc');
  }
  function descEditor(app, d) {
    const conflict = app.mem.descConflict ? `<div class="err" role="alert">${icon('info')}<span>Someone changed this description since you opened it. <button class="linkbtn" data-act="descTakeTheirs">See their version</button> or <button class="linkbtn" data-act="descKeepMine">keep yours</button>.</span></div>` : '';
    const presence = app.mem.descPresence ? `<p class="muted t-12">${GW.av('mona', 16)} Mona is editing this description too.</p>` : '';
    return `${presence}<div class="editor" data-editor>
      <div class="ed-bar" role="toolbar" aria-label="Formatting">
        ${pop('textStyle', `Normal${icon('chevd', 12)}`, { label: 'Text style' })}
        <button class="btn btn-icon btn-sm m-press" data-act="fmt" data-arg="**" aria-label="Bold"><span class="semi">B</span></button>
        <button class="btn btn-icon btn-sm m-press" data-act="fmt" data-arg="*" aria-label="Italic"><em>I</em></button>
        ${pop('moreFormat', '', { i: 'dots', cls: 'btn-icon btn-sm', label: 'More formatting' })}
        <span class="vsep"></span>
        <button class="btn btn-icon btn-sm m-press" data-act="fmtLine" data-arg="- " aria-label="Bulleted list">${icon('desc', 14)}</button>
        <button class="btn btn-icon btn-sm m-press" data-act="fmtLine" data-arg="1. " aria-label="Numbered list"><span class="t-12 semi">1.</span></button>
        <button class="btn btn-icon btn-sm m-press" data-act="fmtLink" aria-label="Link">${icon('link', 14)}</button>
        <button class="btn btn-icon btn-sm m-press" data-act="descImage" aria-label="Image">${icon('image', 14)}</button>
        ${pop('mentions', '', { i: 'at', cls: 'btn-icon btn-sm', label: 'Mention someone', data: 'data-target="desc"' })}
        ${pop('emojiPick', '', { i: 'smile', cls: 'btn-icon btn-sm', label: 'Emoji', data: 'data-target="desc"' })}
        <span class="grow"></span>
        <button class="btn btn-icon btn-sm m-press" data-act="dictate" data-arg="desc" aria-label="Dictate (Ctrl Shift Space)">${icon('mic', 14)}</button>
        <button class="btn btn-icon btn-sm m-press" data-act="fmtHelp" aria-label="Formatting help">${icon('help', 14)}</button>
      </div>
      <label class="sr-only" for="desc-ed">Description</label>
      <textarea class="textarea" id="desc-ed" dir="auto" data-desc-input>${esc(app.mem.descDraft != null ? app.mem.descDraft : d.desc)}</textarea>
      <div data-dictation></div>
      ${conflict}${app.mem.movedTo ? `<div class="err" role="alert">${icon('info')}<span>This card moved to another board (${esc(app.mem.movedTo)}), so this description can’t be saved here. <button class="linkbtn" data-act="copyText" data-arg="${esc(app.mem.descDraft || '')}">Copy your text</button>, then open the card there.</span></div>` : ''}
      <div class="od-row"><button class="btn btn-solid btn-sm m-press" data-act="saveDesc">Save</button><button class="btn btn-sm m-press" data-act="cancelDesc">Cancel</button><span class="muted t-12 ph-hide-m">Type / for blocks, : for emoji · ⌘Enter saves</span></div>
    </div>`;
  }

  function fieldsSection(app, id, d) {
    if (!GW.powerups.fields || !GW.boardFields.length) return '';
    const v = f => d.fields[f.id];
    const ctl = f => {
      const k = `${id}|${f.id}`, val = v(f);
      if (f.type === 'checkbox') return `<label class="frow" style="padding:0"><input type="checkbox" class="check" ${val ? 'checked' : ''} data-act="fieldCheck" data-arg="${k}" aria-label="${esc(f.n)}"><span class="ink2">${val ? 'Yes' : 'Not yet'}</span></label>`;
      if (f.type === 'dropdown') { const o = f.options.find(x => x.id === val); return `<button class="btn btn-sm ${o ? '' : 'btn-fill'} m-press field-dd" data-act="pop" data-arg="fieldOptions" data-field="${f.id}" data-fid="fd-${f.id}" aria-haspopup="listbox">${o ? GW.lblChip({ n: o.n, c: o.c }, ' is-named') : 'Choose…'}${icon('chevd', 12)}</button>`; }
      if (f.type === 'date') return `<div class="od-row" style="--od-gap:4px"><input class="input input-sm" type="date" value="${esc(val ? val.split('T')[0] : '')}" data-field-input="${k}" data-kind="date" aria-label="${esc(f.n)}"><input class="input input-sm" type="time" value="${esc(val && val.includes('T') ? val.split('T')[1] : '')}" data-field-input="${k}" data-kind="time" aria-label="${esc(f.n)} time" style="width:104px"></div>`;
      const draft = (app.mem.fieldDraft || {})[k];
      return `<input class="input input-sm" ${f.type === 'number' ? 'inputmode="decimal"' : ''} maxlength="${f.type === 'text' ? 1000 : 16}" value="${esc(draft != null ? draft : val || '')}" placeholder="${f.type === 'number' ? 'Add a number…' : 'Add text…'}" data-field-input="${k}" data-kind="${f.type}" aria-label="${esc(f.n)}" aria-describedby="fe-${f.id}"${(app.mem.fieldErr || {})[k] ? ' aria-invalid="true"' : ''}><span class="field-error" id="fe-${f.id}"${(app.mem.fieldErr || {})[k] ? '' : ' hidden'}>Write a number.</span>`;
    };
    return sec('field', 'Custom Fields', pop('fieldsPop', 'Fields', { label: 'Choose a field' }), `<div class="cf-grid">${GW.boardFields.map(f => `<div class="od-field" data-field-row="${f.id}"><span class="field-label">${esc(f.n)}${f.front ? ' · on the front' : ''}</span><span>${ctl(f)}</span></div>`).join('')}</div>`, 'fields');
  }

  function attachSection(app, id, d) {
    if (!d.attachments.length && !app.mem.uploading) return '';
    const row = a => {
      const thumb = a.kind === 'image' ? `<button class="thumb is-img m-press" data-act="viewer" data-arg="${a.id}" aria-label="Open ${esc(a.n)}"><img src="${a.src}" width="${a.w}" height="${a.h}" alt=""></button>` : a.kind === 'link' ? `<span class="thumb">${esc((a.meta || 'link').slice(0, 1).toUpperCase())}</span>` : `<button class="thumb m-press" data-act="viewer" data-arg="${a.id}" aria-label="Open ${esc(a.n)}">${esc(a.ext || 'FILE')}</button>`;
      const editing = app.mem.attEdit === a.id;
      return `<div class="attach" data-att="${a.id}">${thumb}<span class="body">${editing ? `<span class="od-row"><label class="sr-only" for="ae-${a.id}">Name</label><input class="input input-sm" id="ae-${a.id}" value="${esc(a.n)}" data-att-name="${a.id}"><button class="btn btn-sm btn-solid m-press" data-act="attSave" data-arg="${a.id}">Save</button><button class="btn btn-sm m-press" data-act="attCancel">Cancel</button></span>` : `<span dir="auto">${a.kind === 'link' ? `<a class="linkbtn" href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.n)}</a>` : esc(a.n)}${a.cover ? ' <span class="tag">Cover</span>' : ''}</span><span class="sub">${esc(a.meta || '')} · Added ${esc(a.when || 'now')}</span>`}</span>
        ${editing ? '' : `<span class="od-row" style="--od-gap:2px">${a.kind !== 'link' ? `<button class="btn btn-icon btn-sm m-press" data-act="attDownload" data-arg="${a.id}" aria-label="Download ${esc(a.n)}">${icon('upload', 14)}</button>` : ''}<button class="btn btn-icon btn-sm m-press" data-act="pop" data-arg="attachMore" data-att="${a.id}" aria-label="More: ${esc(a.n)}" data-fid="am-${a.id}">${icon('dots', 14)}</button></span>`}</div>`;
    };
    const links = d.attachments.filter(a => a.kind === 'link'), files = d.attachments.filter(a => a.kind !== 'link');
    return sec('clip', 'Attachments', GW.can('editCards') ? pop('attach', 'Add', { cls: 'btn-sm' }) : '', `${app.mem.uploading ? `<div class="attach is-uploading" aria-busy="true"><span class="thumb"><span class="skel m-skel" style="width:24px"></span></span><span class="body"><span>Uploading ${esc(app.mem.uploading)}…</span><span class="sub">Up to 10 MB a file</span></span></div>` : ''}
      ${links.length ? `<div class="field-label">Links</div>${links.map(row).join('')}` : ''}${files.length ? `<div class="field-label">Files</div>${files.map(row).join('')}` : ''}`, 'attachments');
  }

  function checklist(app, id, cl, ci) {
    const hide = (app.mem.hideChecked || {})[cl.id];
    const done = cl.items.filter(i => i.d).length, n = cl.items.length;
    const right = `${done ? `<button class="btn btn-sm m-press" data-act="hideChecked" data-arg="${cl.id}">${hide ? `Show checked items (${done})` : 'Hide checked items'}</button>` : ''}${pop('checklistDelete', 'Delete', { data: `data-cl="${ci}"` })}`;
    const items = cl.items.map((it, i) => hide && it.d ? '' : app.mem.itemEdit === `${ci}|${i}` ? `<div class="chk is-editing"><label class="sr-only" for="ie-${ci}-${i}">Item</label><textarea class="textarea" id="ie-${ci}-${i}" rows="1" dir="auto" data-item-edit="${ci}|${i}">${esc(it.t)}</textarea><button class="btn btn-sm btn-solid m-press" data-act="itemSave" data-arg="${ci}|${i}">Save</button></div>`
      : `<div class="chk${it.d ? ' is-done' : ''}" data-item="${ci}|${i}"><span class="grip" aria-hidden="true">${icon('grip', 14)}</span><label class="hit" data-act="noop"><input type="checkbox" class="check" ${it.d ? 'checked' : ''} data-act="checkItem" data-arg="${ci}|${i}" aria-label="${esc(it.t)}"></label><span class="t" dir="auto" data-act="itemEdit" data-arg="${ci}|${i}">${esc(it.t)}</span>
        <span class="meta">${it.due ? `<button class="tag m-press" data-act="pop" data-arg="itemDue" data-item="${ci}|${i}">${icon('clock')}${C.short(it.due)}</button>` : ''}${it.who ? `<button class="m-press" data-act="pop" data-arg="itemAssign" data-item="${ci}|${i}" aria-label="Assigned to ${GW.people[it.who].n}">${GW.av(it.who, 20)}</button>` : ''}</span>
        <span class="chk-acts">${it.due ? '' : `<button class="btn btn-icon btn-sm m-press" data-act="pop" data-arg="itemDue" data-item="${ci}|${i}" aria-label="Due date">${icon('clock', 14)}</button>`}${it.who ? '' : `<button class="btn btn-icon btn-sm m-press" data-act="pop" data-arg="itemAssign" data-item="${ci}|${i}" aria-label="Assign">${icon('user', 14)}</button>`}<button class="btn btn-icon btn-sm m-press" data-act="pop" data-arg="itemMore" data-item="${ci}|${i}" aria-label="Item actions">${icon('dots', 14)}</button></span></div>`).join('');
    const adding = app.mem.itemAdd === ci;
    return sec('checksq', esc(cl.n), right, `<div class="progress"><span>${n ? Math.round(done / n * 100) : 0}%</span><span class="bar${n && done === n ? ' is-full' : ''}"><i style="--p:${n ? done / n : 0}"></i></span></div>
      ${n && done === n ? `<p class="t-12 ink2">${icon('check', 14)} Everything in this checklist is checked!</p>` : ''}
      <div data-cl-items="${ci}">${items}</div>
      ${adding ? `<div class="composer-box" style="padding:0;background:none"><label class="sr-only" for="ia-${ci}">Add an item</label><textarea class="textarea" id="ia-${ci}" rows="1" placeholder="Add an item" dir="auto" data-item-add="${ci}"></textarea><div class="row"><button class="btn btn-sm btn-solid m-press" data-act="itemAddSave" data-arg="${ci}">Add</button><button class="btn btn-sm m-press" data-act="itemAddCancel">Cancel</button><span class="muted t-12 ph-hide-m">Enter adds · Shift+Enter new line · Esc closes</span></div></div>`
        : `<button class="btn btn-sm btn-fill m-press" data-act="itemAddOpen" data-arg="${ci}" style="align-self:flex-start">${icon('plus', 14)}Add an item</button>`}`, 'cl-' + cl.id);
  }

  function askSection(app, id) {
    const st = (app.mem.ask || {})[id];
    let body = '';
    if (st) {
      if (st.s === 'working') body = `<div class="ask-result" aria-busy="true"><p class="t-12 ink2">${GW.orb('lead', 14)} Lead is working on “${esc(st.k)}”…</p><span class="skel m-skel" style="width:90%"></span><span class="skel m-skel" style="width:64%"></span><div class="od-row">${b('askDismiss', 'Dismiss')}</div></div>`;
      if (st.s === 'suggestion') body = `<div class="ask-result m-rise"><p class="t-12 ink2">${esc(st.k)}</p><div dir="auto" class="md">${C.md(st.text)}</div><div class="od-row">${b('askAdd', 'Add', { cls: 'btn-sm btn-solid' })}${b('askDismiss', 'Dismiss')}</div></div>`;
      if (st.s === 'empty') body = `<div class="ask-result m-rise"><p dir="auto">${esc(st.text)}</p><div class="od-row">${b('askDismiss', 'OK')}</div></div>`;
      if (st.s === 'error') body = `<div class="err" role="alert">${icon('info')}<span>${esc(st.text)} <button class="linkbtn" data-act="askRun" data-arg="${esc(st.k)}">Try again</button></span></div>`;
      if (st.s === 'nomodel') body = `<div class="err" role="alert">${icon('info')}<span>${esc(st.text)} ${GW.can('aiAdmin') ? '<button class="linkbtn" data-act="settingsArg" data-arg="Providers">Connect one in Providers</button>' : 'Ask an Administrator to connect one in Settings › Providers.'}</span></div>`;
    }
    if (!GW.can('editCards')) return `<section class="sec ask"><div class="ask-head">${GW.orb('lead', 20)}<h3 class="semi">Ask Lead</h3></div><p class="refused">${icon('info')}<span>Lead’s acts are for people who can change this card. Ask a board member to run them.</span></p></section>`;
    if (GW.aiOn === false) return `<section class="sec ask"><div class="ask-head">${GW.orb('lead', 20)}<h3 class="semi">Ask Lead</h3></div><p class="refused">${icon('info')}<span>AI features are off for you. <button class="linkbtn" data-act="settingsArg" data-arg="Your account">Turn them on in Settings › Your account</button>.</span></p></section>`;
    return `<section class="sec ask"><div class="ask-head">${GW.orb('lead', 20)}<h3 class="semi">Ask Lead</h3><span class="muted t-12">about this card</span></div>
      <div class="actrow">${['Summarise', 'Suggest a checklist', 'Make a cover image'].map(n => `<button class="btn btn-sm m-press" data-act="askRun" data-arg="${n}"${st && st.s === 'working' ? ' disabled' : ''}>${n}</button>`).join('')}<button class="btn btn-sm m-press" data-act="askImage">${icon('image', 14)}Make a card from an image…</button></div>
      <div data-ask-result>${body}</div></section>`;
  }

  /* comments and activity */
  function side(app, id, d) {
    const showDetails = app.mem.showDetails !== false;
    const editing = app.mem.cmEdit;
    const comment = cm => {
      const reacts = Object.entries(cm.react || {}).filter(([, w]) => w.length).map(([e, w]) => `<button class="react-chip m-press" data-act="react" data-arg="${cm.id}|${e}" aria-pressed="${w.includes(GW.me)}" aria-label="${e} ${w.length}, ${w.map(GW.nameOf).join(', ')}">${e}<span>${w.length}</span></button>`).join('');
      if (cm.noComment) return `<div class="comment is-agent" id="comment-${cm.id}"><span>${GW.orb(cm.who, 24)}</span><div><div class="head"><span class="semi">${GW.nameOf(cm.who)}</span><span class="meta">${esc(cm.time)}</span></div><p class="t-12 ink2">Finished without a comment. <button class="linkbtn" data-act="openRun" data-arg="${cm.run}">Open the Run ${cm.run}</button></p></div></div>`;
      if (cm.working) return `<div class="comment" id="comment-${cm.id}"><span>${GW.orb(cm.who, 24)}</span><div><div class="head"><span class="semi">${GW.nameOf(cm.who)}</span><span class="meta">is working on it…</span></div><div class="bubble" aria-busy="true"><span class="skel m-skel" style="width:80%;display:block"></span></div></div></div>`;
      return `<div class="comment${cm.agent ? ' is-agent' : ''}" id="comment-${cm.id}"><span>${GW.face(cm.who, 24)}</span><div>
        <div class="head"><span class="semi">${GW.nameOf(cm.who)}</span><span class="meta">${esc(cm.time)}${cm.edited ? ' · edited' : ''}</span></div>
        ${cm.about ? `<p class="t-12 muted">${icon('clip', 12)} About ${esc(cm.about)}</p>` : ''}
        ${editing === cm.id ? `<label class="sr-only" for="ce-${cm.id}">Edit comment</label><textarea class="textarea" id="ce-${cm.id}" dir="auto" data-cm-edit="${cm.id}">${esc(cm.text)}</textarea><div class="od-row"><button class="btn btn-sm btn-solid m-press" data-act="cmSave" data-arg="${cm.id}">Save</button><button class="btn btn-sm m-press" data-act="cmCancel">Cancel</button></div>`
          : `<div class="bubble md" dir="auto">${C.md(cm.text)}</div>`}
        ${cm.run ? `<p class="t-12"><button class="linkbtn" data-act="openRun" data-arg="${cm.run}">Open the Run ${cm.run}</button>${cm.agent ? ' · Agent comments can’t be edited' : ''}</p>` : ''}
        ${reacts ? `<div class="reacts">${reacts}</div>` : ''}
        <div class="acts">${GW.acts.reactQuick ? `<button class="btn btn-icon btn-sm m-press" data-act="pop" data-arg="react8" data-cm="${cm.id}" aria-label="Add reaction" data-fid="rx-${cm.id}">${icon('smile', 14)}</button>` : ''}<button class="btn btn-sm m-press" data-act="cmReply" data-arg="${cm.id}">Reply</button><button class="btn btn-sm m-press" data-act="cmLink" data-arg="${cm.id}">Copy link</button>${!cm.agent && cm.who === GW.me ? `<button class="btn btn-sm m-press" data-act="cmEdit" data-arg="${cm.id}">Edit</button>` : ''}${!cm.agent && (cm.who === GW.me || GW.atLeast('admin')) ? pop('cmDelete', 'Delete', { data: `data-cm="${cm.id}"` }) : ''}</div>
      </div></div>`;
    };
    return `<div class="side-head"><h3 class="grow semi">Comments and activity</h3><button class="btn btn-sm btn-fill m-press" data-act="showDetails" aria-pressed="${showDetails}">${showDetails ? 'Hide details' : 'Show details'}</button></div>
      <div class="side-scroll">
        ${GW.can('comment') ? '' : `<p class="refused">${icon('info')}<span>${GW.boardInfo.settings.comment === 'nobody' ? 'Comments are off on this board.' : 'Only board members can comment on this board.'}</span></p>`}
        <div class="comment-new"${GW.can('comment') ? '' : ' hidden'}>
          <label class="sr-only" for="${app.phone ? 'p' : 'd'}-cmt">Write a comment</label><textarea class="textarea" id="${app.phone ? 'p' : 'd'}-cmt" placeholder="Write a comment… @ mentions people, Agents, cards and boards" data-comment dir="auto">${esc(app.mem.cmDraft || '')}</textarea>
          <div class="od-row ed-bar"><button class="btn btn-sm btn-solid m-press" data-act="postComment">Save</button>${[['**', 'B', 'Bold'], ['*', 'I', 'Italic'], ['~~', 'S', 'Strikethrough'], ['`', '‹›', 'Code']].map(([m, t, n]) => `<button class="btn btn-icon btn-sm m-press" data-act="fmt" data-arg="${m}" data-target="comment" aria-label="${n}"><span class="semi">${t}</span></button>`).join('')}<button class="btn btn-icon btn-sm m-press" data-act="fmtLine" data-arg="- " data-target="comment" aria-label="Bulleted list">${icon('desc', 14)}</button><button class="btn btn-icon btn-sm m-press" data-act="fmtLine" data-arg="> " data-target="comment" aria-label="Quote"><span class="semi">“</span></button>${pop('mentions', '', { i: 'at', cls: 'btn-icon btn-sm', label: 'Mention', data: 'data-target="comment"' })}<button class="btn btn-icon btn-sm m-press" data-act="dictate" data-arg="comment" aria-label="Dictate">${icon('mic', 14)}</button></div>
          <div data-dictation-comment></div>
        </div>
        <div data-comment-list style="display:flex;flex-direction:column;gap:12px">${d.comments.map(comment).join('')}</div>
        ${showDetails ? d.activity.map(a => `<div class="comment is-activity"><span>${GW.face(a.who, 24)}</span><div><p class="text"><span class="semi">${GW.nameOf(a.who)}</span> ${esc(a.text)}</p><span class="muted t-11">${esc(a.time)}</span></div></div>`).join('') : ''}
        <button class="btn btn-sm m-press" data-act="olderComments" style="align-self:flex-start">Show older comments</button>
      </div>`;
  }

  function mirrorWindow(app, id) {
    const c = GW.cards[id], o = GW.cards[c.mirrorOf];
    return `<section class="peek" role="dialog" aria-label="Mirror: ${esc(c.t)}" data-peek="${id}">
      <header class="peek-head">${icon('mirror', 16)}<span class="semi grow">Mirror</span><button class="btn btn-icon m-press" data-act="closeCard" aria-label="Close (Esc)">${icon('x')}</button></header><div hidden></div>
      <div class="peek-body"><div class="peek-main"><div class="card-title-big"><h2 tabindex="-1" dir="auto">${esc(o ? o.t : c.t)}</h2></div>
        <p class="ink2">A mirror shows a card on another list. Changes happen on the card itself.</p>
        <div class="actrow">${b('openOriginal', 'Open the card', { cls: 'btn btn-solid', arg: c.mirrorOf })}${pop('moveCard', 'Move', { cls: 'btn btn-fill' })}${pop('shareCard', 'Share', { cls: 'btn btn-fill' })}${b('archiveCard', 'Archive', { cls: 'btn btn-fill' })}${pop('cardActions', 'Delete', { cls: 'btn btn-danger', data: 'data-level="delete"' })}</div></div></div><footer class="peek-foot"><span class="muted t-12">Mirror of a card on ${esc((H.listOf(c.mirrorOf) || {}).n || 'this board')}</span></footer>
    </section>`;
  }

  C.mapSvg = mapSvg;
  function mapSvg(loc) {
    return `<svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><g stroke="rgba(245,245,245,.1)" stroke-width="1.6" fill="none"><path d="M-2 30 L45 17 L102 25"/><path d="M30 -2 L35 42"/><path d="M65 -2 L70 42"/></g><g stroke="rgba(245,245,245,.06)" stroke-width=".6" fill="none"><path d="M0 8 L100 12"/><path d="M14 0 L12 40"/><path d="M86 0 L88 40"/></g>${loc ? `<circle cx="${loc.x}" cy="${loc.y * .4}" r="1.6" fill="var(--ink-1)"/><circle cx="${loc.x}" cy="${loc.y * .4}" r="3.4" fill="none" stroke="var(--ink-1)" stroke-opacity=".35" stroke-width=".5"/>` : ''}</svg>`;
  }

  /* ── behaviour bound after each render ── */
  C.keep = (app, fn) => {
    const m = app.root.querySelector('[data-peek-main]'), y = m ? m.scrollTop : 0;
    const sd = app.root.querySelector('.peek-side .side-scroll'), y2 = sd ? sd.scrollTop : 0;
    fn();
    const m2 = app.root.querySelector('[data-peek-main]'); if (m2) m2.scrollTop = y;
    const s2 = app.root.querySelector('.peek-side .side-scroll'); if (s2) s2.scrollTop = y2;
  };
  C.redraw = app => { C.sync(app.s.card); C.keep(app, () => app.update('body')); };
  C.scrollTo = (app, el) => { const m = app.root.querySelector('[data-peek-main]'); if (m && el) m.scrollTop = el.getBoundingClientRect().top - m.getBoundingClientRect().top + m.scrollTop - 16; };

  C.bind = app => {
    const pk = app.root.querySelector('.peek[data-peek]');
    if (!pk) return;
    const id = app.s.card;
    const h = pk.querySelector('[data-title-edit]');
    if (h) {
      h.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); h.blur(); } if (e.key === 'Escape') { e.stopPropagation(); h.textContent = GW.cards[id].t; h.blur(); } });
      h.addEventListener('blur', () => { const v = h.textContent.trim(); if (v && v !== GW.cards[id].t) { const old = GW.cards[id].t; GW.cards[id].t = v; C.redraw(app); app.toast('Title saved.', () => { GW.cards[id].t = old; C.redraw(app); }); } else if (!v) h.textContent = GW.cards[id].t; });
    }
    /* compact band once the title scrolls away */
    const main = pk.querySelector('[data-peek-main]'), band = pk.querySelector('[data-compact]');
    if (main && band && h && 'IntersectionObserver' in window) {
      new IntersectionObserver(([en]) => { const on = !en.isIntersecting; band.classList.toggle('is-on', on); band.setAttribute('aria-hidden', !on); band.querySelectorAll('input,button').forEach(x => x.tabIndex = on ? 0 : -1); }, { root: main, threshold: 0 }).observe(h);
    }
    /* drop files / paste a file */
    const drop = pk.querySelector('[data-drop]');
    let depth = 0;
    pk.addEventListener('dragenter', e => { if (![...(e.dataTransfer.types || [])].includes('Files')) return; depth++; drop.hidden = false; });
    pk.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) drop.hidden = true; });
    pk.addEventListener('dragover', e => { if ([...(e.dataTransfer.types || [])].includes('Files')) e.preventDefault(); });
    pk.addEventListener('drop', e => { e.preventDefault(); depth = 0; drop.hidden = true; C.addFiles(app, e.dataTransfer.files); });
    pk.addEventListener('paste', e => { const f = e.clipboardData && e.clipboardData.files; if (f && f.length && !e.target.closest('textarea,input')) { e.preventDefault(); C.addFiles(app, f); } });
    /* description editor: "/" blocks, ":" emoji, ⌘Enter saves */
    const ed = pk.querySelector('[data-desc-input]');
    if (ed) {
      ed.style.height = Math.max(160, ed.scrollHeight) + 'px';
      if (app.mem.descFocus) { ed.focus(); app.mem.descFocus = false; }
      ed.addEventListener('input', () => {
        app.mem.descDraft = ed.value;
        const pos = ed.selectionStart, before = ed.value.slice(0, pos), line = before.split('\n').pop();
        if (line === '/') app.openPop('slash', ed);
        const m = before.match(/:([a-z_]{2,})$/);
        if (m) app.openPop('emojiSuggest', ed, { q: m[1], target: 'desc' });
        else if (app.pop && app.pop.kind === 'emojiSuggest') app.closePop(false);
      });
      ed.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); A.saveDesc(app); } if (e.key === 'Escape' && !app.pop) { e.stopPropagation(); A.cancelDesc(app); } });
    }
    /* comment box: "@" opens mentions, Enter with ⌘ saves */
    const cm = pk.querySelector('[data-comment]');
    if (cm) {
      if (app.mem.cmFocus) { cm.focus(); cm.setSelectionRange(cm.value.length, cm.value.length); app.mem.cmFocus = false; }
      cm.addEventListener('input', () => { app.mem.cmDraft = cm.value; const before = cm.value.slice(0, cm.selectionStart); const m = before.match(/(^|\s)@(\w*)$/); if (m) app.openPop('mentions', cm, { q: m[2], target: 'comment', inline: true }); else if (app.pop && app.pop.kind === 'mentions' && app.pop.arg && app.pop.arg.inline) app.closePop(false); });
      cm.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); A.postComment(app); } });
    }
    const ia = pk.querySelector('[data-item-add]');
    if (ia) { ia.focus(); ia.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); A.itemAddSave(app, { dataset: { arg: ia.dataset.itemAdd } }); } if (e.key === 'Escape') { e.stopPropagation(); A.itemAddCancel(app); } }); }
    const ie = pk.querySelector('[data-item-edit]');
    if (ie) { ie.focus(); ie.select(); ie.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); A.itemSave(app, { dataset: { arg: ie.dataset.itemEdit } }); } if (e.key === 'Escape') { e.stopPropagation(); app.mem.itemEdit = null; C.redraw(app); } }); }
    pk.querySelectorAll('[data-field-input]').forEach(inp => {
      const save = () => C.saveField(app, inp);
      inp.addEventListener('change', save);
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
      inp.addEventListener('input', () => { (app.mem.fieldDraft = app.mem.fieldDraft || {})[inp.dataset.fieldInput] = inp.value; });
    });
    pk.querySelectorAll('[data-att-name]').forEach(inp => { inp.focus(); inp.select(); inp.addEventListener('keydown', e => { if (e.key === 'Enter') A.attSave(app, { dataset: { arg: inp.dataset.attName } }); if (e.key === 'Escape') { e.stopPropagation(); A.attCancel(app); } }); });
    pk.querySelectorAll('[data-cm-edit]').forEach(t => { t.focus(); t.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); A.cmCancel(app); } if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) A.cmSave(app, { dataset: { arg: t.dataset.cmEdit } }); }); });
    /* card keys: Space joins or leaves, J/K and arrows go to the next or previous card */
    pk.addEventListener('keydown', e => {
      if (GW.isTyping(e) || e.metaKey || e.ctrlKey || e.altKey || app.pop || app.modal) return;
      if (e.key === ' ' && !e.target.closest('button,input,label')) { e.preventDefault(); A.joinCard(app); }
      else if ((e.key === 'j' || e.key === 'k') && !e.target.closest('input,textarea')) { e.preventDefault(); C.step(app, e.key === 'j' ? 1 : -1); }
    });
  };
  C.step = (app, dir) => { const l = H.listOf(app.s.card); if (!l) return; const ids = l.cards.filter(x => !GW.cards[x].sep), i = ids.indexOf(app.s.card), n = ids[i + dir]; if (n) A.openCard(app, { dataset: { arg: n } }); };

  C.saveField = (app, inp) => {
    const [id, fid] = inp.dataset.fieldInput.split('|'), f = GW.boardFields.find(x => x.id === fid), d = C.d(id), k = inp.dataset.fieldInput;
    app.mem.fieldErr = app.mem.fieldErr || {};
    let v = inp.value.trim();
    if (f.type === 'number' && v && (isNaN(Number(v.replace(/,/g, ''))) || Math.abs(Number(v.replace(/,/g, ''))) >= 1e15)) { app.mem.fieldErr[k] = true; C.redraw(app); const n = app.root.querySelector(`[data-field-input="${k}"]`); n && n.focus(); return; }
    delete app.mem.fieldErr[k]; if (app.mem.fieldDraft) delete app.mem.fieldDraft[k];
    if (f.type === 'date') { const row = inp.closest('.od-row'), dv = row.querySelector('[data-kind="date"]').value, tv = row.querySelector('[data-kind="time"]').value; v = dv ? (tv ? `${dv}T${tv}` : dv) : ''; }
    if (d.fields[fid] === v) return;
    d.fields[fid] = v; C.redraw(app); app.toast(`${f.n} saved.`);
  };

  C.addFiles = (app, files) => {
    const id = app.s.card, d = C.d(id);
    [...files].forEach(f => {
      if (f.size > 10 * 1024 * 1024) { app.toast(`${f.name} could not be attached: it is larger than 10 MB.`); return; }
      app.mem.uploading = f.name; C.redraw(app);
      setTimeout(() => {
        const isImg = /^image\//.test(f.type), url = isImg ? URL.createObjectURL(f) : null;
        const a = { id: 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), kind: isImg ? 'image' : 'file', n: f.name, ext: (f.name.split('.').pop() || 'file').toUpperCase().slice(0, 4), meta: `${Math.max(1, Math.round(f.size / 1024))} KB`, when: 'just now', src: url, w: 160, h: 120 };
        if (isImg) { const im = new Image(); im.onload = () => { a.w = im.naturalWidth; a.h = im.naturalHeight; C.redraw(app); }; im.src = url; }
        d.attachments.unshift(a); app.mem.uploading = null; d.activity.unshift({ who: GW.me, time: 'just now', text: `attached ${f.name}` });
        C.redraw(app); app.toast(`${f.name} attached.`, () => { d.attachments.splice(d.attachments.indexOf(a), 1); C.redraw(app); });
      }, 600);
    });
  };
  C.pickFiles = (app, opts = {}) => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.multiple = !opts.single; if (opts.accept) inp.accept = opts.accept;
    inp.addEventListener('change', () => (opts.on || (fl => C.addFiles(app, fl)))(inp.files));
    inp.click();
  };

  /* ── card actions ── */
  const mine = app => C.d(app.s.card);
  Object.assign(A, {
    watchCard(app, el) { const c = GW.cards[app.s.card]; c.watch = !c.watch; C.redraw(app); app.toast(c.watch ? 'You are watching this card.' : 'You stopped watching this card.', () => { c.watch = !c.watch; C.redraw(app); }); },
    toggleDoneBig(app, el) { const c = GW.cards[app.s.card]; c.done = el.checked; C.redraw(app); app.toast(el.checked ? 'Marked complete.' : 'Marked incomplete.', () => { c.done = !c.done; C.redraw(app); }); },
    dueDone(app, el) { const d = mine(app); d.dates.done = el.checked; C.redraw(app); app.toast(el.checked ? 'Due date marked complete.' : 'Due date marked incomplete.'); },
    joinCard(app) { const c = GW.cards[app.s.card]; c.m = c.m || []; const on = c.m.includes(GW.me); H.tog(c.m, GW.me); C.redraw(app); app.toast(on ? 'You left this card.' : 'You joined this card.', () => { H.tog(c.m, GW.me); C.redraw(app); }); },
    vote(app) { const d = mine(app), on = d.voters.includes(GW.me); H.tog(d.voters, GW.me); d.votes = d.voters.length; C.redraw(app); app.toast(on ? 'Vote removed.' : 'Voted.'); },
    removeLocation(app) { const d = mine(app), old = d.location; d.location = null; C.redraw(app); app.toast('Location removed.', () => { d.location = old; C.redraw(app); }); },
    descFold(app) { app.mem.descOpen = app.mem.descOpen === app.s.card ? null : app.s.card; C.keep(app, () => app.update('body')); },
    editDesc(app, el, e) { if (e && e.target.closest('a')) return; app.mem.descEdit = app.s.card; app.mem.descDraft = null; app.mem.descFocus = true; app.mem.descOpened = mine(app).desc;
      C.keep(app, () => app.update('body'));
      if (app.s.card === 'k4' && !app.mem.descConflictShown) { app.mem.descConflictShown = true; setTimeout(() => { if (app.mem.descEdit !== 'k4') return; app.mem.descPresence = true; mine(app).desc += '\n\nMona: add the early-bird price to the last frame.'; const t = app.root.querySelector('[data-desc-input]'); if (t) app.mem.descDraft = t.value; C.keep(app, () => app.update('body')); }, 6000); } },
    saveDesc(app) {
      const t = app.root.querySelector('[data-desc-input]'), d = mine(app);
      if (app.mem.descUploading) { app.toast('Wait for the images to finish uploading, then save.'); return; }
      if (d.desc !== app.mem.descOpened && !app.mem.descForce) { app.mem.descConflict = true; app.mem.descDraft = t.value; C.keep(app, () => app.update('body')); return; }
      const old = d.desc; d.desc = t.value; Object.assign(app.mem, { descEdit: null, descDraft: null, descConflict: false, descPresence: false, descForce: false });
      C.redraw(app); app.toast('Description saved.', () => { d.desc = old; C.redraw(app); });
    },
    cancelDesc(app) { Object.assign(app.mem, { descEdit: null, descDraft: null, descConflict: false, descPresence: false }); C.keep(app, () => app.update('body')); },
    descTakeTheirs(app) { Object.assign(app.mem, { descDraft: mine(app).desc, descConflict: false, descOpened: mine(app).desc }); C.keep(app, () => app.update('body')); },
    descKeepMine(app) { app.mem.descForce = true; app.mem.descConflict = false; A.saveDesc(app); },
    descImage(app) {
      C.pickFiles(app, { single: true, accept: 'image/*', on: fl => { const f = fl[0]; if (!f) return; const t = app.root.querySelector('[data-desc-input]'); app.mem.descUploading = true; const url = URL.createObjectURL(f); C.insert(t, `\n![${f.name}](${url})\n`); setTimeout(() => { app.mem.descUploading = false; app.toast(`${f.name} uploaded.`); }, 700); } });
    },
    fmt(app, el) { const t = el.dataset.target === 'comment' ? app.root.querySelector('[data-comment]') : app.root.querySelector('[data-desc-input]'); C.wrap(t, el.dataset.arg); },
    fmtLine(app, el) { const t = el.dataset.target === 'comment' ? app.root.querySelector('[data-comment]') : app.root.querySelector('[data-desc-input]'); C.linePrefix(t, el.dataset.arg); },
    fmtLink(app) { const t = app.root.querySelector('[data-desc-input]'); const sel = t.value.slice(t.selectionStart, t.selectionEnd) || 'link text'; C.insert(t, `[${sel}](https://)`); },
    fmtHelp(app, el) { app.openModal(`<div class="pop-head"><span class="pop-title">Formatting help</span><button class="btn btn-icon m-press" data-act="closeModal" aria-label="Close">${icon('x')}</button></div><div class="pop-pad"><table class="wtable"><tbody>${[['# Heading', 'Heading 1 (## and ### for 2 and 3)'], ['**bold**', 'Bold'], ['*italic*', 'Italic'], ['~~strike~~', 'Strikethrough'], ['`code`', 'Code'], ['- item', 'Bulleted list'], ['1. item', 'Numbered list'], ['> quote', 'Quote'], ['---', 'Divider'], ['[text](url)', 'Link'], [':smile:', 'Emoji (type : and two letters)'], ['@Mona, @card, @board', 'Mention a person, everyone on the card, or everyone on the board'], ['/', 'Block menu at the start of a line']].map(([a, b2]) => `<tr><td><code>${esc(a)}</code></td><td>${esc(b2)}</td></tr>`).join('')}</tbody></table></div>`, { cls: 'modal modal-sm', label: 'Formatting help', ret: el }); },
    hideChecked(app, el) { const m = (app.mem.hideChecked = app.mem.hideChecked || {}); m[el.dataset.arg] = !m[el.dataset.arg]; C.keep(app, () => app.update('body')); },
    checkItem(app, el) { const [ci, i] = el.dataset.arg.split('|').map(Number), it = mine(app).checklists[ci].items[i]; it.d = el.checked; C.redraw(app); },
    itemEdit(app, el) { app.mem.itemEdit = el.dataset.arg; C.keep(app, () => app.update('body')); },
    itemSave(app, el) { const [ci, i] = el.dataset.arg.split('|').map(Number), t = app.root.querySelector('[data-item-edit]'), v = t.value.trim(); if (v) mine(app).checklists[ci].items[i].t = v; app.mem.itemEdit = null; C.redraw(app); },
    itemAddOpen(app, el) { app.mem.itemAdd = +el.dataset.arg; C.keep(app, () => app.update('body')); },
    itemAddCancel(app) { app.mem.itemAdd = null; C.keep(app, () => app.update('body')); },
    itemAddSave(app, el) { const ci = +el.dataset.arg, t = app.root.querySelector('[data-item-add]'), v = t.value.trim(); if (!v) { t.focus(); return; } const cl = mine(app).checklists[ci]; if (cl.items.length >= 200) { app.toast('A checklist holds up to 200 items.'); return; } cl.items.push({ t: v, d: false }); C.redraw(app); },
    runButton(app, el) { const n = mine(app).buttons[+el.dataset.arg]; el.classList.add('is-loading'); setTimeout(() => { const l = GW.lists.find(x => x.n === 'Review'), c = GW.cards[app.s.card]; if (n === 'Send to Review' && l && H.listOf(app.s.card) !== l) { const f = H.listOf(app.s.card); f.cards.splice(f.cards.indexOf(app.s.card), 1); l.cards.push(app.s.card); c.m = c.m || []; if (!c.m.includes('mona')) c.m.push('mona'); } if (n === 'Due next Friday') { const d = mine(app); d.dates = Object.assign({ start: null, time: '12:00', repeat: 'Never', reminder: '1 day before', done: false }, d.dates || {}, { due: '2026-12-25' }); } C.redraw(app); app.toast(`Ran “${n}”.`); }, 500); },
    askRun(app, el) {
      const id = app.s.card, k = el.dataset.arg, ask = (app.mem.ask = app.mem.ask || {});
      if (k === 'Make a cover image') { ask[id] = { s: 'nomodel', k, text: 'Lead can’t make images: no image model is connected.' }; C.keep(app, () => app.update('body')); return; }
      ask[id] = { s: 'working', k }; C.keep(app, () => app.update('body'));
      setTimeout(() => {
        if (!ask[id] || ask[id].s !== 'working') return;
        const d = C.d(id);
        if (k === 'Summarise') ask[id] = d.desc ? { s: 'suggestion', k, text: `${GW.cards[id].t}: ${d.desc.split('\n')[0]}` } : { s: 'empty', k, text: 'Lead finished: there is nothing to summarise yet. Add a description or comments first.' };
        else ask[id] = { s: 'suggestion', k, checklist: true, text: '- Record the voice-over\n- Cut to 60 seconds\n- Add Arabic captions\n- Schedule for Sunday 7 PM' };
        C.keep(app, () => app.update('body'));
      }, 1100);
    },
    askImage(app) {
      C.pickFiles(app, { single: true, accept: 'image/png,image/jpeg,image/webp', on: fl => { const f = fl[0], id = app.s.card, ask = (app.mem.ask = app.mem.ask || {}); if (!f) return; if (f.size > 2 * 1024 * 1024) { ask[id] = { s: 'error', k: 'Make a card from an image…', text: `${f.name} is larger than 2 MB, so Lead couldn’t read it.` }; C.keep(app, () => app.update('body')); return; } ask[id] = { s: 'working', k: 'Make a card from an image' }; C.keep(app, () => app.update('body')); setTimeout(() => { ask[id] = { s: 'empty', k: '', text: `Lead read ${f.name} but found no text to turn into a card.` }; C.keep(app, () => app.update('body')); }, 1200); } });
    },
    askAdd(app) {
      const id = app.s.card, st = app.mem.ask[id], d = mine(app);
      if (st.checklist) d.checklists.push({ id: 'cl' + Date.now().toString(36), n: 'Suggested by Lead', items: st.text.split('\n').map(x => ({ t: x.replace(/^- /, ''), d: false })) });
      else d.comments.unshift({ id: 'cm' + Date.now().toString(36), who: 'lead', time: 'just now', text: st.text, agent: true, run: 'R-' + (120 + d.comments.length), react: {} });
      delete app.mem.ask[id]; C.redraw(app); app.toast(st.checklist ? 'Checklist added.' : 'Summary added as a comment.');
    },
    askDismiss(app) { delete (app.mem.ask || {})[app.s.card]; C.keep(app, () => app.update('body')); },
    toggleComments(app) {
      if (app.s.cardFull) { app.s.sideOpen = !app.s.sideOpen; app.update('body'); return; }
      const c = app.root.querySelector('[data-comments-inline]'); if (c) { C.scrollTo(app, c); const t = c.querySelector('[data-comment]'); t && t.focus({ preventScroll: true }); }
    },
    showDetails(app) { app.mem.showDetails = app.mem.showDetails === false; C.keep(app, () => app.update('body')); },
    olderComments(app, el) { el.outerHTML = '<span class="muted t-12">That is every comment on this card.</span>'; },
    postComment(app) {
      const t = app.root.querySelector('[data-comment]'), v = t.value.trim(); if (!v) { t.focus(); return; }
      const d = mine(app), cm = { id: 'cm' + Date.now().toString(36), who: GW.me, time: 'just now', text: v, react: {}, about: app.mem.cmAbout || null };
      d.comments.unshift(cm); app.mem.cmDraft = ''; app.mem.cmAbout = null;
      const agent = GW.agents.find(a => new RegExp('@' + a.n.split(' ')[0] + '\\b', 'i').test(v));
      if (agent) {
        const w = { id: cm.id + 'r', who: agent.id, working: true, react: {} }; d.comments.unshift(w);
        setTimeout(() => { Object.assign(w, { working: false, agent: true, time: 'just now', run: 'R-' + (121 + d.comments.length), text: agent.id === 'ads' ? 'I couldn’t answer: this card has no ad spend to read. Add the budget field and ask me again.' : `On it. I read the card: the example still needs Karim’s check, so I put a reminder on that item.` }); C.redraw(app); }, 1400);
      }
      const all = /@board\b/.test(v) ? 'Everyone on this board was notified.' : /@card\b/.test(v) ? 'Everyone on this card was notified.' : 'Comment saved.';
      C.redraw(app); app.toast(all, () => { d.comments = d.comments.filter(x => x !== cm); C.redraw(app); });
    },
    cmReply(app, el) { const cm = mine(app).comments.find(x => x.id === el.dataset.arg); app.mem.cmDraft = `@${GW.nameOf(cm.who)} `; app.mem.cmFocus = true; C.keep(app, () => app.update('body')); },
    cmLink(app, el) { const link = `${location.href.split('#')[0]}#/card/c${mine(app).num}#comment-${el.dataset.arg}`; try { (navigator.clipboard && navigator.clipboard.writeText(link).catch(() => {})); } catch (e) {} app.toast('Link to this comment copied.'); },
    cmEdit(app, el) { app.mem.cmEdit = el.dataset.arg; C.keep(app, () => app.update('body')); },
    cmCancel(app) { app.mem.cmEdit = null; C.keep(app, () => app.update('body')); },
    cmSave(app, el) { const cm = mine(app).comments.find(x => x.id === el.dataset.arg), t = app.root.querySelector(`[data-cm-edit="${el.dataset.arg}"]`); if (t.value.trim()) { cm.text = t.value.trim(); cm.edited = true; } app.mem.cmEdit = null; C.redraw(app); app.toast('Comment saved.'); },
    react(app, el) { const [cid, e] = el.dataset.arg.split('|'), cm = mine(app).comments.find(x => x.id === cid); cm.react = cm.react || {}; cm.react[e] = cm.react[e] || []; H.tog(cm.react[e], GW.me); if (app.pop) app.closePop(false); C.redraw(app); },
    reactQuick: true,
    openRun(app, el) { app.toast(`Run ${el.dataset.arg} opens on the Kanban board, beside the task it belongs to.`); },
    openOriginal(app, el) { A.openCard(app, { dataset: { arg: el.dataset.arg } }); },
    restoreCard(app, el) { const id = app.s.card, c = GW.cards[id]; c.archived = false; const z = (GW.archive.cards || []).find(x => x.id === id); const l = GW.lists.find(x => x.id === (z && z.list)) || GW.lists[0]; if (!l.cards.includes(id)) l.cards.push(id); GW.archive.cards = GW.archive.cards.filter(x => x.id !== id); C.redraw(app); app.toast(el.dataset.arg === 'send' ? `Sent back to ${l.n}.` : 'Card restored.'); },
    archiveCard(app) { const id = app.s.card, c = GW.cards[id], l = H.listOf(id); if (!l) return; const ix = l.cards.indexOf(id); app.closePop(false); l.cards.splice(ix, 1); c.archived = true; GW.archive.cards.unshift({ id, t: c.t, list: l.id }); C.redraw(app); app.toast('Card archived.', () => { c.archived = false; l.cards.splice(ix, 0, id); GW.archive.cards = GW.archive.cards.filter(x => x.id !== id); C.redraw(app); }); },
    attDownload(app, el) { const a = mine(app).attachments.find(x => x.id === el.dataset.arg); const link = document.createElement('a'); link.href = a.src || 'data:text/plain,' + encodeURIComponent(a.n); link.download = a.n; link.click(); app.toast(`Downloading ${a.n}.`); },
    attSave(app, el) { const a = mine(app).attachments.find(x => x.id === el.dataset.arg), v = app.root.querySelector(`[data-att-name="${a.id}"]`).value.trim(); if (v) a.n = v; app.mem.attEdit = null; C.redraw(app); app.toast('Attachment renamed.'); },
    attCancel(app) { app.mem.attEdit = null; C.keep(app, () => app.update('body')); },
    viewer(app, el) { C.viewer(app, el.dataset.arg, el); }
  });

  /* attachment viewer: images and files, n of m, arrows */
  C.viewer = (app, aid, ret) => {
    const list = mine(app).attachments.filter(a => a.kind !== 'link');
    let i = Math.max(0, list.findIndex(a => a.id === aid));
    const draw = () => {
      const a = list[i];
      return `<div class="pop-head"><span class="pop-title" dir="auto">${esc(a.n)}</span><span class="muted t-12">${i + 1} of ${list.length}</span><button class="btn btn-sm m-press" data-act="attDownload" data-arg="${a.id}">${icon('upload', 14)}Download</button><button class="btn btn-icon m-press" data-act="closeModal" aria-label="Close (Esc)">${icon('x')}</button></div>
        <div class="viewer-stage">${a.kind === 'image' ? `<img src="${a.src}" width="${a.w}" height="${a.h}" alt="${esc(a.n)}">` : a.ext === 'PDF' && a.src ? `<iframe class="viewer-pdf" src="${a.src}" title="${esc(a.n)}"></iframe>` : `<div class="empty" style="align-items:center"><span class="thumb" style="width:96px;height:120px;display:grid;place-items:center;border-radius:8px;background:var(--fill-btn-hover)">${esc(a.ext || 'FILE')}</span><p>${esc(a.n)} has no preview here. Download it to open.</p></div>`}</div>
        <div class="pop-foot"><button class="btn m-press" data-act="viewerStep" data-arg="-1" ${i === 0 ? 'disabled' : ''} aria-label="Previous (←)">${icon('chevl')}Previous</button><span class="grow"></span><button class="btn m-press" data-act="viewerStep" data-arg="1" ${i === list.length - 1 ? 'disabled' : ''} aria-label="Next (→)">Next${icon('chevr')}</button></div>`;
    };
    const wrap = app.openModal(draw(), { cls: 'modal modal-viewer', label: 'Attachment viewer', ret });
    const box = wrap.querySelector('.modal');
    A.viewerStep = (a2, el) => { i = Math.min(list.length - 1, Math.max(0, i + +el.dataset.arg)); box.innerHTML = draw(); const n = box.querySelector(`[data-act="viewerStep"][data-arg="${el.dataset.arg}"]:not(:disabled)`) || box.querySelector('[data-act="closeModal"]'); n.focus(); };
    wrap.addEventListener('keydown', e => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); A.viewerStep(app, { dataset: { arg: e.key === 'ArrowRight' ? '1' : '-1' } }); } });
  };

  /* textarea helpers */
  C.insert = (t, text) => { if (!t) return; const s = t.selectionStart, e = t.selectionEnd; t.value = t.value.slice(0, s) + text + t.value.slice(e); t.focus(); t.setSelectionRange(s + text.length, s + text.length); t.dispatchEvent(new Event('input')); };
  C.wrap = (t, m) => { if (!t) return; const s = t.selectionStart, e = t.selectionEnd, sel = t.value.slice(s, e) || 'text'; t.value = t.value.slice(0, s) + m + sel + m + t.value.slice(e); t.focus(); t.setSelectionRange(s + m.length, s + m.length + sel.length); t.dispatchEvent(new Event('input')); };
  C.linePrefix = (t, p) => { if (!t) return; const s = t.selectionStart, ls = t.value.lastIndexOf('\n', s - 1) + 1, line = t.value.slice(ls).split('\n')[0]; const clean = line.replace(/^(#{1,3} |[-*] |\d+\. |> )/, ''); t.value = t.value.slice(0, ls) + p + clean + t.value.slice(ls + line.length); t.focus(); const end = ls + p.length + clean.length; t.setSelectionRange(end, end); t.dispatchEvent(new Event('input')); };
})();
