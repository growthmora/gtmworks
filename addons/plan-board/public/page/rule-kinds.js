import { el, t } from './shared.js';
import { held } from './state.js';
import { dateSaid, listName, listOptions, moreActions, moreTriggers } from './automation.js';
import { dateChoiceFields, inside, insideInput, sentence, word } from './rule-editor.js';
import { featureOn } from './features.js';

/** When this area starts: its kinds join the rule editor's once the panel is (../../areas.mjs pageAreas). */
export const starts = { when: 'menu-panels', after: ['automation'] };

// The trigger and action kinds Trello's Automation draws and the Plan board lacked (#2594, spec #2350, ADR 0045 item 5), as
// the rule editor offers them: a list made, renamed or archived (a card's own events are the card trigger's, rule-editor.js);
// and the actions that create a card, add a checklist, set or clear a Custom Field (offered only while the board has
// Custom Fields on, and one to pick) and act on the checklist items of a title. What each means: ../../rules.mjs.

/** What a list trigger hears, by its words. */
const listEvents = { created: 'ruleListEv_created', renamed: 'ruleListEv_renamed', archived: 'ruleListEv_archived' };
moreTriggers.push({
  kind: 'list', cat: 'list', catIcon: 'board', catWord: 'ruleTriggerList', word: 'ruleTriggerList',
  of: trigger => trigger.kind === 'list',
  fresh: () => ({ kind: 'list', event: 'created', by: 'anyone' }),
  said: trigger => {
    const said = t('ruleWhenListEvent', t(listEvents[trigger.event]));
    return trigger.by === 'me' ? t('ruleByMaker', said) : said;
  },
  draw: (box, trigger, id = name => `rule-${name}`) => box.append(sentence(word(t('automationWhenListIs')),
    inside(id('event'), t('ruleEvent'), trigger.event, Object.entries(listEvents).map(([event, said]) => [event, t(said)]), event => { trigger.event = event; }),
    word(t('automationBy')),
    inside(id('by'), t('ruleByWhom'), trigger.by ?? 'anyone', [['anyone', t('ruleByAnyone')], ['me', t('ruleByMe')]], by => { trigger.by = by; }))),
});

/** A text field inside an action's sentence, its words written as it is typed. */
const text = (id, label, value, set, longest = 512) => insideInput(id, label, value, set, { type: 'text', maxlength: String(longest), dir: 'auto' });
/** The words of an action row, where `row` is the sentence. */
const words = (row, ...parts) => row.append(el('span', { class: 'words' }, parts.flat().filter(Boolean)));
/** The rule's trigger being edited: where a card made without naming a list goes depends on it. */
const trigger = () => held.ruleDraft?.trigger;
/** Whether a rule of the trigger being edited acts on a card (so a card made in no list named goes in the card's own list). */
const onCard = () => ['card', 'due'].includes(trigger()?.kind) || (trigger()?.kind === 'button' && trigger().on === 'card');

moreActions.push({
  kind: 'createCard', cat: 'addremove', of: action => action.do === 'createCard',
  fresh: () => ({ do: 'createCard', name: '', at: 'bottom' }),
  said: action => t(action.at === 'top' ? 'ruleCreateCardTop' : 'ruleCreateCardBottom', action.name, action.list ? listName(action.list) : t('ruleItsList')),
  draw: (row, action, id) => {
    // A list that is archived is no place for a card: its rule names where.
    const archived = trigger()?.kind === 'list' && trigger().event === 'archived';
    if (archived && !action.list) action.list = held.board.lists[0]?.id;
    words(row, word(t('automationCreateCard')), text(id('name'), t('ruleCardName'), action.name, name => { action.name = name; }),
      word(t('ruleAtThe')), inside(id('at'), t('rulePosition'), action.at, [['top', t('automationTop')], ['bottom', t('automationBottom')]], at => { action.at = at; }),
      word(t('automationOfList')),
      inside(id('list'), t('ruleList'), action.list ?? '', [...archived ? [] : [['', t(onCard() ? 'ruleCardsOwnList' : 'ruleRulesList')]], ...listOptions()], list => { if (list) action.list = list; else delete action.list; }));
  },
});

moreActions.push({
  kind: 'addChecklist', cat: 'checklists', catIcon: 'check', catWord: 'automationCatChecklists', of: action => action.do === 'addChecklist',
  fresh: () => ({ do: 'addChecklist', title: '' }),
  said: action => t('ruleAddChecklist', action.title),
  draw: (row, action, id) => words(row, word(t('automationAddChecklist')), text(id('title'), t('ruleChecklistName'), action.title, title => { action.title = title; })),
});

