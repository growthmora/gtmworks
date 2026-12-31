import { readOrder } from './read-order.js';
import { api, boardPage, el, t } from './shared.js';
import { icon } from './plan-icons.js';
import { held as page } from './state.js';

// Dictation in a board's text boxes (#3421, spec #3414 "Dictation"): the Add-on's own microphone, drawn and pressed as the
// Conversation's is (app/composer-mic.tsx: a click starts and a second click finishes, Escape cancels, Ctrl+Shift+Space
// or ⌘+Shift+Space in the box that holds the focus does both, a breathing dot and a clock while it records). The
// recording goes through gtmworks's gate to the Company's Engine, which turns it into words on the main Agent's profile
// in its listening language (lib/plan-board-dictation.mjs); the gate first asks the Add-on whether the person may write
// in that box on this board. The words go in at the caret, as typing them would. Nothing keeps the recording. The
// reviewer's feed (content-feed.js) is a page of its own with no board drawn on it, whose note takes dictation too (#5809).
/** The page the boxes are on, a board's or its reviewer's feed, which names the board. */
const pageHere = boardPage ?? document.getElementById('content-feed');
const boardId = pageHere?.dataset.board;
const isMac = () => /Mac|iPhone|iPad|iPod/.test(navigator.userAgent || '');
const isShortcut = event => event.code === 'Space' && event.shiftKey && !event.altKey && (isMac() ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey);
const clock = seconds => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
/** The one recording at a time: its box, its recorder and what it heard so far. */
let recording = null;
/** The longest recording the profile takes, read with its listening language; the Engine's default until then. */
let limit = 120;
/** The words on their way for each box, by the box: settled when they are in it or there are none. */
const writings = new Map();
/** Each box's own drawing while it records, so a comment's Save follows its dictation. */
const redraws = new WeakMap();
// gtmworks's page around this one does not load itself for a new version meanwhile (lib/quiet-moment.ts).
addEventListener('gtmworks:may-load', event => { if (recording || writings.size) event.preventDefault(); });
const redraw = area => redraws.get(area)?.();
/** Whether this box is recording now. @param {HTMLElement} area */
export const recordingIn = area => recording?.area === area;
/** Whether this box's words are still being written. @param {HTMLElement} area */
export const writingIn = area => (writings.get(area)?.size ?? 0) > 0;
/** Keeps words on their way for the box, drawing the box while they are, and lets go once they settle. */
function addWriting(area, promise) {
  let set = writings.get(area);
  if (!set) writings.set(area, set = new Set());
  set.add(promise);
  redraw(area);
  const settle = () => { set.delete(promise); if (!set.size && writings.get(area) === set) writings.delete(area); redraw(area); };
  promise.then(settle, settle);
}

/** The box a text box is for the gate: a comment's, or a card's or list's. @param {HTMLElement} area */
const boxOf = area => area.dataset.dictation ?? (area.closest('.comment-input, .comment-editor') ? 'comment' : 'card');
const dataUrl = async blob => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte);
  return `data:${blob.type || 'audio/webm'};base64,${btoa(binary)}`;
};
/** A line under the box: why there are no words, or that the Owner sets the speech provider. */
function sayUnder(area, words) {
  const place = area.closest('.dictating-box') ?? area.parentElement;
  place?.querySelector(':scope > .dictation-said')?.remove();
  if (words) place?.append(el('p', { class: 'hint dictation-said', role: 'status', text: words }));
}
/** Whether the person is writing in another box now: the words never take the keyboard from it. */
const writingElsewhere = area => { const on = document.activeElement; return on !== area && Boolean(on?.matches('input, textarea, select, [contenteditable="true"]')); };
/**
 * The box words go into once they come: the one they were spoken for, or the same box of the same card opened again
 * meanwhile. A box gone with its card still takes them, as the description's draft is kept for that card; one its person
 * finished or cancelled, the card still open, takes none.
 * @param {HTMLElement} area @param {string|null} card the card open as the recording began
 */
