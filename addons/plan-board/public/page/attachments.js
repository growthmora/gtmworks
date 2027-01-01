import { readOrder } from './read-order.js';
import { drawPopoverAct } from './acts.js';
import { api, boardPage, canChange, cutShort, el, failedWith, notice, say, t, writeIn } from './shared.js';
import { current, write } from './board.js';
import { fileAddress, stickerImage } from './lists.js';
import { cardWindow, drawCard, openPopover, redrawFront, saveCard, when } from './card.js';
import { imageTypes } from './description.js';
import { photoLibrary } from './photo-library.js';
import { held } from './state.js';
import { icon } from '../card-icons.js';
import { drawRecentAttach } from './card-bar.js';
import { placeCardPopover } from './popover-place.js';
import { commentAbout } from './comments.js';

// A Plan card's attachments, cover and stickers (#1375, #1701).
// The attachment shown in the viewer (#1375), the files of each card being sent, and whether files are dragged over.
Object.assign(held, { viewing: null, droppingOver: false });
// The link being typed in the Attach popover, kept while the board is drawn again under it (a change by someone else).
Object.assign(held, { linkDraft: { url: '', text: '' } });
export const attaching = new Map();
export const ownStickers = JSON.parse(document.getElementById('stickers')?.textContent || '[]');
export const stickerWords = name => t(`sticker${name[0].toUpperCase()}${name.slice(1)}`);
/** The person's own uploaded stickers, read when the Stickers popover first opens. */
Object.assign(held, { myStickers: null });
const largestFile = 10 * 1024 * 1024;
const photosOffered = boardPage.dataset.photos === 'true';
const isImage = attachment => imageTypes.includes(attachment.type);
const inViewer = attachment => attachment.file && (isImage(attachment) || attachment.type === 'application/pdf');
const hostOf = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };
const sizeWords = bytes => bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
/** A file sent to the card: attached, or with `cover` made its cover. Refused at once when it is too large or, for a cover or a sticker, no image. */
function upload(card, file, { cover = false } = {}) {
  if (file.size > largestFile) { notice(t('fileTooLarge', file.name)); return; }
  if (cover && !imageTypes.includes(file.type)) { notice(t('notImage')); return; }
  const sending = attaching.get(card.id) ?? [];
  const one = { name: file.name || 'file' };
  attaching.set(card.id, [...sending, one]);
  say(t('uploading', one.name));
  drawCard();
  return saveCard(card, `/attachments${cover ? '?cover=true' : ''}`, 'POST', file, { draw: false,
    headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-Plan-Board-Upload': encodeURIComponent(one.name) } })
    .then(made => {
      attaching.set(card.id, (attaching.get(card.id) ?? []).filter(other => other !== one));
      if (made) say(''); else notice(t('uploadFailed', one.name));
      drawCard();
      return made?.attachment ?? null;
    });
}
/**
 * Files chosen, dropped or pasted together, sent one after another; those too large are named together, after the rest are
 * said on their way (#4281). Answers the id of each as the card's attachment, or null for one not sent.
 * @returns {Promise<(string|null)[]>}
 */
export function uploadAll(card, files) {
  const large = [...files].filter(file => file.size > largestFile);
  const sent = [...files].filter(file => !large.includes(file)).map(file => upload(card, file));
  if (large.length) notice(large.length === 1 ? t('fileTooLarge', large[0].name) : t('filesTooLarge', large.map(file => file.name).join(', ')));
  return Promise.all(sent);
}
/** A file picker that sends what is chosen. */
function picker(label, focus, chosen, accept) {
  const input = el('input', { type: 'file', class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true', accept, multiple: accept ? undefined : true,
    onchange: () => { const files = [...input.files]; input.value = ''; chosen(files); } });
  return el('span', { class: 'picker' }, input, el('button', { type: 'button', class: 'wide', 'data-focus': focus, text: label, onclick: () => input.click() }));
}

export function drawAttachments(card) {
  const sending = attaching.get(card.id) ?? [];
  // The files of its content are found there, under the version that holds them (#5840).
  const own = outside(card);
  if (!own.length && !sending.length) return null;
  const rowOf = attachment => {
    // An image's or a PDF's thumbnail is one more door to the viewer its name opens (#3613): the picture is what is clicked.
    const open = () => { held.viewing = { attachment: attachment.id }; held.popover = null; drawCard(); cardWindow.querySelector('.viewer')?.focus(); };
    const opens = !attachment.url && inViewer(attachment);
    // A thumbnail that opens is a button named as its name is; any other is a picture the name beside it says.
    const thumbOf = (attributes, ...inside) => opens
      ? el('button', { type: 'button', ...attributes, 'data-focus': `thumb-${attachment.id}`, 'aria-label': t('openAttachment', attachment.name), onclick: open }, ...inside)
      : el('span', { ...attributes, 'aria-hidden': 'true' }, ...inside);
    const thumb = attachment.url
      ? el('span', { class: 'thumb link', 'aria-hidden': 'true', text: hostOf(attachment.url).slice(0, 1).toUpperCase() })
      : isImage(attachment) ? thumbOf({ class: 'thumb' }, el('img', { src: fileAddress(attachment.file), alt: '', loading: 'lazy', decoding: 'async' }))
        : thumbOf({ class: 'thumb file', text: (attachment.name.split('.').pop() ?? '').slice(0, 4).toUpperCase() || 'FILE' });
    const name = attachment.url
      ? el('a', { href: attachment.url, target: '_blank', rel: 'noopener noreferrer', dir: 'auto', class: 'attachment-name', 'aria-label': t('visitLink', attachment.name), text: attachment.name })
      : opens
        ? el('button', { type: 'button', class: 'attachment-name', dir: 'auto', 'data-focus': `open-${attachment.id}`, 'aria-label': t('openAttachment', attachment.name), text: attachment.name, onclick: open })
        : el('a', { href: fileAddress(attachment.file, true), download: attachment.name, dir: 'auto', class: 'attachment-name', 'aria-label': t('downloadAttachment', attachment.name), text: attachment.name });
    const isCover = card.cover?.attachment === attachment.id;
    const meta = [attachment.url ? hostOf(attachment.url) : sizeWords(attachment.size), t('attachedOn', when(attachment.at))].join(' · ');
    return el('li', { class: 'attachment', 'data-attachment': attachment.id }, thumb,
      el('div', { class: 'attachment-text' }, name, el('p', { class: 'muted', text: meta }), isCover ? el('span', { class: 'cover-tag' }, icon('image', 12), t('cover')) : null),
      el('div', { class: 'attachment-acts' },
        attachment.file ? el('a', { class: 'act', href: fileAddress(attachment.file, true), download: attachment.name, 'aria-label': t('downloadAttachment', attachment.name), title: t('download'), text: '↓' }) : null,
        canChange && isImage(attachment) ? el('button', { type: 'button', class: 'act', 'data-focus': `cover-${attachment.id}`, text: isCover ? t('removeCover') : t('makeCover'),
          onclick: () => isCover ? setCover(card, null) : setCover(card, { attachment: attachment.id }) }) : null,
        // Comment on it (#3703): the comment box opens naming it, for anyone the board lets comment.
        held.board?.you?.mayComment ? el('button', { type: 'button', class: 'act', 'data-focus': `comment-${attachment.id}`, 'aria-label': t('commentOnAttachment', attachment.name),
          title: t('commentOnAttachment', attachment.name), text: t('commentAct'), onclick: () => commentAbout(attachment.url ? `[${attachment.name.replace(/[[\]]/g, '')}](${attachment.url.replace(/\(/g, '%28').replace(/\)/g, '%29')})` : `**${attachment.name.replace(/\*/g, '')}**`) }) : null,
        canChange ? el('button', { type: 'button', class: 'act', 'data-focus': `edit-${attachment.id}`, 'aria-label': t('editAttachment', attachment.name), title: t('editAttachment', attachment.name), text: '✎',
          onclick: () => { held.popover = 'attachment'; held.editing = { id: attachment.id, name: attachment.name, drawn: attachment.name, deleting: false }; drawCard(); writeIn(cardWindow.querySelector('.popover input')); } }) : null,
        canChange ? el('button', { type: 'button', class: 'act danger', 'data-focus': `delete-${attachment.id}`, 'aria-label': t('deleteAttachment', attachment.name), title: t('deleteAttachment', attachment.name), text: '×',
          onclick: () => { held.popover = 'attachment'; held.editing = { id: attachment.id, name: attachment.name, deleting: true }; drawCard(); cardWindow.querySelector('.popover .danger')?.focus(); } }) : null));
  };
  const links = own.filter(attachment => attachment.url).map(rowOf);
  const files = [...own.filter(attachment => !attachment.url).map(rowOf), ...sending.map(one => el('li', { class: 'attachment sending', 'aria-busy': 'true' },
    el('span', { class: 'thumb file', 'aria-hidden': 'true', text: '…' }), el('p', { dir: 'auto', text: t('uploading', one.name) })))];
  return el('section', { class: 'card-attachments card-section', 'aria-labelledby': 'card-attachments' },
    el('div', { class: 'card-section-head' }, icon('clip', 20), el('h3', { id: 'card-attachments', text: t('attachments') }),
      canChange ? el('button', { type: 'button', class: 'card-back-button', 'data-focus': 'attach', 'aria-haspopup': 'dialog', 'aria-expanded': String(held.popover === 'attach'), onclick: () => openPopover('attach') }, icon('plus'), el('span', { text: t('attachTitle') })) : null),
    el('div', { class: 'card-section-body' },
      links.length ? el('div', { class: 'attachment-group' }, el('h4', { text: t('links') }), el('ul', { class: 'attachments' }, links)) : null,
      files.length ? el('div', { class: 'attachment-group' }, el('h4', { text: t('files') }), el('ul', { class: 'attachments' }, files)) : null));
}

/** The card's attachments that no version of its content holds, nor its content now (content.js, #5840). */
const outside = card => { const inside = held.contentFiles?.(card); return inside?.size ? card.attachments.filter(one => !inside.has(one.id)) : card.attachments; };
/** What the viewer walks: the images and PDFs of Attachments, or a channel's pictures and videos in their order (`among`, #5840). */
const walked = card => { const { among } = held.viewing; return among ? among.map(id => card.attachments.find(one => one.id === id)).filter(one => one && (inViewer(one) || one.type === 'video/mp4')) : outside(card).filter(inViewer); };

/** The viewer: an image or a PDF of the card, or a channel's video, in place, with the ones before and after it. */
export function drawViewer(card) {
  const shown = walked(card);
  const at = shown.findIndex(one => one.id === held.viewing.attachment);
  if (at < 0) { held.viewing = null; return null; }
  const attachment = shown[at];
  const close = () => { const from = held.viewing?.from ?? 'open-'; held.viewing = null; drawCard(); (cardWindow.querySelector(`[data-focus="${from}${attachment.id}"]`) ?? cardWindow.querySelector('.card-window')).focus(); };
  return el('div', { class: 'viewer', role: 'dialog', 'aria-modal': 'true', 'aria-label': attachment.name, tabindex: '-1' },
    el('div', { class: 'viewer-head' }, el('h3', { dir: 'auto', text: attachment.name }),
      el('span', { class: 'muted', text: t('viewerOf', String(at + 1), String(shown.length)) }),
      el('a', { class: 'act', href: fileAddress(attachment.file, true), download: attachment.name, text: t('download') }),
      el('button', { type: 'button', class: 'close', 'aria-label': t('close'), text: '×', onclick: close })),
    el('div', { class: 'viewer-body' }, isImage(attachment)
      ? el('img', { src: fileAddress(attachment.file), alt: attachment.name })
      : attachment.type === 'video/mp4' ? el('video', { src: `${fileAddress(attachment.file)}?play`, controls: true, preload: 'metadata', 'aria-label': attachment.name })
      : el('iframe', { src: fileAddress(attachment.file), title: attachment.name })),
    shown.length > 1 ? el('div', { class: 'viewer-steps' },
      el('button', { type: 'button', text: t('previous'), onclick: () => stepViewer(card, -1) }),
      el('button', { type: 'button', text: t('next'), onclick: () => stepViewer(card, 1) })) : null);
}
export function stepViewer(card, step) {
  const shown = held.viewing ? walked(card) : [];
  const at = shown.findIndex(one => one.id === held.viewing?.attachment);
  if (at < 0 || shown.length < 2) return;
  held.viewing = { ...held.viewing, attachment: shown[(at + step + shown.length) % shown.length].id };
  drawCard();
  cardWindow.querySelector('.viewer')?.focus();
}

export function drawAttachPopover(card, shell) {
  const address = el('input', { type: 'url', dir: 'ltr', placeholder: 'https://', 'aria-label': t('linkAddress'), value: held.linkDraft.url });
  const text = el('input', { type: 'text', dir: 'auto', maxlength: '256', 'aria-label': t('linkDisplay'), value: held.linkDraft.text });
  const preview = el('div', { class: 'link-preview', 'aria-live': 'polite' });
  const error = el('p', { class: 'error', role: 'alert' });
  const show = () => {
    const typed = address.value.trim();
    let url = null;
    try { const read = new URL(typed); if (read.protocol === 'http:' || read.protocol === 'https:') url = read; } catch {}
    preview.replaceChildren(...(url ? [el('span', { class: 'field-name', text: t('linkPreview') }),
      el('div', { class: 'attachment' }, el('span', { class: 'thumb link', 'aria-hidden': 'true', text: url.hostname.replace(/^www\./, '').slice(0, 1).toUpperCase() }),
        el('div', { class: 'attachment-text' }, el('p', { class: 'attachment-name', dir: 'auto', text: text.value.trim() || url.href }), el('p', { class: 'muted', dir: 'ltr', text: url.hostname.replace(/^www\./, '') })))] : []));
  };
  // Typing what is not a link searches Recent (#3703, TRELLO-GAPS b/card-popovers): its list is narrowed in place.
  // Its height changes, so the popover stands again under its button (#2905), on a phone too (#3703's review).
  const narrow = () => { const recent = cardWindow.querySelector('.recent-attach'); if (recent) { recent.replaceWith(drawRecentAttach(card)); placeCardPopover(cardWindow.firstElementChild); } };
  address.addEventListener('input', () => { held.linkDraft.url = address.value; show(); narrow(); });
  text.addEventListener('input', () => { held.linkDraft.text = text.value; show(); });
  show();
  const insert = () => {
    const typed = address.value.trim();
    try { const read = new URL(typed); if (read.protocol !== 'http:' && read.protocol !== 'https:') throw new Error(); }
    catch { error.textContent = t('linkInvalid'); address.focus(); return; }
    held.popover = null;
    held.linkDraft = { url: '', text: '' };
    saveCard(card, '/attachments', 'POST', { url: typed, name: text.value.trim() }).then(made => { if (!made) notice(t('linkInvalid')); });
    cardWindow.querySelector('[data-focus="attach-action"]')?.focus();
  };
  for (const field of [address, text]) field.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); insert(); } });
  return shell(t('attachTitle'),
    picker(t('chooseFile'), 'choose-file', files => { held.popover = null; uploadAll(card, files); }),
    el('p', { class: 'hint needs-keys', text: t('dropHint') }),
    el('label', { class: 'field' }, t('linkAddress'), address),
    el('label', { class: 'field' }, t('linkDisplay'), text),
    preview, error,
    el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', text: t('insert'), onclick: insert })),
    // What the person opened or attached lately, to attach in one press (#2551).
    drawRecentAttach(card));
}

