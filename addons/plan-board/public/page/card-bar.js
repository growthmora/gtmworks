import { readOrder } from './read-order.js';
import { api, boardPage, el, t } from './shared.js';
import { boardId } from './board.js';
import { cardWindow, closeCard, drawCard, openPopover, saveCard } from './card.js';
import { readMyStickers } from './attachments.js';
import { addButton, buttonOf, cardButtonsIn, press } from './buttons.js';
import { featureOn, openDirectory } from './features.js';
import { featureWord } from './activity-words.js';
import { editRule, mayChange, openAutomation, triggerSaid } from './automation.js';
import { held } from './state.js';
import { placeCardPopover } from './popover-place.js';
import { icon } from '../card-icons.js';
import { holds } from '../folded.mjs';
import { named } from '../meant.mjs';

// The open card's floating bar's popovers, and Attachment › Recent (#2551, from #2356), each drawn as the reference's
// open card draws it, from what the Plan board already keeps, never a copy:
// - Attachment › Recent: the cards and boards the person opened lately (Recent cards' and Home's own records) and the
//   links they attached, newest first, only what they still read in their Company (store/recent-cards.mjs); one picked is
//   attached as a link, as the popover's own link is.
// - Power-Ups: the board's built-in features a card shows, each on or off for this board; one that is on takes the
//   person to its part of the card, Stickers to its popover, and the board's Power-Ups directory is a link away. There is
//   no outside directory (ADR 0045 item 5).
// - Automation: the buttons for the card's list, each run from here as on the card, and the board's rules that act on this card; the
//   board's Automation pages are a link away. An Admin adds a button and edits a rule; anyone else reads them.
// The bar is a Member's alone (card.js `live`): a Viewer has neither button, as they may use neither.
Object.assign(held, { recentAttach: null, cardRules: null });
const frameAt = boardPage.dataset.frame;
/** A card's or a board's address, as a link attachment keeps it. */
const addressOf = one => new URL(`${frameAt}/${one.kind === 'card' ? 'c' : 'b'}/${one.id}`, location.origin).href;
const viewedWords = iso => new Intl.RelativeTimeFormat(document.documentElement.lang || 'en', { numeric: 'auto' }).format(...ago(iso));
/** How long ago a time was, in the largest unit that is at least one. */
function ago(iso) {
  const seconds = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  for (const [unit, size] of [['day', 86400], ['hour', 3600], ['minute', 60]]) if (Math.abs(seconds) >= size) return [Math.round(seconds / size), unit];
  return [0, 'minute'];
}

// ---------- Attachment › Recent ----------
/** What the person opened or attached lately, read when the Attachment popover opens on a card. */
const recentReads = readOrder(), cardRuleReads = readOrder();
function readRecent(card) {
  held.recentAttach = { for: card.id, items: null };
  recentReads.ask(() => api('GET', `me/recent-to-attach?card=${card.id}`).catch(() => []), items => {
    if (held.recentAttach?.for !== card.id) return;
    held.recentAttach.items = items;
    // Only Recent's own place is filled: redrawing the popover would drop what the person is typing in its link fields.
    // The popover is taller once Recent is filled, so it is stood again under its button, moved up if it would run past the window's foot (#2905).
    const recent = held.popover === 'attach' && held.opened === card.id && cardWindow.querySelector('.recent-attach');
    if (recent) { recent.replaceWith(drawRecentAttach(card)); placeCardPopover(cardWindow.firstElementChild); }
  }, undefined, { anew: true });
}
/** Attachment › Recent: each recent card, board and link, which attaches it. An empty, hidden place while it is read, or when there is none. */
export function drawRecentAttach(card) {
  if (held.recentAttach?.for !== card.id) readRecent(card);
  // What is typed in Attach's box narrows the list, by name or address, unless it is a link being pasted (#3703).
  const typed = (held.linkDraft?.url ?? '').trim(), searching = typed && !/^https?:\/\//i.test(typed) ? typed : '';
  const all = held.recentAttach.items;
  const items = all && named(all, searching, (one, words) => holds(`${one.name ?? ''} ${one.url ?? ''}`, words));
  if (all?.length && searching && !items.length) return el('section', { class: 'recent-attach' }, el('p', { class: 'muted', role: 'status', text: t('recentNoMatch', typed) }));
  if (!items?.length) return el('section', { class: 'recent-attach', hidden: true });
  const attach = one => {
    held.popover = null;
    held.linkDraft = { url: '', text: '' };
    // A card or a board goes by its address alone: its title is not copied onto this card, where readers who may not
    // read it would see it. A link the person attached keeps the text it was given.
    saveCard(card, '/attachments', 'POST', one.kind === 'link' ? { url: one.url, name: (one.name || one.url).slice(0, 256) } : { url: addressOf(one) });
    cardWindow.querySelector('[data-focus="attach-action"], [data-focus="attach"]')?.focus();
  };
  const sub = one => one.kind === 'card' ? t('recentCardOn', one.board.name, viewedWords(one.at)) : one.kind === 'board' ? t('recentBoardViewed', viewedWords(one.at))
    : t('recentLinkAttached', new URL(one.url).hostname.replace(/^www\./, ''), viewedWords(one.at));
  return el('section', { class: 'recent-attach', 'aria-labelledby': 'recent-attach-title' },
    el('h4', { id: 'recent-attach-title', text: t('recentAttachTitle') }),
    el('ul', { class: 'picks recent-picks' }, items.map((one, index) => el('li', {}, el('button', { type: 'button', class: 'recent-pick', 'data-focus': `recent-${index}`, 'data-recent': one.kind,
      'aria-label': t('recentAttach', one.name || one.url), onclick: () => attach(one) },
    icon(one.kind === 'link' ? 'link' : one.kind === 'board' ? 'template' : 'desc'),
    el('span', { class: 'recent-text' }, el('bdi', { class: 'recent-name', text: one.name || one.url }), el('span', { class: 'recent-sub', text: sub(one) })))))));
}

