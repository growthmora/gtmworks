import { readOrder } from './read-order.js';
import { api, cutShort, el, notice, say, t, visitor } from './shared.js';
import { boardId, write } from './board.js';
import { closed, drawBoardMenu, drawHead, heads, morePanels, showPanel } from './board-menu.js';
import { myself, redraw } from './card.js';
import { answerWords, commentShown, contentRefused, reviewersOf, unsentCount } from './content-parts.js';
import { channelShown, drawChannels, writeChannel, writingChannel } from './content-channels.js';
import { unsentCards, unsentNote } from './sent-marks.js';
import { focusChanged } from './focus-view.js';
import { when } from './activity-words.js';
import { icon } from './plan-icons.js';
import { reasonList } from './reason-list.js';
import { hold } from './settled.js';
import { held } from './state.js';
import { isAdmin } from './who.js';

/** When this area starts: its button stands in the board's head after the views' switcher, and its panel in the board menu (../../areas.mjs pageAreas). */
export const starts = { when: 'after-menu', after: ['views'] };

// A Plan card's finished content and its board's reviewer (#5555), on the board: "Review content" with how many pieces
// wait, for the reviewer alone; the open card's section, where the team writes each channel (#5840, content-channels.js), submits them, takes them back, puts it on hold (#5556) and reads the answers;
// and the board menu's panels where an Admin names the reviewer, and where an Admin or the reviewer changes the reasons
// for an answer (#5838). The reviewer answers on a page of its own (content-feed.js).