/** The checklist item actions: each by its words (the sentence before the item's name, and what follows the checklist). */
const itemOps = [
  { op: 'check', head: 'automationItemCheck', said: 'ruleItemCheck' },
  { op: 'uncheck', head: 'automationItemUncheck', said: 'ruleItemUncheck' },
  { op: 'add', head: 'automationItemAdd', said: 'ruleItemAdd' },
  { op: 'remove', head: 'automationItemRemove', said: 'ruleItemRemove' },
  { op: 'assign', head: 'automationItemAssign', said: 'ruleItemAssign' },
  { op: 'due', head: 'automationItemDue', said: 'ruleItemDue' },
];
/** An item action's sentence with the checklist it names: "check the item “Draft”, in the checklist “Steps”". */
const inChecklist = (said, action) => action.checklist ? t('ruleItemIn', said, action.checklist) : said;
for (const { op, head, said } of itemOps) moreActions.push({
  kind: `item-${op}`, cat: 'checklists', of: action => action.do === 'item' && action.op === op,
  fresh: () => ({ do: 'item', op, item: '', ...op === 'add' ? { checklist: '' } : {}, ...op === 'assign' ? { person: held.board.people[0]?.id ?? null } : {},
    ...op === 'due' ? { on: 'later', amount: 1, unit: 'days', zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' } : {} }),
  said: action => op === 'add' ? t(said, action.item, action.checklist)
    : inChecklist(t(said, action.item, op === 'assign' ? held.board.people.find(one => one.id === action.person)?.name ?? '…' : dateSaid(action)), action),
  draw: (row, action, id) => words(row, word(t(head)), text(id('item'), t('ruleItemName'), action.item, item => { action.item = item; }),
    word(t(op === 'add' ? 'ruleToChecklist' : 'ruleInChecklist')),
    insideInput(id('checklist'), t(op === 'add' ? 'ruleChecklistName' : 'ruleChecklistOptional'), action.checklist ?? '', checklist => { if (checklist || op === 'add') action.checklist = checklist; else delete action.checklist; },
      { type: 'text', maxlength: '512', dir: 'auto', ...op === 'add' ? {} : { placeholder: t('ruleAnyChecklist') } }),
    op === 'assign' ? [word(t('ruleAssignTo')), inside(id('person'), t('ruleWho'), action.person ?? '', held.board.people.map(person => [person.id, person.name ?? '…']), person => { action.person = person; })] : null,
    op === 'due' ? [word(t('automationDateTo')), ...dateChoiceFields(action, id)] : null),
});

/** The Custom Fields a rule may set: the board's, while it has them on. */
const fields = () => featureOn('customFields') ? held.board.fields ?? [] : [];
const offered = () => fields().length > 0;
/** The value a field starts at when picked: what it takes, ready to be changed. @param {{kind:string,options?:Array<{id:string}>}} field */
const firstValue = field => ({ text: '', number: '0', date: `${new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)}T00:00:00Z`, checkbox: true, dropdown: field.options?.[0]?.id ?? '' })[field.kind];
/** A value in words, by its field's kind. */
const valueSaid = (field, value) => !field ? '…' : field.kind === 'checkbox' ? t(value ? 'ruleValueTicked' : 'ruleValueNotTicked')
  : field.kind === 'dropdown' ? field.options.find(option => option.id === value)?.name ?? '…' : field.kind === 'date' ? String(value).slice(0, 10) : String(value);
/** The control a value is set with, by its field's kind. */
function valueField(action, field, id) {
  const set = value => { action.value = value; };
  if (field.kind === 'checkbox') return inside(id('value'), t('ruleFieldValue'), String(action.value !== false), [['true', t('ruleValueTicked')], ['false', t('ruleValueNotTicked')]], value => set(value === 'true'));
  if (field.kind === 'dropdown') return inside(id('value'), t('ruleFieldValue'), action.value ?? '', field.options.map(option => [option.id, option.name]), set);
  if (field.kind === 'date') return insideInput(id('value'), t('ruleFieldValue'), String(action.value ?? '').slice(0, 10), date => set(date ? `${date}T00:00:00Z` : ''), { type: 'date' });
  if (field.kind === 'number') return insideInput(id('value'), t('ruleFieldValue'), action.value ?? '', set, { type: 'number', step: 'any', inputmode: 'decimal' });
  return text(id('value'), t('ruleFieldValue'), action.value ?? '', set, 1000);
}
/** The picker of a Custom Field: its own change draws the row again, so the value is the field's kind. */
const fieldPicker = (action, id, again) => inside(id('field'), t('ruleCustomField'), action.field ?? '', fields().map(field => [field.id, field.name]), chosen => {
  action.field = chosen;
  again?.(fields().find(field => field.id === chosen));
});

moreActions.push({
  kind: 'setField', cat: 'fields', catIcon: 'textField', catWord: 'automationCatFields', offered, of: action => action.do === 'setField',
  fresh: () => ({ do: 'setField', field: fields()[0]?.id ?? null, value: fields()[0] ? firstValue(fields()[0]) : '' }),
  said: action => {
    const field = held.board.fields?.find(one => one.id === action.field);
    return t('ruleSetField', field?.name ?? '…', valueSaid(field, action.value));
  },
  draw: (row, action, id) => {
    const field = fields().find(one => one.id === action.field) ?? fields()[0];
    words(row, word(t('automationSetField')), fieldPicker(action, id, picked => { if (picked) action.value = firstValue(picked); }),
      word(t('ruleFieldTo')), field ? valueField(action, field, id) : null);
  },
});
moreActions.push({
  kind: 'clearField', cat: 'fields', offered, of: action => action.do === 'clearField',
  fresh: () => ({ do: 'clearField', field: fields()[0]?.id ?? null }),
  said: action => t('ruleClearField', held.board.fields?.find(one => one.id === action.field)?.name ?? '…'),
  draw: (row, action, id) => words(row, word(t('automationClearField')), fieldPicker(action, id)),
});
