import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// A finding goes to its area's one triage issue (#2903, Omar's decision 0177 of 2026-12-12): what a build session meets
// outside its ticket, a real finding of a review that landed late, a failing test of a nightly run. Each area has at most
// one open issue waiting for triage, made by this script; every finding of the area is one checklist line of its
// acceptance list, with where it came from, and its body is one comment. Omar triages one issue per area: he sets its
// effort and moves it on (`docs/agents/triage-labels.md`), and the next finding of the area opens a new issue, so the one
// being built is never changed under its session.
//
// The issue is found by the marker in its body (`<!-- findings-area: <Area> -->`), never by its title, among the open
// issues labelled `needs-triage` and none of the states triage moves it to. An area is the title prefix tickets use
// (`Plan board`, `Settings › Apps`, `Team chat`, `ci`, `test`), matched without regard to case or spacing. A finding whose
// title is already a line of the issue is a comment there, not a second line.
// Only `gh api` is called, with REST paths: a cloud session's `gh issue` and every GraphQL call fail. A body goes on
// stdin (`--input -`), so no length of it meets the limit of one argument.
// shortcut: two findings of one area filed in the same few seconds can each read the body before the other writes it, and
// one line is lost (both comments stay); two first findings of an area at once can open two issues, and later findings go
// to the lower number. Upgrade when one is seen.
//
// Usage: node scripts/finding.mjs areas
//          prints each area that has an open triage issue, with its number, so a session reuses a name
//        node scripts/finding.mjs file --area <area> --title <one line> --source <where it came from> [--body-file <file> | --body <text>]
//          adds the finding to its area's issue, or opens the issue; prints what it did
// The repository is GITHUB_REPOSITORY, else growthmora/gtmworks.

export const TRIAGE = 'needs-triage';
/** The states triage moves an issue to: an issue that carries one is no longer waiting, whatever else it carries. */
export const MOVED_ON = ['ready-for-agent', 'ready-for-human', 'needs-info', 'wontfix'];
const MARKER = /<!-- findings-area: (.+?) -->/;
const END = '<!-- findings-end -->';
const FROM = ' — from ';

const oneLine = text => String(text ?? '').replace(/\s+/g, ' ').trim();
/** An area's key: its name without case or spacing, so `Settings › Apps` and `settings›apps` are one area. */
export const areaKey = area => String(area ?? '').toLowerCase().replace(/\s+/g, '');
const titleKey = title => oneLine(title).toLowerCase();

const charter = [
  '## Hermes charter',
  '',
  'Every gtmworks ticket carries these lines, and they are part of its acceptance list.',
  '',
  '- [ ] **Home.** Triage writes here, when it moves this issue to `ready-for-agent`, which of the four answers the work is ("Hermes has it: …" · "New work of Agents: built in gtmworks\'s plugin, beside Hermes\'s code" · "About people: …" · "A removal").',
  '- [ ] Nothing in the change is a second copy of something Hermes already has, and gtmworks stores nothing that Hermes keeps.',
  '- [ ] Hermes\'s own code and image are not changed: no patch, no fork. The Engine stays the pinned release as published.',
  '- [ ] Anything met on the way that Hermes lacks and that is not about people (who they are, their Role, what they may see, who wrote, who approved) is not built here: it is written on this issue for Omar.',
  '',
  'The pull request is opened only when every line of this ticket\'s acceptance list, these four included, is ticked in the pull request\'s body with where it was proved (a test, a file and line, a screenshot).',
].join('\n');

const lineOf = ({ title, source }) => `- [ ] ${title}${FROM}${source}`;

/** The titles already listed in an issue's body, each line's text before its last ` — from `. */
function listedTitles(body) {
  const titles = new Set();
  for (const line of String(body ?? '').split(/\r?\n/)) {
    const item = line.match(/^\s*[-*] \[[ xX]\] (.+)$/)?.[1];
    if (!item || !item.includes(FROM)) continue;
    titles.add(titleKey(item.slice(0, item.lastIndexOf(FROM))));
  }
  return titles;
}

function issueBody(area, finding) {
  return [
    `<!-- findings-area: ${area} -->`,
    `The findings of **${area}** waiting for triage, each filed by \`scripts/finding.mjs\` (#2903): one line below with where it came from, and its full text in the comment that names it. Triage groups them into one ticket (this one, or another that lists each ask), sets its effort and moves this issue on (\`docs/agents/triage-labels.md\`); the next finding of the area then opens a new issue.`,
    '',
    '## Acceptance',
    '',
    lineOf(finding),
    END,
    '',
    charter,
  ].join('\n');
}

/** The body with one more line at the end of the findings' list (before its end marker, or at the end when a person removed it). */
function withLine(body, line) {
  const text = String(body ?? '');
  const at = text.indexOf(END);
  return at === -1 ? `${text.replace(/\s*$/, '')}\n${line}\n` : `${text.slice(0, at)}${line}\n${text.slice(at)}`;
}

