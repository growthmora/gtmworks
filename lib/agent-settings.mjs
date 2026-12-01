import { effortLevels } from './engine-effort.mjs';
import { fallbackModelSetting } from './fallback-model.mjs';
import { engineSettings, learningSettings } from './engine-settings.mjs';

// The settings gtmworks's own screens write for one Agent (#125, #176, #179, #28, #937), in the one list the main Agent's
// plugin may write too (spec #1124): its model, its Fallback model, its thinking effort, its learning mode and its
// instructions. Each entry is derived from the module its screen already writes through, never restated here; `kind` is
// the way the plugin writes that setting inside the Engine, and `choices` the values it takes. The plugin's own copy is
// `lib/engine/gtmworks-plugin/settings.json`, written from this list by `node scripts/plugin-settings.mjs write` and held
// to it by tests/plugin-settings.test.mjs.
/** @typedef {{key:string,kind:'model'|'fallback'|'effort'|'learning'|'instructions',choices?:string[],keys?:string[]}} AgentSetting */
/** @param {string} key */
const engineSetting=key=>{
 const found=engineSettings.find(entry=>entry.key===key);
 if(!found) throw new Error(`agentSettingMissing: ${key}`);
 return found;
};
/** @type {Readonly<AgentSetting[]>} */
export const agentSettings=Object.freeze([
 {key:engineSetting('model').key,kind:'model'},
 {key:fallbackModelSetting.log,kind:'fallback'},
 {key:'agent.reasoning_effort',kind:'effort',choices:[...effortLevels]},
 {key:'learning_mode',kind:'learning',choices:['auto','ask'],keys:[...learningSettings]},
 {key:'instructions',kind:'instructions'},
]);

/** @param {unknown} key */
export const agentSetting=key=>typeof key==='string'?agentSettings.find(entry=>entry.key===key):undefined;
