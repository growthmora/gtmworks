import named from './repository.json' with { type: 'json' };

// The one place that names who owns the repository (#1217): lib/repository.json. Everything that names the owner (the
// updater, the guides' links, the tests) takes it from here, and tests/repository.test.mjs fails when it is written out
// anywhere else. scripts/get.sh runs alone from a pipe, so it holds a copy that `node scripts/repository.mjs write`
// makes and the same test holds equal. The move to the organization is done (#1218): a main build is read from this owner's
// image path alone (#1222).

/** The owner on GitHub. */
export const owner = named.owner;
/** owner/gtmworks, as GitHub's addresses name the repository, and as its image path names it under ghcr.io. */
export const repository = `${owner}/gtmworks`;
export const repositoryUrl = `https://github.com/${repository}`;
