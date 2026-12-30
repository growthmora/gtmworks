#!/usr/bin/env node
// What the plugin reads of the app's own lists, shipped to it: its Python cannot read the app's modules, so each is written
// beside it as JSON at build, and the plugin reads it when it loads. The settings the main Agent's plugin may write (#1134,
// spec #1124, lib/agent-settings.mjs), the Apps a box in a chat may connect, by their names (#4561, lib/app-catalogue.mjs),
// who owns the repository an Agent reports a fault on (#4561, lib/repository.json), the voice of an Agent that saved
// none (#4758, lib/engine/speech.mjs), and what a new Agent takes of the main Agent's settings (lib/agent-toolsets.mjs). tests/plugin-settings.test.mjs holds each shipped file to its list; `check` is the
// same comparison for a build of its own.
//
// Usage: node scripts/plugin-settings.mjs write|check
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { agentSettings } from '../lib/agent-settings.mjs';
import { newAgentRule } from '../lib/agent-toolsets.mjs';
import { apps } from '../lib/app-catalogue.mjs';
import { owner } from '../lib/repository.mjs';
import { agentVoice } from '../lib/engine/speech.mjs';
import { heardBy } from '../lib/settings-voice-providers.mjs';

const plugin=join(dirname(fileURLToPath(import.meta.url)),'../lib/engine/gtmworks-plugin');
/** What the plugin ships of the settings: the list, and nothing of the screens' own. */
export const pluginSettings=()=>({settings:agentSettings.map(entry=>({key:entry.key,kind:entry.kind,...(entry.choices?{choices:[...entry.choices]}:{}),...(entry.keys?{keys:[...entry.keys]}:{})}))});
/** Each file the plugin ships, with what it holds. */
export const shipped=()=>({
 'settings.json':pluginSettings(),
 'apps.json':Object.fromEntries(apps.filter(app=>app.key!=='own').map(app=>[app.key,app.name]).sort(([a],[b])=>a<b?-1:1)),
 'repository.json':{owner},
 'voice.json':{edge:agentVoice,heard_by:heardBy},
 'new-agent.json':newAgentRule,
});
/** @param {string} name */
export const shippedPath=name=>join(plugin,name);

const main=()=>{
 const [mode]=process.argv.slice(2);
 if(mode!=='write'&&mode!=='check') { console.error('usage: node scripts/plugin-settings.mjs write|check'); process.exit(2); }
 for(const [name,held] of Object.entries(shipped())) {
  const wanted=`${JSON.stringify(held,null,1)}\n`;
  if(mode==='write') writeFileSync(shippedPath(name),wanted);
  else if(readFileSync(shippedPath(name),'utf8')!==wanted) { console.error(`plugin settings: lib/engine/gtmworks-plugin/${name} differs from its list. Run node scripts/plugin-settings.mjs write.`); process.exitCode=1; }
 }
 if(!process.exitCode) console.log(`plugin settings: ${mode==='write'?'wrote':'the plugin ships'} each list`);
};
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]) main();
