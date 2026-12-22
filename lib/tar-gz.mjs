import { gunzipSync, gzipSync } from 'node:zlib';

// A small, strict tar.gz reader and writer for copying an Agent (#3998). An Agent profile travels as a tar.gz, as the
// Engine's own profile export and import use (hermes_cli/profiles.py: make_targz, safe_extract_targz), and an imported
// file is untrusted: paths may not climb out, links and special files are refused, names may not repeat, and the
// archive may hold no more bytes, entries or file size than the caller allows. The reader understands the GNU long
// name (L) and PAX path/size (x) headers the Engine's GNU-format archives carry; the writer emits ustar with a PAX path
// header when a name does not fit the 100-byte name field. Nothing is extracted to disk.

export class TarError extends Error {
 /** @param {'invalid'|'unsafe'|'tooLarge'} code @param {string} message */
 constructor(code, message) {
  super(message);
  this.name = 'TarError';
  this.code = code;
 }
}

const block = 512;
const text = value => value.toString('utf8');

/** A member's path made safe: forward slashes, no absolute path, drive letter, control character, `.` or `..`. */
/** @param {unknown} raw @returns {string|null} */
export function safeArchivePath(raw) {
 if (typeof raw !== 'string') return null;
 const name = raw.replaceAll('\\', '/');
 if (!name || name.length > 4096 || /[\u0000-\u001f\u007f]/.test(name)) return null;
 if (name.startsWith('/') || /^[A-Za-z]:/.test(name)) return null;
 const parts = name.split('/').filter(part => part !== '' && part !== '.');
 if (!parts.length || parts.includes('..')) return null;
 return parts.join('/');
}

/** @param {Buffer} bytes @param {number} start @param {number} length */
const field = (bytes, start, length) => bytes.subarray(start, start + length).toString('utf8').replace(/\0[\s\S]*$/, '');
/** @param {Buffer} bytes @param {number} start @param {number} length @param {string} what */
function numberField(bytes, start, length, what) {
 const raw = bytes.subarray(start, start + length);
 if (raw[0] & 0x80) throw new TarError('invalid', `base-256 ${what} is not read`);
 const value = raw.toString('ascii').replace(/\0|\s/g, '');
 if (!value) return 0;
 if (!/^[0-7]+$/.test(value)) throw new TarError('invalid', `bad ${what}`);
 const parsed = Number.parseInt(value, 8);
 if (!Number.isSafeInteger(parsed) || parsed < 0) throw new TarError('invalid', `bad ${what}`);
 return parsed;
}
/** @param {Buffer} header */
function checksumOf(header) {
 let sum = 0;
 for (let at = 0; at < block; at++) sum += at >= 148 && at < 156 ? 0x20 : header[at];
 return sum;
}
/** @param {Buffer} data @returns {Map<string,string>} */
function paxRecords(data) {
 const records = new Map();
 let at = 0;
 while (at < data.length) {
  const space = data.indexOf(0x20, at);
  if (space < 0) throw new TarError('invalid', 'bad PAX header');
  const length = Number(data.subarray(at, space).toString('ascii'));
  if (!Number.isInteger(length) || length <= (space - at) + 2 || at + length > data.length) throw new TarError('invalid', 'bad PAX header length');
  const record = text(data.subarray(space + 1, at + length - 1));
  const equal = record.indexOf('=');
  if (equal > 0) records.set(record.slice(0, equal), record.slice(equal + 1));
  at += length;
 }
 return records;
}

/**
 * Reads a tar.gz whole, refusing any unsafe path, link or special file (unless `skipLinks`), repeated name, or archive
 * past the limits. Directory and regular-file names are normalized; returns the regular files' bytes and directory set.
 * @param {Uint8Array} input
 * @param {{maxTotal?:number,maxFile?:number,maxEntries?:number,skipLinks?:boolean}} [limits]
 * @returns {{files:Map<string,Buffer>,dirs:Set<string>}}
 */
