import { readOrder } from './read-order.js';
import { api, el, failedWith, locale, notice, showHere, t } from './shared.js';
import { boardId } from './board.js';
import { closeBoardMenu, closed, heads, morePanels } from './board-menu.js';
import { bySaid, choose, drawEditor, freshTrigger, redraw } from './rule-editor.js';
import { isAdmin } from './who.js';
import { held, personNamed } from './state.js';
import { busyOf, hold, region } from './settled.js';
import { labelText } from './activity-words.js';
import { workdays } from '../workdays.mjs';
import { icon } from '../auto-icons.mjs';
import { drawApps } from './app-automations.js';
import { copyRule } from './rule-copy.js';
import { closeRuleLog, keepRuleLog, refreshRuleLog, toggleRuleLog } from './rule-log.js';
import { drawVideo } from './rule-video.js';
import { contentWhy, pressSaid } from './content-parts.js';
import { drawSuggestions } from './suggestions.js';
export { choose, redraw } from './rule-editor.js';
export { editorHeads, listOptions, sortKeyFields } from './rule-editor.js';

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
 * theirs), and for a trigger nameWord (its editor's name field), deleteWords ({sure, said}) warns(trigger) (why it acts
 * nowhere as it stands, #5657) and copied(trigger) (what a copy of it asks for) }; and the report
 * templates' parts, { group, draw() }.
 * `ruleListeners` are told when the board's rules change.
 */
export const moreTriggers = [], moreActions = [], directoryParts = [], ruleListeners = [];
/** What other areas draw at the head of the Rules view, { draw(), only(rules) }: which of its rules it lists, when it is asked for some alone (entering.js, rule-sets.js, #5841). */
export const ruleHeads = [];
/** The views of the side menu another area draws, by their name (rule-sets.js). @type {Record<string,(main:HTMLElement)=>void>} */
export const moreViews = {};
/** What other areas draw in the reports view, { group, draw() }, after its lede (reports.js, #1393). */
Object.assign(held, { rules: null, ruleLogOf: null, ruleLogProblems: false, ruleLogMore: false, ruleAgents: [], ruleLog: null, ruleDraft: null, ruleConfirm: null, ruleBoards: [],
  ruleBoardLists: {}, ruleSaving: false, runningNow: null, autoOpen: false, autoView: 'rules', autoList: null, autoSaid: '', autoPicking: null });
export const sortWords = { due: 'ruleSortDue', start: 'ruleSortStart', name: 'ruleSortName', created: 'ruleSortCreated', votes: 'ruleSortVotes', inList: 'ruleSortInList',
  label: 'ruleSortLabel', field: 'ruleSortField', titleDate: 'ruleSortTitleDate' };
export const removeWords = { labels: 'ruleRemoveLabels', label: 'ruleRemoveALabel', members: 'ruleRemoveMembers', checklists: 'ruleRemoveChecklists', checklist: 'ruleRemoveAChecklist',
  attachment: 'ruleRemoveAnAttachment', link: 'ruleRemoveALink', stickers: 'ruleRemoveStickers',
  cover: 'ruleRemoveCover', start: 'ruleRemoveStart', due: 'ruleRemoveDue', dates: 'ruleRemoveDates' };
/** The units a due date's nearness and a date a rule sets are counted in, each with its most (../../rules.mjs). */
export const units = { minutes: 1440, hours: 720, days: 365, workdays: 260, weeks: 104, months: 24 };
export const unitWords = { minutes: 'ruleMinutes', hours: 'ruleHours', days: 'ruleDays', workdays: 'ruleWorkdays', weeks: 'ruleWeeks', months: 'ruleMonths' };
/** What a date a rule sets may be (../../rules.mjs). */
export const dateChoices = { later: 'ruleOnLater', today: 'ruleOnToday', tomorrow: 'ruleOnTomorrow', yesterday: 'ruleOnYesterday', weekday: 'ruleOnWeekday',
  nextWeek: 'ruleOnNextWeek', nextMonth: 'ruleOnNextMonth', date: 'ruleOnDateChoice' };
/** What a card trigger hears (../../rules.mjs): the three that read "when a card is added to the list", then the others, each by its words (#2594). */
export const cardEventWords = { added: 'automationEventAdded', created: 'automationEventCreated', moved: 'automationEventMoved', completed: 'ruleEv_completed',
  incompleted: 'ruleEv_incompleted', labelAdded: 'ruleEv_labelAdded', labelRemoved: 'ruleEv_labelRemoved', memberJoined: 'ruleEv_memberJoined', memberLeft: 'ruleEv_memberLeft',
  attachmentAdded: 'ruleEv_attachmentAdded', commentPosted: 'ruleEv_commentPosted', checklistAdded: 'ruleEv_checklistAdded', itemAdded: 'ruleEv_itemAdded',
  itemChecked: 'ruleEv_itemChecked', itemUnchecked: 'ruleEv_itemUnchecked', fieldSet: 'ruleEv_fieldSet', fieldCleared: 'ruleEv_fieldCleared',
  contentSubmitted: 'ruleEv_contentSubmitted', contentAccepted: 'ruleEv_contentAccepted', contentChanges: 'ruleEv_contentChanges', contentRejected: 'ruleEv_contentRejected' };
/** The events about a Custom Field: offered only while the board has them on. */
export const fieldEvents = ['fieldSet', 'fieldCleared'];
/** What each of those that name one thing names: a label, a person or a Custom Field. */
export const eventOnly = { labelAdded: 'label', labelRemoved: 'label', memberJoined: 'person', memberLeft: 'person', fieldSet: 'field', fieldCleared: 'field' };
export const ordinals = { 1: 'ruleNth1', 2: 'ruleNth2', 3: 'ruleNth3', 4: 'ruleNth4', last: 'ruleNthLast' };
/** An amount of a unit: "3 days". */
const amountSaid = (amount, unit) => unit === 'workdays'
  ? t({ one: 'ruleWorkdaysOne', two: 'ruleWorkdaysTwo', few: 'ruleWorkdaysFew' }[new Intl.PluralRules(locale).select(amount)] ?? 'ruleWorkdaysN', new Intl.NumberFormat(locale).format(amount))
  : new Intl.NumberFormat(locale, { style: 'unit', unit: unit.replace(/s$/, ''), unitDisplay: 'long' }).format(amount);
/** The working days a zone counts, said: "Working days: Sunday to Thursday" (../workdays.mjs). */
export const workdaysSaid = (zoneOf) => { const days = workdays(zoneOf); return t('ruleWorkdaysAre', weekday(days[0]), weekday(days.at(-1)), zoneOf); };
/** A month and day of the year. */
const dayOfYear = (month, day) => new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, month - 1, day)));
const reasons = { cardGone: 'ruleCardGone', listGone: 'ruleListGone', notFound: 'ruleCardGone', readOnly: 'ruleReadOnly', startAfterDue: 'startAfterDue', leftBoard: 'ruleLeftBoard',
  leftCompany: 'ruleLeftCompany', agentNotManager: 'ruleNoLongerManages', agentOtherBoard: 'ruleOtherBoard', agentNotOnBoard: 'ruleAgentNotOnBoard', agentInvalid: 'ruleAgentInvalid', triggerInvalid: 'ruleIncomplete', actionInvalid: 'ruleIncomplete', actionsInvalid: 'ruleIncomplete',
  closeInvalid: 'ruleIncomplete', nameMissing: 'ruleIncomplete', valueInvalid: 'ruleIncomplete', listRuleActions: 'ruleNotOnList', featureOff: 'customFieldsOff',
  listInvalid: 'ruleIncomplete', labelInvalid: 'ruleIncomplete', personInvalid: 'ruleIncomplete', messageMissing: 'ruleIncomplete', daysInvalid: 'ruleIncomplete',
  dateInvalid: 'ruleIncomplete', dayInvalid: 'ruleIncomplete', timeInvalid: 'ruleIncomplete', zoneInvalid: 'ruleIncomplete', titleInvalid: 'ruleIncomplete', amountInvalid: 'ruleIncomplete', sortInvalid: 'ruleIncomplete',
  answerReplaced: 'ruleAnswerReplaced', answerChanged: 'ruleAnswerChanged', boardInvalid: 'ruleBoardInvalid', fieldInvalid: 'ruleIncomplete', adminOnly: 'rulesAdminsOnly' };
