import { api, el, failedWith, locale, say, t } from './shared.js';
import { boardId } from './board.js';
import { closed, drawBoardMenu, heads, morePanels, showPanel } from './board-menu.js';
import { isAdmin } from './who.js';
import { held } from './state.js';
import { labelText } from './activity-words.js';
import { workdays } from '../workdays.mjs';

/** When this area starts: its panel is in the board menu before the menu is first drawn, after Custom Fields', as it always followed them (../../areas.mjs pageAreas). */
export const starts = { when: 'menu-panels', after: ['custom-fields'] };

// Automation (#1392, spec #1365 stories 29, 66, 78 and 81), from the board menu: the board's rules, each a trigger and the
// actions it sets going, run by the Add-on on its own clock as the Admin who made it (store/rule-runs.mjs); and the
// automation log, each time a rule ran. The board's Admins make, change, turn on and off and delete rules; everyone else
// reads them. A list's menu offers its own automations (when a card is added here; sort every day or every Monday), which
// open this panel's editor with that rule ready (list-menu.js). What a trigger and an action may be: ../../rules.mjs.
/**
 * What other areas add to the rules (#1393): buttons add their triggers and reports their action, each
 * { kind (the editor's choice), word, fresh(), draw(box, part, id), said(part), of(part) (whether a trigger or action is
 * theirs), and for a trigger nameWord (its editor's name field) and deleteWords ({sure, said}) }; and the directory's
 * sections, { section, group, title, place (its order), empty (the words when it has none), has(rule) }, a rule listed
 * under the first that has it.
 * `ruleListeners` are told when the board's rules change.
 */
export const moreTriggers = [], moreActions = [], moreSections = [], ruleListeners = [];
/** What other areas draw in a group of the directory, { group, draw() }, after its sections (the reports' templates, #1393). */
export const directoryParts = [];
Object.assign(held, { rules: null, ruleLogOf: null, ruleLogProblems: false, ruleLogMore: false, ruleAgents: [], ruleLog: null, ruleDraft: null, ruleConfirm: null, ruleBoards: [], ruleBoardLists: {}, ruleSaving: false, runningNow: null });
const actionKinds = ['move', 'copy', 'complete', 'dueComplete', 'remove', 'join', 'leave', 'dates', 'sort', 'label', 'member', 'comment', 'mention'];
export const sortWords = { due: 'ruleSortDue', start: 'ruleSortStart', name: 'ruleSortName', created: 'ruleSortCreated', votes: 'ruleSortVotes', inList: 'ruleSortInList',
  label: 'ruleSortLabel', field: 'ruleSortField', titleDate: 'ruleSortTitleDate' };
const removeWords = { labels: 'ruleRemoveLabels', label: 'ruleRemoveALabel', members: 'ruleRemoveMembers', checklists: 'ruleRemoveChecklists', checklist: 'ruleRemoveAChecklist',
  attachment: 'ruleRemoveAnAttachment', link: 'ruleRemoveALink', stickers: 'ruleRemoveStickers',
  cover: 'ruleRemoveCover', start: 'ruleRemoveStart', due: 'ruleRemoveDue', dates: 'ruleRemoveDates' };
/** The units a due date's nearness and a date a rule sets are counted in, each with its most (../../rules.mjs). */
const units = { minutes: 1440, hours: 720, days: 365, workdays: 260, weeks: 104, months: 24 };
const unitWords = { minutes: 'ruleMinutes', hours: 'ruleHours', days: 'ruleDays', workdays: 'ruleWorkdays', weeks: 'ruleWeeks', months: 'ruleMonths' };
/** What a date a rule sets may be (../../rules.mjs). */
const dateChoices = { later: 'ruleOnLater', today: 'ruleOnToday', tomorrow: 'ruleOnTomorrow', yesterday: 'ruleOnYesterday', weekday: 'ruleOnWeekday',
  nextWeek: 'ruleOnNextWeek', nextMonth: 'ruleOnNextMonth', date: 'ruleOnDateChoice' };
const ordinals = { 1: 'ruleNth1', 2: 'ruleNth2', 3: 'ruleNth3', 4: 'ruleNth4', last: 'ruleNthLast' };
/** An amount of a unit in the person's language: "3 days", «٣ أيام». */
const amountSaid = (amount, unit) => unit === 'workdays'
  ? t({ one: 'ruleWorkdaysOne', two: 'ruleWorkdaysTwo', few: 'ruleWorkdaysFew' }[new Intl.PluralRules(locale).select(amount)] ?? 'ruleWorkdaysN', new Intl.NumberFormat(locale).format(amount))
  : new Intl.NumberFormat(locale, { style: 'unit', unit: unit.replace(/s$/, ''), unitDisplay: 'long' }).format(amount);
