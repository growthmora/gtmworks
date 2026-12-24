import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { engineSettings } from '../lib/engine-settings.mjs';
import { fallbackModelSetting } from '../lib/fallback-model.mjs';
import { apps } from '../lib/app-catalogue.mjs';
import { owner } from '../lib/repository.mjs';
import { pluginSettings, shipped as lists, shippedPath } from '../scripts/plugin-settings.mjs';

// #1134 (spec #1124): the settings the main Agent's plugin may write are the ones gtmworks's screens write, and the
// plugin's own copy is that one list. A setting added to (or taken from) lib/agent-settings.mjs without the plugin's
// settings.json written again fails here; so does a list the screens no longer write. Proved red by removing one entry
// from settings.json and running this file, which failed on the missing key.
test('the plugin ships the settings registry, and the registry is the screens\' own', () => {
 const shipped=JSON.parse(readFileSync(shippedPath('settings.json'),'utf8'));
 assert.deepEqual(shipped,pluginSettings(),'lib/engine/gtmworks-plugin/settings.json is written from lib/agent-settings.mjs');
 assert.deepEqual(shipped.settings.map(setting=>setting.key),['model','fallback_model','agent.reasoning_effort','instructions'],
  'no learning mode: every Agent learns by itself (#1483)');
 assert.deepEqual(shipped.settings.find(setting=>setting.key==='agent.reasoning_effort')?.choices,
  engineSettings.find(setting=>setting.key==='agent.reasoning_effort')?.choices,"the thinking effort is the Engine's own levels");
 assert.equal(shipped.settings.find(setting=>setting.key==='fallback_model')?.key,fallbackModelSetting.log,"the Fallback model is the screen's own choice");
 const drift=structuredClone(shipped);
 drift.settings.pop();
 assert.notDeepEqual(drift,pluginSettings(),'a list missing a setting is not the registry, so the comparison above has teeth');
});

// #4561: the box in a chat offers the Apps of gtmworks's own catalogue, and a report goes to gtmworks's own repository.
test('the plugin ships the catalogue\'s Apps by their names, and the owner of the repository a report goes to', () => {
 for(const [name,held] of Object.entries(lists())) assert.equal(readFileSync(shippedPath(name),'utf8'),`${JSON.stringify(held,null,1)}\n`,`run node scripts/plugin-settings.mjs write (${name})`);
 const offered=JSON.parse(readFileSync(shippedPath('apps.json'),'utf8'));
 assert.equal(offered.github,'GitHub');
 assert.equal(Object.keys(offered).length,apps.length-1,'each but the form for a tool of one\'s own');
 assert.deepEqual(JSON.parse(readFileSync(shippedPath('repository.json'),'utf8')),{owner});
});
