/* gtmworks Plan board · shell: preferences, switches, top bar, board header, bottom bar,
   popover engine (sub-panels, Escape / click-outside, mirrored placement), header and board-header popovers.
   Part A writes this file; later parts ADD to it (new panels, new boot hooks) without changing what is here. */
(function () {
  const { S, MONTHS, MONTHS_LONG, DOW } = window.GWStrings;
  const I = window.GWIcons;
  const GW = (window.GW = window.GW || {});

  /* ───────── preferences (palette · language · theme) ───────── */
  const store = {
    get(k, d) { try { return localStorage.getItem('gw.' + k) || d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('gw.' + k, v); } catch (e) { /* preview without storage: keep in memory */ } }
  };
  GW.prefs = { palette: store.get('palette', 'trello'), lang: store.get('lang', 'en'), theme: store.get('theme', 'light') };
  function resolvedTheme() {
    if (GW.prefs.theme === 'system') return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    return GW.prefs.theme;
  }
  function applyPrefs() {
    const r = document.documentElement;
    r.setAttribute('data-palette', GW.prefs.palette);
    r.setAttribute('data-theme', resolvedTheme());
    r.setAttribute('lang', GW.prefs.lang === 'ar' ? 'ar' : 'en');
    r.setAttribute('dir', GW.prefs.lang === 'ar' ? 'rtl' : 'ltr');
  }
  GW.applyPrefs = applyPrefs;
  GW.setPref = function (k, v) {
    GW.prefs[k] = v; store.set(k, v); applyPrefs();
    if (k === 'lang') { GW.Pop.close(true); GW.rerenderAll(); } else { GW.renderSwitches(); }
  };
  applyPrefs();

  /* ───────── helpers ───────── */
  const isAr = () => GW.prefs.lang === 'ar';
  const isRTL = () => document.documentElement.dir === 'rtl';
  function t(key, vars) {
    const e = S[key];
    let s = e ? (isAr() ? e[1] : e[0]) : key;
    if (vars) for (const k in vars) s = s.split('{' + k + '}').join(vars[k]);
    return s;
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  const icon = (n, s, c) => I.icon(n, s, c);
  const chevBack = () => icon(isRTL() ? 'chevRight' : 'chevLeft');
  const chevFwd = () => icon(isRTL() ? 'chevLeft' : 'chevRight');
  GW.t = t; GW.esc = esc; GW.icon = icon; GW.isRTL = isRTL; GW.isAr = isAr; GW.chevFwd = chevFwd;
  GW.NOW = new Date(2026, 11, 9, 10, 0); /* the prototype's "today": Wed 9 Dec 2026 */
  GW.fmtDate = function (d, withTime) {
    const m = (isAr() ? MONTHS.ar : MONTHS.en)[d.getMonth()];
    let s = isAr() ? `${d.getDate()} ${m}` : `${m} ${d.getDate()}`;
    if (withTime) {
      let h = d.getHours(); const mi = String(d.getMinutes()).padStart(2, '0'); const pm = h >= 12; h = h % 12 || 12;
      s += isAr() ? ` الساعة ${h}:${mi} ${pm ? 'م' : 'ص'}` : ` at ${h}:${mi} ${pm ? 'PM' : 'AM'}`;
    }
    return s;
  };
  GW.monthLong = i => (isAr() ? MONTHS_LONG.ar : MONTHS_LONG.en)[i];
  GW.dow = () => (isAr() ? DOW.ar : DOW.en);
  GW.member = id => GW.data.members.find(m => m.id === id);
  GW.avatar = function (m, size) {
    if (!m) return '';
    return `<span class="av${size ? ' av-' + size : ''}" style="--av-bg:${m.bg}"${m.darkText ? ' data-dark-text' : ''} title="${esc(m.name)} (${esc(m.user)})" aria-hidden="true">${esc(m.initials)}</span>`;
  };
  GW.labelById = id => GW.data.labels.find(l => l.id === id);
  GW.labelHTML = function (l, cls) {
    const c = l.color ? 'lb-' + l.color : 'lb-none';
    return `<span class="lb ${c}${cls ? ' ' + cls : ''}"><span class="t">${esc(l.name || '')}</span></span>`;
  };
  GW.COLORS = ['green', 'yellow', 'orange', 'red', 'purple', 'blue', 'sky', 'lime', 'pink', 'black'];
  GW.colorName = function (c) {
    if (!c) return t('none');
    const base = c.replace(/-(light|dark)$/, '');
    const names = t('listColorNames').split('|');
    const n = names[GW.COLORS.indexOf(base)] || base;
    const shade = /-light$/.test(c) ? (isAr() ? ' فاتح' : ' subtle') : /-dark$/.test(c) ? (isAr() ? ' غامق' : ' bold') : '';
    return n + shade;
  };
  GW.copyText = function (text) {
    try { navigator.clipboard && navigator.clipboard.writeText(text).catch(() => {}); } catch (e) { /* clipboard blocked in preview */ }
  };

  /* ───────── flags (toasts) ───────── */
  GW.flag = function (msg, undo) {
    let box = document.getElementById('flags');
    if (!box) { box = document.createElement('div'); box.id = 'flags'; box.className = 'flags'; box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); }
    const f = document.createElement('div');
    f.className = 'flag';
    f.innerHTML = `${icon('checkCircle', 16)}<span class="grow">${esc(msg)}</span>${undo ? `<button type="button">${t('undo')}</button>` : ''}`;
    if (undo) f.querySelector('button').addEventListener('click', () => { undo(); f.remove(); });
    box.appendChild(f);
    setTimeout(() => f.remove(), 5000);
  };

  /* ───────── popover engine ───────── */
  const Pop = (GW.Pop = {
    cur: null, closedAt: 0,
    isOpenFor(a) { return !!(this.cur && this.cur.anchor === a); },
    open(anchor, panel, opts) {
      opts = opts || {};
      if (this.cur && anchor && this.cur.anchor === anchor && !opts.force) { this.close(); return; }
      this.close(true);
      const el = document.createElement('section');
      el.className = 'pop' + (opts.cls ? ' ' + opts.cls : '');
      el.setAttribute('role', 'dialog');
      el.tabIndex = -1;
      document.body.appendChild(el);
      this.cur = { el, anchor, panels: [panel], opts };
      if (anchor) anchor.setAttribute('aria-expanded', 'true');
      this.render(true);
    },
    ctx() {
      const self = this;
      return {
        push: p => self.push(p), back: () => self.back(), close: () => self.close(),
        rerender: () => self.render(false), get el() { return self.cur && self.cur.el; }, get anchor() { return self.cur && self.cur.anchor; }
      };
    },
    render(focus) {
      const c = this.cur; if (!c) return;
      const p = c.panels[c.panels.length - 1];
      const oldBody = c.el.querySelector('.pop-b');
      const keepScroll = !focus && oldBody ? oldBody.scrollTop : 0;
      c.el.style.width = (p.width || c.opts.width || 304) + 'px';
      c.el.setAttribute('aria-label', p.title || '');
      const back = c.panels.length > 1;
      const head = p.title == null && !back
        ? `<div class="pop-h"><span></span><button class="ibtn close" type="button" data-pop="close" aria-label="${t('close')}">${icon('close')}</button></div>`
        : `<div class="pop-h">${back ? `<button class="ibtn back" type="button" data-pop="back" aria-label="${t('back')}">${chevBack()}</button>` : ''}<h2>${esc(p.title || '')}</h2><button class="ibtn close" type="button" data-pop="close" aria-label="${t('close')}">${icon('close')}</button></div>`;
      const ctx = this.ctx();
      c.el.innerHTML = head + `<div class="pop-b${focus ? ' pop-panel' : ''}">${p.render(ctx)}</div>`;
      c.el.querySelector('[data-pop="close"]').addEventListener('click', () => this.close());
      const b = c.el.querySelector('[data-pop="back"]'); if (b) b.addEventListener('click', () => this.back());
      const body = c.el.querySelector('.pop-b');
      if (p.bind) p.bind(body, ctx);
      body.scrollTop = keepScroll;
      this.place();
      if (focus) {
        const af = body.querySelector('[data-autofocus]');
        (af || c.el).focus({ preventScroll: true });
        if (af && af.select && af.value) af.select();
      }
    },
    push(p) { if (!this.cur) return; this.cur.panels.push(p); this.render(true); },
    back() { if (this.cur && this.cur.panels.length > 1) { this.cur.panels.pop(); this.render(true); } },
    place() {
      const c = this.cur; if (!c) return;
      const el = c.el, a = c.anchor, o = c.opts;
      const vw = document.documentElement.clientWidth, vh = window.innerHeight;
      el.style.maxHeight = (vh - 16) + 'px';
      const w = el.offsetWidth;
      const r = o.rect || (a && document.contains(a) ? a.getBoundingClientRect() : { left: (vw - w) / 2, right: (vw + w) / 2, top: 56, bottom: 56 });
      /* Trello: start-aligned to the trigger, clamped 4px inside the window (mirrored in Arabic) */
      const m = o.margin != null ? o.margin : 4;
      let left = isRTL() ? r.right - w : r.left;
      if (o.align === 'end') left = isRTL() ? r.left : r.right - w;
      left = Math.min(Math.max(m, left), vw - w - m);
      let top = o.top != null ? o.top : (o.below === false ? r.top : r.bottom) + (o.gap != null ? o.gap : 8);
      const h = el.offsetHeight;
      if (o.stick || o.top != null) {
        const avail = vh - top - (o.bottomGap != null ? o.bottomGap : 4);
        if (avail < 240) top = Math.max(4, vh - 4 - h);
        else if (h > avail) el.style.maxHeight = avail + 'px';
      } else if (top + h > vh - 4) top = Math.max(4, vh - 4 - h);
      el.style.left = left + 'px'; el.style.top = top + 'px';
    },
    close(silent) {
      if (!this.cur) return;
      const { el, anchor } = this.cur;
      this.cur = null; this.closedAt = performance.now();
      if (anchor) anchor.setAttribute('aria-expanded', 'false');
      el.classList.add('is-leaving');
      setTimeout(() => el.remove(), 100);
      if (!silent && anchor && document.contains(anchor)) anchor.focus({ preventScroll: true });
    }
  });
  /* menu-item helper */
  GW.mi = function (ic, label, attrs, end) {
    return `<button type="button" class="mi" ${attrs || ''}>${ic ? icon(ic) : ''}<span class="od-fill">${label}</span>${end ? `<span class="end">${end}</span>` : ''}</button>`;
  };
  GW.miLink = function (ic, label, href, end) {
    return `<a class="mi" href="${href}">${ic ? icon(ic) : ''}<span class="od-fill">${label}</span>${end ? `<span class="end">${end}</span>` : ''}</a>`;
  };

  /* ───────── dialog (modal) ───────── */
  GW.dialog = {
    cur: null,
    open(html, bind, label, returnFocus) {
      this.close();
      const bl = document.createElement('div');
      bl.className = 'blanket';
      bl.innerHTML = `<div class="dialog" role="dialog" aria-modal="true" aria-label="${esc(label || '')}">${html}</div>`;
      document.body.appendChild(bl);
      this.cur = { bl, returnFocus };
      bl.addEventListener('mousedown', e => { if (e.target === bl) this.close(); });
      bl.addEventListener('keydown', e => {
        if (e.key !== 'Tab') return;
        const f = [...bl.querySelectorAll('button, input, select, textarea, a[href]')].filter(x => !x.disabled && x.offsetParent);
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      });
      const d = bl.querySelector('.dialog');
      if (bind) bind(d);
      const af = d.querySelector('[data-autofocus]') || d.querySelector('input, button');
      if (af) af.focus();
    },
    close() {
      if (!this.cur) return;
      const { bl, returnFocus } = this.cur; this.cur = null; bl.remove();
      if (returnFocus && document.contains(returnFocus)) returnFocus.focus();
    }
  };

  /* ───────── app skeleton ───────── */
  const HREF = {
    boardsHome: '../d/boards-home.html', workspace: '../d/workspace.html', automation: '../d/automation.html', powerUps: '../d/power-ups.html',
    account: '../d/account.html', inbox: '../c/inbox-planner.html#inbox', planner: '../c/inbox-planner.html#planner', switchBoards: '../c/inbox-planner.html#switch-boards',
    board: '../a/board.html', card: '../b/card.html', views: { table: '../c/table.html', calendar: '../c/calendar.html', timeline: '../c/timeline.html', dashboard: '../c/dashboard.html', map: '../c/map.html' }
  };
  GW.HREF = HREF;

  function topbarHTML() {
    const me = GW.member('g');
    const unread = GW.data.notifications.filter(n => !n.read).length;
    return `
    <div class="tb-start">
      <button class="ibtn" type="button" data-act="apps" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('switchTo')}">${icon('apps')}</button>
      <a class="logo" href="${HREF.boardsHome}" aria-label="${t('logoHome')}">${I.mark()}<span class="word">gtmworks</span></a>
    </div>
    <div class="tb-mid">
      <div class="search" id="search" role="search">
        ${icon('search')}
        <input id="search-input" type="search" autocomplete="off" placeholder="${t('search')}" aria-label="${t('search')}" aria-controls="search-drop" aria-expanded="false">
      </div>
      <button class="btn-create" type="button" data-act="create" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('createBtn')}"><span class="long">${t('createBtn')}</span><span class="short">${icon('plus')}</span></button>
    </div>
    <div class="tb-end">
      <button class="ibtn hide-narrow" type="button" data-act="news" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('whatsNew')}">${icon('megaphone')}</button>
      <button class="ibtn" type="button" data-act="notifs" aria-haspopup="dialog" aria-expanded="false" aria-label="${unread} ${t('notifications')}">${icon('bell')}${unread ? `<span class="notif-count">${unread}</span>` : ''}</button>
      <button class="ibtn hide-narrow" type="button" data-act="info" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('infoMenu')}">${icon('help')}</button>
      <button class="ibtn avatar-btn" type="button" data-act="account" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('accountMenu')}">${GW.avatar(me)}</button>
    </div>`;
  }

  function visIcon() { return { private: 'lock', workspace: 'people', org: 'building', public: 'globe' }[GW.data.board.visibility] || 'people'; }
  function visName() { return t({ private: 'visPrivate', workspace: 'visWorkspace', org: 'visOrg', public: 'visPublic' }[GW.data.board.visibility]); }
  GW.visName = visName;

  function boardbarHTML() {
    const b = GW.data.board;
    const face = GW.data.boardMembers.slice(0, 5).map(id => {
      const m = GW.member(id);
      return `<button type="button" data-act="member" data-id="${m.id}" aria-haspopup="dialog" aria-expanded="false" aria-label="${esc(m.name)}">${GW.avatar(m, 28)}</button>`;
    }).join('');
    const more = GW.data.boardMembers.length - 5;
    const fc = GW.filter ? GW.filter.count() : 0;
    const filterCtl = fc
      ? `<span class="filter-chip"><button type="button" data-act="filter" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('filtersOn')}" class="od-row" style="--od-gap:4px;height:24px;padding:0 4px">${icon('filter')}<span class="count">${fc}</span></button><button type="button" data-act="clear-filter">${t('clearAll')}</button></span>`
      : `<button class="ibtn" type="button" data-act="filter" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('filterCards')}">${icon('filter')}</button>`;
    return `
      <h1 style="min-width:0;display:flex"><button class="board-name" type="button" data-act="rename-board" aria-label="${t('renameBoard')}: ${esc(b.name)}">${esc(b.name)}</button></h1>
      ${b.watching ? `<span title="${t('watching')}" style="display:inline-flex">${icon('eye', 16, 'watch-eye')}</span>` : ''}
      ${b.template ? `<span class="badge-up">${t('templateTag')}</span>` : ''}
      <button class="views-btn" type="button" data-act="views" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('views')}">${icon('board')}${icon('chevDown')}</button>
      <span class="bb-spacer"></span>
      <span class="facepile" role="group" aria-label="${t('boardMembers')}">${face}${more > 0 ? `<button class="face-more" type="button" data-act="members-all" aria-haspopup="dialog" aria-expanded="false">+${more}</button>` : ''}</span>
      <span class="bb-group">
        <a class="ibtn hide-narrow" href="${HREF.powerUps}" aria-label="${t('powerUps')}" title="${t('powerUps')}">${icon('plug')}</a>
        <a class="ibtn hide-narrow" href="${HREF.automation}" aria-label="${t('automation')}" title="${t('automation')}">${icon('bolt')}</a>
        ${filterCtl}
        <button class="ibtn${b.starred ? ' star-on' : ''}" type="button" data-act="star" aria-pressed="false" aria-label="${t('starBoard')}">${icon(b.starred ? 'starFill' : 'star')}</button>
        <button class="ibtn hide-narrow" type="button" data-act="visibility" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('visibleTo', { x: visName() })}" title="${t('visibleTo', { x: visName() })}">${icon(visIcon())}</button>
      </span>
      <button class="btn-share" type="button" data-act="share" aria-haspopup="dialog">${icon('userPlus')}<span class="lbl">${t('share')}</span></button>
      <button class="ibtn" type="button" data-act="board-menu" aria-haspopup="dialog" aria-expanded="false" aria-label="${t('showMenu')}">${icon('more')}</button>`;
  }

  function navHTML() {
    return `
      <a href="${HREF.inbox}">${icon('inbox')}<span class="lbl">${t('inbox')}</span></a>
      <a href="${HREF.planner}">${icon('planner')}<span class="lbl">${t('planner')}</span></a>
      <a class="is-active" href="${HREF.board}" aria-current="page">${icon('board')}<span class="lbl">${t('boardNav')}</span></a>
      <span class="vsep" aria-hidden="true"></span>
      <a href="${HREF.switchBoards}">${icon('boards')}<span class="lbl">${t('switchBoards')}</span></a>`;
  }

  GW.renderSwitches = function () {
    let sw = document.getElementById('switches');
    if (!sw) { sw = document.createElement('div'); sw.id = 'switches'; sw.className = 'switches'; document.body.appendChild(sw); }
    const p = GW.prefs, th = resolvedTheme();
    sw.setAttribute('role', 'group');
    sw.innerHTML = `
      <div class="sw-group" role="group" aria-label="${t('swColours')}">
        <button type="button" data-pal="trello" aria-pressed="${p.palette === 'trello'}">${t('swOriginal')}</button>
        <button type="button" data-pal="gtmworks" aria-pressed="${p.palette === 'gtmworks'}">gtmworks</button>
      </div>
      <div class="sw-group" role="group" aria-label="${t('swLanguage')}">
        <button type="button" data-lang="en" lang="en" aria-pressed="${p.lang === 'en'}">EN</button>
        <button type="button" data-lang="ar" lang="ar" aria-pressed="${p.lang === 'ar'}">ع</button>
      </div>
      <div class="sw-group" role="group" aria-label="${t('swTheme')}">
        <button type="button" data-th="light" aria-pressed="${th === 'light'}" aria-label="${t('themeLight')}">${icon('sun', 14)}</button>
        <button type="button" data-th="dark" aria-pressed="${th === 'dark'}" aria-label="${t('themeDark')}">${icon('moon', 14)}</button>
      </div>`;
    sw.querySelectorAll('[data-pal]').forEach(b => b.onclick = () => GW.setPref('palette', b.dataset.pal));
    sw.querySelectorAll('[data-lang]').forEach(b => b.onclick = () => GW.setPref('lang', b.dataset.lang));
    sw.querySelectorAll('[data-th]').forEach(b => b.onclick = () => GW.setPref('theme', b.dataset.th));
  };

  GW.renderTopbar = function () { const el = document.getElementById('topbar'); if (el) { el.innerHTML = topbarHTML(); bindSearch(); } };
  GW.renderBoardbar = function () { const el = document.getElementById('boardbar'); if (el) el.innerHTML = boardbarHTML(); };
  GW.applyBoardBg = function () {
    const r = document.documentElement.style, b = GW.data.board;
    if (b.bg) { r.setProperty('--board-user-bg', b.bg.css); r.setProperty('--topbar-user-bg', b.bg.top); }
    else { r.removeProperty('--board-user-bg'); r.removeProperty('--topbar-user-bg'); }
  };
  GW.rerenderAll = function () {
    GW.renderTopbar(); GW.renderBoardbar();
    const nav = document.getElementById('panel-nav'); if (nav) nav.innerHTML = navHTML();
    GW.renderSwitches();
    if (GW.Board) GW.Board.render();
    GW.renderClosed();
  };
  GW.renderClosed = function () {
    const bv = document.getElementById('board-view'); if (!bv) return;
    let ov = bv.querySelector('.closed-overlay');
    if (!GW.data.board.closed) { if (ov) ov.remove(); return; }
    if (!ov) { ov = document.createElement('div'); ov.className = 'closed-overlay'; bv.appendChild(ov); }
    ov.innerHTML = `<div class="closed-card" role="alertdialog" aria-label="${t('boardIsClosed')}"><h2>${t('boardIsClosed')}</h2><button class="btn btn-primary" type="button" data-reopen>${t('reopenBoard')}</button><button class="link-btn" type="button" data-delete-board style="color:var(--ds-text-danger)">${t('deleteBoardForever')}</button></div>`;
    ov.querySelector('[data-reopen]').onclick = () => { GW.data.board.closed = false; GW.renderClosed(); };
    ov.querySelector('[data-delete-board]').onclick = () => { location.href = HREF.boardsHome; };
    ov.querySelector('[data-reopen]').focus();
  };

  GW.mountApp = function () {
    document.body.innerHTML = `
      <a class="sr-only" href="#lists">Skip to board</a>
      <div class="app" id="app">
        <header class="topbar" id="topbar"></header>
        <main class="board-view" id="board-view">
          <div class="boardbar" id="boardbar"></div>
          <div class="canvas" id="canvas"><ol class="lists" id="lists" aria-label="Lists"></ol></div>
          <nav class="panel-nav" id="panel-nav" aria-label="Panels"></nav>
        </main>
      </div>
      <div class="flags" id="flags" aria-live="polite"></div>`;
    GW.applyBoardBg();
    GW.rerenderAll();
  };

  /* ───────── search dropdown ───────── */
  function bindSearch() {
    const box = document.getElementById('search'), inp = document.getElementById('search-input');
    if (!box) return;
    let drop = null, active = -1;
    const close = () => { if (drop) { drop.remove(); drop = null; } inp.setAttribute('aria-expanded', 'false'); box.classList.remove('is-open'); };
    const hl = (s, q) => { const i = s.toLowerCase().indexOf(q.toLowerCase()); if (!q || i < 0) return esc(s); return esc(s.slice(0, i)) + '<mark>' + esc(s.slice(i, i + q.length)) + '</mark>' + esc(s.slice(i + q.length)); };
    function render() {
      const q = inp.value.trim();
      if (!drop) { drop = document.createElement('div'); drop.className = 'search-drop'; drop.id = 'search-drop'; drop.setAttribute('role', 'listbox'); box.appendChild(drop); }
      inp.setAttribute('aria-expanded', 'true');
      const all = [];
      GW.data.lists.forEach(l => l.cards.forEach(c => all.push({ c, l })));
      let html = '';
      if (!q) {
        html += `<div class="sec-h">${t('recentBoards')}</div>`;
        html += `<a class="sr" role="option" href="${HREF.board}"><span class="thumb" style="background:var(--board-user-bg, var(--board-bg))"></span><span class="stack"><span class="od-truncate">${esc(GW.data.board.name)}</span><span class="sub">gtmworks</span></span></a>`;
        html += `<div class="sec-h">${t('recentCards')}</div>`;
        all.slice(0, 4).forEach(({ c, l }) => { html += `<a class="sr" role="option" href="${HREF.card}?card=${c.id}">${icon('card')}<span class="stack"><span class="od-truncate" dir="auto">${esc(c.name)}</span><span class="sub">${esc(GW.data.board.name)}: ${esc(l.name)}</span></span></a>`; });
      } else {
        const cards = all.filter(({ c }) => c.name.toLowerCase().includes(q.toLowerCase())).slice(0, 8);
        const boards = GW.data.board.name.toLowerCase().includes(q.toLowerCase());
        if (!cards.length && !boards) html += `<div class="empty">${t('noResults', { x: esc(q) })}</div>`;
        if (cards.length) {
          html += `<div class="sec-h">${t('cards')}</div>`;
          cards.forEach(({ c, l }) => { html += `<a class="sr" role="option" href="${HREF.card}?card=${c.id}">${icon('card')}<span class="stack"><span class="od-truncate" dir="auto">${hl(c.name, q)}</span><span class="sub">${esc(GW.data.board.name)}: ${esc(l.name)}</span></span></a>`; });
        }
        if (boards) html += `<div class="sec-h">${t('boardsH')}</div><a class="sr" role="option" href="${HREF.board}"><span class="thumb"></span><span class="stack"><span>${hl(GW.data.board.name, q)}</span><span class="sub">gtmworks</span></span></a>`;
      }
      html += `<div class="sep"></div><a class="sr" href="${HREF.account}#search">${icon('search')}<span>${t('advancedSearch')}</span></a>`;
      drop.innerHTML = html; active = -1;
    }
    box.addEventListener('click', e => { if (e.target === inp) return; box.classList.add('is-open'); inp.focus(); });
    inp.addEventListener('focus', () => { GW.Pop.close(true); box.classList.add('is-open'); render(); });
    inp.addEventListener('input', render);
    inp.addEventListener('keydown', e => {
      if (!drop) return;
      const opts = [...drop.querySelectorAll('.sr')];
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); active = (active + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length;
        opts.forEach((o, i) => o.classList.toggle('is-active', i === active));
      } else if (e.key === 'Enter' && active >= 0) { opts[active].click(); }
      else if (e.key === 'Escape') { inp.value = ''; close(); inp.blur(); e.stopPropagation(); }
    });
    document.addEventListener('pointerdown', e => { if (drop && !box.contains(e.target)) close(); });
  }

  /* ───────── header popovers ───────── */
  const P = (GW.panels = GW.panels || {});

  P.apps = () => ({
    title: t('switchToH'),
    render: () => `
      <div class="sec-h">gtmworks</div>
      ${GW.mi('board', t('appPlanBoard'), 'data-x="here" aria-current="page"', `<span class="helper">${t('youAreHere')}</span>${icon('check')}`)}
      ${GW.miLink('boards', t('appBoards'), HREF.boardsHome)}
      ${GW.miLink('workspace', t('appWorkspace'), HREF.workspace)}
      ${GW.miLink('bolt', t('appAutomation'), HREF.automation)}
      ${GW.miLink('plug', t('appPowerUps'), HREF.powerUps)}
      ${GW.miLink('user', t('appAccount'), HREF.account)}`,
    bind: (b, ctx) => { b.querySelector('[data-x="here"]').onclick = () => ctx.close(); }
  });

  P.create = () => ({
    title: null,
    render: () => `
      <button type="button" class="mi" data-x="ai" style="align-items:flex-start;padding:6px 12px"><span style="margin-top:2px">${icon('sparkle')}</span><span class="stack"><span>${t('createBoardAI')}</span><span class="sub">${t('createBoardAISub')}</span></span></button>
      <button type="button" class="mi" data-x="board" style="align-items:flex-start;padding:6px 12px"><span style="margin-top:2px">${icon('board')}</span><span class="stack"><span>${t('createBoard')}</span><span class="sub">${t('createBoardSub')}</span></span></button>
      <button type="button" class="mi" data-x="tpl" style="align-items:flex-start;padding:6px 12px"><span style="margin-top:2px">${icon('template')}</span><span class="stack"><span>${t('startTemplate')}</span><span class="sub">${t('startTemplateSub')}</span></span></button>`,
    bind: (b, ctx) => {
      b.querySelector('[data-x="ai"]').onclick = () => ctx.push(P.createAI());
      b.querySelector('[data-x="board"]').onclick = () => ctx.push(P.createBoard());
      b.querySelector('[data-x="tpl"]').onclick = () => ctx.push(P.templates());
    }
  });
  const BG_COLORS = [
    { id: 'blue', css: '#0079BF', top: '#005180' }, { id: 'orange', css: '#D29034', top: '#8D6123' }, { id: 'green', css: '#519839', top: '#366626' },
    { id: 'red', css: '#B04632', top: '#762F22' }, { id: 'purple', css: '#89609E', top: '#5C406A' }, { id: 'pink', css: '#CD5A91', top: '#893C61' },
    { id: 'lime', css: '#4BBF6B', top: '#328048' }, { id: 'sky', css: '#00AECC', top: '#007589' }, { id: 'grey', css: '#838C91', top: '#585E61' }
  ];
  const BG_GRADIENTS = [
    { id: 'g-ocean', css: 'linear-gradient(135deg, #0C66E4 0%, #37B4C3 100%)', top: '#0A4FB0' }, { id: 'g-dusk', css: 'linear-gradient(135deg, #172B4D 0%, #5E4DB2 100%)', top: '#101F38' },
    { id: 'g-sunset', css: 'linear-gradient(135deg, #E774BB 0%, #F87168 100%)', top: '#9C4E7E' }, { id: 'g-forest', css: 'linear-gradient(135deg, #1F845A 0%, #6A9A23 100%)', top: '#165E40' },
    { id: 'g-snow', css: 'linear-gradient(135deg, #E9F2FE 0%, #CFE1FD 100%)', top: '#1868DB' }, { id: 'g-night', css: 'linear-gradient(135deg, #0B1220 0%, #1C2B42 100%)', top: '#0B1220' }
  ];
  const PHOTO_PATTERNS = [
    { id: 'p-dunes', css: 'repeating-linear-gradient(170deg, #C9733B 0 28px, #D98B4E 28px 56px, #B8612E 56px 84px)', top: '#7E4321' },
    { id: 'p-sea', css: 'repeating-radial-gradient(circle at 30% 120%, #1D5C8F 0 18px, #2A77B0 18px 36px, #1A4E7A 36px 54px)', top: '#123A5C' },
    { id: 'p-hills', css: 'repeating-linear-gradient(15deg, #3E7B4F 0 40px, #4F9462 40px 80px, #356B44 80px 120px)', top: '#28553A' },
    { id: 'p-city', css: 'repeating-linear-gradient(90deg, #2B2F3A 0 22px, #3A4050 22px 30px, #262A34 30px 52px)', top: '#1B1E26' }
  ];
  GW.BG = { BG_COLORS, BG_GRADIENTS, PHOTO_PATTERNS };
  const bgSwatch = (o, sel) => `<button type="button" data-bg="${o.id}" style="--sw:${o.css}" aria-pressed="${sel === o.id}" aria-label="${o.id}"></button>`;

  P.createBoard = () => {
    const st = { title: '', bg: 'blue', touched: false };
    return {
      title: t('createBoard'),
      render: () => `
        <div class="pop-pad" style="margin-bottom:8px"><div style="height:120px;border-radius:4px;display:grid;place-items:center;background:${[...BG_COLORS, ...BG_GRADIENTS].find(x => x.id === st.bg).css}"><svg viewBox="0 0 186 101" width="186" height="101" aria-hidden="true"><rect x="0" y="0" width="186" height="101" rx="4" fill="#FFFFFF33"/><rect x="12" y="12" width="48" height="60" rx="3" fill="#FFFFFFCC"/><rect x="69" y="12" width="48" height="44" rx="3" fill="#FFFFFFCC"/><rect x="126" y="12" width="48" height="72" rx="3" fill="#FFFFFFCC"/></svg></div></div>
        <div class="field"><span class="field-label">${t('background')}</span><div class="od-row" style="--od-gap:8px;flex-wrap:wrap">${[...BG_COLORS.slice(0, 5), ...BG_GRADIENTS.slice(0, 4)].map(o => `<button type="button" data-bg="${o.id}" class="swatch" style="--sw:${o.css};width:40px;height:32px" aria-pressed="${st.bg === o.id}" aria-label="${o.id}"></button>`).join('')}</div></div>
        <div class="field"><label for="cb-title">${t('boardTitle')} <span style="color:var(--ds-text-danger)">*</span></label><input id="cb-title" class="input${st.touched && !st.title ? ' is-invalid' : ''}" value="${esc(st.title)}" data-autofocus aria-describedby="cb-err" aria-required="true">
        ${st.touched && !st.title ? `<span class="field-error" id="cb-err">${icon('warn', 12)}${t('boardTitleReqPlain')}</span>` : ''}</div>
        <div class="field"><label for="cb-ws">${t('workspace')}</label><select id="cb-ws" class="select"><option>gtmworks</option></select></div>
        <div class="field"><label for="cb-vis">${t('visibility')}</label><select id="cb-vis" class="select"><option>${t('visWorkspace')}</option><option>${t('visPrivate')}</option><option>${t('visPublic')}</option></select></div>
        <div class="pop-pad"><button type="button" class="btn btn-primary btn-block" data-x="go" ${st.title.trim() ? '' : 'disabled'}>${t('create')}</button></div>`,
      bind: (b, ctx) => {
        const inp = b.querySelector('#cb-title');
        inp.addEventListener('input', () => { st.title = inp.value; b.querySelector('[data-x="go"]').disabled = !st.title.trim(); if (st.title.trim()) { inp.classList.remove('is-invalid'); const er = b.querySelector('#cb-err'); if (er) er.remove(); } });
        inp.addEventListener('blur', () => { if (!st.touched && !inp.value.trim()) { st.touched = true; ctx.rerender(); } });
        inp.addEventListener('keydown', e => { if (e.key === 'Enter' && st.title.trim()) b.querySelector('[data-x="go"]').click(); });
        b.querySelectorAll('[data-bg]').forEach(x => x.onclick = () => { st.bg = x.dataset.bg; ctx.rerender(); });
        b.querySelector('[data-x="go"]').onclick = () => { ctx.close(); GW.flag(t('boardCreated', { x: st.title.trim() })); };
      }
    };
  };
  P.createAI = () => {
    const st = { text: '' };
    return {
      title: t('createBoardAI'),
      render: () => `<div class="field"><label for="ai-text">${t('describeIdea')}</label><textarea id="ai-text" class="textarea" data-autofocus placeholder="${t('describeIdeaPh')}">${esc(st.text)}</textarea></div>
        <div class="pop-pad"><button type="button" class="btn btn-primary btn-block" data-x="go" ${st.text.trim() ? '' : 'disabled'}>${icon('sparkle')}${t('generateBoard')}</button></div>`,
      bind: (b, ctx) => {
        const ta = b.querySelector('textarea');
        ta.addEventListener('input', () => { st.text = ta.value; b.querySelector('[data-x="go"]').disabled = !st.text.trim(); });
        b.querySelector('[data-x="go"]').onclick = () => { ctx.close(); GW.flag(t('boardDrafting')); };
      }
    };
  };
  P.templates = () => {
    const st = { cat: 'tplMarketing' };
    const tpls = ['tplContent', 'tplLaunch', 'tplWeekly'];
    const tones = ['#0079BF', '#89609E', '#519839'];
    return {
      title: t('startTemplate'),
      render: () => `
        <div class="sec-h">${t('tplCategories')}</div>
        <div class="od-cluster pop-pad" style="--od-gap:6px;margin-bottom:8px">${['tplBusiness', 'tplDesign', 'tplEducation', 'tplMarketing', 'tplPM', 'tplRemote'].map(c => `<button type="button" class="btn${st.cat === c ? ' btn-primary' : ''}" data-cat="${c}" aria-pressed="${st.cat === c}" style="height:28px;padding:4px 10px">${t(c)}</button>`).join('')}</div>
        ${tpls.map((k, i) => `<button type="button" class="mi" data-tpl="${k}"><span style="width:40px;height:32px;border-radius:4px;background:${tones[i]};flex:none"></span><span class="od-fill">${t(k)}</span></button>`).join('')}
        <div class="sep"></div>${GW.miLink('external', t('tplSeeAll'), HREF.boardsHome + '#templates')}`,
      bind: (b, ctx) => {
        b.querySelectorAll('[data-cat]').forEach(x => x.onclick = () => { st.cat = x.dataset.cat; ctx.rerender(); });
        b.querySelectorAll('[data-tpl]').forEach(x => x.onclick = () => { ctx.close(); GW.flag(t('boardCreated', { x: t(x.dataset.tpl) })); });
      }
    };
  };

  P.news = () => ({
    title: t('whatsNew'), width: 360,
    render: () => [1, 2].map(i => `<div class="tip"><div class="art">${I.sticker(i === 1 ? 'calendar' : 'pen')}</div><p><strong>${t('newsTitle' + i)}</strong><br><span class="helper" style="font-size:14px;line-height:20px">${t('newsBody' + i)}</span></p></div>`).join('')
  });

  P.notifs = () => {
    const st = { onlyUnread: false };
    return {
      title: t('notifications'), width: 432,
      render: () => {
        const list = GW.data.notifications.filter(n => !st.onlyUnread || !n.read);
        const groups = {};
        list.forEach(n => { (groups[n.card] = groups[n.card] || []).push(n); });
        let html = `<div class="notif-head"><span class="grow"></span><label><span>${t('onlyUnread')}</span><input type="checkbox" class="toggle" data-x="unread" ${st.onlyUnread ? 'checked' : ''}></label><button class="ibtn" type="button" data-x="more" aria-label="${t('notifSettings')}" aria-haspopup="menu">${icon('more')}</button></div>`;
        if (!list.length) html += `<div class="empty">${icon('bell', 24)}<p>${t('noUnread')}</p></div>`;
        Object.keys(groups).forEach(cid => {
          const card = GW.Board ? GW.Board.findCard(cid) : null;
          const name = card ? card.card.name : cid;
          const where = card ? `${GW.data.board.name}: ${card.list.name}` : GW.data.board.name;
          html += `<div class="nf-group"><a class="nf-card" href="${HREF.card}?card=${cid}"><span dir="auto">${esc(name)}</span><span class="where od-truncate">${esc(where)}</span></a>`;
          groups[cid].forEach(n => {
            const m = GW.member(n.who);
            html += `<button type="button" class="nf${n.read ? ' is-read' : ''}" data-nf="${n.id}">${GW.avatar(m, 32)}<span class="msg"><strong>${esc(m.name)}</strong> ${t(n.what)} <span dir="auto">${esc(name)}</span>${n.comment ? `<span class="act" style="padding:0"><span class="bubble" style="display:block" dir="auto">${esc(t(n.comment))}</span></span>` : ''}<span class="when">${t(n.when)}</span></span><span class="dot" aria-label="${n.read ? '' : 'unread'}"></span></button>`;
          });
          html += `</div>`;
        });
        return html;
      },
      bind: (b, ctx) => {
        b.querySelector('[data-x="unread"]').onchange = e => { st.onlyUnread = e.target.checked; ctx.rerender(); };
        b.querySelector('[data-x="more"]').onclick = () => ctx.push({
          title: t('notifications'),
          render: () => GW.mi('check', t('markAllRead'), 'data-y="all"') + GW.miLink('gear', t('notifSettings'), HREF.account + '#settings'),
          bind: (bb, c2) => { bb.querySelector('[data-y="all"]').onclick = () => { GW.data.notifications.forEach(n => n.read = true); GW.renderTopbar(); c2.back(); }; }
        });
        b.querySelectorAll('[data-nf]').forEach(x => x.onclick = () => {
          const n = GW.data.notifications.find(z => z.id === x.dataset.nf); n.read = !n.read;
          GW.renderTopbar(); const a = document.querySelector('[data-act="notifs"]'); if (GW.Pop.cur) { GW.Pop.cur.anchor = a; a.setAttribute('aria-expanded', 'true'); }
          ctx.rerender();
        });
      }
    };
  };

  P.info = () => {
    let tip = 1;
    return {
      title: t('information'), width: 360,
      render: () => `<div class="tip"><div class="art">${I.sticker(['', 'target', 'chart', 'rocket'][tip])}</div><p>${t('tip' + tip)}</p></div>
        <div class="pop-pad"><button type="button" class="link-btn" data-x="tip">${t('newTip')}</button></div><div class="sep"></div>
        ${GW.miLink('keyboard', t('kbShortcuts'), HREF.account + '#shortcuts')}${GW.miLink('template', t('templatesLink'), HREF.boardsHome + '#templates')}
        <div class="footer-links"><a href="${HREF.account}#help">${t('helpLink')}</a><a href="${HREF.account}#privacy">${t('privacyLink')}</a><a href="${HREF.account}">${t('more')}</a></div>`,
      bind: (b, ctx) => { b.querySelector('[data-x="tip"]').onclick = () => { tip = tip % 3 + 1; ctx.rerender(); }; }
    };
  };

  P.account = () => ({
    title: null,
    render: () => {
      const me = GW.member('g');
      return `<div class="sec-h" style="padding-top:0">${t('accountH')}</div>
        <div class="od-row pop-pad" style="--od-gap:8px;padding-top:4px;padding-bottom:8px">${GW.avatar(me, 40)}<span class="od-field"><span>${esc(me.name)}</span><span class="helper">@${esc(me.user)}</span></span></div>
        ${GW.miLink('', t('switchAccounts'), HREF.account + '#switch')}${GW.miLink('', t('manageAccount'), HREF.account + '#manage', icon('external'))}
        <div class="sep"></div><div class="sec-h">gtmworks</div>
        ${GW.miLink('', t('profileVis'), HREF.account + '#profile')}${GW.miLink('', t('activity'), HREF.account + '#activity')}${GW.miLink('', t('cards'), HREF.account + '#cards')}${GW.miLink('', t('settings'), HREF.account + '#settings')}
        ${GW.mi('', t('theme'), 'data-x="theme"', chevFwd())}
        <div class="sep"></div>${GW.miLink('people', t('createWorkspace'), HREF.workspace + '#create')}
        <div class="sep"></div>${GW.miLink('', t('help'), HREF.account + '#help')}${GW.miLink('', t('shortcuts'), HREF.account + '#shortcuts')}
        <div class="sep"></div>${GW.mi('', t('logout'), 'data-x="logout"')}`;
    },
    bind: (b, ctx) => {
      b.querySelector('[data-x="theme"]').onclick = () => ctx.push(P.theme());
      b.querySelector('[data-x="logout"]').onclick = () => { ctx.close(); GW.flag(t('loggedOut')); };
    }
  });
  P.theme = () => ({
    title: t('theme'),
    render: () => ['light', 'dark', 'system'].map(k => `<label class="check"><input type="radio" name="theme" value="${k}" ${GW.prefs.theme === k ? 'checked' : ''}><span class="od-row" style="--od-gap:8px">${icon(k === 'light' ? 'sun' : k === 'dark' ? 'moon' : 'gear')}${t({ light: 'themeLight', dark: 'themeDark', system: 'themeSystem' }[k])}</span></label>`).join(''),
    bind: (b) => b.querySelectorAll('input').forEach(i => i.onchange = () => GW.setPref('theme', i.value))
  });

  /* ───────── board-header popovers ───────── */
  P.views = () => ({
    title: t('views'),
    render: () => `
      <button type="button" class="mi is-selected" data-x="board" aria-current="true">${icon('board')}<span class="od-fill">${t('viewBoard')}</span><span class="end">${icon('check')}</span></button>
      ${GW.miLink('desc', t('viewTable'), HREF.views.table)}${GW.miLink('calendar', t('viewCalendar'), HREF.views.calendar)}${GW.miLink('activity', t('viewTimeline'), HREF.views.timeline)}
      ${GW.miLink('chart', t('viewDashboard'), HREF.views.dashboard)}${GW.miLink('globe', t('viewMap'), HREF.views.map)}
      <div class="sep"></div><div class="sec-h">${t('workspaceViews')}</div>
      ${GW.miLink('desc', t('viewTable'), HREF.workspace + '#table')}${GW.miLink('calendar', t('viewCalendar'), HREF.workspace + '#calendar')}`,
    bind: (b, ctx) => { b.querySelector('[data-x="board"]').onclick = () => ctx.close(); }
  });

  P.member = (id) => ({
    title: null,
    render: () => {
      const m = GW.member(id);
      return `<div class="od-row pop-pad" style="--od-gap:12px;padding-bottom:12px">${GW.avatar(m, 40)}<span class="od-field"><strong>${esc(m.name)}</strong><span class="helper">@${esc(m.user)}${m.role === 'admin' ? ' · ' + t('admin') : ''}</span></span></div>
        ${GW.miLink('user', t('viewProfile'), HREF.account + '#profile')}${m.me ? '' : GW.mi('close', t('removeFromBoard'), 'data-x="rm"')}`;
    },
    bind: (b, ctx) => {
      const r = b.querySelector('[data-x="rm"]');
      if (r) r.onclick = () => { GW.data.boardMembers = GW.data.boardMembers.filter(x => x !== id); ctx.close(); GW.renderBoardbar(); };
    }
  });
  P.membersAll = () => ({
    title: t('boardMembers'),
    render: () => `<div class="od-cluster pop-pad" style="--od-gap:6px;padding-bottom:8px">${GW.data.boardMembers.map(id => `<button type="button" data-m="${id}" aria-label="${esc(GW.member(id).name)}" style="border-radius:50%">${GW.avatar(GW.member(id), 32)}</button>`).join('')}</div>`,
    bind: (b, ctx) => b.querySelectorAll('[data-m]').forEach(x => x.onclick = () => ctx.push(P.member(x.dataset.m)))
  });

  P.visibility = () => ({
    title: t('changeVis'), width: 384,
    render: () => [['private', 'lock', 'visPrivate', 'visPrivateSub', 'var(--ds-icon-danger)'], ['workspace', 'people', 'visWorkspace', 'visWorkspaceSub', ''], ['org', 'building', 'visOrg', 'visOrgSub', ''], ['public', 'globe', 'visPublic', 'visPublicSub', 'var(--ds-icon-success)']]
      .map(([k, ic, n, s, col]) => `<button type="button" class="mi" data-vis="${k}" ${k === 'org' ? 'aria-disabled="true"' : ''} style="align-items:flex-start;padding:8px 12px" aria-pressed="${GW.data.board.visibility === k}"><span style="${col && k !== 'org' ? 'color:' + col : ''}">${icon(ic)}</span><span class="stack"><span>${t(n)}</span><span class="sub">${t(s)}</span></span>${GW.data.board.visibility === k ? `<span class="end">${icon('check')}</span>` : ''}</button>`).join(''),
    bind: (b, ctx) => b.querySelectorAll('[data-vis]').forEach(x => x.onclick = () => {
      if (x.dataset.vis === 'org') return;
      GW.data.board.visibility = x.dataset.vis; GW.renderBoardbar(); ctx.close();
    })
  });

  /* ───────── share dialog ───────── */
  GW.openShare = function (returnFocus) {
    const st = { tab: 'members', link: false, invite: '', err: false };
    function html() {
      const me = GW.member('g');
      const rows = GW.data.boardMembers.map(id => {
        const m = GW.member(id);
        return `<div class="member-row">${GW.avatar(m, 32)}<span class="who"><span>${esc(m.name)}${m.me ? ' ' + t('you') : ''}</span><span class="sub">@${esc(m.user)} • ${m.role === 'admin' ? t('wsAdmin') : t('wsMember')}</span></span>
          <select class="select" aria-label="${esc(m.name)}"><option ${m.role === 'admin' ? 'selected' : ''}>${t('roleAdmin')}</option><option ${m.role !== 'admin' ? 'selected' : ''}>${t('roleMember')}</option><option>${t('roleObserver')}</option>${m.me ? `<option>${t('leaveBoard')}</option>` : `<option>${t('removeFromBoard')}</option>`}</select></div>`;
      }).join('');
      return `<div class="dialog-h"><h2>${t('shareBoard')}</h2><button class="ibtn" type="button" data-x="close" aria-label="${t('close')}">${icon('close')}</button></div>
        <div class="share-row"><input class="input${st.err ? ' is-invalid' : ''}" data-x="invite" data-autofocus placeholder="${t('emailOrName')}" aria-label="${t('emailOrName')}" value="${esc(st.invite)}"><select class="select" aria-label="${t('roleMember')}"><option>${t('roleMember')}</option><option>${t('roleAdmin')}</option><option>${t('roleObserver')}</option></select><button class="btn btn-primary" type="button" data-x="send">${t('share')}</button></div>
        ${st.err ? `<p class="field-error" style="margin-top:4px">${icon('warn', 12)}${t('enterEmail')}</p>` : ''}
        <div class="share-link"><span class="ico">${icon('link')}</span><span class="od-field"><p>${t('shareWithLink')}</p>${st.link
          ? `<span class="od-row" style="--od-gap:8px"><span class="helper">${t('linkJoinAs')}</span><button type="button" class="link-btn" data-x="copy">${t('copyLink')}</button><button type="button" class="link-btn" data-x="dellink">${t('deleteLink')}</button></span>`
          : `<button type="button" class="link-btn" data-x="link">${t('createLink')}</button>`}</span></div>
        <div class="tabs" role="tablist" style="padding:0;margin-bottom:0"><button class="tab" type="button" role="tab" data-tab="members" aria-selected="${st.tab === 'members'}">${t('boardMembers')}<span class="count-pill">${GW.data.boardMembers.length}</span></button><button class="tab" type="button" role="tab" data-tab="requests" aria-selected="${st.tab === 'requests'}">${t('joinRequests')}</button></div>
        <div role="tabpanel">${st.tab === 'members' ? rows : `<p class="helper" style="padding-top:16px;font-size:14px">${t('noJoinRequests')}</p>`}</div>`;
    }
    function bind(d) {
      d.innerHTML = html();
      d.querySelector('[data-x="close"]').onclick = () => GW.dialog.close();
      const inp = d.querySelector('[data-x="invite"]');
      inp.oninput = () => { st.invite = inp.value; };
      const send = () => {
        if (!st.invite.trim()) { st.err = true; bind(d); d.querySelector('[data-x="invite"]').focus(); return; }
        const who = st.invite.trim(); st.invite = ''; st.err = false; bind(d); GW.flag(t('invited', { x: who }));
      };
      d.querySelector('[data-x="send"]').onclick = send;
      inp.onkeydown = e => { if (e.key === 'Enter') send(); };
      const l = d.querySelector('[data-x="link"]'); if (l) l.onclick = () => { st.link = true; bind(d); };
      const c = d.querySelector('[data-x="copy"]'); if (c) c.onclick = () => { GW.copyText(location.href); GW.flag(t('linkCopied')); };
      const dl = d.querySelector('[data-x="dellink"]'); if (dl) dl.onclick = () => { st.link = false; bind(d); };
      d.querySelectorAll('[data-tab]').forEach(x => x.onclick = () => { st.tab = x.dataset.tab; bind(d); d.querySelector(`[data-tab="${st.tab}"]`).focus(); });
    }
    GW.dialog.open('', bind, t('shareBoard'), returnFocus);
  };

  /* ───────── board menu (354 wide) and every sub-panel ───────── */
  P.boardMenu = () => ({
    title: t('menu'), width: 354,
    render: () => {
      const b = GW.data.board;
      const face = GW.data.boardMembers.slice(0, 5).map(id => GW.avatar(GW.member(id), 28)).join('');
      const more = GW.data.boardMembers.length - 5;
      return `<div class="bm">
        <button type="button" class="mi" data-x="share">${icon('userPlus')}<span class="od-fill">${t('share')}</span><span class="end facepile" style="margin:0">${face}${more > 0 ? `<span style="font-size:12px;margin-inline-start:4px">+${more}</span>` : ''}</span></button>
        <div class="sep"></div>
        <button type="button" class="mi" data-x="about" style="align-items:flex-start">${icon('info')}<span class="stack"><span class="t">${t('aboutBoard')}</span><span class="sub">${b.description ? esc(b.description.slice(0, 40)) + (b.description.length > 40 ? '…' : '') : t('aboutSub')}</span></span></button>
        ${GW.mi(visIcon(), t('visRow', { x: visName() }), 'data-x="vis"')}
        ${GW.mi('share', t('printExport'), 'data-x="print"')}
        ${GW.mi(b.starred ? 'starFill' : 'star', b.starred ? t('unstar') : t('star'), 'data-x="star"')}
        <div class="sep"></div>
        ${GW.mi('gear', t('settings'), 'data-x="settings"')}
        <button type="button" class="mi" data-x="bg"><span style="width:20px;height:20px;border-radius:4px;margin:-2px;flex:none;background:var(--board-user-bg, var(--board-bg))"></span><span class="od-fill">${t('changeBg')}</span></button>
        ${GW.mi('textField', t('customFields'), 'data-x="cf"')}
        <div class="sep"></div>
        ${GW.miLink('bolt', t('automation'), HREF.automation)}
        ${GW.miLink('plug', t('powerUps'), HREF.powerUps, `<span class="count-pill" style="border-radius:9999px;min-width:24px;height:20px">0</span>`)}
        ${GW.mi('tag', t('labels'), 'data-x="labels"')}
        ${GW.mi('sticker', t('stickers'), 'data-x="stickers"')}
        ${GW.mi('template', t('makeTemplate'), 'data-x="tpl"')}
        <div class="sep"></div>
        ${GW.mi('activity', t('activity'), 'data-x="activity"')}
        ${GW.mi('archive', t('archivedItems'), 'data-x="archived"')}
        <div class="sep"></div>
        ${GW.mi('eye', t('watch'), 'data-x="watch"', b.watching ? icon('check') : '')}
        ${GW.mi('copy', t('copyBoard'), 'data-x="copy"')}
        ${GW.mi('mail', t('emailToBoard'), 'data-x="email"')}
        ${GW.mi('close', t('closeBoard'), 'data-x="close"')}
        <div class="sep"></div>
        ${GW.mi('flag', t('reportAbuse'), 'data-x="report"')}
      </div>`;
    },
    bind: (b, ctx) => {
      const on = (k, fn) => { const x = b.querySelector(`[data-x="${k}"]`); if (x) x.onclick = fn; };
      on('share', () => { const a = ctx.anchor; ctx.close(); GW.openShare(a); });
      on('about', () => ctx.push(P.about()));
      on('vis', () => ctx.push(Object.assign(P.visibility(), { width: 354 })));
      on('print', () => ctx.push(P.print()));
      on('star', () => { GW.data.board.starred = !GW.data.board.starred; GW.renderBoardbar(); restoreAnchor(ctx, 'board-menu'); ctx.rerender(); });
      on('settings', () => ctx.push(P.settings()));
      on('bg', () => ctx.push(P.background()));
      on('cf', () => ctx.push(P.customFields()));
      on('labels', () => ctx.push(P.labelsManage()));
      on('stickers', () => ctx.push(P.stickers()));
      on('tpl', () => ctx.push(P.makeTemplate()));
      on('activity', () => ctx.push(P.activity()));
      on('archived', () => ctx.push(P.archived()));
      on('watch', () => { GW.data.board.watching = !GW.data.board.watching; GW.renderBoardbar(); restoreAnchor(ctx, 'board-menu'); ctx.rerender(); });
      on('copy', () => ctx.push(P.copyBoard()));
      on('email', () => ctx.push(P.emailToBoard()));
      on('close', () => ctx.push(P.closeBoard()));
      on('report', () => ctx.push(P.report()));
    }
  });
  function restoreAnchor(ctx, act) {
    const a = document.querySelector(`[data-act="${act}"]`);
    if (a && GW.Pop.cur) { GW.Pop.cur.anchor = a; a.setAttribute('aria-expanded', 'true'); }
  }
  GW.restoreAnchor = restoreAnchor;

  P.about = () => {
    const st = { editing: false };
    return {
      title: t('aboutBoard'), width: 354,
      render: () => {
        const b = GW.data.board; const admins = GW.data.boardMembers.map(GW.member).filter(m => m.role === 'admin');
        return `<div class="pop-pad"><div class="od-row" style="--od-gap:8px;margin-bottom:8px">${icon('user')}<strong>${t('boardAdmins')}</strong></div>
          ${admins.map(m => `<div class="od-row" style="--od-gap:12px;margin-bottom:8px">${GW.avatar(m, 40)}<span class="od-field"><strong>${esc(m.name)}</strong><span class="helper">@${esc(m.user)}</span>${m.me ? `<a class="link-btn" style="font-size:12px" href="${HREF.account}#profile">${t('editProfile')}</a>` : ''}</span></div>`).join('')}
          <div class="od-row" style="--od-gap:8px;margin:16px 0 8px">${icon('desc')}<strong class="od-fill">${t('description')}</strong>${b.description && !st.editing ? `<button class="btn" type="button" data-x="edit">${t('edit')}</button>` : ''}</div>
          ${st.editing || !b.description
            ? `<textarea class="textarea" id="about-desc" ${st.editing ? 'data-autofocus' : ''} placeholder="${t('descPh')}" aria-label="${t('description')}" style="min-height:108px">${esc(b.description)}</textarea>${st.editing ? `<div class="od-row" style="margin-top:8px"><button class="btn btn-primary" type="button" data-x="save">${t('save')}</button><button class="btn btn-subtle" type="button" data-x="cancel">${t('cancel')}</button></div>` : ''}`
            : `<p dir="auto" style="white-space:pre-wrap">${esc(b.description)}</p>`}</div>`;
      },
      bind: (b, ctx) => {
        const ta = b.querySelector('#about-desc');
        if (ta && !st.editing) ta.onfocus = () => { st.editing = true; ctx.rerender(); b.ownerDocument.getElementById('about-desc').focus(); };
        const e = b.querySelector('[data-x="edit"]'); if (e) e.onclick = () => { st.editing = true; ctx.rerender(); };
        const s = b.querySelector('[data-x="save"]'); if (s) s.onclick = () => { GW.data.board.description = b.querySelector('#about-desc').value.trim(); st.editing = false; ctx.rerender(); };
        const c = b.querySelector('[data-x="cancel"]'); if (c) c.onclick = () => { st.editing = false; ctx.rerender(); };
      }
    };
  };

  P.print = () => ({
    title: t('printExport'), width: 304,
    render: () => `<div class="field"><label for="board-link">${t('linkToBoard')}</label><input id="board-link" class="input" readonly value="https://gtmworks.app/b/RsMkPipe" data-autofocus></div>
      <p class="pop-note od-row" style="--od-gap:6px;align-items:flex-start">${icon('people')}<span>${t('visNote')}</span></p><div class="sep"></div>
      ${GW.mi('printer', t('print'), 'data-x="print"')}${GW.mi('download', t('exportCsv'), 'data-x="csv"')}${GW.mi('download', t('exportJson'), 'data-x="json"')}${GW.mi('qr', t('showQr'), 'data-x="qr"')}`,
    bind: (b, ctx) => {
      b.querySelector('[data-x="print"]').onclick = () => { ctx.close(); window.print(); };
      b.querySelector('[data-x="csv"]').onclick = () => { GW.flag(t('exported', { x: 'rs-marketing-pipeline.csv' })); };
      b.querySelector('[data-x="json"]').onclick = () => { GW.flag(t('exported', { x: 'rs-marketing-pipeline.json' })); };
      b.querySelector('[data-x="qr"]').onclick = () => ctx.push(P.qr());
    }
  });
  P.qr = () => ({
    title: t('qrCode'),
    render: () => {
      /* a drawn stand-in for the board's QR code (deterministic pattern, not a scannable code) */
      let cells = ''; let seed = 7;
      const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
      const finder = (x, y) => `<rect x="${x}" y="${y}" width="7" height="7" fill="#000"/><rect x="${x + 1}" y="${y + 1}" width="5" height="5" fill="#fff"/><rect x="${x + 2}" y="${y + 2}" width="3" height="3" fill="#000"/>`;
      for (let y = 0; y < 25; y++) for (let x = 0; x < 25; x++) {
        if ((x < 8 && y < 8) || (x > 16 && y < 8) || (x < 8 && y > 16)) continue;
        if (rnd() > 0.52) cells += `<rect x="${x}" y="${y}" width="1" height="1" fill="#000"/>`;
      }
      return `<div class="qr"><svg viewBox="0 0 25 25" shape-rendering="crispEdges" role="img" aria-label="${t('qrCode')}">${cells}${finder(0, 0)}${finder(18, 0)}${finder(0, 18)}</svg></div><p class="pop-note" style="text-align:center">${t('qrNote')}</p><div class="pop-pad"><button class="btn btn-block" type="button" data-x="dl">${icon('download')}${t('download')}</button></div>`;
    },
    bind: (b) => { b.querySelector('[data-x="dl"]').onclick = () => GW.flag(t('exported', { x: 'board-qr.png' })); }
  });

  P.settings = () => ({
    title: t('settings'), width: 354,
    render: () => {
      const s = GW.data.board.settings;
      const optName = { disabled: 'optDisabled', observers: 'optObservers', members: 'optMembers', workspace: 'optWsMembers', anyone: 'optAnyone', admins: 'optAdmins' };
      const row = (key, label, sub, checked) => `<button type="button" class="mi" data-x="${key}" style="align-items:flex-start;padding:8px 12px;border-radius:6px"><span class="stack"><span>${label}${checked === true ? ' ' + icon('check', 14) : ''}</span>${sub ? `<span class="sub">${sub}</span>` : ''}</span></button>`;
      return `<div class="bm">
        <div class="sec-h" style="font-size:14px;color:var(--ds-text);padding-top:4px">${t('workspace')}</div>${row('ws', 'gtmworks', '')}
        <div class="sec-h" style="font-size:14px;color:var(--ds-text)">${t('permissions')}</div>
        ${row('comment', t('commenting'), t(optName[s.comment]))}${row('addrm', t('addRemove'), t(optName[s.addRemove]))}${row('wsedit', t('wsEditing'), t('wsEditingSub'), s.wsEditing)}
        <div class="sec-h" style="font-size:14px;color:var(--ds-text)">${t('completeStatus')}</div>${row('complete', t('showComplete'), '', s.showComplete)}
        <div class="sec-h" style="font-size:14px;color:var(--ds-text)">${t('covers')}</div>${row('covers', t('coversEnabled'), t('coversSub'), s.covers)}
        <div class="sec-h" style="font-size:14px;color:var(--ds-text)">${t('collections')}</div><p class="pop-note">${t('collectionsSub')}</p>
        <div class="pop-pad"><button class="btn btn-block" type="button" data-x="coll">${icon('collection')}${t('addToCollection')}</button></div></div>`;
    },
    bind: (b, ctx) => {
      const s = GW.data.board.settings;
      const choose = (key, title, opts) => ctx.push({
        title, width: 354,
        render: () => opts.map(o => `<label class="check"><input type="radio" name="${key}" value="${o}" ${s[key] === o ? 'checked' : ''}><span>${t({ disabled: 'optDisabled', observers: 'optObservers', members: 'optMembers', workspace: 'optWsMembers', anyone: 'optAnyone', admins: 'optAdmins' }[o])}</span></label>`).join(''),
        bind: (bb, c2) => bb.querySelectorAll('input').forEach(i => i.onchange = () => { s[key] = i.value; c2.back(); })
      });
      b.querySelector('[data-x="ws"]').onclick = () => ctx.push({ title: t('workspace'), render: () => `<label class="check"><input type="radio" checked><span>gtmworks</span></label>` });
      b.querySelector('[data-x="comment"]').onclick = () => choose('comment', t('commenting'), ['disabled', 'observers', 'members', 'workspace', 'anyone']);
      b.querySelector('[data-x="addrm"]').onclick = () => choose('addRemove', t('addRemove'), ['admins', 'members']);
      b.querySelector('[data-x="wsedit"]').onclick = () => { s.wsEditing = !s.wsEditing; ctx.rerender(); };
      b.querySelector('[data-x="complete"]').onclick = () => { s.showComplete = !s.showComplete; ctx.rerender(); GW.Board && GW.Board.render(); };
      b.querySelector('[data-x="covers"]').onclick = () => { s.covers = !s.covers; ctx.rerender(); GW.Board && GW.Board.render(); };
      b.querySelector('[data-x="coll"]').onclick = () => GW.flag(t('collections') + ': ' + t('addToCollection'));
    }
  });

  P.background = () => ({
    title: t('changeBg'), width: 354,
    render: () => `<div class="bg-tiles">
        <button type="button" class="bg-tile" data-x="photos"><span class="pic" style="background:${PHOTO_PATTERNS[0].css}"></span><span>${t('photos')}</span></button>
        <button type="button" class="bg-tile" data-x="colors"><span class="pic" style="background:${BG_GRADIENTS[1].css};display:grid;align-content:center;gap:8px;padding:0 16px"><span style="height:20px;border-radius:4px;background:#C97CF4"></span><span style="height:20px;border-radius:4px;background:#F87168"></span></span><span>${t('colors')}</span></button></div>
      <div class="sep"></div><div class="sec-h" style="font-size:14px;color:var(--ds-text)">${t('custom')}</div>
      <div class="pop-pad"><label class="upload-tile" style="cursor:pointer">${icon('plus', 24)}<span class="sr-only">${t('uploadBg')}</span><input type="file" accept="image/*" data-x="upload" class="sr-only"></label></div>`,
    bind: (b, ctx) => {
      b.querySelector('[data-x="photos"]').onclick = () => ctx.push(P.bgList(t('photos'), PHOTO_PATTERNS, t('photosNote')));
      b.querySelector('[data-x="colors"]').onclick = () => ctx.push(P.bgList(t('colors'), [...BG_GRADIENTS, ...BG_COLORS]));
      b.querySelector('[data-x="upload"]').onchange = e => {
        const f = e.target.files && e.target.files[0]; if (!f) return;
        const url = URL.createObjectURL(f);
        GW.data.board.bg = { id: 'upload', css: `center / cover no-repeat url("${url}")`, top: '#1F1F21' }; GW.applyBoardBg();
      };
    }
  });
  P.bgList = (title, items, note) => ({
    title, width: 354,
    render: () => `${note ? `<p class="pop-note small">${note}</p>` : ''}<div class="bg-grid">${items.map(o => bgSwatch(o, GW.data.board.bg ? GW.data.board.bg.id : 'blue')).join('')}</div>`,
    bind: (b, ctx) => b.querySelectorAll('[data-bg]').forEach(x => x.onclick = () => {
      const o = items.find(i => i.id === x.dataset.bg);
      GW.data.board.bg = o.id === 'blue' ? null : o; GW.applyBoardBg(); ctx.rerender();
    })
  });

  P.customFields = () => ({
    title: t('customFields'), width: 354,
    render: () => {
      const ic = { dropdown: 'dropdown', date: 'calendar', text: 'textField', number: 'hash', checkbox: 'checkboxField' };
      const fields = GW.data.customFields;
      const sugg = [['cfPriority', 'priority'], ['cfStatus', 'flag'], ['cfRisk', 'flag'], ['cfEffort', 'priority']].filter(([k]) => !fields.some(f => f.key === k));
      return `<p class="pop-note">${t('cfIntro')}</p>
        ${fields.map((f, i) => `<div class="cf-row"><span class="handle" aria-hidden="true">${icon('grip')}</span><button type="button" class="pill" data-f="${i}">${icon(ic[f.type])}<span class="od-truncate">${esc(f.key ? t(f.key) : f.name)}</span><span class="end">${chevFwd()}</span></button></div>`).join('')}
        ${sugg.length ? `<div class="sec-h">${t('suggestedFields').toUpperCase()}</div>` : ''}
        ${sugg.map(([k, ico]) => `<div class="cf-row"><span class="pill" style="cursor:default">${icon(ico)}${t(k)}</span><button class="btn btn-outline" type="button" data-add="${k}">${t('add')}</button></div>`).join('')}
        <div class="pop-pad" style="margin-top:4px"><button class="btn btn-outline btn-block" type="button" data-x="new">${icon('plus')}${t('newField')}</button></div>`;
    },
    bind: (b, ctx) => {
      b.querySelectorAll('[data-add]').forEach(x => x.onclick = () => { GW.data.customFields.push({ key: x.dataset.add, type: 'dropdown', front: true }); ctx.rerender(); });
      b.querySelector('[data-x="new"]').onclick = () => ctx.push(P.cfEdit(null));
      b.querySelectorAll('[data-f]').forEach(x => x.onclick = () => ctx.push(P.cfEdit(+x.dataset.f)));
    }
  });
  P.cfEdit = (idx) => {
    const f = idx == null ? { name: '', type: 'text', front: true } : Object.assign({}, GW.data.customFields[idx]);
    return {
      title: idx == null ? t('newField') : (f.key ? t(f.key) : f.name), width: 354,
      render: () => `<div class="field"><label for="cf-type">${t('type')}</label><select id="cf-type" class="select" ${idx != null ? 'disabled' : ''}>${['checkbox', 'date', 'dropdown', 'number', 'text'].map(k => `<option value="${k}" ${f.type === k ? 'selected' : ''}>${t('cf' + k[0].toUpperCase() + k.slice(1))}</option>`).join('')}</select></div>
        <div class="field"><label for="cf-name">${t('title')}</label><input id="cf-name" class="input" data-autofocus value="${esc(f.key ? t(f.key) : f.name)}"></div>
        <label class="check"><input type="checkbox" id="cf-front" ${f.front ? 'checked' : ''}><span>${t('showOnFront')}</span></label>
        <div class="actions" style="justify-content:space-between"><button class="btn btn-primary" type="button" data-x="save">${idx == null ? t('create') : t('save')}</button>${idx != null ? `<button class="btn btn-danger" type="button" data-x="del">${t('cfDeleteField')}</button>` : ''}</div>`,
      bind: (b, ctx) => {
        b.querySelector('[data-x="save"]').onclick = () => {
          const name = b.querySelector('#cf-name').value.trim(); if (!name) { b.querySelector('#cf-name').classList.add('is-invalid'); return; }
          const nf = { name, key: f.key && name === t(f.key) ? f.key : null, type: b.querySelector('#cf-type').value, front: b.querySelector('#cf-front').checked };
          if (idx == null) GW.data.customFields.push(nf); else GW.data.customFields[idx] = nf;
          ctx.back(); ctx.rerender();
        };
        const d = b.querySelector('[data-x="del"]'); if (d) d.onclick = () => { GW.data.customFields.splice(idx, 1); ctx.back(); };
      }
    };
  };

  /* labels: board label manager (also used by the card label popover in board.js) */
  P.labelsManage = (opts) => {
    opts = opts || {};
    const st = { q: '' };
    return {
      title: t('labels'), width: opts.width || 354,
      render: () => {
        const labels = GW.data.labels.filter(l => !st.q || (l.name || '').toLowerCase().includes(st.q.toLowerCase()) || GW.colorName(l.color).toLowerCase().includes(st.q.toLowerCase()));
        return `<div class="field"><input class="input" data-autofocus data-x="q" placeholder="${t('searchLabels')}" aria-label="${t('searchLabels')}" value="${esc(st.q)}"></div>
          <div class="sec-h">${t('labels')}</div>
          ${labels.map(l => `<div class="lbl-row">${opts.card
            ? `<label><input type="checkbox" class="cbx" data-l="${l.id}" ${opts.card.labels.includes(l.id) ? 'checked' : ''}>${GW.labelHTML(l, 'big od-fill')}</label>`
            : `${GW.labelHTML(l, 'big')}`}<button class="ibtn" type="button" data-edit="${l.id}" aria-label="${t('labelColor', { x: GW.colorName(l.color), y: l.name || t('noTitle') })}">${icon('pencil')}</button></div>`).join('')}
          <div class="pop-pad" style="margin-top:8px"><button class="btn btn-block" type="button" data-x="new">${t('createLabel')}</button></div>
          <div class="sep"></div><div class="pop-pad"><button class="btn btn-block" type="button" data-x="cb">${GW.data.board.colorblind ? t('colorblindOff') : t('colorblindOn')}</button></div>`;
      },
      bind: (b, ctx) => {
        const q = b.querySelector('[data-x="q"]');
        q.oninput = () => { st.q = q.value; ctx.rerender(); const n = ctx.el.querySelector('[data-x="q"]'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
        b.querySelectorAll('[data-l]').forEach(x => x.onchange = () => {
          const c = opts.card; const id = x.dataset.l;
          c.labels = x.checked ? [...c.labels, id] : c.labels.filter(z => z !== id);
          opts.onChange && opts.onChange();
        });
        b.querySelectorAll('[data-edit]').forEach(x => x.onclick = () => ctx.push(P.labelEdit(x.dataset.edit, opts)));
        b.querySelector('[data-x="new"]').onclick = () => ctx.push(P.labelEdit(null, opts));
        b.querySelector('[data-x="cb"]').onclick = () => { GW.data.board.colorblind = !GW.data.board.colorblind; document.documentElement.classList.toggle('cb-mode', GW.data.board.colorblind); ctx.rerender(); };
      }
    };
  };
  P.labelEdit = (id, opts) => {
    const src = id ? GW.labelById(id) : null;
    const st = { name: src ? src.name : '', color: src ? src.color : 'green' };
    const all = []; ['light', '', 'dark'].forEach(sh => GW.COLORS.forEach(c => all.push(sh ? c + '-' + sh : c)));
    return {
      title: id ? t('editLabel') : t('createLabel'), width: (opts && opts.width) || 354,
      render: () => `<div class="pop-pad"><div class="lbl-preview">${GW.labelHTML({ name: st.name, color: st.color }, 'big')}</div></div>
        <div class="field"><label for="lb-name">${t('title')}</label><input id="lb-name" class="input" data-autofocus value="${esc(st.name)}"></div>
        <div class="sec-h">${t('selectColor')}</div>
        <div class="swatches">${all.map(c => `<button type="button" class="swatch" data-c="${c}" style="--sw:var(--lb-bg)" aria-pressed="${st.color === c}" aria-label="${GW.colorName(c)}"><span class="lb lb-${c}" style="position:absolute;inset:0;height:auto;border-radius:4px"></span></button>`).join('')}</div>
        <div class="pop-pad"><button class="btn btn-block" type="button" data-x="nocolor" ${st.color ? '' : 'disabled'}>${icon('close')}${t('removeColor')}</button></div>
        <div class="sep"></div>
        <div class="actions" style="justify-content:space-between"><button class="btn btn-primary" type="button" data-x="save">${id ? t('save') : t('create')}</button>${id ? `<button class="btn btn-danger" type="button" data-x="del">${t('del')}</button>` : ''}</div>`,
      bind: (b, ctx) => {
        const n = b.querySelector('#lb-name');
        n.oninput = () => { st.name = n.value; const pv = b.querySelector('.lbl-preview'); pv.innerHTML = GW.labelHTML({ name: st.name, color: st.color }, 'big'); };
        b.querySelectorAll('[data-c]').forEach(x => x.onclick = () => { st.color = x.dataset.c; ctx.rerender(); });
        b.querySelector('[data-x="nocolor"]').onclick = () => { st.color = null; ctx.rerender(); };
        b.querySelector('[data-x="save"]').onclick = () => {
          if (src) { src.name = st.name.trim(); src.color = st.color; }
          else { const nl = { id: 'l' + Date.now(), name: st.name.trim(), color: st.color }; GW.data.labels.push(nl); if (opts && opts.card) opts.card.labels.push(nl.id); }
          GW.Board && GW.Board.render(); opts && opts.onChange && opts.onChange(); ctx.back();
        };
        const d = b.querySelector('[data-x="del"]');
        if (d) d.onclick = () => {
          GW.data.labels = GW.data.labels.filter(l => l.id !== id);
          GW.data.lists.forEach(l => l.cards.forEach(c => c.labels = c.labels.filter(x => x !== id)));
          GW.Board && GW.Board.render(); opts && opts.onChange && opts.onChange(); ctx.back();
        };
      }
    };
  };

  P.stickers = () => ({
    title: t('stickers'), width: 354,
    render: () => {
      const std = ['check', 'heart', 'warning', 'clock', 'smile', 'wink', 'think', 'worry', 'up', 'down', 'star', 'rocket'];
      const team = ['megaphone', 'pen', 'camera', 'chart', 'calendar', 'target'];
      const grid = arr => `<div class="sticker-grid">${arr.map(s => `<button type="button" draggable="true" data-s="${s}" aria-label="${s}">${I.sticker(s)}</button>`).join('')}</div>`;
      return `<p class="pop-note small">${t('stickersNote')}</p><div class="sec-h">${t('stickerStandard')}</div>${grid(std)}<div class="sec-h">${t('stickerTeam')}</div>${grid(team)}`;
    },
    bind: (b) => b.querySelectorAll('[data-s]').forEach(x => {
      x.addEventListener('dragstart', e => { e.dataTransfer.setData('text/gw-sticker', x.dataset.s); e.dataTransfer.effectAllowed = 'copy'; });
    })
  });

  P.makeTemplate = () => ({
    title: t('makeTemplate'), width: 354,
    render: () => GW.data.board.template
      ? `<p class="pop-note">${t('templateOn')}</p><div class="pop-pad"><button class="btn btn-block" type="button" data-x="off">${t('convertBack')}</button></div>`
      : `<p class="pop-note">${t('makeTemplateSub')}</p><div class="pop-pad"><button class="btn btn-primary btn-block" type="button" data-x="on">${t('makeTemplate')}</button></div>`,
    bind: (b, ctx) => {
      const on = b.querySelector('[data-x="on"]'), off = b.querySelector('[data-x="off"]');
      if (on) on.onclick = () => { GW.data.board.template = true; GW.renderBoardbar(); restoreAnchor(ctx, 'board-menu'); ctx.rerender(); };
      if (off) off.onclick = () => { GW.data.board.template = false; GW.renderBoardbar(); restoreAnchor(ctx, 'board-menu'); ctx.rerender(); };
    }
  });

  P.activity = () => {
    const st = { tab: 'all' };
    return {
      title: t('activity'), width: 354,
      render: () => {
        const items = GW.data.activity.filter(a => st.tab === 'all' || a.comment);
        return `<div class="tabs" role="tablist"><button class="tab" type="button" role="tab" data-tab="all" aria-selected="${st.tab === 'all'}">${t('all')}</button><button class="tab" type="button" role="tab" data-tab="comments" aria-selected="${st.tab === 'comments'}">${t('comments')}</button></div>
          ${items.map(a => {
            const m = GW.member(a.who); const c = GW.Board.findCard(a.card); const cname = c ? c.card.name : a.cardName;
            const link = `<a href="${HREF.card}?card=${a.card}" dir="auto">${esc(cname)}</a>`;
            const verb = a.comment ? (isAr() ? `على ${link}` : `on ${link}`) : (isAr() ? a.ar.replace('{card}', link).replace('{list}', esc(a.list || '')) : a.en.replace('{card}', link).replace('{list}', esc(a.list || '')));
            return `<div class="act">${GW.avatar(m, 32)}<div class="body"><span class="who">${esc(m.name)}</span> ${verb} ${a.comment ? `<a class="when" href="${HREF.card}?card=${a.card}">${t(a.when)}</a><div class="bubble" dir="auto">${esc(isAr() ? a.commentAr || a.comment : a.comment)}</div>` : `<a class="when" href="${HREF.card}?card=${a.card}">${t(a.when)}</a>`}</div></div>`;
          }).join('')}`;
      },
      bind: (b, ctx) => b.querySelectorAll('[data-tab]').forEach(x => x.onclick = () => { st.tab = x.dataset.tab; ctx.rerender(); })
    };
  };

  P.archived = () => {
    const st = { mode: 'cards', q: '' };
    return {
      title: t('archivedItems'), width: 354,
      render: () => {
        const q = st.q.toLowerCase();
        let body = '';
        if (st.mode === 'cards') {
          const cards = GW.data.archivedCards.filter(x => !q || x.card.name.toLowerCase().includes(q));
          body = cards.length ? `<div class="sec-h">${t('past7')}</div>` + cards.map((x, i) => `<div class="pop-pad" style="margin-bottom:8px"><div class="card" style="cursor:default"><div class="card-body"><div class="card-name" dir="auto">${esc(x.card.name)}</div><div class="card-badges"><span class="badge has-text">${icon('archive')}${t('archived')}</span></div></div></div>
            <div class="od-row" style="--od-gap:4px;margin-top:4px"><button type="button" class="link-btn" data-restore="${i}">${t('restore')}</button><span aria-hidden="true">•</span><button type="button" class="link-btn" data-del="${i}">${t('del')}</button></div></div>`).join('')
            : `<div class="empty">${t('noArchivedCards')}</div>`;
        } else {
          const lists = GW.data.archivedLists.filter(x => !q || x.list.name.toLowerCase().includes(q));
          body = lists.length ? lists.map((x, i) => `<div class="od-row pop-pad" style="margin-bottom:8px"><span class="od-fill">${esc(x.list.name)}</span><button class="btn" type="button" data-lrestore="${i}">${t('restore')}</button></div>`).join('') : `<div class="empty">${t('noArchivedLists')}</div>`;
        }
        return `<div class="od-row pop-pad" style="--od-gap:8px;margin-bottom:8px"><input class="input od-fill" data-x="q" data-autofocus placeholder="${t('searchArchive')}" aria-label="${t('searchArchive')}" value="${esc(st.q)}"><button class="btn" type="button" data-x="mode">${st.mode === 'cards' ? t('switchToLists') : t('switchToCards')}</button></div>
          ${body}<p class="pop-note small">${t('bulkTip')}</p>`;
      },
      bind: (b, ctx) => {
        const q = b.querySelector('[data-x="q"]');
        q.oninput = () => { st.q = q.value; ctx.rerender(); const n = ctx.el.querySelector('[data-x="q"]'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
        b.querySelector('[data-x="mode"]').onclick = () => { st.mode = st.mode === 'cards' ? 'lists' : 'cards'; ctx.rerender(); };
        b.querySelectorAll('[data-restore]').forEach(x => x.onclick = () => { GW.Board.restoreCard(+x.dataset.restore); ctx.rerender(); });
        b.querySelectorAll('[data-del]').forEach(x => x.onclick = () => ctx.push({
          title: t('deleteCardQ'),
          render: () => `<p class="pop-note">${t('deleteCardSub')}</p><div class="pop-pad"><button class="btn btn-danger btn-block" type="button" data-y="del">${t('del')}</button></div>`,
          bind: (bb, c2) => bb.querySelector('[data-y="del"]').onclick = () => { GW.data.archivedCards.splice(+x.dataset.del, 1); c2.back(); }
        }));
        b.querySelectorAll('[data-lrestore]').forEach(x => x.onclick = () => { GW.Board.restoreList(+x.dataset.lrestore); ctx.rerender(); });
      }
    };
  };

  P.copyBoard = () => {
    const st = { title: t('copyOf', { x: GW.data.board.name }), keepCards: true, keepTpl: true };
    return {
      title: t('copyBoard'), width: 354,
      render: () => `<div class="field"><label for="cp-title">${t('title')}</label><input id="cp-title" class="input" data-autofocus value="${esc(st.title)}"></div>
        <div class="field"><label for="cp-ws">${t('workspace')}</label><select id="cp-ws" class="select"><option>gtmworks</option></select></div>
        <div class="field"><span class="field-label">${t('visibility')}</span><span>${visName()}</span></div>
        <label class="check"><input type="checkbox" data-x="cards" ${st.keepCards ? 'checked' : ''}><span>${t('keepCards')}</span></label>
        <label class="check"><input type="checkbox" data-x="tpl" ${st.keepTpl ? 'checked' : ''}><span>${t('keepTemplates')}</span></label>
        <p class="pop-note small" style="margin-top:4px">${t('copyBoardNote')}</p>
        <div class="pop-pad"><button class="btn btn-primary" type="button" data-x="go">${t('create')}</button></div>`,
      bind: (b, ctx) => {
        b.querySelector('#cp-title').oninput = e => st.title = e.target.value;
        b.querySelector('[data-x="cards"]').onchange = e => st.keepCards = e.target.checked;
        b.querySelector('[data-x="tpl"]').onchange = e => st.keepTpl = e.target.checked;
        b.querySelector('[data-x="go"]').onclick = () => { if (!st.title.trim()) { b.querySelector('#cp-title').classList.add('is-invalid'); return; } ctx.close(); GW.flag(t('boardCreated', { x: st.title.trim() })); };
      }
    };
  };

  P.emailToBoard = () => ({
    title: t('emailToBoard'), width: 354,
    render: () => `<div class="field"><label for="em-addr">${t('yourEmail')}</label><div class="od-row"><input id="em-addr" class="input od-fill" readonly value="${esc(GW.data.board.email)}"><button class="btn" type="button" data-x="copy">${t('copy')}</button></div></div>
      <div class="field"><span class="field-label">${t('emailedCards')}</span></div>
      <div class="od-row pop-pad" style="margin-bottom:12px"><div class="field od-fill" style="padding:0;margin:0"><label for="em-list">${t('list')}</label><select id="em-list" class="select">${GW.data.lists.map(l => `<option>${esc(l.name)}</option>`).join('')}</select></div>
        <div class="field" style="padding:0;margin:0;width:100px"><label for="em-pos">${t('position')}</label><select id="em-pos" class="select"><option>${t('bottom')}</option><option>${t('top')}</option></select></div></div>
      <div class="pop-pad"><button class="btn btn-block" type="button" data-x="gen">${t('generateEmail')}</button></div>
      <p class="pop-note small" style="margin-top:8px">${t('emailTip')}</p>`,
    bind: (b, ctx) => {
      b.querySelector('[data-x="copy"]').onclick = () => { GW.copyText(GW.data.board.email); GW.flag(t('copied')); };
      b.querySelector('[data-x="gen"]').onclick = () => { GW.data.board.email = 'rsmarketingpipeline+' + Math.random().toString(36).slice(2, 8) + '@boards.gtmworks.app'; ctx.rerender(); GW.flag(t('newEmailMade')); };
    }
  });

  P.closeBoard = () => ({
    title: t('closeBoardQ'), width: 354,
    render: () => `<p class="pop-note">${t('closeBoardSub')}</p><div class="pop-pad"><button class="btn btn-danger btn-block" type="button" data-x="go">${t('close')}</button></div>`,
    bind: (b, ctx) => b.querySelector('[data-x="go"]').onclick = () => { ctx.close(); GW.data.board.closed = true; GW.renderClosed(); }
  });
  P.report = () => ({
    title: t('reportAbuse'), width: 354,
    render: () => `<p class="pop-note">${t('reportSub')}</p><div class="field"><label for="rp">${t('whatsWrong')}</label><textarea id="rp" class="textarea" data-autofocus></textarea></div><div class="pop-pad"><button class="btn btn-primary" type="button" data-x="go">${t('send')}</button></div>`,
    bind: (b, ctx) => b.querySelector('[data-x="go"]').onclick = () => { ctx.close(); GW.flag(t('reportSent')); }
  });

  /* ───────── inline rename of the board ───────── */
  function renameBoard(btn) {
    const inp = document.createElement('input');
    inp.className = 'board-name-input'; inp.value = GW.data.board.name; inp.setAttribute('aria-label', t('renameBoard'));
    btn.replaceWith(inp); inp.focus(); inp.select();
    const done = save => { if (save && inp.value.trim()) GW.data.board.name = inp.value.trim(); GW.renderBoardbar(); const b = document.querySelector('[data-act="rename-board"]'); b && b.focus(); };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') { e.stopPropagation(); done(false); } });
    inp.addEventListener('blur', () => done(true), { once: true });
  }

  /* ───────── global event wiring ───────── */
  GW.openAct = function (act, el) {
    el = el || document.querySelector(`[data-act="${act}"]`);
    switch (act) {
      case 'apps': return Pop.open(el, P.apps());
      case 'create': return Pop.open(el, P.create());
      case 'news': return Pop.open(el, P.news(), { stick: true });
      case 'notifs': return Pop.open(el, P.notifs(), { stick: true });
      case 'info': return Pop.open(el, P.info(), { stick: true });
      case 'account': return Pop.open(el, P.account(), { stick: true });
      case 'views': return Pop.open(el, P.views(), { stick: true });
      case 'member': return Pop.open(el, P.member(el.dataset.id));
      case 'members-all': return Pop.open(el, P.membersAll());
      case 'filter': return GW.filter && Pop.open(el, GW.filter.panel(), { stick: true });
      case 'clear-filter': GW.filter && GW.filter.clear(); return;
      case 'star': GW.data.board.starred = !GW.data.board.starred; GW.renderBoardbar(); document.querySelector('[data-act="star"]').focus(); return;
      case 'visibility': return Pop.open(el, P.visibility(), { stick: true });
      case 'share': return GW.openShare(el);
      case 'board-menu': return Pop.open(el, P.boardMenu(), { top: 44, margin: 12, bottomGap: 44 });
      case 'rename-board': return renameBoard(el);
    }
  };
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el || !document.getElementById('app') || !document.getElementById('app').contains(el)) return;
    e.preventDefault();
    GW.openAct(el.dataset.act, el);
  });
  document.addEventListener('pointerdown', e => {
    const c = Pop.cur; if (!c) return;
    if (c.el.contains(e.target)) return;
    if (c.anchor && c.anchor.contains(e.target)) return;
    if (e.target.closest('.switches')) return;
    Pop.close(true);
  }, true);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (Pop.cur) { e.preventDefault(); Pop.close(); return; }
      if (GW.dialog.cur) { e.preventDefault(); GW.dialog.close(); return; }
      if (GW.onEscape && GW.onEscape()) { e.preventDefault(); return; }
    }
  });
  window.addEventListener('resize', () => Pop.place());
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (GW.prefs.theme === 'system') { applyPrefs(); GW.renderSwitches(); } });
})();