/** The working days a zone counts, said: "Working days: Sunday to Thursday" (../workdays.mjs). */
const workdaysSaid = zoneOf => { const days = workdays(zoneOf); return t('ruleWorkdaysAre', weekday(days[0]), weekday(days.at(-1)), zoneOf); };
/** A month and day of the year in the person's language. */
const dayOfYear = (month, day) => new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, month - 1, day)));
const reasons = { cardGone: 'ruleCardGone', listGone: 'ruleListGone', notFound: 'ruleCardGone', readOnly: 'ruleReadOnly', startAfterDue: 'startAfterDue', leftBoard: 'ruleLeftBoard',
  leftCompany: 'ruleLeftCompany', agentInvalid: 'ruleAgentInvalid', triggerInvalid: 'ruleIncomplete', actionInvalid: 'ruleIncomplete', actionsInvalid: 'ruleIncomplete',
  listInvalid: 'ruleIncomplete', labelInvalid: 'ruleIncomplete', personInvalid: 'ruleIncomplete', messageMissing: 'ruleIncomplete', daysInvalid: 'ruleIncomplete',
  dateInvalid: 'ruleIncomplete', dayInvalid: 'ruleIncomplete', timeInvalid: 'ruleIncomplete', zoneInvalid: 'ruleIncomplete', titleInvalid: 'ruleIncomplete', amountInvalid: 'ruleIncomplete', sortInvalid: 'ruleIncomplete',
  boardInvalid: 'ruleBoardInvalid', fieldInvalid: 'ruleIncomplete', adminOnly: 'rulesAdminsOnly' };
export { reasons };
export const reasonSaid = reason => reasons[reason] ? t(reasons[reason]) : failedWith({ reason });
export const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
/** A weekday's name in the person's language, 0 Sunday to 6 Saturday. */
const weekday = day => new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2023, 0, 1 + day)));
export const listName = id => held.board?.lists.find(list => list.id === id)?.name ?? '…';
/** The list a move or copy names: on another board, with that board's name. */
const placeName = action => !action.board || action.board === held.board?.id ? listName(action.list)
  : t('ruleListOnBoard', held.ruleBoardLists[action.board]?.find(list => list.id === action.list)?.name ?? '…', held.ruleBoards.find(board => board.id === action.board)?.name ?? '…');
export const mayChange = () => isAdmin && !closed;

/** A sort's field in words: a Custom Field by its name. */
const keySaid = key => key.by === 'field' ? held.board.fields?.find(field => field.id === key.field)?.name ?? '…' : t(sortWords[key.by]);
const orderSaid = key => t(key.order === 'desc' ? 'ruleDescending' : 'ruleAscending');
/** A rule's trigger as a sentence. */
export function triggerSaid(trigger) {
  const more = moreTriggers.find(one => one.of(trigger));
  if (more) return more.said(trigger);
  if (trigger.kind === 'card') {
    const said = trigger.list ? t({ added: 'ruleWhenAdded', created: 'ruleWhenCreated', moved: 'ruleWhenMoved' }[trigger.event], listName(trigger.list))
      : t({ added: 'ruleWhenAddedAny', created: 'ruleWhenCreatedAny', moved: 'ruleWhenMovedAny' }[trigger.event]);
    return trigger.by === 'me' ? t('ruleByMaker', said) : said;
  }
  if (trigger.kind === 'due') return t('ruleWhenDue', amountSaid(trigger.amount, trigger.unit));
  const when = trigger.every === 'once' ? t('ruleOnDate', new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${trigger.date}T00:00:00Z`)), trigger.time)
    : trigger.every === 'day' ? t('ruleEveryDay', trigger.time)
      : trigger.every === 'week' ? t('ruleEveryWeek', trigger.days.map(weekday).join(t('ruleJoiner')), trigger.time)
        : trigger.every === 'workday' ? t('ruleEveryWorkday', trigger.time)
          : trigger.every === 'year' ? t('ruleEveryYear', dayOfYear(trigger.month, trigger.day), trigger.time)
            : trigger.nth !== undefined ? t('ruleEveryMonthNth', t(ordinals[trigger.nth]), weekday(trigger.weekday), trigger.time)
              : trigger.day === 'last' ? t('ruleEveryMonthLast', trigger.time) : trigger.day === 'lastWorking' ? t('ruleEveryMonthLastWorking', trigger.time)
                : t('ruleEveryMonth', String(trigger.day), trigger.time);
  return t('ruleOnList', when, listName(trigger.list));
}
/** The date a rule sets, in words: "2 weeks after the run", "tomorrow at 18:00", "next Monday". */
function dateSaid(action) {
  const on = action.on ?? 'later';
  const day = on === 'later' ? (action.amount ? t('ruleAfterRunSaid', amountSaid(action.amount, action.unit)) : t('ruleWhenItRuns'))
    : on === 'weekday' ? t('ruleNextWeekday', weekday(action.weekday))
      : on === 'nextWeek' ? (action.weekday === undefined ? t('ruleNextWeekSaid') : t('ruleNextWeekOn', weekday(action.weekday)))
        : on === 'nextMonth' ? (action.day === undefined ? t('ruleNextMonthSaid') : t('ruleNextMonthOn', String(action.day)))
          : on === 'date' ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${action.date}T00:00:00Z`))
            : t({ today: 'ruleTodaySaid', tomorrow: 'ruleTomorrowSaid', yesterday: 'ruleYesterdaySaid' }[on]);
  return action.time ? t('ruleAtTime', day, action.time) : day;
}
/** One of a rule's actions as words. */
export function actionSaid(action) {
  const more = moreActions.find(one => one.of(action));
  if (more) return more.said(action);
  switch (action.do) {
    case 'move': return t(action.at === 'top' ? 'ruleMoveTop' : 'ruleMoveBottom', placeName(action));
    case 'copy': return t(action.comments ? 'ruleWithComments' : 'ruleWithoutComments', t(action.at === 'top' ? 'ruleCopyTop' : 'ruleCopyBottom', placeName(action)));
    case 'complete': return t(action.on ? 'ruleComplete' : 'ruleIncompleteSaid');
    case 'dueComplete': return t(action.on ? 'ruleDueComplete' : 'ruleDueIncomplete');
    case 'remove': {
      if (action.title) return t({ checklist: 'ruleRemoveChecklistNamed', attachment: 'ruleRemoveAttachmentNamed', link: 'ruleRemoveLinkNamed' }[action.what], action.title);
      if (action.what !== 'label') return t(removeWords[action.what]);
      const label = held.board.labels.find(one => one.id === action.label);
      return t('ruleRemoveLabel', label ? labelText(label) : '…');
    }
    case 'join': return t('ruleJoin');
    case 'leave': return t('ruleLeave');
    case 'dates': return t(action.which === 'start' ? 'ruleStartTo' : 'ruleDueTo', dateSaid(action));
    case 'sort': return action.then ? t('ruleSortThen', keySaid(action), orderSaid(action), keySaid(action.then), orderSaid(action.then)) : t('ruleSort', keySaid(action), orderSaid(action));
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
    const log = await readLog();
    if (log) held.ruleLog = log;
    // The other boards a move or copy may name (those whose cards the person changes), and the lists of those named.
    held.ruleBoards = (await api('GET', 'boards')).filter(board => board.id !== boardId && !board.closed);
    for (const rule of held.rules) for (const action of rule.actions) if (action.board && action.board !== boardId) await boardLists(action.board);
  } catch { held.menuSaid = t('loadFailed'); }
  if (held.menuOpen && held.menuPanel === 'automation') drawBoardMenu();
}
/** Which filter of the log is asked for: a page read for an earlier one, answered late, is not shown. */
let logFilter = 0;
/**
 * A page of the log, newest first: of the rule picked, its warnings and errors alone when asked, older than `before`;
 * nothing when the filter changed while it was read.
 */