/** An attachment renamed, or deleted once the person confirms. */
export function drawAttachmentPopover(card, shell, close) {
  const attachment = card.attachments.find(one => one.id === held.editing.id);
  if (!attachment) { held.editing = null; return null; }
  if (held.editing.deleting) {
    return shell(t('deleteAttachmentTitle'), el('p', { text: t('deleteAttachmentSaid') }),
      el('div', { class: 'row' }, el('button', { type: 'button', class: 'danger', text: t('deleteButton'), onclick: () => {
        card = current(card);
        card.attachments = card.attachments.filter(one => one.id !== attachment.id);
        if (card.cover?.attachment === attachment.id) card.cover = null;
        held.popover = null; held.editing = null;
        saveCard(card, '', 'DELETE', undefined, { path: () => `attachments/${attachment.id}` });
        redrawFront(card);
        cardWindow.querySelector('.card-window')?.focus();
      } }), el('button', { type: 'button', text: t('cancel'), onclick: close })));
  }
  const name = el('input', { type: 'text', value: held.editing.name, maxlength: '256', dir: 'auto', 'aria-label': t('attachmentName') });
  name.addEventListener('input', () => { held.editing.name = name.value; });
  const save = () => {
    const said = name.value.replace(/\s+/g, ' ').trim(), opened = held.editing.drawn ?? attachment.name;
    if (!said) { notice(t('nameMissing')); return; }
    held.popover = null; held.editing = null;
    const now = current(card), named = now.attachments.find(one => one.id === attachment.id) ?? attachment;
    // Only a name the person changed from the one drawn as the form opened is saved: an untouched form, drawn again since,
    // leaves a newer name another person gave.
    if (said !== opened) { named.name = said; saveCard(now, '', 'PATCH', { name: said }, { path: () => `attachments/${attachment.id}` }); }
    else drawCard();
    cardWindow.querySelector(`[data-focus="edit-${attachment.id}"]`)?.focus();
  };
  name.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); save(); } });
  return shell(t('editAttachmentTitle'), el('label', { class: 'field' }, t('attachmentName'), name),
    el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', text: t('save'), onclick: save }), el('button', { type: 'button', text: t('cancel'), onclick: close })));
}

