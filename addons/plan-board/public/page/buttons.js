import { readOrder } from './read-order.js';
import { api, canChange, el, say, t, visitor } from './shared.js';
import { afterBoardRead, boardId, refresh } from './board.js';
import { closed, heads } from './board-menu.js';
import { held } from './state.js';
import { choose, editorHeads, editRule, listOptions, mayChange, moreTriggers, openAutomation, reasonSaid, reasons, redraw, ruleListeners, zone } from './automation.js';
import { cardWindow, closeCard, redraw as redrawCard } from './card.js';
import { commentDrafted } from './comments.js';
import { pressSaid } from './content-parts.js';
import { iconPaths } from '../button-icons.mjs';

/**
 * Whether the person has begun changing the open card and not finished (#2670): its title typed and not yet saved, a
 * comment written and not sent, its description's editor, a popover's form, or a checklist's item or name being written.
 * A card button's close waits for it to be finished, so nothing typed is dropped.
 */
function editingCard() {
  if (!held.opened) return false;
  if (held.describing || held.popover || held.editing || held.addingItem?.text.trim() || held.editingItem || held.renamingChecklist) return true;
  // The title while the person is in it: a redraw meanwhile saves what they typed (card.js drawCard), but they are not done.
  const title = cardWindow.querySelector('#card-title');
  if (title && (title === document.activeElement || ('drawn' in title.dataset && title.value !== title.dataset.drawn))) return true;
  if (held.quick && held.quickDraft) return true;
  return commentDrafted() || [...cardWindow.querySelectorAll('.comment-input')].some(box => box.value.trim() !== '');
}
/**
 * A close put off while the person finishes an edit (#2670): the card closes once the edit is saved, sent or let go (the
 * card drawn again or the focus leaving a field), and is left open for good once it is not the press's opening any more.
 */
let closeLater = null;
function closeWhenDone(card, opening) {
  closeLater?.();
  const check = () => {
    if (held.opened !== card || held.opening !== opening) { stop(); return; }
    if (!editingCard()) { stop(); closeCard(); drawBoardButtons(); }
  };
  const later = () => setTimeout(check);
  const watch = new MutationObserver(later);
  const stop = () => { watch.disconnect(); cardWindow.removeEventListener('focusout', later); if (closeLater === stop) closeLater = null; };
  watch.observe(cardWindow, { childList: true, subtree: true });
  cardWindow.addEventListener('focusout', later);
  closeLater = stop;
}
/** When this area starts: its parts of the Automation panel are added once the panel is (../../areas.mjs pageAreas). */
export const starts = { when: 'menu-panels', after: ['automation'] };

// A board's buttons (#1393, spec #1365 story 79): card buttons on an open Plan card and board buttons in the board's head,
// each a name, an icon and the actions of a rule (../../rules.mjs), made by the board's Admins in the Automation panel
// (automation.js), from nothing or from a template, and pressed by whoever changes the board's cards. A press runs at
// once, as the button's maker (store/buttons.mjs), and a line of the automation log names who pressed it; one that could
// not run says so and leads to the log.
Object.assign(held, { buttons: [], pressing: null, pressSaid: null });
/** Why a press was refused, each said in its own words. */
const refusals = { buttonOff: 'buttonOff', buttonChanged: 'buttonChanged', buttonRunning: 'buttonRunning', buttonCardMoved: 'buttonCardMoved' };
Object.assign(reasons, { iconInvalid: 'ruleIncomplete', ...refusals });

