import { api, el, failedWith, locale, say, t } from './shared.js';
import { boardId } from './board.js';
import { closeBoardMenu, closed, drawBoardMenu, heads, morePanels } from './board-menu.js';
import { isAdmin } from './who.js';
import { held } from './state.js';
import { labelText } from './activity-words.js';
import { workdays } from '../workdays.mjs';
import { icon } from '../auto-icons.mjs';

/** When this area starts: its menu item is in the board menu before it is first drawn, after Custom Fields', as it always followed them (../../areas.mjs pageAreas). */
export const starts = { when: 'menu-panels', after: ['custom-fields'] };

// Automation (#1392, spec #1365 stories 29, 66, 78 and 81; the Trello look #2361), from the board menu and the board's
// head: the board's rules, each a trigger and the actions it sets going, run by the Add-on on its own clock as the Admin
// who made it (store/rule-runs.mjs); and the automation log, each time a rule ran. The board's Admins make, change, turn
// on and off and delete rules; everyone else reads them. A list's menu offers its own automations (when a card is added
// here; sort every day or every Monday), which open this panel's editor with that rule ready (list-menu.js). What a
// trigger and an action may be: ../../rules.mjs.
// The screen is Trello's: a panel over the board with a side menu of Rules, Scheduled, Due date, Card buttons, Board
// buttons, Reports and Activity (design-reference-plan-board/d/automation.html), each its own list and the rule editor
// with its trigger and action sentences.
/**
 * What other areas add to the rules (#1393): buttons add their triggers and reports their action, each
 * { kind (the editor's choice), word, fresh(), draw(box, part, id), said(part), of(part) (whether a trigger or action is
 * theirs), and for a trigger nameWord (its editor's name field) and deleteWords ({sure, said}) }; and the report
 * templates' parts, { group, draw() }.
 * `ruleListeners` are told when the board's rules change.
 */
export const moreTriggers = [], moreActions = [], directoryParts = [], ruleListeners = [];
/** What other areas draw in the reports view, { group, draw() }, after its lede (reports.js, #1393). */
Object.assign(held, { rules: null, ruleLogOf: null, ruleLogProblems: false, ruleLogMore: false, ruleAgents: [], ruleLog: null, ruleDraft: null, ruleConfirm: null, ruleBoards: [],
  ruleBoardLists: {}, ruleSaving: false, runningNow: null, autoOpen: false, autoView: 'rules', autoSaid: '', autoPicking: null });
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
  } catch { held.autoSaid = t('loadFailed'); }
  if (held.autoOpen) drawAutomation();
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
  try { const more = await readLog(held.ruleLog?.at(-1)?.id); if (more) held.ruleLog = [...held.ruleLog ?? [], ...more]; } catch { held.autoSaid = t('loadFailed'); }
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
  if (!held.autoOpen || held.ruleDraft || rereading) return;
  rereading = setTimeout(() => { rereading = null; readRules(); }, 300);
};

/** The view a rule's trigger belongs in. */
const viewOfTrigger = trigger => trigger?.kind === 'button' ? (trigger.on === 'board' ? 'boardBtns' : 'cardBtns')
  : trigger?.kind === 'schedule' ? 'scheduled' : trigger?.kind === 'due' ? 'due' : 'rules';

