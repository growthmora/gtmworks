import { readOrder } from './read-order.js';
import { api, cutShort, el, notice, say, t, visitor } from './shared.js';
import { boardId, write } from './board.js';
import { closed, drawBoardMenu, drawHead, heads, morePanels, showPanel } from './board-menu.js';
import { myself, redraw } from './card.js';
import { answerWords, channelNamed, commentShown, contentRefused, isVideo, mediaSrc, platformLogo } from './content-parts.js';
import { focusChanged } from './focus-view.js';
import { imageTypes } from './description.js';
import { when } from './activity-words.js';
import { icon } from './plan-icons.js';
import { platforms } from '../platforms.mjs';
import { reasonList } from './reason-list.js';
import { hold } from './settled.js';
import { held } from './state.js';
import { isAdmin } from './who.js';

/** When this area starts: its button stands in the board's head after the views' switcher, and its panel in the board menu (../../areas.mjs pageAreas). */
export const starts = { when: 'after-menu', after: ['views'] };

// A Plan card's finished content and its board's reviewer (#5555), on the board: "Review content" with how many pieces
// wait, for the reviewer alone; the open card's section, where the team submits it, takes it back, puts it on hold (#5556) and reads the answers;
// and the board menu's panels where an Admin names the reviewer, and where an Admin or the reviewer changes the reasons
// for an answer (#5838). The reviewer answers on a page of its own (content-feed.js).

// ---------- "Review content", in the board's head ----------
const button = el('a', { class: 'content-button', id: 'review-content', href: `b/${boardId}/content` });
function drawButton() {
  const content = held.board?.content;
  if (content?.reviewer?.id !== myself) { button.remove(); return; }
  // The number is of the last read alone: one that failed shows none rather than an old one.
  const known = content.waiting !== null;
  button.setAttribute('aria-label', known ? t('contentReviewCount', String(content.waiting)) : t('contentReview'));
  button.replaceChildren(icon('eye'), el('span', { class: 'content-button-words', text: t('contentReview') }), known ? el('span', { class: 'count-pill', text: String(content.waiting) }) : '');
  if (!button.isConnected) document.getElementById('board-tools')?.prepend(button);
}
const countReads = readOrder();
/** How many wait, read again: a change of a card may have ended one. */
async function readCount() {
  let waiting = null;
  try {
    const taken = await countReads.take(() => api('GET', `boards/${boardId}/content`));
    if (!taken) return;
    waiting = taken.answer.waiting.length;
  } catch { /* not known */ }
  if (!held.board?.content) return;
  held.board.content.waiting = waiting;
  drawButton();
}

// ---------- the open card's section ----------
/** The open card's content as last read, for the card and the turn it was read in; `failed` when the read did not come. */
let kept = { card: null, turn: -1, read: null, failed: false }, turn = 0, older = false, saving = false;
/** The hold being written for a card (#5556): its card and the reason typed, kept while the card is drawn again. */
let holding = null;
const cardReads = readOrder();
async function readCard(card) {
  const mine = kept = { card, turn, read: kept.card === card ? kept.read : null, failed: false }, done = hold('card');
  try {
    // What the page has changed and not saved yet may change what this read says: it is asked once that is saved.
    await held.writes;
    const taken = await cardReads.take(() => api('GET', `cards/${card}/content`), { anew: true });
    if (!taken) return;
    if (kept === mine) kept.read = taken.answer;
  } catch { if (kept === mine) kept.failed = true; }
  finally { if (kept === mine && held.opened === card) redraw(); done(); }
}
/** A write of the open card's content; its answer is the content as it is now. @returns {Promise<any>} the refusal, or null once saved */
async function change(card, method, path, body, said) {
  const asked = turn, done = hold('card');
  saving = true;
  try {
    await held.writes;
    const made = await api(method, `cards/${card.id}/content${path}`, body);
    cardReads.fence();
    // Changed by someone since it was sent, its answer may be the older of the two: it is shown, and the content is read again.
    if (cutShort(made) || turn !== asked) turn++;
    if (!cutShort(made) && held.opened === card.id) kept = { card: card.id, turn: asked, read: made, failed: false };
    say(t(said));
    return null;
  } catch (error) { turn++; return error; }
  // Busy until it is drawn, or until the read the redraw asks for has taken its own hold.
  finally { saving = false; if (held.opened === card.id) redraw(); queueMicrotask(done); }
}
const changeAndSay = async (...asked) => { const refused = await change(...asked); if (refused) notice(contentRefused(refused)); };

