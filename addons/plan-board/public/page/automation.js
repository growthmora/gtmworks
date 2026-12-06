import { api, el, failedWith, locale, say, t } from './shared.js';
import { boardId } from './board.js';
import { closed, drawBoardMenu, heads, morePanels, showPanel } from './board-menu.js';
import { isAdmin } from './who.js';
import { held } from './state.js';
import { labelText } from './activity-words.js';

// Automation (#1392, spec #1365 stories 29, 66, 78 and 81), from the board menu: the board's rules, each a trigger and the
// actions it sets going, run by the Add-on on its own clock as the Admin who made it (store/rule-runs.mjs); and the
// automation log, each time a rule ran. The board's Admins make, change, turn on and off and delete rules; everyone else
// reads them. A list's menu offers its own automations (when a card is added here; sort every day or every Monday), which
// open this panel's editor with that rule ready (list-menu.js). What a trigger and an action may be: ../../rules.mjs.
Object.assign(held, { rules: null, ruleAgents: [], ruleLog: null, ruleDraft: null, ruleConfirm: null, ruleBoards: [], ruleBoardLists: {} });
const actionKinds = ['move', 'copy', 'complete', 'dueComplete', 'remove', 'join', 'leave', 'dates', 'sort', 'label', 'member', 'comment', 'mention'];
export const sortWords = { due: 'ruleSortDue', start: 'ruleSortStart', name: 'ruleSortName', created: 'ruleSortCreated', votes: 'ruleSortVotes' };
const removeWords = { labels: 'ruleRemoveLabels', label: 'ruleRemoveALabel', members: 'ruleRemoveMembers', checklists: 'ruleRemoveChecklists', stickers: 'ruleRemoveStickers',
  cover: 'ruleRemoveCover', start: 'ruleRemoveStart', due: 'ruleRemoveDue', dates: 'ruleRemoveDates' };
/** The units a due date's nearness and a date a rule sets are counted in, each with its most (../../rules.mjs). */
const units = { minutes: 1440, hours: 720, days: 365, weeks: 104, months: 24 };
const unitWords = { minutes: 'ruleMinutes', hours: 'ruleHours', days: 'ruleDays', weeks: 'ruleWeeks', months: 'ruleMonths' };
/** An amount of a unit in the person's language: "3 days", «٣ أيام». */
const amountSaid = (amount, unit) => new Intl.NumberFormat(locale, { style: 'unit', unit: unit.replace(/s$/, ''), unitDisplay: 'long' }).format(amount);
const reasons = { cardGone: 'ruleCardGone', notFound: 'ruleCardGone', readOnly: 'ruleReadOnly', startAfterDue: 'startAfterDue', leftBoard: 'ruleLeftBoard',
  leftCompany: 'ruleLeftCompany', agentInvalid: 'ruleAgentInvalid', triggerInvalid: 'ruleIncomplete', actionInvalid: 'ruleIncomplete', actionsInvalid: 'ruleIncomplete',
  listInvalid: 'ruleIncomplete', labelInvalid: 'ruleIncomplete', personInvalid: 'ruleIncomplete', messageMissing: 'ruleIncomplete', daysInvalid: 'ruleIncomplete',
  dateInvalid: 'ruleIncomplete', dayInvalid: 'ruleIncomplete', timeInvalid: 'ruleIncomplete', amountInvalid: 'ruleIncomplete', sortInvalid: 'ruleIncomplete',
  boardInvalid: 'ruleBoardInvalid', adminOnly: 'rulesAdminsOnly' };
const reasonSaid = reason => reasons[reason] ? t(reasons[reason]) : failedWith({ reason });
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
/** A weekday's name in the person's language, 0 Sunday to 6 Saturday. */
const weekday = day => new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2023, 0, 1 + day)));
const listName = id => held.board?.lists.find(list => list.id === id)?.name ?? '…';
/** The list a move or copy names: on another board, with that board's name. */
const placeName = action => !action.board || action.board === held.board?.id ? listName(action.list)
  : t('ruleListOnBoard', held.ruleBoardLists[action.board]?.find(list => list.id === action.list)?.name ?? '…', held.ruleBoards.find(board => board.id === action.board)?.name ?? '…');
