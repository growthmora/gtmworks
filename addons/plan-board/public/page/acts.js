import { readOrder } from './read-order.js';
import { api, el, failedWith, notice, say, t, visitor } from './shared.js';
import { afterBoardRead, boardId } from './board.js';
import { redraw as redrawCard } from './card.js';
import { draw } from './lists.js';
import { hold } from './settled.js';
import { held } from './state.js';

/** When the person's own AI acts start on a board's page (#1385, #1829): after the board's templates, read once and while one works. */
export const starts = { when: 'after-menu', after: ['templates'] };

// The AI acts on a Plan card (#1385, spec #1365, ADR 0045 item 5): summarise it (on the card's back), suggest a checklist
// (in Add checklist), make a cover image (in Cover), and make a card from an image (in a list's card composer), where
// the REA reading of Trello places each. Each is done by the Company's main Agent in a Run of its own; its result is
// offered here to the person who asked, and to no one else, as a suggestion they add or dismiss. Adding it is their own
// change, saved under their name and reaching everyone on the board as any change does; dismissing it changes nothing.
// While one works the page reads the person's acts again every few seconds, until each has its answer.

/**
 * Whether the main Agent acts for this person: a Member who may change cards, never a Guest or a visitor (ADR 0033 item 5).
 * Their acts already asked are read and can be dismissed whatever their AI Settings say (#2584).
 */
const role = document.body.dataset.role;
const actsAllowed = Boolean(role) && !['guest', 'viewer', 'visitor'].includes(role) && !visitor;
/** Whether new acts are offered: the person has not turned the card's AI acts off in their AI Settings, which the board's page says, and the Company's Administrator has not turned AI off for the whole Company (#3704). */
export const actsOffered = actsAllowed && document.getElementById('board')?.dataset.aiActs !== 'false' && document.body.dataset.companyAi !== 'off';
/** The person's own acts on this board that they have not decided yet, and whether they are an Administrator. */
// `read` is what is drawn, as its acts and whether the person is an Administrator: a read that holds the same draws nothing
// again (#3492), so the board's first read of no acts, which comes once the board is drawn, never redraws an open card. The
// page knows an Administrator from its start, as the read says it (store/acts.mjs), so theirs of no acts is the same (#4483).
const administrator = role === 'owner';
// `known` is whether a read of the acts that was not dropped as stale has been back yet.
const mine = { acts: [], administrator, read: JSON.stringify([[], administrator]), timer: 0, reading: false, changed: 0, known: false };
/** How often the person's acts are read while one is still working. */
const poll = 2000;
const working = act => act.state === 'waiting' || act.state === 'working';
/** What each act is while it works, and the title of what it suggests. */
const workingWords = { summary: 'actSummaryWorking', checklist: 'actChecklistWorking', cover: 'actCoverWorking', card: 'actCardWorking' };
const suggestedWords = { summary: 'actSummarySuggested', checklist: 'actChecklistSuggested', cover: 'actCoverSuggested', card: 'actCardSuggested' };
/** An image of an act, under the gate's address: the cover the Agent made, or the picture the person sent. */
const imageOf = (act, which) => new URL(`api/acts/${act.id}/${which}`, document.baseURI).href;
/** gtmworks's Providers, where an Administrator adds a model sign-in, outside the Add-on's frame. */
const providers = () => new URL('../../settings?section=models', document.baseURI).href;

