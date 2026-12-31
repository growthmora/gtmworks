import { placeInText, quoteOf } from '../quotes.mjs';
import { clockOf, commentAbout, commentShown, isolated, isVideo, numberMark } from './content-parts.js';
import { micFor, recordingIn, writingIn } from './dictation.js';
import { icon } from './plan-icons.js';
import { el, say, t } from './shared.js';

// The reviewer's comments on exact parts of the piece they are answering (#5839), in their feed (content-feed.js): some
// words of a channel's text, a point on a picture, or a second of a video. Each opens in a box under its part, takes
// typing and dictation as the note does, and stands on its part with its number until the answer sends them all in one
// write. A comment is written as it is typed, so nothing waits to be confirmed; one left empty is no comment.
/** @typedef {{channel:string,note:string,quote?:string,start?:number,attachment?:string,x?:number,y?:number,second?:number}} Comment as an answer sends it (../../store/content-comments.mjs) */
const mostComments = 50;
/** How far an arrow key moves a point, as a share of the picture; with Shift, further. */
const step = 0.01, stride = 0.1;
const within = value => Math.round(Math.max(0, Math.min(1, value)) * 1e4) / 1e4;

/** What follows the words a person selects on the page: the comments of the piece now drawn, and none once another is. @type {(() => void)|null} */
let selecting = null;
document.addEventListener('selectionchange', () => selecting?.());

/** The comments put on the clipboard, each with its number, its channel and what it is about. @param {any[]} comments each with its `name`, when it is on a file */
async function copy(comments) {
  const words = comments.map((one, at) => `${at + 1}. ${one.channel}: ${commentAbout(one)}\n${one.note}`).join('\n\n');
  try { await navigator.clipboard.writeText(words); say(t('contentCommentsCopied')); } catch { say(t('loadFailed')); }
}
/**
 * Comments that were not sent, to read and copy: the piece changed under them (#5839). `dismiss` lets them go.
 * @param {any[]} comments @param {(() => void)|null} [dismiss]
 */
export const unsentComments = (comments, dismiss = null) => el('section', { class: 'content-unsent', id: 'content-unsent', 'aria-labelledby': 'content-unsent-title' },
  el('h2', { id: 'content-unsent-title', text: t('contentCommentsUnsent') }),
  el('ol', { class: 'content-comment-list' }, comments.map((one, at) => commentShown({ ...one, number: at + 1 }, { channel: { name: one.channel, platform: one.platform } }))),
  el('div', { class: 'content-unsent-acts' }, el('button', { type: 'button', id: 'content-unsent-copy', text: t('contentCommentsCopy'), onclick: () => copy(comments) }),
    dismiss && el('button', { type: 'button', id: 'content-unsent-dismiss', text: t('contentCommentsDismiss'), onclick: dismiss })));
/** The comments of the version answered before this one, each with whether its words or its file are still here; null without any. @param {{version:number,comments:any[]}|null} before */
export const commentsBefore = before => before && el('section', { class: 'content-before', id: 'content-before', 'aria-labelledby': 'content-before-title' },
  el('h2', { id: 'content-before-title', text: t('contentCommentsBefore', String(before.version)) }),
  el('ol', { class: 'content-comment-list' }, before.comments.map(one => commentShown(one, { channel: { name: one.channel, platform: one.platform } },
    el('p', { class: 'content-still', 'data-still': String(one.still), text: t(`contentComment${one.still ? 'Still' : 'Gone'}${one.quote !== undefined ? 'Words' : 'File'}`) })))));

/**
 * The comments of one piece, from what was kept of them on this device.
 * @param {{channels:{name:string,platform?:string,text:string,attachments:{id:string,name:string,type:string}[]}[]}} piece
 * @param {{kept:Comment[],changed:()=>void,follow:()=>void,show:(channel:number,attachment?:string)=>void}} page what the feed
 * does when a comment changed, when a recording starts or ends, and to bring a part into view
 */