export { reasons };
export const reasonSaid = reason => reasons[reason] ? t(reasons[reason]) : failedWith({ reason });
export const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
/** A weekday's name, 0 Sunday to 6 Saturday. */
export const weekday = (day) => new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2023, 0, 1 + day)));
export const listName = id => held.board?.lists.find(list => list.id === id)?.name ?? '…';
/** The list a move or copy names: on another board, with that board's name. */
const placeName = action => !action.board || action.board === held.board?.id ? listName(action.list)
  : t('ruleListOnBoard', held.ruleBoardLists[action.board]?.find(list => list.id === action.list)?.name ?? '…', held.ruleBoards.find(board => board.id === action.board)?.name ?? '…');
export const mayChange = () => isAdmin && !closed;

/** A sort's field in words: a Custom Field by its name. */
const keySaid = key => key.by === 'field' ? held.board.fields?.find(field => field.id === key.field)?.name ?? '…' : t(sortWords[key.by]);
const orderSaid = key => t(key.order === 'desc' ? 'ruleDescending' : 'ruleAscending');
/** A card trigger of the events that are not about a list's cards coming and going, as a sentence: "When a card gets a label in Review, the label Ready". */
function otherCardSaid(trigger) {
  let said = t('ruleWhenCardEvent', t(cardEventWords[trigger.event]));
  if (trigger.list) said = t('ruleEventInList', said, listName(trigger.list));
  const only = eventOnly[trigger.event], named = only && trigger[only];
  if (named) {
    const label = held.board.labels.find(one => one.id === named), person = personNamed(named), field = held.board.fields?.find(one => one.id === named);
    said = t({ label: 'ruleEventOfLabel', person: 'ruleEventOfPerson', field: 'ruleEventOfField' }[only], said, only === 'label' ? (label ? labelText(label) : '…') : only === 'person' ? person?.name ?? '…' : field?.name ?? '…');
  }
  return bySaid(trigger.by, said);
}
/** A rule's trigger as a sentence. */
export function triggerSaid(trigger) {
  const more = moreTriggers.find(one => one.of(trigger));
  if (more) return more.said(trigger);
  if (trigger.kind === 'card' && cardEventWords[trigger.event] && !['added', 'created', 'moved'].includes(trigger.event)) return otherCardSaid(trigger);
  if (trigger.kind === 'card') {
    const said = trigger.list ? t({ added: 'ruleWhenAdded', created: 'ruleWhenCreated', moved: 'ruleWhenMoved' }[trigger.event], listName(trigger.list))
      : t({ added: 'ruleWhenAddedAny', created: 'ruleWhenCreatedAny', moved: 'ruleWhenMovedAny' }[trigger.event]);
    return bySaid(trigger.by, said);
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
export function dateSaid(action) {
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
    case 'member': return t('ruleMember', personNamed(action.person)?.name ?? '…');
    case 'comment': return t('ruleComment', action.text);
    case 'mention': return t('ruleMention', (held.ruleAgents.find(one => one.id === action.agent) ?? personNamed(action.agent))?.name ?? t('ruleAnAgent'), action.text);
    default: return '…';
  }
}

region('automation', () => document.getElementById('automation-panel'));
const ruleReads = readOrder(), logReads = readOrder();
let newest = Promise.resolve();
/**
 * The board's rules and the Agents the person may mention, read again; the log with them. Of reads that overlap only the
 * last one asked is kept (an earlier one answered late would put back rules a save has since changed), and one that is
 * not the last settles when the last has, so whoever waited for it finds the panel drawn with what it saved.
 */
export function readRules() {
  // The panel is busy while its rules are read (#2890); a read overtaken lets go as the last one holds it.
  const mine = ruleReads.anew(), done = hold('automation');
  return newest = (async () => { try {
    try {
      const read = await api('GET', `boards/${boardId}/rules`);
      if (!ruleReads.draw(mine)) return newest;
      held.rules = read.rules; held.ruleAgents = read.agents;
      const log = await readLog();
      if (log && !ruleReads.older(mine)) shownLog(log.page, log.more);
      // The other boards a move or copy may name (those whose cards the person changes), and the lists of those named.
      const boards = (await api('GET', 'boards')).filter(board => board.id !== boardId && !board.closed);
      if (!ruleReads.older(mine)) held.ruleBoards = boards;
      for (const rule of held.rules) for (const action of rule.actions) if (action.board && action.board !== boardId) await boardLists(action.board);
    } catch { if (ruleReads.older(mine)) return newest; held.autoSaid = t('loadFailed'); }
    if (ruleReads.older(mine)) return newest;
    if (held.autoOpen) drawAutomation();
    refreshRuleLog();
  } finally { done(); } })();
}
/**
 * Which first page the log shows (#2089): each first page read again replaces the rows a Load more's cursor came from, so
 * a later page asked of an older one is dropped, not appended after rows it does not follow.
 */
let logGeneration = 0;
/**
 * The first page whose Load more is under way (#2089): a second press waits for it, so no page is appended twice. One of
 * an older first page, still on its way, holds back none of the new one's.
 */
let loadingFor = null;
/**
 * A page of the log, newest first: of the rule picked, its warnings and errors alone when asked, older than `before`, and
 * whether more follow it; nothing when the filter changed while it was read.
 */
async function readLog(before) {
  // A page read for an earlier filter, answered late, is not shown (`logFiltered` fences it).
  const mine = logReads.next();
  const asked = new URLSearchParams({ ...held.ruleLogOf ? { rule: held.ruleLogOf } : {}, ...held.ruleLogProblems ? { problems: 'true' } : {}, ...before ? { before: String(before) } : {} });
  const page = await api('GET', `boards/${boardId}/rules/log${asked.size ? `?${asked}` : ''}`);
  if (logReads.older(mine)) return null;
  return { page, more: page.length === logPage };
}
/** The log's first page shown, in place of what was: a new generation. `null` while a filter's first page is read. */
function shownLog(page, more = false) {
  logGeneration++;
  held.ruleLog = page;
  held.ruleLogMore = more;
}
/** The log's filter changed: its rows and Load more go until the new filter's first page is read (#2089). */
function logFiltered() {
  logReads.fence();
  shownLog(null);
  redraw();
}
/** How many runs the log reads at a time (store/automation.mjs). */
const logPage = 50;
async function loadMore() {
  if (loadingFor === logGeneration || !held.ruleLog?.length) return;
  const generation = logGeneration, shown = held.ruleLog.length;
  loadingFor = generation;
  // The panel is busy until the next page is read and drawn (#2890).
  const done = hold('automation');
  redraw();
  try {
    try {
      const more = await readLog(held.ruleLog.at(-1).id);
      if (more && generation === logGeneration) { held.ruleLog = [...held.ruleLog, ...more.page]; held.ruleLogMore = more.more; }
    } catch { held.autoSaid = t('loadFailed'); }
    finally { if (loadingFor === generation) loadingFor = null; }
    redraw();
  } finally { done(); }
  if (generation === logGeneration) document.querySelectorAll('#rule-activity .rule-log li')[shown]?.focus();
}
/** Another board's open lists, read once. */
export async function boardLists(id) {
  if (!held.ruleBoardLists[id]) {
    // A board whose lists could not be read is asked again the next time it is picked.
    try { const taken = await readOrder().take(() => api('GET', `boards/${id}`)); held.ruleBoardLists[id] = taken?.answer.lists; } catch { return []; }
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

/** The Automation panel opened on a view, or on the editor's view; `list` to read only what its rules do to a card that enters it (#5841). */
export function openAutomation(view = 'rules', list = null) {
  held.autoOpen = true;
  held.autoView = view;
  held.autoList = list;
  held.ruleDraft = null;
  held.ruleConfirm = null;
  held.autoPicking = null;
  held.autoSaid = '';
  if (held.menuOpen) closeBoardMenu();
  drawAutomation();
  (document.getElementById('rule-name') ?? document.querySelector('#automation-panel h1'))?.focus();
  readRules();
}
/** The panel closed, the focus back on Automation in the board's head. */
export function closeAutomation() {
  closeRuleLog();
  held.autoOpen = false;
  held.ruleDraft = null;
  held.ruleConfirm = null;
  held.autoPicking = null;
  document.getElementById('automation-panel')?.remove();
  keepAddress();
  document.getElementById('automation-button')?.setAttribute('aria-expanded', 'false');
  document.getElementById('automation-button')?.focus();
}
/** The editor opened on a new rule (or a list's own, `draft`), or on one of the board's to change it. */
export function editRule(draft, view) {
  if (!held.autoOpen) held.autoList = null;
  held.autoOpen = true;
  held.ruleConfirm = null;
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
  } catch (error) { notice(reasonSaid(error.reason)); return; } finally { held.ruleSaving = false; }
  close();
  held.ruleDraft = null;
  openAutomation('scheduled');
  held.autoSaid = t('ruleMadeRunning');
  await readRules();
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
  try {
    const ran = await api('POST', `rules/${rule.id}/press`, {});
    held.autoSaid = pressSaid(ran) ?? t(ran.outcome === 'done' ? 'ruleRunQueued' : 'ruleRunFailed');
  }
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
/** A rule's state: on, off, or stopped and why. */
const stateSaid = rule => rule.stopped ? t({ leftBoard: 'ruleStoppedBoard', agentNotManager: 'ruleStoppedManages' }[rule.stopped] ?? 'ruleStoppedCompany', rule.maker.name ?? '…')
  : t(rule.enabled ? 'ruleIsOn' : 'ruleIsOff');
export const when = iso => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
/** When a run was and whom it ran as (#5563), as the log writes it (rule-log.js tells each run of a rule's popover with it). */
export const runAt = run => el('time', { datetime: run.at, text: [when(run.at), run.maker && t('ruleRunMaker', run.maker)].filter(Boolean).join(' · ') });
/** One run of the log as a sentence. */
export function runSaid(run) {
  return run.pressedBy ? t('rulePressedBy', ranSaid(run), run.pressedBy) : ranSaid(run);
}
/** Why a run failed: a list refused at the run is one no longer open on its board, not a rule left unfinished. */
const runWhy = (why, about) => why === 'listInvalid' ? t('ruleListGone') : contentWhy(why, about) ?? reasonSaid(why);
function ranSaid(run) {
  const card = run.cardName ?? (run.card ? '…' : null);
  if (run.outcome === 'stopped') return t('ruleRanStopped', run.ruleName ?? '…', runWhy(run.why));
  if (run.outcome === 'failed') return card ? t('ruleRanFailed', run.ruleName ?? '…', card, runWhy(run.why, run.about)) : t('ruleRanFailedList', run.ruleName ?? '…', runWhy(run.why, run.about));
  // What it did, each kind of action once: a calendar run acts on each card of its list.
  const did = [...new Set(run.did ?? [])].map(kind => t(`ruleDo${kind[0].toUpperCase()}${kind.slice(1)}`)).join(t('ruleJoiner')) || t('ruleDidNothing');
  return card ? t('ruleRanOn', run.ruleName ?? '…', card, did) : t('ruleRanList', run.ruleName ?? '…', did);
}

/** The person every one of these rules runs as, said once above them; null when they differ, or there is one alone. */
const sharedMaker = rules => rules.length > 1 && rules.every(rule => rule.maker.id === rules[0].maker.id) ? rules[0].maker : null;
/** The rules listed: who they run as above them when it is the same person for all, else on each. */
const ruleList = rules => {
  const shared = sharedMaker(rules);
  return [shared && el('p', { class: 'note rules-maker', text: t('ruleMadeBy', shared.name ?? '…') }), el('ul', { class: 'rules' }, rules.map(rule => ruleItem(rule, !shared)))];
};
/** Why a rule or button acts nowhere on the board as it stands, though it is on (#5657), or nothing. */
const warned = rule => moreTriggers.find(one => one.of(rule.trigger))?.warns?.(rule.trigger);
/** One rule in the list: its name and switch, what it does, who it runs as (`said`) and when it last ran, and its controls. */
const ruleItem = (rule, said) => el('li', { class: 'rule', 'data-rule': rule.id, 'data-state': rule.stopped ? 'stopped' : rule.enabled ? 'on' : 'off' },
    el('div', { class: 'rule-head' }, el('strong', { dir: 'auto', id: `rule-name-${rule.id}`, text: rule.name }),
      el('button', { type: 'button', role: 'switch', class: 'check', id: `rule-on-${rule.id}`, 'aria-checked': String(rule.enabled && !rule.stopped), 'aria-labelledby': `rule-name-${rule.id}`,
        disabled: !mayChange(), title: stateSaid(rule), onclick: () => turn(rule, !(rule.enabled && !rule.stopped)) })),
    rule.stopped && el('p', { class: 'note rule-stopped', text: stateSaid(rule) }),
    !rule.stopped && warned(rule) && el('p', { class: 'note rule-stopped', 'data-warns': '', text: warned(rule) }),
    el('p', { class: 'rule-says', dir: 'auto', text: `${triggerSaid(rule.trigger)}: ${rule.actions.map(actionSaid).join(t('ruleJoiner'))}` }),
    (said || rule.lastRun) && el('p', { class: 'note', text: [said && t('ruleMadeBy', rule.maker.name ?? '…'), rule.lastRun && t('ruleLastRan', when(rule.lastRun.at))].filter(Boolean).join(' · ') }),
    mayChange() && el('div', { class: 'row' },
      el('button', { type: 'button', class: 'ibtn', id: `rule-edit-${rule.id}`, 'aria-label': t('ruleEdit'), title: t('ruleEdit'), onclick: () => editRule({ id: rule.id, name: rule.name, trigger: rule.trigger, actions: rule.actions }) }, icon('pencil')),
      rule.trigger.kind === 'schedule' && rule.enabled && !rule.stopped && el('button', { type: 'button', class: 'ibtn', id: `rule-run-${rule.id}`, 'aria-label': t('ruleRunNow'), title: t('ruleRunNow'), onclick: () => runNow(rule) }, icon('play')),
      el('button', { type: 'button', class: 'ibtn', id: `rule-copy-${rule.id}`, 'aria-label': t('ruleCopy'), title: t('ruleCopy'), onclick: () => copyRule(rule) }, icon('copy')),
      el('button', { type: 'button', class: 'ibtn', id: `rule-log-${rule.id}`, 'aria-label': t('automationLog'), title: t('automationLog'), 'aria-haspopup': 'dialog',
        'aria-expanded': 'false', 'aria-controls': 'rule-log-popover', onclick: () => toggleRuleLog(rule) }, icon('history')),
      held.ruleConfirm === rule.id
        ? el('button', { type: 'button', class: 'danger', id: `rule-delete-${rule.id}`, text: t(deleteWords(rule).sure), onclick: () => remove(rule) })
        : el('button', { type: 'button', class: 'ibtn', id: `rule-delete-${rule.id}`, 'aria-label': t('ruleDelete'), title: t('ruleDelete'), onclick: () => { held.ruleConfirm = rule.id; redraw(); document.getElementById(`rule-delete-${rule.id}`)?.focus(); } }, icon('trash'))),
    mayChange() && held.ruleConfirm === rule.id && deleteWords(rule).said && el('p', { class: 'note', role: 'alert', text: t(deleteWords(rule).said) }));
/** What deleting a rule asks, and warns of: a button's own words (#1393), or a rule's. */
const deleteWords = rule => moreTriggers.find(one => one.of(rule.trigger))?.deleteWords ?? { sure: 'ruleDeleteSure' };
/** What runs of the log say of how they went: Error for one that failed, Warning for one stopped or doing nothing; one that went well says nothing. */
const severities = { error: 'ruleSeverityError', warning: 'ruleSeverityWarning' };

/** The views of the panel, in the side menu's order. */
const views = [['rules', 'rule', 'rulesTitle', 'automations'], ['scheduled', 'calendar', 'rulesScheduled', 'automations'], ['due', 'clock', 'rulesDue', 'automations'],
  ['cardBtns', 'card', 'rulesCardButtons', 'buttons'], ['boardBtns', 'board', 'rulesBoardButtons', 'buttons'], ['apps', 'plug', 'rulesViewApps', 'apps'],
  ['sets', 'star', 'ruleSets', 'more'], ['suggestions', 'bulb', 'rulesSuggestions', 'more'], ['reports', 'chart', 'rulesReports', 'more'], ['activity', 'activity', 'ruleActivity', 'more']];
/** The side menu: its groups, and the view the person is on marked. */
function drawSide() {
  const side = el('nav', { class: 'au-side', 'aria-label': t('automation') }, el('h2', {}, icon('bolt'), el('span', { text: t('automation') })));
  for (const [group, title] of [['automations', 'rulesGroupAutomations'], ['buttons', 'rulesGroupButtons'], ['apps', 'rulesGroupApps'], ['more', 'rulesGroupMore']]) {
    side.append(el('h3', { text: t(title) }));
    for (const [view, ic, said] of views.filter(([, , , at]) => at === group)) side.append(el('button', { type: 'button', 'data-auv': view,
      'aria-current': !held.ruleDraft && held.autoView === view ? 'page' : undefined, onclick: () => {
        held.ruleDraft = null; held.ruleConfirm = null; held.autoPicking = null; held.autoSaid = ''; held.autoView = view; held.autoList = null; redraw(); document.getElementById('automation-title')?.focus(); } },
    icon(ic), el('span', { class: 'fill', text: t(said) })));
  }
  queueMicrotask(() => showHere(side));
  return side;
}
/** The list view of a kind: its title, its create button, the examples when it has none, and its rules. */
function drawList(main) {
  const view = held.autoView;
  const buttonView = view === 'cardBtns' || view === 'boardBtns';
  const kind = view === 'scheduled' ? 'schedule' : view === 'due' ? 'due' : view === 'rules' ? 'card' : 'button';
  const title = view === 'rules' ? t('rulesTitle') : view === 'scheduled' ? t('rulesScheduled') : view === 'due' ? t('rulesDue')
    : view === 'cardBtns' ? t('rulesCardButtons') : t('rulesBoardButtons');
  let items = (held.rules ?? []).filter(rule => kind === 'button' ? rule.trigger.kind === 'button' && rule.trigger.on === (view === 'boardBtns' ? 'board' : 'card') : rule.trigger.kind === kind || (view === 'rules' && rule.trigger.kind === 'list'));
  main.append(el('div', { class: 'au-head' }, el('h1', { id: 'automation-title', tabindex: '-1', text: title }), el('div', { class: 'acts' },
    mayChange() && el('button', { type: 'button', class: 'btn btn-primary', id: 'rule-new', text: buttonView ? t('automationCreateButton') : t('automationCreate'),
      onclick: () => editRule(null, view) }))));
  if (!mayChange()) main.append(el('p', { class: 'note', text: t(closed ? 'boardClosedSaid' : 'rulesAdminsOnly') }));
  if (!held.rules) { main.append(el('p', { class: 'empty', text: t('rulesLoading') })); return; }
  const heads = view === 'rules' ? ruleHeads.map(one => one.draw()).filter(Boolean) : [], some = ruleHeads.find(one => view === 'rules' && one.only?.());
  main.append(...heads);
  if (some) items = some.only()(items);
  else if (!buttonView && !items.length) main.append(el('div', { class: 'au-explain' }, el('div', {},
    el('h2', { text: t('automationExamples') }),
    el('ol', {}, (view === 'rules' ? ['automationExample1', 'automationExample2', 'automationExample3'] : view === 'scheduled' ? ['automationScheduledExample1', 'automationScheduledExample2'] : ['automationDueExample1', 'automationDueExample2']).map(said => el('li', { text: t(said) })))),
    drawVideo()));
  if (items.length) main.append(el('section', { class: 'rule-section', 'data-section': view === 'rules' ? 'card' : view === 'scheduled' ? 'schedule' : view === 'due' ? 'due' : view === 'cardBtns' ? 'cardButtons' : 'boardButtons' },
    ruleList(items)));
  else if (buttonView) main.append(el('p', { class: 'empty', 'data-empty': view, text: t(view === 'cardBtns' ? 'buttonsCardNone' : 'buttonsBoardNone') }));
}
/** The reports: the four templates, then the rules and buttons that make one. */
function drawReports(main) {
  main.append(el('div', { class: 'au-head' }, el('h1', { id: 'automation-title', tabindex: '-1', text: t('rulesReports') })));
  for (const part of directoryParts.filter(one => one.group === 'more')) main.append(part.draw() || '');
  const reports = (held.rules ?? []).filter(rule => rule.actions.some(action => action.do === 'report'));
  if (reports.length) main.append(el('section', { class: 'rule-section', 'data-section': 'reports' }, ruleList(reports)));
}
/** The directory's Activity: every run of every rule and button, or of one rule picked, each with how it went. */
function drawActivity(main) {
  const log = held.ruleLog ?? [];
  // While a filter's first page is read, neither its rows nor a Load more of the filter before (#2089).
  const end = held.ruleLog === null ? el('p', { class: 'empty', text: t('ruleActivityLoading') })
    : log.length ? held.ruleLogMore ? el('button', { type: 'button', class: 'btn', id: 'rule-log-more', text: t('ruleLogMore'), disabled: loadingFor === logGeneration, 'aria-busy': String(loadingFor === logGeneration), onclick: loadMore })
      : el('p', { class: 'empty', text: t('ruleLogNoMore') })
    : el('p', { class: 'empty', text: t('ruleLogNone') });
  main.append(el('div', { class: 'au-head' }, el('h1', { id: 'automation-title', tabindex: '-1', text: t('ruleActivity') })));
  main.append(el('section', { class: 'rule-activity', id: 'rule-activity' },
    held.rules?.length > 0 && choose('rule-log-of', t('ruleLogOf'), held.ruleLogOf ?? '', [['', t('ruleLogAll')], ...held.rules.map(rule => [rule.id, rule.name])], rule => {
      held.ruleLogOf = rule || null;
      logFiltered();
      readRules().then(() => document.getElementById('rule-log-of')?.focus());
    }, () => {}),
    el('label', { class: 'rule-log-filter', for: 'rule-log-problems' }, el('input', { type: 'checkbox', id: 'rule-log-problems', checked: held.ruleLogProblems, onchange: event => {
      held.ruleLogProblems = event.target.checked;
      logFiltered();
      readRules().then(() => document.getElementById('rule-log-problems')?.focus());
    } }), el('span', { text: t('ruleLogProblems') })),
    log.length > 0 && el('ul', { class: 'rule-log' }, log.map(run => el('li', { tabindex: '-1', 'data-outcome': run.outcome, 'data-severity': run.severity },
      severities[run.severity] ? el('span', { class: 'rule-severity', text: t(severities[run.severity]) }) : null, el('p', { dir: 'auto', text: runSaid(run) }), runAt(run)))),
    end));
}

/** Automation's view is in the board's address (`?automation=<view>`), so a link or a reload opens the same page
 * (design-reference-layout: a page has its own address); the frame's address follows it. Closed, the word goes. */
function keepAddress() {
  const query = new URLSearchParams(location.search);
  const want = held.autoOpen ? held.autoView : null;
  if ((query.get('automation') ?? null) === want) return;
  if (want) query.set('automation', want); else query.delete('automation');
  const search = query.toString();
  history.replaceState(history.state, '', `${location.pathname}${search ? `?${search}` : ''}${location.hash}`);
  dispatchEvent(new Event('planboard:address'));
}
/** The view the board's address asked for when the page loaded, opened once the board is first drawn. */
let askedView = new URLSearchParams(location.search).get('automation');
/** The panel, drawn whole: its side menu, its list or editor, and its way out. */
export function drawAutomation() {
  if (!held.autoOpen || !held.board) { document.getElementById('automation-panel')?.remove(); return; }
  const board = document.getElementById('board');
  if (!board) return;
  let overlay = document.getElementById('automation-panel');
  if (!overlay) {
    overlay = el('div', { class: 'au-overlay', id: 'automation-panel', 'aria-busy': busyOf('automation') });
    board.append(overlay);
  }
  const active = document.activeElement && overlay.contains(document.activeElement) ? document.activeElement : null;
  const focused = active?.id || null;
  const caret = active && typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd] : null;
  const main = el('div', { class: 'au-main', id: 'automation-main' });
  // Suggestions are not offered once the person turned Show suggested actions off in their account (#3704): Rules instead.
  if (held.autoView === 'suggestions' && document.documentElement.dataset.suggestions === 'off') held.autoView = 'rules';
  if (held.ruleDraft) drawEditor(main);
  else if (held.autoView === 'reports') drawReports(main);
  else if (held.autoView === 'apps') drawApps(main);
  else if (moreViews[held.autoView]) moreViews[held.autoView](main);
  else if (held.autoView === 'suggestions') drawSuggestions(main);
  else if (held.autoView === 'activity') drawActivity(main);
  else drawList(main);
  if (held.autoSaid) main.append(el('p', { class: 'au-said', role: 'status', text: held.autoSaid }));
  // A page in the shared frame (#3704, design-reference-layout's Automation): its head row is Back to the board, the
  // bolt and "Automation · <board>", and "View only" for a person who may not change it; under it the side menu and the view.
  const back = t('automationBackTo', held.board.name);
  const pageHead = el('header', { class: 'au-pagehead' },
    el('button', { type: 'button', class: 'ibtn au-x', id: 'automation-close', 'aria-label': back, title: back, onclick: closeAutomation }, icon('chevLeft', 16)),
    icon('bolt'), el('p', { class: 'au-pagetitle' }, el('strong', { text: t('automation') }), el('span', { class: 'au-pageboard' }, ' · ', el('bdi', { text: held.board.name }))),
    mayChange() ? null : el('span', { class: 'au-viewonly', text: t('automationViewOnly') }));
  const panel = el('section', { class: 'au-panel', role: 'dialog', 'aria-label': t('automation') }, pageHead, el('div', { class: 'au-body' }, drawSide(), main));
  panel.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); closeAutomation(); } });
  overlay.replaceChildren(panel);
  document.getElementById('automation-button')?.setAttribute('aria-expanded', 'true');
  keepAddress();
  if (focused) { const again = document.getElementById(focused); again?.focus(); if (caret && again && typeof again.setSelectionRange === 'function') again.setSelectionRange(...caret); }
  keepRuleLog();
}

