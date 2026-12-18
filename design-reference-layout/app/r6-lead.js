/* gtmworks · round 6 · F. Lead acts, not only reports.
   25: every Numbers tile carries one next step from Lead, worked out from the tile's own figures; Approve sends it to
   Inbox (Done, with Lead on it) and Decline sets it aside, both with Undo.
   26: Map, Calendar and Timeline take a sentence for Lead ("move all reels one week later"); Lead shows the change
   card by card, then Apply, then Undo. */
(function () {
  const GW = window.GW, A = GW.acts, S = GW.screens, esc = GW.esc, icon = GW.icon;

  /* ═════ 25. Numbers ═════ */
  const NB = app => (app.mem.nbNext = app.mem.nbNext || {});
  /* round 7: one short step, the reason under "Why", and once approved the step's progress on the tile (E32) */
  const steps = app => { const s = app.mem.nb || { p: 7, line: 'all' }, wk = s.p === 7, who = GW.mayWork('copy') ? 'Copywriter' : 'the team';
    return {
      Leads: wk ? { line: 'Move EGP 1,500 to the two best Meta ads?', why: 'Leads rose 18 % and Meta brought half of them; Google brought 9 at twice the cost.', done: 'Lead moved EGP 1,500 to 2 Meta ads · 21 leads since' } : { line: 'Add a fourth reel a week?', why: 'Leads grew every week this month, and reels bring 3 in 5 of them.', done: 'Lead added a fourth reel a week · 2 scheduled' },
      'Cost per lead': { line: 'Pause the 2 weakest ads?', why: 'Cost per lead rose 22 % on Meta; the two weakest ads cost EGP 112 a lead.', done: 'Lead paused 2 ads · CPL EGP 58 since' },
      'Course sales': wk ? { line: 'Send the early-bird reminder tonight?', why: '9 of the 23 sales came from people who opened the launch email twice.', done: 'Lead scheduled the reminder for 8:00 PM · 1,240 contacts' } : { line: 'Schedule the next email for Monday?', why: 'Sales follow the launch email by 2 days.', done: 'Lead scheduled the email for Monday 9:00 AM' },
      Published: { line: `Ask ${who} to finish the late post?`, why: 'One post is late: “December course launch email”.', done: `${who === 'the team' ? 'The team' : who} is finishing it · due 6:00 PM` }
    }; };
  const nextHTML = (app, name) => { const t = steps(app)[name]; if (!t) return ''; const st = NB(app)[name], can = GW.atLeast('writer');
    const why = `<details class="r7-why"><summary class="t-12">Why</summary><p class="t-12 ink2">${esc(t.why)}</p></details>`;
    if (st === 'yes') return `<div class="r6-next is-done" data-next="${esc(name)}"><p class="t-12 r7-step">${icon('check', 12)}<span class="grow">${esc(t.done)}</span></p><div class="od-row r7-step-acts"><button class="btn btn-sm m-press" data-act="nbInbox">In Inbox</button><button class="btn btn-sm m-press" data-act="nbUndo" data-arg="${esc(name)}">Undo</button></div>${why}</div>`;
    if (st === 'no') return `<div class="r6-next is-done" data-next="${esc(name)}"><p class="t-12 muted r7-step"><span class="grow">Declined. Lead won’t suggest it again this week.</span></p><div class="od-row r7-step-acts"><button class="btn btn-sm m-press" data-act="nbUndo" data-arg="${esc(name)}">Undo</button></div>${why}</div>`;
    return `<div class="r6-next" data-next="${esc(name)}"><p class="t-12 r7-step">${GW.orb('lead', 14)}<span class="grow">${esc(t.line)}</span></p>${can ? `<div class="od-row r7-step-acts"><button class="btn btn-sm btn-fill m-press" data-act="nbYes" data-arg="${esc(name)}">Approve</button><button class="btn btn-sm m-press" data-act="nbNo" data-arg="${esc(name)}">Decline</button></div>` : '<div class="od-row r7-step-acts"><span class="muted t-12">A Contributor can approve it.</span></div>'}${why}</div>`; };
  const baseNb = S.numbers.body;
  S.numbers.body = app => baseNb(app).replace(/<div class="nb-tile"><span class="muted t-12">(Leads|Cost per lead|Course sales|Published)<\/span>([\s\S]*?)<\/div>/g, (m, n, rest) => `<div class="nb-tile"><span class="muted t-12">${n}</span>${rest}${nextHTML(app, n)}</div>`);
  Object.assign(A, {
    nbYes(app, el) { const n = el.dataset.arg, t = steps(app)[n], id = 'nb' + Date.now().toString(36); NB(app)[n] = 'yes'; GW.inbox.unshift({ id, kind: 'question', g: 'Today', who: 'lead', s: 'You approved Lead’s next step', ctx: `${t.line} ${t.why} · from Numbers › ${n}`, time: 'now', done: true, read: true, fromNumbers: n }); app.update('body'); app.toast(`Approved. ${t.done}.`, () => A.nbUndo(app, { dataset: { arg: n } })); },
    nbNo(app, el) { const n = el.dataset.arg; NB(app)[n] = 'no'; app.update('body'); app.toast('Declined.', () => A.nbUndo(app, { dataset: { arg: n } })); },
    nbUndo(app, el) { const n = el.dataset.arg; delete NB(app)[n]; const i = GW.inbox.findIndex(x => x.fromNumbers === n); if (i >= 0) GW.inbox.splice(i, 1); app.update('body'); },
    nbInbox(app) { app.mem.ibxFilter = 'done'; app.go('inbox', {}, '#/inbox'); }
  });

  /* ═════ 26. A sentence through Lead on Map, Calendar and Timeline ═════ */
  const VD = () => GW.viewDates;
  const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, ten: 10 };
  const AREAS = { zamalek: [52, 46, 'Zamalek, Cairo'], maadi: [63, 58, 'Maadi, Cairo'], dokki: [38, 44, 'Dokki, Giza'], heliopolis: [72, 30, 'Heliopolis, Cairo'], 'nasr city': [76, 40, 'Nasr City, Cairo'], 'new cairo': [84, 62, 'New Cairo'], giza: [30, 60, 'Giza'], downtown: [50, 40, 'Downtown Cairo'], alexandria: [12, 14, 'Alexandria'] };
  const ids = () => GW.viewIds.shown();
  /* which cards a sentence is about: a label, a list, a person, overdue, or every card */
  const pick = q => {
    const L = GW.labels.find(l => l.n && new RegExp(`\\b${l.n.replace(/[^\w]/g, '.?')}s?\\b`, 'i').test(q));
    if (L) return [`cards labelled ${L.n}`, ids().filter(id => (GW.cards[id].l || []).includes(L.id))];
    const li = GW.lists.find(l => q.toLowerCase().includes(l.n.toLowerCase()));
    if (li) return [`cards in ${li.n}`, li.cards.filter(id => ids().includes(id))];
    const p = Object.keys(GW.people).find(k => new RegExp(`\\b${GW.people[k].n}('s)?\\b`, 'i').test(q));
    if (p) return [`${GW.people[p].n}’s cards`, ids().filter(id => (GW.cards[id].m || []).includes(p))];
    if (/overdue|late/i.test(q)) return ['overdue cards', ids().filter(id => GW.cards[id].due && GW.cards[id].due.s === 'over')];
    if (/\ball\b|every|everything/i.test(q)) return ['every card', ids()];
    return null;
  };
  const understand = (q, view) => (GW.r7Understand ? GW.r7Understand(q, view, understandOld) : understandOld(q, view));
  const understandOld = (q, view) => {
    const who = pick(q); if (!who) return { err: 'Say which cards: a label (“reels”), a list (“Review”), a person (“Mona’s”), “overdue” or “all”.' };
    const [what, set] = who;
    if (view === 'map') { const k = Object.keys(AREAS).find(a => q.toLowerCase().includes(a)); if (!k) return { err: `Say where: ${Object.values(AREAS).slice(0, 4).map(a => a[2].split(',')[0]).join(', ')}…` }; const P = AREAS[k];
      return { what, rows: set.map((id, i) => ({ id, from: GW.placeOf(id) ? GW.placeOf(id)[2] : 'No place', to: P[2], apply: () => { GW.cardPlaces[id] = [P[0] + (i % 3) * 3 - 3, P[1] + Math.floor(i / 3) * 4, P[2]]; } })) }; }
    const m = /(\d+|a|an|one|two|three|four|five|six|seven|ten)\s+(day|week)s?\s+(later|earlier|forward|back|sooner)/i.exec(q) || (/(next|previous|last)\s+(week)/i.test(q) ? [0, '1', 'week', /next/i.test(q) ? 'later' : 'earlier'] : null);
    if (!m) return { err: 'Say how far: “one week later”, “3 days earlier”, “to next week”.' };
    const n = (+m[1] || NUM[m[1].toLowerCase()] || 1) * (m[2].toLowerCase() === 'week' ? 7 : 1) * (/later|forward/i.test(m[3]) ? 1 : -1), D = VD();
    const rows = set.filter(id => D.dueOf(id)).map(id => { const due = D.dueOf(id), st = D.startOf(id); return { id, from: D.short(due), to: D.short(D.add(due, n)), apply: () => D.setDates(id, D.add(due, n), st ? D.add(st, n) : null), undo: () => D.setDates(id, due, st) }; });
    return { what, rows, skipped: set.length - rows.length };
  };
  const LS = app => (app.mem.leadV = app.mem.leadV || { q: '', plan: null });
  const box = GW.leadBox = (app, v) => { const s = LS(app), can = GW.can('editCards'); if (!can) return '';
    const ph = v === 'map' ? 'Tell Lead: put all webinar cards in Zamalek' : 'Tell Lead: move all reels one week later';
    return `<div class="r6-lead" role="region" aria-label="Ask Lead to change this view"><div class="od-row">${GW.orb('lead', 18)}<label class="sr-only" for="lv-q">Tell Lead what to change</label><input class="input input-sm grow" id="lv-q" placeholder="${ph}" value="${esc(s.q)}" data-lv-q><button class="btn btn-sm m-press" data-act="lvPreview">Preview</button></div>
      ${s.err ? `<p class="field-error" role="alert">${esc(s.err)}</p>` : ''}
      ${s.plan ? `<div class="r6-lead-plan"><p class="t-12 semi">Lead would change ${s.plan.rows.length} of the ${esc(s.plan.what)}${s.plan.skipped ? ` (${s.plan.skipped} ${s.plan.why || 'stay as they are'})` : ''}:</p>${s.plan.rows.length ? `<ul class="r6-lead-rows">${s.plan.rows.map(r => `<li><span class="grow" dir="auto">${esc(r.label || GW.cards[r.id].t)}</span><span class="muted t-12">${esc(r.from)} → <b>${esc(r.to)}</b></span></li>`).join('')}</ul>` : '<p class="muted t-12">Nothing matches, so nothing changes.</p>'}<div class="od-row"><button class="btn btn-sm btn-solid m-press" data-act="lvApply"${s.plan.rows.length ? '' : ' disabled'}>Apply</button><button class="btn btn-sm m-press" data-act="lvCancel">Cancel</button></div></div>` : ''}</div>`; };
  const baseBody = S.plan.body;
  S.plan.body = app => { const h = baseBody(app), v = GW.viewOf(); if (app.root.offsetWidth <= 720) return h; if (v === 'board') return h; /* on a phone the box lives in the Tell Lead sheet (r7-ui.js) */ const b = box(app, v); return b ? h.replace(/(<div class="vw-bar">)/, `${b}$1`) : h; };
  Object.assign(A, {
    lvPreview(app) { const s = LS(app), i = app.root.querySelector('[data-lv-q]'); s.q = i.value.trim(); if (!s.q) { i.focus(); return; } const r = understand(s.q, GW.viewOf()); s.err = r.err || null; s.plan = r.err ? null : r; app.update('body'); const j = app.root.querySelector('[data-lv-q]'); j && j.focus(); },
    lvCancel(app) { const s = LS(app); s.plan = null; s.err = null; app.update('body'); },
    lvApply(app) { const s = LS(app), p = s.plan; if (!p) return; const v = GW.viewOf(), before = v === 'map' ? p.rows.map(r => [r.id, GW.cardPlaces[r.id]]) : null; p.rows.forEach(r => r.apply()); s.plan = null; s.q = ''; app.update('body');
      app.toast(`Lead changed ${p.rows.length} card${p.rows.length === 1 ? '' : 's'}.`, () => { if (before) before.forEach(([id, x]) => { if (x) GW.cardPlaces[id] = x; else delete GW.cardPlaces[id]; }); else p.rows.forEach(r => r.undo && r.undo()); app.update('body'); }); }
  });
  /* Enter in the sentence box previews */
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches && e.target.matches('[data-lv-q]')) { e.preventDefault(); A.lvPreview(GW.app); } }, true);
})();
