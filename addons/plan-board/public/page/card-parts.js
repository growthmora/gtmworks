import { current } from './board.js';
import { api, boardPage, el, notice, settingsOf, settingsRefused, t } from './shared.js';
import { icon } from '../card-icons.js';
import { day, when } from './activity-words.js';
import { draw } from './lists.js';
import { held } from './state.js';
import { cardWindow, openPopover, redrawFront, reminderWords, repeatWords, saveCard } from './card.js';

// The open card's smaller parts (#2355): the title, the dates, the complete circle, the compact band and the person's
// colour-blind switch. Kept beside the dialog (card.js) so the dialog's file stays one area of the board (#1701).

/** As much of the comments, in px, as says they are in sight: their head and the box a comment is written in. */
const inSight = 120;
/**
 * The open card's comments brought into sight when they are out of it, as they can be under the card's text beside the
 * board (#5456); answers whether they had to be. Open full's column is never out of it. The layout is read when Comments
 * is pressed, not as the card is drawn.
 */
export function seeComments(box) {
  const side = box.querySelector('.card-side');
  if (!side) return false;
  // What scrolls them with the card: the card's body beside the board, the whole card on a phone.
  const scroller = [side.parentElement, side.closest('.card-window')].find(one => /auto|scroll/.test(getComputedStyle(one).overflowY));
  if (!scroller) return false;
  const view = scroller.getBoundingClientRect(), at = side.getBoundingClientRect();
  // A phone's bar lies over the card's foot.
  const foot = Math.min(view.bottom, box.querySelector('.card-nav').getBoundingClientRect().top);
  if (Math.min(at.bottom, foot) - Math.max(at.top, view.top) >= Math.min(at.height, inSight)) return false;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.reduceMotion === 'on';
  scroller.scrollBy({ top: at.top - view.top, behavior: still ? 'auto' : 'smooth' });
  return true;
}

/** The compact band is shown once the title has scrolled out of the main column (#2355), and its controls with it. */
export function watchSticky(box) {
  const main = box.querySelector('.card-main'), header = box.querySelector('.card-header'), sticky = box.querySelector('.card-sticky');
  if (!main || !header || !sticky) return;
  // Open full scrolls the main column, the side peek the card's body (#3703): the band follows whichever moves.
  const body = box.querySelector('.card-body') ?? main;
  const shown = () => {
    const on = header.getBoundingClientRect().bottom - 24 < Math.max(main.getBoundingClientRect().top, body.getBoundingClientRect().top);
    sticky.classList.toggle('is-on', on);
    sticky.setAttribute('aria-hidden', String(!on));
    const add = sticky.querySelector('[data-focus="add-s"]');
    if (add) add.tabIndex = on ? 0 : -1;
  };
  main.addEventListener('scroll', shown, { passive: true });
  if (body !== main) body.addEventListener('scroll', shown, { passive: true });
  shown();
}

/** A card marked complete or not from its circle (#2355), as its front marks it (#1378). */
function toggleComplete(card, due) {
  // The due date drawn with the circle is the one marked done: a repeat another person completed meanwhile is not skipped.
  card = current(card);
  card.complete = !card.complete;
  draw();
  saveCard(card, '', 'PATCH', due ? { complete: card.complete, due } : { complete: card.complete });
}

/** The mark of done beside the open card's title, and the small one in its compact band. */
export function doneButton(card, live, small = false) {
  const classes = `card-done${card.complete ? ' is-done' : ''}${small ? ' small' : ''}`;
  if (!live) return el('span', { class: classes, role: 'img', 'aria-label': t(card.complete ? 'markIncomplete' : 'markComplete', card.name) }, icon(card.complete ? 'checkCircle' : 'circle'));
  return el('button', { type: 'button', class: classes, 'data-focus': small ? 'done-s' : 'done', role: 'checkbox', 'aria-checked': String(Boolean(card.complete)),
    'aria-label': t(card.complete ? 'markIncomplete' : 'markComplete', card.name), title: card.complete ? t('markIncomplete') : t('markCompleteShort'),
    // The date as the circle is drawn: a save's answer may change the card's own date while the circle stays (#3082).
    onclick: (due => () => toggleComplete(card, due))(card.due) }, icon(card.complete ? 'checkCircle' : 'circle'));
}

// The person's settings are saved one after another, in the order they were changed, so the last change is the one kept.
let settingsSaved = Promise.resolve();
/**
 * The person's colour-blind switch, in the card's labels: their own setting (#1372, #1841). Drawn from the board's own
 * class each time, which a change made in gtmworks's Settings while the board is open also sets (app.js, #3462).
 */
export function colourBlindSwitch() {
  return el('label', { class: 'switch' }, el('input', { type: 'checkbox', checked: boardPage.classList.contains('colour-blind'), 'data-focus': 'colour-blind', 'data-setting': 'colour-blind', onchange: event => {
    const value = event.target.checked;
    boardPage.classList.toggle('colour-blind', value);
    settingsSaved = settingsSaved.then(() => api('PUT', 'me/settings', settingsOf({ colourBlind: value }))).catch(error => notice(settingsRefused(error)));
  } }), t('colourBlind'));
}

