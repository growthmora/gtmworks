import { api, boardPage, el, locale, t } from './shared.js';
import { boardId } from './board.js';
import { drawBoardMenu } from './board-menu.js';
import { held, personNamed } from './state.js';
import { labelText } from './activity-words.js';
import { icon } from '../auto-icons.mjs';
import { actionSaid, boardLists, cardEventWords, dateChoices, drawAutomation, eventOnly, fieldEvents, moreActions, moreTriggers, ordinals, readRules, reasonSaid, removeWords, sortWords,
  triggerSaid, unitWords, units, weekday, workdaysSaid, zone } from './automation.js';
import { featureOn } from './features.js';
import { watchLink } from './rule-video.js';
import { calledApart } from './faces.js';

// The rule editor (#1392, #2361): the trigger and action sentences, their category pickers, a button's name and icon,
// the rule's steps, and its save. It is the Automation panel's editor, a module of its own so neither file carries the
// whole screen (../../docs/testing.md, the 600-line rule of #1701); automation.js draws the panel around it.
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
export function freshTrigger(kind) {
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
export const word = text => el('span', { class: 'word', text });
/** A select inside a sentence, its words around it. */
export const inside = (id, label, value, options, set, again = redraw) => el('select', { id, class: 'select', 'aria-label': label,
  onchange: event => { set(event.target.value); again(id); } }, options.map(([key, text]) => el('option', { value: key, selected: key === value, text })));
/** A number or text field inside a sentence. @param {string} id @param {string} label */
export const insideInput = (id, label, value, set, attributes = {}) => el('input', { id, class: 'input', 'aria-label': label, value: String(value ?? ''), ...attributes,
  oninput: event => set(event.target.value) });
/** A sentence row: its words and fields, wrapping on a narrow panel. */
export const sentence = (...parts) => el('div', { class: 'au-sent' }, el('span', { class: 'words' }, parts));
/** What one named label, person or Custom Field a card event may be about: its options, with "any" first (#2594). */
const onlyOptions = {
  label: () => [['', t('ruleAnyLabel')], ...held.board.labels.map(label => [label.id, labelText(label)])],
  person: () => [['', t('ruleAnyPerson')], ...held.board.people.map(person => [person.id, calledApart(person) ?? '…'])],
  field: () => [['', t('ruleAnyField')], ...(held.board.fields ?? []).map(field => [field.id, field.name])],
};
const onlyWords = { label: 'ruleOnlyLabel', person: 'ruleOnlyPerson', field: 'ruleOnlyField' };
/**
 * The words of an event, a list and who did it, in the sentence: "When a card is added to the list …" for the three that
 * bring a card to a list, "When a card gets a label in the list …" for the rest, and a row naming the one label, person
 * or Custom Field it is about, if it names one (#2594). The events about a Custom Field are offered while the board has them on.
 */
const cardSentence = (trigger, id) => {
  const arrives = ['added', 'created', 'moved'].includes(trigger.event), only = eventOnly[trigger.event];
  const events = Object.entries(cardEventWords).filter(([event]) => !fieldEvents.includes(event) || featureOn('customFields') || trigger.event === event);
  const rows = [sentence(
    word(t(arrives ? 'automationWhenCardIs' : 'automationWhenCard')),
    inside(id('event'), t('ruleEvent'), trigger.event, events.map(([event, said]) => [event, t(said)]), event => {
      trigger.event = event;
      for (const part of ['label', 'person', 'field']) delete trigger[part];
      if (eventOnly[event]) trigger[eventOnly[event]] = null;
    }),
    word(t(arrives ? 'automationTheList' : 'automationInTheList')),
    inside(id('list'), t('ruleList'), trigger.list ?? '', listOptions(true), list => { trigger.list = list || null; }),
    inside(id('by'), t('ruleByWhom'), trigger.by ?? 'anyone', byChoices(trigger.by), by => { trigger.by = by; }))];
  if (only) rows.push(sentence(word(t(onlyWords[only])), inside(id(only), t(onlyWords[only]), trigger[only] ?? '', onlyOptions[only](), named => { trigger[only] = named || null; })));
  if (trigger.event === 'contentSubmitted') rows.push(el('p', { class: 'note', text: t('ruleSubmittedNote') }));
  const box = document.createDocumentFragment();
  box.append(...rows);
  return box;
};

/** A trigger's sentence, its fields written as they are chosen. */
function drawTrigger(box, trigger, id) {
  const more = moreTriggers.find(one => one.of(trigger));
  if (more) { more.draw(box, trigger, id); return; }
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

/**
 * The fields of a date a rule sets, `action` holding it (`on`, `amount`, `unit`, `weekday`, `day`, `date`, `time`, `zone`):
 * its choice, and what the choice needs. A card's start or due date uses them, and so does a checklist item's (#2594).
 */
export function dateChoiceFields(action, id) {
  const on = action.on ?? 'later', fields = [];
  fields.push(inside(id('on'), t('ruleSetTo'), on, Object.entries(dateChoices).map(([choice, said]) => [choice, t(said)]), choice => {
    for (const part of ['amount', 'unit', 'weekday', 'day', 'date']) delete action[part];
    Object.assign(action, { on: choice, zone: zone() }, choice === 'later' ? { amount: 1, unit: 'days' } : {}, choice === 'weekday' ? { weekday: 1 } : {},
      choice === 'date' ? { date: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10) } : {});
  }));
  if (on === 'later') fields.push(insideInput(id('amount'), t('ruleAfterRun'), action.amount, amount => { action.amount = Number(amount); }, { type: 'number', min: '0', max: String(units[action.unit]), inputmode: 'numeric' }),
    inside(id('unit'), t('ruleUnit'), action.unit, unitOptions(), unit => { action.unit = unit; action.amount = Math.min(action.amount, units[unit]); }));
  if (on === 'weekday' || on === 'nextWeek') fields.push(inside(id('weekday'), t('ruleWeekday'), action.weekday === undefined ? '' : String(action.weekday),
    [...on === 'nextWeek' ? [['', t('ruleAWeekOn')]] : [], ...weekdayOptions()], day => { if (day === '') delete action.weekday; else action.weekday = Number(day); }));
  if (on === 'nextMonth') fields.push(inside(id('day'), t('ruleDayOfMonth'), action.day === undefined ? '' : String(action.day),
    [['', t('ruleSameDay')], ...Array.from({ length: 31 }, (_, at) => [String(at + 1), String(at + 1)])], day => { if (day === '') delete action.day; else action.day = Number(day); }));
  if (on === 'date') fields.push(insideInput(id('date'), t('ruleDate'), action.date, date => { action.date = date; }, { type: 'date' }));
  if (on !== 'later') fields.push(insideInput(id('time'), t('ruleTimeOptional'), action.time ?? '', time => { if (time) action.time = time; else delete action.time; }, { type: 'time' }));
  if (on === 'later' && action.unit === 'workdays') fields.push(el('span', { class: 'note', id: id('workdays'), text: workdaysSaid(action.zone) }));
  return fields;
}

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
    case 'dates':
      add(word(t('automationSetThe')), inside(id('which'), t('ruleWhichDate'), action.which, [['start', t('ruleStartDate')], ['due', t('ruleDueDate')]], which => { action.which = which; }),
        word(t('automationDateTo')), dateChoiceFields(action, id));
      break;
    case 'sort':
      // Where it sorts is the card's list, or a scheduled rule's list: the store takes no list on the action (#1392).
      add(word(t('automationSortTheList')), word(t('automationBy')), inside(id('by'), t('ruleSortBy'), action.by, sortChoices(), by => { Object.assign(action, freshKey(by, action)); if (by !== 'field') delete action.field; }),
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
      add(word(t('automationAdd')), inside(id('person'), t('ruleWho'), action.person ?? '', held.board.people.map(person => [person.id, calledApart(person) ?? '…']), person => { action.person = person; }), word(t('automationToTheCard')));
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
      el('input', { id: 'rule-name', type: 'text', maxlength: '100', dir: 'auto', value: draft.name, oninput: event => {
        draft.name = event.target.value;
        // Save waits for a name, and is enabled at once when one is typed or cleared (#2465).
        const save = document.getElementById('rule-save');
        if (save) save.disabled = !(draft.name.trim() && draft.actions.length);
      } })));
  moreTriggers.find(one => one.of(draft.trigger))?.draw(box, draft.trigger);
}
/** A rule's name: optional, named after its trigger when it is left empty. */
function drawName(box) {
  const draft = held.ruleDraft;
  box.append(el('label', { class: 'rule-field', for: 'rule-name' }, el('span', { text: t('ruleName') }),
    el('input', { id: 'rule-name', type: 'text', maxlength: '100', dir: 'auto', value: draft.name, placeholder: t('ruleNameHint'), oninput: event => { draft.name = event.target.value; } })));
}