async function readLog(before) {
  const filter = logFilter;
  const asked = new URLSearchParams({ ...held.ruleLogOf ? { rule: held.ruleLogOf } : {}, ...held.ruleLogProblems ? { problems: 'true' } : {}, ...before ? { before: String(before) } : {} });
  const page = await api('GET', `boards/${boardId}/rules/log${asked.size ? `?${asked}` : ''}`);
  if (filter !== logFilter) return null;
  held.ruleLogMore = page.length === logPage;
  return page;
}
/** How many runs the log reads at a time (store/automation.mjs). */
const logPage = 50;
async function loadMore() {
  const shown = held.ruleLog?.length ?? 0;
  try { const more = await readLog(held.ruleLog?.at(-1)?.id); if (more) held.ruleLog = [...held.ruleLog ?? [], ...more]; } catch { held.menuSaid = t('loadFailed'); }
  redraw();
  document.querySelectorAll('#rule-activity .rule-log li')[shown]?.focus();
}
/** Another board's open lists, read once. */
async function boardLists(id) {
  if (!held.ruleBoardLists[id]) {
    // A board whose lists could not be read is asked again the next time it is picked.
    try { held.ruleBoardLists[id] = (await api('GET', `boards/${id}`)).lists; } catch { return []; }
  }
  return held.ruleBoardLists[id];
}
// A rule made, changed or stopped, or a change a rule made, reaches an open panel as it happens (changes.js).
let rereading = null;
held.rulesChanged = () => {
  for (const told of ruleListeners) told();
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
  const more = moreActions.find(one => one.kind === kind);
  if (more) return more.fresh();
  const list = held.board.lists[0]?.id ?? null;
  switch (kind) {
    case 'move': case 'copy': return { do: kind, list, at: 'bottom' };
    case 'complete': case 'dueComplete': return { do: kind, on: true };
    case 'remove': return { do: kind, what: 'labels' };
    case 'dates': return { do: kind, which: 'due', on: 'later', amount: 1, unit: 'days', zone: zone() };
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
  const more = moreTriggers.find(one => one.kind === kind);
  if (more) return more.fresh();
  const list = held.board.lists[0]?.id ?? null;
  if (kind === 'card') return { kind, event: 'added', list: null, by: 'anyone' };
  if (kind === 'due') return { kind, amount: 1, unit: 'days', zone: zone() };
  return { kind, every: 'day', time: '09:00', zone: zone(), list };
}
export const redraw = () => drawBoardMenu();
/** A labelled select of the editor, its choice written to the draft. */
export function choose(id, label, value, options, set, again = redraw) {
  return el('label', { class: 'rule-field', for: id }, el('span', { text: label }),
    el('select', { id, onchange: event => { set(event.target.value); again(id); } },
      options.map(([key, text]) => el('option', { value: key, selected: key === value, text }))));
}
/** A labelled number field of the editor. */
function count(id, label, value, least, most, set) {
  return el('label', { class: 'rule-field', for: id }, el('span', { text: label }),
    el('input', { id, type: 'number', min: String(least), max: String(most), step: '1', inputmode: 'numeric', value: String(value), oninput: event => set(Number(event.target.value)) }));
}
export const listOptions = (any = false, lists = held.board.lists) => [...any ? [['', t('ruleAnyList')]] : [], ...lists.map(list => [list.id, list.name])];
const unitOptions = () => Object.entries(unitWords).map(([unit, word]) => [unit, t(word)]);

function drawTrigger(box, trigger) {
  const draft = held.ruleDraft;
  const more = moreTriggers.find(one => one.of(trigger));
  box.append(choose('rule-trigger', t('ruleTrigger'), more?.kind ?? trigger.kind, [['card', t('ruleTriggerCard')], ['schedule', t('ruleTriggerSchedule')], ['due', t('ruleTriggerDue')],
    ...moreTriggers.map(one => [one.kind, t(one.word)])], kind => { draft.trigger = freshTrigger(kind); }));
  if (more) more.draw(box, trigger);
  else if (trigger.kind === 'card') {
    box.append(choose('rule-event', t('ruleEvent'), trigger.event, [['added', t('ruleEventAdded')], ['created', t('ruleEventCreated')], ['moved', t('ruleEventMoved')]], event => { trigger.event = event; }),
      choose('rule-list', t('ruleList'), trigger.list ?? '', listOptions(true), list => { trigger.list = list || null; }),
      choose('rule-by', t('ruleByWhom'), trigger.by ?? 'anyone', [['anyone', t('ruleByAnyone')], ['me', t('ruleByMe')]], by => { trigger.by = by; }));
  } else if (trigger.kind === 'due') {
    box.append(count('rule-amount', t('ruleAmount'), trigger.amount, 1, units[trigger.unit], amount => { trigger.amount = amount; }),
      choose('rule-unit', t('ruleUnit'), trigger.unit, unitOptions(), unit => { trigger.unit = unit; trigger.amount = Math.min(trigger.amount, units[unit]); trigger.zone = zone(); }));
    if (trigger.unit === 'workdays') box.append(el('p', { class: 'note', id: 'rule-workdays', text: workdaysSaid(trigger.zone) }));
  } else {
    box.append(choose('rule-every', t('ruleEvery'), trigger.every, [['day', t('ruleDaily')], ['workday', t('ruleWorkdaily')], ['week', t('ruleWeekly')], ['month', t('ruleMonthly')],
      ['year', t('ruleYearly')], ['once', t('ruleOnce')]], every => {
      trigger.every = every;
      for (const part of ['days', 'day', 'date', 'nth', 'weekday', 'month']) delete trigger[part];
      if (every === 'week') trigger.days = [1];
      if (every === 'month' || every === 'year') trigger.day = 1;
      if (every === 'year') trigger.month = 1;
      if (every === 'once') trigger.date = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    }));
    if (trigger.every === 'week') box.append(el('fieldset', { class: 'rule-days' }, el('legend', { text: t('ruleDaysOfWeek') }),
      [1, 2, 3, 4, 5, 6, 0].map(day => el('label', { class: 'rule-day' }, el('input', { type: 'checkbox', id: `rule-day-${day}`, checked: trigger.days.includes(day),
        onchange: event => { trigger.days = event.target.checked ? [...trigger.days, day] : trigger.days.filter(one => one !== day); } }), el('span', { text: weekday(day) })))));
    if (trigger.every === 'month') {
      // On a day of the month, its last day or last working day, or its first to fourth or last weekday.
      const which = trigger.nth !== undefined ? 'nth' : typeof trigger.day === 'string' ? trigger.day : 'day';
      box.append(choose('rule-month-on', t('ruleMonthOn'), which, [['day', t('ruleMonthDay')], ['last', t('ruleMonthLast')], ['lastWorking', t('ruleMonthLastWorking')], ['nth', t('ruleMonthNth')]], on => {
        for (const part of ['day', 'nth', 'weekday']) delete trigger[part];
        if (on === 'nth') Object.assign(trigger, { nth: 1, weekday: 1 }); else trigger.day = on === 'day' ? 1 : on;
      }));
      if (which === 'day') box.append(count('rule-day', t('ruleDayOfMonth'), trigger.day, 1, 31, day => { trigger.day = day; }));
      if (which === 'nth') box.append(choose('rule-nth', t('ruleWhichOne'), String(trigger.nth), Object.entries(ordinals).map(([nth, word]) => [nth, t(word)]), nth => { trigger.nth = nth === 'last' ? nth : Number(nth); }),
        choose('rule-weekday', t('ruleWeekday'), String(trigger.weekday), weekdayOptions(), day => { trigger.weekday = Number(day); }));
    }
    if (trigger.every === 'year') box.append(choose('rule-month', t('ruleMonth'), String(trigger.month), Array.from({ length: 12 }, (_, index) =>
      [String(index + 1), new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, index, 1)))]), month => { trigger.month = Number(month); }),
    count('rule-day', t('ruleDayOfMonth'), trigger.day, 1, 31, day => { trigger.day = day; }));
    if (trigger.every === 'once') box.append(el('label', { class: 'rule-field', for: 'rule-date' }, el('span', { text: t('ruleDate') }),
      el('input', { id: 'rule-date', type: 'date', value: trigger.date, onchange: event => { trigger.date = event.target.value; } })));
    box.append(el('label', { class: 'rule-field', for: 'rule-time' }, el('span', { text: t('ruleTime') }),
      el('input', { id: 'rule-time', type: 'time', value: trigger.time, onchange: event => { trigger.time = event.target.value; trigger.zone = zone(); } })),
    // A rule that only makes reports acts on no list (#1393).
    choose('rule-list', t('ruleScheduleList'), trigger.list ?? '', [...listOptions(), ['', t('ruleNoList')]], list => { trigger.list = list || null; }),
    // Its time is on the clock of the zone it was saved in, the saving Admin's: said, so a reader elsewhere knows.
    el('p', { class: 'note', id: 'rule-zone', text: t('ruleZone', trigger.zone) }));
    if (trigger.every === 'workday' || trigger.day === 'lastWorking') box.append(el('p', { class: 'note', id: 'rule-workdays', text: workdaysSaid(trigger.zone) }));
  }
}
/** The days of the week to pick from, Monday first. */
const weekdayOptions = () => [1, 2, 3, 4, 5, 6, 0].map(day => [String(day), weekday(day)]);

