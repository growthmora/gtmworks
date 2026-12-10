import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROWS, readRows, renderTables, rowLines } from './testing-doc.mjs';

// The one-off conversion for #2522, kept runnable so a branch that wrote a row the old way (one long table line) can
// convert it after merging main: every row file under tests/rows/ whose file row is still one table line gets that row
// written a line to each thing it says (see scripts/testing-doc.mjs), and a row already written in lines is left as it is.
// The conversion proves itself: the tables `node scripts/testing-doc.mjs --print` prints from the rows are compared
// before and after, and the files are put back when they differ by a single byte. Run `node scripts/testing-rows-lines.mjs`.

const root = process.cwd();
const before = renderTables(readRows(root));
const converted = new Map();
for (const name of readdirSync(join(root, ROWS), { recursive: true }).filter(name => name.endsWith('.md')).sort()) {
  const file = join(root, ROWS, name);
  if (!statSync(file).isFile()) continue;
  const path = name.split('\\').join('/').replace(/\.md$/, '').replace(/index$/, '');
  const text = readFileSync(file, 'utf8');
  const lines = text.split('\n').flatMap(line => (line.startsWith(`| \`${path}\` |`) ? rowLines(line) : [line])).join('\n');
  if (lines !== text) converted.set(file, { text, lines });
}
// Every row is converted before one file is written, so a row that cannot be (rowLines throws) leaves them all as they were.
for (const [file, { lines }] of converted) writeFileSync(file, lines);
if (renderTables(readRows(root)) === before) {
  console.log(`${converted.size} row files written a line to each thing they say; the printed tables are byte-identical`);
} else {
  for (const [file, { text }] of converted) writeFileSync(file, text);
  console.error('the printed tables differ after the conversion; every row file was put back');
  process.exitCode = 1;
}