/** The picker's categories, each a word and an icon. */
const triggerCategories = () => [['card', 'card', 'ruleTriggerCard'], ['schedule', 'calendar', 'ruleTriggerSchedule'], ['due', 'clock', 'ruleTriggerDue'],
  ...moreTriggers.filter(one => one.cat).map(one => [one.kind, one.catIcon, one.catWord])];
const baseCategories = ['move', 'addremove', 'dates', 'content', 'sort'];
/** The actions other areas add (#2594: create a card, checklists, Custom Fields), in a category of their own (named by the entry that has a word for it) or in a base one, when they are on offer. */
const offered = category => moreActions.filter(one => one.cat === category && (one.offered?.() ?? true));
/** A list's rule only makes cards (rules.mjs listRuleActions): its picker offers that and nothing else. */
const listRule = () => held.ruleDraft?.trigger?.kind === 'list';
const actionCategories = () => listRule() ? [['addremove', 'plus', 'automationCatAddRemove']] : [['move', 'arrowRight', 'automationCatMove'], ['addremove', 'plus', 'automationCatAddRemove'], ['dates', 'clock', 'automationCatDates'],
  ['content', 'comment', 'automationCatContent'], ['sort', 'sort', 'automationCatSort'],
  ...[...new Map(moreActions.filter(one => one.catWord && !baseCategories.includes(one.cat) && offered(one.cat).length).map(one => [one.cat, [one.cat, one.catIcon, one.catWord]])).values()],
  ...moreActions.some(one => !one.cat) ? [['more', 'star', 'automationCatMore']] : []];