const commentOf = ({ title, source, body }, again) => [
  `**${title}**${again ? ', met again' : ''}`,
  '',
  `From ${source}.`,
  ...(oneLine(body) ? ['', String(body).trim()] : []),
].join('\n');

/** Every open triage issue of the repository: open, `needs-triage`, no state it was moved to, made by this script. */
function triageIssues({ repository, gh }) {
  const found = [];
  for (let page = 1; page <= 50; page++) {
    const items = JSON.parse(gh(['api', `repos/${repository}/issues?state=open&labels=${TRIAGE}&per_page=100&page=${page}`]));
    for (const issue of items) {
      const labels = (issue.labels ?? []).map(label => typeof label === 'string' ? label : label.name);
      const area = String(issue.body ?? '').match(MARKER)?.[1];
      if (issue.pull_request || !area || !labels.includes(TRIAGE) || labels.some(label => MOVED_ON.includes(label))) continue;
      found.push({ number: issue.number, area, body: issue.body, url: issue.html_url });
    }
    if (items.length < 100) break;
  }
  return found.sort((a, b) => a.number - b.number);
}

/** The areas that have an open triage issue, each once (its lowest number), by name. */
export function openAreas({ repository, gh }) {
  const byKey = new Map();
  for (const issue of triageIssues({ repository, gh })) if (!byKey.has(areaKey(issue.area))) byKey.set(areaKey(issue.area), issue);
  return [...byKey.values()].map(({ area, number, url }) => ({ area, number, url })).sort((a, b) => a.area.localeCompare(b.area));
}

const post = (gh, method, path, data) => JSON.parse(gh(['api', '--method', method, path, '--input', '-'], JSON.stringify(data)) || '{}');

/** Files one finding: `{ action: 'opened' | 'added' | 'commented', number, url }`. */
export function fileFinding({ repository, finding, gh }) {
  const area = oneLine(finding.area);
  const title = oneLine(finding.title);
  const source = oneLine(finding.source);
  for (const [name, value] of Object.entries({ area, title, source })) if (!value) throw new Error(`a finding needs its ${name}`);
  const clean = { title, source, body: finding.body ?? '' };
  const issue = triageIssues({ repository, gh }).find(open => areaKey(open.area) === areaKey(area));
  if (!issue) {
    const opened = post(gh, 'POST', `repos/${repository}/issues`, { title: `${area}: findings to triage`, body: issueBody(area, clean), labels: [TRIAGE] });
    post(gh, 'POST', `repos/${repository}/issues/${opened.number}/comments`, { body: commentOf(clean, false) });
    return { action: 'opened', number: opened.number, url: opened.html_url };
  }
  const again = listedTitles(issue.body).has(titleKey(title));
  if (!again) post(gh, 'PATCH', `repos/${repository}/issues/${issue.number}`, { body: withLine(issue.body, lineOf(clean)) });
  post(gh, 'POST', `repos/${repository}/issues/${issue.number}/comments`, { body: commentOf(clean, again) });
  return { action: again ? 'commented' : 'added', number: issue.number, url: issue.url };
}

/** `gh` itself: the arguments, and what goes on its stdin. */
export const realGh = (args, input) => execFileSync('gh', args, { encoding: 'utf8', input, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });

export const repositoryName = () => process.env.GITHUB_REPOSITORY || 'growthmora/gtmworks';

function options(args) {
  const out = {};
  for (let i = 0; i < args.length; i += 2) {
    if (!args[i].startsWith('--') || args[i + 1] === undefined) throw new Error(`expected --name value, got ${args[i]}`);
    out[args[i].slice(2)] = args[i + 1];
  }
  return out;
}

const usage = 'usage: node scripts/finding.mjs areas | file --area <area> --title <one line> --source <where it came from> [--body-file <file> | --body <text>]';

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, ...rest] = process.argv.slice(2);
  try {
    if (command === 'areas') {
      const areas = openAreas({ repository: repositoryName(), gh: realGh });
      if (!areas.length) console.log('No area has an open triage issue yet: name the area as tickets do (`Plan board`, `Settings › Apps`, `ci`).');
      for (const { area, number, url } of areas) console.log(`${area}\t#${number}\t${url}`);
    } else if (command === 'file') {
      const given = options(rest);
      const body = given['body-file'] !== undefined ? readFileSync(given['body-file'], 'utf8') : given.body ?? '';
      const filed = fileFinding({ repository: repositoryName(), finding: { area: given.area, title: given.title, source: given.source, body }, gh: realGh });
      console.log(`${filed.action} #${filed.number} ${filed.url ?? ''}`.trim());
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