// ---------- the card's Power-Ups ----------
/** The board's built-in features a card shows, in the reference's order, and where each takes the person on the card. */
const cardFeatures = [
  ['customFields', () => openPopover('fields')],
  ['voting', () => { held.popover = null; drawCard(); cardWindow.querySelector('[data-focus="vote"]')?.focus(); }],
  ['cardAging', null],
  ['calendarSync', () => openPopover('dates')],
  ['map', () => openPopover('location')],
];
/** The card's Power-Ups popover. */
export function drawCardPowerUps(card, shell) {
  const row = (name, on, go, focus) => el('li', {}, el(go && on ? 'button' : 'div', { ...go && on ? { type: 'button', onclick: go } : {}, class: 'pu-row', 'data-focus': focus, 'data-on': String(on) },
    el('bdi', { class: 'pu-row-name', text: name }), el('span', { class: 'pu-row-state', text: t(on ? 'featureOn' : 'featureOff') })));
  return shell(t('powerUps'),
    el('ul', { class: 'picks card-power-ups' },
      cardFeatures.map(([feature, go]) => row(featureWord(feature), featureOn(feature), go, `pu-${feature}`)),
      // Stickers are on every board: their popover is a step of this one.
      row(t('stickers'), true, () => { readMyStickers(); openPopover('stickers'); }, 'pu-stickers')),
    el('button', { type: 'button', class: 'wide pu-directory-link', 'data-focus': 'pu-directory', onclick: () => { closeCard(); openDirectory(); } }, icon('plus'), el('span', { text: t('cardPowerUpsDirectory') })));
}

// ---------- the card's Automation ----------
/**
 * The board's rules, for the popover: the ones the board's buttons were read with (buttons.js `held.boardRules`, read again
 * whenever its rules change), or, for a person whose page reads no buttons, read when the popover opens (#3492).
 */
const rulesFor = card => {
  if (held.boardRules) return held.boardRules;
  if (held.cardRules?.for !== card.id) readCardRules(card);
  return held.cardRules.rules;
};
/** The board's rules, read when the popover opens: the ones that act on this card are drawn. */
function readCardRules(card) {
  held.cardRules = { for: card.id, rules: null };
  cardRuleReads.ask(() => api('GET', `boards/${boardId}/rules`).then(read => read.rules, () => []), rules => {
    if (held.cardRules?.for !== card.id) return;
    held.cardRules.rules = rules;
    if (held.popover === 'cardAutomation' && held.opened === card.id) drawCard();
  }, undefined, { anew: true });
}
/** Whether a rule acts on the card: one on, for a card's change on any list or the card's own, or for its due date. */
const actsOn = (rule, card, list) => rule.enabled && !rule.stopped && ((rule.trigger.kind === 'card' && (!rule.trigger.list || rule.trigger.list === list?.id)) || (rule.trigger.kind === 'due' && Boolean(card.due)));
/** The card's Automation popover. */
export function drawCardAutomation(card, list, shell) {
  const all = rulesFor(card);
  const buttons = cardButtonsIn(list), others = held.buttons.some(button => button.trigger.on === 'card');
  const rules = (all ?? []).filter(rule => actsOn(rule, card, list));
  const toPages = () => { closeCard(); openAutomation('cardBtns'); };
  return shell(t('automation'),
    el('h4', { text: t('cardAutomationButtons') }),
    buttons.length ? el('div', { class: 'card-automation-buttons' }, buttons.map(button => { const shown = buttonOf(button, () => press(button, card)); shown.removeAttribute('id'); return shown; })) : el('p', { class: 'empty', text: t(others ? 'buttonsCardNoneHere' : 'buttonsCardNone') }),
    mayChange() ? el('button', { type: 'button', class: 'wide', 'data-focus': 'auto-add-button', onclick: addButton }, icon('plus'), el('span', { text: t('buttonAdd') })) : null,
    el('h4', { text: t('cardAutomationRules') }),
    all === null ? el('p', { class: 'empty', role: 'status', text: t('rulesLoading') })
      : rules.length ? el('ul', { class: 'picks card-rules' }, rules.map(rule => el('li', {}, mayChange()
        ? el('button', { type: 'button', class: 'card-rule', 'data-rule': rule.id, onclick: () => { closeCard(); editRule(structuredClone(rule)); } }, el('bdi', { class: 'card-rule-name', text: rule.name }), el('span', { class: 'card-rule-said', text: triggerSaid(rule.trigger) }))
        : el('div', { class: 'card-rule', 'data-rule': rule.id }, el('bdi', { class: 'card-rule-name', text: rule.name }), el('span', { class: 'card-rule-said', text: triggerSaid(rule.trigger) })))))
        : el('p', { class: 'empty', text: t('cardAutomationNoRules') }),
    el('button', { type: 'button', class: 'wide', 'data-focus': 'auto-pages', onclick: toPages }, icon('bolt'), el('span', { text: t('cardAutomationPages') })));
}
