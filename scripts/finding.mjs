import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { charterWith } from './full-suite-tickets.mjs';
import { STATES, labelNames } from './issue-state.mjs';
import { repository as ownRepository } from '../lib/repository.mjs';

// A finding goes to its area's one triage issue (#2903, Omar's decision 0177 of 2026-12-12): what a build session meets
// outside its ticket, a real finding of a review that landed late, a failing test of a nightly run. Each area has at most
// one open issue waiting for triage, made by this script; every finding of the area is one checklist line of its
// acceptance list, with where it came from, and its body is one comment. Omar triages one issue per area: he sets its
// effort and moves it on (`docs/agents/triage-labels.md`), and the next finding of the area opens a new issue, so the one
// being built is never changed under its session.
//
// An area is one of the repository's `area:` labels (Omar's decision 0178 of 2026-12-12), read from GitHub: any other is
// refused with the list, and a new area is a new label, made at triage. The area's issue is the open one labelled
// `needs-triage` and that label, with none of the states triage moves it to, that carries the mark this script writes in
// each issue it opens (`INTAKE`): an ordinary report triage labels with an area while it is still in `needs-triage` is
// never taken for it (#2927). Its title is never read. A finding whose
// title is already a line of the issue is a comment there, not a second line. A finding may name its category, which the
// issue it opens carries; triage sets the category of an issue opened without one.
// Only `gh api` is called, with REST paths: a cloud session's `gh issue` and every GraphQL call fail. A body goes on
// stdin (`--input -`), so no length of it meets the limit of one argument.
// The issue is read again just before it is written, and left for a new one if triage moved it on meanwhile; the comment
// goes first and the line second, so a filing cut between the two leaves the details and a retry adds only the line.
// GitHub's labels-filtered list shows a new issue only a couple of seconds after it is opened (three issues opened for
// four findings filed in a row, 2026-12-12, #2927), so a filing that opens an issue waits for the list to settle, lists
// again, and when the area has a lower-numbered triage issue it files there and closes its own as a duplicate: two
// filings that each opened one converge on the lowest.
// GitHub keeps 65,536 characters of an issue's body: a finding whose line would pass that is filed as its comment alone,
// which says the list is full, so the area keeps its one issue and no later finding is refused (#2927).
// shortcut: two findings of one area filed within the same second can each read the body before the other writes it, and
// one line is lost (both comments stay). Sessions share no lock to serialize them on (#2927). Upgrade when one is seen.
//
// Usage: node scripts/finding.mjs areas
//          prints each `area:` label, what it covers and its open triage issue, if it has one
//        node scripts/finding.mjs file --area <area:label> --title <one line> --source <where it came from> [--body-file <file> | --body <text>]
//                                          [--category bug|enhancement|wish]
//          adds the finding to its area's issue, or opens the issue; prints what it did
// The repository is GITHUB_REPOSITORY, else this one (lib/repository.mjs). FINDING_SETTLE_MS sets the wait for GitHub's
// list after an issue is opened (6000 ms; a test with a stand-in `gh` sets 0).

export const TRIAGE = 'needs-triage';
/** The mark an area's triage issue carries, written by this script in each one it opens: the labels alone also fit an
 * ordinary report that triage gave an area while it waits (#2927). */
export const INTAKE = '<!-- findings-to-triage: scripts/finding.mjs -->';
const isIntake = body => String(body ?? '').includes(INTAKE);
/** The states triage moves an issue to: an issue that carries one is no longer waiting, whatever else it carries. */
const MOVED_ON = STATES.filter(state => state !== TRIAGE);
/** The categories a finding may name; the issue it opens carries it (`docs/agents/triage-labels.md`). `flaky` is the recorder's. */
export const CATEGORIES = ['bug', 'enhancement', 'wish'];
/** GitHub's limit on an issue's body and a comment's; a longer finding body is cut, with a line that says so. */
const LIMIT = 65536;
const AREA = 'area:';
const FROM = ' — from ';
const CHARTER = '## Hermes charter';

const oneLine = text => String(text ?? '').replace(/\s+/g, ' ').trim();
const titleKey = title => oneLine(title).toLowerCase().toWellFormed();

const charter = charterWith('Triage writes here, when it moves this issue to `ready-for-agent`, which of the four answers the work is ("Hermes has it: …" · "New work of Agents: built in gtmworks\'s plugin, beside Hermes\'s code" · "About people: …" · "A removal").');

/** A line's identity, hidden at its end: its title's key, encoded, so no title or source can be read as another's. */
const idOf = title => `<!-- finding: ${encodeURIComponent(titleKey(title).toWellFormed())} -->`; // a lone surrogate would throw
const ID = /<!-- finding: (\S+) -->\s*$/;
const lineOf = ({ title, source }) => `- [ ] ${title}${FROM}${source} ${idOf(title)}`;

