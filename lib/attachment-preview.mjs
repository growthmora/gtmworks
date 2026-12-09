import { isThumbnail } from './attachments.mjs';
import { csvRows } from './file-preview.mjs';

// What a file attached to a message shows before it is sent (#1494; design-reference-conversation NOTES "The preview of
// each"): read in the person's own browser from the file they chose, nothing uploaded, nothing kept. Each kind is read
// with what the browser has (DecompressionStream for an Office file's zip and a PDF's streams, TextDecoder for text);
// a file this cannot read says so ("Could not preview"), and still goes with the message. An Agent's Library preview
// reads a workbook through the same `sheetPreview` (#1641), its bytes from the Library's own guarded download.
//
// - an image: drawn whole (the page reads its picture);
// - plain text, Markdown, JSON: its first lines;
// - a CSV, or an Excel workbook: its first rows, of how many, from the first of how many sheets;
// - a Word document: its first paragraphs;
// - a PDF: its number of pages and the words on its first page, where they are plain text; one locked with a password
//   says so, and is never asked for it.

/** @typedef {{kind:'image'}|{kind:'text',lines:string[],total:number}|{kind:'sheet',rows:string[][],total:number,sheets:number}|{kind:'document',lines:string[],total:number}|{kind:'pdf',pages:number,lines:string[]}|{kind:'locked',pages:number|null}|{kind:'none'}} AttachmentPreview */

const previewLines = 12;
const previewRows = 5;
// More than this is not read for a preview: the first part is enough, and a large file costs the page nothing.
const readMost = 4 * 1024 * 1024;

const extensionOf = name => (/\.([A-Za-z0-9]+)$/.exec(name)?.[1] ?? '').toLowerCase();
const textExtensions = ['txt', 'md', 'markdown', 'json', 'log', 'tsv', 'xml', 'yaml', 'yml', 'html', 'htm'];
const sheetType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const documentType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/**
 * The kind a file is named by on its tile: its mark and the first word of its line ("PDF · 3 pages · 1.2 MB").
 * @param {string} name @param {string} type
 * @returns {'image'|'pdf'|'sheet'|'document'|'text'|'file'}
 */
export function attachmentKind(name, type) {
 const extension = extensionOf(name);
 if (isThumbnail(type)) return 'image';
 if (type === 'application/pdf' || extension === 'pdf') return 'pdf';
 if (type === sheetType || type === 'text/csv' || ['xlsx', 'csv'].includes(extension)) return 'sheet';
 if (type === documentType || extension === 'docx') return 'document';
 if (type.startsWith('text/') || type === 'application/json' || textExtensions.includes(extension)) return 'text';
 return 'file';
}

/**
 * The preview of a chosen file, from its own bytes.
 * @param {string} name @param {string} type @param {Uint8Array} bytes
 * @returns {Promise<AttachmentPreview>}
 */
export async function attachmentPreview(name, type, bytes) {
 const kind = attachmentKind(name, type);
 try {
  if (kind === 'image') return { kind: 'image' };
  if (kind === 'pdf') return await pdfPreview(bytes);
  if (kind === 'sheet') {
   if (extensionOf(name) === 'csv' || type === 'text/csv') return csvPreview(bytes);
   const sheet = await sheetPreview(bytes);
   // The sheet's first row is its head, not a data row the preview's line counts.
   return sheet ? { kind: 'sheet', ...sheet, total: Math.max(0, sheet.total - 1) } : { kind: 'none' };
  }
  if (kind === 'document') return await documentPreview(bytes);
  if (kind === 'text') return textPreview(bytes);
 } catch { /* a file this cannot read is one it cannot preview */ }
 return { kind: 'none' };
}

/** @param {Uint8Array} bytes */
function textOf(bytes) {
 // A character cut where the part read ends is left for a next part, not taken for a file that is not text.
 const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, readMost), { stream: bytes.length > readMost });
 if (text.includes('\u0000')) throw new Error('binary');
 return text;
}
/** @param {string} text */
const linesOf = text => text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');

