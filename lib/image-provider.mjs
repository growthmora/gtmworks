import { companyEngine, seenAgents } from './engine/handle.mjs';
import { imagePaths, profilesOf } from './engine-read-plans.mjs';

// The Company's image backend (#1131, spec #1126; vault decision 0099): the Engine's own `image_gen.provider`, the
// setting that makes Hermes use one of its image backends. The pinned Engine offers an image backend that runs on a
// ChatGPT sign-in with no key, and only a profile's own setting names it; gtmworks writes that setting for every Agent
// when an Administrator applies it (ADR 0036 item 8), and a new Agent starts with the main Agent's (lib/engine/agents.mjs
// provideProfile, and the plugin's tool). Nothing is kept in gtmworks.
//
// A value is the row the Engine's picker names ("OpenAI (Codex auth)", "FAL.ai", …), never a name gtmworks invents: the
// Engine's toolset config route says which rows the profile can use now (`status: ready`), its picker route writes the
// chosen row, and its config route reads back the row in use (lib/engine/media-backends.mjs). The ChatGPT row is the Engine's
// `post_setup: openai_codex` marker. A value the Engine does not offer is never applied.
/** @type {import('./company-apply.mjs').CompanySetting} */
export const imageProviderSetting=Object.freeze({
 log:'image_provider',
 parse:value=>typeof value==='string'&&value===value.trim()&&value.length>0&&value.length<=200&&!/[\n\r]/.test(value)?value:undefined,
 allowed:async(db,{engine},value)=>{
  const read=await (engine.on(engine.profile??'default')?.images.read()??Promise.resolve({state:'failed'})).catch(()=>null);
  if(!read||read.state!=='found') return 'unknown';
  return read.options.some(option=>option.name===value)?'yes':'no';
 },
 read:async on=>{ const read=await on.images.read(); return read.state==='found'?{state:'found',value:read.active,options:(read.options??[]).map(option=>option.name)}:{state:read.state}; },
 // The Engine's own rows for this profile: a value it does not offer now (a key or sign-in it lacks) is never written, and
 // a profile that already holds it is still named rather than counted as holding it.
 ready:(read,value)=>Array.isArray(read.options)&&read.options.includes(/** @type {string} */(value)),
 write:(on,value)=>on.images.write(value),
});

// What the Models section's "Images are made with" row draws (#1131): the rows the main Agent's profile can use now, which
// holds every key the Company's sign-in lends to the other profiles, and what each Agent's profile makes images with (null
// when it did not answer). A read of its own (#4510): the Engine works out each Agent's rows anew, about 45 ms of its one
// process each, and every model on the screen waited for them. An Engine that does not answer leaves `options` null, unknown
// rather than none.
/** @param {any} db the reader's session @param {{company:string}} request
 * @returns {Promise<{options:{name:string,chatgpt:boolean}[]|null,agents:Record<string,{name:string|null}|null>|null}>} */
export async function readCompanyImages(db,{company}) {
 const unread={options:null,agents:null};
 const engine=await companyEngine(company,{reader:db});
 const rows=engine&&await seenAgents(db,company);
 if(!engine||!rows) return unread;
 const main=engine.profile??'default';
 const profiles=profilesOf([main,...rows.map(row=>row.profile)]);
 await engine.prefetch(imagePaths(profiles));
 const reads=new Map(await Promise.all(profiles.map(async profile=>/** @type {const} */([profile,await engine.on(profile)?.images.read().catch(()=>null)??null]))));
 const held=reads.get(main);
 return {options:held?.state==='found'?held.options:null,
  agents:Object.fromEntries(rows.map(row=>{ const read=reads.get(row.profile); return [row.agent,read?.state==='found'?{name:read.active}:null]; }))};
}
