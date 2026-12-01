import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { engineSettings, learningSettings } from '../lib/engine-settings.mjs';
import { fallbackModelSetting } from '../lib/fallback-model.mjs';
import { agentSettings } from '../lib/agent-settings.mjs';
import { pluginSettings, settingsPath } from '../scripts/plugin-settings.mjs';

// #1134 (spec #1124): the settings the main Agent's plugin may write are the ones gtmworks's screens write, and the
// plugin's own copy is that one list. A setting added to (or taken from) lib/agent-settings.mjs without the plugin's
// settings.json written again fails here; so does a list the screens no longer write. Proved red by removing one entry
// from settings.json and running this file, which failed on the missing key.
test('the plugin ships the settings registry, and the registry is the screens\' own', () => {
 const shipped=JSON.parse(readFileSync(settingsPath,'utf8'));
 assert.deepEqual(shipped,pluginSettings(),'lib/engine/gtmworks-plugin/settings.json is written from lib/agent-settings.mjs');
 assert.deepEqual(shipped.settings.map(setting=>setting.key),['model','fallback_model','agent.reasoning_effort','learning_mode','instructions']);
 assert.deepEqual(shipped.settings.find(setting=>setting.key==='agent.reasoning_effort')?.choices,
  engineSettings.find(setting=>setting.key==='agent.reasoning_effort')?.choices,"the thinking effort is the Engine's own levels");
 assert.deepEqual(shipped.settings.find(setting=>setting.key==='learning_mode')?.keys,[...learningSettings],'the learning mode is the two approvals the screen writes');
 assert.equal(shipped.settings.find(setting=>setting.key==='fallback_model')?.key,fallbackModelSetting.log,"the Fallback model is the screen's own choice");
 const drift=structuredClone(shipped);
 drift.settings.pop();
 assert.notDeepEqual(drift,pluginSettings(),'a list missing a setting is not the registry, so the comparison above has teeth');
});