/** What a submission is now, as a line. */
function stateSaid(one, reviewer) {
  const word = { waiting: 'contentStateWaiting', onHold: 'contentStateOnHold', held: 'contentStateHeld', withdrawn: 'contentStateWithdrawn', replaced: 'contentStateReplaced', changed: 'contentStateChanged' }[one.state] ?? answerWords[one.state];
  return el('p', { class: 'content-state', 'data-state': one.state }, el('span', { text: one.state === 'waiting' && !reviewer ? t('contentStateNoReviewer') : t(word, `\u2068${reviewer?.name ?? ''}\u2069`) }));
}
/** One submission: what it is now, the channels it is for, who submitted and checked it, and its answer with its reasons, its note and its comments as written. */
function drawSubmission(card, one, reviewer) {
  const answer = one.answer, hold = one.hold;
  return el('li', { class: 'content-submission', 'data-version': String(one.version) },
    el('div', { class: 'content-submission-head' }, el('span', { class: 'content-version', text: t('contentVersion', String(one.version)) }), stateSaid(one, reviewer)),
    el('ul', { class: 'content-channels', 'aria-label': t('contentPlatforms') }, one.channels.map(channel => el('li', {}, channelNamed(channel)))),
    hold && el('p', { class: 'content-note', dir: 'auto', text: hold.reason }),
    hold && el('p', { class: 'content-by', text: t('contentAnsweredBy', hold.by.name ?? t('noteSomeone'), when(hold.at)) }),
    answer && el('p', { class: 'content-by', text: t('contentAnsweredBy', answer.by.name ?? t('noteSomeone'), when(answer.at)) }),
    answer?.reasons.length ? el('ul', { class: 'content-reasons', 'aria-label': t('contentReasons') }, answer.reasons.map(reason => el('li', { dir: 'auto', text: reason }))) : null,
    answer && answer.answer !== 'accepted' && !answer.reasons.length && !answer.note && !answer.comments.length ? el('p', { class: 'note content-no-reason', text: t('contentNoReason') }) : null,
    answer?.note && el('p', { class: 'content-note', dir: 'auto', text: answer.note }),
    answer?.comments.length ? el('ol', { class: 'content-comment-list', 'aria-label': t('contentComments') }, answer.comments.map(comment => commentShown(comment, {
      channel: one.channels.find(channel => channel.name === comment.channel) ?? { name: comment.channel }, file: card.attachments.find(file => file.id === comment.attachment) }))) : null,
    el('p', { class: 'content-by', text: t('contentSubmittedBy', one.by.name ?? t('noteSomeone'), when(one.at), `\u2068${one.checkedBy}\u2069`) }));
}
/** The reason a submission is put on hold for, written on the card itself; Escape or Cancel leaves it as it was. */
function drawHold(card) {
  const close = () => { holding = null; redraw(); document.querySelector('.card-window [data-focus="content-hold"]')?.focus(); };
  const reason = Object.assign(el('textarea', { id: 'content-hold-reason', 'data-focus': 'content-hold-reason', dir: 'auto', rows: '2', maxlength: '1000', required: true, oninput: event => { holding.reason = event.target.value; },
    onkeydown: event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); } } }), { value: holding.reason });
  return el('form', { class: 'content-hold', onsubmit: async event => {
    event.preventDefault();
    if (saving) return;
    const asked = holding, refused = await change(card, 'PUT', '/hold', { reason: asked.reason }, 'contentHeld');
    if (refused) { notice(contentRefused(refused)); return; }
    // Drawn on hold, the card has let the form go already.
    if (!holding || holding === asked) { holding = null; if (held.opened === card.id) redraw(); document.querySelector('.card-window [data-focus="content-release"]')?.focus(); }
  } }, el('label', { for: 'content-hold-reason', text: t('contentHoldReason') }), reason,
  el('div', { class: 'row' }, el('button', { type: 'submit', class: 'card-back-button primary', 'data-focus': 'content-hold-send', disabled: saving, text: t('contentHold') }),
    el('button', { type: 'button', class: 'card-back-button', 'data-focus': 'content-hold-cancel', text: t('cancel'), onclick: close })));
}
/**
 * The open card's content section: the newest submission with what may be done with it, and the ones before it. Drawn on a
 * board with a reviewer, and on one that had: a board that never named one shows nothing of it.
 */