function drawAction(action, index) {
  const draft = held.ruleDraft, id = name => `rule-action-${index}-${name}`;
  const row = el('li', { class: 'rule-action' },
    choose(id('do'), t('ruleActionN', String(index + 1)), action.do, [...actionKinds.map(kind => [kind, t(`ruleDo${kind[0].toUpperCase()}${kind.slice(1)}`)]),
      ...moreActions.map(one => [one.kind, t(one.word)])], kind => { draft.actions[index] = freshAction(kind); }));
  moreActions.find(one => one.of(action))?.draw(row, action, id);
  if (action.do === 'move' || action.do === 'copy') {
    const on = action.board ?? held.board.id;
    const lists = on === held.board.id ? held.board.lists : held.ruleBoardLists[on] ?? [];
    row.append(choose(id('board'), t('ruleBoard'), on, [[held.board.id, held.board.name], ...held.ruleBoards.filter(board => board.role === 'admin' || board.role === 'member').map(board => [board.id, board.name])],
      async board => {
        if (board === held.board.id) delete action.board; else action.board = board;
        const lists = board === held.board.id ? held.board.lists : await boardLists(board);
        // Another board picked while these lists were read: its own answer fills the list.
        if ((action.board ?? held.board.id) !== board) return;
        action.list = lists[0]?.id ?? null;
        redraw();
      }),
    choose(id('list'), t('ruleList'), action.list ?? '', listOptions(false, lists), list => { action.list = list; }),
    choose(id('at'), t('rulePosition'), action.at, [['top', t('ruleTop')], ['bottom', t('ruleBottom')]], at => { action.at = at; }));
    if (action.do === 'copy') row.append(choose(id('comments'), t('ruleComments'), String(Boolean(action.comments)), [['false', t('ruleCopyWithout')], ['true', t('ruleCopyWith')]],
      comments => { if (comments === 'true') action.comments = true; else delete action.comments; }));
  }
  if (action.do === 'complete' || action.do === 'dueComplete') row.append(choose(id('on'), t('ruleMark'), String(action.on), [['true', t('ruleMarkComplete')], ['false', t('ruleMarkIncomplete')]], on => { action.on = on === 'true'; }));
  if (action.do === 'remove') {
    row.append(choose(id('what'), t('ruleWhat'), action.what, Object.entries(removeWords).map(([what, word]) => [what, t(word)]), what => {
      action.what = what;
      if (what === 'label') action.label = held.board.labels[0]?.id ?? null; else delete action.label;
      if (!['checklist', 'attachment', 'link'].includes(what)) delete action.title; else action.title ??= '';
    }));
    if (action.title !== undefined) row.append(el('label', { class: 'rule-field', for: id('title') }, el('span', { text: t('ruleItsTitle') }),
      el('input', { id: id('title'), type: 'text', maxlength: action.what === 'checklist' ? '512' : '256', value: action.title, oninput: event => { action.title = event.target.value; } })));
    if (action.what === 'label') row.append(choose(id('label'), t('labels'), action.label ?? '', held.board.labels.map(label => [label.id, labelText(label)]), label => { action.label = label; }));
  }
  if (action.do === 'dates') {
    const on = action.on ?? 'later';
    row.append(choose(id('which'), t('ruleWhichDate'), action.which, [['start', t('ruleStartDate')], ['due', t('ruleDueDate')]], which => { action.which = which; }),
      choose(id('on'), t('ruleSetTo'), on, Object.entries(dateChoices).map(([choice, word]) => [choice, t(word)]), choice => {
        for (const part of ['amount', 'unit', 'weekday', 'day', 'date']) delete action[part];
        Object.assign(action, { on: choice, zone: zone() }, choice === 'later' ? { amount: 1, unit: 'days' } : {}, choice === 'weekday' ? { weekday: 1 } : {},
          choice === 'date' ? { date: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10) } : {});
      }));
    if (on === 'later') row.append(count(id('amount'), t('ruleAfterRun'), action.amount, 0, units[action.unit], amount => { action.amount = amount; }),
      choose(id('unit'), t('ruleUnit'), action.unit, unitOptions(), unit => { action.unit = unit; action.amount = Math.min(action.amount, units[unit]); }));
    if (on === 'weekday' || on === 'nextWeek') row.append(choose(id('weekday'), t('ruleWeekday'), action.weekday === undefined ? '' : String(action.weekday),
      [...on === 'nextWeek' ? [['', t('ruleAWeekOn')]] : [], ...weekdayOptions()], day => { if (day === '') delete action.weekday; else action.weekday = Number(day); }));
    if (on === 'nextMonth') row.append(choose(id('day'), t('ruleDayOfMonth'), action.day === undefined ? '' : String(action.day),
      [['', t('ruleSameDay')], ...Array.from({ length: 31 }, (_, index) => [String(index + 1), String(index + 1)])], day => { if (day === '') delete action.day; else action.day = Number(day); }));
    if (on === 'date') row.append(el('label', { class: 'rule-field', for: id('date') }, el('span', { text: t('ruleDate') }),
      el('input', { id: id('date'), type: 'date', value: action.date, onchange: event => { action.date = event.target.value; } })));
    if (on !== 'later') row.append(el('label', { class: 'rule-field', for: id('time') }, el('span', { text: t('ruleTimeOptional') }),
      el('input', { id: id('time'), type: 'time', value: action.time ?? '', onchange: event => { if (event.target.value) action.time = event.target.value; else delete action.time; } })));
    if (on === 'later' && action.unit === 'workdays') row.append(el('p', { class: 'note', id: id('workdays'), text: workdaysSaid(action.zone) }));
  }
  if (action.do === 'sort') {
    row.append(...sortKeyFields(id(''), action));
    row.append(choose(id('then'), t('ruleSortThenBy'), action.then?.by ?? '', [['', t('ruleSortNothing')], ...sortChoices()],
      by => { if (by) action.then = freshKey(by, action.then); else delete action.then; }));
    if (action.then) row.append(...sortKeyFields(id('then-'), action.then).slice(1));
  }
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

