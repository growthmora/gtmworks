// The role of a web process (#3523, spec #3498): the install's one web process is the `owner`, the default. A `page`
// process is a candidate warmed beside the owner that serves pages only (their HTML, RSC answers, Server Actions and
// files) and holds no state: it resumes no Turn at its start (instrumentation.ts), holds no Engine socket
// (lib/engine/transport.mjs engineSocket, the one place every held socket is opened: a Turn's, the Screen's stream, a
// board's, a team chat's watch; a call of one answer, such as the Screen's state, is a request's own and still made)
// and takes no WebSocket (lib/web-upgrades.mjs), so the owner keeps every stateful piece for both
// generations and nothing of the owner's is claimed twice. Nothing sets it on an install today; the isolated pair
// handoff proof starts its candidate with it (scripts/check-install-pair-handoff.mjs).
// The setting is what a process starts as. Asked to, a page process takes over what the owner holds and the owner follows
// it (#4494, ADR 0081): what each is now is lib/holding.mjs's to say.
//   GTMWORKS_WEB_ROLE   owner (default) | page

/** Each value the setting takes, unset the owner. @type {Record<string,'owner'|'page'>} */
const roles={'':'owner',owner:'owner',page:'page'};

/** @param {Record<string,string|undefined>} [env] @returns {'owner'|'page'} */
export function webRole(env=process.env) {
 const named=env.GTMWORKS_WEB_ROLE??'';
 if(!Object.hasOwn(roles,named)) throw new Error('GTMWORKS_WEB_ROLE must be owner or page');
 return roles[named];
}

/** Whether this process holds the install's state: every process but a page process. @param {Record<string,string|undefined>} [env] */
export const holdsState=(env=process.env)=>webRole(env)!=='page';
