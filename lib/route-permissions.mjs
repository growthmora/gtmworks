// Every server route and server action, and the least a caller must be to reach it. This is the one table: a route
// file or an action that is not in it needs the strongest permission, Owner (requiredFor), and
// tests/route-permissions.test.mjs fails while any route file, method or exported action is missing from it.
//
// The table is a gate in front of the database, not a replacement for it: functions and row-level security still
// decide the finer rules (which approver holds a step, whose conversation it is). A role is read from the database on
// every request (permitted); no role is kept in a cookie or a token claim.

import { roleAtLeast, roleOrder } from './member-roles.mjs';
import * as areas from './route-permissions/areas.mjs';
import { isUuid } from './uuid.mjs';
import { memberRole } from './shared-reads.mjs';

// Member roles from the weakest (lib/member-roles.mjs); a route that needs one accepts it and every stronger one.
export { roleOrder };
// Reached without a place in a Company: anyone (public), any signed-in person, the install's setup code (the route
// checks setupCodeMatches), a first-Owner link's secret (the route keeps only its hash and spends it once, #383), an
// Invite link's secret (the same, #950), a password link's (the same, #954), a Plan card Run's grant, which only the
// Engine's plugin holds while the Run of an Agent mentioned on a Plan card lasts (the route keeps only its hash, #1384), or
// an Outside assistant's bearer token, which the /mcp route proves is an OAuth client's live session (#2134, ADR 0051), or
// a Company's Engine key with the profile a member Agent's Plan board tool runs in, which the route checks against that
// Company's Engine record before it passes the request on as the Agent (#3421, lib/plan-board-member-agent.mjs).
export const outsideCompany = ['public', 'signedIn', 'setupCode', 'ownerLink', 'inviteLink', 'passwordLink', 'runGrant', 'outsideAssistant', 'companyKey'];
// More than a Role: an Administrator of the Company who is also the install owner (#915, decision 0081), the account
// first-run made with the server's setup code (public.install_owner, asked through is_install_owner); or, on an
// install-wide route that names no Company, that install owner alone (#917, decision 0156).
export const beyondRole = ['installOwner'];
// Less than a Role (#1371, ADR 0045): a Guest of the Company, a person with no Role there whom a board Admin invited to its
// Plan boards (public.company_guests, asked through is_company_guest), or any active Member. Only the Plan board needs it.
export const besideRole = ['guest'];

// The table's entries are in lib/route-permissions/, one file for each area of the app (#5848), so two tickets on different
// areas never edit one file: `routes` are the area's route files (from the repository root) and the access each exported
// method needs, `actions` its server actions by their exported name; an action with operations may name each one, the rest
// take `default`. A whole screen's route (`app/api/screens/`) is public: its read decides from the session and the Role, so
// signed out is sent to sign in and another Company's person is told "not found" (#5781, ADR 0115). A new area is a new
// file with its line in lib/route-permissions/areas.mjs. A key two files name fails tests/route-permissions.test.mjs, as
// does a file without its line.
const joined = part => Object.assign({}, ...Object.values(areas).map(area => area[part]));
export const routePermissions = joined('routes');
export const actionPermissions = joined('actions');

const known = new Set([...roleOrder, ...outsideCompany, ...beyondRole, ...besideRole]);

// What one entry needs; anything missing or misspelled needs Owner.
export function requiredFor(table, key, part) {
  const entry = Object.hasOwn(table, key) ? table[key] : undefined;
  const value = typeof entry === 'string' ? entry : entry && (Object.hasOwn(entry, part) ? entry[part] : entry.default);
  return known.has(value) ? value : 'owner';
}

// Whether the caller of `db` (their own session) has what `required` names in `company`. The role is read now, from
// the database: a role changed between two requests is the role of the second one.
// Whether the caller may: 'allowed', 'refused', or 'failed' when the membership read failed (#777), which a route that
// tells the two apart answers as an error, never as "not found".
export async function permissionFor(db, required, company, person) {
  if (required === 'public' || required === 'setupCode' || required === 'ownerLink' || required === 'inviteLink' || required === 'passwordLink' || required === 'runGrant' || required === 'companyKey') return { permission: 'allowed', role: null };
  const caller = person || (await db.auth.getUser()).data?.user?.id;
  if (!caller) return { permission: 'refused', role: null };
  if (required === 'signedIn') return { permission: 'allowed', role: null };
  // An Outside assistant's token is proved to be an OAuth client's live session by the /mcp route before this is asked;
  // the tools then ask the Company's Role with `viewer` or stronger (#2134, ADR 0051).
  if (required === 'outsideAssistant') return { permission: 'allowed', role: null };
  // An install-wide route names no Company (#917): Update now and the update it reads are the install owner's, with no
  // Role in a Company to read first.
  if (required === 'installOwner' && company == null) {
    const flag = await db.rpc('is_install_owner');
    if (flag.error) return { permission: 'failed', role: null };
    return { permission: flag.data === true ? 'allowed' : 'refused', role: null };
  }
  if (!isUuid(company)) return { permission: 'refused', role: null };
  const { data, error } = await memberRole(db, company, caller);
  if (error) return { permission: 'failed', role: null };
  if (!data) {
    // No Member: a Guest of the Company reaches what needs a Guest alone (#1371), and nothing else.
    if (required !== 'guest') return { permission: 'refused', role: null };
    const guest = await db.rpc('is_company_guest', { c: company });
    if (guest.error) return { permission: 'failed', role: null };
    return guest.data === true ? { permission: 'allowed', role: 'guest' } : { permission: 'refused', role: null };
  }
  const role = String(data.role);
  if (required === 'guest') return { permission: 'allowed', role };
  if (required === 'installOwner') {
    if (!roleAtLeast(role, 'owner')) return { permission: 'refused', role };
    const flag = await db.rpc('is_install_owner');
    if (flag.error) return { permission: 'failed', role };
    return { permission: flag.data === true ? 'allowed' : 'refused', role };
  }
  return { permission: roleAtLeast(role, required) ? 'allowed' : 'refused', role };
}
export async function permission(db, required, company, person) {
  return (await permissionFor(db, required, company, person)).permission;
}
/**
 * The person's standing in a Company, read now (#1371): their Role when they are an active Member, 'guest' when they are
 * a Guest of it, null when neither; undefined when it could not be read.
 * @param {any} db the person's own client @param {string} company @param {string} person
 * @returns {Promise<string|null|undefined>}
 */
export async function standingIn(db, company, person) {
  const { data, error } = await db.from('members').select('role').eq('company_id', company).eq('person_id', person).is('removed_at', null).maybeSingle();
  if (error) return undefined;
  if (data?.role) return String(data.role);
  const guest = await db.rpc('is_company_guest', { c: company });
  if (guest.error) return undefined;
  return guest.data === true ? 'guest' : null;
}
export const permitted = async (db, required, company, person) => (await permission(db, required, company, person)) === 'allowed';

export const routeAllowed = (db, file, method, company, person) => permitted(db, requiredFor(routePermissions, file, method), company, person);
export const routePermission = (db, file, method, company, person) => permission(db, requiredFor(routePermissions, file, method), company, person);
export const actionAllowed = (db, name, company, operation, person) => permitted(db, requiredFor(actionPermissions, name, operation), company, person);
// An action's permission as read (#3465): 'failed' when the Role could not be read, so a refusal is told only when it is one.
export const actionPermission = (db, name, company, operation, person) => permission(db, requiredFor(actionPermissions, name, operation), company, person);
