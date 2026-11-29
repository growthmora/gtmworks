import { modelOffered, readModelAccess } from './provider-models.mjs';
import { fallbackPair } from './fallback-model.mjs';

// The default model as a Company-wide setting of the apply (lib/company-apply.mjs; #938, spec #935; GLOSSARY: Default model): the
// model each Agent runs on is its own profile's, as the Engine's profile list answers it, and an Administrator applies one
// to every Agent at once. No Agent follows the Company and nothing is kept for one to follow: the Company's shared space
// is never written, an Agent changed alone keeps its model until the next apply, and a new Agent starts on the main
// Agent's (lib/engine/agents.mjs provideProfile, and the plugin's tool). A value is provider/model, as the Engine's
// profile route takes it; there is no None. A model no Provider of the Company offers is never taken (#620), nor one
// whose Providers cannot be read now.
// A model is provider/model, as the Fallback model's choice is.
const modelPair=fallbackPair;

/** One profile's model as the Engine holds it: {state:'found',value} (null when it has none), or the Engine's state.
 * @param {any} on the profile's handle @returns {Promise<{state:string,value?:string|null}>} */
async function heldModel(on) {
 if(!on||typeof on.profile!=='string') return {state:'unreachable'};
 const read=await on.models.ofProfiles([on.profile]);
 if(read.state!=='found') return {state:read.state};
 const found=read.models?.[on.profile];
 return {state:'found',value:found?`${found.provider}/${found.model}`:null};
}

/** @type {import('./company-apply.mjs').CompanySetting} */
export const defaultModelSetting=Object.freeze({
 log:'model',
 parse:value=>modelPair(value)?/** @type {string} */(value):undefined,
 allowed:async(db,{company,engine,access=readModelAccess},value)=>{
  const choice=modelPair(value);
  if(!choice) return 'no';
  const found=await access(db,{company,engine}).catch(()=>null);
  return !found?'unknown':modelOffered(found,choice)?'yes':'no';
 },
 read:heldModel,
 write:(on,value)=>{ const choice=modelPair(value); return choice?on.models.write({profile:on.profile,...choice}):Promise.resolve({state:'failed'}); },
});