// The lines of a whole file past the part read: its line breaks, counted on its bytes (a CSV's quoted cell may hold one,
// which is not a new row), and its last line where it does not end in one. With `skipBlank`, a line with nothing on it is
// no line, as `csvRows` reads it.
/** @param {Uint8Array} bytes @param {boolean} quoted @param {boolean} [skipBlank] */
function linesIn(bytes, quoted, skipBlank = false) {
 let count = 0; let inside = false; let content = false;
 for (let at = 0; at < bytes.length; at++) {
  const byte = bytes[at];
  if (quoted && byte === 0x22) { inside = !inside; content = true; }
  else if (!inside && (byte === 0x0a || byte === 0x0d)) {
   if (byte === 0x0d && bytes[at + 1] === 0x0a) at++;
   if (!skipBlank || content) count++;
   content = false;
  } else content = true;
 }
 const last = bytes[bytes.length - 1];
 return bytes.length && last !== 0x0a && last !== 0x0d && (!skipBlank || content) ? count + 1 : count;
}

/** @param {Uint8Array} bytes @returns {AttachmentPreview} */
function textPreview(bytes) {
 const lines = linesOf(textOf(bytes));
 return { kind: 'text', lines: lines.slice(0, previewLines), total: bytes.length > readMost ? linesIn(bytes, false) : lines.length };
}

/** @param {Uint8Array} bytes @returns {AttachmentPreview} */
function csvPreview(bytes) {
 const text = textOf(bytes);
 // The first row is the head, not a data row, and a blank line is no row (#1973); past the part read, the header is still
 // the first line.
 const total = bytes.length > readMost ? Math.max(0, linesIn(bytes, true, true) - 1)
  : Math.max(0, csvRows(text, Number.MAX_SAFE_INTEGER, { skipBlank: true }).length - 1);
 return { kind: 'sheet', rows: csvRows(text, previewRows, { skipBlank: true }), total, sheets: 1 };
}

// An Office file is a zip: its central directory names each part, where it starts and how it is packed.
/** @param {Uint8Array} bytes @returns {Map<string,{at:number,method:number,packed:number}>} */
function zipEntries(bytes) {
 const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
 let end = -1;
 for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 65535); at--) if (view.getUint32(at, true) === 0x06054b50) { end = at; break; }
 if (end < 0) throw new Error('not a zip');
 const count = view.getUint16(end + 10, true);
 let at = view.getUint32(end + 16, true);
 const entries = new Map();
 for (let index = 0; index < count; index++) {
  if (view.getUint32(at, true) !== 0x02014b50) throw new Error('bad directory');
  const method = view.getUint16(at + 10, true); const packed = view.getUint32(at + 20, true);
  const nameLength = view.getUint16(at + 28, true); const extra = view.getUint16(at + 30, true); const comment = view.getUint16(at + 32, true);
  const local = view.getUint32(at + 42, true);
  entries.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)), { at: local, method, packed });
  at += 46 + nameLength + extra + comment;
 }
 return entries;
}
/** @param {Uint8Array} bytes @param {'deflate'|'deflate-raw'} format @returns {Promise<{bytes:Uint8Array,cut:boolean}>} */
async function inflate(bytes, format) {
 const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
 const reader = stream.getReader(); const parts = []; let size = 0; let cut = false;
 for (;;) {
  let step;
  try { step = await reader.read(); } catch { cut = true; break; }
  const { done, value } = step;
  if (done || !value) break;
  parts.push(value); size += value.length;
  if (size >= readMost) { cut = true; await reader.cancel().catch(() => {}); break; }
 }
 const out = new Uint8Array(size); let at = 0;
 for (const part of parts) { out.set(part.subarray(0, size - at), at); at += part.length; }
 return { bytes: out, cut };
}
/** @param {Uint8Array} bytes @param {Map<string,{at:number,method:number,packed:number}>} entries @param {string} name */
async function zipText(bytes, entries, name) {
 const entry = entries.get(name);
 if (!entry) return null;
 if (entry.method !== 0 && entry.method !== 8) return null;
 const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
 const start = entry.at + 30 + view.getUint16(entry.at + 26, true) + view.getUint16(entry.at + 28, true);
 const packed = bytes.subarray(start, start + entry.packed);
 const data = entry.method === 0 ? { bytes: packed, cut: false } : await inflate(packed, 'deflate-raw');
 // A part the preview cut, or one that would not unpack, is no text at all: a sheet must never count half of itself.
 if (data.cut) throw new Error('incomplete');
 return new TextDecoder().decode(data.bytes);
}
/** @param {string} text */
const unescape = text => text.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (_, name) => name === 'lt' ? '<' : name === 'gt' ? '>' : name === 'quot' ? '"' : name === 'apos' ? "'" : name === 'amp' ? '&'
 : String.fromCodePoint(name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1))));
