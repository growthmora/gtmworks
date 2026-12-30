/* gtmworks · round 10 · C10–C11. The twelve missing homes and the three weak ones.
   Each new action is named in GW.NEED (the guard reads it) or in the guard's allowlist when it only changes the view. */
(function () {
  const GW = window.GW, A = GW.acts, S = GW.screens, P = GW.App.prototype, esc = GW.esc, icon = GW.icon, U = GW.u, ST = GW.st, NEED = GW.NEED;
  const need = (perm, list) => list.split(' ').forEach(a => { NEED[a] = perm; });
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  /* ── 1. Settings › Learning: "Add a skill" in the page's top bar ── */
  const baseDraw = ST.draw;
  ST.draw = app => { const st0 = app.mem.st || {}; /* a section the person can't see (a direct call can ask for one) opens the first one they can */
    if (st0.cur && !ST.LIST.some(x => x[0] === st0.cur && ST.visible().some(v => v[0] === x[0]))) { const v = ST.visible()[0]; if (v) st0.cur = v[0]; }
    const r = baseDraw(app), s = app.mem.st || {}, head = GW.host(app).querySelector('[data-st] .st-h');
    if (head && s.cur === 'learning' && (ST.canChange ? ST.canChange('learning') : GW.atLeast('manager')) && !head.querySelector('[data-act="r10AddSkill"]')) {
      head.insertAdjacentHTML('beforeend', `<span class="grow"></span><button class="btn btn-sm btn-fill m-press" data-act="r10AddSkill">${icon('plus', 14)}Add a skill</button>`); GW.markOff && GW.markOff(head); }
    return r; };
  A.r10AddSkill = app => { (app.mem.st = app.mem.st || {}).skWrite = true; ST.redrawKeep(app);
    setTimeout(() => { const t = document.querySelector('[data-skw]'); if (t) { t.scrollIntoView({ block: 'center' }); t.focus({ preventScroll: true }); } }, 40); };
  need('manager', 'r10AddSkill');

  /* ── 2. Reply cards: an embed (Load video) and a diagram (Load preview), each with Open, Close and Show all ── */
  const DIAGRAM = '<svg viewBox="0 0 320 64" class="r10-diagram" role="img" aria-label="Ideas, then Script, then Shoot, then Published"><g fill="none" stroke="currentColor" stroke-width="1.2">' +
    [0, 1, 2, 3].map(k => `<rect x="${4 + k * 80}" y="16" width="64" height="32" rx="6"/>`).join('') + [0, 1, 2].map(k => `<path d="M${68 + k * 80} 32h12m-4 -4l4 4l-4 4"/>`).join('') + '</g><g fill="currentColor" font-size="11" text-anchor="middle">' +
    ['Ideas', 'Script', 'Shoot', 'Published'].map((n, k) => `<text x="${36 + k * 80}" y="36">${n}</text>`).join('') + '</g></svg>';
  const SEED = [
    { kind: 'embed', name: 'Reel cut · Cash flow vs. profit (38 s)', site: 'youtube.com', url: 'https://youtube.com/shorts/pq-cashflow', body: 'Lead’s cut of the cash-flow reel: hook at 0:02, the two numbers at 0:09, the call to the course at 0:33.' },
    { kind: 'diagram', name: 'Reel pipeline.mmd', site: 'mermaid', url: 'https://mermaid.live', body: 'flowchart LR\n  Ideas --> Script --> Shoot --> Published' }
  ];
  const baseCard = GW.cpCard;
  GW.cpCard = (app, m, i, c) => { if (m.kind !== 'embed' && m.kind !== 'diagram') return baseCard(app, m, i, c);
    const video = m.kind === 'embed', load = video ? 'Load video' : 'Load preview';
    const shown = m.loaded ? (video ? `<div class="r10-embed" role="img" aria-label="Video frame: ${esc(m.name)}">${icon('send', 20)}<span class="t-12">0:00 / 0:38</span></div>` : DIAGRAM) : `<p class="muted t-12">Nothing loads from ${esc(m.site)} until you ask.</p>`;
    return `<div class="r7-tcard is-art" role="group"><div class="od-row">${icon(video ? 'image' : 'timeline', 16)}<span class="grow semi">${esc(m.name)}</span><span class="muted t-12">${esc(m.site)}</span></div>${shown}${m.all ? `<pre class="ag-pre">${esc(m.body)}</pre>` : ''}
      <div class="od-row ag-wrap"><button class="btn btn-sm m-press" data-act="r10Load" data-arg="${i}">${m.loaded ? 'Close' : load}</button><button class="btn btn-sm m-press" data-act="r10ShowAll" data-arg="${i}">${m.all ? 'Show less' : 'Show all'}</button><button class="btn btn-sm m-press" data-act="outLink" data-arg="${esc(m.url)}|${esc(m.site)}">Open</button></div></div>`; };
  const turnsOf = app => { const c = (GW.allConvos || []).find(x => x.id === app.s.convo); return c && app.mem.cp && app.mem.cp[c.id]; };
  A.r10Load = (app, el) => { const t = turnsOf(app), m = t && t.msgs[+el.dataset.arg]; if (!m) return; m.loaded = !m.loaded; keep(app); };
  A.r10ShowAll = (app, el) => { const t = turnsOf(app), m = t && t.msgs[+el.dataset.arg]; if (!m) return; m.all = !m.all; keep(app); };

  /* the box's draft survives a redraw of the page */
  const keep = app => { const i = app.root.querySelector('[data-cp-in]'), v = i ? i.value : null; app.update('body'); const j = app.root.querySelector('[data-cp-in]'); if (j && v != null) j.value = v; };

  /* ── 3–6. The conversation page's box: tiles, a linked conversation, a clash with a command, the floating box's grip ── */
  const TILES = app => (app.mem.r10att = app.mem.r10att || { c1: [{ k: 'paste', name: 'Pasted text · notes from Sunday’s call', text: 'Sunday call notes:\n- January: closing the year, two reels a week.\n- February: VAT returns, one webinar with Hany.\n- Keep every reel under 40 seconds.' }] });
  const tilesOf = app => { const all = TILES(app); return (all[app.s.convo] = all[app.s.convo] || []); };
  const NOATT = ['clear', 'new', 'reset', 'compress', 'model', 'usage', 'help', 'undo', 'retry', 'title', 'stop'];
  const tileHTML = (x, i) => { const acts = [];
    if (x.k === 'paste' || x.k === 'file') acts.push(`<button class="btn btn-sm m-press" data-act="r10TilePrev" data-arg="${i}">Preview</button>`);
    if (x.k === 'paste') acts.push(`<button class="btn btn-sm m-press" data-act="r10TileText" data-arg="${i}">Put it back as text</button>`);
    if (x.k === 'link') acts.push(`<button class="btn btn-sm m-press" data-act="outLink" data-arg="${esc(x.url)}|link">Open link</button>`);
    if (x.k === 'convo') acts.push(`<button class="btn btn-sm m-press" data-act="cvOpen" data-arg="${esc(x.id)}">Open the conversation</button>`);
    acts.push(`<button class="btn btn-icon btn-sm m-press" data-act="r10TileRm" data-arg="${i}" aria-label="Remove ${esc(x.name || x.url || x.t)}">${icon('x', 14)}</button>`);
    const ic = { paste: 'desc', file: 'clip', link: 'link', convo: 'chat' }[x.k];
    return `<div class="r10-tile" role="listitem">${icon(ic, 14)}<span class="grow t-12 od-truncate" dir="auto" title="${esc(x.name || x.url || x.t)}">${esc(x.k === 'convo' ? `Linked: ${x.t}` : x.name || x.url)}</span><span class="od-row r10-tile-acts">${acts.join('')}</span></div>`; };
  const baseConvo = S.convo.body;
  S.convo.body = app => { let h = baseConvo(app); const c = (GW.allConvos || []).find(x => x.id === app.s.convo), t = c && app.mem.cp && app.mem.cp[c.id];
    if (c && c.id === 'c1' && t && !t.r10) { t.r10 = true; SEED.forEach((x, j) => t.msgs.push(Object.assign({ key: `c1-r10-${j}` }, x))); h = baseConvo(app); }
    if (!c || !h.includes('data-cp-in')) return h;
    const tiles = tilesOf(app), clash = app.mem.r10clash;
    const clashHTML = clash ? `<div class="r10-clash" role="alert"><p class="t-12">${icon('info', 14)}<span><code>/${esc(clash)}</code> doesn’t take attachments. Remove one of them to send.</span></p><div class="od-row ag-wrap"><button class="btn btn-sm btn-fill m-press" data-act="r10RmCmd">Remove /${esc(clash)}</button><button class="btn btn-sm m-press" data-act="r10RmFiles">Remove ${tiles.length === 1 ? 'the file' : 'the files'}</button></div></div>` : '';
    const tileRow = tiles.length ? `<div class="r10-tiles" role="list" aria-label="Attached to this message">${tiles.map(tileHTML).join('')}</div>` : '';
    h = h.replace('<div class="composer"><label class="sr-only" for="cp-in">', `${clashHTML}<div class="composer" data-r10-drop>${tileRow}<label class="sr-only" for="cp-in">`);
    if (app.mem.cpFloat) { const p = app.mem.r10pos || { x: 0, y: 0 };
      h = h.replace('class="center-col composer-wrap r7-float"', `class="center-col composer-wrap r7-float" style="--r10-dx:${p.x}px;--r10-dy:${p.y}px"`)
        .replace(/(class="center-col composer-wrap r7-float"[^>]*>)/, `$1<button class="btn btn-icon btn-sm r10-grip m-press" data-r10-grip aria-label="Move the box. Arrow keys move it; Esc docks it." title="Move the box">${icon('grip', 14)}</button>`); }
    return h; };
  Object.assign(A, {
    r10TilePrev(app, el) { const x = tilesOf(app)[+el.dataset.arg]; if (!x) return;
      app.openModal(`<div class="pop-head"><span class="pop-title">${esc(x.name)}</span><button class="btn btn-icon m-press" data-act="closeModal" aria-label="Close">${icon('x')}</button></div><div class="pop-pad"><pre class="ag-pre" dir="auto">${esc(x.text || `${x.name}\nIt goes with the message when you send it.`)}</pre></div>`, { cls: 'modal modal-sm', label: x.name, ret: el }); },
    r10TileText(app, el) { const all = tilesOf(app), i = +el.dataset.arg, x = all[i]; if (!x) return; all.splice(i, 1); const box = app.root.querySelector('[data-cp-in]'), v = box ? box.value : '';
      app.update('body'); const j = app.root.querySelector('[data-cp-in]'); if (j) { j.value = (v ? v + '\n' : '') + x.text; j.focus(); } app.toast('Put back in the box as text.'); },
    r10TileRm(app, el) { const all = tilesOf(app), i = +el.dataset.arg, x = all[i]; if (!x) return; all.splice(i, 1); if (!all.length) app.mem.r10clash = null; keep(app); app.toast(`Removed “${x.name || x.url || x.t}”.`, () => { all.splice(i, 0, x); keep(app); }); },
    r10RmCmd(app) { const c = app.mem.r10clash, box = app.root.querySelector('[data-cp-in]'); app.mem.r10clash = null; const v = box ? box.value.replace(new RegExp(`^\\s*/${c}\\b\\s*`), '') : ''; app.update('body'); const j = app.root.querySelector('[data-cp-in]'); if (j) { j.value = v; j.focus(); } },
    r10RmFiles(app) { tilesOf(app).length = 0; app.mem.r10clash = null; keep(app); const j = app.root.querySelector('[data-cp-in]'); j && j.focus(); }
  });
  need('own', 'r10TilePrev r10TileText r10TileRm r10RmCmd r10RmFiles');
  /* sending: a command that takes no attachments stops and asks; otherwise the tiles go with the message */
  const baseSend = A.cpSend;
  A.cpSend = (app, ...r) => { const tiles = tilesOf(app), box = app.root.querySelector('[data-cp-in]'), v = box ? box.value.trim() : '';
    const cmd = (/^\/(\w+)/.exec(v) || [])[1];
    if (tiles.length && cmd && NOATT.includes(cmd)) { app.mem.r10clash = cmd; keep(app); return; }
    if (tiles.length && v && box) box.value = `${v}\n${tiles.map(x => x.k === 'convo' ? `[linked: ${x.t}]` : x.k === 'link' ? x.url : `[${x.name}]`).join(' ')}`;
    const out = baseSend(app, ...r); const j = app.root.querySelector('[data-cp-in]'); if (tiles.length && v && (!j || !j.value.trim())) { tiles.length = 0; app.mem.r10clash = null; app.update('body'); } return out; };
  /* a long paste becomes a tile; a pasted address becomes a link tile; files picked on this page become tiles */
  document.addEventListener('paste', e => { const box = e.target && e.target.closest && e.target.closest('[data-cp-in]'); const app = GW.app; if (!box || !app || app.s.route !== 'convo') return;
    const txt = (e.clipboardData && e.clipboardData.getData('text/plain')) || ''; if (/^https?:\/\/\S+$/.test(txt.trim())) { e.preventDefault(); tilesOf(app).push({ k: 'link', url: txt.trim() }); keep(app); return; }
    if (txt.length < 300) return; e.preventDefault(); tilesOf(app).push({ k: 'paste', name: `Pasted text · ${txt.length.toLocaleString('en')} characters`, text: txt }); keep(app); app.toast('Long paste kept as an attachment. “Put it back as text” undoes it.'); }, true);
  const basePick = A.attachPick;
  A.attachPick = (app, el) => { if (app.s.route !== 'convo') return basePick(app, el); app.closePop(false); const f = document.createElement('input'); f.type = 'file'; f.multiple = true;
    f.addEventListener('change', () => { const n = [...f.files].slice(0, 10).map(x => x.name); if (!n.length) return; n.forEach(name => tilesOf(app).push({ k: 'file', name })); keep(app); app.toast(`Attached ${plural(n.length, 'file')}.`); }); f.click(); };
  /* 5. drag a conversation from the sidebar or All conversations into the box: a linked-conversation tile */
  const markDraggable = root => root && root.querySelectorAll('[data-act="sideOpen"], [data-act="cvOpen"]').forEach(x => { if (!x.closest('.r10-tile')) x.draggable = true; });
  const baseAR = P.afterRender; P.afterRender = function (...a) { const r = baseAR.apply(this, a); markDraggable(this.root); return r; };
  document.addEventListener('dragstart', e => { const row = e.target.closest && e.target.closest('[data-act="sideOpen"], [data-act="cvOpen"], [data-act="r10Link"]'); if (!row || !e.dataTransfer) return; e.dataTransfer.setData('text/x-gw-convo', row.dataset.arg); e.dataTransfer.effectAllowed = 'link'; });
  document.addEventListener('dragover', e => { const d = e.target.closest && e.target.closest('[data-r10-drop]'); if (d && e.dataTransfer && [...e.dataTransfer.types].includes('text/x-gw-convo')) { e.preventDefault(); d.classList.add('is-drop'); } });
  document.addEventListener('dragleave', e => { const d = e.target.closest && e.target.closest('[data-r10-drop]'); if (d) d.classList.remove('is-drop'); });
  document.addEventListener('drop', e => { const d = e.target.closest && e.target.closest('[data-r10-drop]'); if (!d || !e.dataTransfer) return; const id = e.dataTransfer.getData('text/x-gw-convo'); if (!id) return; e.preventDefault(); d.classList.remove('is-drop');
    A.r10Link(GW.app, { dataset: { arg: id } }); });
  A.r10Link = (app, el) => { const cur = (GW.allConvos || []).find(x => x.id === app.s.convo); if (!cur || !GW.ownConvo(cur)) { app.toast('Only the person who started this conversation can do this.'); return; } const id = el.dataset.arg, sc = (GW.convos || []).find(x => x.id === id), c = (GW.allConvos || []).find(x => x.id === id) || (sc && GW.convoOf ? GW.convoOf(sc) : null); if (!c || c.id === app.s.convo) return;
    const all = tilesOf(app); if (all.some(x => x.k === 'convo' && x.id === c.id)) return; all.push({ k: 'convo', id: c.id, t: c.t }); keep(app); app.toast(`Linked “${c.t}”. ${GW.agent(c.a) ? GW.agent(c.a).n : 'The Agent'} reads it with your message.`); };
  need('writer', 'r10Link');
  /* where a conversation comes from on this page: the box's + menu lists them; each row drags into the box, or a click links it */
  const basePlus = GW.pops.plus;
  GW.pops.plus = app => { const s = basePlus(app); if (app.s.route !== 'convo' || !GW.atLeast('writer')) return s;
    s.html = s.html.replace(/<\/div>\s*$/, `${GW.mi({ n: 'Link a conversation…', icon: 'link', act: 'r10LinkPick' })}</div>`); return s; };
  GW.pops.r10LinkPick = app => { const L = (GW.allConvos || []).filter(c => c.id !== app.s.convo && !c.arch && (GW.ownConvo(c) || !c.by || c.by !== GW.me)).slice(0, 12);
    return { label: 'Link a conversation', html: `<p class="t-12 muted pop-pad" style="padding-bottom:0">Drag one into the box, or pick it.</p><div class="pop-body">${L.map(c => `<button class="mi m-press" data-act="r10Link" data-arg="${esc(c.id)}" draggable="true">${GW.orb(c.a, 16)}<span class="mi-label" dir="auto">${esc(c.t)}</span></button>`).join('') || '<p class="muted t-12 pop-pad">No other conversations yet.</p>'}</div>` }; };
  A.r10LinkPick = (app, el) => { app.closePop(false); app.openPop('r10LinkPick', app.root.querySelector('[data-act="pop"][data-arg="plus"]') || el); };

  /* 3. the floating box moves by its grip (pointer) and by the arrow keys; Esc docks it */
  const clampPos = (app, wrap) => { const r = wrap.getBoundingClientRect(), p = app.mem.r10pos, W = innerWidth, H = innerHeight;
    if (r.left < 8) p.x += 8 - r.left; if (r.right > W - 8) p.x -= r.right - (W - 8); if (r.top < 8) p.y += 8 - r.top; if (r.bottom > H - 8) p.y -= r.bottom - (H - 8);
    wrap.style.setProperty('--r10-dx', p.x + 'px'); wrap.style.setProperty('--r10-dy', p.y + 'px'); };
  const setPos = (app, wrap, x, y) => { app.mem.r10pos = { x, y }; wrap.style.setProperty('--r10-dx', x + 'px'); wrap.style.setProperty('--r10-dy', y + 'px'); clampPos(app, wrap); };
  document.addEventListener('pointerdown', e => { const g = e.target.closest && e.target.closest('[data-r10-grip]'); if (!g) return; const app = GW.app, wrap = g.closest('.composer-wrap'), p0 = app.mem.r10pos || { x: 0, y: 0 }, sx = e.clientX, sy = e.clientY;
    e.preventDefault(); g.setPointerCapture && g.setPointerCapture(e.pointerId);
    const mv = ev => setPos(app, wrap, p0.x + ev.clientX - sx, p0.y + ev.clientY - sy), up = () => { g.removeEventListener('pointermove', mv); g.removeEventListener('pointerup', up); };
    g.addEventListener('pointermove', mv); g.addEventListener('pointerup', up); });
  document.addEventListener('keydown', e => { const g = e.target.closest && e.target.closest('[data-r10-grip]'); if (!g) return; const app = GW.app, wrap = g.closest('.composer-wrap'), p = app.mem.r10pos || { x: 0, y: 0 }, step = e.shiftKey ? 64 : 16;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (d) { e.preventDefault(); setPos(app, wrap, p.x + d[0], p.y + d[1]); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); A.cpFloat(app); } });

  /* ── 7–8. Kanban bulk bar: Select all visible; Give to an Agent with "Reclaim first" and Apply ── */
  const RUNNING = ['In progress', 'Review'];
  const baseBulkPop = GW.pops.r7KBulk;
  GW.pops.r7KBulk = (app, a, arg) => { if (!arg || arg.k !== 'agent') return baseBulkPop(app, a, arg);
    const g = (app.mem.r10give = app.mem.r10give || { a: null, reclaim: true }), n = (app.mem.ksel || []).length;
    return { label: 'Give to an Agent', html: `<div class="pop-body" role="radiogroup" aria-label="Give to">${GW.agents.map(x => `<button class="mi m-press" role="radio" aria-checked="${g.a === x.id}" data-act="r10GivePick" data-arg="${x.id}">${GW.orb(x.id, 16)}<span class="mi-label">${esc(x.n)}</span>${g.a === x.id ? icon('checksq', 14) : ''}</button>`).join('')}
      <div class="r10-give"><button class="r10-sw m-press" role="switch" aria-checked="${g.reclaim}" data-act="r10GiveReclaim"><span class="grow"><span class="t-13">Reclaim first</span><span class="muted t-12">A task another Agent is running goes back to Ready before it changes hands.</span></span><span class="switch" aria-hidden="true"></span></button>
      <button class="btn btn-solid m-press r10-apply" data-act="r10GiveApply"${g.a ? '' : ' disabled'}>Apply to ${plural(n, 'task')}</button></div></div>` }; };
  Object.assign(A, {
    r10GivePick(app, el) { (app.mem.r10give = app.mem.r10give || { reclaim: true }).a = el.dataset.arg; app.refreshPop(); },
    r10GiveReclaim(app) { const g = (app.mem.r10give = app.mem.r10give || { reclaim: true }); g.reclaim = !g.reclaim; app.refreshPop(); },
    r10GiveApply(app) { const g = app.mem.r10give || {}, ids = (app.mem.ksel || []).slice(); if (!g.a || !ids.length) return;
      const snap = ids.map(id => GW.tasks.find(t => t.id === id)).filter(Boolean).map(t => [t, { col: t.col, a: t.a }]); let back = 0, kept = 0;
      snap.forEach(([t]) => { const busy = t.a && t.a !== g.a && RUNNING.includes(t.col); if (busy && !g.reclaim) { kept++; return; } if (busy) { t.col = 'Ready'; back++; } t.a = g.a; });
      app.closePop(false); app.mem.ksel = []; app.update('head', 'body');
      app.toast(`Given to ${GW.agent(g.a).n}: ${plural(snap.length - kept, 'task')}${back ? ` · ${back} reclaimed first` : ''}${kept ? ` · ${kept} still running kept ${kept === 1 ? 'its' : 'their'} Agent` : ''}.`, () => { snap.forEach(([t, o]) => Object.assign(t, o)); app.update('body'); }); },
    r10SelAll(app) { const ids = [...app.root.querySelectorAll('#app article.task[data-arg]')].filter(x => x.getClientRects().length).map(x => x.dataset.arg); app.mem.ksel = [...new Set(ids)]; app.update('body'); app.toast(`${plural(app.mem.ksel.length, 'task')} selected.`); }
  });
  need('writer', 'r10GivePick r10GiveReclaim r10GiveApply r10SelAll');

  /* ── 9–10 and "Send answer": the task window answers in place, continues after a failure and shows its children's results ── */
  GW.taskAsk = GW.taskAsk || { t8: { who: 'ads', q: 'Split January’s budget 60/40 between Meta and Google, or 50/50?', opts: ['60/40', '50/50'] } };
  GW.taskFail = GW.taskFail || { t9: { step: 'Step 3 of 5: read last quarter’s search terms', why: 'Google Ads refused the sign-in at 09:40.' } };
  GW.taskResult = GW.taskResult || { t11: '6 competitors priced; our courses sit 12 % under the average.' };
  const seedKids = () => { const t11 = GW.tasks.find(t => t.id === 't11'), t3 = GW.tasks.find(t => t.id === 't3'); if (t11 && !t11.parent) t11.parent = 't6'; if (t3 && !t3.parent) t3.parent = 't6'; };
  seedKids();
  const baseK = S.kanban.body;
  S.kanban.body = app => { let h = baseK(app); const n = (app.mem.ksel || []).length;
    if (n) h = h.replace(/(<div class="bulk" role="toolbar"[^>]*><span class="semi">[^<]*<\/span>)/, `$1<button class="btn btn-sm m-press" data-act="r10SelAll">Select all visible</button>`);
    const t = GW.tasks.find(x => x.id === app.s.task); if (!t) return h;
    const can = GW.atLeast('writer'), d = (GW.taskDetail || {})[t.id] || {}, parts = [];
    const ask = GW.taskAsk[t.id];
    if (ask) { const ag = GW.agent(ask.who) || { n: 'The Agent' }, pick = (app.mem.r10ans || {})[t.id];
      parts.push(`<section class="sec r10-ask"><div class="sec-head">${GW.orb(ask.who, 16)}<h3>Question from ${esc(ag.n)}</h3></div><div class="sec-body"><p dir="auto">${esc(ask.q)}</p>${ask.answer ? `<p class="t-12 ink2">${icon('check', 12)} ${esc(GW.nameOf ? GW.nameOf(ask.by) : ask.by)} answered: “${esc(ask.answer)}”. ${esc(ag.n)} carries on.</p>`
        : can ? `<div class="ag-chips" role="radiogroup" aria-label="Answer">${ask.opts.map(o => `<button class="chip m-press" role="radio" aria-checked="${pick === o}" data-act="r10AnsPick" data-arg="${esc(o)}">${esc(o)}</button>`).join('')}</div><label class="sr-only" for="r10-ans">Or write the answer</label><textarea class="textarea" id="r10-ans" rows="2" placeholder="Or write the answer…" data-r10-ans></textarea><div class="od-row"><button class="btn btn-sm btn-solid m-press" data-act="r10Answer" data-arg="${t.id}">Send answer</button></div>`
        : `<p class="muted t-12">A Contributor or above answers it.</p>`}</div></section>`); }
    const fail = GW.taskFail[t.id];
    if (fail) parts.push(`<section class="sec r10-fail"><div class="sec-head">${icon('info')}<h3>The run failed</h3></div><div class="sec-body"><p class="t-12">${esc(fail.step)}. ${esc(fail.why)}</p>${can ? `<div class="od-row ag-wrap"><button class="btn btn-sm btn-solid m-press" data-act="r10Continue" data-arg="${t.id}">Continue after the failure</button><button class="btn btn-sm m-press" data-act="r10Restart" data-arg="${t.id}">Start over</button></div>` : ''}</div></section>`);
    const kids = GW.tasks.filter(x => x.parent === t.id);
    if (kids.length) { const done = kids.filter(x => x.col === 'Done').length;
      parts.push(`<section class="sec r10-kids"><div class="sec-head">${icon('kanban')}<h3>Child results</h3><span class="muted t-12">${done} of ${kids.length} done</span></div><div class="sec-body">${kids.map(k => `<div class="ag-row">${k.a ? GW.orb(k.a, 16) : icon('user', 14)}<span class="grow"><span dir="auto">${esc(k.t)}</span><br><span class="t-12 ${k.col === 'Done' ? 'ink2' : 'muted'}">${k.col === 'Done' ? esc(GW.taskResult[k.id] || 'Done, with no result written.') : `No result yet · ${esc(k.col)}`}</span></span><button class="btn btn-sm m-press" data-act="openTaskId" data-arg="${k.id}">Open</button></div>`).join('')}</div></section>`); }
    if (t.spec) h = h.replace(/(<dt>Assignee<\/dt><dd>[\s\S]*?<\/dd>)/, `$1<dt>Specifier</dt><dd>${GW.orb(t.spec, 16)}<span class="t-12">${esc((GW.agent(t.spec) || {}).n || t.spec)}</span></dd>`);
    if (!parts.length) return h;
    const at = h.indexOf('<section class="sec"><div class="tabs" role="tablist" aria-label="Task talk"');
    return at < 0 ? h : h.slice(0, at) + parts.join('') + h.slice(at); };
  Object.assign(A, {
    r10AnsPick(app, el) { (app.mem.r10ans = app.mem.r10ans || {})[app.s.task] = el.dataset.arg; app.update('body'); },
    r10Answer(app, el) { const id = el.dataset.arg, ask = GW.taskAsk[id], t = GW.tasks.find(x => x.id === id); if (!ask || ask.answer || !t) return;
      const box = app.root.querySelector('[data-r10-ans]'), v = (box && box.value.trim()) || (app.mem.r10ans || {})[id]; if (!v) { app.toast('Pick an answer or write one first.'); box && box.focus(); return; }
      ask.answer = v; ask.by = GW.me; const d = GW.taskDetail && GW.taskDetail[id], cm = { who: GW.me, time: 'now', text: `Answer: ${v}` }; if (d && d.comments) d.comments.push(cm);
      app.update('body'); app.toast(`Sent. ${(GW.agent(ask.who) || {}).n || 'The Agent'} carries on with “${v}”.`, () => { ask.answer = null; if (d && d.comments) d.comments.splice(d.comments.indexOf(cm), 1); app.update('body'); }); },
    r10Continue(app, el) { const id = el.dataset.arg, t = GW.tasks.find(x => x.id === id), f = GW.taskFail[id]; if (!t || !f) return; const old = t.col; delete GW.taskFail[id]; t.col = 'In progress';
      app.update('body'); app.toast(`Continuing from ${f.step.split(':')[0].toLowerCase()}. The steps before it stay done.`, () => { GW.taskFail[id] = f; t.col = old; app.update('body'); }); },
    r10Restart(app, el) { const id = el.dataset.arg, t = GW.tasks.find(x => x.id === id), f = GW.taskFail[id]; if (!t || !f) return; const old = t.col; delete GW.taskFail[id]; t.col = 'Ready';
      app.update('body'); app.toast('Back in Ready. It starts again from step 1.', () => { GW.taskFail[id] = f; t.col = old; app.update('body'); }); }
  });
  need('writer', 'r10AnsPick r10Answer r10Continue r10Restart');

  /* the New task form: a Specifier (the Agent that writes the task out in full before it starts) */
  const baseNew = A.newTask;
  A.newTask = (app, ...r) => { const out = baseNew(app, ...r); const w = app.modal && app.modal.wrap, ag = w && w.querySelector('#nt-a'); if (!ag || w.querySelector('#nt-sp')) return out;
    const row = ag.closest('.od-row'), f = document.createElement('div'); f.className = 'od-field';
    f.innerHTML = `<label class="field-label" for="nt-sp">Specifier</label><select class="input" id="nt-sp"><option value="">None: it starts as written</option>${GW.agents.map(a => `<option value="${a.id}">${esc(a.n)} writes it out first</option>`).join('')}</select>`;
    row.after(f); return out; };
  const baseSave = A.ntSave;
  A.ntSave = (app, ...r) => { const sp = app.modal && app.modal.wrap.querySelector('#nt-sp'), v = sp ? sp.value : '', before = GW.tasks[0]; const out = baseSave(app, ...r); if (v && GW.tasks[0] !== before) { GW.tasks[0].spec = v; app.update('body'); } return out; };

  /* ── 11. Plan board key "@": the mention picker on the hovered or focused card's comment box ── */
  window.addEventListener('keydown', e => { const app = GW.app; if (e.key !== '@' || !app || app.s.route !== 'plan' || app.cmdk || app.modal || (GW.isTyping && GW.isTyping(e))) return;
    if (GW.viewOf && GW.viewOf() !== 'board') return;
    const a = document.activeElement, t = (a && a.closest && a.closest('#app .card[data-card]')) || app.root.querySelector('.card[data-card]:hover'); if (!t) return;
    e.preventDefault(); e.stopImmediatePropagation(); A.r10Mention(app, { dataset: { arg: t.dataset.card } }); }, true);
  A.r10Mention = (app, el) => { const id = el.dataset.arg; app.mem.cmFocus = true; app.mem.cmDraft = '@'; app.go('plan', { card: id });
    setTimeout(() => { const cm = app.root.querySelector('[data-comment]'); if (!cm) return; cm.value = '@'; cm.focus(); cm.setSelectionRange(1, 1); app.openPop('mentions', cm, { q: '', target: 'comment', inline: true }); }, 60); };
  need('comment', 'r10Mention');

  /* ── 12. Touch: press and hold, then drag a card, a list, a Kanban task or a Calendar chip. The Move popover stays the other way. ── */
  let hold = null, eat = false;
  const isTouch = e => e.pointerType === 'touch';
  window.addEventListener('pointerdown', e => { if (!isTouch(e)) return; const app = GW.app; if (!app || e.target.closest('input, textarea, select, a, .task-sel') || (e.target.closest('button:not(.vw-chip)') && !e.target.closest('#app article.task'))) return;
    const r = app.s.route, card = r === 'plan' && e.target.closest('#app .card[data-card]:not(.card-sep)'), head = r === 'plan' && e.target.closest('#app .list[data-list] .list-head, #app .list[data-list] > header'),
      task = r === 'kanban' && e.target.closest('#app article.task'), chip = e.target.closest('#app [data-chip][draggable="true"]');
    const kind = chip ? 'chip' : card ? 'card' : head ? 'list' : task ? 'task' : null; if (!kind) return;
    e.stopPropagation(); /* the mouse handlers wait: on touch, only a hold starts a drag */
    const el = chip || card || (head && head.closest('.list[data-list]')) || task;
    hold = { kind, el, x: e.clientX, y: e.clientY, on: false, timer: setTimeout(() => lift(app), 450) }; }, true);
  const lift = app => { if (!hold) return; hold.on = true; hold.el.classList.add('r10-held');
    if (hold.kind === 'card') { GW.board.start(app, hold.el, hold.x, hold.y); if (!GW.board.drag) { hold.el.classList.remove('r10-held'); hold = null; } }
    else if (hold.kind === 'chip') { const dt = new DataTransfer(); hold.dt = dt; hold.el.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt })); }
    else if (hold.kind === 'list' && !GW.can('editCards')) { app.toast(GW.refusal('editCards')); hold.el.classList.remove('r10-held'); hold = null; }
    else if (hold.kind === 'task' && !GW.atLeast('writer')) { app.toast('Viewers read here. This needs a Contributor or above.'); hold.el.classList.remove('r10-held'); hold = null; } };
  window.addEventListener('pointermove', e => { if (!hold || !isTouch(e)) return; if (!hold.on) { if (Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 10) { clearTimeout(hold.timer); hold = null; } return; } /* moved first: a scroll */
    e.stopPropagation(); if (hold.kind === 'card' && GW.board.drag) GW.board.move(e.clientX, e.clientY);
    if (hold.kind === 'chip') { const u = document.elementFromPoint(e.clientX, e.clientY), d = u && u.closest('[data-day]'); if (d) d.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: hold.dt })); } }, true);
  window.addEventListener('touchmove', e => { if (hold && hold.on) e.preventDefault(); }, { passive: false, capture: true });
  const drop = e => { if (!hold) return; const h = hold; hold = null; clearTimeout(h.timer); h.el.classList.remove('r10-held'); if (!h.on) return; e.stopPropagation(); eat = true; setTimeout(() => { eat = false; }, 350);
    const app = GW.app, u = document.elementFromPoint(e.clientX, e.clientY);
    if (h.kind === 'card') { if (GW.board.drag) { GW.board.suppressClick = true; setTimeout(() => { GW.board.suppressClick = false; }, 0); GW.board.end(e.type === 'pointerup'); } return; }
    if (h.kind === 'chip') { const d = u && u.closest('[data-day]'); if (d) d.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: h.dt })); h.el.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: h.dt })); return; }
    if (h.kind === 'list') { const t = u && u.closest('[data-list]'), to = t && GW.lists.findIndex(l => l.id === t.dataset.list); if (t && to >= 0 && t.dataset.list !== h.el.dataset.list) A.r9ListDrop(app, { dataset: { arg: `${h.el.dataset.list}|${to}` } }); return; }
    if (h.kind === 'task') { const c = u && u.closest('#app .kcol, [data-kcol]'), col = c && (c.dataset.kcol || (c.getAttribute('aria-label') || '').split(',')[0].trim()); if (col) A.r9TaskDrop(app, { dataset: { arg: `${h.el.dataset.arg}|${col}` } }); } };
  window.addEventListener('pointerup', drop, true); window.addEventListener('pointercancel', drop, true);
  window.addEventListener('click', e => { if (eat) { e.stopPropagation(); e.preventDefault(); eat = false; } }, true);
  window.addEventListener('contextmenu', e => { if (hold) e.preventDefault(); }, true);
  /* ── weak home: the Power-Up admin portal, a real page in Settings › Add-ons ── */
  GW.customPU = GW.customPU || [{ id: 'cpu1', n: 'PQ course links', url: 'https://pqlearn.example/powerup/connector.html', caps: ['Card buttons', 'Card badges'], key: 'pu_live_8f2c…41d', by: 'omar', made: 'Nov 30', boards: 1 }];
  const CAPS = ['Card buttons', 'Card badges', 'Card back section', 'Board buttons', 'Attachment previews', 'Show settings'];
  const baseAddons = ST.sec.addons;
  ST.sec.addons = app => { const s = (app.mem.st = app.mem.st || {}), admin = GW.atLeast('admin'), f = s.r10pu;
    const rows = GW.customPU.map((p, i) => `<div class="st-hub"><div class="od-row"><span class="semi grow">${esc(p.n)}</span><span class="muted t-12">${plural(p.boards, 'board')} · made ${esc(p.made)}</span></div><p class="t-12 ink2 od-truncate" title="${esc(p.url)}">Connector: ${esc(p.url)}</p><p class="t-12">${p.caps.map(c => `<span class="tag">${esc(c)}</span>`).join(' ')}</p><p class="t-12">API key: <code>${esc(p.key)}</code></p>
      ${admin ? `<div class="od-row ag-wrap"><button class="btn btn-sm m-press" data-act="r10PuKey" data-arg="${i}">New API key</button><button class="btn btn-sm btn-danger m-press" data-act="r10PuDel" data-arg="${i}">Delete</button></div>` : ''}</div>`).join('') || U.empty('No custom Power-Ups yet.');
    const form = f ? `<div class="ag-setup"><label class="field-label" for="r10pu-n">Name</label><input class="input" id="r10pu-n" data-r10pu="n" value="${esc(f.n || '')}"><label class="field-label" for="r10pu-u">Connector address (iframe)</label><input class="input" id="r10pu-u" data-r10pu="url" placeholder="https://…/connector.html" value="${esc(f.url || '')}">
      <p class="field-label">What it may add</p><div class="ag-chips">${CAPS.map(c => `<button class="chip m-press" aria-pressed="${(f.caps || []).includes(c)}" data-act="r10PuCap" data-arg="${esc(c)}">${esc(c)}</button>`).join('')}</div>${f.err ? `<p class="bad-ink t-12" role="alert">${esc(f.err)}</p>` : ''}
      <div class="od-row"><button class="btn btn-solid m-press" data-act="r10PuSave">Make the Power-Up</button><button class="btn m-press" data-act="r10PuCancel">Cancel</button></div></div>` : '';
    return baseAddons(app) + U.sec('Power-Up admin portal', `<p class="ink2 t-12">Power-Ups PQ Learning made for its own boards. Each shows under Power-Ups › Custom on every board, and a board Admin turns it on.</p>${rows}${admin ? (f ? form : `<div class="od-row"><button class="btn btn-fill m-press" data-act="r10PuNew">${icon('plus', 14)}New Power-Up</button></div>`) : '<p class="muted t-12">Only an Administrator makes or changes custom Power-Ups.</p>'}`, { icon: 'plug', id: 'pu-portal' }); };
  const puForm = app => (app.mem.st = app.mem.st || {}).r10pu;
  const readForm = () => { const v = {}; document.querySelectorAll('[data-r10pu]').forEach(i => { v[i.dataset.r10pu] = i.value; }); return v; };
  Object.assign(A, {
    r10PuNew(app) { app.mem.st.r10pu = { caps: ['Card buttons'] }; ST.redrawKeep(app); setTimeout(() => { const n = document.getElementById('r10pu-n'); n && n.focus(); }, 30); },
    r10PuCancel(app) { app.mem.st.r10pu = null; ST.redrawKeep(app); },
    r10PuCap(app, el) { const f = puForm(app); if (!f) return; Object.assign(f, readForm()); const c = el.dataset.arg; f.caps = f.caps.includes(c) ? f.caps.filter(x => x !== c) : f.caps.concat(c); ST.redrawKeep(app); },
    r10PuSave(app) { const f = puForm(app); if (!f) return; Object.assign(f, readForm());
      f.err = !f.n || !f.n.trim() ? 'Give it a name.' : !/^https:\/\/\S+$/.test(f.url || '') ? 'The connector address starts with https://.' : !f.caps.length ? 'Pick at least one thing it may add.' : null;
      if (f.err) { ST.redrawKeep(app); return; } const p = { id: 'cpu' + Date.now().toString(36), n: f.n.trim(), url: f.url, caps: f.caps, key: 'pu_live_' + Math.random().toString(36).slice(2, 6) + '…' + Math.random().toString(36).slice(2, 5), by: GW.me, made: 'Today', boards: 0 };
      GW.customPU.push(p); app.mem.st.r10pu = null; ST.redrawKeep(app); app.toast(`Made “${p.n}”. Board Admins find it under Power-Ups › Custom.`, () => { GW.customPU.splice(GW.customPU.indexOf(p), 1); ST.redrawKeep(app); }); },
    r10PuKey(app, el) { const p = GW.customPU[+el.dataset.arg]; if (!p) return; const old = p.key; p.key = 'pu_live_' + Math.random().toString(36).slice(2, 6) + '…' + Math.random().toString(36).slice(2, 5); ST.redrawKeep(app); app.toast('New API key made. The old one stopped working.', () => { p.key = old; ST.redrawKeep(app); }); },
    r10PuDel(app, el) { const i = +el.dataset.arg, p = GW.customPU[i]; if (!p) return; GW.customPU.splice(i, 1); ST.redrawKeep(app); app.toast(`Deleted “${p.n}”.`, () => { GW.customPU.splice(i, 0, p); ST.redrawKeep(app); }); }
  });
  need('admin', 'r10PuNew r10PuCancel r10PuCap r10PuSave r10PuKey r10PuDel');
  /* Power-Ups › Custom lists them, and opens the portal */
  GW.r10PuCustom = () => `<h2 class="t-16 semi" tabindex="-1">Custom Power-Ups</h2>${GW.customPU.map(p => `<div class="st-hub"><div class="od-row"><span class="semi grow">${esc(p.n)}</span><span class="muted t-12">by ${esc(GW.people[p.by] ? GW.people[p.by].n : p.by)}</span></div><p class="t-12">${p.caps.map(c => `<span class="tag">${esc(c)}</span>`).join(' ')}</p></div>`).join('') || '<p class="muted">PQ Learning has no custom Power-Ups yet.</p>'}${GW.atLeast('admin') ? '<button class="btn btn-fill m-press" data-act="r10PuPortal">Open the Power-Up admin portal</button>' : '<p class="muted t-12">An Administrator makes them in Settings › Add-ons › Power-Up admin portal.</p>'}`;
  A.r10PuPortal = app => { app.closeAll && app.closeAll(); GW.st.open(app, 'addons'); setTimeout(() => { const s = document.getElementById('pu-portal'); s && s.scrollIntoView({ block: 'start' }); }, 60); };
})();
