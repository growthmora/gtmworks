import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { charter } from './full-suite-tickets.mjs';

// The measured navigation budgets run on main and on a manual run only (#224, #805). When the `budgets` job fails on a push
// to main, it opens or updates one issue labelled budget-regression with this text: each budget that failed, the commit
// and the run. When no budget failed, the last lines of the job's own output go with it, so the reason the run stopped
// (the stack refusing a migration, the build) is in the issue and nobody has to open the run (#1223).
// The issue opens as `bug`, `priority:p0` and `ready-for-agent` (#2927), so it carries an acceptance list and the Hermes
// charter, as every ticket does (ADR 0044); a later failure's comment is the report alone (`body`, not `ticket`).
// Usage: node scripts/budget-regression.mjs [--title | --ticket] [--log <job output>] <Playwright JSON report> <sha> <run url>

/** The name of every failed test of a Playwright JSON report, with its file and line. */
export function failures(report) {
  const failed = [];
  const walk = (suite, path) => {
    const here = suite.title && !suite.title.endsWith('.ts') ? [...path, suite.title] : path;
    for (const spec of suite.specs ?? []) if (!spec.ok) failed.push(`${[...here, spec.title].join(' › ')} (${suite.file}:${spec.line})`);
    for (const child of suite.suites ?? []) walk(child, here);
  };
  for (const suite of report.suites ?? []) walk(suite, []);
  return failed;
}

/** The last `count` non-empty lines of the job's output, without their terminal colours. */
export function logTail(text, count = 20) {
  // eslint-disable-next-line no-control-regex
  const lines = (text ?? '').replace(/\u001b\[[0-9;]*m/g, '').split('\n').map(line => line.trimEnd()).filter(Boolean);
  return lines.slice(-count);
}

/** `budgets` is null when the run wrote no report it could read; `tail` is the end of the job's output, when kept. */
export function regressionIssue({ budgets, sha, runUrl, tail = [] }) {
  const lines = [`The navigation budgets failed on main at ${sha} ([run](${runUrl})).`, ''];
  if (budgets?.length) lines.push('These budgets failed:', ...budgets.map(name => `- ${name}`));
  else {
    const read = tail.length ? '' : ' Read the run.';
    if (budgets) lines.push(`Every budget measured passed: the run failed around the tests.${read}`);
    else lines.push(`No budget was measured: the run failed before the tests wrote their report.${read}`);
    if (tail.length) lines.push('', "The run's output ended with:", '', '```', ...tail.map(line => line.replaceAll('```', "'''")), '```');
  }
  lines.push('', 'No pull request waits for this.');
  const body = lines.join('\n');
  const ticket = [
    body,
    '',
    '## Acceptance',
    '',
    '- [ ] The navigation budgets pass again on `main`: the fault is fixed at its cause, never by raising a budget to fit it or by skipping, quarantining or weakening its test.',
    '- [ ] A test proves the fix where the fault was not the test\'s own.',
    '',
    charter,
  ].join('\n');
  return { title: 'The navigation budgets failed on main', body, ticket };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const mode = ['--title', '--ticket'].includes(args[0]) ? args.shift() : undefined;
  const log = args[0] === '--log' ? args.splice(0, 2)[1] : null;
  const [file, sha, runUrl] = args;
  // A run that stopped before its tests (the stack, the build) wrote no report, and still gets its issue.
  let budgets = null;
  try { if (existsSync(file)) budgets = failures(JSON.parse(readFileSync(file, 'utf8'))); } catch { /* an unreadable report is no report */ }
  // The job's output is kept with tee; a run that never wrote it quotes nothing and says to read the run.
  const tail = log && existsSync(log) ? logTail(readFileSync(log, 'utf8')) : [];
  const issue = regressionIssue({ budgets, sha, runUrl, tail });
  console.log(mode === '--title' ? issue.title : mode === '--ticket' ? issue.ticket : issue.body);
}
