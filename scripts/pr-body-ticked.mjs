// A step of the required `check` (.github/workflows/ci.yml, #1332, ADR 0044): it fails a pull request whose body holds
// an unticked box (`- [ ]`). It reads the pull request's body only (PR_BODY, from the event), with no model. A box quoted
// in a fenced code block is no box, as GitHub renders it; one in a blockquote is one. An HTML comment is no exemption: a
// box written in one fails, so no comment marker can hide a real box after it. A push or a group of the merge queue has
// no body, and an empty body passes.
const quote = /^(?: {0,3}>\s?)*/;
// A backtick fence's info string holds no backtick (CommonMark): such a line is inline code.
const opening = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/;
const unticked = /^\s*(?:[-*+]|\d+[.)])\s+\[ \]/;
let fence = null;
const open = [];
for (const raw of (process.env.PR_BODY ?? '').split(/\r?\n/)) {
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
  } else if (unticked.test(line)) {
    open.push(raw.trim());
  }
}
if (open.length > 0) {
  console.error("The pull request body leaves a box of its ticket's acceptance list unticked (#1332). Tick each line with where it was proved, then push again:");
  for (const line of open) console.error(`  ${line}`);
  process.exit(1);
}
console.log('Every box in the pull request body is ticked.');