export function parseTarGz(input, limits = {}) {
 const { maxTotal = 64 * 1024 * 1024, maxFile = 10 * 1024 * 1024, maxEntries = 1000, skipLinks = false } = limits;
 if (!(input instanceof Uint8Array) || input.byteLength < 2 || input[0] !== 0x1f || input[1] !== 0x8b) throw new TarError('invalid', 'not a gzip archive');
 let tar;
 try {
  tar = gunzipSync(input, { maxOutputLength: maxTotal + maxEntries * block * 2 + 16 * block });
 } catch (error) {
  if (error && typeof error === 'object' && /maxOutputLength|output length/i.test(String(error.message))) throw new TarError('tooLarge', 'archive unpacks past the limit');
  throw new TarError('invalid', 'damaged gzip archive');
 }
 const files = new Map();
 const dirs = new Set();
 const seen = new Set();
 let at = 0;
 let entries = 0;
 let total = 0;
 let pendingPath = null;
 let pendingSize = null;
 while (at + block <= tar.length) {
  const header = tar.subarray(at, at + block);
  if (header.every(byte => byte === 0)) { at += block; continue; }
  const expected = numberField(header, 148, 8, 'checksum');
  if (checksumOf(header) !== expected) throw new TarError('invalid', 'tar header checksum');
  const type = String.fromCharCode(header[156] || 0x30);
  const headerName = field(header, 0, 100);
  const prefix = field(header, 345, 155);
  const name = prefix ? `${prefix}/${headerName}` : headerName;
  let size = numberField(header, 124, 12, 'size');
  const dataAt = at + block;
  if (dataAt + size > tar.length) throw new TarError('invalid', 'tar entry is cut short');
  const padded = Math.ceil(size / block) * block;
  if (dataAt + padded > tar.length) throw new TarError('invalid', 'tar entry is cut short');
  const data = tar.subarray(dataAt, dataAt + size);
  at = dataAt + padded;
  if (type === 'x' || type === 'X') {
   const records = paxRecords(data);
   if (records.has('path')) pendingPath = records.get('path');
   if (records.has('size')) {
    const parsed = Number(records.get('size'));
    if (!Number.isSafeInteger(parsed) || parsed < 0) throw new TarError('invalid', 'bad PAX size');
    pendingSize = parsed;
   }
   continue;
  }
  if (type === 'g') continue;
  if (type === 'L') { pendingPath = text(data).replace(/\0+$/, ''); continue; }
  if (type === 'K') continue;
  entries++;
  if (entries > maxEntries) throw new TarError('tooLarge', 'too many archive entries');
  const rawName = pendingPath ?? name;
  const entrySize = pendingSize ?? size;
  pendingPath = null;
  pendingSize = null;
  const safe = safeArchivePath(rawName);
  if (!safe) throw new TarError('unsafe', 'unsafe archive path');
  if (seen.has(safe)) throw new TarError('invalid', 'repeated archive name');
  seen.add(safe);
  if (type === '1' || type === '2') {
   if (skipLinks) continue;
   throw new TarError('unsafe', 'archive holds a link');
  }
  if (type === '5') {
   if (entrySize !== 0) throw new TarError('invalid', 'directory entry holds bytes');
   dirs.add(safe);
   continue;
  }
  if (type !== '0' && type !== '\0' && type !== '7') throw new TarError('unsafe', 'archive holds a special file');
  if (entrySize !== size) {
   // A PAX size override must still be inside the bytes this entry really carries.
   if (entrySize > size) throw new TarError('invalid', 'PAX size exceeds entry');
  }
  if (size > maxFile) throw new TarError('tooLarge', 'archive entry is too large');
  total += size;
  if (total > maxTotal) throw new TarError('tooLarge', 'archive unpacks past the limit');
  files.set(safe, Buffer.from(data));
  if (at > tar.length) throw new TarError('invalid', 'tar entry is cut short');
 }
 return { files, dirs };
}

/** The one top-level directory an archive carries, or null when it has none or more than one. */
/** @param {{files:Map<string,Buffer>,dirs:Set<string>}} archive */
export function archiveRoot(archive) {
 const roots = new Set();
 for (const name of [...archive.files.keys(), ...archive.dirs]) {
  const parts = name.split('/');
  if (parts.length === 1 && archive.files.has(name)) return null;
  roots.add(parts[0]);
 }
 return roots.size === 1 ? [...roots][0] : null;
}