/** The fields a sort may go by: a Custom Field only on a board that has one. */
const sortChoices = () => Object.entries(sortWords).filter(([by]) => by !== 'field' || held.board.fields?.length).map(([by, word]) => [by, t(word)]);
/** A sort key with a field chosen, its direction kept, its Custom Field the board's first. */
const freshKey = (by, was) => ({ by, order: was?.order ?? 'asc', ...by === 'field' ? { field: held.board.fields[0].id } : {} });
/** The field a sort goes by, and its direction: the editor's and a list menu's picker's. */
/**
 * One sort key's fields, `prefix` naming them: its field, its Custom Field when it goes by one, and its direction; `again`
 * draws them again after a choice (the editor's panel, or a list menu's picker).
 */
export function sortKeyFields(prefix, key, again = redraw) {
  return [choose(`${prefix}by`, t('ruleSortBy'), key.by, sortChoices(), by => { Object.assign(key, freshKey(by, key)); if (by !== 'field') delete key.field; }, again),
    key.by === 'field' && choose(`${prefix}field`, t('ruleCustomField'), key.field ?? '', (held.board.fields ?? []).map(field => [field.id, field.name]), field => { key.field = field; }, again),
    choose(`${prefix}order`, t('ruleOrder'), key.order, [['asc', t('ruleAscending')], ['desc', t('ruleDescending')]], order => { key.order = order; }, again)].filter(Boolean);
}

