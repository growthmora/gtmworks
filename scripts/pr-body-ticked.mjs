// A step of the required `check` (.github/workflows/ci.yml, #1332): a pull request is opened only when every line of its
// ticket's acceptance list, the Hermes charter's four included, is ticked in its body with where it was proved. This
// step fails a pull request whose body holds an unticked box (`- [ ]`). It reads the pull request's body only (PR_BODY,
// from the event), with no model; a box quoted inside a fenced code block or an HTML comment is no box, as GitHub
// renders it. A push or a group of the merge queue has no body, and an empty body passes.
const unticked = /^\s*(?:[-*+]|\d+[.)])\s+\[ \]/;
const fence = /^\s*(```|~~~)/;
let inFence = null;
const open = [];
for (const line of (process.env.PR_BODY ?? '').replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
  const marker = line.match(fence)?.[1];
  if (marker && (inFence === null || inFence === marker)) {
    inFence = inFence === null ? marker : null;
    continue;
  }
  if (inFence === null && unticked.test(line)) open.push(line.trim());
}
if (open.length > 0) {
  console.error('The pull request body leaves a box of its acceptance list unticked (#1332). Tick each line with where it was proved, then push again:');
  for (const line of open) console.error(`  ${line}`);
  process.exit(1);
}
console.log('Every box in the pull request body is ticked.');