export function commentsOf(piece, { kept, changed, follow, show }) {
  /** Every comment in the order it was made, one just opened and still empty among them. @type {Comment[]} */
  let comments = kept.filter(one => one.note.trim());
  /** The comment open to be written, its box, and the control the keyboard goes back to. @type {{one:Comment,area:HTMLTextAreaElement,back:string}|null} */
  let open = null;
  let locked = false;
  /** Where each part's box opens, and what draws the numbers on it, by the part. @type {Map<string,HTMLElement>} */
  const slots = new Map(), /** @type {Map<string,() => void>} */ draws = new Map();
  const channelAt = one => piece.channels.findIndex(channel => channel.name === one.channel);
  const partOf = one => `${channelAt(one)}:${one.attachment ?? 'text'}`;
  const fileOf = one => piece.channels[channelAt(one)]?.attachments.find(file => file.id === one.attachment);
  /** A comment with its number and its file's name, as it is read. */
  const numbered = one => ({ ...one, number: comments.indexOf(one) + 1, ...one.attachment ? { name: fileOf(one)?.name ?? '' } : {} });
  const busy = () => Boolean(open && (recordingIn(open.area) || writingIn(open.area)));
  const focusOn = name => document.querySelector(`#content-feed [data-focus="${CSS.escape(name)}"]`)?.focus();

  // ---------- the list, beside the answer ----------
  const heading = el('h2', { id: 'content-comments-title', tabindex: '-1', 'data-focus': 'comments' }), rows = el('ol', { class: 'content-comment-list' });
  const element = el('section', { class: 'content-comments', id: 'content-comments', 'aria-labelledby': 'content-comments-title' }, heading, el('p', { class: 'content-optional', text: t('contentCommentHow') }), rows);
  function drawList() {
    // Another one removed: the open one's number is its place now, as on its part and in the list.
    if (open) document.getElementById('content-comment-label')?.replaceChildren(...labelOf(comments.indexOf(open.one) + 1));
    const off = locked || busy();
    heading.textContent = comments.length ? t('contentCommentCount', String(comments.length)) : t('contentComments');
    rows.hidden = !comments.length;
    rows.replaceChildren(...comments.map((one, at) => commentShown(numbered(one), { channel: piece.channels.length > 1 ? piece.channels[channelAt(one)] : null }, el('div', { class: 'content-comment-acts' },
      el('button', { type: 'button', 'data-focus': `comment-edit-${at + 1}`, disabled: off, 'aria-label': t('contentCommentEdit', String(at + 1)), text: t('edit'), onclick: () => { show(channelAt(one), one.attachment); write(one, `comment-edit-${at + 1}`); } }),
      el('button', { type: 'button', 'data-focus': `comment-remove-${at + 1}`, disabled: off, 'aria-label': t('contentCommentRemove', String(at + 1)), text: t('remove'), onclick: () => remove(one, 'comments') })))));
    rows.querySelector(`[data-comment="${open ? comments.indexOf(open.one) + 1 : 0}"]`)?.setAttribute('data-open', 'true');
  }
  const labelOf = number => [numberMark(number), t('contentCommentNumber', String(number))];
  const redraw = () => { drawList(); for (const drawPart of draws.values()) drawPart(); };

  // ---------- one comment, made, written and closed ----------
  /** The open comment closed: kept as it is written, or let go when nothing was. */
  function close(focus = true) {
    if (!open || busy()) return false;
    const { one, area, back } = open, slot = area.closest('.content-comment-slot');
    open = null;
    slot?.replaceChildren();
    if (!one.note.trim()) comments = comments.filter(other => other !== one);
    changed(); redraw();
    if (focus) focusOn(back);
    return true;
  }
  function remove(one, back) {
    if (locked || busy()) return;
    if (open?.one === one) { one.note = ''; close(false); } else { comments = comments.filter(other => other !== one); changed(); redraw(); }
    say(t('contentCommentRemoved'));
    focusOn(back);
  }
  /** A comment's box opened under its part. @param {Comment} one @param {string} back the control the keyboard goes back to @param {'words'|'point'} [first] what takes the keyboard */
  function write(one, back, first = 'words') {
    if (locked || busy()) return;
    if (open) close(false);
    for (const slot of slots.values()) slot.replaceChildren();
    if (!comments.includes(one)) comments.push(one);
    const area = Object.assign(el('textarea', { id: 'content-comment', 'data-focus': 'comment', dir: 'auto', rows: '3', placeholder: t('contentCommentHint'), 'aria-describedby': 'content-comment-on',
      oninput: () => { one.note = area.value; changed(); drawList(); } }), { value: one.note });
    open = { one, area, back };
    const mic = micFor(area, 'card', () => { for (const button of acts) button.disabled = busy(); drawList(); follow(); });
    const acts = [el('button', { type: 'button', class: 'primary', id: 'content-comment-done', text: t('contentCommentDone'), onclick: () => close() }),
      el('button', { type: 'button', id: 'content-comment-remove', text: t('remove'), onclick: () => remove(one, back) })];
    const box = el('div', { class: 'content-comment-box dictating-box', id: 'content-comment-box', role: 'group', 'aria-labelledby': 'content-comment-label', onkeydown: event => { if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); event.stopPropagation(); close(); } } },
      el('div', { class: 'content-note-head' }, el('label', { for: 'content-comment', id: 'content-comment-label' }, labelOf(comments.indexOf(one) + 1)), mic),
      el('p', { class: one.quote !== undefined ? 'content-quote' : 'content-comment-about', id: 'content-comment-on', dir: 'auto', text: commentAbout(numbered(one)) }), area, el('div', { class: 'content-comment-acts' }, acts));
    slots.get(partOf(one))?.replaceChildren(box);
    redraw();
    (first === 'point' ? document.getElementById('content-point') : area)?.focus({ preventScroll: true });
    box.scrollIntoView({ block: 'nearest' });
  }
  /** A new comment on a part of a channel, unless the answer holds the most it may. */
  function make(channel, about, back, first) {
    if (comments.length >= mostComments && !(open && !open.one.note.trim())) { say(t('contentCommentsTooMany')); return; }
    write({ channel: piece.channels[channel].name, note: '', ...about }, back, first);
  }
  const tool = (focus, attributes, onclick) => el('button', { type: 'button', class: 'content-comment-tool', 'data-focus': focus, ...attributes, onclick: () => { if (!locked && !busy()) onclick(); } });

  // ---------- the words of a channel's text ----------
  /** The words selected on the page now, and the control that comments on them. @type {{channel:number,quote:string,start:number}|null} */
  let picked = null, /** @type {typeof picked} */ pressed = null;
  const pickButton = el('button', { type: 'button', class: 'content-select primary', id: 'content-select', hidden: true,
    // The press keeps the selection, and what was selected as it began is what is commented on: a phone may let the selection go before the press ends.
    onpointerdown: event => { event.preventDefault(); pressed = picked; }, onpointercancel: () => { pressed = null; selecting?.(); },
    onclick: () => { const chosen = pressed ?? picked; pressed = null; picked = null; pickButton.hidden = true; if (chosen) { getSelection()?.removeAllRanges(); make(chosen.channel, { quote: chosen.quote, start: chosen.start }, `text-${chosen.channel}`); } } },
  icon('chat'), el('span', { text: t('contentComment') }));
  const texts = /** @type {HTMLElement[]} */ ([]);
  function selection() {
    if (pressed) return;
    const range = getSelection()?.rangeCount ? getSelection().getRangeAt(0) : null;
    const channel = range && !range.collapsed && !locked && !busy() ? texts.findIndex(text => text.offsetWidth && range.intersectsNode(text)) : -1;
    const words = channel < 0 ? null : quoteOf(piece.channels[channel].text, placeOf(texts[channel], range, 'start'), placeOf(texts[channel], range, 'end'));
    picked = words && { channel, ...words };
    pickButton.hidden = !picked;
    if (picked) stand(range);
  }
  /** Where one end of a selection falls in a text, which is one text node: outside it, at the text's own end on that side. */
  function placeOf(text, range, end) {
    const node = range[`${end}Container`], offset = range[`${end}Offset`];
    if (node === text.firstChild) return offset;
    const edge = document.createRange();
    edge.selectNodeContents(text);
    return edge.comparePoint(node, offset) < 0 ? 0 : node === text ? (offset ? text.textContent.length : 0) : text.textContent.length;
  }
  /** The control stands under the words selected; on a phone, whose own menu is there, at the foot of the screen, over the answers' bar. */
  function stand(range) {
    if (matchMedia('(max-width: 860px), (pointer: coarse)').matches) {
      const bar = document.querySelector('.content-bar')?.getBoundingClientRect(), foot = bar && bar.top < innerHeight && getComputedStyle(document.querySelector('.content-bar')).position === 'sticky' ? innerHeight - bar.top : 0;
      Object.assign(pickButton.style, { insetInlineEnd: '16px', insetBlockEnd: `${foot + 12}px`, left: '', top: '' });
    } else {
      const last = [...range.getClientRects()].at(-1) ?? range.getBoundingClientRect();
      Object.assign(pickButton.style, { left: `${Math.max(8, Math.min(innerWidth - pickButton.offsetWidth - 8, last.left))}px`, top: `${Math.max(8, Math.min(innerHeight - 48, last.bottom + 8))}px`, insetInlineEnd: '', insetBlockEnd: '' });
    }
  }
  selecting = selection;
  addEventListener('scroll', () => { if (!pickButton.hidden && getSelection()?.rangeCount) stand(getSelection().getRangeAt(0)); }, { passive: true });

  /** A channel's text, with the numbers of its comments over their words, the control that comments on some of them by the keyboard, and where its box opens. @param {number} channel */
  function textPart(channel) {
    const { text: words } = piece.channels[channel], text = el('p', { class: 'content-text', dir: 'auto', text: words }), marks = el('div', { class: 'content-marks', 'aria-hidden': 'true' });
    const box = el('div', { class: 'content-text-box' }, marks, text), slot = el('div', { class: 'content-comment-slot' });
    texts[channel] = text;
    slots.set(`${channel}:text`, slot);
    const draw = () => {
      const at = box.getBoundingClientRect(), node = text.firstChild;
      if (!at.width || !node) return;
      marks.replaceChildren(...comments.filter(one => one.quote !== undefined && channelAt(one) === channel).flatMap(one => {
        const range = document.createRange();
        range.setStart(node, one.start); range.setEnd(node, one.start + one.quote.length);
        const lines = [...range.getClientRects()].filter(line => line.width > 0), last = lines.at(-1), rtl = getComputedStyle(text).direction === 'rtl';
        if (!last) return [];
        const number = comments.indexOf(one) + 1, now = open?.one === one;
        return [...lines.map(line => el('span', { class: 'content-mark', 'data-comment': String(number), 'data-open': String(now), style: `left: ${line.left - at.left}px; top: ${line.top - at.top}px; width: ${line.width}px; height: ${line.height}px` })),
          el('span', { class: 'content-pin', 'data-comment': String(number), 'data-open': String(now), style: `left: ${(rtl ? last.left : last.right) - at.left}px; top: ${last.top - at.top}px`, text: String(number), onclick: () => write(one, `text-${channel}`) })];
      }));
    };
    draws.set(`${channel}:text`, draw);
    new ResizeObserver(draw).observe(box);
    document.fonts?.ready.then(draw);
    return [box, tool(`text-${channel}`, { text: t('contentCommentText') }, () => pick(channel, slot)), slot];
  }
  /** The text again in a box where the keyboard selects words, as it does in any box. Nothing typed changes it. */
  function pick(channel, slot) {
    if (open) close(false);
    const { text: words } = piece.channels[channel], none = el('p', { class: 'content-problem', role: 'alert' });
    const leave = () => { slot.replaceChildren(); focusOn(`text-${channel}`); };
    const area = Object.assign(el('textarea', { class: 'content-pick-text', id: 'content-pick-text', dir: 'auto', rows: '6', 'aria-readonly': 'true', inputmode: 'none', 'aria-label': t('contentCommentPick'), spellcheck: 'false',
      onbeforeinput: event => event.preventDefault(), ondrop: event => event.preventDefault() }), { value: words });
    slot.replaceChildren(el('div', { class: 'content-comment-box', role: 'group', 'aria-label': t('contentCommentPick'), onkeydown: event => { if (event.key === 'Escape') { event.preventDefault(); leave(); } } },
      el('p', { class: 'content-optional', text: t('contentCommentPick') }), area, none,
      el('div', { class: 'content-comment-acts' }, el('button', { type: 'button', class: 'primary', id: 'content-pick-done', text: t('contentCommentPicked'), onclick: () => {
        const chosen = quoteOf(words, placeInText(words, area.selectionStart), placeInText(words, area.selectionEnd));
        if (chosen) make(channel, chosen, `text-${channel}`); else { none.textContent = t('contentCommentPickNone'); area.focus(); }
      } }), el('button', { type: 'button', text: t('cancel'), onclick: leave }))));
    area.focus(); area.setSelectionRange(0, 0); area.scrollTop = 0;
  }

  // ---------- a picture's points and a video's seconds ----------
  /** A channel's picture or video with its comments' numbers on it and the control that makes one. @param {number} channel @param {{id:string,name:string,type:string}} file @param {HTMLImageElement|HTMLVideoElement} shown */
  function mediaPart(channel, file, shown) {
    const part = `${channel}:${file.id}`, back = `file-${channel}-${file.id}`, here = () => comments.filter(one => partOf(one) === part);
    if (isVideo(file.type)) {
      const video = /** @type {HTMLVideoElement} */ (shown), chips = el('div', { class: 'content-chips' });
      const second = () => Math.floor(video.currentTime), press = tool(back, {}, () => { video.pause(); make(channel, { attachment: file.id, second: second() }, back); });
      const tell = () => { const now = clockOf(second()); if (press.textContent !== t('contentCommentVideo', now)) { press.textContent = t('contentCommentVideo', now); press.setAttribute('aria-label', t('contentCommentVideoOf', isolated(file.name), now)); } };
      for (const moved of ['timeupdate', 'seeked', 'loadedmetadata']) video.addEventListener(moved, tell);
      tell();
      draws.set(part, () => { chips.replaceChildren(...here().map(one => el('button', { type: 'button', class: 'content-chip', 'data-comment': String(comments.indexOf(one) + 1), 'data-open': String(open?.one === one), 'aria-label': t('contentCommentEdit', String(comments.indexOf(one) + 1)),
        onclick: () => { video.pause(); video.currentTime = one.second; write(one, back); } }, numberMark(comments.indexOf(one) + 1), clockOf(one.second)))); });
      draws.get(part)();
      return [video, el('div', { class: 'content-media-tools' }, chips, press)];
    }
    const pins = el('div', { class: 'content-pins' });
    const place = pin => one => { pin.style.left = `${one.x * 100}%`; pin.style.top = `${one.y * 100}%`; };
    const said = one => t('contentCommentPointAt', String(Math.round(one.x * 100)), String(Math.round(one.y * 100)));
    draws.set(part, () => { pins.replaceChildren(...here().map(one => {
      const number = String(comments.indexOf(one) + 1), now = open?.one === one;
      const pin = now ? el('button', { type: 'button', class: 'content-pin', id: 'content-point', 'data-comment': number, 'data-open': 'true', role: 'application', 'aria-label': t('contentCommentPoint', isolated(file.name)), 'aria-description': said(one), text: number, onkeydown: event => {
        const by = event.shiftKey ? stride : step, [x, y] = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[event.key] ?? [0, 0];
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open?.area.focus(); return; }
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
        if ((!x && !y) || locked) return;
        event.preventDefault(); event.stopPropagation();
        one.x = within(one.x + x); one.y = within(one.y + y);
        place(pin)(one); pin.setAttribute('aria-description', said(one)); say(said(one)); changed();
      } }) : el('span', { class: 'content-pin', 'aria-hidden': 'true', 'data-comment': number, text: number, onclick: event => { event.stopPropagation(); write(one, back); } });
      place(pin)(one);
      return pin;
    })); });
    draws.get(part)();
    const press = event => {
      if (locked || busy() || event.target.closest('.content-pin')) return;
      const at = shown.getBoundingClientRect(), x = within((event.clientX - at.left) / at.width), y = within((event.clientY - at.top) / at.height);
      // The one just opened here and still empty goes where the picture is pressed next; any other press makes a new one.
      if (open && partOf(open.one) === part && !open.one.note.trim()) { Object.assign(open.one, { x, y }); changed(); redraw(); open.area.focus({ preventScroll: true }); return; }
      make(channel, { attachment: file.id, x, y }, back);
    };
    return [el('div', { class: 'content-shot', onclick: press }, shown, pins),
      el('div', { class: 'content-media-tools' }, tool(back, { text: t('contentCommentPicture', isolated(file.name)) }, () => make(channel, { attachment: file.id, x: 0.5, y: 0.5 }, back, 'point')))];
  }
  /** Where the box of a comment on one of a channel's pictures and videos opens: under them all. @param {number} channel */
  function mediaSlot(channel) {
    const slot = el('div', { class: 'content-comment-slot' });
    for (const file of piece.channels[channel].attachments) slots.set(`${channel}:${file.id}`, slot);
    return slot;
  }
  drawList();
  return {
    element, pickButton, textPart, mediaPart, mediaSlot, dictating: busy,
    /** The comments as they are written, none of them empty. */
    written: () => comments.filter(one => one.note.trim()),
    /** The same, each with its channel's platform and the name of its file, to be read once the piece is no longer here. */
    toRead: () => comments.filter(one => one.note.trim()).map(one => ({ ...one, platform: piece.channels[channelAt(one)]?.platform, name: fileOf(one)?.name })),
    /** Nothing is written, made or removed while the answer is being saved. @param {boolean} now */
    lock(now) {
      if (locked === now) return;
      locked = now;
      if (open) for (const one of open.area.closest('.content-comment-box').querySelectorAll('textarea, button')) { if (one.matches('textarea')) one.readOnly = now; else one.disabled = now; }
      drawList();
    },
  };
}
