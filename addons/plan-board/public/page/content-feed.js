import { readOrder } from './read-order.js';
import { api, cutShort, el, say, t, readLimit } from './shared.js';
import { commentsBefore, commentsOf, unsentComments } from './content-comments.js';
import { answerWords, channelNamed, contentRefused, isolated, isVideo, mediaSrc, unsentCount, unsentWhy } from './content-parts.js';
import { when } from './activity-words.js';
import { keepWords, keptUnder, keptWords } from './kept-words.js';
import { micFor, recordingIn, writingIn } from './dictation.js';
import { icon } from './plan-icons.js';
import { reading, region } from './settled.js';
import { openInNewTabs } from './card-tab.js';
import { reasonList } from './reason-list.js';

// The reviewer's feed (#5555), a page of its own at /b/<board>/content: the pieces of finished content that wait for them,
// one at a time, the oldest first (../../store/content.mjs waitingContent). A piece is what its audience will see and
// nothing else: each channel's text, its pictures as a carousel, its video in a player. Accept is off until every picture
// and video of it has loaded. The next piece comes only once the answer is saved; until then the note and the reasons are
// kept in this browser (kept-words.js), so a failed save or a reload loses nothing; so are the comments on exact parts of
// the piece (content-comments.js, #5839), which are sent with the answer. The reasons are the board's own (#5838), which
// the reviewer changes here too (reason-list.js). The note takes dictation (dictation.js,
// #5809), and no answer is sent while it records or its words are being written. Opened from the notification of one piece
// (`?piece=<submission>`), that piece is first while it waits.
/** @typedef {{id:string,name:string,type:string,file:string}} Media */
/** @typedef {{id:string,version:number,card:string,by:string|null,at:string,due:string|null,checkedBy:string,before:{version:number,comments:any[]}|null,channels:{name:string,platform?:string,text:string,attachments:Media[]}[]}} Piece */
const main = document.getElementById('content-feed');
const boardId = main.dataset.board, boardName = main.dataset.name;
region('content-feed', () => main);
openInNewTabs(target => /^c\/(.+)$/.exec(target.closest?.('a')?.getAttribute('href') ?? '')?.[1]);

/** The pieces that wait, as last read; the first is the one shown. @type {Piece[]} */
let waiting = [];
/** The board's reasons for an answer, as last read (#5838). @type {{id:string,words:string}[]} */
let reasons = [];
/** The cards of the board that stand in a list whose rule sends to review and were not sent, each with why (#5841). @type {{card:string,name:string|null,why:string,about?:any}[]} */
let notSent = [];
/** How many they are, which opens to each card and why; null with none. */
const notSentBox = () => notSent.length ? el('details', { class: 'content-not-sent', id: 'content-not-sent' }, el('summary', {}, el('span', { text: unsentCount(notSent.length) })), el('p', { text: t('contentUnsentSaid') }),
  el('ul', {}, notSent.map(one => el('li', { 'data-card': one.card }, el('a', { href: `c/${one.card}`, text: one.name === null ? t('mirrorHidden') : isolated(one.name) }), el('span', { text: unsentWhy(one) }))))) : null;
const asked = new URLSearchParams(location.search).get('piece');
/** What waits, as read: the oldest first, the piece the address names before them all. @param {Piece[]} pieces */
const askedFirst = pieces => [...pieces.filter(piece => piece.id === asked), ...pieces.filter(piece => piece.id !== asked)];
const reads = readOrder();
const backToBoard = () => el('a', { class: 'content-back', href: `b/${boardId}` }, icon('chevLeft'), el('span', { text: t('contentBackToBoard', `\u2068${boardName}\u2069`) }));
/** A page with nothing to answer on it: why, and the way back to the board. */
const nothing = (id, title, said, ...more) => {
  main.replaceChildren(el('div', { class: 'content-nothing', id }, el('h1', { tabindex: '-1', text: title }), said && el('p', { text: said }), ...more, backToBoard()));
  main.querySelector('h1').focus();
};
/** What a read or an answer refused for good says: not the reviewer (any more), or the board gone. @param {any} error @returns {boolean} whether it was one */
const ended = error => {
  if (error?.reason === 'contentReviewerOnly' || error?.reason === 'readOnly' || error?.status === 404) { nothing('content-not-reviewer', t('contentNotReviewer'), t('contentNotReviewerSaid')); return true; }
  return false;
};
const read = () => reading('content-feed', async () => {
  try {
    const taken = await reads.take(() => api('GET', `boards/${boardId}/content`));
    if (!taken) return;
    ({ reasons, unsent: notSent } = taken.answer);
    waiting = askedFirst(taken.answer.waiting);
    draw();
  } catch (error) {
    if (!ended(error)) nothing('content-load-failed', t('contentReview'), t('loadFailed'), el('button', { type: 'button', text: t('tryAgain'), onclick: () => read() }));
  }
});

