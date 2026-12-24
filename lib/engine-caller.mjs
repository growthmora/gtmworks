import { timingSafeEqual } from 'node:crypto';

// A request gtmworks's own plugin makes from inside a Company's Engine: it carries the Company's one key (the Engine's own
// `API_SERVER_KEY`, which gtmworks keeps as the Company's Engine record, company-engine.mjs engineOf) and names the profile its
// tool runs in. The Plan board's member tools (plan-board-member-agent.mjs) and an Agent's report (agent-reports.mjs) read
// it the same way, and each finds the Company itself.

/** The header the plugin names its profile in, the one its tool's session rides in, and its idempotency key's. */
export const memberHeaders=Object.freeze({profile:'x-gtmworks-profile',session:'x-gtmworks-session',key:'x-plan-board-key'});
/** The Company key a request carries, as the plugin writes it. @param {Headers} headers */
export const companyKeyOf=headers=>/^Bearer (\S{1,512})$/.exec(headers.get('authorization')??'')?.[1]??null;
/** The profile a request names, or null for one no Engine has. @param {Headers} headers */
export const profileNamed=headers=>/^[a-zA-Z0-9_-]{1,100}$/.exec(headers.get(memberHeaders.profile)??'')?.[0]??null;
/** Whether two keys are one, in a time that does not tell how much of them matched. @param {string} given @param {string} kept */
export function sameKey(given,kept) {
 const a=Buffer.from(given), b=Buffer.from(kept);
 return a.length===b.length&&timingSafeEqual(a,b);
}
