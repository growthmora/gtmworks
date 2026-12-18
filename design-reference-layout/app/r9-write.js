/* gtmworks · round 9 · A. Writes, not only actions.
   A1: every field that saves itself goes through one write function, GW.write(need, app, apply, el). It checks the
   same rules the guard uses and refuses with the same reason. A field the person may not change is drawn disabled,
   with that reason as its title. A3: Lead's dock is read-only for a Viewer, as Team chat is. */
(function () {
  const GW = window.GW, A = GW.acts, P = GW.App.prototype, icon = GW.icon, esc = GW.esc;
  GW.BUILD = GW.BUILD || 'round-9 final';

  /* ── who may write what ── */
  const MAY = {
    editCards: () => GW.can('editCards'), boardAdmin: () => GW.can('boardAdmin'), automation: () => GW.can('automation'), powerups: () => GW.can('powerups'),
    writer: () => GW.atLeast('writer'), manager: () => GW.atLeast('manager'), admin: () => GW.atLeast('admin'), personal: () => true
  };
  const WHY = { writer: 'Viewers read here. This needs a Contributor or above.', manager: 'This needs a Manager or an Administrator.', admin: 'Only an Administrator can change this.', personal: '' };
  GW.mayWrite = need => (MAY[need] || MAY.writer)();
  GW.writeWhy = need => WHY[need] != null ? WHY[need] : GW.refusal(need);
  /* the one write function */
  GW.write = (need, app, apply, el) => {
    app = app || GW.app;
    if (GW.mayWrite(need)) return apply();
    (GW.refused = GW.refused || []).push('write:' + need); app.toast(GW.writeWhy(need));
    if (el && 'value' in el && el.defaultValue != null && el.type !== 'checkbox') el.value = el.defaultValue;
    if (el && el.type === 'checkbox') el.checked = !el.checked;
    return false;
  };

  /* ── the fields that save themselves, and what each needs ── */
  /* Settings fields write through GW.r4.set[prefix]. These prefixes change shared data at once; every other prefix is a
     draft, a filter or your own setting (its Save button or action is guarded) and stays "personal". */
  GW.WRITE_PREFIX = { ag: 'manager', adv: 'manager', cv: 'manager', mem: 'manager', pol: 'manager', pv: 'manager', r5p: 'manager', rt: 'manager', safe: 'manager', vo: 'manager', wbk: 'manager', ww: 'manager', ln: 'admin', r7co: 'admin' };
  /* round 10 · A2: the table refuses by default. A prefix that isn't named above needs a Contributor, unless it is named
     here: your own settings (profile, account and your own notification switches, voice, appearance, keys), or a draft or
     filter that changes nothing shared until its own guarded button runs. */
  GW.WRITE_PERSONAL = { pf: 'your profile', ac: 'your account and your own notification switches', yv: 'your voice', apr: 'appearance', key: 'keys' };
  GW.WRITE_DRAFT = new Set('acp ap as asub co cr en ep ext fp hk hm ib inv lrn mb mc nb nbf nc pb pl pw r5 r5x r7hc r7inv sk sr us vt vw vwn vwt wh'.split(' '));
  const needOf = key => { const p = String(key || '').split('.')[0]; return GW.WRITE_PREFIX[p] || (GW.WRITE_PERSONAL[p] || GW.WRITE_DRAFT.has(p) ? 'personal' : 'writer'); };
  GW.writeNeedOfKey = needOf;
  /* the write runs right after the event, so a field that saves on change never redraws the page in the middle of its own blur */
  const wrapSet = (p, fn) => { if (!fn || fn._w) return fn; const w = (app, key, val, el) => { if (!GW.mayWrite(needOf(p + '.'))) return GW.write(needOf(p + '.'), app, () => {}, el); setTimeout(() => fn(app, key, val, el), 0); }; w._w = true; return w; };
  Object.keys(GW.r4.set).forEach(p => { GW.r4.set[p] = wrapSet(p, GW.r4.set[p]); });
  const baseOn = GW.r4on; GW.r4on = (p, fn) => baseOn(p, wrapSet(p, fn));

  /* the card's custom fields (text, number, date and time) and its title, edited in place */
  if (GW.card && GW.card.saveField) { const base = GW.card.saveField;
    /* one save per edit: Enter saves and redraws, and the blur that follows must not save again mid-redraw */
    GW.card.saveField = (app, inp) => GW.write('editCards', app, () => { if (inp._r9save) return; inp._r9save = true; setTimeout(() => { inp._r9save = false; base(app, inp); }, 0); }, inp); }

  /* Fields drawn by their element. One table: selector → what it needs. */
  GW.WRITE_FIELDS = [
    ['[data-field-input]', 'editCards'], ['[data-title-edit]', 'editCards'], ['[data-vw-list]', 'editCards'],
    ['[data-em]', 'boardAdmin'], ['[data-sh-mrole]', 'boardAdmin'], ['[data-rp]', 'automation'], ['[data-pu-set]', 'powerups']
  ];
  const needOfEl = el => { if (el.dataset && el.dataset.set) return needOf(el.dataset.set); const hit = GW.WRITE_FIELDS.find(([sel]) => el.matches(sel)); return hit ? hit[1] : null; };
  GW.writeNeedOf = needOfEl;
  /* a field that saves on change, input or blur passes the check before its own listener runs */
  ['change', 'blur', 'keydown'].forEach(type => document.addEventListener(type, e => {
    const t = e.target; if (!t || !t.matches || !t.closest('#app, .layer, .modal-wrap')) return;
    if (type === 'keydown' && e.key !== 'Enter') return;
    const need = needOfEl(t); if (!need || t.dataset.set) return; /* settings fields are checked in GW.r4.set */
    if (!GW.mayWrite(need)) { e.stopImmediatePropagation(); if (type !== 'blur') e.preventDefault(); GW.write(need, GW.app, () => {}, t); if (t.isContentEditable) { t.blur(); GW.app.update('body'); } }
  }, true));

  /* drawn disabled, with the reason */
  const markFields = root => { if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('[data-set], ' + GW.WRITE_FIELDS.map(x => x[0]).join(', ')).forEach(el => { const need = needOfEl(el); if (!need || GW.mayWrite(need)) return;
      if (el.isContentEditable || el.hasAttribute('contenteditable')) el.setAttribute('contenteditable', 'false');
      if ('disabled' in el) el.disabled = true; el.setAttribute('aria-disabled', 'true'); el.classList.add('r7-off'); el.title = GW.writeWhy(need); }); };
  GW.markFields = markFields;
  const baseAR = P.afterRender; P.afterRender = function (...a) { const r = baseAR.apply(this, a); GW.markFields(this.root); return r; };
  /* every redraw goes through here: one that lands while a field's blur handler is still changing the page runs again right after, instead of throwing */
  const baseUpd = P.update; P.update = function (...a) { let r; try { r = baseUpd.apply(this, a); } catch (e) { if (e && e.name === 'NotFoundError') { setTimeout(() => { baseUpd.apply(this, a); GW.markFields(this.root); }, 0); return; } throw e; } GW.markFields(this.root); return r; };
  const basePop = P.openPop; P.openPop = function (...a) { const r = basePop.apply(this, a); if (this.pop && this.pop.el) GW.markFields(this.pop.el); return r; };
  const baseRef = P.refreshPop; if (baseRef) P.refreshPop = function (...a) { const r = baseRef.apply(this, a); if (this.pop && this.pop.el) GW.markFields(this.pop.el); return r; };
  const baseMod = P.openModal; P.openModal = function (...a) { const r = baseMod.apply(this, a); if (this.modal && this.modal.wrap) GW.markFields(this.modal.wrap); return r; };

  /* ── A3. Lead's dock for a Viewer: no box, no suggestions that send, one line saying why ── */
  const baseDock = P.dock;
  P.dock = function (...a) { let h = baseDock.apply(this, a);
    h = h.replace(/Hi Omar\./g, `Hi ${esc(GW.people[GW.me].n)}.`);
    if (GW.atLeast('writer')) return h;
    const cut = (src, marker, put = '') => { const i = src.indexOf(marker); if (i < 0) return src; const re = /<\/?div\b/g; re.lastIndex = i; let d = 0, m; while ((m = re.exec(src))) { d += m[0] === '<div' ? 1 : -1; if (!d) { const end = src.indexOf('>', m.index) + 1; return src.slice(0, i) + put + src.slice(end); } } return src; };
    h = cut(h, '<div class="dock-sugg">');
    h = cut(h, '<div class="composer">', `<p class="chat-note r9-dock-ro">${icon('eye')}You read here. A Viewer doesn’t start a conversation with an Agent; ask a Contributor or above.</p>`);
    return h.replace(/<div class="dock-foot">[\s\S]*?<\/div>/, '<div class="dock-foot">Viewers read Lead’s answers on the pages they can see.</div>'); };
})();
