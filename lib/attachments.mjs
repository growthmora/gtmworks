// Files and reference images on a card's messages. The limits match the agent API's uploads.
export const maxFiles = 5;
export const maxBytes = 20 * 1024 * 1024;

// Only these raster types are shown in the page. Anything else (a page, a vector image, a script) is downloaded,
// because a file a person uploaded must never run on our own origin.
const thumbnails = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
/** @param {string} type */
export const isThumbnail = type => thumbnails.includes(type);

// The video and audio types a Conversation's reply plays (#2481). Only its own file route asks for them to be served
// inline (`media`): no other file a person or an Agent put on a card or in a Library is ever played on this origin.
const playable = ['video/mp4', 'video/webm', 'video/quicktime', 'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/ogg'];
/** @param {string} type */
export const isPlayable = type => playable.includes(type);

/** @param {{name: string, content_type: string}} file @param {{media?: boolean}} [options] */
export function attachmentHeaders({ name, content_type }, { media = false } = {}) {
 const played = media && isPlayable(content_type);
 const inline = isThumbnail(content_type) || played;
 // RFC 5987: percent-encode every character a header value could mistake for syntax.
 const encoded = encodeURIComponent(name).replace(/['()*]/g, character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
 return {
  'Content-Type': inline ? content_type : 'application/octet-stream',
  'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encoded}`,
  'X-Content-Type-Options': 'nosniff',
  // A video or sound opened on its own page is a media document that loads itself: `default-src 'none'` would stop it.
  'Content-Security-Policy': played ? "sandbox; default-src 'none'; media-src 'self'" : "sandbox; default-src 'none'",
  'Cache-Control': 'private, no-store',
 };
}

// An empty file is its own problem, never one too large (#1586): a phone hands one over for a photo still downloading
// from its cloud library, or a download that was cut, and the line says so.
/** @param {{size: number}[]} files @returns {'count' | 'empty' | 'size' | null} */
export function filesProblem(files) {
 if (files.length > maxFiles) return 'count';
 if (files.some(file => file.size < 1)) return 'empty';
 if (files.some(file => file.size > maxBytes)) return 'size';
 return null;
}

// The Engine's own request limit (gateway/platforms/api_server.py `MAX_REQUEST_BYTES`, the pinned v0.23.0): one Run's
// body, its images included, is at most this many bytes.
export const maxRequestBytes = 10_000_000;

// Whether a request's body must be refused before it is read: a request without a Content-Length header (a chunked
// multipart form never has one) says nothing about how much it would read, so it is refused as one past the limit; a
// length that is not plain digits, or is past `max`, is refused too. `max` is the route's own limit, in bytes.
/** @param {string|null|undefined} contentLength @param {number} max @returns {boolean} */
export function bodyLengthRefused(contentLength, max) {
 if (typeof contentLength !== 'string' || !/^\d+$/.test(contentLength)) return true;
 const length = Number(contentLength);
 return !Number.isSafeInteger(length) || length > max;
}
// The image kinds the Engine reads in a Run (#155). A file of another kind has no part on its API, so it is refused
// before anything is stored.
export const imageTypes = thumbnails;

// Base64 carries four bytes for every three, padded to a whole group.
const base64Length = size => Math.ceil(size / 3) * 4;
const textBytes = text => new TextEncoder().encode(text).length;

// Why a chosen image, or a set of them, cannot go with a message, in the catalogue's words: the one line a Conversation's
// composer reads under the box, and the refusal its route answers (#155, #156).
/** @param {'type' | 'count' | 'size' | 'empty' | 'request'} problem @returns {string} */
export function fileRefusal(problem) {
 return problem === 'type' ? 'attachTypeRefused' : problem === 'count' ? 'attachCountRefused' : problem === 'size' ? 'attachSizeRefused' : problem === 'empty' ? 'attachEmptyRefused' : 'attachRequestRefused';
}

// What is wrong with the images chosen for a Conversation's message (#155), before anything is stored or sent: a file
// that is not one of the image kinds the Agent reads ('type'), more than maxFiles ('count'), an empty one ('empty'), one
// past the per-file size ('size'), or a message whose text and base64 images would pass the Engine's request limit
// ('request'). null when it can go. The image-only box's pick asks this function; a Turn's files ask turnFilesProblem
// below, and its route answers that, so the line a person reads and the refusal they get are one rule.
/** @param {{name?: string, size: number, content_type?: string, type?: string}[]} files @param {string} [text] @returns {'type' | 'count' | 'empty' | 'size' | 'request' | null} */
export function conversationFilesProblem(files, text = '') {
 const typed = files.map(file => ({ size: file.size, type: file.content_type || file.type || '' }));
 const problem = filesProblem(typed);
 if (problem) return problem;
 if (typed.some(file => !isThumbnail(file.type))) return 'type';
 const images = typed.reduce((sum, file) => sum + `data:${file.type};base64,`.length + base64Length(file.size), 0);
 return images + textBytes(text) > maxRequestBytes ? 'request' : null;
}

// A Turn on the Engine's own socket (#1494, docs/engine-probes/conversation-socket.md section 18) takes any kind of file,
// the Engine's own way: an image's bytes with image.attach_bytes, any other file (a PDF, a spreadsheet, a document, a
// large paste) with file.attach, whose `@file:` reference heads the Turn's words, and a link as an `@url:` reference
// there, which the Engine fetches as context. The box's limits stay the product's: maxFiles a message and maxBytes a
// file, each under the Engine's own (25 MB an image, 256 MB any other file). A message is one request to gtmworks, which
// the app's proxy passes on whole up to libraryUploadLimit (next.config.mjs): its files and words together are at
// most that. A link is a reference, not an upload: it does not count toward maxFiles, and a message names at most
// maxLinks, so its references stay under the 16 the Engine expands in one message.
import { libraryUploadLimit } from './library-rules.mjs';
export const turnRequestBytes = libraryUploadLimit;
export const maxLinks = 10;
// The most Conversations one message links (#1505, lib/conversation-links.mjs). They are references, so they do not count
// toward a message's files.
export const maxLinkedChats = 5;
// A paste longer than this many characters goes in the box as one "Pasted content" attachment, a text file, not into
// the words (Hermes Desktop's own threshold, apps/desktop/src/app/chat/composer/large-paste.ts).
export const pasteAttachChars = 3000;
// The room a form's own fields and boundaries take beside the files, in a message's request.
const formRoom = 64 * 1024;

// A Turn on the Engine's socket takes any file, so its lines name files, not images. An empty file reads the same line
// in both boxes: it names a file.
/** @param {'count' | 'size' | 'empty' | 'request'} problem @returns {string} */
export const turnFileRefusal = problem => problem === 'count' ? 'attachFilesCountRefused' : problem === 'size' ? 'attachFilesSizeRefused' : problem === 'empty' ? 'attachEmptyRefused' : 'attachFilesRequestRefused';

/** Whether a Turn's file goes as an image (one of the raster kinds the page draws) or as a file. @param {string} type */
export const turnFileKind = type => isThumbnail(type) ? 'image' : 'file';

// What is wrong with the files chosen for a Turn's message, before anything is sent: more than maxFiles ('count'), an
// empty one ('empty'), one past maxBytes ('size'), or files and words past the request gtmworks takes ('request'). null when it can go.
// Any kind of file goes. The composer and the route ask this same function.
/** @param {{size: number}[]} files @param {string} [text] @returns {'count' | 'empty' | 'size' | 'request' | null} */
export function turnFilesProblem(files, text = '') {
 const problem = filesProblem(files);
 if (problem) return problem;
 const total = files.reduce((sum, file) => sum + file.size, 0) + textBytes(text) + formRoom;
 return total > turnRequestBytes ? 'request' : null;
}

// A link a person attaches: an http or https address with a host, as typed, at most 2,000 characters. It goes to the
// Engine as an `@url:` reference, so it holds no space; one with a character the reference would need quoted is wrapped
// in a quote it does not hold (agent/context_references.py format_reference_value), and one holding all three quotes,
// which nothing could wrap, is not taken. null when it is no such link.
/** @param {unknown} value @returns {string | null} */
export function attachedLink(value) {
 if (typeof value !== 'string') return null;
 const link = value.trim();
 if (!link || link.length > 2000 || /\s/.test(link) || !/^https?:\/\//i.test(link) || ['`', '"', "'"].every(quote => link.includes(quote))) return null;
 try { const url = new URL(link); return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname ? link : null; } catch { return null; }
}
/** The `@url:` reference of a link `attachedLink` took. @param {string} link */
// It is also quoted when it ends in what the Engine takes off the end of a bare value (`,.;!?`,
// _strip_trailing_punctuation), so the link reaches it whole.
export function linkReference(link) {
 if (!/[()[\]{}<>"'`]/.test(link) && !/[,.;!?]$/.test(link)) return `@url:${link}`;
 const quote = ['`', '"', "'"].find(each => !link.includes(each));
 return `@url:${quote}${link}${quote}`;
}
// A link as it is named on its tile and chip: its address without the scheme.
/** @param {string} link */
export const linkLabel = link => link.replace(/^https?:\/\//i, '');
// The value of an `@file:` or `@url:` reference, as the Engine reads one (agent/context_references.py): a run of
// characters with no space, or a value wrapped in a quote it does not hold; `referenceValue` takes the quote off.
export const referencePattern = '(`[^`\\n]+`|"[^"\\n]+"|\'[^\'\\n]+\'|\\S+)';
/** @param {string} value */
export const referenceValue = value => /^([`"']).*\1$/.test(value) ? value.slice(1, -1) : value;
// A large paste's file name, as Hermes Desktop names one (electron/composer-paste.ts): the thread reads a file of this
// name back as "Pasted content", not by its name.
/** @param {Date} at @param {string} tag a few letters or digits of the browser's own */
export const pastedContentName = (at, tag) => `pasted_content_${at.toISOString().slice(0, 19).replace(/\D/g, '').replace(/^(\d{8})/, '$1_')}_${tag}.txt`;
// An image the Engine staged for a Turn (image.attach_bytes, probe line 18.1): written by `mkstemp` as `upload_<random>`
// with the image's own extension, in a profile's `images/` folder, and named so by the `@image:` line it adds after a
// person's words (18.18). Only such a path is read as an image; any other `@image:` line is words.
const engineImage = /^\/(?:[\w.-]+\/)*images\/upload_\w+\.(?:png|jpe?g|gif|webp)$/i;
export const engineImagePath = path => engineImage.test(path) && !path.split('/').includes('..');
export const pastedContent = /(?:^|[\\/])pasted_content_[\w-]+\.txt$/;

// The lines the Engine writes after a person's words for the images sent with them (docs/engine-probes/conversation-socket.md,
// part 18), read by `imagesAfter` alone, so the thread, a send's row and a retry's words never read them apart (#5653):
// - a Turn's: one `@image:<path>` line naming each image it staged (#1494), then, when the model reads images itself, one
//   placeholder line for each;
// - a Run's (#1316, gateway/session_api_media.py restore_api_images), and a Turn's request restated as the session was summed up: a
//   blank line, one `[Image attached at: <path>]` line for each, then one placeholder line for each.
// Any other count or order is a person's own words.
const imageHintLine = /^\[Image attached at: (.+)\]$/;
const placeholderLine = /^(?:\[screenshot(?: detail=(?:low|high|auto))?\]|\[image\])$/;
/** @param {string} path */
export const imageLine = path => `@image:${path}`;
const imageRefLine = new RegExp(`^@image:${referencePattern}$`);
/** A person's words and the images named after them, in order, or null when no such lines end the text.
 * @param {string} text
 * @param {{turns?:(path:string)=>boolean,runs?:(path:string)=>boolean}} [may] which path may be an image: on a Turn's line, only
 * one the Engine staged unless told otherwise; on the other's, any. A line above that names one that may not is words.
 * @returns {{words:string,images:string[]}|null} */
export function imagesAfter(text, { turns = engineImagePath, runs = () => true } = {}) {
 const lines = text.split('\n'); let placeholders = 0;
 while (lines.length && placeholderLine.test(lines[lines.length - 1])) { lines.pop(); placeholders++; }
 /** @type {(line:RegExp,may:(path:string)=>boolean)=>string[]} */
 const taken = (line, may) => {
  /** @type {string[]} */ const paths = [];
  for (let found = line.exec(lines.at(-1) ?? ''); found; found = line.exec(lines.at(-1) ?? '')) { const path = line === imageRefLine ? referenceValue(found[1]) : found[1]; if (!may(path)) break; paths.unshift(path); lines.pop(); }
  return paths;
 };
 const staged = taken(imageRefLine, turns);
 if (staged.length) return !placeholders || placeholders === staged.length ? { words: lines.join('\n'), images: staged } : null;
 const named = taken(imageHintLine, runs);
 if (!named.length || placeholders !== named.length || lines.length < 2 || lines.at(-1) !== '') return null;
 lines.pop();
 return { words: lines.join('\n'), images: named };
}
// Whether a person's words would read back as an image attached to their message (#1632): their last line is one of
// those lines, as the thread would take it. The pinned Engine keeps no record binding an image to its row beside the
// row's text (docs/engine-probes/conversation-socket.md line 18.18), so the marker is made one only the Engine writes:
// gtmworks, the one client that sends a person's words into a Conversation's session, refuses such words before
// anything is sent. Trailing blank lines and spaces are left out, in case the words are trimmed on their way. A last line of
// `[image]` is ordinary words unless the lines above it make it a marker (#5653).
/** @param {string} text @returns {boolean} */
export function imageMarkerWords(text) {
 const said = String(text).trimEnd().replace(/\r$/gm, ''); const last = said.split('\n').at(-1) ?? '';
 return imageHintLine.test(last) || last !== '[image]' && placeholderLine.test(last) || !!imagesAfter(said);
}
// The refusal of such words, in the catalogue's words: the line the box shows under them, which stay there.
export const imageMarkerRefusal = 'conversationImageMarkerRefused';

// What the Agent is told when a person answers its question with files, links or linked Conversations and no words (#5400): the
// Engine takes an answer in words alone, and one that only names files would not say it is the answer. Never drawn as theirs.
export const answerAlone = 'My answer is in what is attached.';