export function drawCardContent(card, live) {
  const content = held.board?.content;
  if (visitor || !content || !(content.reviewer || content.submitted) || card.mirrorOf) return null;
  if (kept.card !== card.id || kept.turn !== turn) { if (kept.card !== card.id) older = false; queueMicrotask(() => { if (held.opened === card.id && (kept.card !== card.id || kept.turn !== turn)) readCard(card.id); }); }
  const read = kept.card === card.id ? kept.read : null;
  const [newest, ...before] = read?.submissions ?? [];
  if (holding && (holding.card !== card.id || (read && !read.may.hold))) holding = null;
  if (read && !newest && (!read.may.submit || !live)) return null;
  const tool = (focus, text, onclick, primary = false) => el('button', { type: 'button', class: `card-back-button${primary ? ' primary' : ''}`, 'data-focus': focus, disabled: saving, text, onclick });
  const body = !read ? (kept.failed ? [el('p', { class: 'error', role: 'alert', text: t('loadFailed') }), tool('content-again', t('tryAgain'), () => { turn++; redraw(); })] : [el('p', { class: 'empty', text: '…' })]) : [
    !newest && el('p', { class: 'note', text: t('contentNothingYet', read.reviewer.name) }),
    newest && el('ol', { class: 'content-submissions' }, drawSubmission(card, newest, read.reviewer), older ? before.map(one => drawSubmission(card, one, read.reviewer)) : null),
    newest?.state === 'rejected' && el('p', { class: 'note', text: t(newest.allowed ? 'contentRejectedAllowed' : 'contentRejectedStill') }),
    newest?.answer && newest.changed && newest.state !== 'rejected' ? el('p', { class: 'note', text: t('contentChangedSince') }) : null,
    newest && !read.reviewer && el('p', { class: 'note', text: t('contentNoReviewerNow') }),
    el('div', { class: 'row' },
      live && read.may.submit && tool('content-submit', t(newest ? 'contentSubmitAgain' : 'contentSubmit'), () => openForm(card, newest), !newest || newest.state === 'changed'),
      live && read.may.takeBack && tool('content-back', t('contentTakeBack'), () => changeAndSay(card, 'DELETE', '', undefined, 'contentTakenBack')),
      live && read.may.hold && !holding && tool('content-hold', t('contentHold'), () => { holding = { card: card.id, reason: '' }; redraw(); document.getElementById('content-hold-reason')?.focus(); }),
      live && read.may.release && tool('content-release', t('contentRelease'), () => changeAndSay(card, 'DELETE', '/hold', undefined, 'contentReleased').then(() => document.querySelector('.card-window [data-focus="content-hold"]')?.focus()), true),
      read.may.allow && tool('content-allow', t('contentAllow'), () => changeAndSay(card, 'POST', '/allow', {}, 'contentAllowed')),
      before.length && !older ? tool('content-older', t('contentOlder', String(before.length)), () => { older = true; redraw(); }) : null),
    live && holding ? drawHold(card) : null];
  return el('section', { class: 'card-content card-section', 'aria-labelledby': 'card-content-title' },
    el('div', { class: 'card-section-head' }, el('span', { class: 'card-icon' }, icon('eye', 20)), el('h3', { id: 'card-content-title', text: t('contentSection') })),
    el('div', { class: 'card-section-body' }, body));
}

// ---------- submitting it ----------
/** What a person was writing for a card, kept while the page is open, so a form closed by mistake opens again as it was. */
const drafts = new Map();
const submittable = type => imageTypes.includes(type) || isVideo(type);
/**
 * The form that submits a card, in a window over it: each channel with its name, its text and the card's pictures and
 * videos in the order they are pressed, and who checked it. A card submitted before starts from what was submitted.
 */
