import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brotliDecompressSync } from 'node:zlib';
import { readdirSync, readFileSync, statSync } from 'node:fs';

// #4510: Inter is cut in two files of each style, so a page downloads the letters it draws and not every script the face
// has. The browser goes by the two `unicode-range` lists of theme.css: a character missing from them would be drawn in
// another face, and one of the interface's own in the second list would download it on every page.
const folder = new URL('../components/paperclip/', import.meta.url);

/** The characters a WOFF2 file maps, read from its `cmap`. */
function characters(file) {
 const woff = readFileSync(file); let at = 48;
 const base128 = () => { let value = 0; for (;;) { const byte = woff[at++]; value = value * 128 + (byte & 127); if (!(byte & 128)) return value; } };
 const tables = [];
 for (let n = 0; n < woff.readUInt16BE(12); n++) {
  const flags = woff[at++]; const known = flags & 63; const version = flags >> 6;
  if (known === 63) at += 4;
  const length = base128();
  // glyf (10) and loca (11) are transformed at version 0, every other table at another.
  tables.push({ cmap: known === 0, size: (known === 10 || known === 11 ? version === 0 : version !== 0) ? base128() : length });
 }
 const data = brotliDecompressSync(woff.subarray(at, at + woff.readUInt32BE(20)));
 let start = 0; for (const table of tables) { if (table.cmap) break; start += table.size; }
 const cmap = data.subarray(start); const found = new Set();
 for (let n = 0; n < cmap.readUInt16BE(2); n++) {
  const sub = cmap.subarray(cmap.readUInt32BE(8 + n * 8));
  // Format 4 where every character is in the first 65,536 (the small part), 12 where some are past them.
  if (sub.readUInt16BE(0) === 4) {
   const count = sub.readUInt16BE(6) / 2;
   for (let one = 0; one < count; one++) {
    const end = sub.readUInt16BE(14 + one * 2), from = sub.readUInt16BE(16 + (count + one) * 2), delta = sub.readUInt16BE(16 + (2 * count + one) * 2);
    const place = 16 + (3 * count + one) * 2, offset = sub.readUInt16BE(place);
    for (let c = from; c <= end && c !== 0xffff; c++) if (offset ? sub.readUInt16BE(place + offset + (c - from) * 2) : (c + delta) & 0xffff) found.add(c);
   }
  }
  if (sub.readUInt16BE(0) !== 12) continue;
  for (let group = 0; group < sub.readUInt32BE(12); group++) for (let c = sub.readUInt32BE(16 + group * 12); c <= sub.readUInt32BE(20 + group * 12); c++) found.add(c);
 }
 return found;
}

const faces = [...readFileSync(new URL('theme.css', folder), 'utf8').matchAll(/@font-face \{\s*font-family: "InterVariable";([^}]*)\}/g)].map(([, face]) => {
 const ranges = /unicode-range: ([^;]*);/.exec(face)[1].split(',').map(range => { const [from, to = from] = range.trim().slice(2).split('-'); return [parseInt(from, 16), parseInt(to, 16)]; });
 return { style: /font-style: (\w+)/.exec(face)[1], file: new URL(/url\("([^"]*)"\)/.exec(face)[1], folder), names: c => ranges.some(([from, to]) => c >= from && c <= to) };
});

test('the two parts of each Inter style hold every character of the whole file, each named by its own part alone', () => {
 // What Inter v4.1's own files map.
 for (const [style, whole] of [['normal', 2852], ['italic', 2816]]) {
  const parts = faces.filter(face => face.style === style);
  assert.equal(parts.length, 2);
  let held = 0;
  for (const part of parts) for (const c of characters(part.file)) {
   held++;
   assert.deepEqual(parts.filter(one => one.names(c)), [part], `U+${c.toString(16)} is named by the part that holds it`);
  }
  assert.equal(held, whole);
 }
});

test('the interface\'s own words need the small part alone', () => {
 const [first, second] = faces;
 assert.ok(statSync(first.file).size < 130_000, 'the part every page downloads stays small');
 const messages = new URL('../lib/messages/', import.meta.url);
 for (const name of readdirSync(messages, { recursive: true })) if (name.endsWith('.en.json')) for (const letter of readFileSync(new URL(name, messages), 'utf8')) assert.ok(!second.names(letter.codePointAt(0)), `${name}: ${letter} is in the second part`);
});