function boxFor(area, card) {
  if (area.isConnected || page.opened !== card) return area;
  return [...boardPage?.querySelectorAll('[data-dictation]') ?? []].find(one => one.className === area.className) ?? null;
}
/**
 * The words heard, put in at the caret as typing them would be, so Undo takes them back. The browser types into whatever
 * holds the focus, so words for a box that is gone from the page, or left for another one, are set in it instead.
 */
function insert(area, text) {
  if (!text) return;
  const typed = area.isConnected && !writingElsewhere(area);
  if (typed) area.focus();
  const before = area.value.slice(0, area.selectionStart);
  const spaced = before && !/\s$/.test(before) ? ` ${text}` : text;
  if (!typed || document.activeElement !== area || !document.execCommand('insertText', false, spaced)) { area.setRangeText(spaced, area.selectionStart, area.selectionEnd, 'end'); area.dispatchEvent(new Event('input', { bubbles: true })); }
}
/** Each microphone of a box, drawn as it records or not. */
const mics = new Map();
function drawMic(area) {
  const mic = mics.get(area);
  if (!mic) return;
  const on = recording?.area === area;
  mic.button.setAttribute('aria-pressed', String(on));
  // Its name says what it is; its title, the keys too (aria-keyshortcuts names them to a screen reader).
  mic.button.setAttribute('aria-label', t(on ? 'dictationStop' : 'dictationName'));
  mic.button.title = t(on ? 'dictationStop' : 'dictationStart');
  mic.rec.hidden = !on;
  mic.clock.textContent = clock(on ? recording.seconds : 0);
}

const limitReads = readOrder();
/** Start recording into a box. @param {HTMLTextAreaElement|HTMLInputElement} area */
export async function startDictation(area) {
  // A box whose words are being saved takes none.
  if (recording || area.readOnly) return;
  const box = boxOf(area);
  sayUnder(area, '');
  const held = recording = { area, box, card: page.opened, chunks: [], seconds: 0, cancelled: false, recorder: null, stream: null, stopped: null, timer: 0 };
  drawMic(area);
  redraw(area);
  limitReads.ask(() => api('GET', `boards/${boardId}/dictation?box=${box}`), read => { if (Number.isFinite(read?.limit)) limit = read.limit; if (read?.state === 'unavailable') unavailable(area, read); });
  /** @type {MediaStream|null} */
  let stream = null;
  try {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error('no microphone');
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    // Stopped, or another recording started, while the microphone was asked for: this recording is over.
    if (recording === held && !area.isConnected) recording = null;
    if (recording !== held) { stream.getTracks().forEach(track => track.stop()); return; }
    const recorder = new MediaRecorder(stream);
    // A microphone that goes away (unplugged, taken back) ends the recorder by itself: what it heard is finished as Stop does.
    const stopped = new Promise(resolve => recorder.addEventListener('stop', () => { resolve(); if (recording === held) stopDictation(true); }, { once: true }));
    Object.assign(held, { stream, recorder, stopped });
    // Its own recording's: the last piece comes once it is stopped, when the page holds no recording any more.
    recorder.addEventListener('dataavailable', event => { if (event.data.size) held.chunks.push(event.data); });
    recorder.start();
    held.timer = setInterval(() => {
      if (recording !== held) return;
      // The box left the page with its card or its editor: nobody can stop this microphone any more, so it stops itself.
      if (!area.isConnected) { stopDictation(true); return; }
      held.seconds++;
      drawMic(area);
      if (held.seconds >= limit) stopDictation(true);
    }, 1000);
  } catch {
    stream?.getTracks().forEach(track => track.stop());
    if (recording !== held) return;
    recording = null;
    drawMic(area);
    redraw(area);
    sayUnder(area, t('dictationNoMicrophone'));
  }
}
/** The Owner is told where to set a speech provider, anyone else that the Owner sets it. */
function unavailable(area, read) { sayUnder(area, t(read.owner ? 'dictationNoProviderOwner' : 'dictationNoProvider')); }