/** The actions a category offers, each a fresh one to be picked. */
function actionsOf(category) {
  if (listRule()) return offered('addremove').map(one => one.fresh());
  const rows = { move: () => [freshAction('move')], addremove: () => [freshAction('label'), freshAction('member'), freshAction('remove'), freshAction('join'), freshAction('leave')],
    dates: () => [freshAction('dates'), freshAction('complete'), freshAction('dueComplete')], content: () => [freshAction('comment'), freshAction('mention')],
    sort: () => [freshAction('sort')], more: () => moreActions.filter(one => !one.cat).map(one => one.fresh()) };
  return [...(rows[category] ?? (baseCategories.includes(category) || category === 'more' ? rows.move : () => []))(), ...offered(category).map(one => one.fresh())];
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
  const chosen = listRule() ? 'addremove' : draft.pickCat ?? 'move';
  box.append(categoryRow(actionCategories(), chosen, key => { draft.pickCat = key; redraw(); document.querySelector(`#automation-panel [data-cat="${key}"]`)?.focus(); }));
  draft.picks ??= {};
  actionsOf(chosen).forEach((action, at) => {
    const picked = draft.picks[`a-${listRule() ? 'list-' : ''}${chosen}-${at}`] ??= action;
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
export function drawEditor(main) {
  const draft = held.ruleDraft;
  const button = draft.trigger?.kind === 'button';
  const title = button ? (draft.id ? t('auEditRule') : draft.trigger.on === 'board' ? t('auCreateBoardBtn') : t('auCreateCardBtn'))
    : draft.id ? t('auEditRule') : { rules: t('auCreateRule'), scheduled: t('auCreateSched'), due: t('auCreateDue') }[held.autoView] ?? t('auCreateRule');
  const canSave = button ? Boolean(draft.name.trim() && draft.actions.length) : Boolean(draft.trigger && draft.actions.length);
  main.append(el('div', { class: 'au-head' }, el('h1', { id: 'automation-title', tabindex: '-1' }, title, el('span', { class: 'info', title: t('automationTriggerInfo'), 'aria-label': t('automationTriggerInfo') }, icon('info', 20))),
    el('div', { class: 'acts' }, watchLink(),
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

/**
 * Who a card or list trigger listens to, as the editor offers it (#3421): anyone; one member of the board, a person or an
 * Agent ("by Nour"); or anyone but one ("by anyone except Nour"). The page's own person is "me", kept as their id, so
 * another Admin's edit keeps it theirs. A rule made before keeps its "by its maker" while it is not changed.
 * @param {string|undefined} by
 */
export function byChoices(by) {
  const me = boardPage.dataset.person;
  const people = held.board.people ?? [];
  const named = person => person.id === me ? t('ruleByMe') : t('ruleByMember', calledApart(person) ?? '…');
  return [['anyone', t('ruleByAnyone')], ...by === 'me' ? [['me', t('ruleByItsMaker')]] : [],
    ...people.map(person => [person.id, named(person)]),
    ...people.map(person => [`except:${person.id}`, t('ruleByAnyoneExcept', person.id === me ? t('ruleMe') : calledApart(person) ?? '…')])];
}
/** A trigger's sentence with who it listens to (#3421). @param {string|undefined} by @param {string} said */
export function bySaid(by, said) {
  if (!by || by === 'anyone') return said;
  if (by === 'me') return t('ruleByMaker', said);
  const except = by.startsWith('except:'), id = except ? by.slice(7) : by;
  const name = personNamed(id)?.name ?? '…';
  return t(except ? 'ruleSaidByAnyoneExcept' : 'ruleSaidByMember', said, name);
}
