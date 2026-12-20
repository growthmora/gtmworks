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
