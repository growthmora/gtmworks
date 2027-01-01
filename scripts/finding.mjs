import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { closedBy, isRepository } from './closing-keywords.mjs';
import { pages, post, realGh } from './gh-rest.mjs';
import { charterWith } from './hermes-charter.mjs';
import { STATES, labelNames } from './issue-state.mjs';
import { repository as ownRepository } from '../lib/repository.mjs';

// A finding is filed as a complete brief and lands where it is built (#3130, Omar's decision 0194 of 2026-12-13; before it,
// #2903 and decision 0177): what a build session meets outside its ticket, a real finding of a review that landed late, a
// failing test of a nightly run.
//
// A fault (`--category bug` or `enhancement`) holds four headed parts in its body: **What is wrong** (naming the file),
// **The fix** (its shape), **Proved by** (the test) and **Home** (one of the charter's four answers); a finding without
// them, or without its category, is refused with the form (`FORM`). It is one acceptance line of its area's open findings
// ticket of its category (an area may have one of each), labelled `ready-for-agent`, its category and the area, titled `<area>: findings of <date>`, so it is built
// without waiting for triage; `--effort high` adds `effort:high` to the ticket. A ticket labelled `building` (set by the
// cloud dispatcher when it launches the ticket's session) or closed by an open pull request is taken and never written:
// the finding opens the area's next ticket. The ticket's charter says each line names its own Home, and its body says the
// building session checks each line on `main` first (`docs/agents/issue-tracker.md`).
// A wish (`--category wish`) or a finding that needs Omar's call (`--needs-omar`: a product choice, money, access, or
// anything new a person would see that no decision settles) holds only **What is wrong** and **Why**, and goes to the
// area's one issue waiting for triage, as before #3130.
//
// An area is one of the repository's `area:` labels (Omar's decision 0178 of 2026-12-12), read from GitHub: any other is
// refused with the list, and a new area is a new label, made at triage. The area's issue of either kind is found by its
// labels and the mark this script writes in each one it opens (`INTAKE` for triage, `TICKET` for a findings ticket), never
// by its title: an ordinary report triage labels with an area while it is still in `needs-triage` is never taken for it
// (#2927). A triage issue is open, `needs-triage`, the area, with none of the states triage moves it to; a findings ticket
// is open, `ready-for-agent`, the area, with no other state and not taken. Each finding is one checklist line, with where
// it came from, and its body is one comment. A finding whose title is already a line of the issue is a comment there, not
// a second line.
// Only `gh api` is called, with REST paths: a cloud session's `gh issue` and every GraphQL call fail (the open pull
// requests that close an issue are read from their bodies, as GitHub's REST has no list of them). A body goes on stdin
// (`--input -`), so no length of it meets the limit of one argument.
// The issue is read again just before it is written, and left for a new one if it was moved on or taken meanwhile; the
// comment goes first and the line second, so a filing cut between the two leaves the details and a retry adds only the line.
// A findings ticket is opened without `ready-for-agent`, the label the dispatcher launches a session on, and gets it only
// once the comment holding its first brief is posted; one whose comment or label write fails, and that a read then shows
// without the label, is closed (#3136). `.github/workflows/issue-state.yml` leaves a findings ticket stateless meanwhile.
// shortcut: a filing cut off between the open and the label (the process killed, or the close failing too) leaves a
// stateless ticket that no list finds; its retry opens another. Upgrade when one is seen.
// GitHub's labels-filtered list shows a new issue only a couple of seconds after it is opened (three issues opened for
// four findings filed in a row, 2026-12-12, #2927), so a filing that opens an issue waits for the list to settle, lists
// again, and when the area has a lower-numbered issue of the same kind it files there and closes its own as a duplicate:
// two filings that each opened one converge on the lowest. It reads its own issue again first and keeps it open, its
// finding with it, when another filing added a line or a comment there or a session took it meanwhile (#3145).
// GitHub keeps 65,536 characters of an issue's body: a finding whose line would pass that is filed as its comment alone,
// which says the list is full, so the area keeps its one issue and no later finding is refused (#2927). A comment is kept
// to as many: a wish's or a call's is cut, but a fault's is its whole brief, so a fault too long for one is refused before
// any call, naming the part to shorten (#3145).
// A fault is built on `main`: each repository path its **What is wrong** names (`dir/file.ext`, a URL's path left out) is
// read there, with the export it names after it (`path:name` or `path#name`, a line number being digits), before anything
// is written. One `main` lacks is refused with exit code 2, naming the open pull requests that change that file: the
// finding is posted as a comment on that pull request, so no session is launched on a base `main` does not have (#3775;
// #3736 fixed a tab only #3738 had, and its session waited about an hour on it). A path any other part names, and an
// identifier any part names in backticks that no file the brief names holds on `main`, may be what the fix creates: it is
// refused the same way only when an open pull request holds it, a name in its head's copy of one of those files (#5494;
// #5470's fix built on a component only #5469 had). A wish or a call for Omar names no file to build on and is not
// checked. A bare file name (`file.mjs`) names no path and is not read.
// An order to build a fault after other work is kept as the dispatcher reads it, a native blocked-by edge (#5903; #5865's
// prose said "after" an open pull request, and its session waited about three hours for it). Each issue or pull request
// **The fix** names is read before anything is written: an open pull request refuses the fault with exit code 2, as code
// only it holds does; an open issue the fix says it is built after (`orderedAfter`) puts the fault on a ticket of its own
// (`WAITS`), which no other finding joins, blocked by that issue before it is `ready-for-agent`. A closed one is no order.
// shortcut: the order is read from the wordings `orderedAfter` lists. Upgrade when a brief words one it misses.
// shortcut: a head cut before `main` removed a name still holds it, and a brief naming both the removed name and its file
// is refused for it. Upgrade when one is seen.
// shortcut: two findings of one area filed within the same second can each read the body before the other writes it, and
// one line is lost (both comments stay). Sessions share no lock to serialize them on (#2927). Upgrade when one is seen.
// So too a line or a `building` label that reaches a filing's own new issue between its second read and its close as a
// duplicate (#3145): that read narrows the window to a moment, and a session launched on the new ticket before the settle
// that has not yet labelled it is closed under it.
//
// Usage: node scripts/finding.mjs areas
//          prints each `area:` label, what it covers, its open triage issue and its open findings ticket, if any
//        node scripts/finding.mjs form
//          prints the form a finding's body follows
//        node scripts/finding.mjs file --area <area:label> --title <one line> --source <where it came from> [--body-file <file> | --body <text>]
//                                          --category bug|enhancement [--effort high]      a fault: lands on the findings ticket
//                                          --category wish | --needs-omar [--category …]   waits for triage
//          files the finding; prints what it did
//          exits 2 on a fault naming code `main` does not have, naming the open pull requests that hold it (#3775, #5494),
//          and on one whose fix names an open pull request (#5903)
// The repository is GITHUB_REPOSITORY, else this one (lib/repository.mjs). FINDING_SETTLE_MS sets the wait for GitHub's
// list after an issue is opened (6000 ms; a test with a stand-in `gh` sets 0).

export const TRIAGE = 'needs-triage';
export const READY = 'ready-for-agent';
/** The label the cloud dispatcher sets on a ticket when it launches its session: such a ticket is never written (#3130). */
export const BUILDING = 'building';
export const EFFORT_HIGH = 'effort:high';
/** The states triage moves an issue to: an issue that carries one is no longer waiting, whatever else it carries. */
const MOVED_ON = STATES.filter(state => state !== TRIAGE);
/** The mark an area's triage issue carries, written by this script in each one it opens: the labels alone also fit an
 * ordinary report that triage gave an area while it waits (#2927). */