/** The open card's title, written in place (#1372). */
export function drawTitle(card) {
  const text = el('textarea', { id: 'card-title', class: 'card-title', rows: '1', dir: 'auto', maxlength: '16384', 'aria-label': t('cardTitle'), 'data-focus': 'title' });
  // What was being typed when the card was drawn again (card.js drawCard), else the card's name; `drawn` is the name it was drawn with.
  text.value = held.titleTyping ?? card.name;
  text.dataset.drawn = card.name;
  held.titleTyping = null;
  const fit = () => { text.style.height = 'auto'; text.style.height = `${text.scrollHeight}px`; };
  queueMicrotask(fit);
  text.addEventListener('input', fit);
  // The card the page holds now: a board read again since this title was drawn put new cards in the board's place, and a
  // title leaves its textarea when the card is drawn anew (a removed textarea loses its focus), so what the person typed
  // is saved on the card the board shows, not on the copy the page dropped, where nothing would show it (#2546).
  const finish = keep => {
    const now = current(card);
    const name = text.value.replace(/\s*[\r\n]+\s*/g, ' ').trim();
    // Only a title the person changed is saved: one left as drawn is not put over a name another person gave the card meanwhile.
    if (keep && name && text.value !== text.dataset.drawn && name !== now.name) {
      now.name = name;
      // Its front drawn again: a new name may make it a separator or a link card (#1378).
      redrawFront(now);
      // Saved without drawing the card again now: the control the person pressed to leave the title still gets the press.
      saveCard(now, '', 'PATCH', { name }, { draw: false });
    } else text.value = now.name;
    // What the box holds now is saved or put back: nothing in it is being typed any more (buttons.js editingCard).
    text.dataset.drawn = text.value;
  };
  text.addEventListener('keydown', event => {
    // Enter or Escape leaves the title, and the keys go on to the card: the arrows, Space and Escape work at once.
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); text.blur(); cardWindow.querySelector('.card-window')?.focus(); }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); text.value = current(card).name; text.blur(); cardWindow.querySelector('.card-window')?.focus(); }
  });
  text.addEventListener('blur', () => finish(true));
  return text;
}

/** A card's dates (#2355): its due date in its state, a tick for done, and the button that opens the Dates form. */
export function drawDates(card, editable) {
  // What stands where the date goes opens the Dates form, with no date yet too (#5153).
  const opens = { type: 'button', 'data-focus': 'dates', 'aria-haspopup': 'dialog', 'aria-expanded': String(held.popover === 'dates'), onclick: () => openPopover('dates') };
  if (!card.start && !card.due) return el(editable ? 'button' : 'p', { class: 'empty card-dates-empty', ...editable && opens, text: t('noDates') });
  const at = card.due ? new Date(card.due) : null;
  const state = !at ? null : card.complete ? 'done' : at < new Date() ? 'over' : at.getTime() - Date.now() < 86400000 ? 'soon' : 'due';
  const lozenge = { soon: ['card-lozenge soon', t('dueSoonLoz')], over: ['card-lozenge over', t('overdue')], done: ['card-lozenge done', t('complete')] }[state];
  const text = card.start && card.due ? `${day(card.start)} – ${when(card.due)}` : card.due ? when(card.due) : day(card.start);
  // The date as the tick is drawn: a save's answer may change the card's own date while the tick stays (#3082).
  const shownDue = card.due;
  const tick = card.due && editable
    ? el('label', { class: 'tick-hit' }, el('input', { type: 'checkbox', class: 'card-due-tick', checked: Boolean(card.complete), 'data-focus': 'due-complete', 'aria-label': t('markDueComplete'),
      onchange: event => { const now = current(card); now.complete = event.target.checked; saveCard(now, '', 'PATCH', { complete: now.complete, due: shownDue }); } }))
    : null;
  const shown = [el('span', { class: 'card-due-text', dir: 'auto', text }), lozenge && el('span', { class: lozenge[0], text: lozenge[1] })];
  const shownButton = editable
    ? el('button', { class: 'card-due-button', ...opens }, ...shown, icon('chevDown', 12))
    : el('span', { class: 'card-due-button' }, ...shown);
  // The repeat and reminder are read under the date, as the card always read them; Trello keeps them in its Dates form.
  const extra = [];
  if (card.repeat) extra.push(el('p', { class: 'card-date-meta' }, el('span', { class: 'muted', text: `${t('repeat')} ` }), repeatWords[card.repeat]));
  if (card.reminder !== null && card.reminder !== undefined) extra.push(el('p', { class: 'card-date-meta' }, el('span', { class: 'muted', text: `${t('reminder')} ` }), reminderWords[card.reminder]));
  return el('div', { class: 'dates' }, el('div', { class: 'card-due' }, tick, shownButton), ...extra);
}