// ---------- "Review content", in the board's head ----------
const button = el('a', { class: 'content-button', id: 'review-content', href: `b/${boardId}/content` });
function drawButton() {
  const content = held.board?.content;
  if (content?.reviewer?.id !== myself) { button.remove(); return; }
  // The number is of the last read alone: one that failed shows none rather than an old one.
  const known = content.waiting !== null, unsent = unsentCards(), notSent = unsent ? unsentCount(unsent) : '';
  button.setAttribute('aria-label', [known ? t('contentReviewCount', String(content.waiting)) : t('contentReview'), notSent].filter(Boolean).join(', '));
  button.replaceChildren(icon('eye'), el('span', { class: 'content-button-words', text: t('contentReview') }), known ? el('span', { class: 'count-pill', text: String(content.waiting) }) : '', ...notSent ? [el('span', { class: 'content-unsent-count', text: notSent }), el('span', { class: 'count-pill content-unsent-pill', text: String(unsent) })] : []);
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
let kept = { card: null, turn: -1, read: null, failed: false }, turn = 0, saving = false;
/** The older version open in place of the present content (#5840), by its number, or null; it closes with the card. */
let shown = null;
/** The hold being written for a card (#5556): its card and the reason typed, kept while the card is drawn again. */
let holding = null;
/** Who checked the piece, being written to submit it: its card, the words and what the store refused, kept as `holding` is. */
let submitting = null;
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
/** What a version is now: its number, who submitted and checked it, and its answer with its reasons, its note and its comments as written. */
function drawSubmission(card, one, reviewer) {
  const answer = one.answer, hold = one.hold;
  return el('div', { class: 'content-submission', 'data-version': String(one.version) },
    el('div', { class: 'content-submission-head' }, el('span', { class: 'content-version', text: t('contentVersion', String(one.version)) }), stateSaid(one, reviewer)),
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
/** The row that picks the version (#5840): the present content first, then each earlier version whole, the newest first. */
function drawVersions(read, past) {
  const pick = version => { shown = version; redraw(); };
  const one = (version, text) => el('button', { type: 'button', class: 'content-pick', 'data-focus': `content-version-${version ?? 'now'}`, 'aria-pressed': String(shown === version), text, onclick: () => pick(version) });
  return el('div', { class: 'content-versions', role: 'group', 'aria-label': t('contentVersions') }, one(null, read.edited ? t('contentVersionDraft') : t('contentVersion', String(read.submissions[0].version))),
    past.map(each => one(each.version, t('contentVersion', String(each.version)))));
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
/** Who checked the piece, asked on the card itself as it is submitted: what is sent is the section, refused if it is not what this page shows. */
function drawSubmit(card, read) {
  const close = () => { submitting = null; redraw(); document.querySelector('.card-window [data-focus="content-submit"]')?.focus(); };
  const checked = el('input', { type: 'text', id: 'content-checked-by', 'data-focus': 'content-checked-by', dir: 'auto', maxlength: '200', required: true, placeholder: t('contentCheckedByHint'), value: submitting.checkedBy, oninput: event => { submitting.checkedBy = event.target.value; },
    onkeydown: event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); } } });
  return el('form', { class: 'content-submit', onsubmit: async event => {
    event.preventDefault();
    if (saving) return;
    const asked = submitting;
    asked.problem = '';
    // Words still in an editor are not in the piece: it would be answered without them.
    if (writingChannel(card.id)) { asked.problem = t('contentFinishWriting'); redraw(); return; }
    const refused = await change(card, 'POST', '', { opened: read.channels, checkedBy: asked.checkedBy }, 'contentSubmitted');
    if (refused) asked.problem = contentRefused(refused);
    else if (submitting === asked) submitting = null;
    if (held.opened === card.id) redraw();
    document.querySelector(`.card-window [data-focus="${refused ? 'content-checked-by' : 'content-back'}"]`)?.focus();
  } }, el('p', { class: 'note', text: t('contentFormSaid', read.reviewer.name) }), el('label', { for: 'content-checked-by', text: t('contentCheckedBy') }), checked,
  el('p', { class: 'error', role: 'alert', text: submitting.problem }),
  el('div', { class: 'row' }, el('button', { type: 'submit', class: 'card-back-button primary', 'data-focus': 'content-send', disabled: saving, text: t(saving ? 'contentSubmitting' : 'contentSubmit') }),
    el('button', { type: 'button', class: 'card-back-button', 'data-focus': 'content-send-cancel', text: t('cancel'), onclick: close })));
}
/** Whether the card shows its content here: on a board with a reviewer, and on one that had; a board that never named one shows nothing of it. */
const shows = card => { const content = held.board?.content; return !visitor && Boolean(content && (content.reviewer || content.submitted)) && !card.mirrorOf; };
const none = new Set();
/** The card's files that its section or a version of it holds (#5840), which Attachments leaves to it (attachments.js). */
held.contentFiles = card => {
  if (!shows(card)) return none;
  const read = kept.card === card.id ? kept.read : null;
  return new Set(read ? [read, ...read.submissions].flatMap(one => one.channels.flatMap(channel => channel.attachments)) : card.contentFiles ?? []);
};
/**
 * The open card's content section: the row of its versions, and the present content with what may be done with it, or the
 * older version that was picked, whole, with the answer it got.
 */
export function drawCardContent(card, live) {
  if (!shows(card)) return null;
  if (kept.card !== card.id || kept.turn !== turn) { if (kept.card !== card.id) shown = null; queueMicrotask(() => { if (held.opened === card.id && (kept.card !== card.id || kept.turn !== turn)) readCard(card.id); }); }
  const read = kept.card === card.id ? kept.read : null;
  const newest = read?.submissions[0], channels = read?.channels ?? [], write = Boolean(live && read?.may.write), writing = write && writingChannel(card.id), firstWritten = writing && !channels.length;
  // What the present content does not say is a version of its own to open: with nothing changed since, the newest is the present.
  const past = read ? read.edited ? read.submissions : read.submissions.slice(1) : [];
  if (read && shown !== null && !past.some(one => one.version === shown)) shown = null;
  if (holding && (holding.card !== card.id || (read && !read.may.hold))) holding = null;
  if (submitting && (submitting.card !== card.id || (read && !read.may.submit))) submitting = null;
  if (read && !newest && !channels.length && (!read.may.submit || !live)) return null;
  const tool = (focus, text, onclick, primary = false) => el('button', { type: 'button', class: `card-back-button${primary ? ' primary' : ''}`, 'data-focus': focus, disabled: saving, text, onclick });
  const old = past.find(one => one.version === shown), begun = Boolean(newest || channels.length || writing);
  const submit = () => {
    if (!channels.length) { writeChannel(card.id); return; }
    submitting = { card: card.id, checkedBy: '', problem: '' }; holding = null; redraw(); document.getElementById('content-checked-by')?.focus();
  };
  const body = !read ? (kept.failed ? [el('p', { class: 'error', role: 'alert', text: t('loadFailed') }), tool('content-again', t('tryAgain'), () => { turn++; redraw(); })] : [el('p', { class: 'empty', text: '…' })]) : [
    past.length ? drawVersions(read, past) : null,
    ...old ? [drawSubmission(card, old, read.reviewer), el('ul', { class: 'content-channels', 'aria-label': t('contentChannels') }, old.channels.map((channel, at) => el('li', { class: 'content-channel', 'data-channel': channel.name }, channelShown(card, channel, `v${old.version}-${at}`))))] : [
      !newest && !channels.length && !writing && el('p', { class: 'note', text: t('contentNothingYet', read.reviewer.name) }),
      newest && drawSubmission(card, newest, read.reviewer),
      unsentNote(card, held.board.lists.find(list => list.cards.some(one => one.id === card.id))),
      newest?.state === 'rejected' && el('p', { class: 'note', text: t(newest.allowed ? 'contentRejectedAllowed' : 'contentRejectedStill') }),
      newest?.answer && newest.changed && newest.state !== 'rejected' ? el('p', { class: 'note', text: t('contentChangedSince') }) : null,
      newest && !read.reviewer && el('p', { class: 'note', text: t('contentNoReviewerNow') }),
      drawChannels(card, channels, { may: write, saving, save: change }),
      live && submitting ? drawSubmit(card, read) : null,
      live && holding ? drawHold(card) : null,
      el('div', { class: 'row' },
        live && read.may.submit && !submitting && !firstWritten && tool('content-submit', t(newest ? 'contentSubmitAgain' : 'contentSubmit'), submit, !newest || newest.state === 'changed' || read.edited),
        write && begun && channels.length < 10 && !firstWritten && tool('content-add-channel', t('contentAddChannel'), () => writeChannel(card.id)),
        live && read.may.takeBack && tool('content-back', t('contentTakeBack'), () => changeAndSay(card, 'DELETE', '', undefined, 'contentTakenBack')),
        live && read.may.hold && !holding && tool('content-hold', t('contentHold'), () => { holding = { card: card.id, reason: '' }; submitting = null; redraw(); document.getElementById('content-hold-reason')?.focus(); }),
        live && read.may.release && tool('content-release', t('contentRelease'), () => changeAndSay(card, 'DELETE', '/hold', undefined, 'contentReleased').then(() => document.querySelector('.card-window [data-focus="content-hold"]')?.focus()), true),
        read.may.allow && tool('content-allow', t('contentAllow'), () => changeAndSay(card, 'POST', '/allow', {}, 'contentAllowed')))]];
  return el('section', { class: 'card-content card-section', 'aria-labelledby': 'card-content-title' },
    el('div', { class: 'card-section-head' }, el('span', { class: 'card-icon' }, icon('eye', 20)), el('h3', { id: 'card-content-title', text: t(begun ? 'contentSectionTitle' : 'contentSection') })),
    el('div', { class: 'card-section-body' }, body));
}

// ---------- the reviewer, named by an Admin in the board menu ----------
const memberReads = readOrder();
/** The board's reasons for an answer in the menu's panel (#5838), one list for as long as the panel is open. */
let reasonsPanel = null;
/** Who may be chosen: the board's Admins and Members who are people of the Company; null until read. */
let choices = null, choosing = false;
/** Who is picked in the panel and not yet saved, kept over its redraws: a closed select changes with each arrow press (#5887); null while nobody is. @type {string|null} */
let picked = null;
/** The reviewer the panel was last drawn with: one named elsewhere meanwhile draws it again, and no other change does, so a select held open stays open. */
let drawnWith = '';
const named = () => held.board?.content?.reviewer?.id ?? '';
async function readChoices() {
  try {
    const taken = await memberReads.take(() => api('GET', `boards/${boardId}/members`));
    if (taken) choices = reviewersOf(taken.answer.members);
  } catch { held.menuSaid = t('loadFailed'); }
  if (held.menuPanel === 'content') drawBoardMenu();
}
/** The board's reviewer named, or none: what it says now is the board's, here and on its head; answers the refusal, or null once it is saved. @param {string|null} person */
export async function nameReviewer(person) {
  let refused = null;
  const made = await write('PUT', `boards/${boardId}/content-reviewer`, { person }, { answered: error => { refused = error; return true; }, usable: answer => 'reviewer' in answer });
  if (made && held.board) held.board.content = { reviewer: made.reviewer, submitted: made.submitted, waiting: made.waiting, schedule: made.schedule };
  turn++;
  drawHead();
  return made ? null : refused ?? {};
}
async function choose(person) {
  choosing = true;
  held.menuSaid = '';
  drawBoardMenu();
  const refused = await nameReviewer(person || null);
  held.menuSaid = refused ? contentRefused(refused) : t('contentReviewerSaved');
  if (!refused) picked = null;
  choosing = false;
  drawBoardMenu();
  document.getElementById('content-reviewer')?.focus();
}
function drawPanel(body) {
  body.append(el('p', { class: 'note', text: t('contentReviewerSaid') }));
  if (!choices) { body.append(el('p', { class: 'empty', text: '…' })); return; }
  drawnWith = named();
  if (picked === drawnWith) picked = null;
  const shown = picked ?? drawnWith;
  const select = el('select', { id: 'content-reviewer', disabled: choosing, onchange: () => { picked = select.value === named() ? null : select.value; save.disabled = picked === null; } },
    el('option', { value: '', selected: !shown, text: t('contentReviewerNone') }), choices.map(one => el('option', { value: one.id, selected: one.id === shown, text: one.name })));
  const save = el('button', { type: 'button', class: 'primary', id: 'save-content-reviewer', disabled: choosing || select.value === named(), text: t('save'), onclick: () => choose(select.value) });
  body.append(el('label', { for: 'content-reviewer', text: t('contentReviewer') }), el('div', { class: 'row' }, select, save),
    el('p', { class: 'note', text: t('contentReviewerChoices') }));
}
morePanels.push({
  name: 'content', title: 'contentReviewer', draw: drawPanel, open: () => { picked = null; readChoices(); }, live: () => !choosing && drawnWith !== named(),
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
  held.enteringDrawn = () => { drawButton(); if (held.opened) redraw(); };
  /** A change anyone made that may be about a card's content (changes.js): the count and the open card follow it. */
  held.contentChanged = entry => {
    if (!held.board?.content) return;
    if (/^card\.content_(?!unsent)/.test(entry.kind)) held.board.content.submitted = true;
    if (!held.board.content.reviewer && !held.board.content.submitted) return;
    focusChanged();
    if (held.board.content.reviewer?.id === myself) readCount();
    if (entry.card && entry.card === held.opened) { turn++; redraw(); }
  };
};