export const INTAKE = '<!-- findings-to-triage: scripts/finding.mjs -->';
/** The mark an area's findings ticket carries, written by this script in each one it opens (#3130). */
export const TICKET = '<!-- findings-ticket: scripts/finding.mjs -->';
/** The mark beside it in the ticket of one fault that is built after open issues: no other finding is added there (#5903). */
const WAITS = '<!-- findings-ticket-waits: scripts/finding.mjs -->';
/** Whether an issue (`body`, label names) is a triage issue this script opened, still waiting: its mark and `needs-triage`,
 * and none of the states triage moves it to. */
const waitingIntake = ({ body, labels }) => String(body ?? '').includes(INTAKE) && labels.includes(TRIAGE) && !labels.some(label => MOVED_ON.includes(label));
/** Whether an issue is a findings ticket this script opened that no session has: its mark and `ready-for-agent`, no
 * other state, and not labelled `building`. An open pull request that closes it is checked apart (`closedByOpenPulls`). */
const untakenTicket = ({ body, labels }) => String(body ?? '').includes(TICKET) && labels.includes(READY) && !labels.includes(BUILDING) && !labels.some(label => STATES.includes(label) && label !== READY);
/** Whether an issue is one that waits on other issues, its one fault's own; and whether it is one open to new lines. */
const waitingTicket = issue => untakenTicket(issue) && issue.body.includes(WAITS);
const openTicket = issue => untakenTicket(issue) && !issue.body.includes(WAITS);
/** The categories a finding may name (`docs/agents/triage-labels.md`). `flaky` is the recorder's. */
export const CATEGORIES = ['bug', 'enhancement', 'wish'];
/** The categories of a fault: a finding of one lands on its area's findings ticket, ready to build. */
export const FAULTS = ['bug', 'enhancement'];
/** The headed parts of a fault's brief, and of a wish's or a call for Omar's (#3130). */
export const FAULT_PARTS = ['What is wrong', 'The fix', 'Proved by', 'Home'];
export const TRIAGE_PARTS = ['What is wrong', 'Why'];
const PART_NAMES = [...new Set([...FAULT_PARTS, ...TRIAGE_PARTS])];
/** GitHub's limit on an issue's body and a comment's; a longer finding body is cut, with a line that says so. */
const LIMIT = 65536;
const AREA = 'area:';
export const FROM = ' — from ';
const CHARTER = '## Hermes charter';

const HOMES = '"Hermes has it: <file or route in the pinned Engine or in Hermes Desktop>" · "New work of Agents: built in gtmworks\'s plugin, beside Hermes\'s code" · "About people: <what>" · "A removal"';

/** The form a finding's body follows, printed when one is refused and by `node scripts/finding.mjs form`. */
export const FORM = [
  'A fault (--category bug or enhancement) is filed complete, ready to build: its body holds four headed parts.',
  '',
  '## What is wrong',
  'What fails and where, naming the file as `main` has it (`path/to/file.mjs:12`, an export as `path/to/file.mjs:name`); code only an open pull request has, named here or in any part below, is a comment on that pull request instead.',
  '',
  '## The fix',
  'Its shape: what changes, in which file. Work it is built after is named as an open issue (`Build it after #<issue>`), and the finding then waits for it; one that builds on an open pull request is a comment on that pull request instead.',
  '',
  '## Proved by',
  'The test that fails before the fix and passes after it.',
  '',
  '## Home',
  `One of the charter's four answers: ${HOMES}.`,
  '',
  'A wish (--category wish), or a finding marked --needs-omar (a product choice, money, access, or anything new a person would see that no decision settles), waits for triage: its body holds two.',
  '',
  '## What is wrong',
  'What is wrong or missing, and where.',
  '',
  '## Why',
  'Why it matters, and what Omar is asked to decide.',
  '',
  'A part\'s heading may be a Markdown heading (`## The fix`) or a bold line (`**The fix**`, its text on the same line or below).',
].join('\n');

const numbers = issues => issues.map(({ number }) => `#${number}`).join(', ');
const oneLine = text => String(text ?? '').replace(/\s+/g, ' ').trim();
const titleKey = title => oneLine(title).toLowerCase().toWellFormed();

const triageCharter = charterWith(`Triage writes here, when it moves this issue to \`ready-for-agent\`, which of the four answers the work is (${HOMES}).`);
const ticketCharter = charterWith('Each line names its own Home, in the **Home** part of the comment that names it; the pull request ticks this line with each one\'s.');

/** A part's name if the line is its heading (a Markdown heading, or a bold name at the start of the line), and the text
 * that follows it on the same line. */
function headingOf(line) {
  const marked = line.match(/^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/);
  const bold = marked ? undefined : line.match(/^\s*\*\*([^*]+?)\*\*\s*(.*)$/);
  const name = oneLine(marked?.[1] ?? bold?.[1] ?? '').replace(/[\s:.]+$/, '').toLowerCase();
  const part = name && PART_NAMES.find(known => known.toLowerCase() === name);
  return part && { part, rest: bold ? bold[2].replace(/^[:.]\s*/, '') : '' };
}

