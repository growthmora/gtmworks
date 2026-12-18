/* gtmworks · round 6 · C7 phone page heads and D13 run history.
   C7: on a phone the top bar names the page, so a page head that only repeats it hides its title; a head left with
   nothing hides itself; a subtitle moves to its own line.
   D13: a routine's Earlier runs come from its schedule, newest first, without repeating the run the page shows. */
(function () {
  const GW = window.GW, P = GW.App.prototype;

  /* ── C7 ── */
  const norm = t => (t || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const baseAfter = P.afterRender;
  P.afterRender = function (partial) {
    baseAfter.call(this, partial);
    const head = this.root.querySelector('.page-head'); if (!head) return;
    const narrow = this.root.offsetWidth <= 720, t = head.querySelector('.ph-title'), top = this.root.querySelector('.m-title');
    head.querySelectorAll('.ph-left > .muted:not(.ph-hide-m), .ph-right > .muted:not(.ph-hide-m)').forEach(e => { if (!e.querySelector('button, a, input, select')) e.classList.add('r6-sub'); });
    const subs = head.querySelectorAll('.r6-sub');
    head.classList.toggle('r6-has-sub', narrow && subs.length > 0);
    head.classList.toggle('r6-dup', !!(narrow && t && top && norm(t.textContent) === norm(top.textContent)));
    head.classList.remove('r6-empty');
    if (narrow) {
      const keep = [...head.querySelectorAll('button, select, input, a, .tabs, .r6-sub, .tag, h1')].some(e => e.getClientRects().length && !(e.matches('h1') && head.classList.contains('r6-dup')));
      head.classList.toggle('r6-empty', !keep);
    }
  };

  /* ── D13 ── */
  const NOW = new Date('2026-12-17T10:45:00');
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DAY = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const hm = d => { const h = d.getHours(), m = String(d.getMinutes()).padStart(2, '0'); return `${h % 12 || 12}:${m} ${h < 12 ? 'AM' : 'PM'}`; };
  const label = d => { const days = Math.round((new Date(NOW.toDateString()) - new Date(d.toDateString())) / 864e5); return `${days === 0 ? 'Today' : days === 1 ? 'Yesterday' : `${MON[d.getMonth()]} ${d.getDate()}`} ${hm(d)}`; };
  const at = (d, time) => { const [h, m] = (time || '09:00').split(':').map(Number); const x = new Date(d); x.setHours(h, m, 0, 0); return x; };
  /* the runs a schedule made, newest first, up to n */
  GW.runTimes = (r, n = 5) => {
    const s = r.sched || {}, out = [];
    if (s.kind === 'once') { const d = at(new Date(s.date + 'T12:00'), s.time); return d <= NOW ? [d] : []; }
    if (s.kind === 'chain') { const up = (GW.routines || []).find(x => x.id === s.after); return up ? GW.runTimes(up, n).map(d => new Date(d.getTime() + 4 * 6e4)) : []; }
    if (['watch', 'script', 'repeat', 'loop', 'hourly'].includes(s.kind)) { const step = (s.every || 60) * 6e4; let d = new Date(Math.floor(NOW.getTime() / step) * step); if (s.kind === 'hourly') d = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate(), NOW.getHours(), +(s.min || 0)); while (out.length < n) { if (d <= NOW) out.push(new Date(d)); d = new Date(d.getTime() - step); } return out; }
    let d = at(NOW, s.time);
    for (let i = 0; i < 400 && out.length < n; i++) {
      const okDay = s.kind === 'weekly' ? d.getDay() === DAY[s.day] : s.kind === 'monthly' ? d.getDate() === (+s.dom || 1) : true;
      if (okDay && d <= NOW) out.push(new Date(d));
      d = new Date(d.getTime() - 864e5);
    }
    return out;
  };
  GW.runHistory = r => {
    const t = GW.runTimes(r, 5);
    return t.slice(1).map((d, i) => [label(d), (i + 1) % 3 === 0 ? 'Finished silently' : 'Finished']);
  };
  GW.lastRun = r => { const t = GW.runTimes(r, 1); return t.length ? label(t[0]) : 'Never'; };
  /* the routines' "Last run" follows their schedule too, so the run page and the list agree */
  (GW.routines || []).forEach(r => { if (r.on !== false && r.sched && r.sched.kind !== 'chain') r.last = GW.lastRun(r); });
})();

/* ── G: on a phone a day is too narrow for its own "+", so the Calendar bar has one "Add a card" with a date ── */
(function () {
  const GW = window.GW, A = GW.acts, S = GW.screens, esc = GW.esc, icon = GW.icon;
  const baseBody = S.plan.body;
  S.plan.body = app => { const h = baseBody(app); if (GW.viewOf() !== 'calendar' || app.root.offsetWidth > 720 || !GW.can('editCards')) return h; const D = GW.viewDates, f = app.mem.calAdd;
    const form = f ? `<div class="ag-setup r6-caladd"><div class="od-field"><label class="field-label" for="ca-n">Card name</label><input class="input" id="ca-n" data-ca-n value="${esc(f.n || '')}"></div><div class="od-field"><label class="field-label" for="ca-d">Due</label><input class="input" type="date" id="ca-d" data-ca-d value="${f.d}"></div><div class="od-row"><button class="btn btn-solid m-press" data-act="calAddGo">Add card</button><button class="btn m-press" data-act="calAdd">Cancel</button></div></div>` : '';
    return h.replace('<span class="grow"></span><button class="btn m-press" data-act="openBoardPanel"', `<span class="grow"></span><button class="btn m-press r6-caladd-btn" data-act="calAdd" aria-expanded="${!!f}">${icon('plus', 14)}Add a card</button><button class="btn m-press" data-act="openBoardPanel"`).replace(/(<div class="vw-cal[ "])/, `${form}$1`); };
  Object.assign(A, {
    calAdd(app) { app.mem.calAdd = app.mem.calAdd ? null : { d: GW.viewDates.TODAY }; app.update('body'); const i = app.root.querySelector('[data-ca-n]'); i && i.focus(); },
    calAddGo(app) { const n = app.root.querySelector('[data-ca-n]'), d = app.root.querySelector('[data-ca-d]').value; if (!n.value.trim()) { n.setAttribute('aria-invalid', 'true'); n.focus(); return; } const id = 'k' + Date.now().toString(36); GW.cards[id] = { t: n.value.trim(), l: [] }; GW.lists[0].cards.push(id); if (GW.card && GW.card.d) GW.card.d(id); GW.viewDates.setDates(id, d); app.mem.calAdd = null; app.update('body'); app.toast(`Added to ${GW.lists[0].n}, due ${GW.viewDates.short(d)}.`, () => { GW.lists[0].cards.splice(GW.lists[0].cards.indexOf(id), 1); app.update('body'); }); }
  });
})();