/**
 * A list's "every day" or "every Monday" sort (#1392), saved as a calendar rule of the board at 09:00 on the saving
 * Admin's clock; its menu `closed`, the Automation panel opens on the board's rules, saying it runs.
 */
export async function sortListRule(list, asked, close) {
  // One rule for one press: a second press while the first is saved makes no second rule.
  if (held.ruleSaving) return;
  const trigger = { kind: 'schedule', every: asked.every, ...asked.every === 'week' ? { days: [1] } : {}, time: '09:00', zone: zone(), list: list.id };
  held.ruleSaving = true;
  try {
    await api('POST', `boards/${boardId}/rules`, { name: t(asked.every === 'day' ? 'ruleSortDailyNamed' : 'ruleSortMondayNamed', list.name).slice(0, 100),
      trigger, actions: [{ do: 'sort', by: asked.by, order: asked.order, ...asked.field ? { field: asked.field } : {} }] });
  } catch (error) { say(reasonSaid(error.reason)); return; } finally { held.ruleSaving = false; }
  close();
  held.ruleDraft = null;
  showPanel('automation');
  held.menuSaid = t('ruleMadeRunning');
  await readRules();
}

async function saveRule() {
  const draft = held.ruleDraft;
  // One rule for one press: a second press while the first is saved sends nothing.
  if (held.ruleSaving) return;
  held.ruleSaving = true;
  try {
    // A name said from a trigger the gate would refuse (a date cleared) is not said: the gate's refusal is shown instead.
    let name = draft.name.trim();
    if (!name) try { name = triggerSaid(draft.trigger).slice(0, 100); } catch { name = t('ruleNew'); }
    if (draft.id) await api('PATCH', `rules/${draft.id}`, { name, trigger: draft.trigger, actions: draft.actions });
    else await api('POST', `boards/${boardId}/rules`, { name, trigger: draft.trigger, actions: draft.actions });
    held.menuSaid = t(draft.id ? 'ruleSaved' : 'ruleMadeRunning');
    // Another draft opened while this one was saved stays open.
    if (held.ruleDraft !== draft) { await readRules(); return; }
    held.ruleDraft = null;
    await readRules();
    document.getElementById('rule-new')?.focus();
  } catch (error) { held.menuSaid = reasonSaid(error.reason); redraw(); } finally { held.ruleSaving = false; }
}