/**
 * The card's cover set (an image attachment, a colour, a photo of the library, a size) or taken off, at once on the
 * page. A photo is sent by its id alone, which the gate reads from the library before the Add-on keeps it.
 */
function setCover(card, cover) {
  card = current(card);
  let saving;
  if (cover === null) { card.cover = null; saving = saveCard(card, '/cover', 'DELETE'); }
  else {
    const photo = cover.photo ?? null;
    const size = cover.size ?? card.cover?.size ?? 'half';
    card.cover = cover.size && !cover.attachment && !cover.colour && !photo ? { ...card.cover, size }
      : { attachment: cover.attachment ?? null, colour: cover.colour ?? null, ...(photo ? { photo } : {}), size };
    saving = saveCard(card, '/cover', 'PUT', photo ? undefined : cover, photo ? { headers: { 'X-Plan-Board-Photo': photo.id } } : undefined);
  }
  redrawFront(card);
  return saving;
}
const coverColours = ['green', 'amber', 'red', 'violet', 'blue', 'sky', 'teal', 'rose', 'indigo', 'slate'];
/** The card the Cover popover is drawn for, whose chosen photo the library marks. */
let coverCard = null;
/** The library's photos, chosen as the card's cover (#1775): the gate reads the photo from the library first. */
const coverPhotos = photoLibrary({
  id: 'cover-photo',
  redraw: () => drawCard(),
  chosen: () => coverCard?.cover?.photo?.id ?? null,
  choose: photo => { if (coverCard) setCover(coverCard, { photo }).then(made => { if (made) say(t('coverPhotoChosen', photo.by)); }); },
});
/** The Cover popover opened: the library's newest photos are shown before anything is searched. */
export function openCoverPhotos() { if (photosOffered) coverPhotos.open(); }
export function drawCoverPopover(card, shell) {
  coverCard = card;
  const images = card.attachments.filter(isImage);
  const sizes = el('div', { class: 'cover-sizes', role: 'radiogroup', 'aria-label': t('coverSize') }, ['half', 'full'].map(size => el('button', { type: 'button', role: 'radio',
    class: `cover-size ${size}`, 'data-focus': `size-${size}`, 'aria-checked': String(card.cover?.size === size), disabled: !card.cover,
    // Opened, the keyboard is on the choices at its head, not on the photos' search far down it (#5455).
    'data-first': card.cover?.size === size,
    title: card.cover ? undefined : t('coverNeedsOne'), text: t(size === 'half' ? 'coverHalf' : 'coverFull'),
    onclick: () => { setCover(card, { size }); cardWindow.querySelector(`[data-focus="size-${size}"]`)?.focus(); } })));
  const swatches = el('div', { class: 'colours cover-colours', role: 'radiogroup', 'aria-label': t('coverColours') }, coverColours.map((colour, index) => el('button', { type: 'button', role: 'radio',
    class: 'swatch', 'data-first': !card.cover && !index, 'data-colour': colour, 'data-focus': `colour-${colour}`, 'aria-checked': String(card.cover?.colour === colour), 'aria-label': t(`colour${colour[0].toUpperCase()}${colour.slice(1)}`),
    title: t(`colour${colour[0].toUpperCase()}${colour.slice(1)}`), onclick: () => { setCover(card, { colour }); cardWindow.querySelector(`[data-focus="colour-${colour}"]`)?.focus(); } })));
  const pictures = images.length ? el('div', { class: 'cover-images', role: 'radiogroup', 'aria-label': t('coverAttachments') }, images.map(image => el('button', { type: 'button', role: 'radio',
    class: 'cover-image', 'data-focus': `image-${image.id}`, 'aria-checked': String(card.cover?.attachment === image.id), 'aria-label': image.name, title: image.name,
    onclick: () => { setCover(card, { attachment: image.id }); cardWindow.querySelector(`[data-focus="image-${image.id}"]`)?.focus(); } }, el('img', { src: fileAddress(image.file), alt: '', loading: 'lazy', decoding: 'async' })))) : null;
  return shell(t('cover'),
    el('p', { class: 'field-name', text: t('coverSize') }), sizes,
    card.cover ? el('button', { type: 'button', class: 'wide', 'data-focus': 'remove-cover', text: t('removeCover'), onclick: () => { setCover(card, null); cardWindow.querySelector('.popover button')?.focus(); } }) : null,
    el('p', { class: 'field-name', text: t('coverColours') }), swatches,
    pictures && el('p', { class: 'field-name', text: t('coverAttachments') }), pictures,
    picker(t('uploadCover'), 'upload-cover', files => { if (files[0]) upload(card, files[0], { cover: true }); }, imageTypes.join(',')),
    photosOffered ? coverPhotos.draw() : null,
    drawPopoverAct(card, 'cover', () => { held.popover = null; held.popoverFor = null; drawCard(); }));
}

