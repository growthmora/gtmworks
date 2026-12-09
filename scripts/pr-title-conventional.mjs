// A step of the required `check` (.github/workflows/ci.yml, #2407): it fails a pull request whose title does not follow
// Conventional Commits, the form AGENTS.md asks for (Omar, 2026-12-09). The squash merge makes the title the commit on
// `main`, so a title off the form breaks the count of features against fixes and the release's minor or patch reading.
// It reads the title only (PR_TITLE, from the event), with no model. A push or a group of the merge queue has no title
// to read: the title was checked on the pull request.
const allowed = /^(feat|fix|test|docs|refactor|perf|ci|build|chore)(\([a-z0-9-]+\))?!?: .+$/;
const title = process.env.PR_TITLE ?? '';
if (!allowed.test(title)) {
  console.error('The pull request title does not follow Conventional Commits (#2407). It must match:');
  console.error('  <type>(<area>)!?: <sentence>');
  console.error("where <type> is feat, fix, test, docs, refactor, perf, ci, build or chore, <area> is lowercase letters, digits or '-' in parentheses, '!' marks a breaking change, and the sentence follows ': '. For example:");
  console.error("  fix(plan-board): a card's redraw keeps the focus off a popover's search box (#2326)");
  console.error(`The title read: ${JSON.stringify(title)}`);
  process.exit(1);
}
console.log('The pull request title follows Conventional Commits.');