/** The person's acts read again, and the board drawn again when they changed; read again while one still works. */
const actReads = readOrder();
export async function readActs() {
  clearTimeout(mine.timer);
  if (mine.reading) return;
  mine.reading = true;
  // A read that began before the person asked or decided an act may not hold that change: it is dropped, and read again.
  let stale = false, failed = false;
  // The board's read says the person has acts: the first read of them draws the board again, so it is not settled until
  // then (#2890, #4483). With none it is settled as it is, however long this read takes (#3081).
  const done = !mine.known && held.board?.you?.acts ? hold('board') : null;
  try {
    const taken = await actReads.take(() => api('GET', `boards/${boardId}/acts`)), read = taken?.answer;
    const said = read && JSON.stringify([read.acts, read.administrator]);
    if (!read) stale = true;
    else mine.known = true;
    if (read && said !== mine.read) {
      mine.read = said;
      mine.acts = read.acts;
      mine.administrator = read.administrator;
      redraw();
    }
  } catch (error) {
    // A read that failed on the way (not one refused, or of a board gone) is tried again, even with nothing known to work.
    failed = ![401, 403, 404].includes(error?.status);
  }
  finally {
    mine.reading = false;
    if (stale) readActs();
    else if (failed || mine.acts.some(working)) mine.timer = setTimeout(readActs, poll);
    done?.();
  }
}
function redraw() {
  if (!held.board) return;
  draw();
  // The open card through its own redraw: a form open in it (Add checklist) is not drawn again under the person's hands.
  if (held.opened) redrawCard();
  // A popover kept open that way still says at once whether its act may be asked again.
  document.querySelectorAll('.popover-act button[data-act]').forEach(button => { button.disabled = stillWorking({ id: button.dataset.card }, button.dataset.act); });
}
/** What the person is typing for an act, by card and act: kept when the card is drawn again while an act works. */
const drafts = new Map();

/** An act asked: on a card, or a card made from an image in a list. Its answer is followed from here. */
async function ask(path, body, headers) {
  try {
    const made = await api('POST', path, body, false, headers);
    if (!mine.acts.some(act => act.id === made.id)) mine.acts = [...mine.acts, made];
    actReads.fence();
    mine.read = '';
    redraw();
    say(t(workingWords[made.act]));
  } catch (error) { notice(failedWith(error)); }
  readActs();
}
/** One of the person's acts added or dismissed. */
async function decide(act, how) {
  try {
    await api('POST', `acts/${act.id}/${how}`);
    mine.acts = mine.acts.filter(one => one.id !== act.id);
    actReads.fence();
    mine.read = '';
    redraw();
    say(t(how === 'add' ? 'actAdded' : 'actDismissed'));
  } catch (error) { notice(failedWith(error)); readActs(); }
}

/** What a card is made from: a PNG, JPEG or WebP image smaller than 2 MB (store/acts.mjs). */
const cardImageTypes = ['image/png', 'image/jpeg', 'image/webp'];
const largestCardImage = 2 * 1024 * 1024;
/** A Plan card made from an image the person picks, in a list (from its card composer). */
export function askCardFromImage(list) {
  const picker = el('input', { type: 'file', accept: cardImageTypes.join(','), hidden: true });
  picker.addEventListener('change', () => {
    const [file] = picker.files ?? [];
    picker.remove();
    if (!file) return;
    if (!cardImageTypes.includes(file.type)) return notice(t('notCardImage'));
    if (file.size >= largestCardImage) return notice(t('cardImageTooLarge'));
    ask(`lists/${list.id}/acts`, file, { 'Content-Type': file.type, 'X-Plan-Board-Upload': encodeURIComponent(file.name) });
  });
  document.body.append(picker);
  picker.click();
}

