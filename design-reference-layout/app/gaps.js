/* gtmworks · round 3 · the options critique/round-2.md found missing or short, each at working depth:
   real dictation states, the card's keys (focus trap, ← →, dictation shortcut), checklist reorder (drag and Alt ↑ ↓),
   descriptions that take pasted or dropped images, "moved to another board", an Agent finishing without a comment,
   sticker moving on card fronts, stickers placed with Enter, the photo library, place-search states, QR download. */
(function () {
  const GW = window.GW, esc = GW.esc, icon = GW.icon, A = GW.acts, H = GW.h, C = GW.card;
  GW.mapCfg = GW.mapCfg || { search: 'builtin' };
  const app0 = () => GW.app;

  /* ── QR download: the same SVG the panel shows ── */
  A.qrDownload = (app, el) => { const [text, name] = el.dataset.arg.split('|'); const a = document.createElement('a'); a.href = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(GW.qrSvg(text, 512)); a.download = name; a.click(); app.toast(`${name} downloaded.`); };

  /* ── dictation: asks the browser for the microphone, then shows the state that really happened ── */
  A.dictate = (app, el) => {
    const where = el && el.dataset ? el.dataset.arg : el;
    const box = app.root.querySelector(where === 'comment' ? '[data-dictation-comment]' : '[data-dictation]');
    if (!box) return;
    if (box.dataset.on === '1') { box.querySelector('[data-dict-finish]') && box.querySelector('[data-dict-finish]').click(); return; }
    const show = msg => { box.dataset.on = ''; box.innerHTML = msg ? `<div class="err" role="alert">${icon('info')}<span>${msg}</span></div>` : ''; document.removeEventListener('keydown', escKey, true); if (stream) stream.getTracks().forEach(t => t.stop()); };
    const escKey = e => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); show(''); app.toast('Dictation cancelled. Nothing was recorded.'); } };
    let stream = null;
    box.dataset.on = '1';
    box.innerHTML = `<div class="dictation" role="status"><span class="grow">Asking for the microphone…</span></div>`;
    document.addEventListener('keydown', escKey, true);
    const md = navigator.mediaDevices;
    if (!md || !md.getUserMedia) { show('No microphone is available in this browser. Type instead, or try another browser.'); return; }
    md.getUserMedia({ audio: true }).then(s => {
      stream = s;
      box.innerHTML = `<div class="dictation" role="status"><span class="level" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="grow">Listening… speak now. Esc cancels.</span><button class="btn btn-sm btn-fill m-press" data-dict-finish>Finish dictating</button></div>`;
      const fin = box.querySelector('[data-dict-finish]');
      fin.addEventListener('click', e => { e.stopPropagation(); show('No speech-to-text provider is connected, so nothing was written. An Administrator connects one in Settings › Voice. Recordings are never kept.'); });
      fin.focus({ preventScroll: true });
    }).catch(err => {
      const n = err && err.name;
      show(n === 'NotAllowedError' || n === 'SecurityError' ? 'The microphone isn’t allowed for gtmworks. Allow it in the browser’s site settings, then try again.'
        : n === 'NotFoundError' || n === 'OverconstrainedError' ? 'No microphone found. Plug one in or turn it on, then try again.'
        : 'Dictation failed to start. Try again; if it keeps failing, reload the page.');
    });
  };

  /* ── card keys: Ctrl/⌘+Shift+Space dictates, ← → and J K step through cards, Tab stays inside the card ── */
  document.addEventListener('keydown', e => {
    const app = (e.target.closest && e.target.closest('.app') && e.target.closest('.app')._app) || app0();
    if (!app || app.s.route !== 'plan' || !app.s.card) return;
    const pk = app.root.querySelector('.peek[data-peek]'); if (!pk) return;
    if (e.code === 'Space' && e.shiftKey && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      const inDesc = !!app.root.querySelector('[data-desc-input]') && (document.activeElement && document.activeElement.matches('[data-desc-input]'));
      if (!inDesc && !app.root.querySelector('[data-comment]')) return;
      A.dictate(app, inDesc ? 'desc' : 'comment');
      return;
    }
    if (!pk.contains(document.activeElement) || app.pop || app.modal) return;
    if (e.key === 'Tab') {
      const f = [...pk.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), textarea, select, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]')].filter(x => x.getClientRects().length && getComputedStyle(x).visibility !== 'hidden');
      if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && (i <= 0)) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
      return;
    }
    if (GW.isTyping(e) || e.altKey || e.metaKey || e.ctrlKey) return;
    if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !e.target.closest('input, select, .cal-grid')) { e.preventDefault(); C.step(app, e.key === 'ArrowRight' ? 1 : -1); }
  });

  /* ── checklists: drag a row by its grip, or Alt ↑ ↓; "hide checked" remembered per browser ── */
  try { const h = JSON.parse(localStorage.getItem('gw-hide-checked') || 'null'); if (h) (app0() || {}).mem && (app0().mem.hideChecked = h); GW._hideChecked = h; } catch (e) { /* memory only */ }
  const baseHide = A.hideChecked;
  A.hideChecked = (app, el) => { baseHide(app, el); try { localStorage.setItem('gw-hide-checked', JSON.stringify(app.mem.hideChecked)); } catch (e) { /* memory only */ } };
  const moveItem = (app, ci, from, to) => { const items = C.d(app.s.card).checklists[ci].items; if (to < 0 || to >= items.length || from === to) return false; const [it] = items.splice(from, 1); items.splice(to, 0, it); C.redraw(app); const n = app.root.querySelector(`[data-item="${ci}|${to}"] input`); n && n.focus({ preventScroll: true }); return true; };
  document.addEventListener('keydown', e => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    const row = e.target.closest && e.target.closest('.chk[data-item]'); if (!row) return;
    const app = row.closest('.app')._app; if (GW.guard && !GW.can('editCards')) return;
    e.preventDefault(); const [ci, i] = row.dataset.item.split('|').map(Number);
    if (moveItem(app, ci, i, i + (e.key === 'ArrowUp' ? -1 : 1))) app.toast(e.key === 'ArrowUp' ? 'Item moved up.' : 'Item moved down.');
  });
  let dragItem = null;
  document.addEventListener('pointerdown', e => { const g = e.target.closest && e.target.closest('.chk[data-item] .grip'); if (!g) return; const row = g.closest('.chk'); row.setAttribute('draggable', 'true'); });
  document.addEventListener('dragstart', e => { const row = e.target.closest && e.target.closest('.chk[data-item][draggable="true"]'); if (!row) return; dragItem = row.dataset.item; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/gw-item', dragItem); });
  document.addEventListener('dragover', e => { const row = dragItem && e.target.closest && e.target.closest('.chk[data-item]'); if (!row) return; e.preventDefault(); document.querySelectorAll('.chk.is-drop-target').forEach(x => x.classList.remove('is-drop-target')); row.classList.add('is-drop-target'); });
  document.addEventListener('drop', e => { const row = dragItem && e.target.closest && e.target.closest('.chk[data-item]'); if (!row) return; e.preventDefault(); const [ci, from] = dragItem.split('|').map(Number), [cj, to] = row.dataset.item.split('|').map(Number); dragItem = null; if (ci === cj) { const app = row.closest('.app')._app; if (moveItem(app, ci, from, to)) app.toast('Item moved.'); } });
  document.addEventListener('dragend', () => { dragItem = null; document.querySelectorAll('.chk.is-drop-target').forEach(x => x.classList.remove('is-drop-target')); document.querySelectorAll('.chk[draggable]').forEach(x => x.removeAttribute('draggable')); });

  /* ── description: images pasted or dropped become Markdown images, with the "still uploading" guard ── */
  const takeImage = (app, t, f) => {
    if (!/^image\//.test(f.type)) return false;
    if (f.size > 10 * 1024 * 1024) { app.toast(`${f.name} is larger than 10 MB.`); return true; }
    app.mem.descUploading = true; C.insert(t, `\n![${f.name || 'pasted image'}](${URL.createObjectURL(f)})\n`);
    setTimeout(() => { app.mem.descUploading = false; app.toast(`${f.name || 'Image'} uploaded.`); }, 700);
    return true;
  };
  document.addEventListener('paste', e => { const t = e.target.closest && e.target.closest('[data-desc-input]'); if (!t) return; const fs = [...((e.clipboardData && e.clipboardData.files) || [])]; if (!fs.length) return; e.preventDefault(); e.stopPropagation(); fs.forEach(f => takeImage(t.closest('.app')._app, t, f)); }, true);
  document.addEventListener('drop', e => { const t = e.target.closest && e.target.closest('[data-desc-input]'); if (!t) return; const fs = [...((e.dataTransfer && e.dataTransfer.files) || [])].filter(f => /^image\//.test(f.type)); if (!fs.length) return; e.preventDefault(); e.stopPropagation(); fs.forEach(f => takeImage(t.closest('.app')._app, t, f)); }, true);

  /* ── a card moved to another board while its description is being edited keeps the draft safe ── */
  const baseMv = A.mvGo;
  A.mvGo = (app, el) => {
    const id = el.dataset.arg, st = app.mem.mv, editing = app.mem.descEdit === id;
    if (st && st.board !== 'cc' && st.mode === 'move' && editing) {
      const draft = (app.root.querySelector('[data-desc-input]') || {}).value || '', name = GW.boards.plan.find(b => b.id === st.board).n, from = H.listOf(id);
      app.closePop(false); from.cards.splice(from.cards.indexOf(id), 1); app.mem.descDraft = draft; app.mem.movedTo = name;
      C.keep(app, () => app.update('body')); app.toast(`Card moved to ${name}. Your unsaved description is kept here to copy.`);
      return;
    }
    baseMv(app, el);
  };
  const baseCancel = A.cancelDesc; A.cancelDesc = app => { app.mem.movedTo = null; baseCancel(app); };
  const baseSave = A.saveDesc; A.saveDesc = app => { if (app.mem.movedTo) { app.toast('This card is on another board now. Copy your text, then open it there.'); return; } baseSave(app); };

  /* ── an Agent can finish without a comment: SEO Writer does, and says where its run is ── */
  const basePost = A.postComment;
  A.postComment = app => {
    const t = app.root.querySelector('[data-comment]'), v = t ? t.value : '';
    basePost(app);
    if (/@SEO\b/i.test(v)) { const d = C.d(app.s.card), w = d.comments.find(c => c.who === 'seo' && (c.working || c.text)); if (w) setTimeout(() => { Object.assign(w, { working: false, noComment: true, time: 'just now', run: 'R-' + (130 + d.comments.length) }); C.redraw(app); }, 1500); }
  };

  /* ── place search: busy when a second search starts too soon; failed when it doesn't answer ── */
  A.locSearch = app => {
    const i = app.pop && app.pop.el.querySelector('[data-loc-q]'), q = i ? i.value.trim() : '';
    if (app.mem.loc && app.mem.loc.s === 'searching') { app.mem.loc.s = 'busy'; app.refreshPop(); return; }
    app.mem.loc = { q, s: 'searching' }; app.refreshPop();
    setTimeout(() => { if (!app.mem.loc) return; app.mem.loc.s = navigator.onLine === false ? 'failed' : 'done'; app.refreshPop(); }, 600);
  };

  /* ── the photo library: the Company's own uploaded images, searchable, two at a time, with credits ── */
  GW.photoLibrary = () => {
    const out = [];
    Object.entries(GW.cardDetail).forEach(([id, d]) => (d.attachments || []).filter(a => a.kind === 'image' && a.src).forEach(a => out.push({ src: a.src, w: a.w, h: a.h, n: a.n, credit: `Uploaded to “${GW.cards[id] ? GW.cards[id].t : 'a card'}”`, tags: `${a.n} ${GW.cards[id] ? GW.cards[id].t : ''} reel frame storyboard cash profit` })));
    (GW.uploadedPhotos || []).forEach(p => out.push(p));
    return out;
  };
  GW.photoBlock = (app, kind) => {
    const p = app.mem.photo && app.mem.photo.kind === kind ? app.mem.photo : null;
    const lib = GW.photoLibrary(), res = p && p.s === 'results' ? lib.filter(x => !p.q || x.tags.toLowerCase().includes(p.q.toLowerCase()) || x.n.toLowerCase().includes(p.q.toLowerCase())) : [];
    const shown = res.slice(0, (p && p.n) || 2);
    return `<div class="od-field"><label class="field-label" for="ph-q-${kind}">Photos · RS Learning library</label><input class="input" id="ph-q-${kind}" type="search" placeholder="Search photos, then press Enter" data-photo-q value="${esc(p ? p.q : '')}"></div>
      ${!p ? '<p class="muted t-12">The library holds the images your team uploaded. Unsplash isn’t set up on this server.</p>'
        : p.s === 'searching' ? '<p class="muted t-12" aria-live="polite">Searching…</p>'
        : !res.length ? `<p class="muted t-12" aria-live="polite">No photo matches “${esc(p.q)}”. Try “reel” or “cash”.</p>`
        : `<p class="muted t-12" aria-live="polite">${res.length} photo${res.length > 1 ? 's' : ''} found</p><div class="photo-grid">${shown.map((x, i) => `<button class="m-press" data-act="photoUse" data-arg="${i}|${kind}" aria-label="Use ${esc(x.n)}"><img src="${x.src}" width="${x.w}" height="${x.h}" alt="" data-photo-img><span class="credit">${esc(x.credit)}</span></button>`).join('')}</div>${res.length > shown.length ? `<button class="btn btn-sm m-press" data-act="photoMore" data-arg="${kind}" style="align-self:flex-start">More photos</button>` : ''}`}`;
  };
  GW.photoBind = (el, app, kind) => {
    const i = el.querySelector('[data-photo-q]'); if (!i) return;
    i.addEventListener('keydown', e => { if (e.key !== 'Enter') return; e.preventDefault(); app.mem.photo = { kind, q: i.value.trim(), s: 'searching', n: 2 }; app.refreshPop(); setTimeout(() => { if (app.mem.photo) { app.mem.photo.s = 'results'; app.refreshPop(); } }, 500); });
    el.querySelectorAll('[data-photo-img]').forEach(img => img.addEventListener('error', () => { const b = img.closest('button'); b.disabled = true; b.innerHTML = `<span class="credit">This photo couldn’t load. <span class="linkbtn">Try again</span></span>`; b.disabled = false; b.dataset.act = 'photoRetry'; }));
  };
  A.photoMore = (app) => { app.mem.photo.n += 2; app.refreshPop(); };
  A.photoRetry = (app) => { app.mem.photo.s = 'searching'; app.refreshPop(); setTimeout(() => { if (app.mem.photo) { app.mem.photo.s = 'results'; app.refreshPop(); } }, 400); };
  A.photoUse = (app, el) => {
    const [i, kind] = el.dataset.arg.split('|'), p = app.mem.photo, lib = GW.photoLibrary().filter(x => !p.q || x.tags.toLowerCase().includes(p.q.toLowerCase()) || x.n.toLowerCase().includes(p.q.toLowerCase())), x = lib[+i];
    if (kind === 'cover') { const c = GW.cards[app.s.card]; c.coverImg = { src: x.src, w: x.w, h: x.h, n: x.n }; c.cover = null; C.redraw(app); app.refreshPop(); app.toast(`Cover set: ${x.n}. ${x.credit}.`); }
    else { const old = GW.boardInfo.background; GW.boardInfo.background = { kind: 'image', src: x.src }; GW.boardInfo.bgCredit = x.credit; app.update('body'); app.refreshPop(); app.toast(`Background changed to the photo ${x.n}.`, () => { GW.boardInfo.background = old; app.update('body'); }); }
  };

  /* ── stickers: drag one on a card front to move it; an armed sticker also lands on the focused card with Enter ── */
  let st = null;
  document.addEventListener('pointerdown', e => {
    const sEl = e.target.closest && e.target.closest('.card[data-card] .sticker'); if (!sEl) return;
    const card = sEl.closest('.card'), app = card.closest('.app')._app;
    if (!GW.can('editCards')) return;
    e.preventDefault(); e.stopPropagation();
    const id = card.dataset.card, idx = [...card.querySelectorAll('.sticker')].indexOf(sEl);
    st = { app, id, idx, card, el: sEl }; sEl.classList.add('is-moving'); sEl.setPointerCapture && sEl.setPointerCapture(e.pointerId);
  }, true);
  document.addEventListener('pointermove', e => { if (!st) return; const r = st.card.getBoundingClientRect(); st.x = Math.min(95, Math.max(5, (e.clientX - r.left) / r.width * 100)); st.y = Math.min(95, Math.max(5, (e.clientY - r.top) / r.height * 100)); st.el.style.left = st.x + '%'; st.el.style.top = st.y + '%'; });
  document.addEventListener('pointerup', () => {
    if (!st) return; const s2 = st; st = null; s2.el.classList.remove('is-moving');
    if (s2.x == null) return;
    const d = C.d(s2.id), arr = d.stickers.length ? d.stickers : GW.cards[s2.id].stickers; const it = arr[s2.idx]; if (!it) return;
    const old = { x: it.x, y: it.y }; it.x = Math.round(s2.x); it.y = Math.round(s2.y); GW.cards[s2.id].stickers = arr; if (GW.cards[s2.id].stickers !== d.stickers && !d.stickers.length) d.stickers = arr;
    GW.h.suppressClick = true; if (GW.board) GW.board.suppressClick = true; setTimeout(() => { if (GW.board) GW.board.suppressClick = false; }, 0);
    s2.app.update('body'); s2.app.toast('Sticker moved.', () => { it.x = old.x; it.y = old.y; s2.app.update('body'); });
  });
  document.addEventListener('keydown', e => {
    const app = app0(); if (!app || !app.mem.armed || e.key !== 'Enter') return;
    const card = document.activeElement && document.activeElement.closest && document.activeElement.closest('.card[data-card]'); if (!card) return;
    e.preventDefault(); e.stopPropagation();
    const d = C.d(card.dataset.card); d.stickers.push({ k: app.mem.armed, x: 50, y: 50, r: 0 }); GW.cards[card.dataset.card].stickers = d.stickers; app.mem.armed = null; app.root.classList.remove('is-armed'); app.update('body'); app.toast('Sticker added to the middle of the card. Drag it to move it.');
  }, true);
})();
