import { isThumbnail } from './attachments.mjs';
import { csvRows } from './file-preview.mjs';

// What a file attached to a message shows before it is sent (#1494; design-reference-conversation NOTES "The preview of
// each"): read in the person's own browser from the file they chose, nothing uploaded, nothing kept. Each kind is read
// with what the browser has (DecompressionStream for an Office file's zip and a PDF's streams, TextDecoder for text);
// a file this cannot read says so ("Could not preview"), and still goes with the message.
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
  if (kind === 'sheet') return extensionOf(name) === 'csv' || type === 'text/csv' ? csvPreview(bytes) : await sheetPreview(bytes);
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
// which is not a new row), and its last line where it does not end in one.
/** @param {Uint8Array} bytes @param {boolean} quoted */
function linesIn(bytes, quoted) {
 let count = 0; let inside = false;
 for (let at = 0; at < bytes.length; at++) {
  const byte = bytes[at];
  if (quoted && byte === 0x22) inside = !inside;
  else if (!inside && (byte === 0x0a || byte === 0x0d && bytes[at + 1] !== 0x0a)) count++;
 }
 const last = bytes[bytes.length - 1];
 return bytes.length && last !== 0x0a && last !== 0x0d ? count + 1 : count;
}

/** @param {Uint8Array} bytes @returns {AttachmentPreview} */
function textPreview(bytes) {
 const lines = linesOf(textOf(bytes));
 return { kind: 'text', lines: lines.slice(0, previewLines), total: bytes.length > readMost ? linesIn(bytes, false) : lines.length };
}

/** @param {Uint8Array} bytes @returns {AttachmentPreview} */
function csvPreview(bytes) {
 const text = textOf(bytes);
 const total = bytes.length > readMost ? linesIn(bytes, true) : csvRows(text, Number.MAX_SAFE_INTEGER).length;
 return { kind: 'sheet', rows: csvRows(text, previewRows), total, sheets: 1 };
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
/** @param {Uint8Array} bytes @param {'deflate'|'deflate-raw'} format */
async function inflate(bytes, format) {
 const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
 const reader = stream.getReader(); const parts = []; let size = 0;
 for (;;) {
  const { done, value } = await reader.read().catch(() => ({ done: true, value: undefined }));
  if (done || !value) break;
  parts.push(value); size += value.length;
  if (size >= readMost) { await reader.cancel().catch(() => {}); break; }
 }
 const out = new Uint8Array(size); let at = 0;
 for (const part of parts) { out.set(part.subarray(0, size - at), at); at += part.length; }
 return out;
}
/** @param {Uint8Array} bytes @param {Map<string,{at:number,method:number,packed:number}>} entries @param {string} name */
async function zipText(bytes, entries, name) {
 const entry = entries.get(name);
 if (!entry) return null;
 const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
 const start = entry.at + 30 + view.getUint16(entry.at + 26, true) + view.getUint16(entry.at + 28, true);
 const packed = bytes.subarray(start, start + entry.packed);
 const data = entry.method === 0 ? packed : entry.method === 8 ? await inflate(packed, 'deflate-raw') : null;
 return data ? new TextDecoder().decode(data) : null;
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

/** A cell's column, from its reference: A is 0, AA is 26. @param {string} reference */
const columnOf = reference => [...(/^[A-Z]+/.exec(reference)?.[0] ?? 'A')].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;
/** @param {Uint8Array} bytes @returns {Promise<AttachmentPreview>} */
async function sheetPreview(bytes) {
 const entries = zipEntries(bytes);
 const workbook = await zipText(bytes, entries, 'xl/workbook.xml');
 if (workbook === null) return { kind: 'none' };
 const sheets = [...workbook.matchAll(/<sheet\s[^>]*?r:id="([^"]+)"/g)].map(found => found[1]);
 // The first sheet's part, by the workbook's own relationships; the usual name where they say nothing.
 const relations = await zipText(bytes, entries, 'xl/_rels/workbook.xml.rels') ?? '';
 // Each relationship's attributes are read as text: an id is never made part of a pattern.
 const target = sheets.length ? [...relations.matchAll(/<Relationship\s([^>]*)>/g)].map(found => ({ id: /\bId="([^"]*)"/.exec(found[1])?.[1], to: /\bTarget="([^"]*)"/.exec(found[1])?.[1] })).find(each => each.id === sheets[0] && each.to)?.to : null;
 const part = target ? target.replace(/^\/?(xl\/)?/, 'xl/') : 'xl/worksheets/sheet1.xml';
 const sheet = await zipText(bytes, entries, part);
 if (sheet === null) return { kind: 'none' };
 const shared = [...((await zipText(bytes, entries, 'xl/sharedStrings.xml')) ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(found => wordsOf(found[1], 't'));
 const rows = [...sheet.matchAll(/<row[\s>][\s\S]*?<\/row>|<row\s[^>]*\/>/g)];
 const read = rows.slice(0, previewRows).map(row => {
  const cells = [];
  for (const cell of row[0].matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
   const reference = /\br="([A-Z]+)\d*"/.exec(cell[1])?.[1] ?? '';
   const kind = /\bt="(\w+)"/.exec(cell[1])?.[1] ?? '';
   const value = /<v>([^<]*)<\/v>/.exec(cell[2] ?? '')?.[1];
   const text = kind === 's' ? shared[Number(value)] ?? '' : kind === 'inlineStr' ? wordsOf(cell[2] ?? '', 't') : unescape(value ?? '');
   cells[reference ? columnOf(reference) : cells.length] = text;
  }
  return Array.from(cells, cell => cell ?? '');
 });
 return { kind: 'sheet', rows: read, total: rows.length, sheets: Math.max(1, sheets.length) };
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
   const content = /\/FlateDecode/.test(object[1]) ? new TextDecoder('latin1').decode(await inflate(raw, 'deflate')) : /\/Filter/.test(object[1]) ? '' : new TextDecoder('latin1').decode(raw);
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
