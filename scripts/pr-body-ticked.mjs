// A step of the required `check` (.github/workflows/ci.yml, #1332, ADR 0044): it fails a pull request whose body holds
// an unticked box (`- [ ]`). It reads the pull request's body only (PR_BODY, from the event), with no model. A box quoted
// in a fenced code block is no box, as GitHub renders it; one in a blockquote is one. An HTML comment is no exemption: a
// box written in one fails, so no comment marker can hide a real box after it. A push or a group of the merge queue has
// no body, and an empty body passes.
// One unticked line passes (#3130, Omar's decision 0194): a line of a findings ticket the building session judged wrong is
// answered on that ticket with why, and the body leaves it unticked, as the ticket wrote it (`<title> — from <source>`,
// scripts/finding.mjs), with the link to that answer, a comment on an issue the body closes (`Closes #3012` … `https://github.com/<owner>/<repo>/issues/3012#issuecomment-345`). A link to a comment on
// another issue, a box with no link, or a line that is no findings line (a charter line, an ordinary acceptance line) still fails. The step reads no issue, so the answer's text is the reviewer's to
// read; `docs/agents/issue-tracker.md` says which lines may be answered so.
import { closedBy, isRepository } from './closing-keywords.mjs';

const quote = /^(?: {0,3}>\s?)*/;
// A backtick fence's info string holds no backtick (CommonMark): such a line is inline code.
const opening = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/;
const unticked = /^\s*(?:[-*+]|\d+[.)])\s+\[ \]/;
const body = process.env.PR_BODY ?? '';
const repository = process.env.GITHUB_REPOSITORY ?? '';
const closed = closedBy(body, repository);
/** Whether a line is a findings line that links to its answer: a comment on an issue the body closes. */
const answered = line => line.includes(' — from ') && [...line.matchAll(/https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/(\d+)#issuecomment-\d+/g)]
  .some(([, name, number]) => isRepository(name, repository) && closed.has(number));
let fence = null;
const open = [];
for (const raw of body.split(/\r?\n/)) {
  const prefix = raw.match(quote)[0];
  const depth = prefix.split('>').length - 1;
  const line = raw.slice(prefix.length);
  // A fence ends with its blockquote, as GFM closes it with its container.
  if (fence && depth < fence.depth) fence = null;
  if (fence) {
    const close = line.match(/^ {0,3}(`{3,}|~{3,})\s*$/)?.[1];
    if (close && close[0] === fence.marker[0] && close.length >= fence.marker.length) fence = null;
  } else if (opening.test(line)) {
    fence = { marker: line.match(opening)[1], depth };
  } else if (unticked.test(line) && !answered(line)) {
    open.push(raw.trim());
  }
}
if (open.length > 0) {
  console.error("The pull request body leaves a box of its ticket's acceptance list unticked (#1332). Tick each line with where it was proved (a line of a findings ticket judged wrong may stay unticked with the link to the comment on the ticket that answers it), then push again:");
  for (const line of open) console.error(`  ${line}`);
  process.exit(1);
}
console.log('Every box in the pull request body is ticked.');
