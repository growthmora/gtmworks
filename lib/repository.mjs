import named from './repository.json' with { type: 'json' };

// The one place that names who owns the repository (#1217): lib/repository.json. Everything that names the owner (the
// updater, the guides' links, the tests) takes it from here, and tests/repository.test.mjs fails when it is written out
// anywhere else. scripts/get.sh runs alone from a pipe, so it holds a copy that `node scripts/repository.mjs write`
// makes and the same test holds equal.
//
// `movingTo` is the owner the repository is moving to (growthmora, #1215): a main build made after the move lands under
// that owner's image path, so an install on the main channel looks there first. It is empty once the move is done.

/** The owner on GitHub, and the owner the repository is moving to ('' when none). */
export const owner = named.owner;
export const movingTo = named.movingTo || '';
/** owner/gtmworks, as GitHub's addresses name the repository. */
export const repository = `${owner}/gtmworks`;
export const repositoryUrl = `https://github.com/${repository}`;
/**
 * The image paths a main build can be published under, in the order an install on the main channel reads them: the
 * owner it is moving to first, then the present one (registry-relative, as `owner/gtmworks`).
 */
export const mainImages = [...new Set([movingTo, owner].filter(Boolean))].map(name => `${name}/gtmworks`);