/**
 * The person's own uploaded stickers, read once, then kept as they upload and delete; `drawn` draws whatever else shows
 * them once they are read (the board menu's Stickers panel, #2448).
 */
const stickersWaiting = new Set();
const stickerReads = readOrder();
/** Whichever read of them landed last tells everyone who waits for one. */
const stickersTold = () => { const all = [...stickersWaiting]; stickersWaiting.clear(); for (const one of all) one(); };
export function readMyStickers(drawn = () => {}) {
  if (!canChange) return;
  // A read on its way tells everyone who asked during it; one done already has nothing to tell.
  if (held.myStickers !== null && held.myStickersRead) return;
  stickersWaiting.add(drawn);
  if (held.myStickers !== null) return;
  held.myStickers = [];
  held.myStickersRead = false;
  // An upload that finished while the list was on its way is kept: the list may have been read before it.
  stickerReads.ask(() => api('GET', 'me/stickers'), read => {
    const uploaded = (held.myStickers ?? []).filter(one => !read.some(known => known.id === one.id));
    held.myStickers = [...uploaded, ...read];
    held.myStickersRead = true;
    if (held.popover === 'stickers') drawCard();
    stickersTold();
  }, () => { held.myStickers = null; stickersTold(); });
}
/**
 * A sticker placed on a card front: from the open card's Stickers popover, near the middle of the front, or from the board
 * menu's Stickers panel (#2448) where it was dropped (`at`, in hundredths across and down). One record either way.
 */