/** The Automation panel opened on a view, or on the editor's view. */
export function openAutomation(view = 'rules') {
  held.autoOpen = true;
  held.autoView = view;
  held.ruleDraft = null;
  held.autoPicking = null;
  held.autoSaid = '';
  if (held.menuOpen) closeBoardMenu();
  drawAutomation();
  (document.getElementById('rule-name') ?? document.querySelector('#automation-panel h1'))?.focus();
  readRules();
}
/** The panel closed, the focus back on Automation in the board's head. */
export function closeAutomation() {
  held.autoOpen = false;
  held.ruleDraft = null;
  held.autoPicking = null;
  document.getElementById('automation-panel')?.remove();
  document.getElementById('automation-button')?.setAttribute('aria-expanded', 'false');
  document.getElementById('automation-button')?.focus();
}
/** The editor opened on a new rule (or a list's own, `draft`), or on one of the board's to change it. */
export function editRule(draft, view) {
  held.autoOpen = true;
  const fresh = view === 'cardBtns' || view === 'boardBtns' ? freshTrigger(view === 'boardBtns' ? 'boardButton' : 'cardButton') : null;
  held.ruleDraft = structuredClone(draft ?? { name: '', trigger: fresh, actions: [], pickCat: view === 'scheduled' ? 'schedule' : view === 'due' ? 'due' : 'card' });
  held.autoView = view ?? viewOfTrigger(held.ruleDraft.trigger);
  held.autoPicking = draft ? null : 'trigger';
  held.autoSaid = '';
  if (held.menuOpen) closeBoardMenu();
  drawAutomation();
  (document.getElementById('rule-name') ?? document.querySelector('#automation-panel h1'))?.focus();
  if (!held.rules) readRules();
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
export const redraw = () => { if (held.autoOpen) drawAutomation(); else drawBoardMenu(); };
/** A labelled select of the editor, its choice written to the draft. */
export function choose(id, label, value, options, set, again = redraw) {
  return el('label', { class: 'rule-field', for: id }, el('span', { text: label }),
    el('select', { id, onchange: event => { set(event.target.value); again(id); } },
      options.map(([key, text]) => el('option', { value: key, selected: key === value, text }))));
}
export const listOptions = (any = false, lists = held.board.lists) => [...any ? [['', t('ruleAnyList')]] : [], ...lists.map(list => [list.id, list.name])];
const unitOptions = () => Object.entries(unitWords).map(([unit, word]) => [unit, t(word)]);
const word = text => el('span', { class: 'word', text });
/** A select inside a sentence, its words around it. */
const inside = (id, label, value, options, set, again = redraw) => el('select', { id, class: 'select', 'aria-label': label,
  onchange: event => { set(event.target.value); again(id); } }, options.map(([key, text]) => el('option', { value: key, selected: key === value, text })));
/** A number or text field inside a sentence. @param {string} id @param {string} label */
const insideInput = (id, label, value, set, attributes = {}) => el('input', { id, class: 'input', 'aria-label': label, value: String(value ?? ''), ...attributes,
  oninput: event => set(event.target.value) });
/** A sentence row: its words and fields, wrapping on a narrow panel. */
const sentence = (...parts) => el('div', { class: 'au-sent' }, el('span', { class: 'words' }, parts));
/** The words of an event, a list and who did it, in the sentence. */
const cardSentence = (trigger, id) => sentence(
  word(t('automationWhenCardIs')),
  inside(id('event'), t('ruleEvent'), trigger.event, [['added', t('automationEventAdded')], ['created', t('automationEventCreated')], ['moved', t('automationEventMoved')]], event => { trigger.event = event; }),
  word(t('automationTheList')),
  inside(id('list'), t('ruleList'), trigger.list ?? '', listOptions(true), list => { trigger.list = list || null; }),
  word(t('automationBy')),
  inside(id('by'), t('ruleByWhom'), trigger.by ?? 'anyone', [['anyone', t('ruleByAnyone')], ['me', t('ruleByMe')]], by => { trigger.by = by; }));

/** A trigger's sentence, its fields written as they are chosen. */
function drawTrigger(box, trigger, id) {
  const more = moreTriggers.find(one => one.of(trigger));
  if (more) { more.draw(box, trigger); return; }
  if (trigger.kind === 'card') { box.append(cardSentence(trigger, id)); return; }
  if (trigger.kind === 'due') {
    box.append(sentence(word(t('automationWhenDue')), insideInput(id('amount'), t('ruleAmount'), trigger.amount, amount => { trigger.amount = Number(amount); },
      { type: 'number', min: '1', max: String(units[trigger.unit]), inputmode: 'numeric' }),
    inside(id('unit'), t('ruleUnit'), trigger.unit, unitOptions(), unit => { trigger.unit = unit; trigger.amount = Math.min(trigger.amount, units[unit]); trigger.zone = zone(); })));
    if (trigger.unit === 'workdays') box.append(el('p', { class: 'note', id: id('workdays'), text: workdaysSaid(trigger.zone) }));
    return;
  }
  box.append(sentence(inside(id('every'), t('ruleEvery'), trigger.every, [['day', t('ruleDaily')], ['workday', t('ruleWorkdaily')], ['week', t('ruleWeekly')], ['month', t('ruleMonthly')],
    ['year', t('ruleYearly')], ['once', t('ruleOnce')]], every => {
    trigger.every = every;
    for (const part of ['days', 'day', 'date', 'nth', 'weekday', 'month']) delete trigger[part];
    if (every === 'week') trigger.days = [1];
    if (every === 'month' || every === 'year') trigger.day = 1;
    if (every === 'year') trigger.month = 1;
    if (every === 'once') trigger.date = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  })));
  if (trigger.every === 'week') box.append(el('div', { class: 'au-sent' }, el('fieldset', { class: 'rule-days' }, el('legend', { class: 'visually-hidden', text: t('ruleDaysOfWeek') }),
    [1, 2, 3, 4, 5, 6, 0].map(day => el('label', { class: 'rule-day' }, el('input', { type: 'checkbox', id: id(`day-${day}`), checked: trigger.days.includes(day),
      onchange: event => { trigger.days = event.target.checked ? [...trigger.days, day] : trigger.days.filter(one => one !== day); } }), el('span', { text: weekday(day) }))))));
  if (trigger.every === 'month') {
    // On a day of the month, its last day or last working day, or its first to fourth or last weekday.
    const which = trigger.nth !== undefined ? 'nth' : typeof trigger.day === 'string' ? trigger.day : 'day';
    const row = el('div', { class: 'au-sent' }, el('span', { class: 'words' },
      word(t('automationOn')),
      inside(id('month-on'), t('ruleMonthOn'), which, [['day', t('ruleMonthDay')], ['last', t('ruleMonthLast')], ['lastWorking', t('ruleMonthLastWorking')], ['nth', t('ruleMonthNth')]], on => {
        for (const part of ['day', 'nth', 'weekday']) delete trigger[part];
        if (on === 'nth') Object.assign(trigger, { nth: 1, weekday: 1 }); else trigger.day = on === 'day' ? 1 : on;
      })));
    if (which === 'day') row.querySelector('.words').append(insideInput(id('day'), t('ruleDayOfMonth'), trigger.day, day => { trigger.day = Number(day); }, { type: 'number', min: '1', max: '31', inputmode: 'numeric' }));
    if (which === 'nth') row.querySelector('.words').append(
      inside(id('nth'), t('ruleWhichOne'), String(trigger.nth), Object.entries(ordinals).map(([nth, said]) => [nth, t(said)]), nth => { trigger.nth = nth === 'last' ? nth : Number(nth); }),
      inside(id('weekday'), t('ruleWeekday'), String(trigger.weekday), weekdayOptions(), day => { trigger.weekday = Number(day); }));
    box.append(row);
  }
  if (trigger.every === 'year') box.append(sentence(word(t('automationOn')),
    inside(id('month'), t('ruleMonth'), String(trigger.month), Array.from({ length: 12 }, (_, index) =>
      [String(index + 1), new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, index, 1)))]), month => { trigger.month = Number(month); }),
    insideInput(id('day'), t('ruleDayOfMonth'), trigger.day, day => { trigger.day = Number(day); }, { type: 'number', min: '1', max: '31', inputmode: 'numeric' })));
  if (trigger.every === 'once') box.append(sentence(word(t('automationOn')),
    insideInput(id('date'), t('ruleDate'), trigger.date, date => { trigger.date = date; }, { type: 'date' })));
  box.append(sentence(word(t('automationAt')), insideInput(id('time'), t('ruleTime'), trigger.time, time => { trigger.time = time; trigger.zone = zone(); }, { type: 'time' }),
    word(t('automationOnTheCardsOf')),
    inside(id('list'), t('ruleScheduleList'), trigger.list ?? '', [...listOptions(), ['', t('ruleNoList')]], list => { trigger.list = list || null; })));
  // Its time is on the clock of the zone it was saved in, the saving Admin's: said, so a reader elsewhere knows.
  box.append(el('p', { class: 'note', id: id('zone'), text: t('ruleZone', trigger.zone) }));
  if (trigger.every === 'workday' || trigger.day === 'lastWorking') box.append(el('p', { class: 'note', id: id('workdays'), text: workdaysSaid(trigger.zone) }));
}
/** The days of the week to pick from, Monday first. */
const weekdayOptions = () => [1, 2, 3, 4, 5, 6, 0].map(day => [String(day), weekday(day)]);