/** Finish the recording: kept, its words go in; cancelled, nothing does. Answers what became of the words. @param {boolean} keep */
export async function stopDictation(keep) {
  const held = recording;
  if (!held) return { ok: false };
  recording = null;
  clearInterval(held.timer);
  const { area, box, recorder, stream } = held;
  drawMic(area);
  redraw(area);
  if (!recorder) return { ok: false };
  let settle;
  const wrote = keep ? new Promise(resolve => { settle = resolve; }) : null;
  if (wrote) addWriting(area, wrote);
  let answered = false;
  const done = result => { if (wrote && !answered) { answered = true; settle(result); } return result; };
  try {
    if (recorder.state !== 'inactive') recorder.stop();
    await held.stopped;
    stream.getTracks().forEach(track => track.stop());
    if (!keep) return done({ ok: false, cancelled: true });
    if (!held.chunks.length) {
      sayUnder(area, t('dictationNothingHeard'));
      return done({ ok: false });
    }
    const blob = new Blob(held.chunks, { type: recorder.mimeType || 'audio/webm' });
    sayUnder(area, t('dictationWriting'));
    const heard = await api('POST', `boards/${boardId}/dictation?box=${box}`, { dataUrl: await dataUrl(blob), mimeType: blob.type || 'audio/webm' });
    if (heard.state === 'unavailable') { unavailable(area, heard); return done({ ok: false }); }
    const words = typeof heard.text === 'string' ? heard.text.trim() : '';
    if (!words) { sayUnder(area, t('dictationNothingHeard')); return done({ ok: false }); }
    sayUnder(area, '');
    const into = boxFor(area, held.card);
    if (into) insert(into, words);
    return done({ ok: into === area, text: words });
  } catch (error) {
    if (keep) sayUnder(area, t(error.status === 403 ? 'dictationNotAllowed' : 'dictationFailed'));
    return done({ ok: false });
  }
}

/** Finishes this box's recording, or waits for its words on their way: true once the words are in the box. @param {HTMLElement} area */
export async function finishDictation(area) {
  if (recording?.area === area) return Boolean((await stopDictation(true))?.ok);
  const pending = [...(writings.get(area) ?? [])];
  if (!pending.length) return false;
  const answers = await Promise.all(pending);
  return answers.every(answer => answer?.ok === true);
}

/**
 * A box's microphone: a button beside it, and the dot and clock it shows while it records.
 * @param {HTMLTextAreaElement|HTMLInputElement} area @param {'comment'|'card'} box @param {() => void} [redrawBox]
 */
export function micFor(area, box, redrawBox) {
  area.dataset.dictation = box;
  if (redrawBox) redraws.set(area, redrawBox);
  const rec = el('span', { class: 'dictation-rec', hidden: true }, el('span', { class: 'rec-dot', 'aria-hidden': 'true' }), el('span', { class: 'num', text: '0:00' }));
  const button = el('button', { type: 'button', class: 'dictation-mic', 'aria-pressed': 'false', 'aria-label': t('dictationName'), title: t('dictationStart'),
    'aria-keyshortcuts': isMac() ? 'Meta+Shift+Space' : 'Control+Shift+Space',
    onpointerdown: event => event.preventDefault(),
    onclick: () => recording?.area === area ? stopDictation(true) : startDictation(area) }, icon('mic'));
  mics.set(area, { button, rec, clock: rec.querySelector('.num') });
  return el('span', { class: 'dictation' }, rec, button);
}

// The shortcut, in any text box of the page that holds the focus; Escape cancels a recording.
document.addEventListener('keydown', event => {
  if (isShortcut(event)) {
    const area = recording?.area ?? document.activeElement;
    if (!area?.matches?.('textarea, input') || !['textarea', 'text', 'search'].includes(area.type)) return;
    if (!pageHere?.contains(area) && !recording) return;
    event.preventDefault();
    if (recording) stopDictation(true); else startDictation(area);
  } else if (event.key === 'Escape' && recording) {
    // The recording's alone: the box's own Escape (a draft let go, an edit cancelled) does not run as well.
    event.preventDefault();
    event.stopPropagation();
    stopDictation(false);
  }
}, true);
