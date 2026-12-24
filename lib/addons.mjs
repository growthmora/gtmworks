import { installedVersion } from './updates.mjs';

// gtmworks's official catalogue of Add-ons (#1367, spec #1365, ADR 0045 item 3): the only Add-ons an Administrator can
// install, kept here in gtmworks. Nothing is installed from any other place: the database refuses a key that is not one
// of these (public.install_addon), and the updater on the host builds or pulls only the image its own install files
// name for that key (scripts/install.sh `addon`). Each Add-on is a container of its own with its own version; the
// version here is the one this gtmworks offers, and tests/addons.test.mjs holds it to the Add-on's own package.
//
// key: the Add-on's name on the install (its compose service and its rows); name and about: its message keys; path: the
// Company page it opens at (/c/<slug>/<path>), whose navigation entry shows only while it is on; icon: that entry's.
export const addonCatalogue = Object.freeze([
 Object.freeze({ key: 'plan-board', name: 'planBoard', about: 'addonPlanBoardAbout', path: 'plan', icon: 'calendar', version: '0.11.0' }),
]);

/**
 * One Add-on of the catalogue as the Add-ons page reads it for a Company (public.company_addons): on for it, removed (on
 * once, so it may have data), erasing (the Add-on has yet to delete the data an Administrator asked to delete), the
 * version the install runs and the updater's last outcome.
 * @typedef {{addon:string,on:boolean,removed:boolean,erasing:boolean,version:string|null,state:'idle'|'requested'|'working'|'done'|'current'|'failed',changedAt:string|null}} AddonRow
 */

/** The catalogue's Add-on of a key, or undefined for anything else. @param {unknown} key */
export const catalogueAddon = key => addonCatalogue.find(addon => addon.key === key);

/**
 * Whether the install runs from its source files (GTMWORKS_VERSION names no release or main build): no updater runs there
 * (scripts/get.sh sets one up), so the page says that a run of the installer carries a request out (#1367).
 * @param {string|undefined} version
 */
export const addonsBySource = version => installedVersion(version).kind === 'source';

/**
 * What the Add-ons page shows of one Add-on for a Company, from the database's read (public.company_addons): on or off for
 * it, whether the install has it, and the updater's last outcome, which is shown while it waits or runs and once after.
 * @param {{on?:boolean,version?:string|null,state?:string}|undefined} row
 */
export function addonStanding(row) {
 const installed = typeof row?.version === 'string' && row.version !== '';
 const state = row?.state ?? 'idle';
 const working = state === 'requested' || state === 'working';
 return { on: row?.on === true && installed, waiting: row?.on === true && !installed, installed, working, state };
}

/**
 * What the check of the newest gtmworks says of an Add-on that runs (#4535, `addon` of checkUpdate in lib/updates.mjs):
 * `current` when nothing newer is published, `newer` with the version it goes to ('' when that could not be read), or
 * null when the check failed, was not made or cannot tell. Newer is only what an update of gtmworks brings: an Add-on
 * that runs behind the one this gtmworks already pins (its start is still to come) is neither.
 * @param {import('./updates.mjs').CarriedAddon|null|undefined} carried
 * @param {string|null|undefined} running
 * @returns {{ standing: 'current'|'newer', version: string }|null}
 */
export function addonNext(carried, running) {
 if (!carried || !running) return null;
 if (carried.version === running || !carried.version && carried.changed === false) return { standing: 'current', version: running };
 return carried.changed === false || !carried.version && carried.changed === null ? null : { standing: 'newer', version: carried.version };
}