/** One action's sentence, its fields written as they are chosen. The picker's rows are not list items. */
function drawAction(action, index, prefix = `rule-action-${index}`, tag = 'li') {
  const id = name => `${prefix}-${name}`;
  const row = el(tag, { class: 'rule-action au-sent' });
  const more = moreActions.find(one => one.of(action));
  if (more) {
    more.draw(row, action, id);
    return row;
  }
  const words = el('span', { class: 'words' });
  const add = (...parts) => words.append(...parts.flat().filter(Boolean));
  switch (action.do) {
    case 'move': case 'copy': {
      const on = action.board ?? held.board.id;
      const lists = on === held.board.id ? held.board.lists : held.ruleBoardLists[on] ?? [];
      add(inside(id('do'), t('ruleActionN', String(index + 1)), action.do, [['move', t('automationMove')], ['copy', t('automationCopy')]], kind => { action.do = kind; }),
        word(t('automationTheCardTo')),
        inside(id('at'), t('rulePosition'), action.at, [['top', t('automationTop')], ['bottom', t('automationBottom')]], at => { action.at = at; }),
        word(t('automationOfList')),
        inside(id('list'), t('ruleList'), action.list ?? '', listOptions(false, lists), list => { action.list = list; }));
      if (held.ruleBoards.length) add(word(t('automationOnBoard')), inside(id('board'), t('ruleBoard'), on,
        [[held.board.id, held.board.name], ...held.ruleBoards.filter(board => board.role === 'admin' || board.role === 'member').map(board => [board.id, board.name])],
        async board => {
          if (board === held.board.id) delete action.board; else action.board = board;
          const lists = board === held.board.id ? held.board.lists : await boardLists(board);
          // Another board picked while these lists were read: its own answer fills the list.
          if ((action.board ?? held.board.id) !== board) return;
          action.list = lists[0]?.id ?? null;
          redraw();
        }));
      if (action.do === 'copy') add(inside(id('comments'), t('ruleComments'), String(Boolean(action.comments)), [['false', t('ruleCopyWithout')], ['true', t('ruleCopyWith')]],
        comments => { if (comments === 'true') action.comments = true; else delete action.comments; }));
      break;
    }
    case 'complete': case 'dueComplete':
      add(word(t(action.do === 'complete' ? 'automationMarkCard' : 'automationMarkDue')),
        inside(id('on'), t('ruleMark'), String(action.on), [['true', t('ruleMarkComplete')], ['false', t('ruleMarkIncomplete')]], on => { action.on = on === 'true'; }));
      break;
    case 'remove':
      add(word(t('automationRemove')), inside(id('what'), t('ruleWhat'), action.what, Object.entries(removeWords).map(([what, said]) => [what, t(said)]), what => {
        action.what = what;
        if (what === 'label') action.label = held.board.labels[0]?.id ?? null; else delete action.label;
        if (!['checklist', 'attachment', 'link'].includes(what)) delete action.title; else action.title ??= '';
      }), word(t('automationFromCard')));
      if (action.title !== undefined) add(insideInput(id('title'), t('ruleItsTitle'), action.title, title => { action.title = title; }, { type: 'text', maxlength: action.what === 'checklist' ? '512' : '256' }));
      if (action.what === 'label') add(inside(id('label'), t('labels'), action.label ?? '', held.board.labels.map(label => [label.id, labelText(label)]), label => { action.label = label; }));
      break;
    case 'join': add(word(t('ruleJoin'))); break;
    case 'leave': add(word(t('ruleLeave'))); break;
    case 'dates': {
      const on = action.on ?? 'later';
      add(word(t('automationSetThe')), inside(id('which'), t('ruleWhichDate'), action.which, [['start', t('ruleStartDate')], ['due', t('ruleDueDate')]], which => { action.which = which; }),
        word(t('automationDateTo')), inside(id('on'), t('ruleSetTo'), on, Object.entries(dateChoices).map(([choice, said]) => [choice, t(said)]), choice => {
          for (const part of ['amount', 'unit', 'weekday', 'day', 'date']) delete action[part];
          Object.assign(action, { on: choice, zone: zone() }, choice === 'later' ? { amount: 1, unit: 'days' } : {}, choice === 'weekday' ? { weekday: 1 } : {},
            choice === 'date' ? { date: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10) } : {});
        }));
      if (on === 'later') add(insideInput(id('amount'), t('ruleAfterRun'), action.amount, amount => { action.amount = Number(amount); }, { type: 'number', min: '0', max: String(units[action.unit]), inputmode: 'numeric' }),
        inside(id('unit'), t('ruleUnit'), action.unit, unitOptions(), unit => { action.unit = unit; action.amount = Math.min(action.amount, units[unit]); }));
      if (on === 'weekday' || on === 'nextWeek') add(inside(id('weekday'), t('ruleWeekday'), action.weekday === undefined ? '' : String(action.weekday),
        [...on === 'nextWeek' ? [['', t('ruleAWeekOn')]] : [], ...weekdayOptions()], day => { if (day === '') delete action.weekday; else action.weekday = Number(day); }));
      if (on === 'nextMonth') add(inside(id('day'), t('ruleDayOfMonth'), action.day === undefined ? '' : String(action.day),
        [['', t('ruleSameDay')], ...Array.from({ length: 31 }, (_, at) => [String(at + 1), String(at + 1)])], day => { if (day === '') delete action.day; else action.day = Number(day); }));
      if (on === 'date') add(insideInput(id('date'), t('ruleDate'), action.date, date => { action.date = date; }, { type: 'date' }));
      if (on !== 'later') add(insideInput(id('time'), t('ruleTimeOptional'), action.time ?? '', time => { if (time) action.time = time; else delete action.time; }, { type: 'time' }));
      if (on === 'later' && action.unit === 'workdays') add(el('span', { class: 'note', id: id('workdays'), text: workdaysSaid(action.zone) }));
      break;
    }
    case 'sort':
      add(word(t('automationSortTheList')), inside(id('list'), t('ruleList'), action.list ?? '', listOptions(), list => { action.list = list; }),
        word(t('automationBy')), inside(id('by'), t('ruleSortBy'), action.by, sortChoices(), by => { Object.assign(action, freshKey(by, action)); if (by !== 'field') delete action.field; }),
        action.by === 'field' && inside(id('field'), t('ruleCustomField'), action.field ?? '', (held.board.fields ?? []).map(field => [field.id, field.name]), field => { action.field = field; }),
        inside(id('order'), t('ruleOrder'), action.order, [['asc', t('ruleAscending')], ['desc', t('ruleDescending')]], order => { action.order = order; }),
        word(t('automationThenBy')), inside(id('then'), t('ruleSortThenBy'), action.then?.by ?? '', [['', t('ruleSortNothing')], ...sortChoices()],
          by => { if (by) action.then = freshKey(by, action.then); else delete action.then; }));
      if (action.then) add(inside(id('then-by'), t('ruleSortBy'), action.then.by, sortChoices(), by => { Object.assign(action.then, freshKey(by, action.then)); if (by !== 'field') delete action.then.field; }),
        action.then.by === 'field' && inside(id('then-field'), t('ruleCustomField'), action.then.field ?? '', (held.board.fields ?? []).map(field => [field.id, field.name]), field => { action.then.field = field; }),
        inside(id('then-order'), t('ruleOrder'), action.then.order, [['asc', t('ruleAscending')], ['desc', t('ruleDescending')]], order => { action.then.order = order; }));
      break;
    case 'label':
      add(held.board.labels.length ? [word(t('automationAddTheLabel')),
        inside(id('label'), t('labels'), action.label ?? '', held.board.labels.map(label => [label.id, labelText(label)]), label => { action.label = label; })]
        : [el('span', { class: 'note', text: t('noLabels') })]);
      break;
    case 'member':
      add(word(t('automationAdd')), inside(id('person'), t('ruleWho'), action.person ?? '', held.board.people.map(person => [person.id, person.name ?? '…']), person => { action.person = person; }), word(t('automationToTheCard')));
      break;
    case 'mention':
      add(word(t('automationMention')), held.ruleAgents.length ? inside(id('agent'), t('ruleAgent'), action.agent ?? '', held.ruleAgents.map(agent => [agent.id, agent.name]), agent => { action.agent = agent; })
        : word(t('ruleNoAgents')));
      break;
    case 'comment':
      add(word(t('automationPostComment')), insideInput(id('text'), t('ruleCommentText'), action.text, text => { action.text = text; }, { type: 'text', maxlength: '4000', dir: 'auto' }));
      break;
    default: add(word('…'));
  }
  if (action.do === 'mention') add(insideInput(id('text'), t('ruleMessage'), action.text, text => { action.text = text; }, { type: 'text', maxlength: '4000', dir: 'auto' }));
  row.append(words);
  return row;
}

