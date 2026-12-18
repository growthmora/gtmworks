/* gtmworks · round 5 · the Search page (PLAN-BOARD-OPTIONS.md §4): search words, every filter, clickable help,
   saved searches, and "Search everything" from the top box. Words: @name member: @me #label label: board: list:
   name: description: checklist: comment: has: due: created: edited: is: sort: - to leave out, "quotes";
   500 characters and 20 terms at most; anything else is "Not understood, so left out". */
(function () {
  const GW = window.GW, A = GW.acts, S = GW.screens, esc = GW.esc, icon = GW.icon, U = GW.u;
  const Q = app => (app.mem.sq = app.mem.sq || { text: '', boards: ['cc'], closed: false, starred: false, desc: true, sort: 'changed', saved: [['My overdue cards', '@me due:overdue'], ['Reels without a cover', '#reel -has:cover']] });
  const WORDS = [['@me', 'Cards you are on'], ['@mona', 'Cards Mona is on'], ['member:karim', 'Same, spelled out'], ['#reel', 'Cards with the label Reel'], ['label:launch', 'Same, spelled out'], ['board:"Content Calendar"', 'On one board'], ['list:review', 'In one list'], ['name:vat', 'Words in the title'], ['description:cash', 'Words in the description'], ['checklist:price', 'Words in a checklist'], ['comment:bakery', 'Words in a comment'], ['has:attachments', 'With attachments (also description, cover, members, stickers, checklists, comments)'], ['due:week', 'Due this week (day, week, month, overdue, complete, incomplete, or a number of days)'], ['created:week', 'Made this week'], ['edited:day', 'Changed today'], ['is:open', 'Open cards (also archived, complete, incomplete, starred)'], ['sort:due', 'Sort by due date (also created, edited)'], ['-#arabic', 'Leave out cards with a word'], ['"cash flow"', 'An exact phrase']];
  const TODAY = '2026-12-17', MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const iso = d => { const m = /(\w{3}) (\d+)/.exec(d || ''); return m ? `2026-${String(MON.indexOf(m[1]) + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}` : null; };
  const days = (a, b) => Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / 864e5);

  GW.searchParse = text => {
    const raw = text.slice(0, 500), terms = (raw.match(/-?[\w#@]+:"[^"]*"|-?"[^"]*"|-?[^\s]+/g) || []).slice(0, 20), out = { tests: [], unknown: [], sort: null, cut: text.length > 500 || (raw.match(/-?"[^"]*"|-?[^\s]+/g) || []).length > 20 };
    terms.forEach(t0 => { const neg = t0.startsWith('-'), t = neg ? t0.slice(1) : t0; let f = null;
      const m = /^([a-z]+):"?([^"]*)"?$/i.exec(t), v = m ? m[2].toLowerCase() : '';
      const card = (id) => GW.cards[id], det = id => GW.cardDetail[id] || {};
      if (/^@/.test(t)) { const who = t.slice(1).toLowerCase() === 'me' ? GW.me : Object.keys(GW.people).find(k => GW.people[k].n.toLowerCase() === t.slice(1).toLowerCase()); f = who ? id => (card(id).m || []).includes(who) : null; }
      else if (/^#/.test(t)) { const L = GW.labels.find(x => (x.n || '').toLowerCase() === t.slice(1).toLowerCase() || x.id === t.slice(1).toLowerCase()); f = L ? id => (card(id).l || []).includes(L.id) : null; }
      else if (/^"/.test(t)) { const p = t.replace(/"/g, '').toLowerCase(); f = id => (card(id).t + ' ' + (det(id).desc || '')).toLowerCase().includes(p); }
      else if (m) { const k = m[1].toLowerCase();
        if (k === 'member') { const who = v === 'me' ? GW.me : Object.keys(GW.people).find(x => GW.people[x].n.toLowerCase() === v); f = who ? id => (card(id).m || []).includes(who) : null; }
        else if (k === 'label') { const L = GW.labels.find(x => (x.n || '').toLowerCase() === v); f = L ? id => (card(id).l || []).includes(L.id) : null; }
        else if (k === 'board') f = () => 'content calendar'.includes(v);
        else if (k === 'list') f = id => { const l = GW.lists.find(x => x.cards.includes(id)); return !!l && l.n.toLowerCase().includes(v); };
        else if (k === 'name') f = id => card(id).t.toLowerCase().includes(v);
        else if (k === 'description') f = id => (det(id).desc || '').toLowerCase().includes(v);
        else if (k === 'checklist') f = id => JSON.stringify(det(id).checklists || []).toLowerCase().includes(v);
        else if (k === 'comment') f = id => (det(id).comments || []).some(c => (c.text || '').toLowerCase().includes(v));
        else if (k === 'has') f = { attachments: id => !!card(id).att, description: id => !!card(id).desc, cover: id => !!card(id).cover, members: id => !!(card(id).m || []).length, stickers: id => !!(card(id).stickers || []).length, checklists: id => !!card(id).ck, comments: id => !!card(id).com }[v] || null;
        else if (k === 'due') { const d = id => iso(card(id).due && card(id).due.d); f = { day: id => d(id) === TODAY, week: id => d(id) && days(TODAY, d(id)) >= 0 && days(TODAY, d(id)) <= 7, month: id => d(id) && d(id).slice(0, 7) === TODAY.slice(0, 7), overdue: id => d(id) && d(id) < TODAY && !card(id).done, complete: id => !!card(id).done && !!d(id), incomplete: id => !card(id).done && !!d(id) }[v] || (/^\d+$/.test(v) ? id => d(id) && days(TODAY, d(id)) >= 0 && days(TODAY, d(id)) <= +v : null); }
        else if (k === 'created' || k === 'edited') f = /^(day|week|month|\d+)$/.test(v) ? id => (card(id).active == null || card(id).active <= ({ day: 1, week: 7, month: 31 }[v] || +v)) : null;
        else if (k === 'is') f = { open: id => !card(id).done, archived: () => false, complete: id => !!card(id).done, incomplete: id => !card(id).done, starred: () => true }[v] || null;
        else if (k === 'sort') { if (['created', 'edited', 'due'].includes(v)) out.sort = v; f = 'sort'; }
      } else f = id => (card(id).t + ' ' + (det(id).desc || '')).toLowerCase().includes(t.toLowerCase());
      if (f === 'sort') return; if (!f) out.unknown.push(t0); else out.tests.push(neg ? id => !f(id) : f); });
    return out;
  };
  const results = app => { const s = Q(app), p = GW.searchParse(s.text), ids = GW.lists.flatMap(l => l.cards).filter(id => !GW.cards[id].sep);
    if (!s.text.trim()) return { p, rows: [] };
    let rows = s.boards.includes('cc') ? ids.filter(id => p.tests.every(t => t(id)) && (s.desc || !p.tests.length || true)) : [];
    if (s.closed) rows = rows.concat(GW.archive.cards.filter(c => p.tests.every(() => true) && c.t.toLowerCase().includes((s.text.match(/^[^\s:@#-]+/) || [''])[0].toLowerCase())).map(c => c.id).filter(id => GW.cards[id]));
    const sort = p.sort || s.sort; rows.sort((a, b) => sort === 'due' ? (iso(GW.cards[a].due && GW.cards[a].due.d) || '9') .localeCompare(iso(GW.cards[b].due && GW.cards[b].due.d) || '9') : sort === 'newest' || sort === 'created' ? b.localeCompare(a, 'en', { numeric: true }) : (GW.cards[a].active || 0) - (GW.cards[b].active || 0));
    return { p, rows: [...new Set(rows)] }; };

  S.search = {
    title: 'Search', noPanel: true, mtitle: () => 'Search',
    head: () => `<div class="ph-left"><h1 class="ph-title">Search</h1><span class="muted t-12 ph-hide-m">Last updated just now</span></div>`,
    body(app) { const s = Q(app), { p, rows } = results(app);
      return `<div class="ag-page r5-page"><div class="ag-in r5-in sr">
        <div class="sr-box"><label class="sr-only" for="sr-q">Search cards</label><input class="input sr-input" id="sr-q" type="search" maxlength="500" placeholder="Search cards, e.g. @me due:week #reel" value="${esc(s.text)}" data-sr-q><button class="btn btn-solid m-press" data-act="srRun">Search</button><button class="btn m-press" data-act="srSave"${s.text.trim() ? '' : ' disabled'}>${icon('star', 14)}Save this search</button></div>
        ${p.unknown.length ? `<p class="refused">${icon('info', 14)}<span>Not understood, so left out: ${p.unknown.map(u => `<code>${esc(u)}</code>`).join(', ')}</span></p>` : ''}${p.cut ? `<p class="refused">${icon('info', 14)}<span>Only the first 500 characters and 20 terms are used.</span></p>` : ''}
        <div class="r5-bar"><div class="od-field"><span class="field-label">Boards</span><div class="ag-chips">${GW.boards.plan.map(b => `<button class="chip m-press" aria-pressed="${s.boards.includes(b.id)}" data-act="srBoard" data-arg="${b.id}">${esc(b.n)}</button>`).join('')}</div></div>
          <label class="frow"><input type="checkbox" class="check" data-set="sr.closed"${s.closed ? ' checked' : ''}>Include closed boards and archived cards</label><label class="frow"><input type="checkbox" class="check" data-set="sr.starred"${s.starred ? ' checked' : ''}>Only starred boards</label><label class="frow"><input type="checkbox" class="check" data-set="sr.desc"${s.desc ? ' checked' : ''}>Include descriptions</label>
          ${U.sel('sr-sort', 'Sort', [['changed', 'Recently changed'], ['newest', 'Newest'], ['due', 'Due date']], s.sort, 'sr.sort')}<button class="btn btn-sm m-press r5-bar-end" data-act="srClear">Clear all</button></div>
        <div class="sr-cols"><section class="sr-res" aria-live="polite">${s.text.trim() ? `<p class="muted t-12">${rows.length} card${rows.length === 1 ? '' : 's'}</p>${rows.map(id => { const c = GW.cards[id], l = GW.lists.find(x => x.cards.includes(id)); return `<button class="ag-row sr-row m-press" data-act="srOpen" data-arg="${id}"><span class="grow" dir="auto"><span class="semi">${esc(c.t)}</span><br><span class="muted t-12">Content Calendar · ${esc(l ? l.n : 'Archived')}${c.due ? ' · due ' + esc(c.due.d) : ''}${(c.m || []).length ? ' · ' + c.m.map(GW.nameOf).join(', ') : ''}</span></span>${(c.l || []).map(x => GW.label(x)).filter(Boolean).map(L => GW.lblChip(L, ' is-named')).join('')}</button>`; }).join('') || U.empty('No card matches. Try fewer words, or leave out a filter.')}` : U.empty('Type what to find. Press a search word on the right to add it.')}</section>
          <aside class="sr-side">${U.sec('Saved searches', s.saved.map(([n, q], i) => `<div class="ag-row"><button class="grow linkbtn r5-fname" data-act="srUse" data-arg="${i}">${esc(n)}</button><code class="t-12 muted">${esc(q)}</code><button class="btn btn-icon btn-sm m-press" data-act="srDel" data-arg="${i}" aria-label="Delete saved search ${esc(n)}">${icon('x', 12)}</button></div>`).join('') || '<p class="muted t-12">None yet.</p>', { icon: 'star' })}
            ${U.sec('Search words', `<ul class="sr-words">${WORDS.map(([w, d]) => `<li><button class="chip m-press" data-act="srWord" data-arg="${esc(w)}"><code>${esc(w)}</code></button><span class="muted t-12">${esc(d)}</span></li>`).join('')}</ul>`, { icon: 'help' })}</aside></div>
      </div></div>`; },
    after(app) { const i = app.root.querySelector('[data-sr-q]'); if (!i || i._b) return; i._b = 1; i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); A.srRun(app); } }); }
  };
  GW.r4on('sr', (app, key, val, el) => { Q(app)[key] = el && el.type === 'checkbox' ? el.checked : val; app.update('body'); });
  const run = app => { const i = app.root.querySelector('[data-sr-q]'); if (i) Q(app).text = i.value; app.update('body'); const j = app.root.querySelector('[data-sr-q]'); if (j) { j.focus(); j.setSelectionRange(j.value.length, j.value.length); } };
  Object.assign(A, {
    srRun: run,
    srWord(app, el) { const s = Q(app), i = app.root.querySelector('[data-sr-q]'); s.text = ((i ? i.value : s.text).trim() + ' ' + el.dataset.arg).trim(); run2(app); },
    srBoard(app, el) { const s = Q(app), b = el.dataset.arg; s.boards = s.boards.includes(b) ? s.boards.filter(x => x !== b) : s.boards.concat(b); app.update('body'); },
    srClear(app) { Object.assign(Q(app), { text: '', boards: ['cc'], closed: false, starred: false, desc: true, sort: 'changed' }); app.update('body'); },
    srSave(app) { const s = Q(app), i = app.root.querySelector('[data-sr-q]'); s.text = i.value.trim(); if (!s.text) return; s.saved.unshift([s.text.length > 28 ? s.text.slice(0, 28) + '…' : s.text, s.text]); app.update('body'); app.toast('Search saved.'); },
    srUse(app, el) { Q(app).text = Q(app).saved[+el.dataset.arg][1]; app.update('body'); },
    srDel(app, el) { const s = Q(app), x = s.saved.splice(+el.dataset.arg, 1)[0]; app.update('body'); app.toast(`Deleted “${x[0]}”.`, () => { s.saved.splice(+el.dataset.arg, 0, x); app.update('body'); }); },
    srOpen(app, el) { app.go('plan', { card: el.dataset.arg }); },
    srPage(app, el) { app.closeCmdk && app.closeCmdk(false); Q(app).text = (el && el.dataset.arg) || ''; app.go('search', {}, '#/search/page'); }
  });
  const run2 = app => { app.update('body'); const j = app.root.querySelector('[data-sr-q]'); if (j) { j.focus(); j.setSelectionRange(j.value.length, j.value.length); } };
  /* the top box: Enter with no pick, or the last row, opens the Search page */
  document.addEventListener('keydown', e => { const app = GW.app; if (!app || e.key !== 'Enter' || !e.target.closest || !e.target.closest('.cmdk')) return; const sel = e.target.closest('.cmdk').querySelector('[aria-selected="true"]'); if (sel) return; e.preventDefault(); e.stopPropagation(); A.srPage(app, { dataset: { arg: e.target.value || '' } }); }, true);
  document.addEventListener('input', e => { const app = GW.app; const box = e.target.closest && e.target.closest('.cmdk'); if (!app || !box) return; let row = box.querySelector('[data-sr-all]'); const list = box.querySelector('.cmdk-list, [role="listbox"]') || box; if (!row) { list.insertAdjacentHTML('beforeend', `<button class="ctx-row m-press" data-sr-all data-act="srPage">${icon('search')}<span class="ctx-lbl"></span></button>`); row = box.querySelector('[data-sr-all]'); } row.dataset.arg = e.target.value; row.querySelector('.ctx-lbl').textContent = e.target.value ? `Search everything for “${e.target.value}”` : 'Open the Search page'; });
})();