const mayChange = () => isAdmin && !closed;

/** A rule's trigger as a sentence. */
export function triggerSaid(trigger) {
  if (trigger.kind === 'card') {
    const said = trigger.list ? t({ added: 'ruleWhenAdded', created: 'ruleWhenCreated', moved: 'ruleWhenMoved' }[trigger.event], listName(trigger.list))
      : t({ added: 'ruleWhenAddedAny', created: 'ruleWhenCreatedAny', moved: 'ruleWhenMovedAny' }[trigger.event]);
    return trigger.by === 'me' ? t('ruleByMaker', said) : said;
  }
  if (trigger.kind === 'due') return t('ruleWhenDue', amountSaid(trigger.amount, trigger.unit));
  const when = trigger.every === 'once' ? t('ruleOnDate', new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${trigger.date}T00:00:00Z`)), trigger.time)
    : trigger.every === 'day' ? t('ruleEveryDay', trigger.time)
      : trigger.every === 'week' ? t('ruleEveryWeek', trigger.days.map(weekday).join(t('ruleJoiner')), trigger.time)
        : t('ruleEveryMonth', String(trigger.day), trigger.time);
  return t('ruleOnList', when, listName(trigger.list));
}
/** One of a rule's actions as words. */
export function actionSaid(action) {
  switch (action.do) {
    case 'move': return t(action.at === 'top' ? 'ruleMoveTop' : 'ruleMoveBottom', placeName(action));
    case 'copy': return t(action.at === 'top' ? 'ruleCopyTop' : 'ruleCopyBottom', placeName(action));
    case 'complete': return t(action.on ? 'ruleComplete' : 'ruleIncompleteSaid');
    case 'dueComplete': return t(action.on ? 'ruleDueComplete' : 'ruleDueIncomplete');
    case 'remove': {
      if (action.what !== 'label') return t(removeWords[action.what]);
      const label = held.board.labels.find(one => one.id === action.label);
      return t('ruleRemoveLabel', label ? labelText(label) : '…');
    }
    case 'join': return t('ruleJoin');
    case 'leave': return t('ruleLeave');
    case 'dates': return action.amount ? t(action.which === 'start' ? 'ruleStartIn' : 'ruleDueIn', amountSaid(action.amount, action.unit))
      : t(action.which === 'start' ? 'ruleStartNow' : 'ruleDueNow');
    case 'sort': return t('ruleSort', t(sortWords[action.by]), t(action.order === 'desc' ? 'ruleDescending' : 'ruleAscending'));
    case 'label': { const label = held.board.labels.find(one => one.id === action.label); return t('ruleLabel', label ? labelText(label) : '…'); }
    case 'member': return t('ruleMember', held.board.people.find(one => one.id === action.person)?.name ?? '…');
    case 'comment': return t('ruleComment', action.text);
    case 'mention': return t('ruleMention', held.ruleAgents.find(one => one.id === action.agent)?.name ?? t('ruleAnAgent'), action.text);
    default: return '…';
  }
}

/** The board's rules and the Agents the person may mention, read again; the log with them. */
export async function readRules() {
  try {
    const read = await api('GET', `boards/${boardId}/rules`);
    held.rules = read.rules; held.ruleAgents = read.agents;
    held.ruleLog = await api('GET', `boards/${boardId}/rules/log`);
    // The other boards a move or copy may name (those whose cards the person changes), and the lists of those named.
    held.ruleBoards = (await api('GET', 'boards')).filter(board => board.id !== boardId && !board.closed);
    for (const rule of held.rules) for (const action of rule.actions) if (action.board && action.board !== boardId) await boardLists(action.board);
  } catch { held.menuSaid = t('loadFailed'); }
  if (held.menuOpen && held.menuPanel === 'automation') drawBoardMenu();
}
/** Another board's open lists, read once. */
async function boardLists(id) {
  if (!held.ruleBoardLists[id]) {
    try { held.ruleBoardLists[id] = (await api('GET', `boards/${id}`)).lists; } catch { held.ruleBoardLists[id] = []; }
  }
  return held.ruleBoardLists[id];
}
// A rule made, changed or stopped, or a change a rule made, reaches an open panel as it happens (changes.js).
let rereading = null;
held.rulesChanged = () => {
  if (!held.menuOpen || held.menuPanel !== 'automation' || rereading) return;
  rereading = setTimeout(() => { rereading = null; readRules(); }, 300);
};

/** The editor opened on a new rule (or a list's own, `draft`), or on one of the board's to change it. */
export function editRule(draft) {
  held.ruleDraft = structuredClone(draft ?? { name: '', trigger: freshTrigger('card'), actions: [freshAction('complete')] });
  held.menuSaid = '';
  if (held.menuOpen && held.menuPanel === 'automation') { drawBoardMenu(); document.getElementById('rule-name')?.focus(); }
  else showPanel('automation');
}
/** A new action of a kind, with its first choices made. */
function freshAction(kind) {
  const list = held.board.lists[0]?.id ?? null;
  switch (kind) {
    case 'move': case 'copy': return { do: kind, list, at: 'bottom' };
    case 'complete': case 'dueComplete': return { do: kind, on: true };
    case 'remove': return { do: kind, what: 'labels' };
    case 'dates': return { do: kind, which: 'due', amount: 1, unit: 'days' };
    case 'sort': return { do: kind, by: 'due', order: 'asc' };
    case 'label': return { do: kind, label: held.board.labels[0]?.id ?? null };
    case 'member': return { do: kind, person: held.board.people[0]?.id ?? null };
    case 'comment': return { do: kind, text: '' };
    case 'mention': return { do: kind, agent: held.ruleAgents[0]?.id ?? null, text: '' };
    default: return { do: kind };
  }
}
/** A new trigger of a kind. */
function freshTrigger(kind) {
  const list = held.board.lists[0]?.id ?? null;
  if (kind === 'card') return { kind, event: 'added', list: null, by: 'anyone' };
  if (kind === 'due') return { kind, amount: 1, unit: 'days' };
  return { kind, every: 'day', time: '09:00', zone: zone(), list };
}
const redraw = () => drawBoardMenu();
/** A labelled select of the editor, its choice written to the draft. */
function choose(id, label, value, options, set) {
  return el('label', { class: 'rule-field', for: id }, el('span', { text: label }),
    el('select', { id, onchange: event => { set(event.target.value); redraw(); } },
      options.map(([key, text]) => el('option', { value: key, selected: key === value, text }))));
}
/** A labelled number field of the editor. */
function count(id, label, value, least, most, set) {
  return el('label', { class: 'rule-field', for: id }, el('span', { text: label }),
    el('input', { id, type: 'number', min: String(least), max: String(most), step: '1', inputmode: 'numeric', value: String(value), onchange: event => set(Number(event.target.value)) }));
}
const listOptions = (any = false, lists = held.board.lists) => [...any ? [['', t('ruleAnyList')]] : [], ...lists.map(list => [list.id, list.name])];
const unitOptions = () => Object.entries(unitWords).map(([unit, word]) => [unit, t(word)]);

function drawTrigger(box, trigger) {
  const draft = held.ruleDraft;
  box.append(choose('rule-trigger', t('ruleTrigger'), trigger.kind, [['card', t('ruleTriggerCard')], ['schedule', t('ruleTriggerSchedule')], ['due', t('ruleTriggerDue')]],
    kind => { draft.trigger = freshTrigger(kind); }));
  if (trigger.kind === 'card') {
    box.append(choose('rule-event', t('ruleEvent'), trigger.event, [['added', t('ruleEventAdded')], ['created', t('ruleEventCreated')], ['moved', t('ruleEventMoved')]], event => { trigger.event = event; }),
      choose('rule-list', t('ruleList'), trigger.list ?? '', listOptions(true), list => { trigger.list = list || null; }),
      choose('rule-by', t('ruleByWhom'), trigger.by ?? 'anyone', [['anyone', t('ruleByAnyone')], ['me', t('ruleByMe')]], by => { trigger.by = by; }));
  } else if (trigger.kind === 'due') {
    box.append(count('rule-amount', t('ruleAmount'), trigger.amount, 1, units[trigger.unit], amount => { trigger.amount = amount; }),
      choose('rule-unit', t('ruleUnit'), trigger.unit, unitOptions(), unit => { trigger.unit = unit; trigger.amount = Math.min(trigger.amount, units[unit]); }));
  } else {
    box.append(choose('rule-every', t('ruleEvery'), trigger.every, [['day', t('ruleDaily')], ['week', t('ruleWeekly')], ['month', t('ruleMonthly')], ['once', t('ruleOnce')]], every => {
      trigger.every = every;
      delete trigger.days; delete trigger.day; delete trigger.date;
      if (every === 'week') trigger.days = [1];
      if (every === 'month') trigger.day = 1;
      if (every === 'once') trigger.date = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    }));
    if (trigger.every === 'week') box.append(el('fieldset', { class: 'rule-days' }, el('legend', { text: t('ruleDaysOfWeek') }),
      [1, 2, 3, 4, 5, 6, 0].map(day => el('label', { class: 'rule-day' }, el('input', { type: 'checkbox', id: `rule-day-${day}`, checked: trigger.days.includes(day),
        onchange: event => { trigger.days = event.target.checked ? [...trigger.days, day] : trigger.days.filter(one => one !== day); } }), el('span', { text: weekday(day) })))));
    if (trigger.every === 'month') box.append(count('rule-day', t('ruleDayOfMonth'), trigger.day, 1, 31, day => { trigger.day = day; }));
    if (trigger.every === 'once') box.append(el('label', { class: 'rule-field', for: 'rule-date' }, el('span', { text: t('ruleDate') }),
      el('input', { id: 'rule-date', type: 'date', value: trigger.date, onchange: event => { trigger.date = event.target.value; } })));
    box.append(el('label', { class: 'rule-field', for: 'rule-time' }, el('span', { text: t('ruleTime') }),
      el('input', { id: 'rule-time', type: 'time', value: trigger.time, onchange: event => { trigger.time = event.target.value; trigger.zone = zone(); } })),
    choose('rule-list', t('ruleScheduleList'), trigger.list ?? '', listOptions(), list => { trigger.list = list; }),
    // Its time is on the clock of the zone it was saved in, the saving Admin's: said, so a reader elsewhere knows.
    el('p', { class: 'note', id: 'rule-zone', text: t('ruleZone', trigger.zone) }));
  }
}

function drawAction(action, index) {
  const draft = held.ruleDraft, id = name => `rule-action-${index}-${name}`;
  const row = el('li', { class: 'rule-action' },
    choose(id('do'), t('ruleActionN', String(index + 1)), action.do, actionKinds.map(kind => [kind, t(`ruleDo${kind[0].toUpperCase()}${kind.slice(1)}`)]),
      kind => { draft.actions[index] = freshAction(kind); }));
  if (action.do === 'move' || action.do === 'copy') {
    const on = action.board ?? held.board.id;
    const lists = on === held.board.id ? held.board.lists : held.ruleBoardLists[on] ?? [];
    row.append(choose(id('board'), t('ruleBoard'), on, [[held.board.id, held.board.name], ...held.ruleBoards.filter(board => board.role === 'admin' || board.role === 'member').map(board => [board.id, board.name])],
      async board => {
        if (board === held.board.id) delete action.board; else action.board = board;
        action.list = (board === held.board.id ? held.board.lists : await boardLists(board))[0]?.id ?? null;
        redraw();
      }),
    choose(id('list'), t('ruleList'), action.list ?? '', listOptions(false, lists), list => { action.list = list; }),
    choose(id('at'), t('rulePosition'), action.at, [['top', t('ruleTop')], ['bottom', t('ruleBottom')]], at => { action.at = at; }));
  }
  if (action.do === 'complete' || action.do === 'dueComplete') row.append(choose(id('on'), t('ruleMark'), String(action.on), [['true', t('ruleMarkComplete')], ['false', t('ruleMarkIncomplete')]], on => { action.on = on === 'true'; }));
  if (action.do === 'remove') {
    row.append(choose(id('what'), t('ruleWhat'), action.what, Object.entries(removeWords).map(([what, word]) => [what, t(word)]), what => {
      action.what = what;
      if (what === 'label') action.label = held.board.labels[0]?.id ?? null; else delete action.label;
    }));
    if (action.what === 'label') row.append(choose(id('label'), t('labels'), action.label ?? '', held.board.labels.map(label => [label.id, labelText(label)]), label => { action.label = label; }));
  }
  if (action.do === 'dates') row.append(choose(id('which'), t('ruleWhichDate'), action.which, [['start', t('ruleStartDate')], ['due', t('ruleDueDate')]], which => { action.which = which; }),
    count(id('amount'), t('ruleAfterRun'), action.amount, 0, units[action.unit], amount => { action.amount = amount; }),
    choose(id('unit'), t('ruleUnit'), action.unit, unitOptions(), unit => { action.unit = unit; action.amount = Math.min(action.amount, units[unit]); }));
  if (action.do === 'sort') row.append(sortField(id('by'), action.by, by => { action.by = by; }), sortOrder(id('order'), action.order, order => { action.order = order; }));
  if (action.do === 'label') row.append(held.board.labels.length ? choose(id('label'), t('labels'), action.label ?? '', held.board.labels.map(label => [label.id, labelText(label)]), label => { action.label = label; })
    : el('p', { class: 'note', text: t('noLabels') }));
  if (action.do === 'member') row.append(choose(id('person'), t('ruleWho'), action.person ?? '', held.board.people.map(person => [person.id, person.name ?? '…']), person => { action.person = person; }));
  if (action.do === 'mention') row.append(held.ruleAgents.length ? choose(id('agent'), t('ruleAgent'), action.agent ?? '', held.ruleAgents.map(agent => [agent.id, agent.name]), agent => { action.agent = agent; })
    : el('p', { class: 'note', text: t('ruleNoAgents') }));
  if (action.do === 'comment' || action.do === 'mention') row.append(el('label', { class: 'rule-field', for: id('text') }, el('span', { text: t(action.do === 'mention' ? 'ruleMessage' : 'ruleCommentText') }),
    el('textarea', { id: id('text'), rows: '3', maxlength: '4000', dir: 'auto', oninput: event => { action.text = event.target.value; } }, action.text)));
  if (draft.actions.length > 1) row.append(el('button', { type: 'button', class: 'link', id: id('remove'), text: t('ruleRemoveAction'),
    onclick: () => { draft.actions.splice(index, 1); redraw(); document.getElementById('rule-add-action')?.focus(); } }));
  return row;
}

/** The field a sort goes by, and its direction: the editor's and a list menu's picker's. */
export const sortField = (id, value, set) => choose(id, t('ruleSortBy'), value, Object.entries(sortWords).map(([by, word]) => [by, t(word)]), set);
export const sortOrder = (id, value, set) => choose(id, t('ruleOrder'), value, [['asc', t('ruleAscending')], ['desc', t('ruleDescending')]], set);

/**
 * A list's "every day" or "every Monday" sort (#1392), saved as a calendar rule of the board at 09:00 on the saving
 * Admin's clock; its menu `closed`, the Automation panel opens on the board's rules, saying it runs.
 */
export async function sortListRule(list, asked, close) {
  const trigger = { kind: 'schedule', every: asked.every, ...asked.every === 'week' ? { days: [1] } : {}, time: '09:00', zone: zone(), list: list.id };
  try {
    await api('POST', `boards/${boardId}/rules`, { name: t(asked.every === 'day' ? 'ruleSortDailyNamed' : 'ruleSortMondayNamed', list.name).slice(0, 100),
      trigger, actions: [{ do: 'sort', by: asked.by, order: asked.order }] });
  } catch (error) { say(reasonSaid(error.reason)); return; }
  close();
  held.ruleDraft = null;
  showPanel('automation');
  held.menuSaid = t('ruleMadeRunning');
  await readRules();
}

async function saveRule() {
  const draft = held.ruleDraft;
  const name = draft.name.trim() || triggerSaid(draft.trigger).slice(0, 100);
  try {
    if (draft.id) await api('PATCH', `rules/${draft.id}`, { name, trigger: draft.trigger, actions: draft.actions });
    else await api('POST', `boards/${boardId}/rules`, { name, trigger: draft.trigger, actions: draft.actions });
    held.ruleDraft = null; held.menuSaid = t(draft.id ? 'ruleSaved' : 'ruleMadeRunning');
    await readRules();
    document.getElementById('rule-new')?.focus();
  } catch (error) { held.menuSaid = reasonSaid(error.reason); redraw(); }
}

function drawEditor(body) {
  const draft = held.ruleDraft;
  const box = el('div', { class: 'rule-editor' });
  box.append(el('label', { class: 'rule-field', for: 'rule-name' }, el('span', { text: t('ruleName') }),
    el('input', { id: 'rule-name', type: 'text', maxlength: '100', dir: 'auto', value: draft.name, placeholder: t('ruleNameHint'), oninput: event => { draft.name = event.target.value; } })));
  const when = el('fieldset', { class: 'rule-when' }, el('legend', { text: t('ruleWhenTitle') }));
  drawTrigger(when, draft.trigger);
  const then = el('fieldset', { class: 'rule-then' }, el('legend', { text: t('ruleThenTitle') }), el('ol', { class: 'rule-actions' }, draft.actions.map(drawAction)));
  if (draft.actions.length < 10) then.append(el('button', { type: 'button', id: 'rule-add-action', text: t('ruleAddAction'),
    onclick: () => { draft.actions.push(freshAction('comment')); redraw(); document.getElementById(`rule-action-${draft.actions.length - 1}-do`)?.focus(); } }));
  box.append(when, then, el('p', { class: 'note', text: t('ruleRunsAs') }),
    el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', id: 'rule-save', text: t('ruleSave'), onclick: saveRule }),
      el('button', { type: 'button', id: 'rule-cancel', text: t('cancel'), onclick: () => { held.ruleDraft = null; held.menuSaid = ''; redraw(); document.getElementById('rule-new')?.focus(); } })));
  body.append(box);
}

async function turn(rule, enabled) {
  try { await api('PATCH', `rules/${rule.id}`, { enabled }); held.menuSaid = t(enabled ? 'ruleTurnedOn' : 'ruleTurnedOff', rule.name); }
  catch (error) { held.menuSaid = reasonSaid(error.reason); }
  await readRules();
  document.getElementById(`rule-on-${rule.id}`)?.focus();
}
async function remove(rule) {
  try { await api('DELETE', `rules/${rule.id}`); held.menuSaid = t('ruleDeleted', rule.name); held.ruleConfirm = null; }
  catch (error) { held.menuSaid = reasonSaid(error.reason); }
  await readRules();
  document.getElementById('rule-new')?.focus();
}

/** A rule's state: on, off, or stopped and why. */
const stateSaid = rule => rule.stopped ? t(rule.stopped === 'leftBoard' ? 'ruleStoppedBoard' : 'ruleStoppedCompany', rule.maker.name ?? '…')
  : t(rule.enabled ? 'ruleIsOn' : 'ruleIsOff');
const when = iso => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
/** One run of the log as a sentence. */
function runSaid(run) {
  const card = run.cardName ?? (run.card ? '…' : null);
  if (run.outcome === 'stopped') return t('ruleRanStopped', run.ruleName ?? '…', reasonSaid(run.why));
  if (run.outcome === 'failed') return card ? t('ruleRanFailed', run.ruleName ?? '…', card, reasonSaid(run.why)) : t('ruleRanFailedList', run.ruleName ?? '…', reasonSaid(run.why));
  // What it did, each kind of action once: a calendar run acts on each card of its list.
  const did = [...new Set(run.did ?? [])].map(kind => t(`ruleDo${kind[0].toUpperCase()}${kind.slice(1)}`)).join(t('ruleJoiner')) || t('ruleDidNothing');
  return card ? t('ruleRanOn', run.ruleName ?? '…', card, did) : t('ruleRanList', run.ruleName ?? '…', did);
}

function drawDirectory(body) {
  if (!mayChange()) body.append(el('p', { class: 'note', text: t(closed ? 'boardClosedSaid' : 'rulesAdminsOnly') }));
  if (mayChange()) body.append(el('button', { type: 'button', class: 'primary', id: 'rule-new', text: t('ruleNew'), onclick: () => editRule() }));
  if (!held.rules) { body.append(el('p', { class: 'empty', text: t('rulesLoading') })); return; }
  body.append(el('h3', { text: t('rulesTitle') }), held.rules.length ? el('ul', { class: 'rules' }, held.rules.map(rule => el('li', { class: 'rule', 'data-rule': rule.id, 'data-state': rule.stopped ? 'stopped' : rule.enabled ? 'on' : 'off' },
    el('div', { class: 'rule-head' }, el('strong', { dir: 'auto', id: `rule-name-${rule.id}`, text: rule.name }),
      el('button', { type: 'button', role: 'switch', class: 'check', id: `rule-on-${rule.id}`, 'aria-checked': String(rule.enabled && !rule.stopped), 'aria-labelledby': `rule-name-${rule.id}`,
        disabled: !mayChange(), text: stateSaid(rule), onclick: () => turn(rule, !(rule.enabled && !rule.stopped)) })),
    el('p', { class: 'rule-says', dir: 'auto', text: `${triggerSaid(rule.trigger)}: ${rule.actions.map(actionSaid).join(t('ruleJoiner'))}` }),
    el('p', { class: 'note', text: rule.lastRun ? t('ruleMadeByRan', rule.maker.name ?? '…', when(rule.lastRun.at)) : t('ruleMadeBy', rule.maker.name ?? '…') }),
    mayChange() && el('div', { class: 'row' },
      el('button', { type: 'button', id: `rule-edit-${rule.id}`, text: t('ruleEdit'), onclick: () => editRule({ id: rule.id, name: rule.name, trigger: rule.trigger, actions: rule.actions }) }),
      held.ruleConfirm === rule.id
        ? el('button', { type: 'button', class: 'danger', id: `rule-delete-${rule.id}`, text: t('ruleDeleteSure'), onclick: () => remove(rule) })
        : el('button', { type: 'button', id: `rule-delete-${rule.id}`, text: t('ruleDelete'), onclick: () => { held.ruleConfirm = rule.id; redraw(); document.getElementById(`rule-delete-${rule.id}`)?.focus(); } })))))
    : el('p', { class: 'empty', text: t('rulesNone') }));
  body.append(el('h3', { text: t('ruleLogTitle') }), el('p', { class: 'note', text: t('ruleNoQuota') }), held.ruleLog?.length
    ? el('ul', { class: 'rule-log' }, held.ruleLog.map(run => el('li', { 'data-outcome': run.outcome }, el('p', { dir: 'auto', text: runSaid(run) }), el('time', { datetime: run.at, text: when(run.at) }))))
    : el('p', { class: 'empty', text: t('ruleLogNone') }));
}

/** Automation in the board's head too, beside its menu: the same panel. */
const headButton = el('button', { type: 'button', class: 'board-menu-button', id: 'automation-button', 'aria-haspopup': 'dialog', 'aria-controls': 'board-menu', text: t('automation'),
  onclick: () => { held.ruleDraft = null; showPanel('automation'); } });
heads.push(() => { const menu = document.getElementById('board-menu-button'); if (menu && !headButton.isConnected) menu.before(headButton); });

/** The panel added to the board menu, before it is first drawn (start.js). */
export const start = () => morePanels.push({
  name: 'automation', title: 'automation', live: () => !held.ruleDraft,
  draw: body => held.ruleDraft ? drawEditor(body) : drawDirectory(body),
  open: () => { held.ruleConfirm = null; if (!held.ruleDraft) held.rules = null; readRules(); },
  item: () => el('button', { type: 'button', id: 'menu-automation', text: t('automation'), onclick: () => { held.ruleDraft = null; showPanel('automation'); } }),
});