/** The fields a sort may go by: a Custom Field only on a board that has one. */
const sortChoices = () => Object.entries(sortWords).filter(([by]) => by !== 'field' || held.board.fields?.length).map(([by, said]) => [by, t(said)]);
/** A sort key with a field chosen, its direction kept, its Custom Field the board's first. */
const freshKey = (by, was) => ({ by, order: was?.order ?? 'asc', ...by === 'field' ? { field: held.board.fields[0].id } : {} });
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
  openAutomation('scheduled');
  held.autoSaid = t('ruleMadeRunning');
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
    if (!name) try { name = draft.trigger.kind === 'button' ? t('ruleNew') : triggerSaid(draft.trigger).slice(0, 100); } catch { name = t('ruleNew'); }
    if (draft.id) await api('PATCH', `rules/${draft.id}`, { name, trigger: draft.trigger, actions: draft.actions });
    else await api('POST', `boards/${boardId}/rules`, { name, trigger: draft.trigger, actions: draft.actions });
    held.autoSaid = t(draft.id ? 'ruleSaved' : 'ruleMadeRunning');
    // Another draft opened while this one was saved stays open.
    if (held.ruleDraft !== draft) { await readRules(); return; }
    held.ruleDraft = null;
    await readRules();
    document.getElementById('rule-new')?.focus();
  } catch (error) { held.autoSaid = reasonSaid(error.reason); redraw(); } finally { held.ruleSaving = false; }
}

/** What other areas draw at the head of the editor (a button's templates, #1393), given the draft. */
export const editorHeads = [];
/** A button's editor: its name, icon and templates, before its actions. */
function drawButtonForm(box) {
  const draft = held.ruleDraft;
  box.append(...editorHeads.map(drawn => drawn(draft)).filter(Boolean),
    el('label', { class: 'rule-field', for: 'rule-name' }, el('span', { text: t('buttonTitle') }),
      el('input', { id: 'rule-name', type: 'text', maxlength: '100', dir: 'auto', value: draft.name, oninput: event => { draft.name = event.target.value; } })));
  moreTriggers.find(one => one.of(draft.trigger))?.draw(box, draft.trigger);
}
/** A rule's name: optional, named after its trigger when it is left empty. */
function drawName(box) {
  const draft = held.ruleDraft;
  box.append(el('label', { class: 'rule-field', for: 'rule-name' }, el('span', { text: t('ruleName') }),
    el('input', { id: 'rule-name', type: 'text', maxlength: '100', dir: 'auto', value: draft.name, placeholder: t('ruleNameHint'), oninput: event => { draft.name = event.target.value; } })));
}