/** The headed parts of a finding's body, each with its text (a part named twice keeps both texts). */
export function briefParts(body) {
  const parts = {};
  let current;
  let fence = false;
  for (const line of String(body ?? '').split(/\r?\n/)) {
    if (/^\s{0,3}(`{3,}|~{3,})/.test(line)) fence = !fence;
    const heading = fence ? undefined : headingOf(line);
    if (heading) {
      current = heading.part;
      parts[current] = [...(parts[current] ?? []), heading.rest];
    } else if (current) {
      parts[current].push(line);
    }
  }
  return Object.fromEntries(Object.entries(parts).map(([part, text]) => [part, text.join('\n').trim()]));
}

/** The extensions a named file has. */
const EXTENSION = '(?:[cm]?[jt]sx?|json|ya?ml|md|css|sql|sh|html|py|toml)';
/** A file named in a text: a path with a slash, or a name with an extension. */
const namesFile = text => new RegExp(`[\\w.-]/[\\w.-]|[\\w-]\\.${EXTENSION}\\b`, 'i').test(text);

/** The kind of a finding (`fault` or `triage`), or an error that names what it lacks and prints the form. */
export function kindOf({ category, needsOmar, body }) {
  if (category !== undefined && !CATEGORIES.includes(category)) throw new Error(`a category is one of ${CATEGORIES.join(', ')}, not ${category}`);
  const kind = needsOmar || category === 'wish' ? 'triage' : 'fault';
  const parts = briefParts(body);
  const lacking = [
    ...(kind === 'fault' && !FAULTS.includes(category) ? ['its category (--category bug or enhancement; a wish is --category wish, a call of Omar\'s --needs-omar)'] : []),
    ...(kind === 'fault' ? FAULT_PARTS : TRIAGE_PARTS).filter(part => !parts[part]).map(part => `its part **${part}**`),
    ...(kind === 'fault' && parts['What is wrong'] && !namesFile(parts['What is wrong']) ? ['the file in its **What is wrong**'] : []),
  ];
  if (lacking.length) throw new Error([`a ${kind === 'fault' ? 'fault' : (needsOmar ? 'finding for Omar' : 'wish')} needs ${lacking.join(', ')} (#3130).`, '', FORM].join('\n'));
  return kind;
}

/** A line's identity, hidden at its end: its title's key, encoded, so no title or source can be read as another's. */
const idOf = title => `<!-- finding: ${encodeURIComponent(titleKey(title).toWellFormed())} -->`; // a lone surrogate would throw
const ID = /<!-- finding: (\S+) -->\s*$/;
const lineOf = ({ title, source }) => `- [ ] ${title}${FROM}${source} ${idOf(title)}`;

/** The visible text of each findings line of a body (`<title> — from <source>`), its hidden identity left out (#3170). */
export const findingTexts = body => String(body ?? '').split(/\r?\n/)
  .map(line => line.match(/^\s*[-*] \[[ xX]\] (.+)$/)?.[1]).filter(item => item !== undefined && item.includes(FROM))
  .map(item => item.replace(ID, '').trim());

/** The title's key of a checklist line's text: its hidden identity's, or, in one a person wrote, the text before its first
 * ` — from ` (or the whole line). */
function keyOf(item) {
  const id = item.match(ID)?.[1];
  if (id !== undefined) return decodeURIComponent(id);
  const at = item.indexOf(FROM);
  return titleKey(at === -1 ? item : item.slice(0, at));
}

/** Whether an issue's body lists the title already: a checklist line whose key is the title's. */
export function listed(body, title) {
  const key = titleKey(title);
  return String(body ?? '').split(/\r?\n/).some(line => {
    const item = line.match(/^\s*[-*] \[[ xX]\] (.+)$/)?.[1];
    return item !== undefined && keyOf(item) === key;
  });
}

/** Whether a comment's words count in this repository: its writer has a place here, or is the workflows' own account. The
 * repository is public and anyone may comment on its issues, so any other comment is read as what a stranger says
 * (`docs/agents/issue-tracker.md`, "Whose words count"). @param {{author_association?:string,user?:{login?:string}|null}} comment */
export const counts = comment => ['OWNER', 'MEMBER', 'COLLABORATOR'].includes(comment?.author_association ?? '') || comment?.user?.login === 'github-actions[bot]';

/** What each unticked line of a findings ticket says: the line, its hidden identity left out, and the text of every
 * comment that counts and names it as its brief does (`commentText`'s first line), so a ticked line's brief says nothing (#4592). */
export function untickedFindings(body, comments) {
  const briefs = comments.filter(counts).map(comment => String(comment.body ?? ''))
    .map(text => ({ text, title: text.match(/^\*\*(.+)\*\*(?:, met again)?\r?(?:\n|$)/)?.[1] })).filter(({ title }) => title);
  return String(body ?? '').split(/\r?\n/).map(line => line.match(/^\s*[-*] \[ \] (.+)$/)?.[1]).filter(Boolean)
    .map(item => [item.replace(ID, ''), ...briefs.filter(({ title }) => titleKey(title) === keyOf(item)).map(({ text }) => text)].join('\n'));
}

function intakeBody(area, finding) {
  return [
    INTAKE,
    `The wishes and the calls for Omar of \`${area}\` waiting for triage, each filed by \`scripts/finding.mjs\` (#2903, #3130): one line below with where it came from, and what is wrong and why in the comment that names it. Triage decides each, groups the ones to build into a ticket, sets its effort and moves this issue on (\`docs/agents/triage-labels.md\`); the next one of the area then opens a new issue. A fault is not here: it is filed complete on the area's findings ticket.`,
    '',
    '## Acceptance',
    '',
    lineOf(finding),
    '',
    triageCharter,
  ].join('\n');
}

function ticketBody(area, finding, waits) {
  return [
    TICKET,
    ...(waits.length ? [WAITS, `**Built after ${numbers(waits)}**, which blocks this ticket: its one finding waits for that work, and no other is added here (#5903).`, ''] : []),
    `The findings of \`${area}\` ready to build, each filed complete by \`scripts/finding.mjs\` (#3130): one acceptance line below with where it came from, and its brief (what is wrong, the fix, the test that proves it, its Home) in the comment that names it.`,
    '',
    '**The building session checks each line on `main` first** (`docs/agents/issue-tracker.md`): a line already fixed is ticked in the pull request body with the commit that fixed it; a line it judges wrong is answered on this issue with why, and the pull request body leaves the line unticked with that answer\'s link, which `check` accepts. Once this ticket is `building` or a pull request that closes it is open, the next finding of the area opens a new ticket.',
    '',
    '## Acceptance',
    '',
    lineOf(finding),
    '',
    ticketCharter,
  ].join('\n');
}

/** The body with one more line at the end of the findings' list: before the charter, or at the end when a person removed it. */
function withLine(body, line) {
  const text = String(body ?? '');
  const at = text.indexOf(`\n${CHARTER}`);
  if (at === -1) return `${text.replace(/\s*$/, '')}\n${line}\n`;
  return `${text.slice(0, at).replace(/\s*$/, '')}\n${line}\n\n${text.slice(at + 1)}`;
}

const cut = '\n\n… cut here: GitHub keeps 65,536 characters of a comment.';

const fullNote = '\n\nThe list of findings above is full (GitHub keeps 65,536 characters of an issue\'s body), so this finding has no line there: it is filed in this comment alone.';

/** A finding's comment before any cut: its title, where it came from, its marks and its body. */
function commentText({ title, source, body, category, needsOmar }, again) {
  const marks = [...(category ? [`Category: \`${category}\``] : []), ...(needsOmar ? ['**Needs Omar\'s call**'] : [])];
  return [
    `**${title}**${again ? ', met again' : ''}`,
    '',
    `From ${source}.${marks.length ? ` ${marks.join('. ')}.` : ''}`,
    ...(oneLine(body) ? ['', String(body).trim()] : []),
  ].join('\n');
}

/** A fault's comment is its whole brief, so a cut would lose its fix, proof or Home after `kindOf` checked them (#3145): a
 * brief whose comment would pass the limit, however it is written (met again, or into a full list), is refused before any
 * call, naming its longest part to shorten. A wish's or a call's comment is still cut. */
function refuseTooLongFault(clean) {
  const length = commentText(clean, true).length + fullNote.length;
  if (length <= LIMIT) return;
  const [longest] = Object.entries(briefParts(clean.body)).sort(([, a], [, b]) => b.length - a.length);
  throw new Error(`a fault's brief is one comment, and GitHub keeps 65,536 characters of a comment: this one would be ${length} with its title, source and notes; shorten its **${longest[0]}** (${longest[1].length} characters), or link a long log instead of pasting it (#3145).`);
}

/** The repository paths a text names, each with the export named after it, if any: `dir/file.ext`, `dir/file.ext:12` (a
 * line), `dir/file.ext:name` or `dir/file.ext#name`. A path inside a URL, or one starting at `/`, is none. */
export function namedPaths(text) {
  const named = new Map();
  const pattern = new RegExp(`(?<![\\w./:#-])((?:[\\w.-]+/)+[\\w.-]*[\\w-]\\.${EXTENSION})\\b(?:[:#]([A-Za-z_$][\\w$]*))?`, 'g');
  for (const [, raw, name] of String(text ?? '').matchAll(pattern)) {
    const path = raw.replace(/^(?:\.\/)+/, '');
    if (path.startsWith('../')) continue;
    const names = named.get(path) ?? new Set();
    if (name && !/^L\d+$/.test(name)) names.add(name); // `#L40` is GitHub's line anchor, no export
    named.set(path, names);
  }
  return [...named].map(([path, names]) => ({ path, names: [...names] }));
}

// Words of the language itself: a brief that says "returns `undefined`" names no code of this repository.
const LANGUAGE = new Set(['async', 'await', 'boolean', 'false', 'null', 'number', 'object', 'string', 'true', 'undefined']);

// A file's name with its line anchor (`a.mjs#L12`), or a Markdown file's heading (`a.md#the-rule`).
const FILE_IN_CODE = new RegExp(`(?<![\\w./-])[\\w./-]*[\\w-]\\.(?:md#[\\w-]+|${EXTENSION}\\b(?!\\()(?:#L\\d+(?:-L\\d+)?)?)`, 'g');

// A fenced block, from its own line (which names its language) to the line that closes it, or to the text's end.
const FENCE = /^[ \t]*(`{3,}|~{3,})[^`\n]*\n([\s\S]*?)(?:^[ \t]*\1[`~]*[ \t]*$|(?![\s\S]))/gm;
// A span of any number of backticks; it ends at its paragraph's end at the latest, so a lone backtick does not turn the
// prose after it into code.
const SPAN = /(?<!`)(`+)(?!`)((?:(?!\n\s*\n)[\s\S])*?[^`])\1(?!`)/g;
// What stands before a name an import or a type gives (`import { Badge }`, `const mark: Badge`, `new Badge`).
const NAME_FOLLOWS = /(?:[:{,|&]|\b(?:as|extends|implements|import|new|type|typeof))\s*$/;

/** The identifiers a text names in backticks (a span, or a fenced block): each alone in its span (`name`, `name()`), and
 * among other code those no sentence or command is made of: a function called, a component's tag or object
 * (`<Badge />`, `Badge.draw`), a capitalised name an import or a type gives, or one holding a capital, a digit, `_` or
 * `$` past its start. A path, a file's name, an address, an HTML tag and a hyphenated name are none. */
export function namedIdentifiers(text) {
  const names = new Set();
  const codes = [];
  const prose = String(text ?? '').replace(FENCE, (_, fence, code) => { codes.push(code); return '\n\n'; });
  for (const [, , span] of prose.matchAll(SPAN)) codes.push(span);
  for (const raw of codes) {
    const code = raw.replace(/\bhttps?:\/\/\S+/g, ' ').replace(FILE_IN_CODE, ' ');
    const found = [...code.matchAll(/(<\/?)?(?<![\w$-])([A-Za-z_$][\w$]*)(?![\w$-])(?=(\s*\()?)(?=(\.\w)?)/g)].filter(([, tag, name]) => !LANGUAGE.has(name) && !(tag && /^[a-z]/.test(name)));
    for (const { 2: name, 1: tag, 3: called, 4: member, index } of found) {
      const functionCalled = called && code[index - 1] !== '.'; // `answer.json()` calls the platform's own
      const capitalised = /^[A-Z]/.test(name) && (member || NAME_FOLLOWS.test(code.slice(Math.max(0, index - 20), index)));
      if (found.length === 1 || tag || functionCalled || capitalised || /.[A-Z\d_$]/.test(name)) names.add(name);
    }
  }
  return [...names];
}

const SCRIPT = /\.[cm]?[jt]sx?$/;
/** A script's text with its comments blanked (a line comment to its end, a block comment keeping its line breaks), so a
 * commented-out export is none. A string or template literal is kept whole (a quoted string ends at its line at the
 * latest, so an apostrophe in JSX text does not swallow the file), and outside one the character after a backslash is kept, so `"https://…"` and a regex's `\/\/` start no comment (CodeRabbit's review of #3780). */
function withoutComments(text) {
  let out = '';
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '\\') { out += text.slice(i, i + 2); i++; continue; }
    if (quote) { out += char; if (char === quote || (char === '\n' && quote !== '`')) quote = null; continue; }
    if (char === '"' || char === "'" || char === '`') { quote = char; out += char; continue; }
    if (char === '/' && text[i + 1] === '/') {
      const end = text.indexOf('\n', i);
      i = (end === -1 ? text.length : end) - 1;
      continue;
    }
    if (char === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      const comment = text.slice(i, end === -1 ? text.length : end + 2);
      out += comment.replace(/[^\n]/g, ' ');
      i += comment.length - 1;
      continue;
    }
    out += char;
  }
  return out;
}

/** The names `export const|let|var` declares in a comment-free text: each top-level binding's, so a comma inside an
 * object, an array, a call or a string starts no binding. A declaration ends at a top-level `;`, or at a line break whose
 * line does not end in `,` or `=`. */
function declaredNames(text) {
  const names = [];
  for (const declaration of text.matchAll(/\bexport\s+(?:declare\s+)?(?:const|let|var)\s+/g)) {
    let depth = 0;
    let quote = null;
    let binding = '';
    const bindings = [];
    for (let i = declaration.index + declaration[0].length; i < text.length; i++) {
      const char = text[i];
      if (quote) { if (char === '\\') i++; else if (char === quote || (char === '\n' && quote !== '`')) quote = null; continue; }
      if (char === '"' || char === "'" || char === '`') { quote = char; continue; }
      if ('([{'.includes(char)) depth++;
      else if (')]}'.includes(char)) depth--;
      if (depth === 0 && (char === ';' || (char === '\n' && binding.trim() && !/[,=]\s*$/.test(binding)))) break;
      if (depth === 0 && char === ',') { bindings.push(binding); binding = ''; continue; }
      if (depth === 0 || '([{'.includes(char)) binding += char;
    }
    bindings.push(binding);
    for (const item of bindings) {
      const found = item.match(/^\s*([A-Za-z_$][\w$]*)\s*(?:[=:]|$)/);
      if (found) names.push(found[1]);
    }
  }
  return names;
}

const escaped = name => name.replace(/\$/g, '\\$');

/** Whether a script's text exports the name: a declaration (`export function name`, a class, a type…), any binding of
 * `export const|let|var` (`export const other = 1, name = 2`), or the name an export list gives (`export { name }`,
 * `export { other as name } from '…'`). A comment exports nothing. */
export function exportsName(source, name) {
  const text = withoutComments(source);
  const word = escaped(name);
  return new RegExp(`\\bexport\\s+(?:declare\\s+)?(?:default\\s+)?(?:async\\s+)?(?:abstract\\s+)?(?:function\\*?|class|type|interface|enum)\\s+${word}(?![\\w$])|\\bexport\\s+default\\s+${word}\\s*(?:;|$)`, 'm').test(text)
    || declaredNames(text).includes(name)
    || [...text.matchAll(/\bexport\s+(?:type\s+)?\{([^}]*)\}/g)].some(([, list]) => list.split(',').some(item => oneLine(item).replace(/^type\s+/, '').split(/\s+as\s+/).at(-1) === name));
}

/** Whether a text holds the name as a whole word (`ChatCounts` is not in `ChatCountsOld`, nor `card` in `pb-card`). */
const holdsName = (text, name) => new RegExp(`(?<![\\w$-])${escaped(name)}(?![\\w$-])`).test(text);

/** A refusal the command exits 2 on: the finding belongs on a pull request, not on `main`'s findings ticket (#3775). */
export class HeldOnPull extends Error {
  exitCode = 2;
}

/** A file's text at a ref (`main`, or a pull request's head), or undefined when the ref has no such file (GitHub's 404). */
function textAt({ repository, path, ref, gh }) {
  try {
    return gh(['api', '-H', 'Accept: application/vnd.github.raw', `repos/${repository}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(ref)}`]);
  } catch (error) {
    if (/HTTP 404|Not Found/.test(String(error.stderr || error.message))) return undefined;
    throw error;
  }
}

/** Refuses a fault that builds on code `main` lacks, naming the open pull requests that hold it.
 * What its **What is wrong** names there, a file or an export of one, must be on `main`: it is refused whether or not a pull
 * request holds it, and one is named only when it adds or changes the file and, for an export, its head exports the name,
 * so the finding is never handed to a session that does not own the code (#3775, CodeRabbit's late review of #3777).
 * A file any other part names, and an identifier any part names that none of the brief's files holds on `main`, may be
 * what the fix creates: it is refused only when an open pull request holds it (#5494). */
function refuseUnmergedBase({ repository, body, gh }) {
  const parts = briefParts(body);
  const paths = namedPaths(body);
  const onMain = new Map(paths.map(({ path }) => [path, textAt({ repository, path, ref: 'main', gh })]));
  const missing = [];
  const reported = new Set();
  for (const { path, names } of namedPaths(parts['What is wrong'])) {
    const text = onMain.get(path);
    const lacking = SCRIPT.test(path) ? names.filter(name => text === undefined || !exportsName(text, name)) : [];
    const headHolds = lacking.length ? head => lacking.every(name => exportsName(head, name)) : undefined;
    if (text === undefined) missing.push({ kind: 'file', paths: [path], headHolds, what: `\`${path}\` is not on \`main\`` });
    else if (lacking.length) missing.push({ kind: 'export', paths: [path], headHolds, what: `\`${path}\` has no export ${lacking.map(name => `\`${name}\``).join(', ')} on \`main\`` });
    for (const item of [path, ...lacking]) reported.add(item);
  }
  for (const { path } of paths) {
    if (onMain.get(path) === undefined && !reported.has(path)) missing.push({ kind: 'other file', paths: [path], what: `\`${path}\` is not on \`main\`` });
  }
  // A comment holds no code, on `main` or at a head.
  const codeOf = (text, path) => (SCRIPT.test(path) ? withoutComments(text) : text);
  const present = [...onMain].filter(([, text]) => text !== undefined).map(([path, text]) => ({ path, code: codeOf(text, path) }));
  for (const name of new Set([...namedIdentifiers(body), ...paths.flatMap(({ path, names }) => (SCRIPT.test(path) ? names : []))])) {
    if (reported.has(name) || present.some(({ code }) => holdsName(code, name))) continue;
    const headHolds = (head, path) => holdsName(codeOf(head, path), name);
    missing.push({ kind: 'name', paths: present.map(({ path }) => path), headHolds, what: `\`${name}\` is in no file the brief names on \`main\`` });
  }
  if (!missing.length) return;
  const pulls = pages(gh, `repos/${repository}/pulls?state=open`);
  // Each pull request's files are read once, whatever the number of paths missing; a file it removes it does not hold.
  const files = pulls.map(pull => ({ pull, kept: new Set(pages(gh, `repos/${repository}/pulls/${pull.number}/files`).filter(({ status }) => status !== 'removed').map(({ filename }) => filename)) }));
  // A head's copy of a file is read once too, and one that could not be read (a 502) is `null`.
  const heads = new Map();
  const headText = (pull, path) => {
    const key = `${pull.number}:${path}`;
    if (!heads.has(key)) {
      try {
        heads.set(key, pull.head?.sha ? textAt({ repository, path, ref: pull.head.sha, gh }) : undefined);
      } catch {
        heads.set(key, null);
      }
    }
    return heads.get(key);
  };
  // Each candidate holds the code, lacks it, or has a head that could not be read: an unread head is named apart, to
  // check by hand, and never hides a holder or stops the others being read (CodeRabbit's review of #3780).
  const verdict = (pull, touched, headHolds) => {
    if (!headHolds) return 'holds'; // the file itself is what `main` lacks
    const texts = touched.map(path => [headText(pull, path), path]);
    if (texts.some(([text, path]) => typeof text === 'string' && headHolds(text, path))) return 'holds';
    return texts.some(([text]) => text === null) ? 'unread' : 'lacks';
  };
  const held = missing.map(({ kind, paths: where, headHolds, what }) => {
    const judged = files.map(({ pull, kept }) => ({ pull, touched: where.filter(path => kept.has(path)) }))
      .filter(({ touched }) => touched.length).map(({ pull, touched }) => ({ pull, is: verdict(pull, touched, headHolds) }));
    const of = is => judged.filter(item => item.is === is).map(({ pull }) => pull);
    return { kind, what, by: of('holds'), unread: of('unread') };
  }).filter(({ kind, by, unread }) => ['file', 'export'].includes(kind) || by.length || unread.length);
  if (!held.length) return;
  const named = pull => `#${pull.number} ${pull.html_url ?? ''}`.trim();
  throw new HeldOnPull([
    'A fault is built on `main`, and this one names code `main` does not have (#3775, #5494):',
    ...held.filter(({ by, unread }) => by.length || !unread.length).map(({ kind, what, by }) => by.length
      ? `  ${what}: an open pull request holds it, ${by.map(named).join(', ')}.`
      : `  ${what}, and no open pull request holds it: ${kind === 'file' ? 'name the file as `main` has it (its path from the repository\'s root); a file the fix creates is named under **The fix** alone' : 'name an export `main` has, or the file alone'}.`),
    ...held.flatMap(({ what, unread }) => unread.map(pull => `  ${what}: the head of ${named(pull)} could not be read: check it by hand.`)),
    ...(held.some(({ by }) => by.length) ? ['A finding about code only an open pull request has is not filed: post it as a comment on that pull request, so its own session fixes it before the merge; once it is merged, the finding is filed.'] : []),
    ...(held.some(({ kind }) => kind === 'name') ? ['A name `main` has in another file is filed once the brief names that file too.'] : []),
  ].join('\n'));
}

/** A text with each way of naming an issue or a pull request of the repository written `#12` (a link, an address,
 * `owner/name#412`), another repository's left out, and the marks of emphasis and code removed. */
function plainReferences(text, repository) {
  const own = (whole, name, number) => (isRepository(name, repository) ? ` #${number}` : ' ');
  const address = 'https://github\\.com/([\\w.-]+/[\\w.-]+)/(?:issues|pull)/(\\d+)\\b(?:[/?#][\\w=&/?#-]*)?';
  return String(text ?? '')
    .replace(new RegExp(`\\[[^\\[\\]]{0,300}\\]\\(${address}\\)`, 'gi'), own)
    .replace(new RegExp(address, 'gi'), own)
    .replace(/(?<![\w./-])([\w.-]+\/[\w.-]+)#(\d+)(?!\w)/g, own)
    .replace(/[`*_[\]]/g, '');
}

const REFERENCE = '(?<![\\w#&])#\\d+(?!\\w)';
const referencesIn = text => [...new Set([...text.matchAll(new RegExp(REFERENCE, 'g'))].map(([found]) => Number(found.slice(1))))];

// The words that may stand between an order and what it names ("after the pull request of #12"), and the references it
// names: one, or a list (21 at most, so a long run is read at once), each with a note in brackets after it or not.
const BETWEEN = '(?:(?:the|both|open|issues?|tickets?|spec|pull|requests?|prs?|work|merge|close|closing|landing|of|in|on|from|by|for|that|closes|fixes)\\s+){0,8}';
const LISTED = `${REFERENCE}(?:(?:\\s*\\([^()]{0,200}\\))?(?:\\s*[,&+/]\\s*(?:and\\s+)?|\\s+(?:and|or)\\s+)${BETWEEN}${REFERENCE}){0,20}`;
// What an order names: the references right after it, or after a few words that end in a preposition ("the change in
// #12"), or in brackets ("the change (#12) lands"; "runs after the merge (#12)." only cites it). A "not" or an "as"
// among the words ends the order.
const SOME_WORDS = "(?:(?!(?:not|never|no|as|like)\\b)[\\w'-]{1,30}\\s+){0,6}";
const NAMED = `:?\\s+(?:${BETWEEN}|${SOME_WORDS}(?:of|in|for|from|by)\\s+)(${LISTED})`;
const BRACKETED = `:?\\s+(?:${SOME_WORDS}\\((${LISTED})\\)\\s+(?:is|are|has|have|lands?|merges?|closes?)\\b|\\((${LISTED})\\))`;
// "does not have to wait for #12", "no longer depends on #12" and "not after #12" give no order.
const NOT_DENIED = "(?<!(?:\\b(?:not|never|without|no need to|no longer)|n't)\\s+(?:(?!and\\b|but\\b|so\\b|yet\\b)\\w{1,20}\\s+){0,3})";
const CUE = '\\b(?:after|once|when|following|on top of|wait(?:s|ing)? (?:on|for)|blocked[ -](?:by|on)|depend(?:s|ing|ent)? on|(?:stacked|gated) on|prerequisites?|needs?|requires?|buil(?:ds?|t|ding) on)';
// "until" orders with a "not" before it ("do not build it until #12 merges"), except "do not wait until".
const UNTIL = "(?<!(?:\\b(?:not|never|no need to)|n't)\\s+(?:\\w{1,20}\\s+){0,2}wait\\s+)\\buntil(?:\\s+after)?";
// "do not wait for #12 before building this" gives none either; the references before this one in its list are passed over.
const WAIT_DENIED = "(?<!(?:\\b(?:not|never|without|no need to)|n't)\\s+(?:(?!and\\b|but\\b|so\\b|yet\\b)\\w{1,20}\\s+){0,5}(?:#\\d{1,9}(?:\\s*,\\s*(?:and\\s+|or\\s+)?|\\s+(?:and|or)\\s+)){0,20})";
const ORDERS = [
  `${NOT_DENIED}${CUE}${NAMED}`,
  `${NOT_DENIED}${CUE}${BRACKETED}`,
  `${UNTIL}${NAMED}`,
  `${UNTIL}${BRACKETED}`,
  `\\b(?:not|never|cannot)\\b[^.;\\n#]{0,60}\\bbefore${NAMED}`,
  `${WAIT_DENIED}(${LISTED})\\s+(?:(?:must|should|has|have|to|is|are|needs?|goes|go|be|lands?|merges?|merged|comes?|built|done|closed?)\\s+){0,5}(?:first|before (?:this|it|starting|building))\\b`,
  `(${LISTED})\\s+(?:is|are)\\s+(?:an?\\s+)?prerequisites?\\b`,
].map(order => new RegExp(order, 'gi'));

/** The numbers a fix says it is built after: `Build it after #12`, `once #12 is merged`, `it waits on #12 and #13`,
 * `#12 must land first` (#5903). A number it names otherwise (`as #12 does`) is none. */
export function orderedAfter(fix, repository) {
  const text = plainReferences(fix, repository);
  const named = ORDERS.flatMap(order => [...text.matchAll(order)].flatMap(([, ...lists]) => lists.filter(Boolean).flatMap(list => referencesIn(list.replace(/\([^()]*\)/g, ' ')))));
  return [...new Set(named)].sort((a, b) => a - b);
}

/** An issue or a pull request by its number, or undefined when GitHub has none (a 404, or a 410 for one deleted). */
function issueByNumber({ repository, number, gh }) {
  try {
    return JSON.parse(gh(['api', `repos/${repository}/issues/${number}`]));
  } catch (error) {
    if (/HTTP 4(?:04|10)|Not Found/.test(String(error.stderr || error.message))) return undefined;
    throw error;
  }
}

/** The open issues a fault's **The fix** says it is built after, each `{ number, id }` (`id` is what an edge names); a fix
 * that names an open pull request, in any words, is refused with it as the place to comment (#5903). */
function openWorkBefore({ repository, body, gh }) {
  const fix = briefParts(body)['The fix'];
  const open = referencesIn(plainReferences(fix, repository)).map(number => issueByNumber({ repository, number, gh })).filter(found => found?.state === 'open');
  const pulls = open.filter(found => found.pull_request);
  if (pulls.length) {
    throw new HeldOnPull([
      'A fault is built on `main`, and the **The fix** of this one names work that has not merged (#5903):',
      ...pulls.map(({ number, html_url: url }) => `  #${number} ${url ?? ''} is an open pull request.`),
      'It is not filed: post it as a comment on that pull request, so its own session fixes it before the merge; once it is merged, the finding is filed.',
    ].join('\n'));
  }
  const after = orderedAfter(fix, repository);
  return open.filter(({ number }) => after.includes(number)).map(({ number, id }) => ({ number, id }));
}

/** Gives an issue the native blocked-by edges it lacks on those it waits for. */
function blockBy({ repository, number, waits, gh }) {
  if (!waits.length) return;
  const path = `repos/${repository}/issues/${number}/dependencies/blocked_by`;
  const has = new Set(pages(gh, path).map(({ id }) => id));
  for (const { id } of waits) if (!has.has(id)) post(gh, 'POST', path, { issue_id: id });
}

function commentOf(clean, again, full = false) {
  const text = commentText(clean, again);
  const note = full ? fullNote : '';
  const room = LIMIT - note.length;
  return `${text.length > room ? `${text.slice(0, room - cut.length)}${cut}` : text}${note}`;
}

/** The repository's `area:` labels, by name, each with what it covers. */
export const areaLabels = ({ repository, gh }) => pages(gh, `repos/${repository}/labels`)
  .filter(label => label.name.startsWith(AREA))
  .map(({ name, description }) => ({ name, description: description ?? '' }))
  .sort((a, b) => a.name.localeCompare(b.name));

/** The numbers of the issues an open pull request of the repository closes, by the closing keywords of its body. */
export function closedByOpenPulls({ repository, gh }) {
  return new Set(pages(gh, `repos/${repository}/pulls?state=open`).flatMap(pull => [...closedBy(pull.body, repository)].map(Number)));
}

/** Where a kind of finding lands in an area: the labels its issue is listed by, whether an issue is one, what one is opened
 * as, and the labels a finding adds to one. A fault that waits on open issues (`waits`) lands on a ticket of its own, found
 * again by its title, whether or not the fault met again names the order (#5903). */
function destination({ repository, area, kind, category, effortHigh, title, waits, today, gh }) {
  if (kind === 'triage') {
    return {
      labels: [TRIAGE, area],
      fits: issue => issue.labels.includes(area) && waitingIntake(issue),
      opened: clean => ({ title: `Findings to triage: ${area}`, body: intakeBody(area, clean), labels: [TRIAGE, area, ...(category ? [category] : [])] }),
      afterBrief: [],
      refresh: () => {},
      adds: [],
      name: 'triage issue',
    };
  }
  let taken;
  const takenNow = number => (taken ??= closedByOpenPulls({ repository, gh })).has(number);
  return {
    labels: [READY, category, area],
    fits: issue => issue.labels.includes(area) && issue.labels.includes(category) && (waitingTicket(issue) ? listed(issue.body, title) : !waits.length && openTicket(issue)) && !takenNow(issue.number),
    // `ready-for-agent` is what the dispatcher launches a session on, so it goes on only once the brief is posted (#3136).
    opened: clean => ({ title: `${area.slice(AREA.length)}: findings of ${today}${waits.length ? `, after ${numbers(waits)}` : ''}`, body: ticketBody(area, clean, waits), labels: [category, area, ...(effortHigh ? [EFFORT_HIGH] : [])] }),
    afterBrief: [READY],
    // The open pull requests are read again after the settle: one opened meanwhile takes the ticket it closes.
    refresh: () => { taken = undefined; },
    adds: effortHigh ? [EFFORT_HIGH] : [],
    name: 'findings ticket',
  };
}

/** The open issues listed by the labels that fit, lowest first. */
function listOf({ repository, labels, fits, gh }) {
  return pages(gh, `repos/${repository}/issues?state=open&labels=${labels.map(encodeURIComponent).join(',')}`)
    .filter(issue => !issue.pull_request)
    .map(issue => ({ number: issue.number, body: issue.body, url: issue.html_url, labels: labelNames(issue) }))
    .filter(fits)
    .sort((a, b) => a.number - b.number);
}

/** Every `area:` label with what it covers, its open triage issue and its open findings ticket, if it has them. */
export function areas({ repository, gh }) {
  const intakes = listOf({ repository, labels: [TRIAGE], fits: waitingIntake, gh });
  const taken = closedByOpenPulls({ repository, gh });
  const tickets = listOf({ repository, labels: [READY], fits: issue => openTicket(issue) && !taken.has(issue.number), gh });
  const link = issue => issue && { number: issue.number, url: issue.url };
  return areaLabels({ repository, gh }).map(label => {
    const issue = link(intakes.find(candidate => candidate.labels.includes(label.name)));
    const ticket = link(tickets.find(candidate => candidate.labels.includes(label.name)));
    return { ...label, issue, ...(ticket ? { ticket } : {}) };
  });
}

/** The `area:` label the finding names (`area:tests`, or `tests` alone), or an error that lists them all. */
function areaOf(given, labels) {
  const name = oneLine(given).toLowerCase();
  // Matched without case on both sides; the label keeps GitHub's spelling.
  const label = labels.find(({ name: known }) => [name, `${AREA}${name}`].includes(known.toLowerCase()));
  if (label) return label.name;
  throw new Error([`${JSON.stringify(given)} is no area: an area is one of the repository's \`area:\` labels (a new one is made at triage):`, ...labels.map(({ name, description }) => `  ${name}  ${description}`)].join('\n'));
}

/** The issue as it is now: open or not, its body, labels and number of comments. */
function readIssue({ repository, number, gh }) {
  const issue = JSON.parse(gh(['api', `repos/${repository}/issues/${number}`]));
  return { number, open: issue.state === 'open', body: issue.body, url: issue.html_url, labels: labelNames(issue), comments: Number(issue.comments ?? 0) };
}

/** The issue as it is now, if it still fits; otherwise nothing. */
function current({ repository, number, fits, gh }) {
  const now = readIssue({ repository, number, gh });
  return now.open && fits(now) ? now : undefined;
}

/** The findings' lines of a body: its checklist lines before the charter. */
const findingLines = body => {
  const text = String(body ?? '');
  const at = text.indexOf(`\n${CHARTER}`);
  return (at === -1 ? text : text.slice(0, at)).split(/\r?\n/).filter(line => /^\s*[-*] \[[ xX]\] /.test(line));
};

/** How long GitHub's labels-filtered list takes to show a new issue, with room to spare (measured about 2 s). */
const SETTLE_MS = Number(process.env.FINDING_SETTLE_MS ?? 6000);
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Writes the finding into an issue that fits: the details first, then its line unless it is listed already or the body has
 * no room for it (`full`: the comment alone, which says so), then the labels the finding adds that it lacks. An issue it
 * waits on blocks the ticket first; when that edge cannot be written the ticket, this one fault's own, is closed as a new
 * one is, so no session is launched on it before that work, and filing again opens another. */
function addTo({ repository, issue, clean, adds, waits, gh }) {
  try {
    blockBy({ repository, number: issue.number, waits, gh });
  } catch (error) {
    post(gh, 'PATCH', `repos/${repository}/issues/${issue.number}`, { state: 'closed', state_reason: 'not_planned' });
    throw new Error(`#${issue.number} could not be blocked by ${numbers(waits)}, so it was closed: file the finding again. ${String(error.stderr || error.message).trim()}`, { cause: error });
  }
  const again = listed(issue.body, clean.title);
  const body = again ? undefined : withLine(issue.body, lineOf(clean));
  const full = body !== undefined && body.length > LIMIT;
  post(gh, 'POST', `repos/${repository}/issues/${issue.number}/comments`, { body: commentOf(clean, again, full) });
  if (body !== undefined && !full) post(gh, 'PATCH', `repos/${repository}/issues/${issue.number}`, { body });
  const missing = adds.filter(label => !issue.labels.includes(label));
  if (missing.length) post(gh, 'POST', `repos/${repository}/issues/${issue.number}/labels`, { labels: missing });
  return { action: again || full ? 'commented' : 'added', number: issue.number, url: issue.url, ...(full ? { full } : {}) };
}

/** Takes a fault that now waits off the area's findings ticket it was first filed on without its order, so no ready copy of it
 * is left: its line goes, and a ticket left with no line is closed. It runs after the fault is on its own ticket, so a
 * filing cut before it leaves the line, and a retry takes it off. */
function takeOff({ repository, area, category, title, to, gh }) {
  const taken = closedByOpenPulls({ repository, gh });
  const holds = issue => issue.labels.includes(area) && openTicket(issue) && !taken.has(issue.number) && listed(issue.body, title);
  for (const { number } of listOf({ repository, labels: [READY, category, area], fits: holds, gh })) {
    const issue = current({ repository, number, fits: holds, gh });
    if (!issue) continue;
    const gone = findingLines(issue.body).filter(line => listed(line, title));
    const body = issue.body.split(/\r?\n/).filter(line => !gone.includes(line)).join('\n');
    const empty = findingLines(body).length === 0;
    post(gh, 'POST', `repos/${repository}/issues/${number}/comments`, { body: `**${title}** waits on other work now, so its line moved to #${to}.` });
    post(gh, 'PATCH', `repos/${repository}/issues/${number}`, empty ? { state: 'closed', state_reason: 'duplicate' } : { body });
  }
}

/** What a filing did, in one line; a full list says so. */
export const filedLine = ({ action, number, url, full, waits }) => [`${action} #${number} ${url ?? ''}`.trim(), ...(full ? [`the list of #${number} is full (GitHub keeps 65,536 characters of an issue's body): the finding is filed as its comment alone`] : []), ...(waits ? [`#${number} waits on ${numbers(waits)} (a blocked-by edge each): it is built once that work is closed`] : [])].join('\n');

const todayUtc = () => new Date().toISOString().slice(0, 10);

/** Files one finding: `{ action: 'opened' | 'added' | 'commented', number, url, kind, full? }`. A fault lands on its area's
 * findings ticket, a wish or a call for Omar on its area's triage issue. `settle` waits for GitHub's list to show an issue
 * just opened (a stand-in `gh` that does not lag carries its own, `gh.settle`); `today` dates a ticket it opens. */
export function fileFinding({ repository, finding, gh, settle = gh.settle ?? (() => sleep(SETTLE_MS)), today = todayUtc() }) {
  const title = oneLine(finding.title);
  const source = oneLine(finding.source);
  for (const [name, value] of Object.entries({ area: oneLine(finding.area), title, source })) if (!value) throw new Error(`a finding needs its ${name}`);
  if (finding.effort !== undefined && finding.effort !== 'high') throw new Error(`an effort is high, or left out for a medium one, not ${finding.effort}`);
  const needsOmar = Boolean(finding.needsOmar);
  const kind = kindOf({ category: finding.category, needsOmar, body: finding.body });
  const clean = { title, source, body: finding.body ?? '', category: finding.category, needsOmar };
  let waits = [];
  if (kind === 'fault') {
    refuseTooLongFault(clean);
    waits = openWorkBefore({ repository, body: clean.body, gh });
    refuseUnmergedBase({ repository, body: clean.body, gh });
  }
  const area = areaOf(finding.area, areaLabels({ repository, gh }));
  const where = destination({ repository, area, kind, category: finding.category, effortHigh: finding.effort === 'high', title, waits, today, gh });
  // A fault that waits already is met again on its own ticket, never made a ready line of the area's (#5903).
  const list = () => {
    const fitting = listOf({ repository, labels: where.labels, fits: where.fits, gh });
    return fitting.find(waitingTicket) ?? fitting[0];
  };
  const done = filed => {
    if (waits.length) takeOff({ repository, area, category: finding.category, title, to: filed.number, gh });
    return filed;
  };
  const listedIssue = list();
  // Read again just before writing: it may have been moved on, taken, or its body edited since the list was read.
  const issue = listedIssue && current({ repository, number: listedIssue.number, fits: where.fits, gh });
  if (issue) return done({ ...addTo({ repository, issue, clean, adds: where.adds, waits, gh }), kind });
  const opened = post(gh, 'POST', `repos/${repository}/issues`, where.opened(clean));
  // The brief goes on before the issue is listed as ready (#3136); a ticket whose brief could not be posted is closed, so no
  // session is launched on a line without its brief, and the retry opens the area's ticket again.
  // A ticket whose label could not be added is closed too: no list would find it again, and the retry opens another.
  let labelTried = false;
  try {
    post(gh, 'POST', `repos/${repository}/issues/${opened.number}/comments`, { body: commentOf(clean, false) });
    blockBy({ repository, number: opened.number, waits, gh });
    labelTried = true;
    if (where.afterBrief.length) post(gh, 'POST', `repos/${repository}/issues/${opened.number}/labels`, { labels: where.afterBrief });
  } catch (error) {
    // A label write that failed in answer may still have landed: a ticket that is ready already holds its brief (the label
    // goes on only after it), and another filing may write to it, so after a label write only one a read shows still
    // without the label is closed. Before any label write the ticket cannot be ready: it is closed without a read (#3185).
    if (where.afterBrief.length) {
      try {
        if (!labelTried || !where.afterBrief.every(label => readIssue({ repository, number: opened.number, gh }).labels.includes(label))) {
          post(gh, 'PATCH', `repos/${repository}/issues/${opened.number}`, { state: 'closed', state_reason: 'not_planned' });
        }
      } catch { /* the error below names what failed */ }
    }
    throw error;
  }
  const kept = { action: 'opened', number: opened.number, url: opened.html_url, kind, ...(waits.length ? { waits } : {}) };
  // The list did not show an issue another filing opened a moment ago: once it settles, the lowest number is the area's.
  settle();
  where.refresh();
  const lowest = list();
  const earlier = lowest && lowest.number < opened.number && current({ repository, number: lowest.number, fits: where.fits, gh });
  if (!earlier) return done(kept);
  // Read its own issue again before closing it (#3145): another filing may have added its line there, or a session taken
  // it, since it was opened. Then it stays open, the finding with it: two issues of the area are allowed.
  const own = readIssue({ repository, number: opened.number, gh });
  // Its own brief is its one comment: a second is another filing's ("met again"), which a close would lose.
  const onlyOwn = findingLines(own.body).every(line => listed(line, title)) && own.comments <= 1;
  if (own.open && (!where.fits(own) || !onlyOwn)) return done(kept);
  const filed = addTo({ repository, issue: earlier, clean, adds: where.adds, waits, gh });
  if (!own.open) return done({ ...filed, kind });
  post(gh, 'POST', `repos/${repository}/issues/${opened.number}/comments`, { body: `Duplicate of #${earlier.number}, the area's ${where.name}, which GitHub's list did not show yet when this was opened; the finding is filed there.` });
  post(gh, 'PATCH', `repos/${repository}/issues/${opened.number}`, { state: 'closed', state_reason: 'duplicate' });
  return done({ ...filed, kind });
}

/** Files each finding of a run; one that fails is a warning naming it, and the rest are still filed. */
export function fileFindings({ repository, findings, gh }) {
  const filed = [];
  const failed = [];
  for (const finding of findings) {
    try {
      const done = fileFinding({ repository, finding, gh });
      filed.push(done);
      console.log(`${done.action} #${done.number}: ${finding.title}${done.full ? ` (the list of #${done.number} is full: the finding is its comment alone)` : ''}`);
    } catch (error) {
      failed.push(finding.title);
      console.log(`::warning::could not file ${finding.title}: ${String(error.stderr || error.message).trim()}`);
    }
  }
  return { filed, failed };
}

export { realGh };

export const repositoryName = () => process.env.GITHUB_REPOSITORY || ownRepository;

/** A flag that takes no value. */
const FLAGS = ['needs-omar'];

function options(args) {
  const out = {};
  for (let i = 0; i < args.length; i++) {
    const name = args[i].startsWith('--') ? args[i].slice(2) : undefined;
    if (name && FLAGS.includes(name)) { out[name] = true; continue; }
    if (!name || args[i + 1] === undefined) throw new Error(`expected --name value, got ${args[i]}`);
    out[name] = args[++i];
  }
  return out;
}

const usage = 'usage: node scripts/finding.mjs areas | form | file --area <area:label> --title <one line> --source <where it came from> [--body-file <file> | --body <text>] (--category bug|enhancement [--effort high] | --category wish | --needs-omar)';

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, ...rest] = process.argv.slice(2);
  try {
    if (command === 'areas') {
      for (const { name, description, issue, ticket } of areas({ repository: repositoryName(), gh: realGh })) {
        console.log(`${name}\t${description}\t${issue ? `#${issue.number} ${issue.url}` : 'no triage issue open'}\t${ticket ? `#${ticket.number} ${ticket.url}` : 'no findings ticket open'}`);
      }
    } else if (command === 'form') {
      console.log(FORM);
    } else if (command === 'file') {
      const given = options(rest);
      const body = given['body-file'] !== undefined ? readFileSync(given['body-file'], 'utf8') : given.body ?? '';
      const filed = fileFinding({ repository: repositoryName(), finding: { area: given.area, title: given.title, source: given.source, body, category: given.category, needsOmar: given['needs-omar'], effort: given.effort }, gh: realGh });
      console.log(filedLine(filed));
    } else {
      console.error(usage);
      process.exit(2);
    }
  } catch (error) {
    console.error(String(error.stderr || error.message).trim());
    if (error instanceof HeldOnPull) process.exit(error.exitCode);
    console.error(usage);
    process.exit(1);
  }
}
