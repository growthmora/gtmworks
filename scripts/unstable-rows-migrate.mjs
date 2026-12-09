import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// The one-off migration for #2333, kept runnable so its compare can run again after another branch adds or edits a row:
// every row of docs/testing.md's "Flaky tests (#83)" table and its repeat note moved, word for word, into
// docs/unstable/<first issue>.md (the general notes that name no row live in the first row's file). A file that does not
// hold a shared note points to the file that does, in a `Repeat note:` line; a row or note that says "below" or "the
// same way" points to what it named, in a `See also:` line. The table and the repeat-note paragraph no longer live in
// docs/testing.md, which keeps the heading and one sentence saying where the rows are. The compare reads the section
// the doc held before they left it, from `git show <rev>:docs/testing.md` (`origin/main` unless `--from <rev>` names
// another), and prints no difference when every row and repeat note of it is carried over unchanged. A row another
// ticket rewrote after that revision prints as a difference in both directions.
// Run `node scripts/unstable-rows-migrate.mjs [--from <rev>]`.

const args = process.argv.slice(2);
const from = args.includes('--from') ? args[args.indexOf('--from') + 1] : 'origin/main';
if (!from) {
  console.error('usage: node scripts/unstable-rows-migrate.mjs [--from <rev>]');
  process.exitCode = 2;
} else {
  const doc = execFileSync('git', ['show', `${from}:docs/testing.md`], { encoding: 'utf8' });
  const lines = doc.split('\n');
  const start = lines.indexOf('## Flaky tests (#83)');
  if (start < 0) throw new Error(`${from}:docs/testing.md has no "Flaky tests (#83)" section`);
  const header = lines.findIndex((line, index) => index > start && line === '| Issue | Test | Root cause | Outcome |');
  if (header < 0) throw new Error(`${from}:docs/testing.md's "Flaky tests" section has no table`);
  const paragraph = lines.slice(start + 1, header).map(line => line.trim()).filter(Boolean).join(' ');
  // Every sentence ends in a period followed by a space and a capital letter or another issue: no abbreviation in it.
  const sentences = paragraph.split(/(?<=\.)\s+(?=[A-Z#])/);
  const oldRows = lines.filter(line => /^\| #\d+/.test(line));
  if (oldRows.length === 0) throw new Error(`${from}:docs/testing.md's "Flaky tests" table has no rows`);

  const files = readdirSync('docs/unstable').filter(name => name.endsWith('.md')).sort();
  const rows = [], notes = [], pointers = [];
  let shape = true;
  for (const name of files) {
    const content = readFileSync(join('docs/unstable', name), 'utf8').split('\n').filter(line => line.trim() !== '');
    const own = content.filter(line => /^\| #\d+/.test(line));
    for (const line of own) {
      const issue = /^\| #(\d+)/.exec(line)[1];
      if (name !== `${issue}.md`) {
        console.error(`docs/unstable/${name}: named after ${issue}`);
        shape = false;
      }
      rows.push(line);
    }
    for (const line of content.filter(line => !/^\| #\d+/.test(line))) {
      const pointer = /^(?:Repeat note|See also): \[([^\]]+)\]/.exec(line);
      if (pointer) pointers.push({ name, target: pointer[1] });
      else notes.push(line);
    }
    if (own.length !== 1) {
      console.error(`docs/unstable/${name}: ${own.length} rows, not one`);
      shape = false;
    }
  }
  for (const { name, target } of pointers) if (!files.includes(target)) {
    console.error(`docs/unstable/${name}: points at ${target}, which does not exist`);
    shape = false;
  }

  const difference = (label, old, now) => {
    const before = new Set(old), after = new Set(now);
    const missing = old.filter(line => !after.has(line));
    const extra = now.filter(line => !before.has(line));
    for (const line of missing) console.error(`missing from docs/unstable/: ${label}: ${line.slice(0, 160)}`);
    for (const line of extra) console.error(`only in docs/unstable/: ${label}: ${line.slice(0, 160)}`);
    if (missing.length + extra.length) process.exitCode = 1;
    return missing.length + extra.length === 0;
  };
  const same = [
    shape,
    difference('row', oldRows, rows),
    difference('repeat note', [...new Set(sentences)], notes),
  ];
  // A duplicated row or note is a failure of "exactly one file", which a set compare above cannot see.
  for (const [index, [label, all]] of [['row', rows], ['repeat note', notes]].entries()) {
    for (const line of new Set(all)) if (all.filter(other => other === line).length > 1) {
      console.error(`two files hold one ${label}: ${line.slice(0, 160)}`);
      process.exitCode = 1;
      same[index + 1] = false;
    }
  }
  const now = readFileSync('docs/testing.md', 'utf8');
  if (/^\| #\d+/m.test(now)) {
    console.error('docs/testing.md still holds a per-issue row');
    process.exitCode = 1;
    same[0] = false;
  }
  console.log(`${from}: ${oldRows.length} rows and ${new Set(sentences).size} repeat notes; docs/unstable/: ${files.length} files`);
  const ok = same.every(Boolean);
  if (!ok) process.exitCode = 1;
  console.log(ok ? 'no difference' : 'difference (see above)');
}