/** The picker's categories, each a word and an icon. */
const triggerCategories = () => [['card', 'card', 'ruleTriggerCard'], ['schedule', 'calendar', 'ruleTriggerSchedule'], ['due', 'clock', 'ruleTriggerDue']];
const actionCategories = () => [['move', 'arrowRight', 'automationCatMove'], ['addremove', 'plus', 'automationCatAddRemove'], ['dates', 'clock', 'automationCatDates'],
  ['content', 'comment', 'automationCatContent'], ['sort', 'sort', 'automationCatSort'],
  ...moreActions.length ? [['more', 'star', 'automationCatMore']] : []];
/** The actions a category offers, each a fresh one to be picked. */
function actionsOf(category) {
  const rows = { move: () => [freshAction('move')], addremove: () => [freshAction('label'), freshAction('member'), freshAction('remove'), freshAction('join'), freshAction('leave')],
    dates: () => [freshAction('dates'), freshAction('complete'), freshAction('dueComplete')], content: () => [freshAction('comment'), freshAction('mention')],
    sort: () => [freshAction('sort')], more: () => moreActions.map(one => one.fresh()) };
  return (rows[category] ?? rows.move)();
}
/** One category's rows in a picker, the chosen one pressed. */
const categoryRow = (categories, chosen, set) => el('div', { class: 'au-cats', role: 'group' }, categories.map(([key, ic, said]) =>
  el('button', { type: 'button', 'data-cat': key, 'aria-pressed': String(key === chosen), onclick: () => set(key) }, icon(ic, 20), el('span', { text: t(said) }))));
/** The plus that picks a sentence into the rule. */
const pickButton = () => el('button', { type: 'button', class: 'go', 'aria-label': t('automationAddToRule') }, icon('plus'));
/** Put the plus at the end of a sentence's fields, and pick the sentence into the rule when it is pressed. */
function pickInto(container, pick) {
  const rows = container.querySelectorAll('.au-sent');
  const at = rows[rows.length - 1];
  at.append(pickButton());
  at.querySelector('.go').addEventListener('click', pick);
}

