// A step of the required `check` (.github/workflows/ci.yml, #1332, ADR 0044): it fails a pull request whose body holds
// an unticked box (`- [ ]`). It reads the pull request's body (PR_BODY, from the event), with no model. A box quoted
// in a fenced code block is no box, as GitHub renders it; one in a blockquote is one. An HTML comment is no exemption: a
// box written in one fails, so no comment marker can hide a real box after it. A push or a group of the merge queue has
// no body, and an empty body passes.
// One unticked line passes (#3130, Omar's decision 0194): a line of a findings ticket the building session judged wrong is
// answered on that ticket with why, and the body leaves it unticked, as the ticket wrote it (`<title> — from <source>`,
// scripts/finding.mjs), with the link to that answer, a comment on an issue the body closes (`Closes #3012` … `https://github.com/<owner>/<repo>/issues/3012#issuecomment-345`). A link to a comment on
// another issue, a box with no link, or a line that is no findings line (a charter line, an ordinary acceptance line) still fails.
// The step reads, with `gh api` over REST and the job's token (`issues: read`, #3136), the closed issue and the comment the
// link names, and accepts the line only when the issue is a findings ticket (the mark scripts/finding.mjs writes in it), it
// lists the line (one of its findings lines, as written, starts it, as a title may hold ` — from `: #3179; or, for a line a
// person shortened, its title), and the comment is on that issue: a made-up link, or a line the ticket never wrote, fails. A read
// that fails fails the step with its reason. A body with every box ticked reads nothing. The answer's text is the
// reviewer's to read; `docs/agents/issue-tracker.md` says which lines may be answered so.
import { closedBy, isRepository } from './closing-keywords.mjs';
import { FROM, TICKET, findingTexts, listed } from './finding.mjs';
import { firstLineOf, realGh } from './gh-rest.mjs';

const quote = /^(?: {0,3}>\s?)*/;
// A backtick fence's info string holds no backtick (CommonMark): such a line is inline code.
const opening = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/;
const unticked = /^\s*(?:[-*+]|\d+[.)])\s+\[ \]/;
const body = process.env.PR_BODY ?? '';
const repository = process.env.GITHUB_REPOSITORY ?? '';
const closed = closedBy(body, repository);
const reasons = [];
/** The answer the line adds to a findings line the ticket lists, or undefined when it lists none: one of its findings lines,
 * as written (`findingTexts`), starts the line, so a title that holds ` — from ` itself is read whole (#3179), and the answer
 * is what follows it, so a link the finding's own source cites answers nothing; else, for a line a person shortened, its
 * text before its first ` — from ` is a title the ticket lists, and the answer is read from the whole line. */
function answerOf(ticketBody, text, title) {
  const written = findingTexts(ticketBody).find(line => text.startsWith(line) && answerFollows(text.slice(line.length)));
  if (written !== undefined) return text.slice(written.length);
  return listed(ticketBody, title) ? text : undefined;
}
/** What may follow a written line: nothing, or the answer after a space or a `:`, `,` or `;` and a space, so a source the
 * line extends (`#30011`, `…/pull/3001/files`) is another source. */
const answerFollows = rest => rest === '' || /^(\s|[:,;](\s|$))/.test(rest);
/** Why a link does not answer a findings line (`text`, its first ` — from ` cutting `title`), or nothing when it does: the
 * issue it names is a findings ticket that lists the line, and the comment is on that issue. */
function refusal(text, title, name, number, id) {
  let issue;
  try { issue = JSON.parse(realGh(['api', `repos/${name}/issues/${number}`])); } catch (error) { return `could not read #${number}: ${firstLineOf(error)}`; }
  if (!String(issue.body ?? '').includes(TICKET)) return `#${number} is no findings ticket (it carries no \`${TICKET}\` mark)`;
  const answer = answerOf(issue.body, text, title);
  if (answer === undefined) return `#${number} does not list ${JSON.stringify(title)}`;
  if (!answer.includes(`/issues/${number}#issuecomment-${id}`)) return `the link to comment ${id} is in the finding as #${number} wrote it, not in its answer`;
  let comment;
  try { comment = JSON.parse(realGh(['api', `repos/${name}/issues/comments/${id}`])); } catch (error) { return `could not read comment ${id} on #${number}: ${firstLineOf(error)}`; }
  const on = String(comment.issue_url ?? '').match(/\/issues\/(\d+)$/)?.[1];
  if (on !== number) return `comment ${id} is on #${on ?? '?'}, not #${number}`;
  return undefined;
}
/** Whether a line is a findings line answered by a real comment on a findings ticket the body closes that lists it. */
function answered(line) {
  const at = line.indexOf(FROM);
  if (at === -1) return false;
  const text = line.replace(unticked, '').trim();
  const title = line.slice(0, at).replace(unticked, '').trim();
  const links = [...line.matchAll(/https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/(\d+)#issuecomment-(\d+)/g)]
    .filter(([, name, number]) => isRepository(name, repository) && closed.has(number));
  const why = [];
  for (const [, name, number, id] of links) {
    const reason = refusal(text, title, name, number, id);
    if (!reason) return true;
    why.push(reason);
  }
  reasons.push(...why.map(reason => `${line.trim()}: ${reason}`));
  return false;
}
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
  if (reasons.length) {
    console.error('A line\'s answer link was read and refused (#3136):');
    for (const reason of reasons) console.error(`  ${reason}`);
  }
  process.exit(1);
}
console.log('Every box in the pull request body is ticked.');