/** The pictures and videos of one channel in their order: one at a time, sideways, with where it is among them. @param {Media[]} media @param {(media:Media)=>HTMLElement} drawOne */
function carousel(media, drawOne) {
  const track = el('div', { class: 'content-track', tabindex: media.length > 1 ? '0' : null, role: 'group', 'aria-label': t('contentPictures') }, media.map(one => el('div', { class: 'content-slide' }, drawOne(one))));
  if (media.length < 2) return { element: el('div', { class: 'content-carousel' }, track), pause: () => pauseIn(track), go: () => {} };
  let at = 0, going = false;
  const place = el('span', { class: 'content-place', role: 'status' });
  const step = (by, word, ic) => el('button', { type: 'button', class: `content-step ${by < 0 ? 'previous' : 'next'}`, 'aria-label': t(word), title: t(word), onclick: () => go(at + by) }, icon(ic));
  const previous = step(-1, 'contentPrevious', 'chevLeft'), next = step(1, 'contentNext', 'chevRight');
  const shown = () => { place.textContent = t('contentPlace', String(at + 1), String(media.length)); previous.disabled = at === 0; next.disabled = at === media.length - 1; };
  const slide = behavior => track.scrollTo({ left: at * track.clientWidth, behavior });
  const go = to => { at = Math.max(0, Math.min(media.length - 1, to)); going = true; slide(matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'); pauseIn(track); shown(); };
  // Moved by a finger: the place follows what is in view once it stops. A step stopped half-way (a second step, the
  // other channel opened) is finished instead, so where it stopped is never taken for the place.
  track.addEventListener('scrollend', () => {
    if (!track.clientWidth) return;
    const now = Math.round(track.scrollLeft / track.clientWidth);
    if (now === at) going = false;
    else if (going) slide('instant');
    else { at = now; pauseIn(track); shown(); }
  });
  for (const moved of ['pointerdown', 'touchstart', 'wheel']) track.addEventListener(moved, () => { going = false; }, { passive: true });
  // Shown again, or the phone turned: the same picture stays in view.
  new ResizeObserver(() => { if (track.clientWidth) slide('instant'); }).observe(track);
  track.addEventListener('keydown', event => { if (event.target !== track) return; if (event.key === 'ArrowRight') { event.preventDefault(); go(at + 1); } else if (event.key === 'ArrowLeft') { event.preventDefault(); go(at - 1); } });
  shown();
  return { element: el('div', { class: 'content-carousel' }, track, el('div', { class: 'content-steps' }, previous, place, next)), pause: () => pauseIn(track), go };
}
const pauseIn = box => { for (const video of box.querySelectorAll('video')) video.pause(); };

/** With no piece left, the comments never sent of a piece of this board that stopped waiting while they were written (#5839); null without any. */
function leftOver() {
  const left = keptUnder('content:').filter(([, words]) => words.board === boardId), said = left.flatMap(([, words]) => [...words.unsent ?? [], ...words.comments ?? []]);
  const box = said.length ? unsentComments(said, () => {
    for (const [place, words] of left) keepWords(place, words.text || words.reasons?.length ? { ...words, comments: [], unsent: [] } : null);
    box.remove(); main.querySelector('h1').focus();
  }) : null;
  return box;
}
/** The first piece that waits drawn, or that none is left. */
function draw() {
  const piece = waiting[0];
  if (!piece) { nothing('content-none-left', t('contentNoneLeft'), t('contentNoneLeftSaid'), leftOver(), notSentBox()); return; }
  // Kept by its card, not by the version: what was written is still there for the version that takes this one's place, whenever it comes.
  const place = `content:${piece.card}`, kept = keptWords(place);
  /** The reasons chosen, each with the words it was chosen by; one that left the list or was renamed since is said, never sent. @type {Map<string,string>} */
  const chosen = new Map((kept?.reasons ?? []).map(one => typeof one === 'string' ? [one, reasons.find(reason => reason.id === one)?.words ?? one] : [one.id, one.words]));
  // What was written on an earlier version stays to be read and copied: its parts may not be in this one.
  const sameVersion = kept?.submission === piece.id;
  let unsent = [...kept?.unsent ?? [], ...sameVersion ? [] : kept?.comments ?? []];
  let saving = false, failed = null;

  // Each picture and video, by where it is: loading, loaded or failed.
  const states = new Map(), stateSaid = el('p', { class: 'content-media-state', id: 'content-media-state', role: 'status' });
  const follow = () => {
    const missing = piece.channels.filter((_, at) => [...states].some(([key, state]) => key.startsWith(`${at}:`) && state === 'failed')).map(channel => `\u2068${channel.name}\u2069`);
    const loading = [...states.values()].includes('loading');
    stateSaid.textContent = missing.length ? t('contentMediaMissing', missing.join(', ')) : loading ? t('contentMediaLoading') : '';
    // An answer waits for the words being spoken, so none is saved without them.
    const busy = saving || dictating();
    accept.disabled = busy || loading || missing.length > 0;
    for (const one of [request, reject, again]) one.disabled = busy;
    // The words are the ones being sent: none is changed until they are saved or refused.
    for (const one of [mic.querySelector('button'), editReasons, ...reasonBoxes.children]) one.disabled = saving;
    note.readOnly = saving;
    comments.lock(saving);
  };
  const drawMedia = (channel, media) => {
    const key = `${channel}:${media.id}`;
    const box = el('figure', { class: 'content-media' });
    const load = tries => {
      states.set(key, 'loading');
      const settle = state => { if (!box.contains(shown)) return; states.set(key, state); if (state === 'failed') fail(tries); follow(); };
      const src = `${mediaSrc(media)}${tries ? `${isVideo(media.type) ? '&' : '?'}again=${tries}` : ''}`;
      const shown = isVideo(media.type)
        ? el('video', { controls: true, playsinline: true, preload: 'metadata', 'aria-label': media.name, onloadedmetadata: event => settle(event.target.videoWidth ? 'loaded' : 'failed'), onerror: () => settle('failed') })
        : el('img', { alt: media.name, onload: () => settle('loaded'), onerror: () => settle('failed') });
      box.replaceChildren(...comments.mediaPart(channel, media, shown));
      shown.src = src;
    };
    const fail = tries => box.replaceChildren(el('div', { class: 'content-media-failed', role: 'alert' }, el('p', { text: t('contentPictureFailed', `\u2068${media.name}\u2069`) }),
      el('button', { type: 'button', text: t('tryAgain'), onclick: () => { load(tries + 1); follow(); } })));
    load(0);
    return box;
  };

  // The channels, each a tab that says whether it was opened. Every one's pictures load at once, so Accept waits for all.
  const comments = commentsOf(piece, { kept: sameVersion ? kept?.comments ?? [] : [], changed: () => written(), follow: () => follow(),
    show: (channel, attachment) => { show(channel); const at = piece.channels[channel].attachments.findIndex(one => one.id === attachment); if (at >= 0) several[channel].go(at); } });
  const opened = new Set(), several = piece.channels.map((channel, at) => {
    const media = channel.attachments.length ? carousel(channel.attachments, one => drawMedia(at, one)) : null;
    const mark = el('span', { class: 'content-tab-mark' });
    const tab = el('button', { type: 'button', class: 'content-tab', role: 'tab', id: `content-tab-${at}`, 'aria-controls': `content-channel-${at}`, onclick: () => show(at) }, channelNamed(channel), mark);
    const panel = el('article', { class: 'content-post', role: 'tabpanel', id: `content-channel-${at}`, 'aria-labelledby': `content-tab-${at}`, tabindex: '0' }, ...comments.textPart(at), media?.element, media && comments.mediaSlot(at));
    return { tab, panel, mark, pause: () => media?.pause(), go: to => media?.go(to) };
  });
  const show = (now, focus = false) => {
    opened.add(now);
    several.forEach(({ tab, panel, mark, pause }, at) => {
      if (at !== now) pause();
      tab.setAttribute('aria-selected', String(at === now)); tab.tabIndex = at === now ? 0 : -1; tab.dataset.opened = String(opened.has(at)); panel.hidden = at !== now;
      mark.replaceChildren(el('span', { 'aria-hidden': 'true', text: opened.has(at) ? '✓' : '•' }), el('span', { class: 'visually-hidden', text: ` ${t(opened.has(at) ? 'contentOpened' : 'contentNotOpened')}` }));
    });
    if (focus) several[now].tab.focus();
  };
  const tabs = el('div', { class: 'content-tabs', role: 'tablist', 'aria-label': t('contentChannels'), onkeydown: event => {
    const at = several.findIndex(one => one.tab === document.activeElement), to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: several.length - 1 }[event.key];
    if (at < 0 || to === undefined) return;
    event.preventDefault();
    show((to + several.length) % several.length, true);
  } }, several.map(one => one.tab));

  // The reviewer's words: the ready-made reasons and a note, kept as they are written.
  const keep = () => {
    const said = comments.toRead();
    keepWords(place, note.value || chosen.size || said.length || unsent.length ? { text: note.value, reasons: [...chosen].map(([id, words]) => ({ id, words })), comments: said, submission: piece.id, unsent, board: boardId } : null);
  };
  const written = () => { problem.textContent = ''; again.hidden = true; failed = null; keep(); };
  const note = Object.assign(el('textarea', { id: 'content-note', dir: 'auto', rows: '3', placeholder: t('contentNoteHint'), oninput: written }), { value: kept?.text ?? '' });
  const dictating = () => recordingIn(note) || writingIn(note) || comments.dictating();
  const mic = micFor(note, 'card', () => follow());
  const reasonBoxes = el('div', { class: 'content-reason-list', role: 'group', 'aria-labelledby': 'content-reasons-title', 'aria-describedby': 'content-optional' });
  const reasonWords = el('div', { class: 'content-reason-words-box' }, el('h2', { id: 'content-reasons-title', text: t('contentReasons') }), el('p', { class: 'content-optional', id: 'content-optional', text: t('contentOptional') }), reasonBoxes);
  const editReasons = el('button', { type: 'button', class: 'content-reasons-edit', id: 'content-reasons-edit', text: t('contentReasonsEdit'), onclick: () => openReasons() });
  /** The board's reasons drawn, none when its list is empty; a chosen one no longer there as it was chosen is let go. @returns {string[]} the words of those let go */
  function drawReasons() {
    const gone = [...chosen].filter(([id, words]) => !reasons.some(one => one.id === id && one.words === words));
    for (const [id] of gone) chosen.delete(id);
    reasonWords.hidden = !reasons.length;
    reasonBoxes.replaceChildren(...reasons.map(({ id, words }) => el('button', { type: 'button', class: 'content-reason', dir: 'auto', 'data-reason': id, 'aria-pressed': String(chosen.has(id)), text: words, onclick: event => {
      if (!chosen.delete(id)) chosen.set(id, words);
      event.currentTarget.setAttribute('aria-pressed', String(chosen.has(id)));
      written();
    } })));
    return gone.map(([, words]) => t('contentReasonGone', isolated(words)));
  }
  /** The board's list changed from here (#5838), in a window over the piece: what is chosen follows a reason the reviewer renames themself. */
  function openReasons() {
    const close = () => { box.close(); box.remove(); editReasons.focus(); };
    const box = el('dialog', { class: 'content-form content-reasons-window', 'aria-modal': 'true', 'aria-labelledby': 'content-reasons-window-title' },
      el('div', { class: 'content-form-head' }, el('h2', { id: 'content-reasons-window-title', text: t('contentReasonsTitle') }), el('button', { type: 'button', class: 'content-close', 'aria-label': t('close'), onclick: close }, icon('close'))),
      el('div', { class: 'content-form-body' }, reasonList(boardId, { reasons, changed: (now, own) => {
        reasons = now;
        const kept = now.find(one => one.id === own);
        if (chosen.has(own)) { if (kept) chosen.set(own, kept.words); else chosen.delete(own); }
        const gone = drawReasons();
        keep();
        if (gone.length) problem.textContent = gone.join(' ');
      } })));
    box.addEventListener('cancel', event => { event.preventDefault(); close(); });
    main.append(box);
    box.showModal();
    box.querySelector('#content-reason-new')?.focus();
  }
  const problem = el('p', { class: 'content-problem', role: 'alert', id: 'content-problem' });
  const again = el('button', { type: 'button', id: 'content-again', hidden: true, text: t('tryAgain'), onclick: () => failed && answer(failed) });

  /** The answer saved, and the next piece once it is; not saved, everything stays as it was written. */
  async function answer(given) {
    if (saving || dictating()) return;
    saving = true; problem.textContent = ''; again.hidden = true; main.dataset.saving = given; follow();
    say(t('contentSaving'));
    try {
      const saved = await api('POST', `content/${piece.id}/answer`, { answer: given, note: note.value.trim() ? note.value : null, reasons: given === 'accepted' ? [] : [...chosen].map(([id, words]) => ({ id, words })), comments: comments.written() }, false, {}, readLimit);
      reads.fence();
      keepWords(place, null);
      delete main.dataset.saving;
      if (cutShort(saved)) { await read(); return; }
      ({ reasons } = saved);
      waiting = askedFirst(saved.waiting);
      draw();
      say(t('contentAnswerSaved', t(answerWords[given])));
    } catch (error) {
      saving = false; delete main.dataset.saving; follow();
      if (ended(error)) return;
      if (error?.reason === 'contentChanged') { changed(); return; }
      // The board's list changed meanwhile (#5838): what is on it now is offered, everything written stays, and the reviewer looks once more before answering.
      if (error?.reason === 'contentReasonsChanged' && Array.isArray(error.answered?.reasons)) {
        reasons = error.answered.reasons;
        const gone = drawReasons();
        keep(); follow();
        problem.textContent = t('contentReasonsChangedAnswer', gone.join(' '));
        return;
      }
      failed = given;
      const refused = error?.status && error.status < 500 && error.reason?.startsWith('content');
      problem.textContent = refused ? contentRefused(error) : t('contentNotSaved');
      again.hidden = refused;
      if (!refused) again.focus();
    }
  }
  /** The piece changed since it was opened: nothing more is answered here, and what waits now is one press away. The words stay kept for the card. */
  function changed() {
    const go = el('button', { type: 'button', class: 'primary', id: 'content-see-now', text: t('contentSeeNow'), onclick: async () => {
      go.disabled = true;
      try {
        const taken = await reading('content-feed', () => reads.take(() => api('GET', `boards/${boardId}/content`)));
        if (!taken) return;
        ({ reasons, unsent: notSent } = taken.answer);
        waiting = askedFirst(taken.answer.waiting);
        draw();
      } catch (error) { go.disabled = false; if (!ended(error)) problem.textContent = t('loadFailed'); }
    } });
    const said = [...unsent, ...comments.toRead()];
    comments.lock(true);
    answerBox.replaceChildren(el('div', { class: 'content-changed', id: 'content-changed' }, el('p', { role: 'alert', text: t('contentChanged') }), problem, go, said.length ? unsentComments(said) : null));
    go.focus();
  }

  const accept = el('button', { type: 'button', class: 'primary', id: 'content-accept', 'aria-describedby': 'content-media-state', text: t('contentAccept'), onclick: () => answer('accepted') });
  const request = el('button', { type: 'button', id: 'content-request', text: t('contentRequestChanges'), onclick: () => answer('changes') });
  const reject = el('button', { type: 'button', id: 'content-reject', text: t('contentReject'), onclick: () => answer('rejected') });
  const unsentBox = unsent.length ? unsentComments(unsent, () => { unsent = []; keep(); unsentBox.remove(); heading.focus({ preventScroll: true }); }) : null;
  const answerBox = el('section', { class: 'content-answer', id: 'content-answer', 'aria-label': t('contentAnswer') },
    el('div', { class: 'content-words' }, unsentBox, comments.element, commentsBefore(piece.before), reasonWords, editReasons,
      el('div', { class: 'content-note-box dictating-box' }, el('div', { class: 'content-note-head' }, el('label', { for: 'content-note', text: t('contentNote') }), mic), note)),
    el('div', { class: 'content-bar' }, stateSaid, el('div', { class: 'content-bar-problem' }, problem, again), el('div', { class: 'content-bar-buttons' }, accept, request, reject)));
  // Why a reason chosen before this page was opened is no longer chosen.
  const gone = drawReasons();
  if (gone.length) { problem.textContent = gone.join(' '); keep(); }
  const heading = el('h1', { id: 'content-title', tabindex: '-1', text: t('contentReview') });
  main.replaceChildren(
    el('header', { class: 'content-head' }, backToBoard(), heading, el('span', { class: 'content-left', id: 'content-left', text: t('contentLeft', String(waiting.length)) }), notSentBox()),
    el('div', { class: 'content-page', 'data-submission': piece.id },
      el('section', { class: 'content-piece', id: 'content-piece', 'aria-label': t('contentPiece') }, el('p', { class: 'content-due', id: 'content-due' }, icon('clock'), el('span', { text: piece.due ? t('contentDue', when(piece.due)) : t('contentNoDue') })), tabs, several.map(one => one.panel),
        el('p', { class: 'content-by' }, el('span', { text: t('contentSubmittedBy', `\u2068${piece.by ?? t('noteSomeone')}\u2069`, when(piece.at), `\u2068${piece.checkedBy}\u2069`) }), ' ', el('a', { id: 'content-open-card', href: `c/${piece.card}`, text: t('contentOpenCard') }))),
      answerBox), comments.pickButton);
  show(0);
  follow();
  scrollTo(0, 0);
  heading.focus({ preventScroll: true });
}
read();
