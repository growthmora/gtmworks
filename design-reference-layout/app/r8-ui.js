/* gtmworks · round 8 · B. Hierarchy and voice.
   Numbers: the full step is each answer button's accessible name. The private conversation's "Your prompts" rail
   shows from 3 prompts (or with Details open); below that the prompts sit in the head's ⋯. */
(function () {
  const GW = window.GW, S = GW.screens, esc = GW.esc;

  /* B8. Approve and Decline say what they answer */
  const baseNb = S.numbers.body;
  S.numbers.body = app => baseNb(app).replace(/(<div class="r6-next" data-next="[^"]+"><p class="t-12 r7-step">[\s\S]*?<span class="grow">)([^<]*)(<\/span>(?:(?!data-next)[\s\S])*?)(<\/div><details)/g, (m, a, line, rest, end) =>
    a + line + rest.replace(/data-act="nbYes"/, `aria-label="Approve: ${line}" data-act="nbYes"`).replace(/data-act="nbNo"/, `aria-label="Decline: ${line}" data-act="nbNo"`) + end);

  /* B10. The prompt rail at 1440 only when it holds 3 prompts or more */
  const RAIL_MIN = 3;
  const railOff = h => (h.match(/class="r6-rail-i /g) || []).length < RAIL_MIN && !/class="r7-details|data-cp-details/.test(h.slice(h.indexOf('<nav class="r6-rail"')));
  const baseConvo = S.convo.body;
  S.convo.body = app => { const h = baseConvo(app); const i = h.indexOf('<nav class="r6-rail"'); if (i < 0 || app.mem.cpDetails || !railOff(h)) return h;
    const j = h.indexOf('</nav>', i) + 6; return h.slice(0, i).replace('<div class="r6-convo">', '<div class="r6-convo r8-norail">') + h.slice(j); };
  GW.cpRailOff = app => { const c = (GW.allConvos || []).find(x => x.id === app.s.convo); if (!c || app.mem.cpDetails) return false; const p = GW.pops.cpPrompts(app); return (p.html.match(/data-act="cpJump"/g) || []).length < RAIL_MIN; };
  const baseHead = GW.pops.cpHead;
  GW.pops.cpHead = (app, a, arg) => { const s = baseHead(app, a, arg); if (app.root.offsetWidth <= 720 || !GW.cpRailOff(app) || /data-act="cpJump"/.test(s.html)) return s;
    const p = GW.pops.cpPrompts(app); s.html = s.html.replace('<div class="pop-body">', `<div class="pop-body">${p.html.replace(/^<div class="pop-body">/, '').replace(/<\/div>$/, '')}<div class="menu-sep"></div>`); return s; };
  /* A control whose own words are cut with "…" gives its full words as its title (and so to assistive tech).
     One pass where every screen and popover is drawn, so no list, chip or bar can cut a name and hide it. */
  const CTL = 'button,a[href],[role=button],[role=menuitem],[role=menuitemradio],[role=menuitemcheckbox],summary';
  const fullNames = root => { if (!root) return; root.querySelectorAll(CTL).forEach(c => { if (c.title && !c.dataset.r8t) return; const cut = [c, ...c.querySelectorAll('*')].filter(e => { const cs = getComputedStyle(e); return (cs.textOverflow === 'ellipsis' || +cs.webkitLineClamp > 0) && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 2); });
    if (!cut.length) return; const name = c.getAttribute('aria-label') || '', parts = [...new Set(cut.map(e => e.textContent.trim().replace(/\s+/g, ' ')))].filter(t => t && !name.includes(t)); if (parts.length) { c.title = parts.join(' — '); c.dataset.r8t = '1'; } }); };
  let queued = new Set(), timer = 0;
  const later = root => { if (!root) return; queued.add(root); if (!timer) timer = setTimeout(() => { timer = 0; const q = [...queued]; queued = new Set(); q.forEach(fullNames); }, 0); };
  GW.fullNames = fullNames;
  const P = GW.App.prototype, baseAR = P.afterRender;
  P.afterRender = function (...a) { const r = baseAR.apply(this, a); later(this.root); return r; };
  const basePop = P.openPop;
  P.openPop = function (...a) { const r = basePop.apply(this, a); if (this.pop && this.pop.el) later(this.pop.el); return r; };
  const baseRef = P.refreshPop;
  if (baseRef) P.refreshPop = function (...a) { const r = baseRef.apply(this, a); if (this.pop && this.pop.el) later(this.pop.el); return r; };
  const baseUpd = P.update;
  P.update = function (...a) { const r = baseUpd.apply(this, a); later(this.root); return r; };
})();
