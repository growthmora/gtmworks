/* gtmworks · round 6 · the board filter in the address (?filter=), read on load and kept in every view
   (Board, Table, Calendar, Timeline, Dashboard, Map), with a "Showing n of m cards" line and Clear.
   Words: plain text, @me, label:<id>, member:<id>, due:over|soon|later|none, is:done|is:open, active:w1|w2|w4|idle, match:all. */
(function () {
  const GW = window.GW, S = GW.screens, esc = GW.esc, icon = GW.icon;

  GW.filterQS = f => {
    if (!f || !GW.filterOn(f)) return '';
    const w = [];
    if (f.q) w.push(f.q);
    if (f.me) w.push('@me');
    f.labels.forEach(x => w.push('label:' + x));
    f.members.forEach(x => w.push('member:' + x));
    f.due.forEach(x => w.push('due:' + x));
    if (f.done != null) w.push(f.done ? 'is:done' : 'is:open');
    if (f.act) w.push('active:' + f.act);
    if (f.match === 'all') w.push('match:all');
    return w.join(' ');
  };
  GW.filterURL = qs => (qs ? '?filter=' + encodeURIComponent(qs).replace(/%3A/g, ':').replace(/%20/g, '+').replace(/%40/g, '@') : '');
  GW.applyFilterQS = (app, qs) => {
    const f = app.s.filter, m = /(?:^|&)filter=([^&]*)/.exec(qs || '');
    Object.assign(f, { q: '', me: false, labels: [], members: [], due: [], done: null, act: null, match: 'any' });
    if (!m) return false;
    const text = [];
    decodeURIComponent(m[1].replace(/\+/g, ' ')).split(/\s+/).filter(Boolean).forEach(t => {
      const [k, v] = t.includes(':') ? [t.slice(0, t.indexOf(':')), t.slice(t.indexOf(':') + 1)] : [null, t];
      if (t === '@me') f.me = true;
      else if (k === 'label' && GW.label(v)) f.labels.push(v);
      else if (k === 'member' && GW.people[v]) f.members.push(v);
      else if (k === 'due' && ['over', 'soon', 'later', 'none'].includes(v)) f.due.push(v);
      else if (k === 'is') f.done = v === 'done';
      else if (k === 'active') f.act = v;
      else if (k === 'match') f.match = v === 'all' ? 'all' : 'any';
      else text.push(t);
    });
    f.q = text.join(' ');
    return true;
  };

  /* "Showing n of m cards", above every view while a filter is on */
  const bar = app => {
    if (!GW.filterOn(app.s.filter)) return '';
    const all = GW.viewIds.all(), shown = all.filter(id => GW.cardMatches(GW.cards[id], app.s.filter)).length;
    return `<div class="closed-banner is-tpl r6-fbar" role="status">${icon('filter', 16)}<span class="grow">Showing ${shown} of ${all.length} cards${GW.viewOf() === 'dashboard' && GW.dashTiles != null ? ` · ${GW.dashTiles} of 12 tiles` : ''}</span><button class="btn btn-sm m-press" data-act="clearFilter">Clear</button></div>`;
  };
  const baseBody = S.plan.body, baseAfter = S.plan.after;
  S.plan.body = app => {
    let h = baseBody(app);
    const b = app.root.offsetWidth <= 720 ? '' : bar(app); if (!b) return h; /* on a phone the filter is the Filter button's count and a Clear chip (r7-ui.js) */
    const v = GW.viewOf();
    if (v !== 'board') return h.replace(`data-view="${v}">`, `data-view="${v}">${b}`);
    if (GW.boardInfo.closed || GW.boardInfo.template || GW.boardInfo.deleted) return h;
    return h.replace('class="board-wrap', 'class="board-wrap has-banner').replace(/(data-board-wrap[^>]*>)/, `$1${b}`);
  };
  /* the address follows the filter, so a filtered board can be shared */
  S.plan.after = (app, partial) => {
    baseAfter && baseAfter(app, partial);
    if (app.s.route !== 'plan' || app.s.card || app.phone) return;
    const base = (location.hash.split('?')[0] || '#/plan'), qs = GW.filterQS(app.s.filter);
    if (!/^#\/plan/.test(base)) return;
    const want = base + GW.filterURL(qs);
    if (want !== location.hash) { try { history.replaceState(history.state, '', want); } catch (e) { /* sandboxed */ } }
  };
})();