/* ───────── Part D · keyboard shortcuts dialog (rea/shortcuts.png), opened with “?” on every page ─────────
   ADDED by Part D: nothing above is changed. “Shortcuts enabled” off stops the single-key shortcuts everywhere. */
(function () {
  const GW = window.GW, S = window.GWStrings.S;
  const add = o => { for (const k in o) if (!(k in S)) S[k] = o[k]; };
  add({
    scTitle: ['Keyboard shortcuts', 'اختصارات الكيبورد'], scEnabled: ['Shortcuts enabled', 'الاختصارات شغّالة'],
    scOffFlag: ['Keyboard shortcuts are off. Press ? to turn them back on.', 'اختصارات الكيبورد اتقفلت. دوس ? عشان ترجّعها.'],
    scOnFlag: ['Keyboard shortcuts are on.', 'اختصارات الكيبورد اشتغلت.']
  });
  /* [title, keys, description] — English is Trello's wording; Arabic as the team says it */
  const SC = [
    [['Bulk select cards', 'تحديد كذا كارت'], ['Shift', 'Click'], ['When hovering over a card, pressing Shift + click will allow you to start bulk selecting cards in your Inbox and the current board displayed. Pressing Shift + click on a second card allows you to select a range of cards in a single list. Clicking a card while in bulk select mode allows you to bulk select a single card.\nRight clicking on any selected card or pressing “e” will display a bulk actions menu.', 'وإنت واقف على كارت، Shift + كليك بيبدأ تحديد كذا كارت في الوارد وفي البورد المفتوح. Shift + كليك على كارت تاني بيحدد كل الكروت اللي بينهم في نفس اللستة. وإنت في وضع التحديد، كليك على أي كارت بيضيفه للتحديد.\nكليك يمين على أي كارت متحدد أو «e» بيفتح قايمة العمليات الجماعية.'], ['Shift', 'كليك']],
    [['Navigate cards', 'التنقل بين الكروت'], ['←', '↓ / J', '↑ / K', '→'], ['Pressing the arrow keys will select adjacent cards on a board. Pressing “j” will select the card below the current card. Pressing “k” will select the card above the current card.', 'الأسهم بتحدد الكارت اللي جنبك في البورد. «j» بيحدد الكارت اللي تحت، و«k» بيحدد الكارت اللي فوق.']],
    [['Navigate card backs', 'التنقل بين الكروت المفتوحة'], ['← / K', '→ / J'], ['Pressing the left and right arrow keys will open adjacent cards in a list. Pressing “j” or the right arrow will open the card below the current card. Pressing “k” or the left arrow will open the card above the current card.', 'السهم الشمال واليمين بيفتحوا الكارت اللي جنبك في نفس اللستة. «j» أو السهم اليمين بيفتح الكارت اللي تحت، و«k» أو السهم الشمال بيفتح الكارت اللي فوق.']],
    [['Copy card', 'نسخ كارت'], ['Command/Control', 'C / V'], ['When hovering over a card, pressing Control + C (Windows) or Command + C (Mac) will copy the card to your clipboard. Pasting by pressing Control + V (Windows) or Command + V (Mac) while hovering over a list will copy the card to the list. This will work between different boards.', 'وإنت واقف على كارت، Control + C (ويندوز) أو Command + C (ماك) بينسخ الكارت. ولما تدوس Control + V أو Command + V وإنت واقف على لستة، الكارت بيتنسخ فيها. وده شغال بين البوردات كمان.']],
    [['Move card', 'نقل كارت'], ['Command/Control', 'X / V'], ['When hovering over a card, pressing Control + X (Windows) or Command + X (Mac) will cut the card. Pasting by pressing Control + V (Windows) or Command + V (Mac) while hovering over a list will move the card to the list. This will work between different boards.', 'وإنت واقف على كارت، Control + X (ويندوز) أو Command + X (ماك) بيقص الكارت. ولما تدوس Control + V أو Command + V وإنت واقف على لستة، الكارت بيتنقل لها. وده شغال بين البوردات كمان.']],
    [['Paste text or a link', 'لزق نص أو لينك'], ['V'], ['Pasting text while hovering over a list creates a card with that text. Pasting a link while hovering over a card attaches the link to the card.', 'لو لزقت نص وإنت واقف على لستة بيتعمل كارت بالنص ده. ولو لزقت لينك وإنت واقف على كارت، اللينك بيتضاف مرفق في الكارت.']],
    [['Toggle board menu', 'افتح أو اقفل قايمة البورد'], [']'], ['Pressing “]” will open or close the board menu.', '«]» بيفتح قايمة البورد أو يقفلها.']],
    [['Open boards menu', 'افتح قايمة البوردات'], ['B'], ['Pressing “b” opens the boards menu. You can search for a board and use the up and down arrows to move through the results. Pressing enter on a highlighted board will open it.', '«b» بيفتح قايمة البوردات. تقدر تدوّر على بورد وتتنقل في النتايج بالسهم فوق وتحت، وEnter بيفتح البورد المتحدد.']],
    [['Focus search box', 'روح لخانة البحث'], ['/'], ['Pressing “/” will put the cursor in the search box in the header.', '«/» بيحط المؤشر في خانة البحث اللي فوق.']],
    [['Archive card', 'ودّي الكارت للأرشيف'], ['C'], ['Pressing “c” will archive the card you are hovering over or the card that is open.', '«c» بيودّي الكارت اللي واقف عليه أو المفتوح للأرشيف.']],
    [['Due date', 'الميعاد'], ['D'], ['Pressing “d” will open the due date picker for the card you are hovering over or the card that is open.', '«d» بيفتح اختيار الميعاد للكارت اللي واقف عليه أو المفتوح.']],
    [['Add checklist', 'ضيف checklist'], ['-'], ['Pressing “-” will open the add checklist popover on the open card.', '«-» بيفتح إضافة checklist في الكارت المفتوح.']],
    [['Quick edit mode', 'التعديل السريع'], ['E'], ['Pressing “e” while hovering over a card will open quick edit mode for that card.', '«e» وإنت واقف على كارت بيفتح التعديل السريع بتاعه.']],
    [['Close menu or cancel editing', 'اقفل القايمة أو الغي التعديل'], ['Esc'], ['Pressing escape will close an open dialog or popover, or cancel edits and comments you are typing.', 'Esc بيقفل أي نافذة أو قايمة مفتوحة، أو بيلغي التعديل أو الكومنت اللي بتكتبه.']],
    [['Save text', 'احفظ النص'], ['Control/Command', 'Enter'], ['Pressing Control + Enter (Windows) or Command + Enter (Mac) will save the text you are typing, for example a comment or a description.', 'Control + Enter (ويندوز) أو Command + Enter (ماك) بيحفظ النص اللي بتكتبه، زي كومنت أو وصف.']],
    [['Open card', 'افتح الكارت'], ['Enter'], ['Pressing enter will open the card you are hovering over or have selected.', 'Enter بيفتح الكارت اللي واقف عليه أو المتحدد.']],
    [['Open card filter menu', 'افتح فلتر الكروت'], ['F'], ['Pressing “f” opens the card filter menu. Cards can be filtered by keyword, members, due date, labels and activity.', '«f» بيفتح فلتر الكروت. تقدر تفلتر بكلمة، أو بالأعضاء، أو بالميعاد، أو بالـ labels، أو بالنشاط.']],
    [['Label', 'الـ labels'], ['L'], ['Pressing “l” opens a popover of the board’s labels. Clicking a label will add it to or remove it from the card.', '«l» بيفتح الـ labels بتاعة البورد. كليك على label بيضيفه للكارت أو يشيله.']],
    [['Toggle label names', 'اظهر أو اخفي أسامي الـ labels'], [';'], ['Pressing “;” will show or hide the names of the labels on the cards.', '«;» بيظهر أسامي الـ labels على الكروت أو يخفيها.']],
    [['Add or remove members', 'ضيف أو شيل أعضاء'], ['M'], ['Pressing “m” opens the add or remove members popover. Clicking a member will add them to or remove them from the card.', '«m» بيفتح إضافة الأعضاء. كليك على عضو بيضيفه للكارت أو يشيله.']],
    [['Insert new card', 'ضيف كارت جديد'], ['N'], ['Pressing “n” opens a composer to add a new card after the card you are hovering over, or at the end of the list.', '«n» بيفتح خانة كارت جديد بعد الكارت اللي واقف عليه، أو في آخر اللستة.']],
    [['Move card to adjacent list', 'انقل الكارت للستة اللي جنبه'], [', .', '< >'], ['Pressing “,” or “.” moves the card to the bottom of the list to the left or right. Pressing “<” or “>” moves it to the top of that list.', '«,» أو «.» بينقلوا الكارت لآخر اللستة اللي على الشمال أو اليمين. و«<» أو «>» بينقلوه لأولها.']],
    [['My cards filter', 'فلتر كروتي'], ['Q'], ['Pressing “q” filters the board to show only the cards you are a member of.', '«q» بيفلتر البورد ويوريك الكروت اللي إنت عضو فيها بس.']],
    [['Watch', 'متابعة'], ['S'], ['Pressing “s” will watch or stop watching the card.', '«s» بيتابع الكارت أو يوقف المتابعة.']],
    [['Assign self', 'ضيف نفسك'], ['Space'], ['Pressing space adds you to the card you are hovering over, or removes you if you are already on it.', 'Space بيضيفك للكارت اللي واقف عليه، ولو إنت عليه بيشيلك.']],
    [['Edit title', 'عدّل العنوان'], ['T'], ['Pressing “t” will open the card and put its title in edit mode.', '«t» بيفتح الكارت ويخلّي عنوانه جاهز للتعديل.']],
    [['Vote', 'صوّت'], ['V'], ['Pressing “v” will vote for the card when the Voting Power-Up is on.', '«v» بيصوّت للكارت لو الـ Power-Up بتاع التصويت شغال.']],
    [['Clear all filters', 'امسح كل الفلاتر'], ['X'], ['Pressing “x” will clear all active card filters.', '«x» بيمسح كل فلاتر الكروت الشغالة.']],
    [['Open shortcuts page', 'افتح صفحة الاختصارات'], ['?'], ['Pressing “?” opens this list of keyboard shortcuts.', '«?» بيفتح قايمة الاختصارات دي.']],
    [['Autocomplete members', 'كمّل اسم العضو'], ['@'], ['When typing a comment, typing “@” followed by a name lists the members that match.', 'وإنت بتكتب كومنت، «@» وبعدها اسم بيطلعلك الأعضاء اللي اسمهم كده.']],
    [['Undo, redo, repeat', 'تراجع، رجّع، كرّر'], ['Z', 'Shift Z', 'R'], ['Pressing “z” undoes your last action on the board, Shift + “z” redoes it, and “r” repeats it on the card you are hovering over.', '«z» بيتراجع عن آخر حاجة عملتها في البورد، وShift + «z» بيرجّعها، و«r» بيكررها على الكارت اللي واقف عليه.']],
    [['Scroll sideways', 'اسكرول بالعرض'], ['Shift', 'Scroll'], ['Holding Shift while scrolling moves the board sideways.', 'لو دايس Shift وإنت بتعمل اسكرول، البورد بيتحرك بالعرض.']]
  ];
  const ar = () => GW.prefs.lang === 'ar';
  const pick = p => (Array.isArray(p) ? (ar() ? p[1] : p[0]) : p);
  function off() { try { return localStorage.getItem('gw.shortcutsOff') === '1'; } catch (e) { return !!GW._scOff; } }
  function setOff(v) { GW._scOff = v; try { localStorage.setItem('gw.shortcutsOff', v ? '1' : '0'); } catch (e) { /* in memory */ } }
  GW.shortcutsOff = off;

  GW.openShortcuts = function (returnFocus) {
    const esc = GW.esc, t = GW.t;
    const html = () => `<div class="sc-head"><h2 id="sc-title">${t('scTitle')}</h2><label class="sc-toggle"><span>${t('scEnabled')}</span><input type="checkbox" class="toggle toggle-lg" data-x="on" ${off() ? '' : 'checked'}></label>
      <button class="ibtn" type="button" data-x="close" aria-label="${t('close')}">${GW.icon('close')}</button></div>
      ${SC.map(([title, keys, desc, keysAr]) => `<section class="sc-row"><div class="sc-row-h"><h3>${esc(pick(title))}</h3><span class="sc-keys" dir="ltr">${(ar() && keysAr ? keysAr : keys).map(k => `<kbd class="kbd">${esc(k)}</kbd>`).join('')}</span></div>
        ${pick(desc).split('\n').map(p => `<p>${esc(p)}</p>`).join('')}</section>`).join('')}`;
    GW.dialog.open(html(), d => {
      d.classList.add('sc-dialog'); d.setAttribute('aria-labelledby', 'sc-title');
      d.querySelector('[data-x="close"]').onclick = () => GW.dialog.close();
      d.querySelector('[data-x="on"]').onchange = e => { setOff(!e.target.checked); GW.flag(t(e.target.checked ? 'scOnFlag' : 'scOffFlag')); };
    }, t('scTitle'), returnFocus || document.activeElement);
    GW.dialog.cur.kind = 'shortcuts';
  };
  const typing = e => e.target && e.target.closest && e.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
  document.addEventListener('keydown', e => {
    if (e.key !== '?' || e.metaKey || e.ctrlKey || e.altKey || typing(e)) return;
    if (GW.dialog.cur && GW.dialog.cur.kind === 'shortcuts') return;
    e.preventDefault(); e.stopImmediatePropagation();
    const back = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
    GW.Pop.close(true); GW.openShortcuts(back);
  }, true);
  /* “Shortcuts enabled” off: single-key shortcuts stop before the board and card handlers see them */
  window.addEventListener('keydown', e => {
    if (!off() || typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (['Escape', 'Tab', 'Enter', '?', 'Shift'].includes(e.key)) return;
    if (e.key.length === 1 || /^Arrow/.test(e.key)) e.stopPropagation();
  }, true);
})();