function openForm(card, last) {
  const usable = card.attachments.filter(one => !one.url && submittable(one.type)), reviewer = held.board.content.reviewer;
  const draft = drafts.get(card.id) ?? { checkedBy: '', channels: last ? last.channels.map(one => ({ ...one })) : [{ name: '', text: '', attachments: [] }] };
  // A picture taken off the card since has no tile to unpick it by: it leaves what is being written too.
  for (const channel of draft.channels) channel.attachments = channel.attachments.filter(id => usable.some(file => file.id === id));
  drafts.set(card.id, draft);
  const back = document.activeElement?.dataset?.focus;
  const problem = el('p', { class: 'error', role: 'alert', id: 'content-form-error' }), list = el('div', { class: 'content-form-channels' });
  const send = el('button', { type: 'submit', class: 'primary', id: 'content-send', text: t('contentSubmit') });
  const checked = el('input', { type: 'text', id: 'content-checked-by', dir: 'auto', maxlength: '200', required: true, placeholder: t('contentCheckedByHint'), value: draft.checkedBy, oninput: event => { draft.checkedBy = event.target.value; } });
  /** The platform a channel is on, chosen or left out, with its logo beside it (#5837): never guessed from the channel's name. */
  const platformOf = (channel, at) => {
    const logo = el('span', { class: 'content-form-logo', 'aria-hidden': 'true' }), draw = () => logo.replaceChildren(platformLogo(channel.platform) ?? '');
    draw();
    return el('div', { class: 'content-form-platform' }, logo, el('select', { id: `content-platform-${at}`, onchange: event => { channel.platform = event.target.value || undefined; draw(); } },
      el('option', { value: '', text: t('contentPlatformNone') }), Object.entries(platforms).map(([key, word]) => el('option', { value: key, selected: key === channel.platform, text: t(word) }))));
  };
  const drawChannels = focus => {
    list.replaceChildren(...draft.channels.map((channel, at) => {
      const place = el('div', { class: 'content-form-media' });
      const drawMedia = pressed => {
        place.replaceChildren(...usable.map(file => {
          const number = channel.attachments.indexOf(file.id) + 1;
          return el('button', { type: 'button', class: 'content-pick', 'data-file': file.id, 'aria-pressed': String(number > 0), 'aria-label': number ? t('contentMediaPlace', file.name, String(number)) : file.name, title: file.name,
            onclick: () => { channel.attachments = number ? channel.attachments.filter(id => id !== file.id) : [...channel.attachments, file.id]; drawMedia(file.id); } },
          isVideo(file.type) ? el('video', { src: mediaSrc(file), preload: 'metadata', muted: true, tabindex: '-1', 'aria-hidden': 'true' }) : el('img', { src: `${mediaSrc(file)}?front`, alt: '', loading: 'lazy' }),
          number ? el('span', { class: 'content-pick-number', 'aria-hidden': 'true', text: String(number) }) : null);
        }));
        if (pressed) place.querySelector(`[data-file="${pressed}"]`)?.focus();
      };
      drawMedia();
      const title = t('contentChannelNumber', String(at + 1));
      return el('fieldset', { class: 'content-form-channel' }, el('legend', { text: title }),
        draft.channels.length > 1 && el('button', { type: 'button', class: 'content-remove', 'aria-label': t('contentRemoveChannel', String(at + 1)), title: t('contentRemoveChannel', String(at + 1)),
          onclick: () => { draft.channels.splice(at, 1); drawChannels(Math.max(0, at - 1)); } }, icon('close')),
        el('label', { for: `content-name-${at}`, text: t('contentChannel') }),
        el('input', { type: 'text', id: `content-name-${at}`, dir: 'auto', maxlength: '60', required: true, placeholder: t('contentChannelHint'), value: channel.name, oninput: event => { channel.name = event.target.value; } }),
        el('label', { for: `content-platform-${at}`, text: t('contentPlatform') }), platformOf(channel, at),
        el('label', { for: `content-text-${at}`, text: t('contentText') }),
        Object.assign(el('textarea', { id: `content-text-${at}`, dir: 'auto', rows: '6', required: true, oninput: event => { channel.text = event.target.value; } }), { value: channel.text }),
        el('p', { class: 'content-label', text: t(usable.length ? 'contentMedia' : 'contentMediaNone') }), usable.length ? place : null);
    }), draft.channels.length < 10 ? el('button', { type: 'button', class: 'content-add', id: 'content-add-channel', onclick: () => { draft.channels.push({ name: '', text: draft.channels[0]?.text ?? '', attachments: [...draft.channels[0]?.attachments ?? []] }); drawChannels(draft.channels.length - 1); } },
      icon('plus'), el('span', { text: t('contentAddChannel') })) : '');
    if (focus !== undefined) list.querySelector(`#content-name-${focus}`)?.focus();
  };
  const close = () => { box.close(); box.remove(); document.querySelector(`.card-window [data-focus="${back ?? 'content-submit'}"]`)?.focus(); };
  const written = el('div', { class: 'content-form-body' }, el('p', { class: 'note', text: t('contentFormSaid', reviewer.name) }), list, el('label', { for: 'content-checked-by', text: t('contentCheckedBy') }), checked);
  const box = el('dialog', { class: 'content-form', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'content-form-title' },
    el('form', { onsubmit: async event => {
      event.preventDefault();
      if (send.disabled) return;
      // What is written is what is sent: nothing of the form changes until the answer, so no later word is lost with it.
      const at = document.activeElement;
      problem.textContent = ''; send.disabled = true; send.textContent = t('contentSubmitting'); written.inert = true;
      const refused = await change(card, 'POST', '', { channels: draft.channels, checkedBy: draft.checkedBy }, 'contentSubmitted');
      send.disabled = false; send.textContent = t('contentSubmit'); written.inert = false;
      if (refused) { problem.textContent = contentRefused(refused); at?.focus(); return; }
      drafts.delete(card.id);
      close();
    } },
    el('div', { class: 'content-form-head' }, el('h2', { id: 'content-form-title', text: t('contentFormTitle') }), el('button', { type: 'button', class: 'content-close', 'aria-label': t('close'), onclick: () => close() }, icon('close'))),
    written,
    el('div', { class: 'content-form-foot' }, problem, el('button', { type: 'button', class: 'content-cancel', text: t('cancel'), onclick: () => close() }), send)));
  // Its keys are its own: none reaches the card's or the board's shortcuts, and Escape closes it alone.
  box.addEventListener('keydown', event => { event.stopPropagation(); });
  box.addEventListener('cancel', event => { event.preventDefault(); close(); });
  drawChannels();
  document.body.append(box);
  box.showModal();
  list.querySelector('input')?.focus();
}

