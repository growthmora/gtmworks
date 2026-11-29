import { engineSettings, learningModeOf, readSettings } from './engine-settings.mjs';

// The learning mode as a Company-wide setting of the apply (lib/company-apply.mjs; #938, spec #935; GLOSSARY: Learning
// mode): "asks first" is both of the Engine's write approvals on in an Agent's profile, "by itself" both off (#28). Each
// Agent's mode is its own profile's, read from the Engine; an Administrator applies one to every Agent at once. No Agent
// follows the Company: the shared space is never written, an Agent changed alone keeps its mode until the next apply,
// and a new Agent starts with the main Agent's (lib/engine/agents.mjs provideProfile, and the plugin's tool). A profile
// that holds one approval of each (mixed) is written whole. Both keys go in one config write, read back before it
// counts, and each key that changed is one row of the Activity log, as one Agent's own change is.
const learningKeys=Object.freeze(/** @type {const} */(['memory.write_approval','skills.write_approval']));
const learningList=engineSettings.filter(entry=>learningKeys.includes(/** @type {any} */(entry.key)));
/** @param {unknown} mode */
const learningConfig=mode=>{ const on=mode==='ask'; return {memory:{write_approval:on},skills:{write_approval:on}}; };
const savedAt=(config,key)=>key.split('.').reduce((found,part)=>found&&typeof found==='object'?found[part]:undefined,config);

/** One profile's mode, with the two approvals it holds: {state:'found',value,approvals} or the Engine's state.
 * @param {any} on the profile's handle */
async function heldLearningMode(on) {
 if(!on) return {state:'unreachable'};
 const read=await readSettings(on,{list:learningList});
 if(read.state!=='found') return {state:read.state};
 const approvals=learningKeys.map(key=>read.settings.find(setting=>setting.key===key)?.value);
 return {state:'found',value:learningModeOf(read.settings),approvals};
}

/** Both approvals written into one profile in one config write and read back: {state:'saved'} or the Engine's state.
 * @param {any} on @param {'auto'|'ask'} mode */
async function writeLearningMode(on,mode) {
 const written=await on.config.write(learningConfig(mode));
 if(written.state!=='written') return {state:written.state};
 const after=await on.config.readSaved();
 if(after.state!=='found') return {state:after.state};
 return learningKeys.every(key=>savedAt(after.config,key)===(mode==='ask'))?{state:'saved'}:{state:'mismatch'};
}

/** @type {import('./company-apply.mjs').CompanySetting} */
export const learningModeSetting=Object.freeze({
 log:(read,value)=>{
  const before=Array.isArray(read.approvals)?read.approvals:[];
  return learningKeys.flatMap((key,at)=>before[at]===(value==='ask')?[]:[/** @type {[string,unknown,unknown]} */([key,typeof before[at]==='boolean'?before[at]:null,value==='ask'])]);
 },
 parse:value=>value==='auto'||value==='ask'?value:undefined,
 allowed:async()=>'yes',
 read:heldLearningMode,
 write:(on,value)=>writeLearningMode(on,/** @type {'auto'|'ask'} */(value)),
});
