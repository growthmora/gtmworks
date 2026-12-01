#!/usr/bin/env node
// The list of settings the main Agent's plugin may write, shipped to the plugin (#1134, spec #1124): the plugin's Python
// cannot read the app's modules, so the one list (lib/agent-settings.mjs) is written beside it as JSON at build, and the
// plugin reads it when it loads. tests/plugin-settings.test.mjs holds the shipped file to the list; `check` is the same
// comparison for a build of its own.
//
// Usage: node scripts/plugin-settings.mjs write|check
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { agentSettings } from '../lib/agent-settings.mjs';

const root=join(dirname(fileURLToPath(import.meta.url)),'..');
export const settingsPath=join(root,'lib/engine/gtmworks-plugin/settings.json');
/** What the plugin ships: the list, and nothing of the screens' own. */
export const pluginSettings=()=>({settings:agentSettings.map(entry=>({key:entry.key,kind:entry.kind,...(entry.choices?{choices:[...entry.choices]}:{}),...(entry.keys?{keys:[...entry.keys]}:{})}))});
export const settingsText=()=>`${JSON.stringify(pluginSettings(),null,1)}\n`;

const main=()=>{
 const [mode]=process.argv.slice(2);
 if(mode!=='write'&&mode!=='check') { console.error('usage: node scripts/plugin-settings.mjs write|check'); process.exit(2); }
 const wanted=settingsText();
 if(mode==='write') { writeFileSync(settingsPath,wanted); console.log(`plugin settings: wrote ${settingsPath}`); return; }
 const held=readFileSync(settingsPath,'utf8');
 if(held===wanted) { console.log('plugin settings: the plugin ships the settings list'); return; }
 console.error('plugin settings: lib/engine/gtmworks-plugin/settings.json differs from lib/agent-settings.mjs. Run node scripts/plugin-settings.mjs write.');
 process.exit(1);
};
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]) main();