/** Whether an issue's body lists the title already: a checklist line with its identity, or one a person wrote whose text
 * before its first ` — from ` (or the whole line) is the title. */
function listed(body, title) {
  const key = titleKey(title);
  return String(body ?? '').split(/\r?\n/).some(line => {
    const item = line.match(/^\s*[-*] \[[ xX]\] (.+)$/)?.[1];
    if (item === undefined) return false;
    const id = item.match(ID)?.[1];
    if (id !== undefined) return decodeURIComponent(id) === key;
    const at = item.indexOf(FROM);
    return titleKey(at === -1 ? item : item.slice(0, at)) === key;
  });
}

function issueBody(area, finding) {
  return [
    INTAKE,
    `The findings of \`${area}\` waiting for triage, each filed by \`scripts/finding.mjs\` (#2903): one line below with where it came from, and its full text in the comment that names it. Triage groups them into one ticket (this one, or another that lists each ask), sets its effort and moves this issue on (\`docs/agents/triage-labels.md\`); the next finding of the area then opens a new issue.`,
    '',
    '## Acceptance',
    '',
    lineOf(finding),
    '',
    charter,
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

function commentOf({ title, source, body }, again, full = false) {
  const text = [
    `**${title}**${again ? ', met again' : ''}`,
    '',
    `From ${source}.`,
    ...(oneLine(body) ? ['', String(body).trim()] : []),
  ].join('\n');
  const note = full ? fullNote : '';
  const room = LIMIT - note.length;
  return `${text.length > room ? `${text.slice(0, room - cut.length)}${cut}` : text}${note}`;
}

/** Every page of a REST list. */
function pages(gh, path) {
  const all = [];
  for (let page = 1; page <= 50; page++) {
    const items = JSON.parse(gh(['api', `${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`]));
    all.push(...items);
    if (items.length < 100) break;
  }
  return all;
}

/** The repository's `area:` labels, by name, each with what it covers. */
export const areaLabels = ({ repository, gh }) => pages(gh, `repos/${repository}/labels`)
  .filter(label => label.name.startsWith(AREA))
  .map(({ name, description }) => ({ name, description: description ?? '' }))
  .sort((a, b) => a.name.localeCompare(b.name));

/** The open triage issues this script opened (its mark, `needs-triage` and, when given, the area's label, no state it was
 * moved to), lowest first. */
function waiting({ repository, area, gh }) {
  const filter = [TRIAGE, ...(area ? [area] : [])].map(encodeURIComponent).join(',');
  return pages(gh, `repos/${repository}/issues?state=open&labels=${filter}`)
    .map(issue => ({ number: issue.number, body: issue.body, url: issue.html_url, labels: labelNames(issue), pull: Boolean(issue.pull_request) }))
    .filter(issue => !issue.pull && isIntake(issue.body) && issue.labels.includes(TRIAGE) && !issue.labels.some(label => MOVED_ON.includes(label)))
    .sort((a, b) => a.number - b.number);
}

/** The area's open triage issue, whatever its title: the lowest number. */
const triageIssue = ({ repository, area, gh }) => waiting({ repository, area, gh }).find(issue => issue.labels.includes(area));

/** Every `area:` label with what it covers and its open triage issue, if it has one: two listings, whatever the count. */
export function areas({ repository, gh }) {
  const open = waiting({ repository, gh });
  return areaLabels({ repository, gh }).map(label => {
    const issue = open.find(candidate => candidate.labels.includes(label.name));
    return { ...label, issue: issue && { number: issue.number, url: issue.url } };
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

/** The issue as it is now, if it is still the area's issue waiting for triage; otherwise nothing. */
function current({ repository, number, area, gh }) {
  const issue = JSON.parse(gh(['api', `repos/${repository}/issues/${number}`]));
  const labels = labelNames(issue);
  const waitingNow = issue.state === 'open' && isIntake(issue.body) && labels.includes(TRIAGE) && labels.includes(area) && !labels.some(label => MOVED_ON.includes(label));
  return waitingNow ? { number, body: issue.body, url: issue.html_url } : undefined;
}

const post = (gh, method, path, data) => JSON.parse(gh(['api', '--method', method, path, '--input', '-'], JSON.stringify(data)) || '{}');

/** How long GitHub's labels-filtered list takes to show a new issue, with room to spare (measured about 2 s). */
const SETTLE_MS = Number(process.env.FINDING_SETTLE_MS ?? 6000);
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Writes the finding into an issue waiting for triage: the details first, then its line unless it is listed already or
 * the body has no room for it (`full`: the comment alone, which says so). */
function addTo({ repository, issue, clean, gh }) {
  const again = listed(issue.body, clean.title);
  const body = again ? undefined : withLine(issue.body, lineOf(clean));
  const full = body !== undefined && body.length > LIMIT;
  post(gh, 'POST', `repos/${repository}/issues/${issue.number}/comments`, { body: commentOf(clean, again, full) });
  if (body !== undefined && !full) post(gh, 'PATCH', `repos/${repository}/issues/${issue.number}`, { body });
  return { action: again || full ? 'commented' : 'added', number: issue.number, url: issue.url, ...(full ? { full } : {}) };
}

/** What a filing did, in one line; a full list says so. */
export const filedLine = ({ action, number, url, full }) => [`${action} #${number} ${url ?? ''}`.trim(), ...(full ? [`the list of #${number} is full (GitHub keeps 65,536 characters of an issue's body): the finding is filed as its comment alone`] : [])].join('\n');

/** Files one finding: `{ action: 'opened' | 'added' | 'commented', number, url, full? }`. `settle` waits for GitHub's list to show
 * an issue just opened (a stand-in `gh` that does not lag carries its own, `gh.settle`). */
export function fileFinding({ repository, finding, gh, settle = gh.settle ?? (() => sleep(SETTLE_MS)) }) {
  const title = oneLine(finding.title);
  const source = oneLine(finding.source);
  for (const [name, value] of Object.entries({ area: oneLine(finding.area), title, source })) if (!value) throw new Error(`a finding needs its ${name}`);
  if (finding.category !== undefined && !CATEGORIES.includes(finding.category)) throw new Error(`a category is one of ${CATEGORIES.join(', ')}, not ${finding.category}`);
  const clean = { title, source, body: finding.body ?? '' };
  const area = areaOf(finding.area, areaLabels({ repository, gh }));
  const listedIssue = triageIssue({ repository, area, gh });
  // Read again just before writing: triage may have moved it on, or edited its body, since the list was read.
  const issue = listedIssue && current({ repository, number: listedIssue.number, area, gh });
  if (issue) return addTo({ repository, issue, clean, gh });
  const opened = post(gh, 'POST', `repos/${repository}/issues`, { title: `Findings to triage: ${area}`, body: issueBody(area, clean), labels: [TRIAGE, area, ...(finding.category ? [finding.category] : [])] });
  // The list did not show an issue another filing opened a moment ago: once it settles, the lowest number is the area's.
  settle();
  const lowest = triageIssue({ repository, area, gh });
  const earlier = lowest && lowest.number < opened.number && current({ repository, number: lowest.number, area, gh });
  if (!earlier) {
    post(gh, 'POST', `repos/${repository}/issues/${opened.number}/comments`, { body: commentOf(clean, false) });
    return { action: 'opened', number: opened.number, url: opened.html_url };
  }
  const filed = addTo({ repository, issue: earlier, clean, gh });
  post(gh, 'POST', `repos/${repository}/issues/${opened.number}/comments`, { body: `Duplicate of #${earlier.number}, the area's triage issue, which GitHub's list did not show yet when this was opened; the finding is filed there.` });
  post(gh, 'PATCH', `repos/${repository}/issues/${opened.number}`, { state: 'closed', state_reason: 'duplicate' });
  return filed;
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

/** `gh` itself: the arguments, and what goes on its stdin. */
export const realGh = (args, input) => execFileSync('gh', args, { encoding: 'utf8', input, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });

export const repositoryName = () => process.env.GITHUB_REPOSITORY || ownRepository;

function options(args) {
  const out = {};
  for (let i = 0; i < args.length; i += 2) {
    if (!args[i].startsWith('--') || args[i + 1] === undefined) throw new Error(`expected --name value, got ${args[i]}`);
    out[args[i].slice(2)] = args[i + 1];
  }
  return out;
}

const usage = 'usage: node scripts/finding.mjs areas | file --area <area:label> --title <one line> --source <where it came from> [--body-file <file> | --body <text>] [--category bug|enhancement|wish]';

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, ...rest] = process.argv.slice(2);
  try {
    if (command === 'areas') {
      for (const { name, description, issue } of areas({ repository: repositoryName(), gh: realGh })) {
        console.log(`${name}\t${description}\t${issue ? `#${issue.number} ${issue.url}` : 'no triage issue open'}`);
      }
    } else if (command === 'file') {
      const given = options(rest);
      const body = given['body-file'] !== undefined ? readFileSync(given['body-file'], 'utf8') : given.body ?? '';
      const filed = fileFinding({ repository: repositoryName(), finding: { area: given.area, title: given.title, source: given.source, body, category: given.category }, gh: realGh });
      console.log(filedLine(filed));
    } else {
      console.error(usage);
      process.exit(2);
    }
  } catch (error) {
    console.error(String(error.stderr || error.message).trim());
    console.error(usage);
    process.exit(1);
  }
}