/** @param {string} name @param {number} size @param {string} type @param {string} [prefix] */
function headerFor(name, size, type, prefix = '') {
 const header = Buffer.alloc(block, 0);
 const nameBytes = Buffer.from(name, 'utf8').subarray(0, 100);
 nameBytes.copy(header, 0);
 if (prefix) Buffer.from(prefix, 'utf8').subarray(0, 155).copy(header, 345);
 Buffer.from(`${size.toString(8).padStart(11, '0')}\0`, 'ascii').copy(header, 124, 0, 12);
 Buffer.from('0000644\0', 'ascii').copy(header, 100, 0, 8);
 Buffer.from('0000000\0', 'ascii').copy(header, 108, 0, 8);
 Buffer.from('0000000\0', 'ascii').copy(header, 116, 0, 8);
 Buffer.from('00000000000\0', 'ascii').copy(header, 136, 0, 12);
 header[156] = type.charCodeAt(0);
 header.write('ustar\0', 257, 'ascii');
 header.write('00', 263, 'ascii');
 header.fill(0x20, 148, 156);
 const sum = checksumOf(header);
 Buffer.from(`${sum.toString(8).padStart(6, '0')}\0 `, 'ascii').copy(header, 148, 0, 8);
 return header;
}
/** @param {string} path */
function fitsName(path) {
 if (Buffer.byteLength(path, 'utf8') > 255) return null;
 const parts = path.split('/');
 if (parts.length === 1) return parts[0].length <= 100 ? { name: parts[0], prefix: '' } : null;
 for (let at = parts.length - 1; at > 0; at--) {
  const prefix = parts.slice(0, at).join('/');
  const name = parts.slice(at).join('/');
  if (Buffer.byteLength(prefix, 'utf8') <= 155 && Buffer.byteLength(name, 'utf8') <= 100) return { name, prefix };
 }
 return null;
}

/**
 * Packs files (paths relative to `root`) and empty directories into one tar.gz, writing GNU-compatible ustar with PAX
 * paths where needed. `root` must be a safe single directory name; no file path may escape it.
 * @param {string} root
 * @param {Map<string,Buffer|Uint8Array|string>} files
 * @param {{dirs?:string[]}} [options]
 * @returns {Buffer}
 */
export function buildTarGz(root, files, { dirs = [] } = {}) {
 const safeRoot = safeArchivePath(root);
 if (!safeRoot || safeRoot.includes('/')) throw new TarError('invalid', 'bad archive root');
 /** @type {Buffer[]} */
 const blocks = [];
 let index = 0;
 const add = (/** @type {string} */ full, /** @type {Buffer} */ data) => {
  const fit = fitsName(full);
  const needsPax = !fit || /[^\x20-\x7e]/.test(full);
  if (needsPax) {
   const record = `path=${full}\n`;
   let length = Buffer.byteLength(record, 'utf8') + 2;
   let body;
   for (;;) {
    const candidate = Buffer.from(`${length} ${record}`, 'utf8');
    if (candidate.length === length) { body = candidate; break; }
    length = candidate.length;
   }
   const paxName = `PaxHeaders/${index++}`;
   blocks.push(headerFor(paxName, body.length, 'x'), body, Buffer.alloc((block - (body.length % block)) % block, 0));
  }
  const headerName = fit ? fit.name : `file-${index++}`;
  blocks.push(headerFor(headerName, data.length, '0', fit ? fit.prefix : ''), data, Buffer.alloc((block - (data.length % block)) % block, 0));
 };
 for (const dir of dirs) {
  const safe = safeArchivePath(`${safeRoot}/${dir}`);
  if (!safe || !safe.startsWith(`${safeRoot}/`)) throw new TarError('invalid', 'bad archive directory');
  const fit = fitsName(safe);
  blocks.push(headerFor(fit ? fit.name : `dir-${index++}`, 0, '5', fit ? fit.prefix : ''));
 }
 for (const [relative, value] of files) {
  const safe = safeArchivePath(relative);
  if (!safe || safe === safeRoot || safe.startsWith('../')) throw new TarError('invalid', 'bad archive file path');
  const full = `${safeRoot}/${safe}`;
  const data = Buffer.isBuffer(value) ? value : typeof value === 'string' ? Buffer.from(value, 'utf8') : Buffer.from(value);
  add(full, data);
 }
 blocks.push(Buffer.alloc(block * 2, 0));
 return gzipSync(Buffer.concat(blocks));
}
