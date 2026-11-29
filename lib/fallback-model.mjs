import { modelEnabled, readModelAccess } from './provider-models.mjs';

// The Fallback model (#622, spec #611; GLOSSARY: Fallback model): the model an Agent moves to once every eligible
// Provider of the model it chose has run out. The Company's Engine does the move itself, with the fallback chain each
// profile holds (v0.23.0 `fallback_providers`), which it walks only after the credential pool of the chosen model's
// provider has no account left (agent/turn_recovery.py: no fallback while the pool may recover), so a request moves to
// another kind of Provider only after every account of its own kind, in the Administrators' order, ran out (#621).
//
// gtmworks keeps none of it (spec #935, #937): the Engine has no Company level, so the profile's own chain is the
// Fallback model of that Agent, read from the Engine wherever it is shown. An Administrator applies one to every Agent
// at once (lib/company-apply.mjs, `fallbackModelSetting` below), and a new Agent's profile starts with the main Agent's
// (lib/engine/agents.mjs provideProfile, and the plugin's tool). Nothing writes it back afterwards: a profile changed in
// the Engine stays as it is until the next apply.
//
// - None, the default, is an empty chain: the Engine then never moves a request to another provider, and a request with
//   no account left fails once, with no retry of its own (lib/engine/ reads that end as `access`, the chat's one
//   out-of-access line);
// - a choice is one entry, provider and model as the pickers offer it, and only a model some eligible Provider has
//   switched on (#620) is taken.
// A chain names a provider id and a model only, never a key or an account.

const pair=/^([a-z0-9][a-z0-9._-]{0,63})\/([^\s/][^\s]{0,199})$/;
/** @param {unknown} value @returns {{provider:string,model:string}|null} */
export const fallbackPair=value=>{ const found=typeof value==='string'?pair.exec(value):null; return found?{provider:found[1],model:found[2]}:null; };
/** @param {{provider:string,model:string}|null} choice */
export const chainFor=choice=>choice?[{provider:choice.provider,model:choice.model}]:[];
// A chain as the text a person reads and the apply compares: each entry provider/model, in order; None is null. A chain
// someone gave a profile in the Engine with more than one entry reads as all of them, so it never equals one choice.
/** @param {{provider:string,model:string}[]} chain */
export const chainText=chain=>chain.length?chain.map(entry=>`${entry.provider}/${entry.model}`).join(', '):null;

/** One profile's Fallback model as the Engine holds it: {state:'found',value} (null for None), or the Engine's state.
 * @param {any} on the profile's handle @returns {Promise<{state:string,value?:string|null,legacy?:boolean}>} */
export async function heldFallbackModel(on) {
 const read=on?await on.models.fallbackChain():{state:'unreachable'};
 return read.state==='found'?{state:'found',value:chainText(read.chain),legacy:read.legacy}:{state:read.state};
}

// The Fallback model as a Company-wide setting of the apply (lib/company-apply.mjs): a value is provider/model or null for
// None; a model no switched-on Provider of the Company lists is never taken (#620, #939), as the pickers do not offer it, nor one
// whose Providers cannot be read now, since another kind of Provider is reached only by a choice known to be offered. The
// write replaces the profile's chain whole, clears an older `fallback_model`, and counts once read back.
/** @type {import('./company-apply.mjs').CompanySetting} */
export const fallbackModelSetting=Object.freeze({
 log:'fallback_model',
 parse:value=>value===null?null:fallbackPair(value)?/** @type {string} */(value):undefined,
 allowed:async(db,{company,engine,access=readModelAccess},value)=>{
  const choice=fallbackPair(value);
  if(!choice) return 'yes';
  const found=await access(db,{company,engine}).catch(()=>null);
  return !found?'unknown':modelEnabled(found,choice)?'yes':'no';
 },
 read:heldFallbackModel,
 write:(on,value,read)=>on.models.writeFallbackChain({chain:chainFor(fallbackPair(value)),legacy:read.legacy===true}),
});

// A request the Engine moved to the Fallback model is logged in the Company's Activity (#644), once per Run, as
// gtmworks's own entry naming the model the Run was to run on and the one that answered (record_fallback_move). Only a
// completed Run names the model that answered it (lib/engine.mjs `served`), so the entry is written only once a
// different model actually answered: a Run that walked the chain and failed logs nothing, and its chat says it ran out.
// The Fallback model is the one the Run's own profile holds (#937), read only once a different model answered; the model
// it was to run on is the one it named (`chosen`), or the Agent's own, read from its profile. An answer from a model that
// is not on the profile's chain is no move to the Fallback model and logs nothing. Each closer of a Run (a
// Conversation's, a note's, a handover's) asks this; the database keeps the first. A failure here never
// holds the Run's close: the entry is lost, the reply is not. Answers whether a new entry was written.
const sameModel=(one,other)=>one.provider===other.provider&&one.model===other.model;
/** @param {any} db @param {{company:string|null|undefined,run:string,result:import('./engine.mjs').RunState,engine:{models:()=>Promise<import('./engine.mjs').AgentModels>,fallbackChain:()=>Promise<{state:string,chain:{provider:string,model:string}[]|null}>}}} closed */
export async function logFallbackMove(db,{company,run,result,engine}) {
 const served=result.state==='completed'?result.served:undefined;
 if(!company||!served||result.chosen&&sameModel(result.chosen,served)) return false;
 try {
  const held=await engine.fallbackChain();
  const chain=held.state==='found'&&Array.isArray(held.chain)?held.chain:[];
  if(!chain.some(entry=>entry.provider===served.provider)) return false;
  const chosen=result.chosen??(await engine.models()).current;
  if(!chosen||sameModel(chosen,served)) return false;
  // On the Fallback model's own kind of provider, only that model is it.
  if(chosen.provider===served.provider&&!chain.some(entry=>sameModel(entry,served))) return false;
  const {data,error}=await db.rpc('record_fallback_move',{c:company,run,from_provider:chosen.provider,from_model:chosen.model,to_provider:served.provider,to_model:served.model});
  if(error) { console.error('Fallback model move not logged',error.code||''); return false; }
  return data===true;
 } catch { console.error('Fallback model move not logged'); return false; }
}
