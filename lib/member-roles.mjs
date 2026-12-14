// The Member roles as the reference orders and explains them (#185, #187): the Team table puts the Owner first, then
// Manager, Contributor and Viewer; the invite picker explains each with the catalogue key beside it.

/** @typedef {'viewer'|'contributor'|'manager'|'owner'} Role */
/** Member roles from the weakest; a Role reaches what it needs and what every weaker one needs (lib/route-permissions.mjs). @type {Role[]} */
export const roleOrder = ['viewer', 'contributor', 'manager', 'owner'];

/**
 * Whether `role` is `required` or a stronger Role (#1081): the one way a screen or a module asks it. Anything that is not
 * one of the four Roles, on either side, is never enough. The route table and the database stay the gate; this decides
 * only what a screen offers. ('owner' is the Administrator, GLOSSARY.)
 * @param {unknown} role @param {Role} required
 */
export function roleAtLeast(role, required) {
 const have = roleOrder.indexOf(/** @type {string} */(role)), need = roleOrder.indexOf(/** @type {string} */(required));
 return have >= 0 && need >= 0 && have >= need;
}

/** Each Role's word as people read it (#3371), for the main Agent's answer about who reads an Agent. @type {Record<string,string>} */
export const roleNames = { owner: 'Administrator', manager: 'Manager', contributor: 'Contributor', viewer: 'Viewer' };

/** @type {Record<string,string>} */
export const roleDescription = { owner: 'settingsRoleOwnerD', manager: 'settingsRoleManagerD', contributor: 'settingsRoleContributorD', viewer: 'settingsRoleViewerD' };

/** The roles an invitation or an Invite link may give: never Administrator (#185, #950). */
export const inviteRoleKeys = ['manager', 'contributor', 'viewer'];

/**
 * The roles an Owner invites, in the order the reference lists them.
 * @param {(key:string) => string} t
 */
export const inviteRoles = t => inviteRoleKeys.map(key => ({ key, name: t(key), description: t(roleDescription[key]) }));

// The strongest first; a value that is no Role comes last.
const rank = (/** @type {unknown} */ role) => roleOrder.indexOf(/** @type {string} */(role));

/**
 * The Team table's order: the Owner first, then Manager, Contributor and Viewer, each by name.
 * @param {any[]} members
 */
export const orderMembers = members => [...members].sort((a, b) => rank(b.role) - rank(a.role) || (a.people?.name || '').localeCompare(b.people?.name || ''));
