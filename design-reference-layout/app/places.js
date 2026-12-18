/* gtmworks · round 5 · pages: Activity log, All conversations, Files (the Library), a routine's run page, the file
   preview, and Import a board. Each is a PAGE (round-5 rule): its own address, filters in one bar, a list sized to it. */
(function () {
  const GW = window.GW, A = GW.acts, S = GW.screens, esc = GW.esc, icon = GW.icon, U = GW.u;
  const M = app => (app.mem.pl = app.mem.pl || {});
  const redraw = app => app.update('body', 'head');
  const head = (t, extra = '') => `<div class="ph-left"><h1 class="ph-title">${t}</h1></div><div class="ph-right">${extra}</div>`;
  const page = inner => `<div class="ag-page r5-page"><div class="ag-in r5-in">${inner}</div></div>`;
  const chip = (label, act, arg) => `<span class="chip r5-chip">${esc(label)}<button class="btn btn-icon btn-sm m-press" data-act="${act}" data-arg="${esc(arg)}" aria-label="Remove the filter ${esc(label)}">${icon('x', 12)}</button></span>`;

  /* ═════ Activity log ═════ */
  const D = (d, t) => `${d} · ${t}`;
  GW.logLines = [
    ['Today', '10:42', 'agent:copy', 'Cards', 'Copywriter moved “December course launch email” to Review', 'card'], ['Today', '10:41', 'auto', 'Apps', 'gtmworks retried an OpenAI request on the next account', 'app:OpenAI'],
    ['Today', '10:12', 'agent:lead', 'Cards', 'Lead added the website lead “Salma Fathy” to Triage', 'card'], ['Today', '09:58', 'auto', 'Routines', 'Routine “Newsletter draft” didn’t finish: folder not found', 'routine:rt3'],
    ['Today', '09:40', 'agent:copy', 'Files', 'Copywriter kept a checkpoint before editing landing/index.html', 'agent:copy'], ['Today', '09:12', 'mona', 'Members', 'Mona signed in', 'member:mona'],
    ['Today', '08:30', 'auto', 'Routines', 'Routine “Morning plan” ran for Lead', 'routine:rt1'], ['Yesterday', '17:20', 'omar', 'Settings', 'Omar changed Lead’s effort to medium', 'agent:lead'],
    ['Yesterday', '16:10', 'agent:copy', 'Memory', 'Copywriter saved a memory note', 'agent:copy'], ['Yesterday', '11:02', 'omar', 'Agents', 'Omar gave Karim access to SEO Writer', 'member:karim'],
    ['Yesterday', '09:00', 'agent:ads', 'Apps', 'Ads Analyst read Meta Ads spend', 'app:Meta Ads'], ['Dec 15', '15:30', 'karim', 'Cards', 'Karim attached course photos to “Year-end checklist”', 'card'],
    ['Dec 15', '10:00', 'auto', 'Automation', 'Rule “Due tomorrow nudge” commented on “VAT deadlines reel”', 'card'], ['Dec 14', '09:00', 'auto', 'Routines', 'Routine “Monday sort” sorted Brief & Copy', 'routine:rt1'],
    ['Dec 12', '11:40', 'mona', 'Automation', 'Mona ran “Sort Brief & Copy by due date”', 'card'], ['Dec 12', '10:05', 'omar', 'Settings', 'Omar allowed Ads Analyst to change a Meta ad budget up to EGP 2,000', 'agent:ads'],
    ['Dec 10', '16:00', 'auto', 'Routines', 'Routine “Newsletter draft” didn’t finish', 'routine:rt3'], ['Dec 10', '09:14', 'auto', 'Automation', 'Rule “Published is done” marked a card complete', 'card'],
    ['Dec 2', '18:30', 'omar', 'Members', 'Omar added Mona as Manager', 'member:mona'], ['Nov 30', '18:00', 'agent:lead', 'Routines', 'Lead sent the November numbers by email', 'routine:rt5']
  ];
  const isToday = l => l[0] === 'Today', inDays = (l, n) => ({ Today: 0, Yesterday: 1, 'Dec 15': 2, 'Dec 14': 3, 'Dec 12': 5, 'Dec 10': 7, 'Dec 2': 15, 'Nov 30': 17 }[l[0]] <= n);
  const ISO = { Today: '2026-12-17', Yesterday: '2026-12-16', 'Dec 15': '2026-12-15', 'Dec 14': '2026-12-14', 'Dec 12': '2026-12-12', 'Dec 10': '2026-12-10', 'Dec 2': '2026-12-02', 'Nov 30': '2026-11-30' };
  S.log = {
    title: 'Activity log', noPanel: true, mtitle: () => 'Activity log',
    head: () => head('Activity log', `<span class="muted t-12">Nothing in the log is ever deleted, not even by an Administrator.</span>`),
    body(app) {
      const s = M(app), who = s.who || 'everyone', kind = s.kind || 'all', per = s.per || 'all', pg = s.pg || 0, q = GW.r4q('log').toLowerCase();
      const rows = GW.logLines.filter(l => (who === 'everyone' || (who === 'people' ? !/^(agent|auto)/.test(l[2]) : who === 'agents' ? /^agent/.test(l[2]) : who === 'auto' ? l[2] === 'auto' : who.startsWith('about:') ? (l[2] === 'agent:' + who.slice(6) || l[5] === 'agent:' + who.slice(6) || l[4].includes(GW.agent(who.slice(6)).n)) : true))
        && (kind === 'all' || l[3] === kind) && (per === 'all' || (per === 'today' ? isToday(l) : per === '7' ? inDays(l, 7) : per === '30' ? inDays(l, 30) : (!s.from || ISO[l[0]] >= s.from) && (!s.to || ISO[l[0]] <= s.to))) && (!q || l[4].toLowerCase().includes(q)));
      const size = 8, shown = rows.slice(pg * size, pg * size + size), days = [...new Set(shown.map(l => l[0]))];
      const link = l => { const [k, v] = l[5].split(':'); return k === 'routine' ? `<button class="linkbtn" data-act="runOpen" data-arg="${v}">Open the routine</button>` : k === 'agent' ? `<button class="linkbtn" data-act="agOpen" data-arg="${v}|log">Open ${esc(GW.agent(v).n)}</button>` : k === 'member' ? `<button class="linkbtn" data-act="stOpen" data-arg="members">Open Members</button>` : k === 'app' ? `<button class="linkbtn" data-act="stOpen" data-arg="apps">Open ${esc(v)}</button>` : `<button class="linkbtn" data-act="nav" data-arg="plan">Open the board</button>`; };
      const face = w => (w === 'auto' ? `<span class="r5-auto" title="gtmworks (automatic)">${icon('bolt', 12)}</span>` : w.startsWith('agent:') ? GW.orb(w.slice(6), 20) : GW.av(w, 20));
      return page(`<p class="ink2">Everything that changed at ${esc(GW.company.name)}.</p>
        <div class="r5-bar"><div class="od-field">${U.sel('lg-who', 'Who', [['everyone', 'Everyone'], ['people', 'People'], ['agents', 'Agents'], ...GW.agents.map(a => ['about:' + a.id, `Everything about ${a.n}`]), ['auto', 'gtmworks (automatic)']], who, 'pl.who')}</div><div class="od-field">${U.sel('lg-kind', 'Kind', [['all', 'Every kind'], ...['Cards', 'Routines', 'Automation', 'Agents', 'Memory', 'Files', 'Apps', 'Members', 'Settings'].map(k => [k, k])], kind, 'pl.kind')}</div><div class="od-field">${U.sel('lg-per', 'Period', [['all', 'All time'], ['today', 'Today'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['range', 'Chosen range']], per, 'pl.per')}</div>${per === 'range' ? `${U.field('lg-from', 'From', s.from || '2026-12-10', 'pl.from', { type: 'date' })}${U.field('lg-to', 'To', s.to || '2026-12-17', 'pl.to', { type: 'date' })}` : ''}<div class="od-field"><label class="field-label" for="lb-log">Search</label><input class="input input-sm" type="search" id="lb-log" placeholder="Search the log" value="${esc(GW.r4q('log'))}" data-q="log"></div>${who !== 'everyone' || kind !== 'all' || per !== 'all' || q ? `<button class="btn btn-sm m-press r5-bar-end" data-act="logAll">Show everything</button>` : ''}</div>
        <p class="muted t-12" aria-live="polite">${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}${rows.length > size ? ` · ${pg * size + 1}–${Math.min(rows.length, pg * size + size)} shown` : ''}</p>
        ${days.map(d => `<section class="r5-day"><h2 class="field-label">${d}</h2>${shown.filter(l => l[0] === d).map(l => `<div class="ag-row r5-logrow">${face(l[2])}<span class="grow"><span>${esc(l[4])}</span><br><span class="muted t-12">${l[1]} · ${esc(l[3])}</span></span>${link(l)}</div>`).join('')}</section>`).join('') || U.empty('Nothing matches. Show everything to see the whole log.', `<button class="btn btn-sm m-press" data-act="logAll">Show everything</button>`)}
        <div class="od-row">${pg > 0 ? `<button class="btn m-press" data-act="logPage" data-arg="0">Back to the newest</button>` : ''}${rows.length > (pg + 1) * size ? `<button class="btn m-press" data-act="logPage" data-arg="${pg + 1}">Older entries</button>` : ''}</div>`);
    }
  };

  /* ═════ All conversations ═════ */
  GW.allConvos = [
    { id: 'c1', t: 'Q1 content plan', a: 'lead', line: 'Lead: themes by month are ready for your OK.', time: 'Mon', created: 1, tok: 550, st: 'Idle' }, { id: 'c2', t: 'Meta ads budget split', a: 'ads', line: 'Ads Analyst: waiting for your OK on EGP 18,000.', time: '10:42', created: 6, tok: 224, st: 'Waiting on you' },
    { id: 'c3', t: 'Rewrite the course landing page', a: 'copy', line: 'Copywriter asks to write landing/index.html.', time: '09:15', created: 5, tok: 795, st: 'Waiting on you' }, { id: 'c4', t: 'December newsletter outline', a: 'lead', line: 'You: keep it to five sections.', time: 'Yesterday', created: 4, tok: 105, st: 'Idle' },
    { id: 'c5', t: 'Keyword list for VAT articles', a: 'seo', line: 'SEO Writer: 42 keywords, 12 worth writing.', time: 'Dec 15', created: 3, tok: 188, st: 'Idle' }, { id: 'c6', t: 'Reel scripts for January', a: 'copy', line: 'Copywriter: three hooks for each reel.', time: 'Dec 12', created: 2, tok: 310, st: 'Idle' },
    { id: 'c7', t: 'Google Ads setup', a: 'ads', line: 'Ads Analyst: needs your sign-in.', time: 'Dec 10', created: 0, tok: 62, st: 'Waiting on you' }, { id: 'c8', t: 'Year-end webinar brief', a: 'lead', line: 'Archived on Nov 30.', time: 'Nov 28', created: -1, tok: 140, st: 'Idle', arch: true },
    { id: 'c9', t: 'Old pricing test', a: 'copy', line: 'Archived on Nov 20.', time: 'Nov 18', created: -2, tok: 90, st: 'Idle', arch: true },
    { id: 'c10', t: 'What the course page should say', a: 'lead', line: 'Lead: here are three headlines to choose from.', time: 'Dec 14', created: 2.5, tok: 46, st: 'Idle', by: 'karim' }
  ];
  GW.allConvos.forEach(c => { c.by = c.by || 'omar'; });
  S.conversations = {
    title: 'All conversations', noPanel: true, mtitle: () => 'All conversations',
    head: () => head('All conversations', `${GW.atLeast('writer') ? `<button class="btn m-press" data-act="cvImport">${icon('upload')}<span class="ph-label">Import from Claude Code or Codex</span></button>` : ''}`),
    body(app) {
      const s = M(app), seg = s.seg || 'current', q = GW.r4q('cv').toLowerCase(), st = s.cvSt || 'all', ag = s.cvAg || 'all', sort = GW.r4.sort.cv || 'updated', sel = s.sel || [];
      const base = GW.allConvos.filter(c => seg === 'both' || (seg === 'archived') === !!c.arch);
      const rows = base.filter(c => (!q || (c.t + c.line).toLowerCase().includes(q)) && (st === 'all' || c.st === st) && (ag === 'all' || c.a === ag)).sort((x, y) => sort === 'created' ? y.created - x.created : sort === 'tokens' ? y.tok - x.tok : 0);
      const n = s.more ? rows.length : Math.min(rows.length, 6), cur = GW.allConvos.filter(c => !c.arch).length, arc = GW.allConvos.length - cur;
      return page(`<div class="r5-bar">${U.seg('Show', [['current', `Current · ${cur}`], ['archived', `Archived · ${arc}`], ['both', `Both · ${cur + arc}`]], seg, 'pl.seg')}<div class="od-field r5-grow"><label class="sr-only" for="lb-cv">Search conversations</label><input class="input input-sm" type="search" id="lb-cv" placeholder="Search conversations" value="${esc(GW.r4q('cv'))}" data-q="cv"></div>${U.sel('cv-st', 'Status', [['all', 'Every status'], ['Running', 'Running'], ['Waiting on you', 'Waiting on you'], ['Idle', 'Idle']], st, 'pl.cvSt', false, true)}${U.sel('cv-ag', 'Agent', [['all', 'Every agent'], ...GW.agents.map(a => [a.id, a.n])], ag, 'pl.cvAg', false, true)}${U.sel('cv-sort', 'Sort', [['updated', 'Updated'], ['created', 'Created'], ['tokens', 'Tokens used']], sort, 'sort.cv', false, true)}${rows.some(c => GW.ownConvo(c)) ? `<button class="btn btn-sm m-press" data-act="cvSelect" aria-pressed="${!!s.selecting}">${s.selecting ? 'Done selecting' : 'Select several'}</button>` : ''}</div>
        ${st !== 'all' || ag !== 'all' ? `<div class="ag-chips">${st !== 'all' ? chip(st, 'cvClear', 'cvSt') : ''}${ag !== 'all' ? chip(GW.agent(ag).n, 'cvClear', 'cvAg') : ''}<button class="btn btn-sm m-press" data-act="cvClear" data-arg="all">Clear filters</button></div>` : ''}
        ${s.selecting ? `<div class="r5-selbar" role="region" aria-label="Selection"><span class="grow">${sel.length} selected</span><button class="btn btn-sm m-press" data-act="cvAll">Select all shown</button><button class="btn btn-sm m-press" data-act="cvSelect">Cancel</button><button class="btn btn-sm btn-solid m-press" data-act="cvArchSel"${sel.length ? '' : ' disabled'}>${seg === 'archived' ? 'Restore selected' : 'Archive selected'}</button></div>` : ''}
        ${s.imp ? `<div class="ag-setup"><p class="semi">Import conversations</p><p class="muted t-12">From Claude Code or Codex on this computer. Each becomes a private conversation with the Agent you choose.</p>${U.sel('imp-src', 'From', [['claude', 'Claude Code · 14 sessions found'], ['codex', 'Codex · 6 sessions found']], s.impSrc || 'claude', 'pl.impSrc')}${U.sel('imp-ag', 'Give them to', GW.agents.map(a => [a.id, a.n]), s.impAg || 'lead', 'pl.impAg')}<div class="od-row"><button class="btn btn-solid m-press" data-act="cvImportGo">Import</button><button class="btn m-press" data-act="cvImport">Cancel</button></div></div>` : ''}
        ${rows.slice(0, n).map(c => { const own = GW.ownConvo(c); return `<div class="ag-row r5-cv r6-cv${c.arch ? ' is-arch' : ''}">${s.selecting && own ? `<input type="checkbox" class="check" aria-label="Select ${esc(c.t)}" data-act="cvPick" data-arg="${c.id}"${sel.includes(c.id) ? ' checked' : ''}>` : ''}${GW.orb(c.a, 24)}<button class="grow r5-cv-t m-press" data-act="cvOpen" data-arg="${c.id}"><span class="semi r6-cv-title" dir="auto">${esc(c.t)}</span><span class="muted t-12 r6-cv-meta">${esc(c.line)} · ${c.tok}k tokens${c.by !== GW.me ? ` · ${esc(GW.people[c.by] ? GW.people[c.by].n : c.by)}’s` : ''}</span></button><span class="r6-cv-side"><span class="muted t-12">${esc(c.time)}</span>${c.st !== 'Idle' ? U.state(c.st) : ''}</span>${own ? `<button class="btn btn-sm m-press ph-hide-m" data-act="cvArch" data-arg="${c.id}">${c.arch ? 'Restore' : 'Archive'}</button>` : ''}<button class="btn btn-icon btn-sm m-press" data-act="pop" data-arg="cvRow" data-cv="${c.id}" aria-label="More: ${esc(c.t)}" aria-haspopup="menu">${icon('dots')}</button></div>${s.del === c.id ? U.confirm(`Delete “${esc(c.t)}” for good? Its messages and files go; the log keeps a line that it existed.`, 'cvDelGo', c.id, 'Delete the conversation', true, 'cvCancel') : ''}`; }).join('') || U.empty('No conversation matches.', `<button class="btn btn-sm m-press" data-act="cvClear" data-arg="all">Clear filters</button>`)}
        ${rows.length > n ? `<button class="btn m-press ag-start" data-act="cvMore">Show more</button>` : ''}`);
    }
  };
  GW.pops.cvRow = (app, a) => { const c = GW.allConvos.find(x => x.id === a.dataset.cv); const own = GW.ownConvo(c); return { label: `More: ${c.t}`, html: `<div class="pop-body">${GW.mi({ n: 'Open', i: 'chat', act: 'cvOpen', arg: c.id })}${own ? GW.mi({ n: c.arch ? 'Restore' : 'Archive', i: 'archive', act: 'cvArchPop', arg: c.id }) : ''}${GW.mi({ n: 'Export the conversation', i: 'download', act: 'cvExport', arg: c.id })}${GW.mi({ n: 'Open in new tab', i: 'ext', act: 'cvNewTab', arg: c.id })}${GW.mi({ n: 'Copy link', i: 'link', act: 'copyText', arg: `https://gtmworks.app/c/rs-learning/conversations/${c.id}` })}${own ? `<div class="menu-sep"></div>${GW.mi({ n: 'Delete the conversation', i: 'trash', act: 'cvDel', arg: c.id, danger: true })}` : ''}</div>` }; };

  /* ═════ Files (the Library) ═════ */
  const KINDS = ['Post', 'Report', 'Review', 'Image', 'Table', 'Document', 'Code', 'Video script', 'File'];
  GW.library = [
    ['launch-email-v3.md', 'Post', 'copy', 'mine', 'Rewrite the course landing page', 'Dec 16'], ['cpa-week-50.csv', 'Table', 'ads', 'task', 'Meta ads budget split', 'Dec 16'], ['q1-plan.md', 'Document', 'lead', 'mine', 'Q1 content plan', 'Dec 15'],
    ['reel-hooks-january.md', 'Video script', 'copy', 'mine', 'Reel scripts for January', 'Dec 12'], ['landing-review.md', 'Review', 'lead', 'task', 'December course launch email', 'Dec 12'], ['cover-cashflow.png', 'Image', 'copy', 'task', 'Cash flow vs. profit in 60 seconds', 'Dec 11'],
    ['november-numbers.md', 'Report', 'lead', 'task', 'Month-end numbers', 'Nov 30'], ['vat-keywords.csv', 'Table', 'seo', 'mine', 'Keyword list for VAT articles', 'Dec 15'], ['sort_list.py', 'Code', 'lead', 'task', 'Monday sort', 'Dec 14'], ['brief.pdf', 'File', 'copy', 'task', 'Cash flow vs. profit in 60 seconds', 'Dec 10']
  ];
  S.files = {
    title: 'Files', noPanel: true, mtitle: () => 'Files',
    head: () => head('Files', '<span class="muted t-12">Every file the Agents made in your conversations and in Company tasks.</span>'),
    body(app) {
      const s = M(app), k = s.kind || 'all', src = s.src || 'all', ag = s.fAg || 'all', q = GW.r4q('files').toLowerCase();
      const rows = GW.library.filter(f => (k === 'all' || f[1] === k) && (src === 'all' || f[3] === src) && (ag === 'all' || f[2] === ag) && (!q || (f[0] + f[4]).toLowerCase().includes(q)));
      return page(`<div class="r5-bar"><div class="od-field r5-grow"><label class="sr-only" for="lb-files">Search files</label><input class="input input-sm" type="search" id="lb-files" placeholder="Search files" value="${esc(GW.r4q('files'))}" data-q="files"></div>${U.sel('f-src', 'Source', [['all', 'All'], ['mine', 'My conversations'], ['task', 'Company tasks']], src, 'pl.src', false, true)}${U.sel('f-ag', 'Agent', [['all', 'Every agent'], ...GW.agents.map(a => [a.id, a.n])], ag, 'pl.fAg', false, true)}</div>
        <div class="ag-chips" role="group" aria-label="Kind">${['all', ...KINDS].map(x => `<button class="chip m-press" aria-pressed="${k === x}" data-act="flKind" data-arg="${x}">${x === 'all' ? 'Every kind' : x}</button>`).join('')}</div>
        <p class="muted t-12">${rows.length} of ${GW.library.length} files</p>
        ${rows.map(f => `<div class="ag-row r5-file"><span class="r5-kind" aria-hidden="true">${icon(f[1] === 'Image' ? 'image' : f[1] === 'Table' ? 'table' : f[1] === 'Code' ? 'terminal' : 'desc', 16)}</span><button class="grow r5-cv-t m-press" data-act="flPreview" data-arg="${esc(f[0])}"><span class="semi">${esc(f[0])}</span><br><span class="muted t-12">${esc(f[1])} · ${esc(GW.agent(f[2]).n)} · ${f[3] === 'mine' ? 'your conversation' : 'Company task'} “${esc(f[4])}” · ${esc(f[5])}</span></button><button class="btn btn-sm m-press" data-act="agDl" data-arg="${esc(f[0])}">Download</button><button class="btn btn-sm m-press" data-act="copyText" data-arg="https://gtmworks.app/files/${esc(f[0])}">Copy</button><button class="btn btn-sm m-press" data-act="flGo" data-arg="${esc(f[0])}">Go to the ${f[3] === 'mine' ? 'conversation' : 'task'}</button></div>`).join('') || U.empty('No file matches.')}`);
    }
  };
  GW.filePreview = (app, name, ret) => {
    const f = GW.library.find(x => x[0] === name) || [name, 'File', 'copy', 'task', '', ''], a = GW.agent(f[2]) || GW.agents[0];
    const body = f[1] === 'Image' ? `<div class="r5-imgprev" role="img" aria-label="${esc(name)}"><span>${esc(name)}</span></div>` : f[1] === 'Table' ? `<table class="wtable st-table"><thead><tr><th>Campaign</th><th>Spend</th><th>CPA</th></tr></thead><tbody><tr><td>Year-end reels</td><td>EGP 4,120</td><td>EGP 61</td></tr><tr><td>Carousels</td><td>EGP 2,380</td><td>EGP 74</td></tr></tbody></table>` : `<pre class="ag-pre"># ${esc(name.replace(/\.\w+$/, ''))}\n\nEarly-bird ends Dec 20 — save 30%.\nThe course covers year-end closing, VAT returns and the trial balance…</pre><p class="muted t-12">This is the first part of the file. Download it for the rest.</p>`;
    app.openModal(`<div class="pop-head"><span class="pop-title">${icon('desc', 16)} ${esc(name)}</span><button class="btn btn-icon m-press" data-act="closeModal" aria-label="Close">${icon('x')}</button></div><div class="pop-pad"><p class="refused">${icon('lock', 14)}<span>Read only. For edits, ask ${esc(a.n)} in the chat.</span></p>${body}<div class="od-row"><button class="btn btn-solid m-press" data-act="agDl" data-arg="${esc(name)}">Download</button><button class="btn m-press" data-act="agChat" data-arg="${a.id}">Ask ${esc(a.n)}</button></div></div>`, { cls: 'modal r5-dialog r5-prev', label: name, ret });
  };

  /* ═════ A routine's run page ═════ */
  S.run = {
    title: 'Run', noPanel: true, mtitle: () => 'Run',
    head: app => { const r = GW.routines.find(x => x.id === app.s.run) || GW.routines[0]; return `<div class="ph-left"><button class="btn btn-icon m-press" data-act="runBack" aria-label="Back to Routines">${icon('chevl')}</button><h1 class="ph-title">“${esc(r.name)}” · a run</h1></div>`; },
    body(app) {
      const r = GW.routines.find(x => x.id === app.s.run) || GW.routines[0], a = GW.agent(r.agent), running = M(app).running === r.id;
      const steps = running ? [['Read the request', true], ['Open the Content Calendar', true], ['Write the summary', false]] : [['Read the request', true], ['Open the Content Calendar', true], ['Find what ships today and what is late', true], [r.ok ? 'Post the result to ' + (r.deliver.to === 'team' ? 'the Team chat' : 'its destination') : 'Stop: the folder was missing', r.ok]];
      const hist = GW.runHistory ? GW.runHistory(r) : [];
      return page(`<div class="ag-row">${GW.orb(a.id, 24)}<span class="grow"><span class="semi">${esc(a.n)}</span> <span class="muted t-12">· ${esc(GW.RT.when(r))} · this run: ${esc(r.last)}</span></span>${U.state(running ? 'Running' : r.ok ? 'Finished' : 'Didn’t finish')}</div>
        ${U.sec('What it was asked', `<p>${esc(r.what)}</p>`, { icon: 'chat' })}
        ${U.sec('Steps', `<ol class="r5-steps">${steps.map(([t, ok]) => `<li class="${ok ? 'is-done' : running ? 'is-now' : 'is-bad'}">${icon(ok ? 'checksq' : running ? 'refresh' : 'x', 14)}<span>${esc(t)}</span></li>`).join('')}</ol>${running ? '<p class="muted t-12" aria-live="polite">Running. This page reads it again every 5 seconds.</p>' : ''}`, { icon: 'history' })}
        ${running ? '' : U.sec('The final text', `<p dir="auto">${esc(r.result || 'It finished silently: nothing to say.')}</p>`, { icon: 'desc' })}
        ${U.sec('Earlier runs', hist.map(([w, x]) => `<div class="ag-row"><span class="grow">${esc(w)}</span><span class="muted t-12">${esc(x)}</span></div>`).join('') || U.empty('No earlier runs yet.'), { icon: 'repeat' })}
        <button class="btn m-press ag-start" data-act="runBack">${icon('chevl', 14)}Back to Routines</button>`);
    }
  };

  /* ═════ Import a board (a dialog: one short task) ═════ */
  GW.importBoard = (app, ret) => {
    const s = M(app), st = s.imp2 || 1;
    const html = `<div class="pop-head"><span class="pop-title">${icon('upload', 16)} Import a board</span><button class="btn btn-icon m-press" data-act="closeModal" aria-label="Close">${icon('x')}</button></div><div class="pop-pad r5-imp">
      ${st === 1 ? `<p class="ink2">A board exported as JSON from Trello or gtmworks, up to 32 MB.</p><button class="btn btn-fill m-press ag-start" data-act="ibFile">${icon('upload', 14)}Choose a file</button>${s.ibErr ? `<p class="field-error" role="alert">${esc(s.ibErr)}</p>` : ''}`
      : st === 2 ? `<p class="semi">marketing-board.json · 2.4 MB · 5 lists, 38 cards</p><p class="field-label">Match each person</p>${[['Sara I.', 'sara'], ['Hany S.', 'hany'], ['Laila M.', 'laila']].map(([n, k]) => `<div class="ag-row"><span class="grow">${n}</span>${U.sel('ib-' + k, `Match ${n}`, [['name', 'Keep the name only'], ['guest', 'Invite as a Guest'], ...Object.keys(GW.people).map(p => [p, GW.people[p].full])], (s.ibMap || {})[k] || 'name', 'ib.' + k, false, true)}</div>`).join('')}
        ${U.field('ib-key', 'Trello key (optional, for files)', '', 'ib.key')}${U.field('ib-tok', 'Trello token (optional)', '', 'ib.tok', { type: 'password' })}<div class="od-row"><button class="btn btn-solid m-press" data-act="ibGo">Import</button><button class="btn m-press" data-act="ibBack">Back</button></div>`
      : `<p class="ok-note" role="status">Imported “Marketing board”.</p><ul class="ag-lines"><li>5 lists, 38 cards, 12 labels, 4 checklists</li><li>3 people: ${Object.values(s.ibMap || {}).filter(v => v === 'guest').length} invited as Guests, the rest kept as names</li><li>${s.ibKey ? '17 attachments copied' : '17 attachments left as links (no key was given)'}</li><li>2 Power-Ups not available here: Card Repeater, Butler. Their data is in the card descriptions.</li></ul><div class="od-row"><button class="btn btn-solid m-press" data-act="ibOpen">Open the board</button><button class="btn m-press" data-act="closeModal">Done</button></div>`}</div>`;
    if (app.modal && app.modal.wrap.querySelector('.r5-imp')) { app.modal.wrap.querySelector('.modal').innerHTML = html; return; }
    app.openModal(html, { cls: 'modal r5-dialog', label: 'Import a board', ret });
  };

  /* ═════ state and actions ═════ */
  GW.r4on('pl', (app, key, val) => { const s = M(app); s[key] = val; if (key !== 'from' && key !== 'to') s.pg = 0; redraw(app); });
  GW.r4on('ib', (app, key, val) => { const s = M(app); if (key === 'key') s.ibKey = val; else if (key !== 'tok') (s.ibMap = s.ibMap || {})[key] = val; });
  Object.assign(A, {
    logAll(app) { const s = M(app); Object.assign(s, { who: 'everyone', kind: 'all', per: 'all', pg: 0 }); GW.r4.q.log = ''; redraw(app); },
    logPage(app, el) { M(app).pg = +el.dataset.arg; redraw(app); app.root.querySelector('.ag-page').scrollTop = 0; },
    logOpen(app, el) { const s = M(app); if (el && el.dataset.arg) Object.assign(s, { who: 'about:' + el.dataset.arg, pg: 0 }); app.go('log', {}, '#/log'); },
    cvSelect(app) { const s = M(app); s.selecting = !s.selecting; s.sel = []; redraw(app); },
    cvPick(app, el) { const s = M(app), id = el.dataset.arg; s.sel = (s.sel || []).includes(id) ? s.sel.filter(x => x !== id) : (s.sel || []).concat(id); redraw(app); },
    cvAll(app) { const s = M(app); s.sel = [...app.root.querySelectorAll('[data-act="cvPick"]')].map(x => x.dataset.arg); redraw(app); },
    cvArchSel(app) { const s = M(app), ids = s.sel || [], restore = (s.seg || 'current') === 'archived'; GW.allConvos.filter(c => ids.includes(c.id)).forEach(c => { c.arch = !restore; }); s.sel = []; s.selecting = false; redraw(app); app.toast(`${restore ? 'Restored' : 'Archived'} ${ids.length} conversation${ids.length === 1 ? '' : 's'}.`, () => { GW.allConvos.filter(c => ids.includes(c.id)).forEach(c => { c.arch = restore; }); redraw(app); }); },
    cvArch(app, el) { const c = GW.allConvos.find(x => x.id === el.dataset.arg); c.arch = !c.arch; redraw(app); app.toast(c.arch ? `Archived “${c.t}”.` : `Restored “${c.t}”.`, () => { c.arch = !c.arch; redraw(app); }); },
    cvClear(app, el) { const s = M(app); if (el.dataset.arg === 'all') { s.cvSt = 'all'; s.cvAg = 'all'; GW.r4.q.cv = ''; } else s[el.dataset.arg] = 'all'; redraw(app); },
    cvMore(app) { M(app).more = true; redraw(app); },
    cvDel(app, el) { app.closePop(false); M(app).del = el.dataset.arg; redraw(app); },
    cvCancel(app) { M(app).del = null; redraw(app); },
    cvDelGo(app, el) { const i = GW.allConvos.findIndex(c => c.id === el.dataset.arg); if (i < 0) return; const c = GW.allConvos.splice(i, 1)[0]; M(app).del = null; redraw(app); app.toast(`Deleted “${c.t}”.`); },
    cvExport(app, el) { app.closePop(false); const c = GW.allConvos.find(x => x.id === el.dataset.arg); A.gExport(app, { dataset: { arg: `${c.t}|md` } }); },
    cvImport(app) { M(app).imp = !M(app).imp; redraw(app); },
    cvImportGo(app) { const s = M(app), src = s.impSrc === 'codex' ? 'Codex' : 'Claude Code', ag = GW.agent(s.impAg || 'lead'); GW.allConvos.unshift({ id: 'ci' + Date.now(), by: GW.me, t: `${src}: refactor the pricing page`, a: ag.id, line: `Imported from ${src} · 38 messages`, time: 'Just now', created: 9, tok: 120, st: 'Idle' }); s.imp = false; redraw(app); app.toast(`Imported ${src === 'Codex' ? 6 : 14} sessions as private conversations with ${ag.n}. The newest is at the top.`); },
    flKind(app, el) { M(app).kind = el.dataset.arg; redraw(app); },
    flPreview(app, el) { GW.filePreview(app, el.dataset.arg, el); },
    flGo(app, el) { const f = GW.library.find(x => x[0] === el.dataset.arg); if (f[3] === 'mine') A.agChat(app, { dataset: { arg: f[2] } }); else app.go('kanban'); },
    runOpen(app, el) { app.closePop(false); app.go('run', { run: el.dataset.arg }, `#/run/${el.dataset.arg}`); },
    runBack(app) { const r = GW.routines.find(x => x.id === app.s.run); app.mem.ag = { tab: 'routines' }; app.go('agents', { agent: r ? r.agent : 'lead' }, `#/agents/${r ? r.agent : 'lead'}/routines`); },
    importBoard(app, el) { app.closePop(false); M(app).imp2 = 1; M(app).ibErr = null; GW.importBoard(app, el); },
    ibFile(app) { M(app).imp2 = 2; GW.importBoard(app); },
    ibBack(app) { M(app).imp2 = 1; GW.importBoard(app); },
    ibGo(app) { M(app).imp2 = 3; GW.importBoard(app); },
    ibOpen(app) { app.closeModal(); GW.boardMake && GW.boardMake(app, 'Marketing board', ['Ideas', 'Doing', 'Review', 'Live', 'Results']); }
  });

  /* an Agent's Files tab: rows open the preview, and the files of its conversations are listed */
  const AG = GW.AG, baseFiles = AG.parts.files;
  AG.parts.files = (app, a) => { let h = baseFiles(app, a).replace(/<div class="ag-file">\$\{?[^]*?/, m => m); h = h.replace(/(<div class="ag-file">)(<svg[^>]*>[\s\S]*?<\/svg>)<span class="grow">([^<]+)<\/span>/g, (m, d, ic, n) => `${d}${ic}<button class="grow linkbtn r5-fname" data-act="flPreview" data-arg="${n}">${n}</button>`);
    const mine = GW.library.filter(f => f[2] === a.id && f[3] === 'mine'); return h + (GW.atLeast('manager') || mine.length ? U.sec('Files of its conversations', mine.map(f => `<div class="ag-row"><span class="r5-kind" aria-hidden="true">${icon('desc', 14)}</span><button class="grow linkbtn r5-fname" data-act="flPreview" data-arg="${esc(f[0])}">${esc(f[0])}</button><span class="muted t-12">“${esc(f[4])}” · ${esc(f[5])}</span></div>`).join('') || U.empty('No files in its conversations yet.'), { icon: 'chat' }) : ''); };

  /* wire the old toasts to the pages */
  const baseRunNow = A.rtRun;
  A.rtRun = (app, el) => { const id = el.dataset.arg; baseRunNow(app, el); M(app).running = id; setTimeout(() => { if (M(app).running === id) { M(app).running = null; if (app.s.route === 'run') redraw(app); } }, 5000); };
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-act="toastArg"]'); if (!b || !GW.app) return; const t = b.dataset.arg || ''; let go = null;
    if (/^The run page opens/.test(t)) go = () => { const r = b.closest('.rt-row'); const id = r && r.querySelector('[data-act="rtEdit"],[data-act="rtResult"]'); A.runOpen(GW.app, { dataset: { arg: id ? id.dataset.arg : 'rt1' } }); };
    else if (/^The activity log opens filtered to (.+)\.$/.test(t)) { const n = /filtered to (.+)\.$/.exec(t)[1], a = GW.agents.find(x => x.n === n); go = () => A.logOpen(GW.app, { dataset: { arg: a ? a.id : '' } }); }
    else if (/^All conversations is drawn/.test(t)) go = () => GW.app.go('conversations', {}, '#/conversations');
    if (go) { e.stopImmediatePropagation(); e.preventDefault(); go(); } }, true);
})();
