import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// A step of the required `check` (.github/workflows/ci.yml, #2892). The Release gate (scripts/check-plan-board-pair.mjs)
// refuses a main commit whose addons/plan-board/contract.mjs differs from the one the pinned Add-on image was built from,
// but it runs only after the merge: a pull request that changed the contract without raising the Add-on's version merged
// green, and the main image froze for 31 hours over 117 merges (#2888). A main build now pins the Add-on it built from its
// own commit (#3410), so main no longer freezes; a tagged release still pins a published version, and its pair gate
// would refuse the next gtmworks release tag. This fails such a pull request before it merges:
// its diff against the base it was tested on (the merge commit's first parent, or the ref given as the one argument)
// touches a file the pair compares while addons/plan-board/package.json's version is not past the newest plan-board-v*
// tag, unless the change puts back the contract that version's own tag published. A version the base already raised past
// the newest tag is waiting for Hermes to tag the merge commit that raised it (#2899): that tag's image holds the contract
// of that commit, so a later change to the contract must raise the version again, past the base's.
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
/** @param {number[]} a @param {number[]} b */
const order = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
/** @param {string | undefined} text */
const versionParts = text => /^(\d+)\.(\d+)\.(\d+)$/.exec(text ?? '')?.slice(1, 4).map(Number);
const newestParts = tags.sort(order).at(-1) ?? [0, 0, 0];
const newest = newestParts.join('.');
const version = JSON.parse(readFileSync('addons/plan-board/package.json', 'utf8')).version;
const parts = versionParts(version);
// The version on the base, when it is already past the newest tag: its tag will be pushed on the commit that raised it.
// A base without the file holds no version; a base that holds it but cannot be read fails rather than passing blind.
const manifest = 'addons/plan-board/package.json';
const atBase = git(['ls-tree', '--name-only', base, '--', manifest], `${manifest} at ${base}`).trim() === manifest;
const baseParts = atBase ? versionParts(JSON.parse(git(['show', `${base}:${manifest}`], `${manifest} at ${base}`)).version) : undefined;
const pending = baseParts && order(baseParts, newestParts) > 0 ? baseParts : undefined;
const floor = pending ?? newestParts;
const raise = `Raise the Add-on's version past ${floor.join('.')} in addons/plan-board/package.json and lib/addons.mjs (and every test that names it); Hermes tags plan-board-v<new version> on the merge commit.`;
if (!parts) refuse(`addons/plan-board/package.json names no Plan board Add-on version: ${version}`);
else if (order(parts, floor) > 0)
  console.log(`This change touches ${changed.join(', ')} and raises the Plan board Add-on to ${version}, past ${pending ? `the ${pending.join('.')} its base raised to and ` : ''}its newest tag plan-board-v${newest}.`);
else if (pending && order(parts, newestParts) > 0)
  refuse(`This change touches ${changed.join(', ')} while the Plan board Add-on's version is still ${version}, which the base already raised to and plan-board-v${pending.join('.')} will publish from its merge commit, holding that commit's contract (the newest tag is plan-board-v${newest}). Merged as it is, that image's contract differs from main's and every gtmworks release tag is refused until a newer version is tagged (#2899, #2888). ${raise}`);
else {
  // A version a tag published pairs with the contract that tag's commit holds: a change that puts those very bytes back
  // (a rollback that clears a mismatch with the image already published) is the pair the Release gate accepts.
  const tag = `plan-board-v${version}`;
  const tagged = tags.some(t => order(t, parts) === 0);
  const restored = tagged && paired.every(file => {
    git(['fetch', '-q', '--depth=1', 'origin', 'tag', tag], `the tag ${tag} on origin`);
    return git(['show', `${tag}:${file}`], `${file} at ${tag}`) === readFileSync(file, 'utf8');
  });
  if (restored) console.log(`This change puts ${changed.join(', ')} back to what ${tag} published: the Add-on ${version} pairs with it.`);
  else refuse(`This change touches ${changed.join(', ')} while the Plan board Add-on's version is still ${version}, ${tagged ? `which its tag ${tag} already published` : 'which is not past the newest tag'} (the newest is plan-board-v${newest}). The gate and the Add-on ship as a pair (#1773): merged as it is, every gtmworks release tag is refused until a newer version is tagged (#2888). ${raise}`);
}
