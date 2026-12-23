// A Node test runner reporter (#3633): one line of JSON for each test that failed of its own, with its file, line, the
// names of the tests it sits in, its first error line and, when it says more, its whole message on one line (`detail`), so `Full suite after merge` names a failing node test of the
// fast job as it names a browser shard's (scripts/full-suite-tickets.mjs). A test that failed only because a subtest
// did is left out: the subtest is the failure. So is a test cancelled because its suite failed (a `before` hook that
// threw): the suite's own record names the hook's error, and its tests never ran (#3638's review). The fast step names it beside `spec` (scripts/ci-fast.mjs):
//   node --test --test-reporter=spec --test-reporter-destination=stdout \
//     --test-reporter=./scripts/node-test-failures.mjs --test-reporter-destination=<file> ...

import { relative } from 'node:path';

const ansi = /\u001b\[[0-9;]*m/g;
const firstLine = text => String(text ?? '').replace(ansi, '').split('\n').map(line => line.trim()).find(Boolean) ?? 'no error message';

/** The whole message on one line, for a reader with no log at hand: an assertion's first line alone ("Expected values to be
 * strictly deep-equal:") says nothing of what differed (#4182). Cut at 600 characters. */
const oneLine = text => { const line = String(text ?? '').replace(ansi, '').replace(/\s+/g, ' ').trim(); return line.length > 600 ? `${line.slice(0, 599)}…` : line; };

/** The error a failure reports: the runner wraps a test's own error as the `cause` of its ERR_TEST_FAILURE. */
const ownError = error => (error?.code === 'ERR_TEST_FAILURE' && error.cause ? error.cause : error);

export default async function* failures(source) {
  // The names of the tests a test sits in, by file and depth, from the starts seen before its end.
  const open = new Map();
  for await (const { type, data } of source) {
    const file = data?.file ?? '';
    if (type === 'test:start') {
      const names = (open.get(file) ?? []).slice(0, data.nesting);
      names[data.nesting] = data.name;
      open.set(file, names);
    }
    if (type !== 'test:fail') continue;
    const error = data.details?.error;
    if (error?.failureType === 'subtestsFailed' || error?.failureType === 'cancelledByParent') continue;
    const names = [...(open.get(file) ?? []).slice(0, data.nesting), data.name];
    const cause = ownError(error);
    const message = cause?.message ?? cause; const failure = firstLine(message); const detail = oneLine(message);
    yield `${JSON.stringify({ file: relative(process.cwd(), file), line: data.line, name: names.join(' › '), failure, ...(detail && detail !== failure ? { detail } : {}) })}\n`;
  }
}
