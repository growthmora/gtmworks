// A proof hack never reaches main (#2566): a line of `ci.sh` or `.github/workflows/ci.yml` marked TEMPORARY is a change
// a session made to prove something on CI and has to revert before its pull request. `./ci.sh static` runs this as its
// `temporary` step, so the pull request's own check is red until the line is gone. A manual run with `repeat`
// (scripts/ci-repeat.mjs) proves a flaky fix with no such line.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** The files that carry the marker's rule. */
export const FILES = ['ci.sh', '.github/workflows/ci.yml'];

const MARKER = /\bTEMPORARY\b/;

/** `file:line: text` for each line of `text` that holds the marker. */
export function marked(file, text) {
  return text.split('\n').flatMap((line, index) => (MARKER.test(line) ? [`${file}:${index + 1}: ${line.trim()}`] : []));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const found = FILES.flatMap(file => marked(file, readFileSync(file, 'utf8')));
  if (found.length) {
    console.error(`A line marked TEMPORARY is a proof hack that must not reach main; revert it (#2566):\n${found.join('\n')}`);
    process.exit(1);
  }
  console.log(`no line marked TEMPORARY in ${FILES.join(' or ')}`);
}
