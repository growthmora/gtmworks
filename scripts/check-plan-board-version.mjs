import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// A step of the required `check` (.github/workflows/ci.yml, #2892). The Release gate (scripts/check-plan-board-pair.mjs)
// refuses a main commit whose addons/plan-board/contract.mjs differs from the one the pinned Add-on image was built from,
// but it runs only after the merge: a pull request that changed the contract without raising the Add-on's version merged
// green, and the main image froze for 31 hours over 117 merges (#2888). This fails such a pull request before it merges:
// its diff against the base it was tested on (the merge commit's first parent, or the ref given as the one argument)
// touches a file the pair compares while addons/plan-board/package.json's version is one a plan-board-v* tag already
// published: the newest tag's, or an older one, whose image was built from an older contract all the same.
// The tags are read from `origin`, so the check job's shallow checkout needs none of them.
const paired = ['addons/plan-board/contract.mjs'];
const base = process.argv[2] ?? 'HEAD^1';

/** @param {string} message */
const refuse = message => { console.error(`::error::${message}`); process.exit(1); };
/** @param {string[]} args @param {string} what */
const git = (args, what) => {
  try { return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (error) { return refuse(`cannot read ${what}: ${String(error.stderr || error.message).trim()}`); }
};

const changed = git(['diff', '--no-ext-diff', '--name-only', base, 'HEAD', '--', ...paired], `the change against ${base}`).split('\n').filter(Boolean);
if (!changed.length) {
  console.log(`The change leaves ${paired.join(', ')} as it is: the Plan board Add-on's version need not move.`);
  process.exit(0);
}

const tags = git(['ls-remote', '--tags', '--refs', 'origin', 'refs/tags/plan-board-v*'], 'the plan-board-v* tags on origin')
  .split('\n')
  .map(line => /refs\/tags\/plan-board-v(\d+)\.(\d+)\.(\d+)$/.exec(line))
  .filter(match => match !== null)
  .map(match => match.slice(1, 4).map(Number));
if (!tags.length) {
  console.log('No plan-board-v* tag is published yet: there is no Add-on image this contract must pair with.');
  process.exit(0);
}
const newest = tags.sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2])[0].join('.');
const version = JSON.parse(readFileSync('addons/plan-board/package.json', 'utf8')).version;
if (tags.some(tag => tag.join('.') === version))
  refuse(`This change touches ${changed.join(', ')} while the Plan board Add-on's version is still ${version}, which its tag plan-board-v${version} already published (the newest is plan-board-v${newest}). The gate and the Add-on ship as a pair (#1773): merged as it is, every Release run refuses main (#2888). Raise the Add-on's version past ${newest} in addons/plan-board/package.json and lib/addons.mjs (and every test that names it); Hermes tags plan-board-v<new version> on the merge commit.`);
console.log(`This change touches ${changed.join(', ')} and raises the Plan board Add-on to ${version}, past its newest tag plan-board-v${newest}.`);