// ---------- the reviewer, named by an Admin in the board menu ----------
const memberReads = readOrder();
/** The board's reasons for an answer in the menu's panel (#5838), one list for as long as the panel is open. */
let reasonsPanel = null;
/** Who may be chosen: the board's Admins and Members who are people of the Company; null until read. */
let choices = null, choosing = false;
async function readChoices() {
  try {
    const taken = await memberReads.take(() => api('GET', `boards/${boardId}/members`));
    if (taken) choices = taken.answer.members.filter(one => !one.agent && one.role !== 'observer' && one.companyRole !== 'guest');
  } catch { held.menuSaid = t('loadFailed'); }
  if (held.menuPanel === 'content') drawBoardMenu();
}
async function choose(person) {
  choosing = true;
  held.menuSaid = '';
  drawBoardMenu();
  let refused = null;
  const made = await write('PUT', `boards/${boardId}/content-reviewer`, { person: person || null }, { answered: error => { refused = error; return true; }, usable: answer => 'reviewer' in answer });
  if (made && held.board) held.board.content = { reviewer: made.reviewer, submitted: made.submitted, waiting: made.waiting, schedule: made.schedule };
  held.menuSaid = made ? t('contentReviewerSaved') : contentRefused(refused);
  choosing = false;
  turn++;
  drawHead();
  drawBoardMenu();
  document.getElementById('content-reviewer')?.focus();
}
function drawPanel(body) {
  body.append(el('p', { class: 'note', text: t('contentReviewerSaid') }));
  if (!choices) { body.append(el('p', { class: 'empty', text: '…' })); return; }
  const now = held.board.content.reviewer?.id ?? '';
  body.append(el('label', { for: 'content-reviewer', text: t('contentReviewer') }),
    el('select', { id: 'content-reviewer', disabled: choosing, onchange: event => choose(event.target.value) },
      el('option', { value: '', selected: !now, text: t('contentReviewerNone') }), choices.map(one => el('option', { value: one.id, selected: one.id === now, text: one.name }))),
    el('p', { class: 'note', text: t('contentReviewerChoices') }));
}
morePanels.push({
  name: 'content', title: 'contentReviewer', draw: drawPanel, open: readChoices,
  item: () => !isAdmin || closed || !held.board?.content ? null : el('button', { type: 'button', id: 'menu-content', text: t('contentReviewer'), onclick: () => showPanel('content') }),
});
morePanels.push({
  name: 'contentReasons', title: 'contentReasonsTitle', open: () => { reasonsPanel = reasonList(boardId); drawBoardMenu(); }, draw: body => { if (reasonsPanel) body.append(reasonsPanel); },
  item: () => { const reviewer = held.board?.content?.reviewer; return closed || !reviewer || (!isAdmin && reviewer.id !== myself) ? null : el('button', { type: 'button', id: 'menu-content-reasons', text: t('contentReasonsTitle'), onclick: () => showPanel('contentReasons') }); },
});

export const start = () => {
  let drawn = null;
  heads.push(() => {
    // A board read again may hold what changed the open card's content: it is read again with it.
    if (drawn && drawn !== held.board) turn++;
    drawn = held.board;
    drawButton();
  });
  /** A change anyone made that may be about a card's content (changes.js): the count and the open card follow it. */
  held.contentChanged = entry => {
    if (!held.board?.content) return;
    if (entry.kind.startsWith('card.content_')) held.board.content.submitted = true;
    if (!held.board.content.reviewer && !held.board.content.submitted) return;
    focusChanged();
    if (held.board.content.reviewer?.id === myself) readCount();
    if (entry.card && entry.card === held.opened) { turn++; redraw(); }
  };
};