export function placeSticker(card, chosen, at = null) {
  // Placed near the middle of the front, a little to one side and turned a little, as a hand would stick it.
  card = current(card);
  const sticker = { id: `pending-${++held.pending}`, ...chosen, x: at ? at.x : Math.round(30 + Math.random() * 40), y: at ? at.y : Math.round(30 + Math.random() * 40), rotate: Math.round(Math.random() * 30 - 15) };
  if (card.stickers.length >= 30) { notice(t('tooManyStickers')); return false; }
  card.stickers.push(sticker);
  redrawFront(card);
  saveCard(card, '/stickers', 'POST', { ...(chosen.sticker ? { sticker: chosen.sticker } : { upload: chosen.upload }), x: sticker.x, y: sticker.y, rotate: sticker.rotate });
  return true;
}
function turnSticker(card, sticker, by) {
  card = current(card);
  sticker = card.stickers.find(one => one.id === sticker.id) ?? sticker;
  if (sticker.id.startsWith('pending-')) return;
  const rotate = ((sticker.rotate + by + 540) % 360) - 180;
  sticker.rotate = rotate;
  redrawFront(card);
  saveCard(card, '', 'PATCH', { rotate }, { path: () => `stickers/${sticker.id}` });
}
function nudgeSticker(card, sticker, byX, byY) {
  card = current(card);
  sticker = card.stickers.find(one => one.id === sticker.id) ?? sticker;
  if (sticker.id.startsWith('pending-')) return;
  const x = Math.min(100, Math.max(0, sticker.x + byX)), y = Math.min(100, Math.max(0, sticker.y + byY));
  if (x === sticker.x && y === sticker.y) return;
  Object.assign(sticker, { x, y });
  redrawFront(card);
  saveCard(card, '', 'PATCH', { x, y }, { path: () => `stickers/${sticker.id}` });
}
export function drawStickersPopover(card, shell) {
  const label = sticker => {
    if (sticker.sticker) return stickerWords(sticker.sticker);
    const mine = (held.myStickers ?? []).findIndex(one => one.file === sticker.file);
    return mine >= 0 ? t('yourSticker', String(mine + 1)) : t('uploadedSticker');
  };
  const own = el('ul', { class: 'sticker-grid' }, ownStickers.map(name => el('li', {}, el('button', { type: 'button', class: 'sticker-pick', 'data-focus': `sticker-${name}`,
    'aria-label': t('placeSticker', stickerWords(name)), title: stickerWords(name), onclick: () => placeSticker(card, { sticker: name, file: null }) }, el('img', { src: `stickers/${name}.svg`, alt: '' })))));
  const mine = held.myStickers?.length ? el('ul', { class: 'sticker-grid' }, held.myStickers.map((upload, index) => el('li', { class: 'mine' },
    el('button', { type: 'button', class: 'sticker-pick', 'data-focus': `mine-${upload.id}`, 'aria-label': t('placeSticker', t('yourSticker', String(index + 1))),
      onclick: () => placeSticker(card, { upload: upload.id, sticker: null, file: upload.file }) }, el('img', { src: fileAddress(upload.file), alt: '' })),
    el('button', { type: 'button', class: 'act danger', 'aria-label': t('deleteYourSticker', t('yourSticker', String(index + 1))), text: '×', onclick: () => {
      held.myStickers = held.myStickers.filter(one => one !== upload);
      for (const one of held.board.lists.flatMap(list => list.cards)) { const before = one.stickers.length; one.stickers = one.stickers.filter(placed => placed.file !== upload.file); if (one.stickers.length !== before) redrawFront(one); }
      write('DELETE', `me/stickers/${upload.id}`);
      drawCard();
    } })))) : null;
  const placed = card.stickers.length ? el('ul', { class: 'placed' }, card.stickers.map(sticker => el('li', {},
    el('img', { src: stickerImage(sticker), alt: '', style: `transform: rotate(${sticker.rotate}deg)` }), el('span', { text: label(sticker) }),
    // Moved without dragging too: a step of 5 hundredths of the front each way.
    ...[['moveLeft', -5, 0, '←'], ['moveRight', 5, 0, '→'], ['moveUp', 0, -5, '↑'], ['moveDown', 0, 5, '↓']].map(([words, x, y, arrow]) =>
      el('button', { type: 'button', class: 'act', 'data-focus': `${words}-${sticker.id}`, 'aria-label': t(words, label(sticker)), text: arrow,
        onclick: () => { nudgeSticker(card, sticker, x, y); drawCard(); cardWindow.querySelector(`[data-focus="${words}-${sticker.id}"]`)?.focus(); } })),
    el('button', { type: 'button', class: 'act', 'data-focus': `left-${sticker.id}`, 'aria-label': t('turnLeft', label(sticker)), text: '↺', onclick: () => { turnSticker(card, sticker, -15); drawCard(); cardWindow.querySelector(`[data-focus="left-${sticker.id}"]`)?.focus(); } }),
    el('button', { type: 'button', class: 'act', 'data-focus': `right-${sticker.id}`, 'aria-label': t('turnRight', label(sticker)), text: '↻', onclick: () => { turnSticker(card, sticker, 15); drawCard(); cardWindow.querySelector(`[data-focus="right-${sticker.id}"]`)?.focus(); } }),
    el('button', { type: 'button', class: 'act danger', 'aria-label': t('takeOffSticker', label(sticker)), text: '×', disabled: sticker.id.startsWith('pending-'), onclick: () => {
      // One still being placed has no id of its own yet: it is taken off once it has.
      if (sticker.id.startsWith('pending-')) return;
      const now = current(card);
      now.stickers = now.stickers.filter(one => one.id !== sticker.id);
      saveCard(now, '', 'DELETE', undefined, { path: () => `stickers/${sticker.id}` });
      redrawFront(now);
      cardWindow.querySelector('.popover button')?.focus();
    } })))) : el('p', { class: 'hint', text: t('noStickersHere') });
  return shell(t('stickers'),
    el('h4', { text: t('onThisCard') }), placed,
    el('h4', { text: t('ownStickers') }), own,
    el('h4', { text: t('yourStickers') }), mine,
    picker(t('uploadSticker'), 'upload-sticker', files => {
      const file = files[0];
      if (!file) return;
      if (!imageTypes.includes(file.type)) { notice(t('notImage')); return; }
      if (file.size > largestFile) { notice(t('fileTooLarge', file.name)); return; }
      (async () => {
        let made;
        try { made = await api('POST', 'me/stickers', file, false, { 'Content-Type': file.type, 'X-Plan-Board-Upload': encodeURIComponent(file.name) }); }
        catch (error) { notice(failedWith(error)); return; }
        // Saved with its answer cut (#3618): the person's stickers are read back, the new one among them, rather than one
        // with no file put in the shared list.
        if (!cutShort(made)) held.myStickers = [made, ...(held.myStickers ?? [])];
        else {
          try {
            // An upload that finished while this read was on its way is kept, as the first read keeps one (readMyStickers).
            const taken = await stickerReads.take(() => api('GET', 'me/stickers'));
            if (taken) {
              held.myStickers = [...(held.myStickers ?? []).filter(one => !taken.answer.some(known => known.id === one.id)), ...taken.answer];
              held.myStickersRead = true;
              stickersTold();
            }
          }
          catch { notice(t('changeCutShort')); return; }
        }
        if (held.popover === 'stickers') drawCard();
      })();
    }, imageTypes.join(',')));
}

