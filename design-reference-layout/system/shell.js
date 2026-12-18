/* gtmworks · shell. One app instance = rail + top bar + context panel + page + Agent strip + Lead's dock + layer.
   Screens register in GW.screens (app/screens.js); popovers in GW.pops; actions in GW.acts.
   Every overlay mounts inside its own .app, so a phone preview keeps its menus inside the phone. */
(function () {
  const GW = (window.GW = window.GW || {});
  GW.screens = GW.screens || {};
  GW.pops = GW.pops || {};
  GW.acts = GW.acts || {};

  /* ───────── helpers ───────── */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  GW.esc = esc;

  const P = {
    chat: 'M21 12a8.5 8.5 0 0 1-12.4 7.5L3.5 21l1.4-4.6A8.5 8.5 0 1 1 21 12z',
    work: 'M4 4h4.5v16H4zM10 4h4.5v10H10zM16 4h4v13h-4z',
    kanban: 'M4 4h4.5v16H4zM10 4h4.5v10H10zM16 4h4v13h-4z',
    inbox: 'M3 13h5l1.5 3h5l1.5-3h5M5.5 5h13L21 13v6H3v-6z',
    numbers: 'M4 20V11M10 20V5M16 20v-6M21 20H3',
    more: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
    gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
    help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.2 9a3 3 0 0 1 5.8 1c0 2-3 2.6-3 4.2M12 17.5h.01',
    search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
    bell: 'M6 8.5a6 6 0 1 1 12 0c0 6.5 2.5 8.5 2.5 8.5h-17S6 15 6 8.5zM10.2 20.5a2 2 0 0 0 3.6 0',
    chevl: 'M15 18l-6-6 6-6', chevr: 'M9 18l6-6-6-6', chevd: 'M6 9l6 6 6-6', chevu: 'M18 15l-6-6-6 6',
    back: 'M19 12H5M12 19l-7-7 7-7', fwd: 'M5 12h14M12 5l7 7-7 7',
    plus: 'M12 5v14M5 12h14',
    compose: 'M12 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M18.4 2.6a2 2 0 0 1 2.9 2.9L12 14.8 8 16l1.2-4z',
    pen: 'M16.5 3.5a2.5 2.5 0 0 1 3.5 3.5L7.5 19.5 3 21l1.5-4.5z',
    star: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3l-5.5 2.9 1-6.2L3 9.6l6.2-.9z',
    filter: 'M4 6h16M7 12h10M10 18h4',
    share: 'M15 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M8.5 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM19 8v6M22 11h-6',
    plug: 'M12 22v-5M9 8V2M15 8V2M18 8v4a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5V8z',
    bolt: 'M13 2L4 14h8l-1 8 9-12h-8z',
    dots: '<circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none"/>',
    x: 'M18 6L6 18M6 6l12 12', check: 'M20 6L9 17l-5-5',
    checksq: 'M9 11l3 3 8-8M20 12v7a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h11',
    clip: 'M21.4 11.1l-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5',
    user: 'M20 21a8 8 0 0 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10z',
    clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
    archive: 'M3 4h18v4H3zM5 8v12h14V8M10 12h4',
    pin: 'M12 17v5M9 3h6l-1 6 4 4v2H6v-2l4-4z',
    eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    image: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M15.5 9.5h.01',
    desc: 'M4 6h16M4 12h16M4 18h10',
    comment: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
    refresh: 'M21 12a9 9 0 1 1-2.6-6.4M21 3v6h-6',
    trash: 'M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14',
    sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z',
    folder: 'M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z',
    panel: 'M4 4h16v16H4zM10 4v16',
    menu: 'M4 7h16M4 12h16M4 17h16',
    mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM19 11a7 7 0 0 1-14 0M12 18v3',
    up: 'M12 19V5M5 12l7-7 7 7',
    history: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2',
    book: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5',
    repeat: 'M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3',
    wand: 'M15 4V2M15 10V8M11 6h2M17 6h2M3 21l12-12',
    library: 'M4 4h4v16H4zM10 4h4v16h-4zM16 5.5l3.5-1 3 14.5-3.5 1z',
    gauge: 'M12 14l4-4M3.3 17a10 10 0 1 1 17.4 0',
    bot: 'M12 8V4H8M4 8h16v12H4zM9 13v2M15 13v2',
    ext: 'M15 3h6v6M10 14L21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6',
    lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
    template: 'M4 4h16v6H4zM4 14h7v6H4zM15 14h5v6h-5z',
    keyboard: 'M2 6h20v12H2zM6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10',
    mega: 'M3 11v2a1 1 0 0 0 1 1h3l5 4V6L7 10H4a1 1 0 0 0-1 1zM16 9a3 3 0 0 1 0 6M19 6a7 7 0 0 1 0 12',
    logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
    sliders: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M14 4v4M8 10v4M16 16v4',
    copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
    speaker: 'M11 5L6 9H3v6h3l5 4zM15.5 8.5a5 5 0 0 1 0 7',
    smile: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01',
    info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v6M12 7.5h.01',
    tag: 'M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8zM7.5 7.5h.01',
    field: 'M4 6h16v4H4zM4 14h10v4H4z',
    upload: 'M12 15V3M7 8l5-5 5 5M4 15v5h16v-5',
    calendar: 'M4 5h16v15H4zM4 10h16M9 3v4M15 3v4',
    mail: 'M3 5h18v14H3zM3 6l9 7 9-7',
    'x-circle': 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM15 9l-6 6M9 9l6 6',
    flag: 'M5 21V4M5 4h12l-2 4 2 4H5',
    move: 'M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20',
    sort: 'M3 6h12M3 12h8M3 18h4M17 8v12M14 17l3 3 3-3',
    collapse: 'M4 12h16M8 8l4-4 4 4M8 16l4 4 4-4',
    palette: 'M12 21a9 9 0 1 1 9-9c0 2-1.5 3-3.5 3H16a2 2 0 0 0-1.4 3.4A1.5 1.5 0 0 1 13.5 21zM7.5 11h.01M10 7h.01M14.5 7h.01',
    expand: 'M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7',
    shrink: 'M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7',
    link: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7',
    mirror: 'M12 3v18M8 7l-5 5 5 5M16 7l5 5-5 5',
    merge: 'M6 3v6a6 6 0 0 0 6 6h6M15 12l3 3-3 3M6 21v-6',
    pinmap: 'M12 21s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12zM12 11.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
    table: 'M3 5h18v14H3zM3 10h18M3 15h18M9 5v14',
    timeline: 'M4 6h10M8 12h12M6 18h8',
    vote: 'M12 4l7 9h-4v7H9v-7H5z',
    send: 'M12 19V5M5 12l7-7 7 7',
    stop: 'M7 7h10v10H7z',
    hash: 'M5 9h14M5 15h14M10 3L8 21M16 3l-2 18',
    lightbulb: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z',
    grip: '<circle cx="9" cy="6" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="6" r="1.3" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="18" r="1.3" fill="currentColor" stroke="none"/>',
    'st-triage': '<circle cx="12" cy="12" r="8" stroke-dasharray="3.2 3"/>',
    'st-todo': '<circle cx="12" cy="12" r="8"/>',
    'st-ready': '<circle cx="12" cy="12" r="8"/><path d="M12 12V4a8 8 0 0 1 8 8z" fill="currentColor" stroke="none"/>',
    'st-progress': '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" stroke="none"/>',
    'st-review': '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 1 1-8 8h8z" fill="currentColor" stroke="none"/>',
    'st-blocked': '<circle cx="12" cy="12" r="8"/><path d="M6.5 17.5l11-11"/>',
    'st-done': '<circle cx="12" cy="12" r="8"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/>'
  };
  function icon(n, size, cls) {
    const d = P[n] || P.dots;
    const inner = d.charAt(0) === '<' ? d : `<path d="${d}"/>`;
    return `<svg class="od-icon${cls ? ' ' + cls : ''}"${size ? ` style="--od-icon-size:${size}px"` : ''} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  }
  GW.icon = icon; GW.iconPaths = P;
  GW.orb = (id, s = 20, state) => {
    const a = GW.agent(id) || GW.agents[0];
    const st = state ? `<span class="state ${a.state === 'Working' ? 'is-working' : a.state === 'Waiting on you' ? 'is-wait' : ''}"></span>` : '';
    return `<span class="orb" style="--s:${s}px;--c:${a.c}" aria-hidden="true">${st}</span>`;
  };
  /* initials snap to the type scale: 11 up to 20 px faces, 12 up to 28, 14 above */
  GW.av = (id, s = 20) => { const p = GW.people[id]; const fs = s <= 20 ? 'var(--fs-11)' : s <= 28 ? 'var(--fs-12)' : 'var(--fs-14)'; return `<span class="av" style="--s:${s}px;--c:${p.c};--av-fs:${fs}" aria-hidden="true">${p.i}</span>`; };
  GW.face = (id, s = 20) => (GW.people[id] ? GW.av(id, s) : GW.orb(id, s));
  GW.nameOf = id => (GW.people[id] ? GW.people[id].n : (GW.agent(id) || {}).n || id);
  GW.lblColor = c => (c === 'none' ? 'transparent' : `var(--lb-${c})`);
  /* one label chip everywhere: colour, bold ink on -3, an outline when the label has no colour, a hue for colour-blind patterns */
  GW.lblChip = (L, extra = '') => `<span class="lbl${L.c === 'none' ? ' is-none' : L.c.endsWith('-3') ? ' is-bold' : ''}${extra}" style="--c:${GW.lblColor(L.c)}" data-hue="${L.c.split('-')[0]}" title="${esc(L.n || 'No name')}"><span>${esc(L.n || '\u00a0')}</span></span>`;
  GW.stickerGlyph = st => { const S = (GW.stickerSet || []).concat(GW.teamStickers || []).find(x => x.k === st.k); if (st.src) return `<img src="${st.src}" width="18" height="18" alt="">`; return `<svg class="od-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${S ? S.d : ''}"/></svg>`; };
  GW.mi = (o) => {
    const role = o.toggle ? 'menuitemcheckbox' : 'menuitem';
    const checked = o.toggle ? ` aria-checked="${!!o.on}"` : '';
    const right = o.toggle ? `<span class="switch" aria-hidden="true"></span>` : (o.k ? `<span class="kbd">${esc(o.k)}</span>` : (o.hint ? `<span class="mi-hint">${esc(o.hint)}</span>` : '')) + (o.sub ? icon('chevr', 14, 'chev') : '');
    return `<button class="mi m-press${o.danger ? ' mi-danger' : ''}" role="${role}"${checked} data-act="${o.act || 'noop'}"${o.arg != null ? ` data-arg="${esc(o.arg)}"` : ''}${o.disabled ? ' disabled' : ''}>${o.i ? icon(o.i) : ''}<span class="mi-label">${esc(o.n)}</span>${right}</button>`;
  };
  GW.menuGroups = (groups, act) => groups.map((g, gi) => (gi ? '<div class="menu-sep" role="separator"></div>' : '') + (g.group ? `<div class="menu-label">${esc(g.group)}</div>` : '') +
    g.items.map(it => GW.mi(Object.assign({}, it, { act: it.toggle ? 'toggleItem' : act, arg: it.id }))).join('')).join('');

  /* ───────── App ───────── */
  class App {
    constructor(root, opts = {}) {
      this.root = root;
      this.phone = !!opts.phone;
      this.mem = { tabs: {} };
      this.s = Object.assign({
        route: 'chats', panel: true, workPanel: false, dock: false, dockAgent: 'lead', card: null, cardFull: false, task: null,
        cmdk: false, drawer: false, labelNames: false, filter: { q: '', me: false, labels: [], members: [], due: [], done: null, match: 'any', collapse: false },
        inboxCount: GW.inbox.filter(i => i.wait).length, kTab: 'board', sideOpen: true, phoneScreen: 'chats', addingIn: null
      }, opts.state || {});
      root.classList.add('app');
      root._app = this;
      this.bind();
    }

    /* ───── rendering ───── */
    render() {
      const s = this.s, scr = GW.screens[s.route] || GW.screens.chats;
      const isWork = s.route === 'plan' || s.route === 'kanban';
      const panelOn = scr.noPanel ? false : (isWork ? s.workPanel : s.panel);
      const peek = (s.route === 'plan' && s.card) || (s.route === 'kanban' && s.task) ? 1 : 0;
      this.root.innerHTML = `
        <div class="shell" data-route="${s.route}" data-panel="${panelOn ? 1 : 0}" data-dock="${s.dock ? 1 : 0}" data-peek="${peek}">
          ${this.rail()}
          ${this.topbar()}
          ${this.mtop(scr)}
          <aside class="ctx" aria-label="${esc(scr.panelLabel || 'Panel')}" data-region="ctx">${panelOn && scr.panel ? scr.panel(this) : ''}</aside>
          <main class="page" id="${this.phone ? 'p-' : ''}main" tabindex="-1">
            <div class="page-head" data-region="head">${scr.head ? scr.head(this) : ''}</div>
            <div class="page-body" data-region="body">${scr.body(this)}</div>
            ${s.dock ? this.dock() : ''}
          </main>
          ${this.astrip()}
          ${this.tabbar()}
        </div>
        <div class="layer" data-layer>${s.drawer ? this.drawer() : ''}<div class="toasts" aria-live="polite"></div></div>`;
      this.afterRender();
    }
    update(...regions) {
      const scr = GW.screens[this.s.route];
      regions.forEach(r => {
        const el = this.root.querySelector(`[data-region="${r}"]`);
        if (!el) return;
        if (r === 'body') el.innerHTML = scr.body(this);
        if (r === 'head') el.innerHTML = scr.head ? scr.head(this) : '';
        if (r === 'ctx') el.innerHTML = scr.panel ? scr.panel(this) : '';
      });
      if (this.pop && !this.pop.anchor?.isConnected) { const n = this.findAgain(this.pop.anchor); if (n) { n.setAttribute('aria-expanded', 'true'); this.pop.anchor = n; } }
      this.afterRender(true);
    }
    afterRender(partial) {
      const scr = GW.screens[this.s.route];
      this.root.querySelectorAll('.tabs[data-tabs]').forEach(t => this.placeUnderline(t));
      if (scr && scr.after) scr.after(this, partial);
      if (!partial) {
        const dock = this.root.querySelector('.dock');
        if (dock && this._dockAnim) { this._dockAnim = false; dock.classList.add('m-from-end'); requestAnimationFrame(() => requestAnimationFrame(() => dock.classList.add('is-in'))); }
        const dr = this.root.querySelector('.drawer-panel');
        if (dr && this._drawerAnim) { this._drawerAnim = false; const sc = this.root.querySelector('.drawer .scrim'); dr.classList.add('m-drawer'); sc.classList.add('m-fade'); requestAnimationFrame(() => requestAnimationFrame(() => { dr.classList.add('is-in'); sc.classList.add('is-in'); })); }
      }
      if (!this.phone && GW.strip) GW.strip.sync(this);
    }
    placeUnderline(t) {
      const id = t.dataset.tabs, line = t.querySelector('.m-underline'), sel = t.querySelector('[aria-selected="true"]');
      if (!line || !sel) return;
      const x = sel.offsetLeft, w = sel.offsetWidth / 100, prev = this.mem.tabs[id];
      if (prev && (prev.x !== x || prev.w !== w)) {
        line.style.transition = 'none'; line.style.setProperty('--x', prev.x + 'px'); line.style.setProperty('--w', prev.w);
        line.getBoundingClientRect(); line.style.transition = '';
      }
      line.style.setProperty('--x', x + 'px'); line.style.setProperty('--w', w);
      this.mem.tabs[id] = { x, w };
    }

    rail() {
      const r = this.s.route, cur = k => (k === r || (k === 'work' && (r === 'plan' || r === 'kanban')) ? ' aria-current="page"' : '');
      const item = (k, ic, n, extra = '') => `<button class="rail-item m-press" data-act="nav" data-arg="${k}"${cur(k)} aria-label="${n}${extra ? ', ' + this.s.inboxCount + ' waiting on you' : ''}"><span class="well">${icon(ic)}${extra}</span><span>${n}</span></button>`;
      const badge = this.s.inboxCount ? `<span class="rail-badge"><span class="count count-wait" data-count="inbox">${this.s.inboxCount}</span></span>` : '';
      return `<nav class="rail" aria-label="gtmworks">
        <button class="rail-co m-press" data-act="pop" data-arg="company" aria-label="Company: ${GW.company.name}. Choose company" aria-haspopup="menu">${GW.company.initial}</button>
        <div class="rail-nav">
          ${item('chats', 'chat', 'Chats')}${item('work', 'work', 'Work')}${item('inbox', 'inbox', 'Inbox', badge)}${item('numbers', 'numbers', 'Numbers')}
          <button class="rail-item m-press" data-act="pop" data-arg="more" aria-haspopup="menu"><span class="well">${icon('more')}</span><span>More</span></button>
        </div>
        <div class="rail-foot">
          <button class="rail-item m-press" data-act="pop" data-arg="help" aria-haspopup="menu"><span class="well">${icon('help')}</span><span>Help</span></button>
          <button class="rail-item m-press" data-act="settings"><span class="well">${icon('gear')}</span><span>Settings</span></button>
          <button class="rail-item m-press" data-act="pop" data-arg="you" aria-haspopup="menu" aria-label="You: ${GW.people[GW.me].n}, ${GW.people[GW.me].r}"><span class="well">${GW.av(GW.me, 22)}</span><span>You</span></button>
        </div>
      </nav>`;
    }
    topbar() {
      const s = this.s, isWork = s.route === 'plan' || s.route === 'kanban';
      const scr = GW.screens[s.route] || {};
      const panelBtn = scr.noPanel ? '' : `<button class="btn btn-icon m-press" data-act="togglePanel" aria-pressed="${isWork ? s.workPanel : s.panel}" aria-label="${(isWork ? s.workPanel : s.panel) ? 'Hide' : 'Show'} the side panel">${icon('panel')}</button>`;
      return `<header class="topbar">
        <span class="wordmark">gtmworks</span>
        ${panelBtn}
        <button class="btn btn-icon m-press" data-act="histBack" aria-label="Back">${icon('back')}</button>
        <button class="btn btn-icon m-press" data-act="histFwd" aria-label="Forward">${icon('fwd')}</button>
        <div class="tb-mid"><button class="tb-search m-press" data-act="cmdk" aria-label="Search and jump to, Command K">${icon('search')}<span class="grow">Search or jump to…</span><span class="kbd">⌘K</span></button></div>
        <div class="tb-right">
          <button class="btn ask-lead m-press" data-act="dock" aria-pressed="${s.dock}" aria-label="Ask Lead about this page, Command J">${GW.orb('lead', 18)}<span>Ask Lead</span><span class="kbd">⌘J</span></button>
          <button class="btn btn-icon bell m-press" data-act="pop" data-arg="bell" aria-haspopup="dialog" aria-label="Notifications, 2 unread">${icon('bell')}<span class="count">2</span></button>
        </div>
      </header>`;
    }
    mtop(scr) {
      const t = scr.mtitle ? scr.mtitle(this) : (scr.title || '');
      return `<header class="m-top">
        <button class="btn m-menu m-press" data-act="drawer" aria-label="Open menu, ${this.s.inboxCount} waiting on you">${icon('menu')}${this.s.inboxCount ? '<span class="dot dot-wait"></span>' : ''}</button>
        <span class="m-title">${esc(t)}</span>
        <button class="btn m-press" data-act="cmdk" aria-label="Search">${icon('search')}</button>
        <button class="btn m-press" data-act="dock" aria-label="Ask Lead">${GW.orb('lead', 22)}</button>
      </header>`;
    }
    tabbar() {
      const r = this.s.route, cur = k => (k === r || (k === 'work' && (r === 'plan' || r === 'kanban')) ? ' aria-current="page"' : '');
      const b = (k, ic, n, extra = '') => `<button data-act="nav" data-arg="${k}"${cur(k)}>${icon(ic)}<span>${n}</span>${extra}</button>`;
      const badge = this.s.inboxCount ? `<span class="rail-badge"><span class="count count-wait">${this.s.inboxCount}</span></span>` : '';
      return `<nav class="tabbar" aria-label="gtmworks">${b('chats', 'chat', 'Chats')}${b('work', 'work', 'Work')}${b('inbox', 'inbox', 'Inbox', badge)}${b('numbers', 'numbers', 'Numbers')}<button data-act="pop" data-arg="more" aria-haspopup="menu">${icon('more')}<span>More</span></button></nav>`;
    }
    astrip() {
      const s = this.s;
      return `<aside class="astrip" aria-label="Agents">
        ${GW.agents.map(a => `<button class="aface m-press" data-act="dockAgent" data-arg="${a.id}" aria-pressed="${s.dock && s.dockAgent === a.id}" aria-label="${a.n}, ${a.state}${a.unread ? ', new messages' : ''}" title="${a.n} · ${a.state}">${GW.orb(a.id, 24, true)}${a.unread && a.state !== 'Waiting on you' ? '<span class="newdot"></span>' : ''}</button>`).join('')}
        <span class="astrip-sep" aria-hidden="true"></span>
        <button class="btn btn-icon m-press" data-act="newAgent" aria-label="New agent" title="New agent">${icon('plus')}</button>
      </aside>`;
    }
    dock() {
      const s = this.s, a = GW.agent(s.dockAgent), ctx = this.screenContext();
      const thread = (this.mem.dockThread || []).map(m => `<div class="msg"><span>${GW.face(m.who, 24)}</span><div><div class="msg-head"><span class="name">${esc(GW.nameOf(m.who))}</span><span class="meta">${esc(m.time || 'now')}</span></div><p class="msg-text" dir="auto">${esc(m.text)}</p></div></div>`).join('');
      return `<section class="dock" role="complementary" aria-label="${a.n}, beside this page">
        <div class="dock-head">${GW.orb(a.id, 24, true)}
          <div class="who"><span class="semi">${esc(a.n)}</span><span class="sub">${esc(a.state)}</span></div>
          <div class="seg" role="group" aria-label="Who reads this"><button aria-pressed="${this.mem.dockTeam !== true}" data-act="dockMode" data-arg="private" title="Only you and ${esc(a.n)}">Private</button><button aria-pressed="${this.mem.dockTeam === true}" data-act="dockMode" data-arg="team" title="Mona, Karim and Omar read it" aria-label="Team: Mona, Karim and Omar read it">Team</button></div>
          <button class="btn btn-icon m-press" data-act="dockFull" aria-label="Open as a full chat">${icon('expand')}</button>
          <button class="btn btn-icon m-press" data-act="dock" aria-label="Close ${a.n}, Command J">${icon('x')}</button>
        </div>
        <div class="dock-ctx">${icon('eye')}<span class="grow">Sees: ${esc(ctx)}</span></div>
        <div class="dock-thread" data-dock-thread>
          <div class="msg"><span>${GW.orb(a.id, 24)}</span><div><div class="msg-head"><span class="name">${esc(a.n)}</span><span class="meta">now</span></div>
            <p class="msg-text">${a.id === 'lead' ? `I can see ${esc(ctx)}. Ask me to plan, sort or write anything here.` : `Hi Omar. ${esc(a.state === 'Waiting on you' ? 'I need your answer on the January budget split.' : 'What should I work on?')}`}</p></div></div>
          ${thread}
        </div>
        <div class="dock-sugg">${(s.route === 'plan' ? ['Sort Brief & Copy by due date', 'What is overdue?', 'Draft cards for January'] : s.route === 'kanban' ? ['Who is blocked?', 'Summarise today’s runs'] : ['Who is waiting on what?', 'Plan a campaign']).map(t => `<button class="chip m-press" data-act="dockAsk" data-arg="${esc(t)}">${esc(t)}</button>`).join('')}</div>
        <div class="composer"><label class="sr-only" for="dock-in-${this.phone ? 'p' : 'd'}">Write to ${a.n}</label><textarea id="dock-in-${this.phone ? 'p' : 'd'}" rows="1" placeholder="Ask ${esc(a.n)} about this page…" data-dock-input></textarea>
          <div class="composer-row"><button class="btn btn-icon btn-sm m-press" data-act="pop" data-arg="plus" aria-label="Attach, add a link, commands">${icon('plus')}</button><span class="grow"></span><button class="btn btn-icon btn-sm m-press" data-act="mic" aria-label="Dictate">${icon('mic')}</button><button class="btn btn-solid send m-press" data-act="dockSend" aria-label="Send">${icon('send', 16)}</button></div></div>
        <div class="dock-foot">${this.mem.dockTeam === true ? 'Team: Mona, Karim and Omar read this, in the Team chat with ' + esc(a.n) + '.' : 'Private: only you and ' + esc(a.n) + ' read this. Press Team to share it with Mona, Karim and Omar.'}</div>
      </section>`;
    }
    drawer() {
      const scr = GW.screens[this.s.route];
      const nav = [['chats', 'chat', 'Chats'], ['work', 'work', 'Work'], ['inbox', 'inbox', 'Inbox'], ['numbers', 'numbers', 'Numbers']];
      return `<div class="drawer" role="dialog" aria-modal="true" aria-label="Menu">
        <div class="scrim" data-act="drawer"></div>
        <div class="drawer-panel">
          <div class="drawer-head"><span class="rail-co" aria-hidden="true">${GW.company.initial}</span><span class="wordmark">${GW.company.name}</span><button class="btn btn-icon m-press" data-act="drawer" aria-label="Close menu">${icon('x')}</button></div>
          <div class="ctx-scroll">
            <div class="ctx-sec">${nav.map(([k, ic, n]) => `<button class="ctx-row m-press" data-act="nav" data-arg="${k}"${(k === this.s.route || (k === 'work' && (this.s.route === 'plan' || this.s.route === 'kanban'))) ? ' aria-current="page"' : ''}>${icon(ic)}<span class="ctx-lbl">${n}</span>${k === 'inbox' && this.s.inboxCount ? `<span class="count count-wait">${this.s.inboxCount}</span>` : ''}</button>`).join('')}</div>
            ${scr.panel ? scr.panel(this, true) : ''}
          </div>
          <div class="drawer-foot">${GW.av('omar', 28)}<span class="grow"><span class="semi">Omar</span><br><span class="muted t-12">Administrator</span></span><button class="btn btn-icon m-press" data-act="settings" aria-label="Settings">${icon('gear')}</button></div>
        </div>
      </div>`;
    }
    screenContext() {
      const s = this.s;
      if (s.route === 'plan') return s.card ? `the open card, “${GW.cards[s.card].t}”` : `this board, ${GW.lists.length} lists`;
      if (s.route === 'kanban') return s.task ? `the open task, “${GW.tasks.find(t => t.id === s.task).t}”` : 'this board of Agent tasks';
      if (s.route === 'inbox') return `Inbox, ${s.inboxCount} waiting on you`;
      if (s.route === 'chats') return 'the Team chat with Lead';
      return (GW.screens[s.route] || {}).title || 'this page';
    }

    /* ───── navigation ───── */
    go(route, patch = {}, hash) {
      this.closeAll();
      if (route === 'work') route = this.s.lastWork || 'plan';
      if (route === 'plan' || route === 'kanban') this.s.lastWork = route;
      Object.assign(this.s, { route, drawer: false }, patch);
      this.render();
      if (!this.phone) {
        this.hist = this.hist || [];
        this.hist.push(route);
        try { history.replaceState(null, '', hash || GW.strip.hashFor(this)); } catch (e) { /* sandboxed: the view still changes */ }
      }
      const main = this.root.querySelector('.page');
      if (main && !patch.keepFocus) main.focus({ preventScroll: true });
    }

    /* ───── layer: popovers ───── */
    openPop(kind, anchor, arg) {
      const b = GW.pops[kind];
      if (!b) return;
      const same = this.pop && this.pop.kind === kind && this.pop.anchor === anchor;
      this.closePop(!same);
      if (same) return;
      const spec = b(this, anchor, arg);
      const layer = this.root.querySelector('[data-layer]');
      const el = document.createElement('div');
      el.className = `pop m-pop ${spec.cls || ''}`;
      el.setAttribute('role', spec.role || 'menu');
      el.setAttribute('aria-label', spec.label || kind);
      el.innerHTML = spec.html;
      layer.appendChild(el);
      this.pop = { kind, anchor, el, arg, spec };
      if (anchor) anchor.setAttribute('aria-expanded', 'true');
      this.place(el, anchor, spec.align || 'start');
      requestAnimationFrame(() => el.classList.add('is-in'));
      if (spec.onOpen) spec.onOpen(el, this);
      const f = el.querySelector(spec.focus || 'input, [role^="menuitem"], button');
      if (f) f.focus({ preventScroll: true });
    }
    refreshPop() {
      if (!this.pop) return;
      const { kind, anchor, el, arg } = this.pop, spec = GW.pops[kind](this, anchor, arg);
      const active = document.activeElement, key = active && active.dataset ? active.dataset.act + '|' + (active.dataset.arg || '') : null;
      const scroll = el.querySelector('.pop-body') ? el.querySelector('.pop-body').scrollTop : 0;
      el.innerHTML = spec.html;
      /* a panel can change its name, role and size: keep them true and keep it inside the window */
      el.className = `pop m-pop is-in ${spec.cls || ''}`; el.setAttribute('role', spec.role || 'menu'); el.setAttribute('aria-label', spec.label || kind);
      this.pop.spec = spec;
      this.place(el, anchor, spec.align || 'start');
      if (el.querySelector('.pop-body')) el.querySelector('.pop-body').scrollTop = scroll;
      if (spec.onOpen) spec.onOpen(el, this);
      if (key) { const again = [...el.querySelectorAll('[data-act]')].find(x => x.dataset.act + '|' + (x.dataset.arg || '') === key); if (again) again.focus({ preventScroll: true }); }
    }
    place(el, anchor, align) {
      /* on a phone a dialog opens as a bottom sheet; menus and inline lists stay at their anchor */
      const sheet = this.root.offsetWidth <= 720 && el.getAttribute('role') === 'dialog';
      el.classList.toggle('is-sheet', sheet);
      if (sheet) { el.style.left = el.style.top = el.style.maxHeight = ''; el.dataset.side = 'bottom'; return; }
      const root = this.root, rr = root.getBoundingClientRect(), z = rr.width / root.offsetWidth || 1;
      el.style.maxHeight = ''; el.style.overflowY = '';
      const W = root.offsetWidth, H = root.offsetHeight, w = el.offsetWidth, h = el.offsetHeight;
      if (!anchor || !anchor.isConnected) { el.style.left = Math.max(8, (W - w) / 2) + 'px'; el.style.top = Math.max(8, H * .12) + 'px'; return; }
      const a = anchor.getBoundingClientRect();
      const ax = (a.left - rr.left) / z, ay = (a.top - rr.top) / z, aw = a.width / z, ah = a.height / z;
      let left = align === 'end' ? ax + aw - w : align === 'right' ? ax + aw + 4 : ax;
      let top = align === 'right' ? ay : ay + ah + 4, side = 'bottom';
      /* B1: flip above the anchor when it fits there, else slide up so the whole panel stays in the window; only a panel taller than the window scrolls */
      if (top + h > H - 8) {
        const above = ay - 12;
        if (h <= above && align !== 'right') { top = ay - h - 4; side = 'top'; }
        else if (h <= H - 16) top = H - h - 8;
        else { top = 8; el.style.maxHeight = (H - 16) + 'px'; el.style.overflowY = 'auto'; }
      }
      left = Math.min(Math.max(8, left), W - w - 8);
      el.style.left = left + 'px'; el.style.top = top + 'px';
      el.dataset.side = side;
      el.style.transformOrigin = `${Math.min(Math.max(ax + aw / 2 - left, 0), w)}px ${side === 'top' ? '100%' : '0'}`;
    }
    closePop(restore = true) {
      if (!this.pop) return false;
      const { el, anchor, spec } = this.pop;
      this.pop = null;
      if (anchor) anchor.setAttribute('aria-expanded', 'false');
      el.classList.remove('is-in');
      el.style.pointerEvents = 'none';
      setTimeout(() => el.remove(), 130);
      if (spec.onClose) spec.onClose(this);
      if (restore) this.refocus(anchor);
      return true;
    }
    findAgain(el) {
      const d = el && el.dataset; if (!d) return null;
      if (d.fid) return this.root.querySelector(`[data-fid="${d.fid}"]`);
      if (d.act) return this.root.querySelector(`[data-act="${d.act}"]${d.arg ? `[data-arg="${CSS.escape(d.arg)}"]` : ''}${d.list ? `[data-list="${d.list}"]` : ''}`);
      return null;
    }
    refocus(el) {
      if (el && el.isConnected) { el.focus({ preventScroll: true }); return; }
      const again = this.findAgain(el);
      (again || this.root.querySelector('.page')).focus({ preventScroll: true });
    }

    /* ───── layer: modal, ⌘K, toast ───── */
    openModal(html, opts = {}) {
      this.closeModal(false);
      const layer = this.root.querySelector('[data-layer]');
      const wrap = document.createElement('div');
      wrap.className = 'modal-wrap';
      wrap.innerHTML = `<div class="scrim m-fade" data-act="closeModal"></div><div class="${opts.cls || 'modal'} m-modal" role="dialog" aria-modal="true" aria-label="${esc(opts.label || 'Dialog')}">${html}</div>`;
      wrap.style.cssText = 'position:absolute;inset:0;z-index:70';
      layer.appendChild(wrap);
      this.modal = { wrap, ret: opts.ret || document.activeElement, onClose: opts.onClose, onEsc: opts.onEsc };
      requestAnimationFrame(() => wrap.querySelectorAll('.m-fade,.m-modal').forEach(x => x.classList.add('is-in')));
      const f = wrap.querySelector(opts.focus || 'input, button:not(.scrim)');
      if (f) f.focus({ preventScroll: true });
      return wrap;
    }
    closeModal(restore = true) {
      if (!this.modal) return false;
      const { wrap, ret, onClose } = this.modal;
      this.modal = null;
      wrap.querySelectorAll('.is-in').forEach(x => x.classList.remove('is-in'));
      wrap.style.pointerEvents = 'none';
      setTimeout(() => wrap.remove(), 180);
      if (onClose) onClose(this);
      if (restore) this.refocus(ret);
      return true;
    }
    toast(msg, undo) {
      const box = this.root.querySelector('.toasts');
      if (!box) return;
      const t = document.createElement('div');
      t.className = 'toast m-toast';
      t.setAttribute('role', 'status');
      t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button class="btn btn-sm btn-fill m-press" data-undo aria-label="Undo (Z)">Undo <span class="kbd">Z</span></button>' : ''}`;
      box.appendChild(t);
      requestAnimationFrame(() => t.classList.add('is-in'));
      const kill = () => { t.classList.remove('is-in'); setTimeout(() => t.remove(), 140); if (this.lastUndo && this.lastUndo.t === t) this.lastUndo = null; };
      /* only the newest toast is kept on screen, so they never stack over the page */
      [...box.children].filter(x => x !== t).forEach(x => { x.classList.remove('is-in'); setTimeout(() => x.remove(), 140); });
      if (undo) { const run = () => { undo(); kill(); this.toast('Undone.'); }; t.querySelector('[data-undo]').addEventListener('click', run); this.lastUndo = { t, run }; }
      setTimeout(kill, undo ? 8000 : 4200);
    }

    /* ───── motion helpers ───── */
    flip(sel, mutate) {
      const first = new Map();
      this.root.querySelectorAll(sel).forEach(el => first.set(el.dataset.flip, el.getBoundingClientRect()));
      mutate();
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      this.root.querySelectorAll(sel).forEach(el => {
        const f = first.get(el.dataset.flip); if (!f) return;
        const l = el.getBoundingClientRect(), dx = f.left - l.left, dy = f.top - l.top;
        if (!dx && !dy) return;
        el.style.transform = `translate(${dx}px,${dy}px)`;
        el.getBoundingClientRect();
        el.classList.add('m-flip'); el.style.transform = '';
        el.addEventListener('transitionend', () => el.classList.remove('m-flip'), { once: true });
      });
    }
    tick(el, val) {
      if (!el) return;
      const old = el.textContent;
      if (String(old) === String(val)) return;
      el.innerHTML = `<span class="m-tick"><span class="is-old">${esc(old)}</span><span class="is-new">${esc(val)}</span></span>`;
      setTimeout(() => { if (el.isConnected) el.textContent = val; }, 260);
    }

    closeAll() {
      this.closePop(false); this.closeModal(false); this.closeCmdk(false);
      if (GW.board && GW.board.cancelDrag) GW.board.cancelDrag(this);
      if (GW.board && GW.board.closeQuick) GW.board.closeQuick(this, false);
    }

    /* ───── ⌘K ───── */
    openCmdk(scope) {
      if (this.cmdk) { this.cmdk.input.focus(); return; }
      this.closePop(false);
      const ret = document.activeElement;
      const layer = this.root.querySelector('[data-layer]');
      const wrap = document.createElement('div');
      wrap.style.cssText = 'position:absolute;inset:0;z-index:70';
      wrap.innerHTML = `<div class="scrim m-fade" data-act="cmdkClose"></div>
        <div class="cmdk m-modal" role="dialog" aria-modal="true" aria-label="Search and jump to">
          <div class="cmdk-in">${icon('search')}<input type="text" role="combobox" aria-expanded="true" aria-controls="cmdk-list" aria-autocomplete="list" placeholder="Search cards, boards, conversations, people, settings…" data-cmdk-input aria-label="Search"><button class="btn btn-sm m-press" data-act="cmdkClear" aria-label="Clear search">Clear</button><span class="kbd">Esc</span></div>
          <div class="cmdk-scope" role="group" aria-label="Search in">${['Everything', 'This board', 'Conversations', 'Settings'].map((x, i) => `<button class="chip m-press" data-act="cmdkScope" data-arg="${x}" aria-pressed="${(scope || 'Everything') === x}">${x}</button>`).join('')}</div>
          <div class="cmdk-list" id="cmdk-list" role="listbox" aria-label="Results"></div>
          <div class="cmdk-foot"><span><span class="kbd">↑</span><span class="kbd">↓</span> move</span><span><span class="kbd">Enter</span> open</span><span><span class="kbd">Tab</span> search in</span><span><span class="kbd">Esc</span> close</span><span class="grow"></span><span>Ask Lead with <span class="kbd">⌘J</span></span></div>
        </div>`;
      layer.appendChild(wrap);
      const input = wrap.querySelector('[data-cmdk-input]');
      this.cmdk = { wrap, input, ret, scope: scope || 'Everything', sel: 0 };
      this.s.cmdk = true;
      input.addEventListener('input', () => { this.cmdk.sel = 0; this.cmdkRender(); });
      input.addEventListener('keydown', e => this.cmdkKey(e));
      this.cmdkRender();
      requestAnimationFrame(() => wrap.querySelectorAll('.m-fade,.m-modal').forEach(x => x.classList.add('is-in')));
      input.focus();
      if (!this.phone) GW.strip.sync(this);
    }
    cmdkRender() {
      const c = this.cmdk, q = c.input.value.trim().toLowerCase();
      const groups = GW.cmdkData(this, q, c.scope);
      let i = 0;
      const hl = t => { if (!q) return esc(t); const ix = t.toLowerCase().indexOf(q); return ix < 0 ? esc(t) : esc(t.slice(0, ix)) + '<mark>' + esc(t.slice(ix, ix + q.length)) + '</mark>' + esc(t.slice(ix + q.length)); };
      const html = groups.filter(g => g.items.length).map(g => `<div class="menu-label" role="presentation">${esc(g.n)}</div>` + g.items.map(it => {
        const id = i++;
        return `<button class="cmdk-item" role="option" id="cmdk-o-${id}" data-ix="${id}" aria-selected="${id === c.sel}" data-act="cmdkGo" data-arg="${id}">${it.face || icon(it.i || 'search')}<span class="lbl2" dir="auto">${hl(it.n)}</span>${it.where ? `<span class="where">${esc(it.where)}</span>` : ''}${it.k ? `<span class="kbd">${esc(it.k)}</span>` : ''}</button>`;
      }).join('')).join('');
      c.flat = groups.reduce((a, g) => a.concat(g.items), []);
      const list = c.wrap.querySelector('.cmdk-list');
      list.innerHTML = html || `<div class="empty"><p>Nothing matches “${esc(c.input.value)}”.</p>${!GW.atLeast || GW.atLeast('writer') ? `<button class="btn btn-fill m-press" data-act="cmdkAsk">${GW.orb('lead', 16)}Ask Lead about “${esc(c.input.value)}”</button>` : ''}</div>`;
      c.input.setAttribute('aria-activedescendant', c.flat.length ? 'cmdk-o-' + c.sel : '');
    }
    cmdkKey(e) {
      const c = this.cmdk, n = (c.flat || []).length;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); if (!n) return;
        c.sel = (c.sel + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
        c.wrap.querySelectorAll('.cmdk-item').forEach(x => x.setAttribute('aria-selected', +x.dataset.ix === c.sel));
        const on = c.wrap.querySelector(`[data-ix="${c.sel}"]`); if (on) on.scrollIntoView({ block: 'nearest' });
        c.input.setAttribute('aria-activedescendant', 'cmdk-o-' + c.sel);
      } else if (e.key === 'Enter') { e.preventDefault(); if (n) this.cmdkGo(c.sel); }
      else if (e.key === 'Tab') {
        e.preventDefault();
        const scopes = ['Everything', 'This board', 'Conversations', 'Settings'];
        c.scope = scopes[(scopes.indexOf(c.scope) + (e.shiftKey ? 3 : 1)) % 4];
        c.wrap.querySelectorAll('[data-act="cmdkScope"]').forEach(b => b.setAttribute('aria-pressed', b.dataset.arg === c.scope));
        c.sel = 0; this.cmdkRender();
      }
    }
    cmdkGo(ix) {
      const it = this.cmdk.flat[ix]; if (!it) return;
      this.closeCmdk(false);
      it.go(this);
    }
    closeCmdk(restore = true) {
      if (!this.cmdk) return false;
      const { wrap, ret } = this.cmdk;
      this.cmdk = null; this.s.cmdk = false;
      wrap.querySelectorAll('.is-in').forEach(x => x.classList.remove('is-in'));
      wrap.style.pointerEvents = 'none';
      setTimeout(() => wrap.remove(), 180);
      if (restore) this.refocus(ret);
      if (!this.phone) GW.strip.sync(this);
      return true;
    }

    toggleDock(agent, force) {
      const s = this.s;
      const open = force != null ? force : (agent && agent !== s.dockAgent ? true : !s.dock);
      if (agent) s.dockAgent = agent;
      s.dock = open;
      this._dockAnim = open;
      this.closePop(false);
      const ret = document.activeElement;
      this.render();
      if (open) { const i = this.root.querySelector('[data-dock-input]'); if (i) i.focus({ preventScroll: true }); }
      else this.refocus(ret);
    }

    /* ───── events ───── */
    bind() {
      this.root.addEventListener('click', e => {
        const t = e.target.closest('[data-act]');
        if (this.pop && e.target.closest('.app') === this.root && !e.target.closest('.pop') && !(t && t === this.pop.anchor)) {
          const k = this.pop.kind;
          this.closePop(false);
          if (t && t.dataset.act === 'pop' && t.dataset.arg === k) return;
        }
        if (!t || t.closest('.app') !== this.root) return;
        const fn = GW.acts[t.dataset.act];
        if (fn && GW.guard && GW.guard(this, t, e)) { e.preventDefault(); return; }
        if (fn) { if (t.tagName !== 'INPUT' && t.tagName !== 'LABEL') e.preventDefault(); fn(this, t, e); }
      });
      this.root.addEventListener('keydown', e => {
        const m = e.target.closest && e.target.closest('[role="menu"]');
        if (m && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
          const items = [...m.querySelectorAll('[role^="menuitem"]:not(:disabled)')], i = items.indexOf(document.activeElement);
          e.preventDefault();
          const n = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
          items[n] && items[n].focus();
        }
        if (e.key === 'ArrowLeft' && this.pop && this.pop.el.contains(e.target)) { const b = this.pop.el.querySelector('[data-act="popBack"]'); if (b) { e.preventDefault(); b.click(); } }
      });
    }
    escape() {
      /* Esc goes back one step in a panel, then closes it */
      const bk = this.pop && this.pop.el.querySelector('.pop-head [data-back]');
      if (bk) { bk.click(); const f = this.pop && this.pop.el.querySelector('input, [role^="menuitem"], button'); f && f.focus({ preventScroll: true }); return true; }
      if (this.closePop()) return true;
      if (this.closeCmdk()) return true;
      if (this.modal && this.modal.onEsc && this.modal.onEsc()) return true;
      if (this.closeModal()) return true;
      if (GW.board && GW.board.closeQuick && GW.board.closeQuick(this, true)) return true;
      if (GW.board && GW.board.cancelDrag && GW.board.cancelDrag(this)) return true;
      if (this.s.drawer) { GW.acts.drawer(this); return true; }
      if (this.s.route === 'plan' && this.s.card) { GW.acts.closeCard(this); return true; }
      if (this.s.route === 'kanban' && this.s.task) { GW.acts.closeTask(this); return true; }
      if (this.s.dock) { this.toggleDock(null, false); return true; }
      return false;
    }
  }
  GW.App = App;

  /* ───────── shell-level actions ───────── */
  Object.assign(GW.acts, {
    noop() {},
    nav(app, el) { app.go(el.dataset.arg); },
    pop(app, el) { app.openPop(el.dataset.arg, el); },
    togglePanel(app) {
      const s = app.s, isWork = s.route === 'plan' || s.route === 'kanban';
      if (isWork) s.workPanel = !s.workPanel; else s.panel = !s.panel;
      app.render();
      const ctx = app.root.querySelector('.ctx');
      if (ctx && (isWork ? s.workPanel : s.panel)) { ctx.classList.add('m-from-start'); requestAnimationFrame(() => requestAnimationFrame(() => ctx.classList.add('is-in'))); }
      const b = app.root.querySelector('[data-act="togglePanel"]'); if (b) b.focus({ preventScroll: true });
    },
    histBack(app) { const h = app.hist || []; if (h.length > 1) { h.pop(); const r = h.pop(); app.go(r); } else app.toast('This is the first page of this visit.'); },
    histFwd(app) { app.toast('Nothing ahead yet. Forward works after you go back.'); },
    cmdk(app) { app.openCmdk(); },
    cmdkClose(app) { app.closeCmdk(); },
    cmdkClear(app) { app.cmdk.input.value = ''; app.cmdk.sel = 0; app.cmdkRender(); app.cmdk.input.focus(); },
    cmdkScope(app, el) { app.cmdk.scope = el.dataset.arg; app.cmdk.wrap.querySelectorAll('[data-act="cmdkScope"]').forEach(b => b.setAttribute('aria-pressed', b === el)); app.cmdk.sel = 0; app.cmdkRender(); app.cmdk.input.focus(); },
    cmdkGo(app, el) { app.cmdkGo(+el.dataset.arg); },
    cmdkAsk(app) { const q = app.cmdk.input.value; app.closeCmdk(false); app.toggleDock('lead', true); const i = app.root.querySelector('[data-dock-input]'); if (i) i.value = q; },
    dock(app) { app.toggleDock(null); },
    dockAgent(app, el) { app.toggleDock(el.dataset.arg); },
    dockMode(app, el) { app.mem.dockTeam = el.dataset.arg === 'team'; const d = app.root.querySelector('.dock'); if (d) { d.outerHTML = app.dock(); } },
    dockFull(app) { app.s.dock = false; app.go('chats'); },
    dockAsk(app, el) { const i = app.root.querySelector('[data-dock-input]'); i.value = el.dataset.arg; GW.acts.dockSend(app); },
    dockSend(app) {
      const i = app.root.querySelector('[data-dock-input]'); const v = i && i.value.trim(); if (!v) { i && i.focus(); return; }
      const th = (app.mem.dockThread = app.mem.dockThread || []);
      th.push({ who: 'omar', text: v, time: 'now' });
      const box = app.root.querySelector('[data-dock-thread]');
      const a = GW.agent(app.s.dockAgent);
      box.insertAdjacentHTML('beforeend', `<div class="msg m-rise"><span>${GW.av('omar', 24)}</span><div><div class="msg-head"><span class="name">Omar</span><span class="meta">now</span></div><p class="msg-text" dir="auto">${esc(v)}</p></div></div>
        <div class="msg is-typing m-rise" data-typing><span>${GW.orb(a.id, 24)}</span><div><div class="msg-head"><span class="name">${a.n}</span><span class="meta">writing…</span></div><div class="msg-text" aria-label="${a.n} is writing"><span class="skel m-skel" style="width:80%"></span><span class="skel m-skel" style="width:56%"></span></div></div></div>`);
      i.value = ''; box.scrollTop = box.scrollHeight;
      setTimeout(() => {
        const t = box.querySelector('[data-typing]'); if (!t) return;
        const reply = GW.leadReply(app, v);
        th.push({ who: a.id, text: reply, time: 'now' });
        t.outerHTML = `<div class="msg m-rise"><span>${GW.orb(a.id, 24)}</span><div><div class="msg-head"><span class="name">${a.n}</span><span class="meta">now</span></div><p class="msg-text">${esc(reply)}</p></div></div>`;
        box.scrollTop = box.scrollHeight;
      }, 900);
    },
    newAgent(app) { app.toggleDock('lead', true); const i = app.root.querySelector('[data-dock-input]'); if (i) { i.value = 'Make a new agent that '; i.focus(); } },
    drawer(app) { app.s.drawer = !app.s.drawer; app._drawerAnim = app.s.drawer; app.render(); if (!app.s.drawer) { const b = app.root.querySelector('.m-menu'); b && b.focus(); } else { const f = app.root.querySelector('.drawer [aria-current="page"], .drawer button'); f && f.focus(); } },
    closeModal(app) { app.closeModal(); },
    toggleItem(app, el) { const on = el.getAttribute('aria-checked') !== 'true'; el.setAttribute('aria-checked', on); app.toast(`${el.querySelector('.mi-label').textContent}: ${on ? 'on' : 'off'}`); },
    settings(app, el, e, section) {
      const cur = section || 'Plan board';
      const html = `<div class="pop-head"><span class="pop-title">Settings</span><button class="btn btn-icon m-press" data-act="closeModal" aria-label="Close settings">${icon('x')}</button></div>
        <div style="display:grid;grid-template-columns:200px minmax(0,1fr);min-height:0;overflow:hidden">
          <nav class="pop-body" aria-label="Settings sections" style="border-inline-end:1px solid var(--line-1)"><input class="input" type="search" placeholder="Find a setting  /" aria-label="Find a setting" style="margin-bottom:8px">
            ${GW.settings.map(([g, items]) => `<div class="menu-label">${g}</div>` + items.map(n => `<button class="ctx-row m-press" data-act="settingsGo" data-arg="${esc(n)}"${n === cur ? ' aria-current="page"' : ''}><span class="ctx-lbl">${esc(n)}</span></button>`).join('')).join('')}</nav>
          <div class="pop-pad" style="overflow-y:auto">${GW.settingsPane(cur)}</div>
        </div>`;
      app.openModal(html, { label: 'Settings', cls: 'modal', ret: el });
      app.modal.wrap.querySelector('.modal').style.cssText += ';width:min(860px,calc(100% - 32px));margin-left:calc(min(860px,calc(100% - 32px))/-2);height:72%';
    },
    toggleAi(app, el) { GW.aiOn = GW.aiOn === false; el.setAttribute('aria-checked', GW.aiOn); try { localStorage.setItem('gw-ai', GW.aiOn ? '1' : '0'); } catch (e) {} app.toast(GW.aiOn ? 'AI features on.' : 'AI features off for you.'); },
    setDensity(app, el) { const c = el.dataset.arg === 'comfortable'; document.documentElement.classList.toggle('is-comfortable', c); try { localStorage.setItem('gw-density', el.dataset.arg); } catch (e) {} el.parentElement.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === el)); app.toast(c ? 'Comfortable: 32 px rows, 14 px text.' : 'Compact: 28 px rows, 13 px text.'); },
    settingsGo(app, el) { const m = app.modal.wrap.querySelector('.pop-pad'); m.innerHTML = GW.settingsPane(el.dataset.arg); app.modal.wrap.querySelectorAll('[data-act="settingsGo"]').forEach(b => b.toggleAttribute('aria-current', b === el)); el.setAttribute('aria-current', 'page'); },
    shortcuts(app, el) {
      app.closePop(false);
      const html = `<div class="pop-head"><span class="pop-title">Keyboard shortcuts</span><label class="mi" role="menuitemcheckbox" aria-checked="true" style="width:auto"><span class="mi-label t-12 muted">Shortcuts on</span><span class="switch"></span></label><button class="btn btn-icon m-press" data-act="closeModal" aria-label="Close">${icon('x')}</button></div>
        <div class="pop-pad" style="overflow-y:auto;display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:24px">
        ${GW.shortcuts.map(([g, rows]) => `<section><h3 class="field-label" style="margin-bottom:8px">${g}</h3>${rows.map(([k, d]) => `<div class="od-row" style="min-height:28px"><span class="grow">${esc(d)}</span><span class="kbd">${esc(k)}</span></div>`).join('')}</section>`).join('')}</div>`;
      app.openModal(html, { label: 'Keyboard shortcuts', ret: el });
    }
  });

  GW.settingsPane = n => n === 'Appearance' ? `<h2 class="t-16 semi">Appearance</h2>
    <div class="od-field"><span class="field-label">Density</span><div class="seg" role="group" aria-label="Density"><button aria-pressed="${!document.documentElement.classList.contains('is-comfortable')}" data-act="setDensity" data-arg="compact">Compact</button><button aria-pressed="${document.documentElement.classList.contains('is-comfortable')}" data-act="setDensity" data-arg="comfortable">Comfortable</button></div></div>
    <p class="ink2">Compact keeps desktop rows at 28 px and body text at 13 px, like ClickUp. Comfortable uses 32 px rows and 14 px text. Phones are always comfortable.</p>
    <button class="mi m-press" role="menuitemcheckbox" aria-checked="${!!(GW.boardInfo && GW.boardInfo.colourBlind)}" data-act="lbColourBlind"><span class="mi-label mi-two"><span>Colour-blind friendly labels</span><span class="sub">Adds a pattern to every label on every board. The same switch is in each board’s Labels.</span></span><span class="switch" aria-hidden="true"></span></button>
    <p class="muted t-12">gtmworks is dark only and English only, so there is no theme or language switch here.</p>` : n === 'Your account' ? `<h2 class="t-16 semi">Your account</h2>
    <div class="od-field"><span class="field-label">Email</span><span class="ink2">${GW.people[GW.me].email ? esc(GW.people[GW.me].email) : 'No email address yet. Email-to-board and email notifications need one.'}</span></div>
    <button class="mi m-press" role="menuitemcheckbox" aria-checked="${GW.aiOn !== false}" data-act="toggleAi"><span class="mi-label mi-two"><span>Use AI features</span><span class="sub">Ask Lead on cards, suggested checklists, covers and rules. Off hides them for you only.</span></span><span class="switch" aria-hidden="true"></span></button>` : `<h2 class="t-16 semi">${esc(n)}</h2>${n === 'Plan board'
    ? `<p class="ink2">The Plan board’s own settings: they used to sit behind the board’s gear.</p>${['Show complete on card fronts', 'Card covers', 'Card counts on lists', 'Card aging', 'Commenting: Members', 'Adding members: Admins'].map(x => `<button class="mi" role="menuitemcheckbox" aria-checked="true" data-act="toggleItem"><span class="mi-label">${x}</span><span class="switch"></span></button>`).join('')}`
    : `<div class="empty" style="padding:0"><p>${esc(n)} keeps its current screen. It moves into this layout in a later round.</p></div>`}`;

  GW.leadReply = (app, q) => {
    const s = app.s; q = q.toLowerCase();
    if (q.includes('overdue')) return 'One card is overdue: “December course launch email”, due Dec 16, with Mona and Karim. Want me to ask Copywriter to finish it today?';
    if (q.includes('sort')) return 'Sorted Brief & Copy by due date in my head: “December course launch email” (Dec 16, overdue), then “Cash flow vs. profit in 60 seconds” (Dec 19). Say “apply” and I’ll move the cards.';
    if (q.includes('blocked')) return 'One task is blocked: “Connect the Google Ads account”. It waits on you to sign in.';
    if (s.route === 'plan') return 'Noted. I’ll put that on the Content Calendar as a card in Triage once you say so.';
    return 'On it. I’ll write back here when it is done.';
  };

  /* ───────── shell popovers ───────── */
  Object.assign(GW.pops, {
    company: () => ({ label: 'Choose company', html: `<div class="pop-body"><div class="menu-label">Companies</div>${GW.mi({ n: 'RS Learning', i: 'check', hint: 'Here' })}${GW.mi({ n: 'Omar’s agency', act: 'toastArg', arg: 'Opens the same page in Omar’s agency.' })}<div class="menu-sep"></div>${GW.mi({ n: 'New company…', i: 'plus', act: 'toastArg', arg: 'New company opens in a later round.' })}</div>` }),
    more: (app) => ({ label: 'More sections', html: `<div class="pop-body">${GW.more.map(n => GW.mi({ n, i: { 'Home': 'work', 'Activity log': 'history', 'Routines': 'repeat', 'Company knowledge': 'book', 'Skills': 'wand', 'Library': 'library', 'Usage': 'gauge', 'Agents': 'bot', 'Connect apps': 'plug', 'All conversations': 'chat', 'Customize the sidebar': 'sliders' }[n], act: n === 'All conversations' ? 'navArg' : 'toastArg', arg: n === 'All conversations' ? 'chats' : `${n} opens in a later round, inside this layout.` })).join('')}<div class="menu-sep"></div>${GW.mi({ n: 'Approvals are in Inbox', i: 'inbox', act: 'navArg', arg: 'inbox' })}</div>` }),
    help: () => ({ label: 'Help', html: `<div class="pop-head"><span class="pop-title">Help</span></div><div class="pop-body">
      <div class="pop-pad" style="padding:8px"><div class="od-row" style="align-items:flex-start">${icon('lightbulb', 16)}<p class="ink2 t-12">${esc(GW.tip || 'Press F on a Plan board to filter cards, and X to clear the filter.')}</p></div><button class="btn btn-sm btn-fill m-press" data-act="newTip" style="align-self:flex-start">Get a new tip</button></div>
      <div class="menu-sep"></div>${GW.mi({ n: 'Keyboard shortcuts', i: 'keyboard', k: '?', act: 'shortcuts' })}${GW.mi({ n: 'Templates', i: 'template', act: 'toastArg', arg: 'Templates open in a later round.' })}${GW.mi({ n: 'What’s new', i: 'mega', act: 'toastArg', arg: 'What’s new: Plan and Kanban now live under Work.' })}${GW.mi({ n: 'More help…', i: 'ext', act: 'toastArg', arg: 'Opens the support page in a new tab.' })}</div>` }),
    you: () => ({ label: 'You', html: `<div class="pop-head" style="min-height:52px">${GW.av('omar', 28)}<span class="pop-title"><span class="semi">Omar</span><br><span class="muted t-12">@omar · Administrator</span></span></div><div class="pop-body">
      ${GW.mi({ n: 'Your profile', i: 'user', act: 'settingsArg', arg: 'Your profile' })}${GW.mi({ n: 'Your account', i: 'lock', act: 'settingsArg', arg: 'Your account' })}<div class="menu-sep"></div>${GW.mi({ n: 'Your cards', i: 'checksq', act: 'myCards' })}${GW.mi({ n: 'Your activity', i: 'history', act: 'toastArg', arg: 'Your activity opens in a later round.' })}${GW.mi({ n: 'Keyboard shortcuts', i: 'keyboard', act: 'shortcuts' })}<div class="menu-sep"></div>${GW.mi({ n: 'Log out', i: 'logout', act: 'toastArg', arg: 'Log out is disabled in the prototype.' })}</div>` }),
    bell: (app) => {
      const onlyUnread = app.mem.bellUnread;
      const rows = [
        { who: 'mona', t: 'Mona mentioned you on “Cash flow vs. profit in 60 seconds”', when: '2h', unread: true },
        { who: 'karim', t: 'Karim added you to “December course launch email”', when: 'Yesterday', unread: true },
        { who: 'lead', t: '“December course launch email” is overdue', when: 'Dec 17', unread: false }
      ].filter(r => !onlyUnread || r.unread);
      return { role: 'dialog', label: 'Notifications', cls: 'pop-w-360', align: 'end', html: `<div class="pop-head"><span class="pop-title">Notifications</span><button class="mi" style="width:auto" role="menuitemcheckbox" aria-checked="${!!onlyUnread}" data-act="bellUnread"><span class="mi-label t-12 ink2">Only unread</span><span class="switch"></span></button><button class="btn btn-icon btn-sm m-press" data-act="pop" data-arg="bellSettings" aria-label="Notification settings">${icon('dots')}</button></div>
        <div class="pop-body" style="max-height:340px">${rows.map(r => `<div class="ctx-row is-tall" style="align-items:flex-start;padding-block:6px">${GW.face(r.who, 24)}<span class="two"><span class="${r.unread ? 'semi' : ''}" style="white-space:normal">${esc(r.t)}</span><span class="sub">${r.when}</span></span><button class="btn btn-sm m-press" data-act="toastArg" data-arg="Marked ${r.unread ? 'read' : 'unread'}.">${r.unread ? 'Mark read' : 'Mark unread'}</button></div>`).join('') || '<div class="empty"><p>No unread notifications.</p></div>'}</div>
        <div class="pop-foot"><button class="btn btn-fill btn-sm m-press" data-act="toastArg" data-arg="All notifications marked as read.">Mark all as read</button><span class="grow"></span><button class="btn btn-sm m-press" data-act="toastArg" data-arg="Older notifications load here.">Show more</button></div>` };
    },
    bellSettings: () => ({ label: 'Notification settings', align: 'end', html: `<div class="pop-body"><div class="menu-label">Show</div>${['Everything', 'Mentions', 'Due dates', 'Added to cards'].map((n, i) => GW.mi({ n, i: i ? '' : 'check' })).join('')}<div class="menu-sep"></div>${GW.mi({ n: 'Desktop and phone notifications', toggle: true, on: true })}${GW.mi({ n: 'Email notifications', toggle: true, on: false })}${GW.mi({ n: 'Email frequency: Periodically', sub: true })}</div>` }),
    plus: (app) => ({ label: 'Attach, add a link, connect apps, call someone, commands', html: `<div class="pop-body">
      ${GW.mi({ n: 'Attach a file', i: 'clip', hint: 'Up to 10 files, 20 MB each', act: 'toastArg', arg: 'Pick a file to attach.' })}${GW.mi({ n: 'Add a link', i: 'link', act: 'toastArg', arg: 'Paste a link to add it.' })}${GW.mi({ n: 'Connect apps', i: 'plug', hint: '2 connected · 1 waiting', act: 'toastArg', arg: 'Connect apps opens in a later round.' })}
      <div class="menu-sep"></div><div class="menu-label">Call an agent</div>${GW.agents.map(a => `<button class="mi m-press" role="menuitem" data-act="callAgent" data-arg="${a.n}">${GW.orb(a.id, 16)}<span class="mi-label">${a.n}</span><span class="mi-hint">@${a.n.split(' ')[0]}</span></button>`).join('')}
      <div class="menu-sep"></div><div class="menu-label">Commands</div>${GW.commands.slice(0, 3).map(c => GW.mi({ n: c.k, hint: c.d, act: 'insertCmd', arg: c.k })).join('')}
      <div class="menu-sep"></div>${GW.mi({ n: 'Read replies aloud', i: 'speaker', toggle: true, on: false })}</div>` })
  });
  Object.assign(GW.acts, {
    toastArg(app, el) { app.closePop(); app.toast(el.dataset.arg); },
    navArg(app, el) { app.closePop(false); app.go(el.dataset.arg); },
    settingsArg(app, el) { app.closePop(false); GW.acts.settings(app, null, null, el.dataset.arg); },
    newTip(app) { const tips = ['Press F on a Plan board to filter cards, and X to clear the filter.', 'Type “/” in the composer to pick a command.', 'Shift+click several Plan cards to move or label them together.', 'Press ⌘J on any page to ask Lead about what you see.', 'Press ; on a board to show label names.']; GW.tip = tips[(tips.indexOf(GW.tip) + 1) % tips.length]; app.refreshPop(); },
    bellUnread(app) { app.mem.bellUnread = !app.mem.bellUnread; app.refreshPop(); },
    myCards(app) { app.closePop(false); app.s.filter.me = true; app.go('plan'); app.toast('Showing cards assigned to you. Press X to clear.'); },
    callAgent(app, el) { app.closePop(false); const t = app.root.querySelector('[data-composer], [data-dock-input]'); if (t) { t.value += `@${el.dataset.arg.split(' ')[0]} `; t.focus(); } },
    insertCmd(app, el) { app.closePop(false); const t = [...app.root.querySelectorAll('[data-cp-in], [data-nc-in], [data-composer], [data-dock-input]')].find(x => x.getClientRects().length); if (t) { t.value = el.dataset.arg + ' '; t.focus(); } },
    mic(app, el) { const on = !el.classList.contains('mic-live'); el.classList.toggle('mic-live', on); el.setAttribute('aria-pressed', on); el.setAttribute('aria-label', on ? 'Stop dictation' : 'Dictate'); app.toast(on ? 'Listening… press Esc or click again to stop.' : 'Dictation stopped.'); }
  });

  /* ───────── ⌘K data ───────── */
  GW.cmdkData = (app, q, scope) => {
    const m = t => !q || t.toLowerCase().includes(q);
    const listOfCard = id => GW.lists.find(l => l.cards.includes(id)); /* round 9: the board in view's cards, under its own name */
    const cards = Object.entries(GW.cards).filter(([id, c]) => !c.sep && !c.link && m(c.t) && listOfCard(id)).slice(0, q ? 8 : 3).map(([id, c]) => ({ n: c.t, i: 'checksq', where: `${(GW.boardInfo && GW.boardInfo.name) || 'Content Calendar'} · ${listOfCard(id).n}`, go: a => a.go('plan', { card: id, cardFull: false }) }));
    const boards = GW.boards.plan.filter(b => m(b.n)).map(b => ({ n: b.n, i: 'work', where: 'Plan board', go: a => a.go('plan') })).concat(GW.boards.kanban.filter(b => m(b.n)).map(b => ({ n: b.n, i: 'kanban', where: 'Kanban board', go: a => a.go('kanban') })));
    const convos = GW.convos.filter(c => m(c.t)).slice(0, q ? 6 : 3).map(c => ({ n: c.t, face: GW.orb(c.a, 16), where: GW.agent(c.a).n, go: a => a.go('chats') }));
    const people = Object.keys(GW.people).filter(k => m(GW.people[k].n)).map(k => ({ n: GW.people[k].n, face: GW.av(k, 16), where: GW.people[k].r, go: a => a.toast(`${GW.people[k].n}’s profile opens in a later round.`) }));
    const agents = GW.agents.filter(a => m(a.n)).map(ag => ({ n: ag.n, face: GW.orb(ag.id, 16), where: 'Agent · ' + ag.state, go: a => a.toggleDock(ag.id, true) }));
    const views = [['Chats', 'chats', 'chat'], ['Inbox', 'inbox', 'inbox'], ['Work › Plan', 'plan', 'work'], ['Work › Kanban', 'kanban', 'kanban'], ['Numbers', 'numbers', 'numbers'], ['Where everything went', 'where', 'table']].filter(v => m(v[0])).map(v => ({ n: v[0], i: v[2], where: 'Go to', go: a => a.go(v[1]) }));
    const actions = [['New chat', 'compose', 'N', a => a.go('chats')], ['New card in Triage', 'plus', 'N', a => { a.go('plan'); GW.acts.addCard(a, { dataset: { arg: 'l1' } }); }], ['Filter cards', 'filter', 'F', a => { a.go('plan'); setTimeout(() => a.openPop('filter', a.root.querySelector('[data-arg="filter"]')), 30); }], ['Ask Lead', 'sparkle', '⌘J', a => a.toggleDock('lead', true)], ['Keyboard shortcuts', 'keyboard', '?', a => GW.acts.shortcuts(a)]].filter(v => m(v[0])).map(v => ({ n: v[0], i: v[1], k: v[2], go: v[3] }));
    const settings = GW.settings.reduce((acc, [g, items]) => acc.concat(items.map(n => ({ n, i: 'gear', where: 'Settings › ' + g, go: a => GW.acts.settings(a, null, null, n) }))), []).filter(x => m(x.n)).slice(0, q ? 6 : 2);
    const ask = q && (!GW.atLeast || GW.atLeast('writer')) ? [{ n: `Ask Lead about “${q}”`, face: GW.orb('lead', 16), go: a => { a.toggleDock('lead', true); const i = a.root.querySelector('[data-dock-input]'); if (i) i.value = q; } }] : [];
    if (scope === 'This board') return [{ n: 'Cards on Content Calendar', items: cards }, { n: 'Ask', items: ask }];
    if (scope === 'Conversations') return [{ n: 'Conversations', items: convos }, { n: 'Agents', items: agents }, { n: 'Ask', items: ask }];
    if (scope === 'Settings') return [{ n: 'Settings', items: GW.settings.reduce((acc, [g, items]) => acc.concat(items.map(n => ({ n, i: 'gear', where: g, go: a => GW.acts.settings(a, null, null, n) }))), []).filter(x => m(x.n)) }];
    return [
      { n: q ? 'Cards' : 'Recent cards', items: cards }, { n: 'Boards', items: boards }, { n: q ? 'Conversations' : 'Recent conversations', items: convos },
      { n: 'People', items: q ? people : [] }, { n: 'Agents', items: q ? agents : [] }, { n: 'Go to', items: views }, { n: 'Actions', items: actions }, { n: 'Settings', items: settings }, { n: 'Ask', items: ask }
    ];
  };

  /* ───────── global keyboard (desktop instance + the phone when it has focus) ───────── */
  try { if (localStorage.getItem('gw-density') === 'comfortable') document.documentElement.classList.add('is-comfortable'); } catch (e) { /* storage blocked: compact */ }
  GW.isTyping = e => { const t = e.target; return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable); };
  document.addEventListener('keydown', e => {
    const host = (e.target.closest && e.target.closest('.app')) || null;
    const app = (host && host._app) || GW.app;
    if (!app) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); app.cmdk ? app.closeCmdk() : app.openCmdk(); return; }
    if (mod && (e.key === 'j' || e.key === 'J')) { e.preventDefault(); app.closeCmdk(false); app.toggleDock(null); return; }
    if (e.key === 'Escape') { if (app.escape()) { e.preventDefault(); } return; }
    if (app.cmdk || app.modal || GW.isTyping(e) || mod || e.altKey) return;
    if ((e.key === 'z' || e.key === 'Z') && !e.shiftKey && app.lastUndo) { e.preventDefault(); app.lastUndo.run(); return; }
    if (GW.screens[app.s.route] && GW.screens[app.s.route].key && GW.screens[app.s.route].key(app, e)) { e.preventDefault(); return; }
    if (e.key === '?') { e.preventDefault(); GW.acts.shortcuts(app); }
    else if ((e.key === 'n' || e.key === 'N') && app.s.route !== 'plan') { e.preventDefault(); app.go('chats', { keepFocus: true }); const c = app.root.querySelector('[data-composer]'); c && c.focus(); }
  });
  addEventListener('resize', () => { [GW.app, GW.phoneApp].forEach(a => { if (a && a.pop) a.place(a.pop.el, a.pop.anchor, a.pop.spec.align || 'start'); }); });
})();