/** One act as the person sees it: working, what the Agent suggested with Add and Dismiss, or why there is nothing. */
function drawAct(act) {
  const dismiss = el('button', { type: 'button', 'data-act-dismiss': act.id, text: t('actDismiss'), onclick: () => decide(act, 'dismiss') });
  if (working(act) && !act.suggestion && !act.suggestedImage) {
    return el('li', { class: 'act working', 'data-act': act.id, 'aria-live': 'polite' },
      el('p', { class: 'act-line' }, el('span', { class: 'act-spinner', 'aria-hidden': 'true' }), t(workingWords[act.act])), el('div', { class: 'row' }, dismiss));
  }
  if (act.suggestion || act.suggestedImage) {
    const suggestion = act.suggestion ?? {};
    const shown = act.act === 'summary' ? el('p', { class: 'act-text', dir: 'auto', text: suggestion.text })
      : act.act === 'checklist' ? [el('p', { class: 'act-name', dir: 'auto', text: suggestion.name }), el('ul', { class: 'act-items' }, (suggestion.items ?? []).map(item => el('li', { dir: 'auto', text: item })))]
      : act.act === 'cover' ? el('img', { class: 'act-image', src: imageOf(act, 'suggested'), alt: t('actCoverAlt') })
      : [act.sentImage ? el('img', { class: 'act-image', src: imageOf(act, 'sent'), alt: t('actSentAlt') }) : null,
        el('p', { class: 'act-name', dir: 'auto', text: suggestion.name }), suggestion.description ? el('p', { class: 'act-text', dir: 'auto', text: suggestion.description }) : null];
    return el('li', { class: 'act suggested', 'data-act': act.id, 'aria-live': 'polite' },
      el('p', { class: 'act-title', text: t(suggestedWords[act.act]) }), el('div', { class: 'act-body' }, shown),
      el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', 'data-act-add': act.id, text: t('actAdd'), onclick: () => decide(act, 'add') }), dismiss));
  }
  // Ended with nothing to offer: no model sign-in on the Engine says what is missing and where it is added.
  const said = act.state === 'noModel'
    ? [el('p', { class: 'act-line', text: t('actNoModel') }), mine.administrator
      ? el('a', { class: 'link', href: providers(), target: '_top', text: t('actNoModelAdd') })
      : el('p', { class: 'act-line', text: t('actNoModelAsk') })]
    : el('p', { class: 'act-line', text: t(act.state === 'completed' ? 'actNothing' : 'actFailed') });
  return el('li', { class: `act ended${act.state === 'noModel' ? ' no-model' : ''}`, 'data-act': act.id, 'aria-live': 'polite' }, said, el('div', { class: 'row' }, dismiss));
}

/** Whether the person's act of this kind on the card still works, so it is not asked twice. */
const stillWorking = (card, act) => mine.acts.some(one => one.card === card.id && one.act === act && working(one));
/**
 * The open card's AI panel on its back: Summarise, for one who may change the card, and the person's own acts on it,
 * whichever popover asked them, each working or offered to add or dismiss.
 */
export function drawCardActs(card, live) {
  const asked = mine.acts.filter(act => act.card === card.id);
  live = live && actsOffered;
  if (!live && !asked.length) return null;
  return el('section', { class: 'card-acts card-section', 'aria-labelledby': 'card-acts' },
    el('h3', { id: 'card-acts', text: t('actsHeading') }),
    live && el('div', { class: 'row' }, el('button', { type: 'button', 'data-focus': 'act-summary', text: t('actSummary'), disabled: stillWorking(card, 'summary'),
      onclick: () => ask(`cards/${card.id}/acts`, { act: 'summary' }) })),
    asked.length ? el('ul', { class: 'acts' }, asked.map(drawAct)) : null);
}
/**
 * An act asked from a card's popover, Add checklist's or Cover's, with what the person describes, if they do; the popover
 * closes and the act is followed in the card's AI panel. Nothing for one the main Agent does not act for.
 * @param {'checklist'|'cover'} act
 */
export function drawPopoverAct(card, act, closePopover) {
  if (!actsOffered || card.id.startsWith('pending-')) return null;
  const words = act === 'checklist' ? ['actChecklist', 'actPromptChecklist', 'actPromptChecklistHint'] : ['actCover', 'actPromptCover', 'actPromptCoverHint'];
  const prompt = el('input', { type: 'text', maxlength: '1000', dir: 'auto', placeholder: t(words[2]), 'data-focus': `act-${act}-prompt` });
  const draft = `${card.id}:${act}`;
  prompt.value = drafts.get(draft) ?? '';
  prompt.addEventListener('input', () => { if (prompt.value) drafts.set(draft, prompt.value); else drafts.delete(draft); });
  const go = () => { drafts.delete(draft); closePopover(); ask(`cards/${card.id}/acts`, prompt.value.trim() ? { act, prompt: prompt.value.trim() } : { act }); };
  prompt.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); go(); } });
  return el('div', { class: 'popover-act' }, el('label', { class: 'field' }, t(words[1]), prompt),
    el('button', { type: 'button', class: 'wide', 'data-focus': `act-${act}`, 'data-act': act, 'data-card': card.id, text: t(words[0]), disabled: stillWorking(card, act), onclick: go }));
}

/** A list's cards made from an image, while the person decides on them. */
export function drawListActs(list) {
  const asked = mine.acts.filter(act => act.list === list.id);
  return asked.length ? el('ul', { class: 'acts list-acts', 'aria-label': t('actsHeading') }, asked.map(drawAct)) : null;
}

/** The person's acts are read once the board is (#3492): nothing of the first drawing waits for them. */
export function start() { if (actsAllowed) afterBoardRead(readActs); }