/** Automation in the board's head too, beside its menu: the panel. */
const headButton = el('button', { type: 'button', class: 'board-menu-button', id: 'automation-button', 'aria-haspopup': 'dialog', 'aria-controls': 'automation-panel',
  'aria-expanded': 'false', 'aria-label': t('automation'), title: t('automation') }, icon('bolt'));
headButton.addEventListener('click', () => { held.ruleDraft = null; held.autoPicking = null; openAutomation('rules'); });
/** The board's lists as the panel last named them: it is drawn again when one is archived, restored, moved away or renamed (#5657), but never over a rule being edited. */
let drawnLists = null;
heads.push(() => {
  const named = JSON.stringify(held.board?.lists.map(list => [list.id, list.name]));
  if (named !== drawnLists) { drawnLists = named; if (held.autoOpen && !held.ruleDraft) drawAutomation(); }
  const menu = document.getElementById('board-menu-button');
  if (menu && !headButton.isConnected) menu.before(headButton);
  if (askedView !== null && held.board) {
    const view = views.some(([one]) => one === askedView) ? askedView : 'rules';
    askedView = null;
    queueMicrotask(() => openAutomation(view));
  }
});

/** The board menu's item: the same panel (#2361). It is no board-menu panel of its own: it opens over the board. */
export const start = () => morePanels.push({
  name: 'automation', title: 'automation', place: 20, draw: body => body.append(),
  item: () => el('button', { type: 'button', id: 'menu-automation', text: t('automation'), onclick: () => { held.ruleDraft = null; held.autoPicking = null; openAutomation('rules'); } }),
});
