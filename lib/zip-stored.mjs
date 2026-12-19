import { crc32 } from 'node:zlib';

// A ZIP archive written as it is read (#3704, the Plan board's workspace export with its attachments): each entry
// stored as it is (no compression: the files are mostly images and PDFs, already compressed), its name in UTF-8, and
// the central directory at the end. Entries are read one at a time, so the archive holds one file in memory at once.
// Plain ZIP, not ZIP64: an archive past 4 GB, or past 65535 entries, is refused rather than written wrong.

const limit = 0xffffffff;

/** A little-endian header of fixed fields. @param {Array<[number,2|4]>} fields */
function header(fields) {
  const bytes = Buffer.alloc(fields.reduce((sum, [, size]) => sum + size, 0));
  let at = 0;
  for (const [value, size] of fields) { if (size === 2) bytes.writeUInt16LE(value, at); else bytes.writeUInt32LE(value, at); at += size; }
  return bytes;
}

/** The date and time a ZIP entry carries, in its DOS form. @param {Date} when */
function dosTime(when) {
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | Math.floor(when.getSeconds() / 2);
  const date = ((Math.max(1980, when.getFullYear()) - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  return { time, date };
}

/**
 * The archive's bytes, chunk by chunk, of the entries given: each `{name, read}`, `read` answering its bytes, or null
 * when the file is gone (it is then left out). @param {AsyncIterable<{name:string,read:()=>Promise<Uint8Array|null>}>|Iterable<{name:string,read:()=>Promise<Uint8Array|null>}>} entries
 * @param {Date} [when]
 */
export async function* zipStored(entries, when = new Date()) {
  const { time, date } = dosTime(when);
  /** @type {Buffer[]} */
  const directory = [];
  let offset = 0, count = 0;
  for await (const entry of entries) {
    const data = await entry.read();
    if (!data) continue;
    const name = Buffer.from(entry.name, 'utf8');
    const sum = crc32(data) >>> 0;
    if (offset + 30 + name.length + data.length > limit || count === 0xffff) throw new Error('archiveTooLarge');
    const local = header([[0x04034b50, 4], [20, 2], [0x0800, 2], [0, 2], [time, 2], [date, 2], [sum, 4], [data.length, 4], [data.length, 4], [name.length, 2], [0, 2]]);
    directory.push(Buffer.concat([header([[0x02014b50, 4], [20, 2], [20, 2], [0x0800, 2], [0, 2], [time, 2], [date, 2], [sum, 4], [data.length, 4], [data.length, 4],
      [name.length, 2], [0, 2], [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]]), name]));
    yield local; yield name; yield data;
    offset += local.length + name.length + data.length;
    count += 1;
  }
  const central = Buffer.concat(directory);
  yield central;
  yield header([[0x06054b50, 4], [0, 2], [0, 2], [count, 2], [count, 2], [central.length, 4], [offset, 4], [0, 2]]);
}
