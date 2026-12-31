import { readOrder } from './read-order.js';
import { api, cutShort, el, say, t, readLimit } from './shared.js';
import { answerWords, contentRefused, isVideo, mediaSrc, reasons } from './content-parts.js';
import { when } from './activity-words.js';
import { keepWords, keptWords } from './kept-words.js';
import { micFor, recordingIn, writingIn } from './dictation.js';
import { icon } from './plan-icons.js';
import { reading, region } from './settled.js';
import { openInNewTabs } from './card-tab.js';

// The reviewer's feed (#5555), a page of its own at /b/<board>/content: the pieces of finished content that wait for them,
// one at a time, the oldest first (../../store/content.mjs waitingContent). A piece is what its audience will see and
// nothing else: each channel's text, its pictures as a carousel, its video in a player. Accept is off until every picture
// and video of it has loaded. The next piece comes only once the answer is saved; until then the note and the reasons are
// kept in this browser (kept-words.js), so a failed save or a reload loses nothing. The note takes dictation (dictation.js,
// #5809), and no answer is sent while it records or its words are being written. Opened from the notification of one piece
// (`?piece=<submission>`), that piece is first while it waits.
/** @typedef {{id:string,name:string,type:string,file:string}} Media */
/** @typedef {{id:string,version:number,card:string,by:string|null,at:string,checkedBy:string,channels:{name:string,text:string,attachments:Media[]}[]}} Piece */
const main = document.getElementById('content-feed');
const boardId = main.dataset.board, boardName = main.dataset.name;
region('content-feed', () => main);
openInNewTabs(target => /^c\/(.+)$/.exec(target.closest?.('a')?.getAttribute('href') ?? '')?.[1]);

/** The pieces that wait, as last read; the first is the one shown. @type {Piece[]} */
let waiting = [];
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
    waiting = askedFirst(taken.answer.waiting);
    draw();
  } catch (error) {
    if (!ended(error)) nothing('content-load-failed', t('contentReview'), t('loadFailed'), el('button', { type: 'button', text: t('tryAgain'), onclick: () => read() }));
  }
});

/** The pictures and videos of one channel in their order: one at a time, sideways, with where it is among them. @param {Media[]} media @param {(media:Media)=>HTMLElement} drawOne */
function carousel(media, drawOne) {
  const track = el('div', { class: 'content-track', tabindex: media.length > 1 ? '0' : null, role: 'group', 'aria-label': t('contentPictures') }, media.map(one => el('div', { class: 'content-slide' }, drawOne(one))));
  if (media.length < 2) return { element: el('div', { class: 'content-carousel' }, track), pause: () => pauseIn(track) };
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
  return { element: el('div', { class: 'content-carousel' }, track, el('div', { class: 'content-steps' }, previous, place, next)), pause: () => pauseIn(track) };
}
const pauseIn = box => { for (const video of box.querySelectorAll('video')) video.pause(); };

