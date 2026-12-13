// No issue stays without a state (#2903, Omar's triage rules of 2026-12-12, `docs/agents/triage-labels.md`): an issue opened
// with none of the five states gets `needs-triage`, so triage sees it. A `flaky` issue is left alone: its life is the
// recorder's (scripts/flaky-record.mjs, #2902). Run by `.github/workflows/issue-state.yml` on `issues: opened`, with `gh`
// and a GITHUB_TOKEN of `issues: write`. The labels are read from the issue as it is now, not from the event, so a state a
// person added in the seconds after opening it is seen. A failed read or write is a warning and turns the job red: the
// trigger is `opened` alone, so nothing else would give the issue its state, and a red run is seen.
// shortcut: a state a person adds between the read and the write is kept, and the issue carries `needs-triage` beside it
// until triage removes it; the finder (scripts/finding.mjs) already treats such an issue as moved on. Upgrade when seen. No title is read: an issue's area is its `area:` label, set at triage.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const STATES = ['needs-triage', 'needs-info', 'ready-for-agent', 'ready-for-human', 'wontfix'];

/** The names of an issue's labels, as REST gives them (objects) or as strings. */
export const labelNames = issue => (issue?.labels ?? []).map(label => typeof label === 'string' ? label : label.name);

/** Whether an issue with these labels needs `needs-triage`: it carries no state and is not `flaky`. */
export const needsState = labels => !labels.some(label => STATES.includes(label) || label === 'flaky');

/** The mark scripts/finding.mjs writes in each findings ticket it opens: kept equal to its `TICKET` (the test reads both),
 * and written here because the workflow checks out this one file. */
export const FINDINGS_TICKET = '<!-- findings-ticket: scripts/finding.mjs -->';

/** Who may open a findings ticket: the repository's owner (a session files with its owner's token) or a workflow's bot. An
 * organization member or a collaborator may hold read access alone, so an issue anyone else writes the mark into is
 * triaged like any other (CodeRabbit's reviews of #3188). */
const filedByTrusted = issue => issue.author_association === 'OWNER' || issue.user?.type === 'Bot';

const warn = (what, error) => console.log(`::warning::could not ${what}: ${String(error.stderr || error.message).trim()}`);

/** 'labelled', 'left' or 'failed'. */
export function run({ issue, repository, gh }) {
  let read;
  let labels;
  try {
    read = JSON.parse(gh(['api', `repos/${repository}/issues/${issue}`]));
    labels = labelNames(read);
  } catch (error) {
    warn(`read #${issue}`, error);
    return 'failed';
  }
  if (String(read.body ?? '').includes(FINDINGS_TICKET) && filedByTrusted(read)) {
    console.log(`#${issue} is a findings ticket: its filer (scripts/finding.mjs) gives it its state, so it is left as it is`);
    return 'left';
  }
  if (!needsState(labels)) {
    console.log(`#${issue} has a state or is flaky (${labels.join(', ')}): left as it is`);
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
