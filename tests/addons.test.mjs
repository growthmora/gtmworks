// The official catalogue of Add-ons and what the Add-ons page and the Activity log make of their rows (#1367, ADR 0045).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addonCatalogue, addonNext, addonsBySource, addonStanding, catalogueAddon } from '../lib/addons.mjs';
import { describeEntry } from '../lib/activity-log.mjs';
import { messages as appMessages } from '../lib/i18n.mjs';


test('the catalogue lists the Plan board alone, at the version of its own package, with its words', () => {
 assert.deepEqual(addonCatalogue.map(addon => addon.key), ['plan-board']);
 const own = JSON.parse(readFileSync('addons/plan-board/package.json', 'utf8'));
 assert.equal(catalogueAddon('plan-board').version, own.version);
 for (const addon of addonCatalogue) assert.ok(appMessages[addon.name] && appMessages[addon.about], `names ${addon.key} and says what it does`);
 // Only gtmworks's own names: nothing else is ever offered or installed.
 for (const key of ['', 'plan_board', 'PLAN-BOARD', '../plan-board', 'other', undefined, null, {}]) assert.equal(catalogueAddon(key), undefined, String(key));
 // The database and the compose file know the same Add-ons as the catalogue.
 const migration = readFileSync('supabase/migrations/20270613000000_addons.sql', 'utf8');
 for (const addon of addonCatalogue) assert.match(migration, new RegExp(`addon in \\('${addon.key}'\\)`));
 assert.match(readFileSync('docker-compose.install.yml', 'utf8'), /^ {2}plan-board:\n(?: {4}.*\n)*? {4}profiles: \[addons\]$/m);
});

test('an Add-on is on for a Company only once the install has it running', () => {
 assert.deepEqual(addonStanding(undefined), { on: false, waiting: false, installed: false, working: false, state: 'idle' });
 assert.deepEqual(addonStanding({ on: true, version: null, state: 'requested' }), { on: false, waiting: true, installed: false, working: true, state: 'requested' });
 assert.deepEqual(addonStanding({ on: true, version: null, state: 'failed' }), { on: false, waiting: true, installed: false, working: false, state: 'failed' });
 assert.deepEqual(addonStanding({ on: true, version: '0.2.0', state: 'working' }), { on: true, waiting: false, installed: true, working: true, state: 'working' });
 assert.deepEqual(addonStanding({ on: false, version: '0.2.0', state: 'done' }), { on: false, waiting: false, installed: true, working: false, state: 'done' });
});

test('only an install from source files, which has no updater, is told to run the installer to carry a request out', () => {
 for (const version of [undefined, '', 'dev']) assert.equal(addonsBySource(version), true, String(version));
 for (const version of ['0.0.1', 'v1.2.3', 'main']) assert.equal(addonsBySource(version), false, version);
 assert.match(appMessages.addonRequestedBySource, /sh scripts\/install\.sh/);
});

test('installs, removals and data deletions read in the Activity log by the Add-on\'s name', () => {
 const entry = (action, details) => describeEntry({ subject: 'company', action, details: { addon: 'plan-board', ...details } });
 assert.deepEqual(entry('addon_installed', { pulled: true }).act, ['logActAddonInstalled', { key: 'planBoard', proper: true }]);
 assert.deepEqual(entry('addon_removed').act, ['logActAddonRemoved', { key: 'planBoard', proper: true }]);
 assert.deepEqual(entry('addon_data_deleted').act, ['logActAddonDataDeleted', { key: 'planBoard', proper: true }]);
 // An Add-on outside the catalogue is never named from the row.
 assert.notDeepEqual(describeEntry({ subject: 'company', action: 'addon_installed', details: { addon: '<b>x</b>' } }).act?.[0], 'logActAddonInstalled');
 for (const name of ['logActAddonInstalled', 'logActAddonRemoved', 'logActAddonDataDeleted']) assert.match(appMessages[name] ?? '', /\{0\}/, name);
});

// #4535: the page says "Up to date" only from a check that found nothing newer, and never guesses a version.
test('the Add-on that runs is told up to date, or the version it goes to, or nothing when the check cannot tell', () => {
 const main = '0.10.0 (main 311e168)', next = '0.10.0 (main 2f437a0)';
 assert.deepEqual(addonNext({ version: next, changed: true }, main), { standing: 'newer', version: next });
 assert.deepEqual(addonNext({ version: next, changed: false }, next), { standing: 'current', version: next });
 // gtmworks was updated and its Add-on has not started yet: no update brings it, and the one that runs is not the newest.
 assert.equal(addonNext({ version: next, changed: false }, main), null);
 // A newer release: its Add-on's version alone tells whether it is another.
 assert.deepEqual(addonNext({ version: '0.12.0', changed: null }, '0.11.0'), { standing: 'newer', version: '0.12.0' });
 assert.deepEqual(addonNext({ version: '0.11.0', changed: null }, '0.11.0'), { standing: 'current', version: '0.11.0' });
 assert.deepEqual(addonNext({ version: '', changed: true }, main), { standing: 'newer', version: '' });
 assert.deepEqual(addonNext({ version: '', changed: false }, main), { standing: 'current', version: main });
 for (const carried of [null, undefined, { version: '', changed: null }]) assert.equal(addonNext(carried, main), null);
 assert.equal(addonNext({ version: next, changed: true }, null), null);
});
