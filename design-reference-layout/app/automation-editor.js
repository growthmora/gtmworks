/* gtmworks · round 3 · the Automation editor: 1 Select trigger › 2 Select actions (up to 10) › 3 Review.
   Every choice edits one live sentence. Lead turns a plain sentence into a rule (GW.autoEditor.fromSentence). */
(function () {
  const GW = window.GW, esc = GW.esc, icon = GW.icon, A = GW.acts;
  const AU = GW.automation, E = (GW.autoEditor = {});
  const lists = (any, archived) => `${any ? `<option value="any">any list</option>` : ''}${GW.lists.map(l => `<option value="${l.id}">${esc(l.n)}</option>`).join('')}${archived ? GW.archive.lists.map(l => `<option value="${l.id}">${esc(l.n)} (archived)</option>`).join('') : ''}`;
  const sel = (key, opts, val, label, cls = '') => `<label class="sr-only" for="ae-${key}">${esc(label)}</label><select class="input input-sm ${cls}" id="ae-${key}" data-ae="${key}">${opts.replace(new RegExp(`value="${String(val).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`), `value="${val}" selected`)}</select>`;
  const opt = arr => arr.map(([v, n]) => `<option value="${esc(v)}">${esc(n)}</option>`).join('');
  const PEOPLE = () => opt([['anyone', 'anyone'], ['maker', 'the rule’s maker'], ...GW.boardInfo.members.filter(m => m.role !== 'Observer').map(m => [m.id, GW.people[m.id].n]), ...GW.boardInfo.members.filter(m => m.role !== 'Observer').map(m => ['not:' + m.id, `anyone except ${GW.people[m.id].n}`])]);
  const ICONS = ['bolt', 'check', 'star', 'flag', 'clock', 'user', 'move', 'tag', 'archive', 'mail', 'calendar', 'sparkle'];
  const ACTION_GROUPS = [
    ['Move', [['move', 'Move to a list'], ['copy', 'Copy to a list'], ['archive', 'Archive the card']]],
    ['Complete', [['complete', 'Mark complete'], ['incomplete', 'Mark incomplete'], ['due-complete', 'Due date complete'], ['due-incomplete', 'Due date incomplete']]],
    ['Dates', [['set-due', 'Set the due date'], ['set-start', 'Set the start date']]],
    ['People and labels', [['add-person', 'Add a person'], ['join', 'Join the card'], ['leave', 'Leave the card'], ['add-label', 'Add a label']]],
    ['Remove', [['remove', 'Remove…']]],
    ['Talk', [['comment', 'Post a comment'], ['mention-agent', 'Ask an Agent']]],
    ['Lists and cards', [['sort', 'Sort a list'], ['make-card', 'Make a card'], ['report', 'Make a report']]],
    ['Checklists and fields', [['add-checklist', 'Add a checklist'], ['item', 'Change a checklist item'], ['field', 'Set or clear a field']]]
  ];
  const DEFAULTS = { move: { list: 'l6', pos: 'top', board: 'cc' }, copy: { list: 'l1', pos: 'bottom', board: 'cc', keepComments: false }, 'set-due': { how: 'relative', n: 2, time: '12:00' }, 'set-start': { how: 'named', day: 'Monday', time: '09:00' }, 'add-person': { who: 'mona' }, 'add-label': { label: 'reel' }, remove: { what: 'stickers' }, comment: { text: 'Moved here by Automation.' }, 'mention-agent': { agent: 'lead', text: 'take a look' }, sort: { key: 'due', dir: 'asc', key2: '', dir2: 'asc' }, 'make-card': { title: 'Weekly check-in', list: 'l1' }, report: { kind: 'snapshot', list: 'l1' }, 'add-checklist': { name: 'Before publishing', items: 'Check the numbers, Read the Arabic' }, item: { op: 'check', item: 'Review the copy', who: 'karim' }, field: { field: 'channel', value: 'reels', clear: false } };

  E.start = (app, r, step) => {
    const kind = r.kind;
    const base = kind === 'rule' ? { trigger: { t: 'card', ev: 'moved-into', list: 'l6', by: 'anyone' } } : kind === 'scheduled' ? { trigger: { t: 'schedule', every: 'weekdays', days: ['Mon'], time: '09:00', list: 'l2' } } : kind === 'due' ? { trigger: { t: 'due', n: 1, unit: 'days', when: 'before' } } : { name: '', icon: 'bolt', close: false };
    const draft = Object.assign({ kind, actions: [] }, base, JSON.parse(JSON.stringify(r)));
    app.mem.au.edit = { r: draft, step: step || (kind.endsWith('button') ? 1 : 1), adding: false, err: '' };
  };

  const stepper = ed => { const steps = ed.r.kind.endsWith('button') ? ['Name and icon', 'Select actions', 'Review'] : ['Select trigger', 'Select actions', 'Review']; return `<ol class="ae-steps" aria-label="Steps">${steps.map((n, i) => `<li><button class="ae-step m-press" data-act="aeStep" data-arg="${i + 1}" aria-current="${ed.step === i + 1 ? 'step' : 'false'}" ${i + 1 > ed.step && !(ed.r.actions.length && i === 2) ? 'disabled' : ''}><span class="n">${i + 1}</span>${n}</button></li>`).join('<li aria-hidden="true" class="sep">›</li>')}</ol>`; };

  function triggerForm(r) {
    const t = r.trigger;
    if (r.kind === 'rule') {
      const isList = t.t === 'list';
      return `<div class="seg" role="group" aria-label="What to watch"><button aria-pressed="${!isList}" data-act="aeTrigType" data-arg="card">A card</button><button aria-pressed="${isList}" data-act="aeTrigType" data-arg="list">A list</button></div>
        ${isList ? `<p class="ae-sentence">When a list is ${sel('lev', opt([['made', 'made'], ['renamed', 'renamed'], ['archived', 'archived']]), t.ev, 'List event')} by ${sel('by', PEOPLE(), t.by, 'By')}</p>`
          : `<p class="ae-sentence">When a card ${sel('ev', opt(Object.entries(AU.EVENTS)), t.ev, 'Card event')}
            ${['added', 'created', 'moved-into', 'moved-out'].includes(t.ev) ? sel('list', lists(true, true), t.list, 'List') : t.ev.startsWith('label') ? `${sel('label', opt(GW.labels.map(L => [L.id, L.n || 'no name'])), t.label || GW.labels[0].id, 'Label')} in ${sel('list', lists(true), t.list || 'any', 'List')}` : `in ${sel('list', lists(true), t.list || 'any', 'List')}`}
            by ${sel('by', PEOPLE(), t.by || 'anyone', 'By')}</p>`}`;
    }
    if (r.kind === 'scheduled') {
      const wk = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      return `<p class="ae-sentence">${sel('every', opt([['day', 'Every day'], ['working', 'Every working day'], ['weekdays', 'On certain days'], ['monthly', 'Every month'], ['yearly', 'Every year'], ['once', 'Once']]), t.every, 'How often')} at <label class="sr-only" for="ae-time">Time</label><input class="input input-sm" type="time" id="ae-time" data-ae="time" value="${esc(t.time || '09:00')}"></p>
        ${t.every === 'weekdays' ? `<div class="ae-days" role="group" aria-label="Days">${wk.map(d => `<label class="chip ae-day"><input type="checkbox" class="check" data-ae-day="${d}" ${(t.days || []).includes(d) ? 'checked' : ''}>${d}</label>`).join('')}</div>` : ''}
        ${t.every === 'monthly' ? `<p class="ae-sentence">on ${sel('month', opt([['day', 'day…'], ['last', 'the last day'], ['last-working', 'the last working day'], ['nth', 'the…']]), t.month && t.month.startsWith('nth') ? 'nth' : t.month || 'day', 'Which day')}
          ${!t.month || t.month === 'day' ? `<label class="sr-only" for="ae-day">Day</label><input class="input input-sm" type="number" min="1" max="31" id="ae-day" data-ae="day" value="${t.day || 1}" style="width:72px">` : ''}
          ${t.month && t.month.startsWith('nth') ? `${sel('nth', opt([['first', 'first'], ['second', 'second'], ['third', 'third'], ['fourth', 'fourth'], ['last', 'last']]), (t.month.split(':')[1]) || 'first', 'Which')} ${sel('wd', opt(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(x => [x, x])), (t.month.split(':')[2]) || 'Monday', 'Weekday')}` : ''} of the month</p>` : ''}
        ${t.every === 'yearly' || t.every === 'once' ? `<p class="ae-sentence">on <label class="sr-only" for="ae-date">Date</label><input class="input input-sm" type="date" id="ae-date" data-ae="date" value="${esc(t.dateIso || '2027-01-01')}"></p>` : ''}
        <p class="ae-sentence">on the cards of ${sel('list', `<option value="">no list (reports only)</option>${lists(false)}`, t.list || '', 'List')}</p>
        <p class="muted t-12">Times are Cairo time (Africa/Cairo, UTC+2).</p>`;
    }
    if (r.kind === 'due') return `<p class="ae-sentence">When a card is due in <label class="sr-only" for="ae-n">Amount</label><input class="input input-sm" type="number" min="0" id="ae-n" data-ae="n" value="${t.n}" style="width:72px"> ${sel('unit', opt([['minutes', 'minutes'], ['hours', 'hours'], ['days', 'days'], ['working', 'working days'], ['weeks', 'weeks'], ['months', 'months']]), t.unit, 'Unit')} ${sel('when', opt([['before', 'before its due date'], ['after', 'after its due date']]), t.when, 'Before or after')}</p>`;
    return `<div class="od-field"><label class="field-label" for="ae-name">Button title</label><input class="input" id="ae-name" data-ae="bname" value="${esc(r.name || '')}" placeholder="For example: Ready for Mona" maxlength="40"></div>
      <div class="od-field"><span class="field-label">Icon</span><div class="sticker-grid">${ICONS.map(i => `<button class="sticker-pick m-press" aria-pressed="${r.icon === i}" data-act="aeIcon" data-arg="${i}" aria-label="${i}">${icon(i)}</button>`).join('')}</div></div>
      ${r.kind === 'card-button' ? `<label class="frow"><input type="checkbox" class="check" data-ae-close ${r.close ? 'checked' : ''}>Close the card after running</label>` : ''}`;
  }

  function actionForm(a, i) {
    const k = `a${i}`;
    const f = {
      move: () => `to the ${sel(k + '-pos', opt([['top', 'top'], ['bottom', 'bottom']]), a.pos, 'Position')} of ${sel(k + '-list', lists(false), a.list, 'List')} on ${sel(k + '-board', opt(GW.boards.plan.map(b => [b.id, b.n])), a.board || 'cc', 'Board')}${a.board && a.board !== 'cc' ? ` <label class="frow" style="display:inline-flex"><input type="checkbox" class="check" data-ae-a="${i}|keepComments" ${a.keepComments ? 'checked' : ''}>with comments</label>` : ''}`,
      copy: () => `to the ${sel(k + '-pos', opt([['top', 'top'], ['bottom', 'bottom']]), a.pos, 'Position')} of ${sel(k + '-list', lists(false), a.list, 'List')} on ${sel(k + '-board', opt(GW.boards.plan.map(b => [b.id, b.n])), a.board || 'cc', 'Board')} <label class="frow"><input type="checkbox" class="check" data-ae-a="${i}|keepComments"${a.keepComments ? ' checked' : ''}>Keep comments</label>`,
      'set-due': () => dateForm(a, k), 'set-start': () => dateForm(a, k),
      'add-person': () => sel(k + '-who', opt(GW.boardInfo.members.filter(m => m.role !== 'Observer').map(m => [m.id, GW.people[m.id].n])), a.who, 'Person'),
      'add-label': () => sel(k + '-label', opt(GW.labels.map(L => [L.id, L.n || 'no name'])), a.label, 'Label'),
      remove: () => `${sel(k + '-what', opt([['labels', 'all labels'], ['label', 'one label'], ['people', 'all people'], ['checklists', 'all checklists'], ['checklist', 'one checklist'], ['attachment', 'the attachments'], ['link', 'the links'], ['stickers', 'the stickers'], ['cover', 'the cover'], ['start', 'the start date'], ['due', 'the due date'], ['both', 'both dates']]), a.what, 'What')}${a.what === 'label' ? sel(k + '-label', opt(GW.labels.map(L => [L.id, L.n || 'no name'])), a.label || GW.labels[0].id, 'Label') : ''}${a.what === 'checklist' ? `<input class="input input-sm" data-ae-a="${i}|name" value="${esc(a.name || 'Checklist')}" aria-label="Checklist name" style="width:160px">` : ''}`,
      comment: () => `<label class="sr-only" for="${k}-t">Comment</label><textarea class="textarea" id="${k}-t" data-ae-a="${i}|text" maxlength="4000" rows="2">${esc(a.text || '')}</textarea><span class="muted t-11">${(a.text || '').length} / 4000 · @card and @board mention everyone on it</span>`,
      'mention-agent': () => `${sel(k + '-agent', opt(GW.agents.map(x => [x.id, '@' + x.n])), a.agent, 'Agent')} to <input class="input input-sm" data-ae-a="${i}|text" value="${esc(a.text || '')}" aria-label="What the Agent should do" style="flex:1;min-width:160px">`,
      sort: () => `${sel(k + '-slist', `<option value="">this card’s list</option>${lists(false)}`, a.list || '', 'List')} by ${sel(k + '-key', opt(Object.entries(AU.SORTKEYS)), a.key, 'Sort by')} ${sel(k + '-dir', opt([['asc', 'ascending'], ['desc', 'descending']]), a.dir, 'Direction')} then by ${sel(k + '-key2', `<option value="">nothing</option>${opt(Object.entries(AU.SORTKEYS))}`, a.key2 || '', 'Then by')}${a.key2 ? sel(k + '-dir2', opt([['asc', 'ascending'], ['desc', 'descending']]), a.dir2 || 'asc', 'Second direction') : ''}`,
      'make-card': () => `<input class="input input-sm" data-ae-a="${i}|title" value="${esc(a.title || '')}" aria-label="Card title" style="flex:1;min-width:160px"> in ${sel(k + '-list', lists(false), a.list, 'List')}`,
      report: () => `${sel(k + '-kind', opt([['snapshot', 'Snapshot'], ['due', 'Due soon'], ['mine', 'My cards'], ['overdue', 'Overdue']]), a.kind, 'Report')} at the top of ${sel(k + '-list', lists(false), a.list, 'List')}`,
      'add-checklist': () => `<input class="input input-sm" data-ae-a="${i}|name" value="${esc(a.name || '')}" aria-label="Checklist name" style="width:160px"> with <input class="input input-sm" data-ae-a="${i}|items" value="${esc(a.items || '')}" aria-label="Items, separated by commas" style="flex:1;min-width:160px">`,
      item: () => `${sel(k + '-op', opt([['check', 'check'], ['uncheck', 'uncheck'], ['add', 'add'], ['remove', 'remove'], ['assign', 'assign'], ['due', 'set the due date of']]), a.op, 'Change')} <input class="input input-sm" data-ae-a="${i}|item" value="${esc(a.item || '')}" aria-label="Item" style="width:160px">${a.op === 'assign' ? ` to ${sel(k + '-who', opt(GW.boardInfo.members.filter(m => m.role !== 'Observer').map(m => [m.id, GW.people[m.id].n])), a.who || 'karim', 'Person')}` : ''}`,
      field: () => { const fd = GW.boardFields.find(x => x.id === a.field) || GW.boardFields[0]; return `${sel(k + '-clear', opt([['set', 'set'], ['clear', 'clear']]), a.clear ? 'clear' : 'set', 'Set or clear')} ${sel(k + '-field', opt(GW.boardFields.map(x => [x.id, x.n])), a.field, 'Field')}${a.clear ? '' : fd.type === 'dropdown' ? ` to ${sel(k + '-fval', opt(fd.options.map(o => [o.id, o.n])), a.value, 'Value')}` : ` to <input class="input input-sm" data-ae-a="${i}|value" value="${esc(a.value || '')}" aria-label="Value" style="width:140px">`}`; }
    }[a.t];
    return f ? f() : '';
  }
  const dateForm = (a, k) => `${sel(k + '-how', opt([['relative', 'in a number of days'], ['named', 'on the next…'], ['fixed', 'on a date']]), a.how, 'How')} ${a.how === 'relative' ? `<input class="input input-sm" type="number" min="0" data-ae-a="${k.slice(1)}|n" value="${a.n || 2}" aria-label="Days" style="width:72px"> days` : a.how === 'named' ? sel(k + '-day', opt(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(x => [x, x])), a.day || 'Monday', 'Day') : `<input class="input input-sm" type="date" data-ae-a="${k.slice(1)}|date" value="${esc(a.date || '2026-12-31')}" aria-label="Date">`} at <input class="input input-sm" type="time" data-ae-a="${k.slice(1)}|time" value="${esc(a.time || '')}" aria-label="Time (optional)">`;

  E.render = app => {
    const ed = app.mem.au.edit, r = ed.r, btn = r.kind.endsWith('button');
    const title = btn ? (r.id ? 'Edit button' : r.kind === 'card-button' ? 'New card button' : 'New board button') : r.id ? 'Edit rule' : r.kind === 'scheduled' ? 'New scheduled command' : r.kind === 'due' ? 'New due-date command' : 'New rule';
    const sentence = btn ? E.btnSentence(r) : esc(AU.sentence(r));
    let body = '';
    if (ed.step === 1) body = `<h3 class="semi">${btn ? 'Name and icon' : 'When should it run?'}</h3>${triggerForm(r)}`;
    if (ed.step === 2) body = `<h3 class="semi">What should it do? <span class="muted t-12">${r.actions.length} of 10</span></h3>
      ${r.actions.map((a, i) => `<div class="ae-action"><div class="ae-action-head"><span class="semi">${i + 1}. ${esc(AU.actionText(a))}</span><span class="grow"></span><button class="btn btn-icon btn-sm m-press" data-act="aeMove" data-arg="${i}|-1" aria-label="Move up" ${i ? '' : 'disabled'}>${icon('chevu', 14)}</button><button class="btn btn-icon btn-sm m-press" data-act="aeMove" data-arg="${i}|1" aria-label="Move down" ${i < r.actions.length - 1 ? '' : 'disabled'}>${icon('chevd', 14)}</button><button class="btn btn-icon btn-sm m-press" data-act="aeRemove" data-arg="${i}" aria-label="Remove action ${i + 1}">${icon('x', 14)}</button></div><div class="ae-action-form">${actionForm(a, i)}</div></div>`).join('')}
      ${r.actions.length >= 10 ? '<p class="muted t-12">A rule holds up to 10 actions.</p>' : ed.adding || !r.actions.length ? `<div class="ae-picker">${ACTION_GROUPS.map(([g, items]) => `<div class="field-label">${g}</div><div class="actrow">${items.map(([k, n]) => `<button class="chip m-press" data-act="aeAdd" data-arg="${k}">${icon('plus', 14)}${n}</button>`).join('')}</div>`).join('')}</div>` : `<button class="btn btn-fill m-press" data-act="aeAdding" style="align-self:flex-start">${icon('plus')}Add another action</button>`}`;
    if (ed.step === 3) body = `<h3 class="semi">Review</h3>${r.leadNote ? `<p class="refused">${GW.orb('lead', 14)}<span>${esc(r.leadNote)}</span></p>` : ''}<div class="od-field"><label class="field-label" for="ae-rname">Name</label><input class="input" id="ae-rname" data-ae="rname" value="${esc(btn ? r.name : (r.name || AU.triggerText(r.trigger).replace(/ by anyone$/, '')))}" maxlength="80"></div>${btn ? '' : `<p class="muted t-12">Runs as ${GW.nameOf(r.by || GW.me)}. ${r.kind === 'rule' ? 'It runs every time the trigger happens.' : 'It runs on its timetable.'}</p>`}`;
    return `<div class="au-head"><button class="btn btn-icon m-press" data-act="aeCancel" aria-label="Back to the list">${icon('back')}</button><h2 class="t-16 semi" tabindex="-1">${title}</h2></div>
      ${stepper(ed)}
      <div class="ae-live" aria-live="polite"><span class="field-label">So far</span><p class="au-sentence" dir="auto">${sentence}</p></div>
      <div class="ae-body">${body}</div>
      ${ed.err ? `<p class="field-error" role="alert">${esc(ed.err)}</p>` : ''}
      <div class="od-row ae-foot">${ed.step > 1 ? `<button class="btn m-press" data-act="aeStep" data-arg="${ed.step - 1}">${icon('chevl')}Back</button>` : ''}<span class="grow"></span><button class="btn m-press" data-act="aeCancel">Cancel</button>${ed.step < 3 ? `<button class="btn btn-solid m-press" data-act="aeStep" data-arg="${ed.step + 1}">Next${icon('chevr')}</button>` : `<button class="btn btn-solid m-press" data-act="aeSave">${btn ? 'Save button' : r.kind === 'rule' ? 'Save rule' : 'Save command'}</button>`}</div>`;
  };

  E.bind = (app, box) => {
    const ed = app.mem.au.edit, r = ed.r, t = r.trigger || {};
    const redraw = () => AU.draw(app);
    box.querySelectorAll('[data-ae]').forEach(el => el.addEventListener(el.tagName === 'INPUT' && el.type !== 'time' && el.type !== 'date' && el.type !== 'number' ? 'input' : 'change', () => {
      const k = el.dataset.ae, v = el.value;
      if (k === 'bname') { r.name = v; box.querySelector('.ae-live .au-sentence').textContent = E.btnSentence(r); return; }
      if (k === 'rname') { r.name = v; return; }
      if (k === 'ev') { t.ev = v; if (v.startsWith('label') && !t.label) t.label = GW.labels[0].id; if (!['added', 'created', 'moved-into', 'moved-out'].includes(v) && !t.list) t.list = 'any'; }
      else if (k === 'lev') t.ev = v;
      else if (k === 'month') t.month = v === 'nth' ? 'nth:first:Monday' : v;
      else if (k === 'nth' || k === 'wd') { const p = (t.month || 'nth:first:Monday').split(':'); if (k === 'nth') p[1] = v; else p[2] = v; t.month = p.join(':'); }
      else if (k === 'date') { t.dateIso = v; const d = new Date(v + 'T00:00'); t.date = isNaN(d) ? v : d.toLocaleDateString('en', { month: 'short', day: 'numeric', year: t.every === 'once' ? 'numeric' : undefined }); }
      else if (k === 'n') t.n = Math.max(0, parseInt(v, 10) || 0);
      else if (k === 'list') t.list = v || null;
      else t[k] = v;
      redraw();
    }));
    box.querySelectorAll('[data-ae-day]').forEach(c => c.addEventListener('change', () => { t.days = t.days || []; const d = c.dataset.aeDay; if (c.checked && !t.days.includes(d)) t.days.push(d); if (!c.checked) t.days = t.days.filter(x => x !== d); redraw(); }));
    const cl = box.querySelector('[data-ae-close]'); if (cl) cl.addEventListener('change', () => { r.close = cl.checked; redraw(); });
    box.querySelectorAll('select[id^="ae-a"]').forEach(s => s.addEventListener('change', () => {
      const m = s.id.match(/^ae-a(\d+)-(.+)$/); const a = r.actions[+m[1]], f = m[2];
      const map = { pos: 'pos', list: 'list', board: 'board', who: 'who', label: 'label', what: 'what', agent: 'agent', slist: 'list', key: 'key', dir: 'dir', key2: 'key2', dir2: 'dir2', kind: 'kind', op: 'op', field: 'field', fval: 'value', how: 'how', day: 'day' };
      if (f === 'clear') a.clear = s.value === 'clear'; else a[map[f] || f] = s.value || (f === 'slist' ? null : s.value);
      redraw();
    }));
    box.querySelectorAll('[data-ae-a]').forEach(inp => inp.addEventListener(inp.type === 'checkbox' ? 'change' : 'input', () => {
      const [i, f] = inp.dataset.aeA.split('|'); r.actions[+i][f] = inp.type === 'checkbox' ? inp.checked : inp.value;
      if (inp.type !== 'checkbox' && inp.tagName !== 'SELECT') { box.querySelector('.ae-live .au-sentence').textContent = r.kind.endsWith('button') ? E.btnSentence(r) : AU.sentence(r); const h = inp.closest('.ae-action'); if (h) h.querySelector('.ae-action-head .semi').textContent = `${+i + 1}. ${AU.actionText(r.actions[+i])}`; }
      else redraw();
    }));
  };

  const check = r => {
    if (r.kind.endsWith('button')) { if (!(r.name || '').trim()) return { step: 1, err: 'Give the button a title.' }; }
    else {
      const t = r.trigger;
      if (t.t === 'card' && ['added', 'created', 'moved-into', 'moved-out'].includes(t.ev) && !t.list) return { step: 1, err: 'Choose the list this rule watches.' };
      if (t.t === 'card' && GW.archive.lists.some(l => l.id === t.list)) return { step: 1, err: `“${GW.archive.lists.find(l => l.id === t.list).n}” is archived. Choose a list on the board.` };
      if (t.t === 'schedule' && t.every === 'weekdays' && !(t.days || []).length) return { step: 1, err: 'Pick at least one day.' };
      if (t.t === 'schedule' && !t.list && r.actions.some(a => a.t !== 'report' && a.t !== 'sort' && a.t !== 'make-card')) return { step: 1, err: 'Without a list, a command can only make reports, sort lists or make cards. Choose a list, or change the actions.' };
    }
    if (!r.actions.length) return { step: 2, err: 'Add at least one action.' };
    return null;
  };
  Object.assign(A, {
    aeStep(app, el) { const ed = app.mem.au.edit, n = +el.dataset.arg; if (n > ed.step) { const c = check(ed.r); if (c && c.step <= ed.step) { ed.err = c.err; AU.draw(app); return; } } ed.err = ''; ed.step = n; ed.adding = false; AU.draw(app); },
    aeTrigType(app, el) { const r = app.mem.au.edit.r; r.trigger = el.dataset.arg === 'list' ? { t: 'list', ev: 'made', by: 'anyone' } : { t: 'card', ev: 'moved-into', list: 'l6', by: 'anyone' }; AU.draw(app); },
    aeIcon(app, el) { app.mem.au.edit.r.icon = el.dataset.arg; AU.draw(app); },
    aeAdd(app, el) { const ed = app.mem.au.edit; if (ed.r.actions.length >= 10) return; ed.r.actions.push(Object.assign({ t: el.dataset.arg }, JSON.parse(JSON.stringify(DEFAULTS[el.dataset.arg] || {})))); ed.adding = false; ed.err = ''; AU.draw(app); },
    aeAdding(app) { app.mem.au.edit.adding = true; AU.draw(app); },
    aeRemove(app, el) { app.mem.au.edit.r.actions.splice(+el.dataset.arg, 1); AU.draw(app); },
    aeMove(app, el) { const [i, d] = el.dataset.arg.split('|').map(Number), a = app.mem.au.edit.r.actions; [a[i], a[i + d]] = [a[i + d], a[i]]; AU.draw(app); },
    aeCancel(app) { app.mem.au.edit = null; AU.draw(app); },
    aeSave(app) {
      const ed = app.mem.au.edit, r = ed.r, c = check(r);
      if (c) { ed.err = c.err; ed.step = c.step; AU.draw(app); return; }
      if (r.kind.endsWith('button')) {
        const list = r.kind === 'card-button' ? AU.data.cardButtons : AU.data.boardButtons, b = { id: r.id || 'b' + Date.now().toString(36), name: r.name.trim(), icon: r.icon, close: !!r.close, actions: r.actions, state: 'ok' };
        const i = list.findIndex(x => x.id === b.id);
        if (i >= 0) { const old = list[i].name; list[i] = b; Object.values(GW.cardDetail).forEach(d => { d.buttons = (d.buttons || []).map(n => n === old ? b.name : n); }); }
        else { list.push(b); if (r.kind === 'card-button') Object.values(GW.cardDetail).forEach(d => { (d.buttons = d.buttons || []).push(b.name); }); }
        app.mem.au.page = r.kind === 'card-button' ? 'card-buttons' : 'board-buttons';
        app.mem.au.edit = null; AU.draw(app); app.toast(`Button “${b.name}” saved.`); return;
      }
      const rule = { id: r.id || (r.kind[0] + Date.now().toString(36)), kind: r.kind, on: r.on !== false, by: r.by || GW.me, last: r.last || 'Never', name: (r.name || AU.triggerText(r.trigger)).trim(), trigger: r.trigger, actions: r.actions, stopped: null };
      const i = AU.data.rules.findIndex(x => x.id === rule.id);
      if (i >= 0) AU.data.rules[i] = rule; else AU.data.rules.unshift(rule);
      app.mem.au.page = r.kind === 'rule' ? 'rules' : r.kind; app.mem.au.edit = null; AU.draw(app);
      app.toast(`“${rule.name}” saved and on.`, () => { AU.data.rules = AU.data.rules.filter(x => x !== rule); AU.draw(app); });
    }
  });

  /* ── Lead writes a rule from a sentence ── */
  const findList = s => { const ls = GW.lists.slice().sort((a, b) => b.n.length - a.n.length); return ls.find(l => s.includes(l.n.toLowerCase())) || (s.includes('done') ? GW.lists.find(l => l.n === 'Published') : null); };
  E.btnSentence = r => { const acts = r.actions.map(AU.actionText).join(', '); return `${r.name ? `“${r.name}”` : 'This button'}: ${acts ? acts + (r.close ? ', then close the card' : '') + '.' : '…'}`; };
  E.fromSentence = (text, pref) => {
    const s = text.toLowerCase().replace(/[“”"]/g, '').trim();
    const cut = s.search(/,| then | and then |:/);
    const trig = cut > 0 ? s.slice(0, cut) : s, act = cut > 0 ? s.slice(cut + 1) : '';
    const r = { kind: pref || 'rule', actions: [] };
    const days = { monday: 'Mon', tuesday: 'Tue', wednesday: 'Wed', thursday: 'Thu', friday: 'Fri', saturday: 'Sat', sunday: 'Sun' };
    const tm = trig.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);
    const time = tm ? `${String((+tm[1] % 12) + (tm[3] === 'pm' ? 12 : 0) || (tm[3] ? 12 : +tm[1])).padStart(2, '0')}:${tm[2] || '00'}` : '09:00';
    if (/\bevery\b|\beach\b|\bdaily\b|\bweekly\b|last (working )?day of/.test(trig)) {
      r.kind = 'scheduled'; const l = findList(s);
      const d = Object.keys(days).filter(k => trig.includes(k));
      r.trigger = { t: 'schedule', every: d.length ? 'weekdays' : /working day/.test(trig) && !/last/.test(trig) ? 'working' : /last working day/.test(trig) ? 'monthly' : /last day/.test(trig) ? 'monthly' : /month/.test(trig) ? 'monthly' : 'day', days: d.map(k => days[k]), time, list: l ? l.id : null };
      if (/last working day/.test(trig)) r.trigger.month = 'last-working'; else if (/last day/.test(trig)) r.trigger.month = 'last';
    } else if (/due (in|tomorrow)|before (the|its) due|after (the|its) due|days? before|hours? before/.test(trig)) {
      r.kind = 'due'; const n = (trig.match(/(\d+)\s*(minute|hour|day|week|month)/) || []);
      r.trigger = { t: 'due', n: n[1] ? +n[1] : 1, unit: n[2] ? n[2] + 's' : 'days', when: /after/.test(trig) ? 'after' : 'before' };
    } else {
      const l = findList(trig);
      const L = GW.labels.find(x => x.n && trig.includes(x.n.toLowerCase()));
      const ev = /mov\w* (to|into|in)|lands in|goes to|arrives in/.test(trig) ? 'moved-into' : /(leaves|moved out|moves out)/.test(trig) ? 'moved-out' : /(created|made) in/.test(trig) ? 'created' : /added to/.test(trig) && l ? 'added' : /label/.test(trig) && L ? (/remov/.test(trig) ? 'label-removed' : 'label-added') : /(marked )?complete/.test(trig) ? 'completed' : /comment/.test(trig) ? 'comment' : /attach/.test(trig) ? 'attachment' : /checklist/.test(trig) ? 'checklist-added' : /joins/.test(trig) ? 'joined' : null;
      if (!ev) return null;
      r.kind = 'rule'; r.trigger = { t: 'card', ev, list: l ? l.id : 'any', by: 'anyone', label: L ? L.id : undefined };
      if (['added', 'created', 'moved-into', 'moved-out'].includes(ev) && !l) return null;
    }
    const a = act || s;
    if (/mark (it |the card )?(as )?complete|complete it/.test(a)) r.actions.push({ t: 'complete' });
    if (/archive (it|the card)/.test(a)) r.actions.push({ t: 'archive' });
    if (/archive (the )?completed/.test(a)) r.actions.push({ t: 'archive-done' });
    const mv = a.match(/move (it |the card )?to ([a-z& ]+)/); if (mv) { const l2 = findList(mv[2]); if (l2) r.actions.push({ t: 'move', list: l2.id, pos: 'top', board: 'cc' }); }
    Object.keys(GW.people).forEach(k => { if (new RegExp(`add ${GW.people[k].n.toLowerCase()}`).test(a)) r.actions.push({ t: 'add-person', who: k }); });
    const L2 = GW.labels.find(x => x.n && new RegExp(`(add|put) (the )?(label )?${x.n.toLowerCase()}`).test(a)); if (L2) r.actions.push({ t: 'add-label', label: L2.id });
    GW.agents.forEach(ag => { const n = ag.n.split(' ')[0].toLowerCase(); const m = a.match(new RegExp(`(tell|ask|notify|mention|ping) @?${n}(?: to)?(.*)`)); if (m) r.actions.push({ t: 'mention-agent', agent: ag.id, text: (m[2] || '').trim().replace(/^(that|about)\s+/, '') || 'take a look' }); });
    const so = a.match(/sort ([a-z& ]+?)?\s*by (due date|name|card name|votes|start date|date created)/); if (so) { const l3 = so[1] ? findList(so[1]) : null; r.actions.push({ t: 'sort', list: l3 ? l3.id : (r.trigger.list || null), key: { 'due date': 'due', 'name': 'name', 'card name': 'name', votes: 'votes', 'start date': 'start', 'date created': 'created' }[so[2]], dir: 'asc' }); }
    const du = a.match(/due in (\d+) days?/); if (du) r.actions.push({ t: 'set-due', how: 'relative', n: +du[1], time: '12:00' });
    const cm = text.match(/comment\s+[“"]([^”"]+)[”"]/i); if (cm) r.actions.push({ t: 'comment', text: cm[1] });
    if (/summari[sz]e/.test(a) && !r.actions.some(x => x.t === 'mention-agent')) r.actions.push({ t: 'mention-agent', agent: 'lead', text: 'summarise the card' });
    if (!r.actions.length) return null;
    r.name = text.replace(/,.*$/, '').trim().replace(/^\w/, c => c.toUpperCase()).slice(0, 60);
    if (/\bdone\b/.test(s) && !GW.lists.some(l => l.n.toLowerCase() === 'done') && JSON.stringify(r).includes('"l6"')) r.leadNote = 'There’s no list called Done, so I used Published, the last list on this board.';
    return r;
  };
})();