/** An icon drawn as an SVG element, hidden from screen readers: the button's name says what it does. @param {string} name */
function iconOf(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  for (const [key, value] of Object.entries({ viewBox: '0 0 24 24', width: '16', height: '16', 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor',
    'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: 'button-icon', 'data-icon': name })) svg.setAttribute(key, value);
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', iconPaths[name] ?? iconPaths.bolt);
  svg.append(path);
  return svg;
}

/**
 * The board's buttons that are on, read again whenever its rules change: only the latest read is kept. The rules read
 * are kept too (`held.boardRules`, #3492), which the card's Automation popover draws (card-bar.js), so one read of the
 * board's rules serves both.
 */
held.boardRules = null;
const buttonReads = readOrder();
async function readButtons() {
  if (visitor) return;
  const mine = buttonReads.anew();
  let rules;
  try { rules = (await api('GET', `boards/${boardId}/rules`)).rules; }
  catch { rules = null; }
  if (!buttonReads.draw(mine)) return;
  held.boardRules = rules;
  const buttons = (rules ?? []).filter(rule => rule.trigger.kind === 'button' && rule.enabled && !rule.stopped);
  // The same buttons as drawn draw nothing again (#3492): the first read, once the board is drawn, never redraws an open
  // card. The card's Automation popover, which draws every rule, is drawn again all the same.
  if (JSON.stringify(buttons) === JSON.stringify(held.buttons)) { if (held.opened && held.popover === 'cardAutomation') redrawCard(); return; }
  held.buttons = buttons;
  drawBoardButtons();
  if (held.opened) redrawCard();
}
ruleListeners.push(readButtons);

/** The templates a new button starts from (the actions need no list): its name, icon and actions; reports.js adds the
 * board's four reports to a board button's, their actions read when picked (`actions()`), once the board is. */
export const buttonTemplates = {
  card: [
    { word: 'buttonTemplateDone', icon: 'check', actions: [{ do: 'complete', on: true }, { do: 'dueComplete', on: true }] },
    { word: 'buttonTemplateOnIt', icon: 'person', actions: [{ do: 'join' }, { do: 'dates', which: 'start', on: 'later', amount: 0, unit: 'minutes' }] },
    { word: 'buttonTemplateNextWeek', icon: 'calendar', actions: [{ do: 'dates', which: 'due', on: 'nextWeek' }] },
    { word: 'buttonTemplateCleanUp', icon: 'tag', actions: [{ do: 'remove', what: 'labels' }, { do: 'remove', what: 'members' }] },
  ],
  board: [
    { word: 'buttonTemplateSortDue', icon: 'clock', actions: [{ do: 'sort', by: 'due', order: 'asc' }] },
    { word: 'buttonTemplateAllDone', icon: 'check', actions: [{ do: 'complete', on: true }] },
  ],
};

/** An icon to pick: each a button pressed in turn, the chosen one pressed. */
const iconPicker = trigger => el('fieldset', { class: 'button-icons' }, el('legend', { text: t('buttonIcon') }),
  Object.keys(iconPaths).map(name => el('button', { type: 'button', id: `button-icon-${name}`, 'aria-pressed': String(trigger.icon === name), 'aria-label': t(`buttonIcon_${name}`),
    title: t(`buttonIcon_${name}`), onclick: () => { trigger.icon = name; redraw(); document.getElementById(`button-icon-${name}`)?.focus(); } }, iconOf(name))));

/**
 * A card button's lists (#5657): `open` those still open on the board, by name, and `gone` the ids of those archived,
 * deleted or moved to another board since. One that names none shows on every card; one whose lists are all gone, on none.
 */
const listsOf = trigger => {
  const lists = trigger.lists ?? [], open = held.board.lists.filter(list => lists.includes(list.id));
  return { open, gone: lists.filter(id => !open.some(list => list.id === id)) };
};
const nowhere = trigger => Boolean(trigger.lists) && !listsOf(trigger).open.length;
export const cardButtons = () => held.buttons.filter(button => button.trigger.on === 'card');
/** The card buttons shown on a card of a list, on the open card and in its Automation popover alike. */
export const cardButtonsIn = list => cardButtons().filter(button => (!button.trigger.lists || button.trigger.lists.includes(list?.id)));
/** The lists a card button is for, each to tick, with what the choice means under them; the ones gone since are one line, kept until it is unticked. */
function listPicker(trigger) {
  const { gone } = listsOf(trigger);
  const means = () => t(nowhere(trigger) ? 'buttonListsGoneSaid' : trigger.lists ? 'buttonListsSome' : 'buttonListsEvery');
  const note = el('p', { class: 'note', id: 'button-lists-said', role: 'status', text: means() });
  const row = (id, ids, name) => el('label', { class: 'button-list' }, el('input', { type: 'checkbox', id, checked: ids.every(one => trigger.lists?.includes(one)), onchange: event => {
    const others = (trigger.lists ?? []).filter(one => !ids.includes(one));
    const lists = event.target.checked ? [...others, ...ids] : others;
    if (lists.length) trigger.lists = lists; else delete trigger.lists;
    note.textContent = means();
  } }), name);
  return el('fieldset', { class: 'button-lists', 'aria-describedby': 'button-lists-said' }, el('legend', { text: t('buttonLists') }),
    held.board.lists.map(list => row(`button-list-${list.id}`, [list.id], el('bdi', { text: list.name }))),
    gone.length ? row('button-list-gone', gone, el('span', { text: t('buttonListsGone', String(gone.length)) })) : null, note);
}
/** When a card button is pressed, in words: on a card, or on one in its lists. */
const cardButtonSaid = trigger => {
  if (!trigger.lists) return t('ruleCardButtonSaid');
  const { open } = listsOf(trigger);
  return open.length ? t('ruleCardButtonInSaid', open.map(list => list.name).join(t('ruleJoiner'))) : t('ruleCardButtonNowhereSaid');
};

for (const on of ['card', 'board']) {
  moreTriggers.push({
    kind: `${on}Button`, word: on === 'card' ? 'ruleTriggerCardButton' : 'ruleTriggerBoardButton',
    of: trigger => trigger.kind === 'button' && trigger.on === on, nameWord: 'buttonTitle', deleteWords: { sure: 'buttonDeleteSure', said: 'buttonDeleteSaid' },
    fresh: () => ({ kind: 'button', on, icon: 'bolt', zone: zone(), ...on === 'board' ? { list: held.board.lists[0]?.id ?? null } : {} }),
    warns: trigger => on === 'card' && nowhere(trigger) && t('buttonListsGoneSaid'),
    // A copy is a new button, which names open lists alone; one with none left is not copied (rule-copy.js), as it would show everywhere.
    copied: trigger => trigger.lists ? { ...trigger, lists: listsOf(trigger).open.map(list => list.id) } : trigger,
    said: trigger => on === 'card' ? cardButtonSaid(trigger) : trigger.list ? t('ruleBoardButtonSaid', held.board.lists.find(list => list.id === trigger.list)?.name ?? '…') : t('ruleBoardButtonReportSaid'),
    draw: (box, trigger) => {
      box.append(iconPicker(trigger));
      // A board button acts on each card of its list, or sorts it; one that only makes reports needs none.
      if (on === 'board') box.append(choose('rule-list', t('ruleScheduleList'), trigger.list ?? '', [...listOptions(), ['', t('ruleNoList')]], list => { trigger.list = list || null; }));
      if (on === 'card') box.append(listPicker(trigger));
      // A card button may close its card once its actions are done (#2594).
      if (on === 'card') box.append(el('label', { class: 'rule-field button-close' }, el('input', { type: 'checkbox', id: 'button-close', checked: Boolean(trigger.close),
        onchange: event => { if (event.target.checked) trigger.close = true; else delete trigger.close; } }), el('span', { text: t('buttonClose') })));
      if (on === 'board') box.append(el('p', { class: 'note', text: t('buttonBoardSaid') }));
    },
  });
}

// A new button is offered its templates: one picked fills its name, icon and actions.
editorHeads.push(draft => draft.trigger.kind === 'button' && !draft.id && choose('button-template', t('buttonTemplate'), '',
  [['', t('buttonTemplateNone')], ...buttonTemplates[draft.trigger.on].map((one, index) => [String(index), t(one.word)])], index => {
    if (index === '') return;
    const picked = buttonTemplates[draft.trigger.on][Number(index)];
    draft.name = t(picked.word);
    draft.trigger.icon = picked.icon;
    if ('list' in picked) draft.trigger.list = picked.list();
    draft.actions = (typeof picked.actions === 'function' ? picked.actions() : structuredClone(picked.actions)).map(action => action.do === 'dates' ? { ...action, zone: zone() } : action);
  }));

/** A press of a button: on the open card for a card button. What it did, or that it could not run and where to read why. */
export async function press(button, card = null) {
  if (held.pressing) return;
  held.pressing = button.id;
  // The opening of the card the press is on: a card closed and opened again meanwhile is not the one to close (#2670).
  const opening = held.opening;
  drawBoardButtons();
  let said, failed = false, closes = false, stays = false;
  try {
    const ran = await api('POST', `rules/${button.id}/press`, card ? { card: card.id } : {});
    failed = ran.outcome !== 'done';
    closes = ran.close === true;
    stays = Boolean(ran.unsent);
    // What was missing from content it was to send to review, or how many cards of its list it did not send (#5841).
    said = pressSaid(ran) ?? t(failed ? 'buttonFailed' : 'buttonRan');
  } catch (error) {
    failed = true;
    said = error.reason in refusals ? reasonSaid(error.reason) : t('buttonFailed');
    // The card is in another list than this page shows, or the button is for others: both are read again.
    if (error.reason === 'buttonCardMoved') { refresh(); readButtons(); }
  }
  held.pressing = null;
  const shown = held.pressSaid = { said, failed, stays, at: card?.id ?? null };
  say(said);
  // "Success!" goes after a while; a press that could not run stays until the next, beside its way to the log.
  if (!failed && !shown.stays) setTimeout(() => { if (held.pressSaid !== shown) return; held.pressSaid = null; drawBoardButtons(); if (held.opened) redrawCard(); }, 4000);
  // A button that closes its card does so once its actions are done, and one that could not run keeps it open; a card
  // opened since, even the same card closed and opened again, is not its card to close (#2594, #2670), and a change the
  // person began while it ran (a title typed, a comment written, a form open) puts the close off until they finish it.
  if (closes && card && held.opened === card.id && held.opening === opening) {
    if (!editingCard()) { closeCard(); drawBoardButtons(); return; }
    closeWhenDone(card.id, opening);
  }
  drawBoardButtons();
  if (held.opened) redrawCard();
}
/** The automation log, from a press that could not run: the card closed first, so the panel behind it is not inert. */
const toLog = () => { closeCard(); held.ruleDraft = null; openAutomation('activity'); setTimeout(() => document.getElementById('rule-activity')?.scrollIntoView(), 300); };
const pressedSaid = at => held.pressSaid && held.pressSaid.at === at && el('p', { class: 'button-said', role: 'status', 'data-failed': String(held.pressSaid.failed) },
  held.pressSaid.said, held.pressSaid.failed ? el('button', { type: 'button', class: 'link', id: `button-log-${at ?? 'board'}`, text: t('buttonGoToLog'), onclick: toLog }) : null);
export const buttonOf = (button, onclick) => el('button', { type: 'button', class: 'automation-button', id: `button-${button.id}`, 'data-button': button.id, 'data-focus': `button-${button.id}`, dir: 'auto',
  disabled: Boolean(held.pressing), 'aria-busy': String(held.pressing === button.id), onclick }, iconOf(button.trigger.icon), el('span', { text: button.name }));

/** A new card button, from the open card: the card closed, so the editor in the Automation panel behind it takes the keyboard. */
export const addButton = () => {
  closeCard();
  editRule({ name: '', trigger: moreTriggers.find(one => one.kind === 'cardButton').fresh(), actions: [{ do: 'complete', on: true }] });
};

/**
 * The open card's Automation, under its actions: the buttons for its list, each pressed on this card, and Add button for
 * an Admin. What a press did is said though the press took the card out of its button's lists (#5657).
 */
export function drawCardButtons(card, live, list) {
  const these = live && !closed ? cardButtonsIn(list) : [];
  const adds = live && mayChange(), said = pressedSaid(card.id);
  if (!these.length && !adds && !said) return null;
  return el('section', { class: 'card-buttons card-section', 'aria-labelledby': 'card-buttons-title' }, el('h3', { id: 'card-buttons-title', text: t('automation') }),
    el('div', { class: 'row' }, these.map(button => buttonOf(button, () => press(button, card))),
      adds && el('button', { type: 'button', class: 'add-button', id: 'card-button-add', text: t('buttonAdd'), onclick: addButton })), said);
}

/** The board's buttons, in its head beside Automation. */
const boardButtons = el('div', { class: 'board-buttons', role: 'group', 'aria-label': t('rulesBoardButtons') });
/**
 * The board button that had the keyboard before a redraw, kept while it cannot take it back: a button pressed from the
 * keyboard is drawn again disabled while it runs, and the keyboard is lost with it (#2089).
 */
let keptFocus = null;
function drawBoardButtons() {
  const these = canChange && !closed ? held.buttons.filter(button => button.trigger.on === 'board') : [];
  const active = document.activeElement;
  // The keyboard comes back only when the person has not moved it elsewhere meanwhile.
  const had = active && boardButtons.contains(active) ? active.id : !active || active === document.body ? keptFocus : null;
  boardButtons.replaceChildren(...these.map(button => buttonOf(button, () => press(button))), pressedSaid(null) || '');
  boardButtons.hidden = !these.length;
  const again = had ? document.getElementById(had) : null;
  if (again && !again.disabled) { again.focus(); keptFocus = null; } else keptFocus = again ? had : null;
}
heads.push(() => { const automation = document.getElementById('automation-button'); if (automation && !boardButtons.isConnected) automation.before(boardButtons); });

/** The buttons are read once the board is (#3492): its first Plan card waits for none of them. */
export const start = () => { if (canChange) afterBoardRead(readButtons); };