/** The words of each `<t>` in a piece of Office XML, in order. @param {string} xml @param {string} tag */
const wordsOf = (xml, tag) => [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([^<]*)</${tag}>`, 'g'))].map(found => unescape(found[1])).join('');

/** @param {Uint8Array} bytes @returns {Promise<AttachmentPreview>} */
async function documentPreview(bytes) {
 const entries = zipEntries(bytes);
 const xml = await zipText(bytes, entries, 'word/document.xml');
 if (xml === null) return { kind: 'none' };
 const lines = [...xml.matchAll(/<w:p[\s>][\s\S]*?<\/w:p>/g)].map(found => wordsOf(found[0].replace(/<w:tab\/>/g, '<w:t>\t</w:t>'), 'w:t')).filter(line => line.trim());
 return lines.length ? { kind: 'document', lines: lines.slice(0, previewLines), total: lines.length } : { kind: 'none' };
}

// A cell's column, from its reference: A is 0, XFD is 16383, and a reference that is no column of a sheet is -1. A
// reference is read as at most its three letters, so no name in a file can cost more than that to read.
/** @param {string} reference */
const columnOf = reference => {
 const letters = /^[A-Z]{1,3}/.exec(reference)?.[0];
 return letters ? [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1 : -1;
};
// The last column a sheet holds, and the most text a preview draws: a workbook past either is its icon and Download, so
// one file can never fill the page or the server's heap with a table nobody can read (#1641).
const lastColumn = 16383, sheetTextLimit = 512 * 1024;
// Excel's built-in number formats that draw a date or a time (a locale's own among them). 46 is an elapsed-hour
// duration (`[h]:mm:ss`), not a clock time, and is read as the number it is.
const dateFormatIds = new Set([14, 15, 16, 17, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
const timeFormatIds = new Set([18, 19, 20, 21, 45, 47]);
// What a custom format draws: its date letters outside quotes, escapes and brackets, since `0 "days"` is no date, and
// `m` alone is a month where `h:mm` and `mm:ss` read it as minutes. An elapsed-hour bracket (`[h]`, `[mm]`, `[s]`) is a
// duration: it is left as the number, never drawn as the day 1899-12-30 plus a fraction.
/** @param {string} code @returns {'date'|'time'|'datetime'|null} */
function formatKind(code) {
 if (/\[(?:h+|m+|s+)\]/i.test(code)) return null;
 const plain = code.replace(/"[^"]*"/g, '').replace(/\\[\s\S]/g, '').replace(/\[[^\]]*\]/g, '');
 const date = /[yd]/i.test(plain) || (/m/i.test(plain) && !/[hs]/i.test(plain));
 const time = /[hs]/i.test(plain);
 return date && time ? 'datetime' : date ? 'date' : time ? 'time' : null;
}
// A workbook's cell styles ('xl/styles.xml'): for each style index, the date, time or both its number format draws, or
// null for any other number or text.
/** @param {string} xml @returns {(('date'|'time'|'datetime')|null)[]} */
function dateStyles(xml) {
 const formats = new Map();
 for (const found of xml.matchAll(/<numFmt\s([^>]*)\/?>/g)) {
  const id = /\bnumFmtId="(\d+)"/.exec(found[1]); const code = /\bformatCode="([^"]*)"/.exec(found[1]);
  if (id && code) formats.set(Number(id[1]), unescape(code[1]));
 }
 const xfs = /<cellXfs[\s\S]*?<\/cellXfs>/.exec(xml)?.[0] ?? '';
 return [...xfs.matchAll(/<xf\s[^>]*>/g)].map(found => {
  const id = Number(/\bnumFmtId="(\d+)"/.exec(found[0])?.[1] ?? 0);
  const code = formats.get(id);
  if (code !== undefined) return formatKind(/** @type {string} */(code));
  return dateFormatIds.has(id) ? 'date' : timeFormatIds.has(id) ? 'time' : id === 22 ? 'datetime' : null;
 });
}
// A date or time cell, from Excel's serial number of days since 1899-12-30 (1904-01-01 in a workbook that counts from
// there): 2027-01-04, 09:30 or both. A date-only cell keeps the day its number's whole part names, without the minute
// rounding carrying a fraction of the last second into the next day. Null for a number that is not a day this can draw.
/** @param {number} serial @param {'date'|'time'|'datetime'} kind @param {boolean} date1904 @returns {string|null} */
function dateText(serial, kind, date1904) {
 if (!Number.isFinite(serial) || serial < 0 || serial >= 2958466) return null;
 const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
 let days = Math.floor(serial); let minutes = 0;
 if (kind !== 'date') { minutes = Math.round((serial - days) * 1440); if (minutes >= 1440) { days += 1; minutes = 0; } }
 const at = new Date(epoch + days * 86400000);
 if (Number.isNaN(at.getTime())) return null;
 const day = at.toISOString().slice(0, 10);
 if (kind === 'date') return day;
 const time = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
 return kind === 'time' ? time : `${day} ${time}`;
}
// A numeric cell: a date's own serial number when its style says it is one, and the number as the file holds it otherwise.
/** @param {string|undefined} raw @param {'date'|'time'|'datetime'|null} kind @param {boolean} date1904 */
const cellNumber = (raw, kind, date1904) => {
 if (raw === undefined) return '';
 return kind === null ? raw : dateText(Number(raw), kind, date1904) ?? raw;
};
/**
 * A workbook's first sheet, as a file attached to a message shows it before it is sent (#1494) and as an Agent's Library
 * preview draws it (#1641): its first `most` rows (the first of them its head row), how many rows the sheet has in all,
 * and how many sheets the workbook has. Null for bytes that are not a workbook this can read.
 * @param {Uint8Array} bytes @param {number} [most] @returns {Promise<{rows:string[][],total:number,sheets:number}|null>}
 */
export async function sheetPreview(bytes, most = previewRows) {
 try {
  const entries = zipEntries(bytes);
  const workbook = await zipText(bytes, entries, 'xl/workbook.xml');
  if (workbook === null) return null;
  const sheets = [...workbook.matchAll(/<sheet\s[^>]*?r:id="([^"]+)"/g)].map(found => found[1]);
  // The first sheet's part, by the workbook's own relationships; the usual name where they say nothing.
  const relations = await zipText(bytes, entries, 'xl/_rels/workbook.xml.rels') ?? '';
  // Each relationship's attributes are read as text: an id is never made part of a pattern.
  const target = sheets.length ? [...relations.matchAll(/<Relationship\s([^>]*)>/g)].map(found => ({ id: /\bId="([^"]*)"/.exec(found[1])?.[1], to: /\bTarget="([^"]*)"/.exec(found[1])?.[1] })).find(each => each.id === sheets[0] && each.to)?.to : null;
  const part = target ? target.replace(/^\/?(xl\/)?/, 'xl/') : 'xl/worksheets/sheet1.xml';
  const sheet = await zipText(bytes, entries, part);
  if (sheet === null) return null;
  const shared = [...((await zipText(bytes, entries, 'xl/sharedStrings.xml')) ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(found => wordsOf(found[1], 't'));
  const styles = dateStyles((await zipText(bytes, entries, 'xl/styles.xml')) ?? '');
  const date1904 = /\bdate1904="(?:1|true)"/i.test(workbook);
  const rows = [...sheet.matchAll(/<row[\s>][\s\S]*?<\/row>|<row\s[^>]*\/>/g)];
  const read = []; let characters = 0;
  for (const row of rows.slice(0, most)) {
   const cells = [];
   for (const cell of row[0].matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const reference = /\br="([A-Z]+)\d*"/.exec(cell[1])?.[1] ?? '';
    const column = reference ? columnOf(reference) : cells.length;
    if (column < 0 || column > lastColumn) continue;
    const kind = /\bt="(\w+)"/.exec(cell[1])?.[1] ?? '';
    const style = Number(/\bs="(\d+)"/.exec(cell[1])?.[1] ?? 0);
    const value = /<v>([^<]*)<\/v>/.exec(cell[2] ?? '')?.[1];
    const text = kind === 's' ? shared[Number(value)] ?? '' : kind === 'inlineStr' ? wordsOf(cell[2] ?? '', 't')
     : kind === '' || kind === 'n' ? cellNumber(value, styles[style] ?? null, date1904) : unescape(value ?? '');
    characters += text.length;
    if (characters > sheetTextLimit) return null;
    cells[column] = text;
   }
   read.push(Array.from(cells, cell => cell ?? ''));
  }
  return { rows: read, total: rows.length, sheets: Math.max(1, sheets.length) };
 } catch { return null; }
}

// A PDF: its trailer says whether it is locked, its page tree how many pages it has, and its first page's content stream
// holds its words where they are plain text (a font's own codes, or a scan, are not read: the count alone is shown).
/** @param {Uint8Array} bytes @returns {Promise<AttachmentPreview>} */
async function pdfPreview(bytes) {
 const text = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, readMost * 4)));
 if (!text.startsWith('%PDF-')) return { kind: 'none' };
 // The page tree's count, from the object that is the tree, in whatever order it writes its keys.
 const counts = [...text.matchAll(/\bobj\b([^]*?)\bendobj\b/g)].filter(found => /\/Type\s*\/Pages\b/.test(found[1])).flatMap(found => { const count = /\/Count\s+(\d+)/.exec(found[1]); return count ? [Number(count[1])] : []; });
 const pages = counts.length ? Math.max(...counts) : null;
 if (/\/Encrypt\s+\d+\s+\d+\s+R/.test(text)) return { kind: 'locked', pages };
 if (pages === null) return { kind: 'none' };
 const page = /\/Type\s*\/Page\b(?!s)[^]*?\/Contents\s+(?:\[\s*)?(\d+)\s+(\d+)\s+R/.exec(text);
 let lines = [];
 if (page) {
  const object = new RegExp(`(?:^|[\\r\\n\\s])${page[1]}\\s+${page[2]}\\s+obj\\b([^]*?)stream\\r?\\n`).exec(text);
  if (object) {
   const start = object.index + object[0].length;
   // A length kept in another object (`/Length 12 0 R`) is not this number: the stream is read to its end instead.
   const length = /\/Length\s+(\d+)\b(?!\s+\d+\s+R)/.exec(object[1]);
   const end = length ? start + Number(length[1]) : text.indexOf('endstream', start);
   const raw = bytes.subarray(start, end);
   const content = /\/FlateDecode/.test(object[1]) ? new TextDecoder('latin1').decode((await inflate(raw, 'deflate')).bytes) : /\/Filter/.test(object[1]) ? '' : new TextDecoder('latin1').decode(raw);
   lines = pdfWords(content);
  }
 }
 return { kind: 'pdf', pages, lines: lines.slice(0, previewLines) };
}
/** A content stream's words: each text object's strings, a line for each move to a new line. @param {string} content */
function pdfWords(content) {
 const lines = []; let line = '';
 const literal = /** @param {string} value */ value => value.replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (_, code) => code === 'n' ? '\n' : code === 'r' ? '' : code === 't' ? '\t' : 'bf'.includes(code) ? '' : '()\\'.includes(code) ? code : String.fromCharCode(parseInt(code, 8)));
 for (const found of content.matchAll(/\((?:\\.|[^\\)])*\)|\[(?:\((?:\\.|[^\\)])*\)|[^\]])*\]\s*TJ|T\*|Td|TD|Tm|ET|'|"/g)) {
  const token = found[0];
  if (token.startsWith('(')) line += literal(token.slice(1, -1));
  else if (token.startsWith('[')) for (const part of token.matchAll(/\((?:\\.|[^\\)])*\)|-?\d+(?:\.\d+)?/g)) line += part[0].startsWith('(') ? literal(part[0].slice(1, -1)) : Number(part[0]) < -200 ? ' ' : '';
  else if (line.trim()) { lines.push(line.trim()); line = ''; }
 }
 if (line.trim()) lines.push(line.trim());
 // Words a font's own codes stand for read as noise: the count of pages is shown alone then.
 const readable = lines.filter(each => /^[\p{L}\p{N}\p{P}\p{Zs}\p{S}]+$/u.test(each));
 return readable.length === lines.length ? lines : [];
}