/** What other areas draw at the head of the editor (a button's templates, #1393), given the draft. */
export const editorHeads = [];
function drawEditor(body) {
  const draft = held.ruleDraft;
  const box = el('div', { class: 'rule-editor' }, ...editorHeads.map(drawn => drawn(draft)));
  box.append(el('label', { class: 'rule-field', for: 'rule-name' }, el('span', { text: t(moreTriggers.find(one => one.of(draft.trigger))?.nameWord ?? 'ruleName') }),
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
/** A scheduled rule run at once by an Admin, as its schedule would. */
async function runNow(rule) {
  // It runs as the press is answered: one that failed or stopped says so, and where to read why. One at a time from this
  // page; the server refuses a second while the first runs (buttonRunning).
  if (held.runningNow) return;
  held.runningNow = rule.id;
  try { held.menuSaid = t((await api('POST', `rules/${rule.id}/press`, {})).outcome === 'done' ? 'ruleRunQueued' : 'ruleRunFailed'); }
  catch (error) { held.menuSaid = reasonSaid(error.reason); }
  finally { held.runningNow = null; }
  await readRules();
  document.getElementById(`rule-run-${rule.id}`)?.focus();
}
async function remove(rule) {
  try { await api('DELETE', `rules/${rule.id}`); held.menuSaid = t('ruleDeleted', rule.name); held.ruleConfirm = null; if (held.ruleLogOf === rule.id) held.ruleLogOf = null; }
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
  return run.pressedBy ? t('rulePressedBy', ranSaid(run), run.pressedBy) : ranSaid(run);
}
/** Why a run failed: a list refused at the run is one no longer open on its board, not a rule left unfinished. */
const runWhy = why => why === 'listInvalid' ? t('ruleListGone') : reasonSaid(why);
function ranSaid(run) {
  const card = run.cardName ?? (run.card ? '…' : null);
  if (run.outcome === 'stopped') return t('ruleRanStopped', run.ruleName ?? '…', runWhy(run.why));
  if (run.outcome === 'failed') return card ? t('ruleRanFailed', run.ruleName ?? '…', card, runWhy(run.why)) : t('ruleRanFailedList', run.ruleName ?? '…', runWhy(run.why));
  // What it did, each kind of action once: a calendar run acts on each card of its list.
  const did = [...new Set(run.did ?? [])].map(kind => t(`ruleDo${kind[0].toUpperCase()}${kind.slice(1)}`)).join(t('ruleJoiner')) || t('ruleDidNothing');
  return card ? t('ruleRanOn', run.ruleName ?? '…', card, did) : t('ruleRanList', run.ruleName ?? '…', did);
}

/** One rule in the directory: its name and switch, what it does, who made it, and its controls. */
const ruleItem = rule => el('li', { class: 'rule', 'data-rule': rule.id, 'data-state': rule.stopped ? 'stopped' : rule.enabled ? 'on' : 'off' },
    el('div', { class: 'rule-head' }, el('strong', { dir: 'auto', id: `rule-name-${rule.id}`, text: rule.name }),
      el('button', { type: 'button', role: 'switch', class: 'check', id: `rule-on-${rule.id}`, 'aria-checked': String(rule.enabled && !rule.stopped), 'aria-labelledby': `rule-name-${rule.id}`,
        disabled: !mayChange(), text: stateSaid(rule), onclick: () => turn(rule, !(rule.enabled && !rule.stopped)) })),
    el('p', { class: 'rule-says', dir: 'auto', text: `${triggerSaid(rule.trigger)}: ${rule.actions.map(actionSaid).join(t('ruleJoiner'))}` }),
    el('p', { class: 'note', text: rule.lastRun ? t('ruleMadeByRan', rule.maker.name ?? '…', when(rule.lastRun.at)) : t('ruleMadeBy', rule.maker.name ?? '…') }),
    mayChange() && el('div', { class: 'row' },
      el('button', { type: 'button', id: `rule-edit-${rule.id}`, text: t('ruleEdit'), onclick: () => editRule({ id: rule.id, name: rule.name, trigger: rule.trigger, actions: rule.actions }) }),
      rule.trigger.kind === 'schedule' && rule.enabled && !rule.stopped && el('button', { type: 'button', id: `rule-run-${rule.id}`, text: t('ruleRunNow'), onclick: () => runNow(rule) }),
      held.ruleConfirm === rule.id
        ? el('button', { type: 'button', class: 'danger', id: `rule-delete-${rule.id}`, text: t(deleteWords(rule).sure), onclick: () => remove(rule) })
        : el('button', { type: 'button', id: `rule-delete-${rule.id}`, text: t('ruleDelete'), onclick: () => { held.ruleConfirm = rule.id; redraw(); document.getElementById(`rule-delete-${rule.id}`)?.focus(); } })),
    mayChange() && held.ruleConfirm === rule.id && deleteWords(rule).said && el('p', { class: 'note', role: 'alert', text: t(deleteWords(rule).said) }));
/** What deleting a rule asks, and warns of: a button's own words (#1393), or a rule's. */
const deleteWords = rule => moreTriggers.find(one => one.of(rule.trigger))?.deleteWords ?? { sure: 'ruleDeleteSure' };

/** The directory's groups, in the order of its side menu: Automations, Custom buttons, then More (reports and the log). */
const groups = [['automations', 'rulesGroupAutomations'], ['buttons', 'rulesGroupButtons'], ['more', 'rulesGroupMore']];
/** What runs of the log say of how they went: Error for one that failed, Warning for one stopped or doing nothing, else Info. */
const severities = { error: 'ruleSeverityError', warning: 'ruleSeverityWarning', info: 'ruleSeverityInfo' };

function drawDirectory(body) {
  if (!mayChange()) body.append(el('p', { class: 'note', text: t(closed ? 'boardClosedSaid' : 'rulesAdminsOnly') }));
  if (mayChange()) body.append(el('button', { type: 'button', class: 'primary', id: 'rule-new', text: t('ruleNew'), onclick: () => editRule() }));
  if (!held.rules) { body.append(el('p', { class: 'empty', text: t('rulesLoading') })); return; }
  // Each rule under the first section that has it, in the order they were added: a report's, a button's, then by its
  // trigger; each section in its group drawn in the order of the side menu (`place`), and one with nothing in it saying
  // so when it has its own empty words.
  const sections = [...moreSections, { section: 'card', group: 'automations', title: 'rulesTitle', place: 1, has: rule => rule.trigger.kind === 'card' },
    { section: 'schedule', group: 'automations', title: 'rulesScheduled', place: 2, has: rule => rule.trigger.kind === 'schedule' },
    { section: 'due', group: 'automations', title: 'rulesDue', place: 3, has: rule => rule.trigger.kind === 'due' }];
  const drawn = [...sections].sort((one, other) => one.place - other.place);
  for (const [group, title] of groups) {
    const box = el('section', { class: 'rule-group', 'data-group': group, 'aria-labelledby': `rules-group-${group}` }, el('h3', { id: `rules-group-${group}`, text: t(title) }));
    if (group === 'automations' && !held.rules.some(rule => sections.find(one => one.has(rule))?.group === group)) box.append(el('p', { class: 'empty', text: t('rulesNone') }));
    for (const { section, title: heading, empty } of drawn.filter(one => one.group === group)) {
      const these = held.rules.filter(rule => sections.find(one => one.has(rule))?.section === section);
      if (these.length) box.append(el('section', { class: 'rule-section', 'data-section': section, 'aria-labelledby': `rules-${section}` },
        el('h4', { id: `rules-${section}`, text: t(heading) }), el('ul', { class: 'rules' }, these.map(ruleItem))));
      else if (empty) box.append(el('p', { class: 'empty', 'data-empty': section, text: t(empty) }));
    }
    for (const part of directoryParts.filter(one => one.group === group)) box.append(part.draw() || '');
    if (group === 'more') box.append(drawActivity());
    body.append(box);
  }
}

/** The directory's Activity: every run of every rule and button, or of one rule picked, each with how it went. */
function drawActivity() {
  const log = held.ruleLog ?? [];
  const end = log.length ? held.ruleLogMore ? el('button', { type: 'button', id: 'rule-log-more', text: t('ruleLogMore'), onclick: loadMore }) : el('p', { class: 'empty', text: t('ruleLogNoMore') })
    : el('p', { class: 'empty', text: t('ruleLogNone') });
  return el('section', { class: 'rule-activity', id: 'rule-activity', 'aria-labelledby': 'rules-activity' },
    el('h4', { id: 'rules-activity', text: t('ruleActivity') }), el('p', { class: 'note', text: t('ruleNoQuota') }),
    held.rules.length > 0 && choose('rule-log-of', t('ruleLogOf'), held.ruleLogOf ?? '', [['', t('ruleLogAll')], ...held.rules.map(rule => [rule.id, rule.name])], rule => {
      held.ruleLogOf = rule || null;
      logFilter++;
      readRules().then(() => document.getElementById('rule-log-of')?.focus());
    }, () => {}),
    el('label', { class: 'rule-log-filter', for: 'rule-log-problems' }, el('input', { type: 'checkbox', id: 'rule-log-problems', checked: held.ruleLogProblems, onchange: event => {
      held.ruleLogProblems = event.target.checked;
      logFilter++;
      readRules().then(() => document.getElementById('rule-log-problems')?.focus());
    } }), el('span', { text: t('ruleLogProblems') })),
    log.length > 0 && el('ul', { class: 'rule-log' }, log.map(run => el('li', { tabindex: '-1', 'data-outcome': run.outcome, 'data-severity': run.severity },
      el('span', { class: 'rule-severity', text: t(severities[run.severity] ?? 'ruleSeverityInfo') }), el('p', { dir: 'auto', text: runSaid(run) }), el('time', { datetime: run.at, text: when(run.at) })))),
    end);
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
