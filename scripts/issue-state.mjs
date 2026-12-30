// No issue stays without a state (#2903, Omar's triage rules of 2026-12-12, `docs/agents/triage-labels.md`): an issue opened
// with none of the five states gets `needs-triage`, so triage sees it. A `flaky` issue is left alone: its life is the
// recorder's (scripts/flaky-record.mjs, #2902). A wayfinder map and its tickets (a `wayfinder:` label) stay stateless too:
// they are decisions, not build work, and carry no triage label (docs/agents/issue-tracker.md, "Wayfinding operations",
// #5543). Run by `.github/workflows/issue-state.yml` on `issues: opened`, with `gh` and a GITHUB_TOKEN of `issues: write`.
// The labels are read from the issue as it is now, not from the event, so a state a person added in the seconds after
// opening it is seen. A failed read or write is a warning and turns the job red: the
// trigger is `opened` alone, so nothing else would give the issue its state, and a red run is seen.
// shortcut: a state a person adds between the read and the write is kept, and the issue carries `needs-triage` beside it
// until triage removes it; the finder (scripts/finding.mjs) already treats such an issue as moved on. Upgrade when seen. No title is read: an issue's area is its `area:` label, set at triage.
// A findings ticket (the mark scripts/finding.mjs writes in it, and an `area:` label) is left too: its filer opens it with no state and gives it
// `ready-for-agent` once its first brief is posted, so it is never launched with a line that has no brief (#3136); a
// `needs-triage` added in between would leave it with two states, which the finder never writes again (#3170).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const STATES = ['needs-triage', 'needs-info', 'ready-for-agent', 'ready-for-human', 'wontfix'];

/** The names of an issue's labels, as REST gives them (objects) or as strings. */
export const labelNames = issue => (issue?.labels ?? []).map(label => typeof label === 'string' ? label : label.name);

const isWayfinder = label => label.startsWith('wayfinder:');

/** Whether an issue with these labels needs `needs-triage`: it carries no state, is not `flaky` and is no wayfinder map or ticket. */
export const needsState = labels => !labels.some(label => STATES.includes(label) || label === 'flaky' || isWayfinder(label));

/** The mark of a findings ticket, as scripts/finding.mjs writes it (`TICKET`; the workflow checks out this file alone, so it
 * is written here again, and tests/issue-state.test.mjs holds the two equal). */
export const FINDINGS_TICKET = '<!-- findings-ticket: scripts/finding.mjs -->';

const warn = (what, error) => console.log(`::warning::could not ${what}: ${String(error.stderr || error.message).trim()}`);

/** 'labelled', 'left' or 'failed'. */
export function run({ issue, repository, gh }) {
  let labels;
  let body;
  try {
    const read = JSON.parse(gh(['api', `repos/${repository}/issues/${issue}`]));
    labels = labelNames(read);
    body = String(read.body ?? '');
  } catch (error) {
    warn(`read #${issue}`, error);
    return 'failed';
  }
  // The mark is text any reporter can write; the `area:` label is not, as a label set when opening needs triage access, which
  // the filer has: an issue with the mark alone still gets `needs-triage` (#3185).
  if (body.includes(FINDINGS_TICKET) && labels.some(label => label.startsWith('area:'))) {
    console.log(`#${issue} is a findings ticket: its filer gives it ready-for-agent once its brief is posted, so it is left as it is`);
    return 'left';
  }
  if (!needsState(labels)) {
    const why = labels.some(isWayfinder) ? 'is a wayfinder map or ticket' : 'has a state or is flaky';
    console.log(`#${issue} ${why} (${labels.join(', ')}): left as it is`);
    return 'left';
  }
  try {
    gh(['api', '--method', 'POST', `repos/${repository}/issues/${issue}/labels`, '-f', 'labels[]=needs-triage']);
  } catch (error) {
    warn(`label #${issue} needs-triage`, error);
    return 'failed';
  }
  console.log(`#${issue} was opened with no state: labelled needs-triage`);
  return 'labelled';
}

// Its own `gh`, not finding.mjs's: the workflow checks out this one file.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const payload = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const gh = args => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (run({ issue: payload.issue.number, repository: process.env.GITHUB_REPOSITORY, gh }) === 'failed') process.exit(1);
}