/** The trigger picker: a category of triggers, each a sentence to pick. */
function triggerPicker(box) {
  const draft = held.ruleDraft;
  const chosen = draft.pickCat ?? 'card';
  box.append(categoryRow(triggerCategories(), chosen, key => { draft.pickCat = key; redraw(); document.querySelector(`#automation-panel [data-cat="${key}"]`)?.focus(); }));
  draft.picks ??= {};
  const preview = draft.picks[`t-${chosen}`] ??= chosen === 'card' ? { kind: 'card', event: 'added', list: null, by: 'anyone' } : freshTrigger(chosen);
  const fields = el('div', { class: 'au-trigger' });
  drawTrigger(fields, preview, name => `pick-trigger-${name}`);
  pickInto(fields, () => { draft.trigger = structuredClone(preview); held.autoPicking = null; redraw(); document.querySelector('#automation-panel .au-trigger .au-sent select')?.focus(); });
  box.append(fields);
}
/** The action picker: a category of actions, each a sentence to pick. */
function actionPicker(box) {
  const draft = held.ruleDraft;
  const chosen = draft.pickCat ?? 'move';
  box.append(categoryRow(actionCategories(), chosen, key => { draft.pickCat = key; redraw(); document.querySelector(`#automation-panel [data-cat="${key}"]`)?.focus(); }));
  draft.picks ??= {};
  actionsOf(chosen).forEach((action, at) => {
    const picked = draft.picks[`a-${chosen}-${at}`] ??= action;
    const row = drawAction(picked, at, `pick-action-${at}`, 'div');
    row.append(pickButton());
    row.querySelector('.go').addEventListener('click', () => { draft.actions.push(structuredClone(picked)); held.autoPicking = null; redraw(); document.getElementById('rule-save')?.focus(); });
    box.append(row);
  });
}
/** The trigger asked for, the chosen one written as it is, or nothing. */
function drawTriggerStep(box) {
  const draft = held.ruleDraft;
  box.append(el('h2', { class: 'au-step-h', text: t('automationSelectTrigger') }));
  if (held.autoPicking === 'trigger') { triggerPicker(box); return; }
  if (!draft.trigger) {
    box.append(el('button', { type: 'button', class: 'au-add', id: 'rule-add-trigger', onclick: () => { held.autoPicking = 'trigger'; draft.pickCat ??= 'card'; redraw(); document.querySelector('#automation-panel [data-cat]')?.focus(); } }, icon('plus'), t('automationAddTrigger')));
    return;
  }
  const holder = el('div', { class: 'au-trigger' }, el('div', { class: 'au-trigger-head' }, el('span', { class: 'note', text: t('ruleTrigger') }),
    el('button', { type: 'button', class: 'ibtn', id: 'rule-remove-trigger', 'aria-label': t('automationRemoveTrigger'), title: t('automationRemoveTrigger'),
      onclick: () => { draft.trigger = null; draft.actions = []; held.autoPicking = 'trigger'; redraw(); document.querySelector('#automation-panel [data-cat]')?.focus(); } }, icon('close'))));
  const fields = el('div', { class: 'au-trigger-fields' });
  drawTrigger(fields, draft.trigger, name => `rule-${name}`);
  holder.append(fields);
  box.append(holder);
}
/** One of the rule's actions as a sentence, with its way out. */
function drawChosenAction(action, index) {
  const row = drawAction(action, index);
  row.append(el('button', { type: 'button', class: 'ibtn', id: `rule-action-${index}-remove`, 'aria-label': t('ruleRemoveAction'), title: t('ruleRemoveAction'),
    onclick: () => { held.ruleDraft.actions.splice(index, 1); redraw(); document.getElementById('rule-add-action')?.focus(); } }, icon('close')));
  return row;
}
/** The actions asked for, the chosen ones written as they are, and their way to add another. */
function drawActionsStep(box) {
  const draft = held.ruleDraft;
  box.append(el('h2', { class: 'au-step-h', text: t('automationSelectAction') }));
  box.append(el('ol', { class: 'rule-actions' }, draft.actions.map(drawChosenAction)));
  if (held.autoPicking === 'action') actionPicker(box);
  else if (draft.actions.length < 10) box.append(el('button', { type: 'button', class: 'au-add', id: 'rule-add-action', onclick: () => {
    held.autoPicking = 'action'; draft.pickCat = 'move'; redraw(); document.querySelector('#automation-panel [data-cat]')?.focus(); } }, icon('plus'), t('ruleAddAction')));
}
/** The steps of a rule, the one being made marked. */
const stepper = draft => {
  const step = !draft.trigger ? 1 : !draft.actions.length ? 2 : 3;
  const one = n => el('span', { class: `n${n === step ? ' is-on' : n < step ? ' is-done' : ''}`, 'aria-current': n === step ? 'step' : 'false' }, n < step ? icon('check', 12) : document.createTextNode(String(n)));
  return el('div', { class: 'au-steps', 'aria-label': t('automationReview') }, one(1), el('span', { class: 'chev' }, icon('chevRight', 20)), one(2), el('span', { class: 'chev' }, icon('chevRight', 20)), one(3));
};
/** The editor: its title, its save and cancel, its steps and the trigger and actions it is made of. */
function drawEditor(main) {
  const draft = held.ruleDraft;
  const button = draft.trigger?.kind === 'button';
  const title = button ? (draft.id ? t('auEditRule') : draft.trigger.on === 'board' ? t('auCreateBoardBtn') : t('auCreateCardBtn'))
    : draft.id ? t('auEditRule') : { rules: t('auCreateRule'), scheduled: t('auCreateSched'), due: t('auCreateDue') }[held.autoView] ?? t('auCreateRule');
  const canSave = button ? Boolean(draft.name.trim() && draft.actions.length) : Boolean(draft.trigger && draft.actions.length);
  main.append(el('div', { class: 'au-head' }, el('h1', { id: 'automation-title', tabindex: '-1' }, title, el('span', { class: 'info', title: t('automationTriggerInfo'), 'aria-label': t('automationTriggerInfo') }, icon('info', 20))),
    el('div', { class: 'acts' },
      el('button', { type: 'button', class: 'btn btn-primary', id: 'rule-save', disabled: !canSave, text: t('ruleSave'), onclick: saveRule }),
      el('button', { type: 'button', class: 'btn', id: 'rule-cancel', text: t('cancel'), onclick: () => {
        held.ruleDraft = null; held.autoPicking = null; held.autoSaid = ''; redraw(); document.getElementById('rule-new')?.focus(); } }))));
  if (!button) main.append(stepper(draft));
  const form = el('div', { class: 'au-form' });
  if (button) drawButtonForm(form);
  else {
    drawName(form);
    drawTriggerStep(form);
    if (draft.trigger) drawActionsStep(form);
  }
  if (button) drawActionsStep(form);
  // A trigger filled in halfway (a date cleared) says nothing yet: the review waits for it, and the gate decides.
  let review = '';
  if (canSave) try { review = `${button ? '' : `${triggerSaid(draft.trigger)}, `}${draft.actions.map(actionSaid).join(t('ruleJoiner'))}`; } catch { review = ''; }
  if (review) form.append(el('h2', { class: 'au-step-h', text: t('automationReview') }), el('div', { class: 'au-rule' },
    el('p', { class: 'txt', dir: 'auto' }, button ? el('span', { class: 'btn-face', text: draft.name }) : null, el('span', { text: review }))));
  main.append(form);
}

async function turn(rule, enabled) {
  try { await api('PATCH', `rules/${rule.id}`, { enabled }); held.autoSaid = t(enabled ? 'ruleTurnedOn' : 'ruleTurnedOff', rule.name); }
  catch (error) { held.autoSaid = reasonSaid(error.reason); }
  await readRules();
  document.getElementById(`rule-on-${rule.id}`)?.focus();
}
/** A scheduled rule run at once by an Admin, as its schedule would. */
async function runNow(rule) {
  // It runs as the press is answered: one that failed or stopped says so, and where to read why. One at a time from this
  // page; the server refuses a second while the first runs (buttonRunning).
  if (held.runningNow) return;
  held.runningNow = rule.id;
  try { held.autoSaid = t((await api('POST', `rules/${rule.id}/press`, {})).outcome === 'done' ? 'ruleRunQueued' : 'ruleRunFailed'); }
  catch (error) { held.autoSaid = reasonSaid(error.reason); }
  finally { held.runningNow = null; }
  await readRules();
  document.getElementById(`rule-run-${rule.id}`)?.focus();
}
async function remove(rule) {
  try { await api('DELETE', `rules/${rule.id}`); held.autoSaid = t('ruleDeleted', rule.name); held.ruleConfirm = null; if (held.ruleLogOf === rule.id) held.ruleLogOf = null; }
  catch (error) { held.autoSaid = reasonSaid(error.reason); }
  await readRules();
  document.getElementById('rule-new')?.focus();
}
/** A rule's own log: the Activity view, read for it. */
const showLog = rule => {
  held.ruleLogOf = rule.id;
  logFilter++;
  openAutomation('activity');
  document.getElementById('rule-log-of')?.focus();
};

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

