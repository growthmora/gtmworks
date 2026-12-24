import { isThumbnail } from './attachments.mjs';

// A file of an Agent's Library opened in the read-only preview (#195): what the dialog may draw, and how a CSV is cut
// into rows. The decision is made from the Engine's own type for the file, and a name only where the Engine hands back
// no useful type. A vector image, a page and a script are never drawn: they are downloaded, as `lib/attachments.mjs`
// already keeps every non-raster type off this origin. An Excel workbook is a `sheet`, read from its bytes (#1641).
const textTypes = ['text/plain', 'text/markdown', 'text/x-markdown'];
const tableTypes = ['text/csv'];
const sheetTypes = ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
const textExtensions = ['txt', 'md', 'markdown'];
const tableExtensions = ['csv'];
const sheetExtensions = ['xlsx'];
const extensionOf = name => (/\.([A-Za-z0-9]+)$/.exec(name)?.[1] ?? '').toLowerCase();
// The picture type a file's own name gives it, where the Engine's type is not at hand (a Library row carries a name
// only), and '' for a name that is not a raster the page draws.
const pictures = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
/**
 * The raster type a file's name carries, or '' for anything else (a page, a vector image, a script): the same list
 * `isThumbnail` keeps, decided from the name where no Engine type came with the row.
 * @param {string} name
 * @returns {string}
 */
export function pictureType(name) { return pictures[extensionOf(name)] ?? ''; }

// The video and audio types a reply's file is played as (#2481), by its name: the Conversation draws them as a player and
// its file route serves them inline with their own type, and nothing else is ever served as media.
const videos = { mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime' };
const sounds = { mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg' };
/** The video type a file's name carries, or ''. @param {string} name @returns {string} */
function videoType(name) { return videos[extensionOf(name)] ?? ''; }
/** The audio type a file's name carries, or ''. @param {string} name @returns {string} */
function audioType(name) { return sounds[extensionOf(name)] ?? ''; }
/**
 * What a reply's file is drawn as, from its name: an `image` (png, jpg, jpeg, webp, gif), a `video` (mp4, webm, mov), an
 * `audio` (mp3, m4a, wav, ogg), or `file`, a chip to download.
 * @param {string} name @returns {'image'|'video'|'audio'|'file'}
 */
export function replyMediaKind(name) { return pictureType(name) ? 'image' : videoType(name) ? 'video' : audioType(name) ? 'audio' : 'file'; }
/** The type a reply's file is served with: its picture, video or audio type by its name, else ''. @param {string} name @returns {string} */
export const replyMediaType = name => pictureType(name) || videoType(name) || audioType(name);

/**
 * The body a file gets in the preview: `image` for the raster types drawn inline, `text` for plain text and Markdown,
 * `table` for a CSV, `sheet` for an Excel workbook's first sheet, and `none` for everything else — its icon and a
 * Download, with no content of it in the answer.
 * @param {string} name @param {string} type
 * @returns {'image'|'text'|'table'|'sheet'|'none'}
 */
export function filePreviewKind(name, type) {
 if (isThumbnail(type)) return 'image';
 if (tableTypes.includes(type) || tableExtensions.includes(extensionOf(name))) return 'table';
 if (sheetTypes.includes(type) || sheetExtensions.includes(extensionOf(name))) return 'sheet';
 if (textTypes.includes(type) || textExtensions.includes(extensionOf(name))) return 'text';
 return 'none';
}

/**
 * A CSV's rows, the first `most` of them: one record a line, fields split on commas with a quoted field kept as one,
 * and a doubled quote inside it read as one quote. A carriage return at a line's end is dropped, and so is a byte-order
 * mark at the text's very start, which a CSV written for Excel carries so Excel reads its Arabic right (#1605). With
 * `skipBlank`, a line with nothing on it is no row, while a record of one empty quoted field ("") stays one (#1604).
 * @param {string} text @param {number} [most] @param {{skipBlank?:boolean}} [options]
 * @returns {string[][]}
 */
export function csvRows(text, most = 8, { skipBlank = false } = {}) {
 const rows = []; let row = []; let field = ''; let quoted = false; let quotes = false;
 for (let at = text.startsWith('\uFEFF') ? 1 : 0; at < text.length; at++) {
  const character = text[at];
  if (quoted) {
   if (character === '"' && text[at + 1] === '"') { field += '"'; at++; }
   else if (character === '"') quoted = false;
   else field += character;
  } else if (character === '"') { quoted = true; quotes = true; }
  else if (character === ',') { row.push(field); field = ''; }
  else if (character === '\n' || character === '\r') {
   if (character === '\r' && text[at + 1] === '\n') at++;
   const blank = skipBlank && !quotes && !row.length && field === '';
   row.push(field); field = ''; quotes = false;
   if (!blank) rows.push(row);
   row = [];
   if (rows.length >= most) return rows;
  } else field += character;
 }
 if (field !== '' || row.length || (skipBlank && quotes)) { row.push(field); rows.push(row); }
 return rows.slice(0, most);
}

// The rows a CSV's preview draws under its header (#195).
const tableRows = 7;
/**
 * A CSV as its preview draws it (#1604): its header, its first rows under it, and how many rows it has in all, read
 * from the whole text. A blank line is no row, an empty quoted record is one. A CSV of a single line is rows with no header, as before.
 * @param {string} text @param {number} [most] how many of its rows are drawn
 * @returns {{head:string[]|null,rows:string[][],total:number}}
 */
export function csvTable(text, most = tableRows) {
 const all = csvRows(text, Number.MAX_SAFE_INTEGER, { skipBlank: true });
 const head = all.length > 1 ? all[0] : null;
 const body = head ? all.slice(1) : all;
 return { head, rows: body.slice(0, most), total: body.length };
}