/** The first piece that waits drawn, or that none is left. */
function draw() {
  const piece = waiting[0];
  if (!piece) { nothing('content-none-left', t('contentNoneLeft'), t('contentNoneLeftSaid')); return; }
  // Kept by its card, not by the version: what was written is still there for the version that takes this one's place, whenever it comes.
  const place = `content:${piece.card}`, kept = keptWords(place);
  const chosen = new Set((kept?.reasons ?? []).filter(reason => Object.hasOwn(reasons, reason)));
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
    for (const one of [mic.querySelector('button'), ...reasonBoxes.children]) one.disabled = saving;
    note.readOnly = saving;
  };
  const drawMedia = (key, media) => {
    const box = el('figure', { class: 'content-media' });
    const load = tries => {
      states.set(key, 'loading');
      const settle = state => { if (!box.contains(shown)) return; states.set(key, state); if (state === 'failed') fail(tries); follow(); };
      const src = `${mediaSrc(media)}${tries ? `${isVideo(media.type) ? '&' : '?'}again=${tries}` : ''}`;
      const shown = isVideo(media.type)
        ? el('video', { controls: true, playsinline: true, preload: 'metadata', 'aria-label': media.name, onloadedmetadata: event => settle(event.target.videoWidth ? 'loaded' : 'failed'), onerror: () => settle('failed') })
        : el('img', { alt: media.name, onload: () => settle('loaded'), onerror: () => settle('failed') });
      box.replaceChildren(shown);
      shown.src = src;
    };
    const fail = tries => box.replaceChildren(el('div', { class: 'content-media-failed', role: 'alert' }, el('p', { text: t('contentPictureFailed', `\u2068${media.name}\u2069`) }),
      el('button', { type: 'button', text: t('tryAgain'), onclick: () => { load(tries + 1); follow(); } })));
    load(0);
    return box;
  };

  // The channels, each a tab that says whether it was opened. Every one's pictures load at once, so Accept waits for all.
  const opened = new Set(), several = piece.channels.map((channel, at) => {
    const media = channel.attachments.length ? carousel(channel.attachments, one => drawMedia(`${at}:${channel.attachments.indexOf(one)}`, one)) : null;
    const mark = el('span', { class: 'content-tab-mark' });
    const tab = el('button', { type: 'button', class: 'content-tab', role: 'tab', id: `content-tab-${at}`, 'aria-controls': `content-channel-${at}`, onclick: () => show(at) }, el('bdi', { text: channel.name }), mark);
    const panel = el('article', { class: 'content-post', role: 'tabpanel', id: `content-channel-${at}`, 'aria-labelledby': `content-tab-${at}`, tabindex: '0' }, el('p', { class: 'content-text', dir: 'auto', text: channel.text }), media?.element);
    return { tab, panel, mark, pause: () => media?.pause() };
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
  const keep = () => keepWords(place, note.value || chosen.size ? { text: note.value, reasons: [...chosen] } : null);
  const written = () => { problem.textContent = ''; again.hidden = true; failed = null; keep(); };
  const note = Object.assign(el('textarea', { id: 'content-note', dir: 'auto', rows: '3', placeholder: t('contentNoteHint'), oninput: written }), { value: kept?.text ?? '' });
  const dictating = () => recordingIn(note) || writingIn(note);
  const mic = micFor(note, 'card', () => follow());
  const reasonBoxes = el('div', { class: 'content-reason-list', role: 'group', 'aria-labelledby': 'content-reasons-title', 'aria-describedby': 'content-optional' }, Object.entries(reasons).map(([reason, word]) =>
    el('button', { type: 'button', class: 'content-reason', 'data-reason': reason, 'aria-pressed': String(chosen.has(reason)), text: t(word), onclick: event => {
      if (!chosen.delete(reason)) chosen.add(reason);
      event.currentTarget.setAttribute('aria-pressed', String(chosen.has(reason)));
      written();
    } })));
  const problem = el('p', { class: 'content-problem', role: 'alert', id: 'content-problem' });
  const again = el('button', { type: 'button', id: 'content-again', hidden: true, text: t('tryAgain'), onclick: () => failed && answer(failed) });

  /** The answer saved, and the next piece once it is; not saved, everything stays as it was written. */
  async function answer(given) {
    if (saving || dictating()) return;
    saving = true; problem.textContent = ''; again.hidden = true; main.dataset.saving = given; follow();
    say(t('contentSaving'));
    try {
      const saved = await api('POST', `content/${piece.id}/answer`, { answer: given, note: note.value.trim() ? note.value : null, reasons: given === 'accepted' ? [] : [...chosen] }, false, {}, readLimit);
      reads.fence();
      keepWords(place, null);
      delete main.dataset.saving;
      if (cutShort(saved)) { await read(); return; }
      waiting = askedFirst(saved.waiting);
      draw();
      say(t('contentAnswerSaved', t(answerWords[given])));
    } catch (error) {
      saving = false; delete main.dataset.saving; follow();
      if (ended(error)) return;
      if (error?.reason === 'contentChanged') { changed(); return; }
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
        waiting = askedFirst(taken.answer.waiting);
        draw();
      } catch (error) { go.disabled = false; if (!ended(error)) problem.textContent = t('loadFailed'); }
    } });
    answerBox.replaceChildren(el('div', { class: 'content-changed', id: 'content-changed', role: 'alert' }, el('p', { text: t('contentChanged') }), problem, go));
    go.focus();
  }

  const accept = el('button', { type: 'button', class: 'primary', id: 'content-accept', 'aria-describedby': 'content-media-state', text: t('contentAccept'), onclick: () => answer('accepted') });
  const request = el('button', { type: 'button', id: 'content-request', text: t('contentRequestChanges'), onclick: () => answer('changes') });
  const reject = el('button', { type: 'button', id: 'content-reject', text: t('contentReject'), onclick: () => answer('rejected') });
  const answerBox = el('section', { class: 'content-answer', id: 'content-answer', 'aria-label': t('contentAnswer') },
    el('div', { class: 'content-words' }, el('h2', { id: 'content-reasons-title', text: t('contentReasons') }), el('p', { class: 'content-optional', id: 'content-optional', text: t('contentOptional') }), reasonBoxes,
      el('div', { class: 'content-note-box dictating-box' }, el('div', { class: 'content-note-head' }, el('label', { for: 'content-note', text: t('contentNote') }), mic), note)),
    el('div', { class: 'content-bar' }, stateSaid, el('div', { class: 'content-bar-problem' }, problem, again), el('div', { class: 'content-bar-buttons' }, accept, request, reject)));
  const heading = el('h1', { id: 'content-title', tabindex: '-1', text: t('contentReview') });
  main.replaceChildren(
    el('header', { class: 'content-head' }, backToBoard(), heading, el('span', { class: 'content-left', id: 'content-left', text: t('contentLeft', String(waiting.length)) })),
    el('div', { class: 'content-page', 'data-submission': piece.id },
      el('section', { class: 'content-piece', id: 'content-piece', 'aria-label': t('contentPiece') }, tabs, several.map(one => one.panel),
        el('p', { class: 'content-by' }, el('span', { text: t('contentSubmittedBy', `\u2068${piece.by ?? t('noteSomeone')}\u2069`, when(piece.at), `\u2068${piece.checkedBy}\u2069`) }), ' ', el('a', { id: 'content-open-card', href: `c/${piece.card}`, text: t('contentOpenCard') }))),
      answerBox));
  show(0);
  follow();
  scrollTo(0, 0);
  heading.focus({ preventScroll: true });
}
read();