/** One rule in the list: its name and switch, what it does, who made it, and its controls. */
const ruleItem = rule => el('li', { class: 'rule', 'data-rule': rule.id, 'data-state': rule.stopped ? 'stopped' : rule.enabled ? 'on' : 'off' },
    el('div', { class: 'rule-head' }, el('strong', { dir: 'auto', id: `rule-name-${rule.id}`, text: rule.name }),
      el('button', { type: 'button', role: 'switch', class: 'check', id: `rule-on-${rule.id}`, 'aria-checked': String(rule.enabled && !rule.stopped), 'aria-labelledby': `rule-name-${rule.id}`,
        disabled: !mayChange(), text: stateSaid(rule), onclick: () => turn(rule, !(rule.enabled && !rule.stopped)) })),
    el('p', { class: 'rule-says', dir: 'auto', text: `${triggerSaid(rule.trigger)}: ${rule.actions.map(actionSaid).join(t('ruleJoiner'))}` }),
    el('p', { class: 'note', text: rule.lastRun ? t('ruleMadeByRan', rule.maker.name ?? '…', when(rule.lastRun.at)) : t('ruleMadeBy', rule.maker.name ?? '…') }),
    mayChange() && el('div', { class: 'row' },
      el('button', { type: 'button', class: 'ibtn', id: `rule-edit-${rule.id}`, 'aria-label': t('ruleEdit'), title: t('ruleEdit'), onclick: () => editRule({ id: rule.id, name: rule.name, trigger: rule.trigger, actions: rule.actions }) }, icon('pencil')),
      rule.trigger.kind === 'schedule' && rule.enabled && !rule.stopped && el('button', { type: 'button', class: 'ibtn', id: `rule-run-${rule.id}`, 'aria-label': t('ruleRunNow'), title: t('ruleRunNow'), onclick: () => runNow(rule) }, icon('play')),
      el('button', { type: 'button', class: 'ibtn', id: `rule-log-${rule.id}`, 'aria-label': t('automationLog'), title: t('automationLog'), onclick: () => showLog(rule) }, icon('activity')),
      held.ruleConfirm === rule.id
        ? el('button', { type: 'button', class: 'danger', id: `rule-delete-${rule.id}`, text: t(deleteWords(rule).sure), onclick: () => remove(rule) })
        : el('button', { type: 'button', class: 'ibtn', id: `rule-delete-${rule.id}`, 'aria-label': t('ruleDelete'), title: t('ruleDelete'), onclick: () => { held.ruleConfirm = rule.id; redraw(); document.getElementById(`rule-delete-${rule.id}`)?.focus(); } }, icon('trash'))),
    mayChange() && held.ruleConfirm === rule.id && deleteWords(rule).said && el('p', { class: 'note', role: 'alert', text: t(deleteWords(rule).said) }));
/** What deleting a rule asks, and warns of: a button's own words (#1393), or a rule's. */
const deleteWords = rule => moreTriggers.find(one => one.of(rule.trigger))?.deleteWords ?? { sure: 'ruleDeleteSure' };
/** What runs of the log say of how they went: Error for one that failed, Warning for one stopped or doing nothing, else Info. */
const severities = { error: 'ruleSeverityError', warning: 'ruleSeverityWarning', info: 'ruleSeverityInfo' };

/** The views of the panel, in the side menu's order. */
const views = [['rules', 'rule', 'rulesTitle', 'automations'], ['scheduled', 'calendar', 'rulesScheduled', 'automations'], ['due', 'clock', 'rulesDue', 'automations'],
  ['cardBtns', 'card', 'rulesCardButtons', 'buttons'], ['boardBtns', 'board', 'rulesBoardButtons', 'buttons'], ['reports', 'chart', 'rulesReports', 'more'], ['activity', 'activity', 'ruleActivity', 'more']];
/** The side menu: its groups, and the view the person is on marked. */
function drawSide() {
  const side = el('nav', { class: 'au-side', 'aria-label': t('automation') }, el('h2', {}, icon('bolt'), el('span', { text: t('automation') })));
  for (const [group, title] of [['automations', 'rulesGroupAutomations'], ['buttons', 'rulesGroupButtons'], ['more', 'rulesGroupMore']]) {
    side.append(el('h3', { text: t(title) }));
    for (const [view, ic, said] of views.filter(([, , , at]) => at === group)) side.append(el('button', { type: 'button', 'data-auv': view,
      'aria-current': !held.ruleDraft && held.autoView === view ? 'page' : undefined, onclick: () => {
        held.ruleDraft = null; held.autoPicking = null; held.autoSaid = ''; held.autoView = view; redraw(); document.getElementById('automation-title')?.focus(); } },
    icon(ic), el('span', { class: 'fill', text: t(said) })));
  }
  return side;
}
/** The list view of a kind: its title, its create button, the examples when it has none, and its rules. */
function drawList(main) {
  const view = held.autoView;
  const buttonView = view === 'cardBtns' || view === 'boardBtns';
  const kind = view === 'scheduled' ? 'schedule' : view === 'due' ? 'due' : view === 'rules' ? 'card' : 'button';
  const title = view === 'rules' ? t('rulesTitle') : view === 'scheduled' ? t('rulesScheduled') : view === 'due' ? t('rulesDue')
    : view === 'cardBtns' ? t('rulesCardButtons') : t('rulesBoardButtons');
  const items = (held.rules ?? []).filter(rule => kind === 'button' ? rule.trigger.kind === 'button' && rule.trigger.on === (view === 'boardBtns' ? 'board' : 'card') : rule.trigger.kind === kind);
  main.append(el('div', { class: 'au-head' }, el('h1', { id: 'automation-title', tabindex: '-1', text: title }), el('div', { class: 'acts' },
    mayChange() && el('button', { type: 'button', class: 'btn btn-primary', id: 'rule-new', text: buttonView ? t('automationCreateButton') : t('automationCreate'),
      onclick: () => editRule(null, view) }))));
  if (!mayChange()) main.append(el('p', { class: 'note', text: t(closed ? 'boardClosedSaid' : 'rulesAdminsOnly') }));
  if (!held.rules) { main.append(el('p', { class: 'empty', text: t('rulesLoading') })); return; }
  if (buttonView) main.append(el('p', { class: 'st-lede', text: t(view === 'cardBtns' ? 'buttonCardSaid' : 'buttonBoardSaid') }));
  else if (!items.length) main.append(el('div', { class: 'au-explain' }, el('div', {},
    el('h2', { text: t(view === 'rules' ? 'automationRulesSaid' : view === 'scheduled' ? 'automationScheduledSaid' : 'automationDueSaid') }),
    el('h3', { text: t('automationExamples') }),
    el('ol', {}, (view === 'rules' ? ['automationExample1', 'automationExample2', 'automationExample3'] : view === 'scheduled' ? ['automationScheduledExample1', 'automationScheduledExample2'] : ['automationDueExample1', 'automationDueExample2']).map(said => el('li', { text: t(said) }))))));
  if (items.length) main.append(el('section', { class: 'rule-section', 'data-section': view === 'rules' ? 'card' : view === 'scheduled' ? 'schedule' : view === 'due' ? 'due' : view === 'cardBtns' ? 'cardButtons' : 'boardButtons' },
    el('ul', { class: 'rules' }, items.map(ruleItem))));
  else if (buttonView) main.append(el('p', { class: 'empty', 'data-empty': view, text: t(view === 'cardBtns' ? 'buttonsCardNone' : 'buttonsBoardNone') }));
}
/** The reports: the four templates, then the rules and buttons that make one. */
function drawReports(main) {
  main.append(el('div', { class: 'au-head' }, el('h1', { id: 'automation-title', tabindex: '-1', text: t('rulesReports') })));
  main.append(el('p', { class: 'st-lede', text: t('automationReportsSaid') }));
  for (const part of directoryParts.filter(one => one.group === 'more')) main.append(part.draw() || '');
  const reports = (held.rules ?? []).filter(rule => rule.actions.some(action => action.do === 'report' || moreActions.find(one => one.of(action))));
  if (reports.length) main.append(el('section', { class: 'rule-section', 'data-section': 'reports' }, el('ul', { class: 'rules' }, reports.map(ruleItem))));
}
/** The directory's Activity: every run of every rule and button, or of one rule picked, each with how it went. */
function drawActivity(main) {
  const log = held.ruleLog ?? [];
  const end = log.length ? held.ruleLogMore ? el('button', { type: 'button', class: 'btn', id: 'rule-log-more', text: t('ruleLogMore'), onclick: loadMore }) : el('p', { class: 'empty', text: t('ruleLogNoMore') })
    : el('p', { class: 'empty', text: t('ruleLogNone') });
  main.append(el('div', { class: 'au-head' }, el('h1', { id: 'automation-title', tabindex: '-1', text: t('ruleActivity') })),
    el('div', { class: 'au-quota' }, el('strong', { text: t('ruleNoQuota') })));
  main.append(el('section', { class: 'rule-activity', id: 'rule-activity' },
    held.rules?.length > 0 && choose('rule-log-of', t('ruleLogOf'), held.ruleLogOf ?? '', [['', t('ruleLogAll')], ...held.rules.map(rule => [rule.id, rule.name])], rule => {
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
    end));
}

/** The panel, drawn whole: its side menu, its list or editor, and its way out. */
export function drawAutomation() {
  if (!held.autoOpen || !held.board) { document.getElementById('automation-panel')?.remove(); return; }
  const board = document.getElementById('board');
  if (!board) return;
  let overlay = document.getElementById('automation-panel');
  if (!overlay) {
    overlay = el('div', { class: 'au-overlay', id: 'automation-panel' });
    board.append(overlay);
  }
  const active = document.activeElement && overlay.contains(document.activeElement) ? document.activeElement : null;
  const focused = active?.id || null;
  const caret = active && typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd] : null;
  const main = el('div', { class: 'au-main', id: 'automation-main' });
  if (held.ruleDraft) drawEditor(main);
  else if (held.autoView === 'reports') drawReports(main);
  else if (held.autoView === 'activity') drawActivity(main);
  else drawList(main);
  if (held.autoSaid) main.append(el('p', { class: 'au-said', role: 'status', text: held.autoSaid }));
  const panel = el('section', { class: 'au-panel', role: 'dialog', 'aria-label': t('automation') }, drawSide(), main,
    el('button', { type: 'button', class: 'ibtn au-x', id: 'automation-close', 'aria-label': t('close'), title: t('close'), onclick: closeAutomation }, icon('close')));
  panel.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); closeAutomation(); } });
  overlay.replaceChildren(panel);
  document.getElementById('automation-button')?.setAttribute('aria-expanded', 'true');
  if (focused) { const again = document.getElementById(focused); again?.focus(); if (caret && again && typeof again.setSelectionRange === 'function') again.setSelectionRange(...caret); }
}

/** Automation in the board's head too, beside its menu: the panel. */
const headButton = el('button', { type: 'button', class: 'board-menu-button', id: 'automation-button', 'aria-haspopup': 'dialog', 'aria-controls': 'automation-panel',
  'aria-expanded': 'false', 'aria-label': t('automation'), title: t('automation') }, icon('bolt'));
headButton.addEventListener('click', () => { held.ruleDraft = null; held.autoPicking = null; openAutomation('rules'); });
heads.push(() => { const menu = document.getElementById('board-menu-button'); if (menu && !headButton.isConnected) menu.before(headButton); });

/** The board menu's item: the same panel (#2361). It is no board-menu panel of its own: it opens over the board. */
export const start = () => morePanels.push({
  name: 'automation', title: 'automation', place: 20, draw: body => body.append(),
  item: () => el('button', { type: 'button', id: 'menu-automation', text: t('automation'), onclick: () => { held.ruleDraft = null; held.autoPicking = null; openAutomation('rules'); } }),
});
