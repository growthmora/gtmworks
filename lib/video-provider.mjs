import { companyEngine, seenAgents } from './engine/handle.mjs';
import { videoPaths } from './engine-read-plans.mjs';
import { isUuid } from './uuid.mjs';

// The Company's video backend (#3707, the Models slice; docs/engine-probes/models.md M3): what every Agent makes videos
// with, the Engine's own `video_gen.provider` of each Agent's profile, applied to every Agent at once when an
// Administrator picks one (lib/company-apply.mjs, ADR 0036 item 8) and never stored; a new Agent starts with the main
// Agent's (lib/engine/agents.mjs, and the plugin's tool). A value is the row the Engine's picker names ("FAL",
// "OpenRouter", …), never a name gtmworks invents: only a row the Engine says the main Agent's profile can run now is
// applied, the Nous subscription row never (lib/engine/media-backends.mjs), and an Agent whose own profile cannot run it
// is named, not written. A video costs the Company's key at the vendor it names.
/** @type {import('./company-apply.mjs').CompanySetting} */
export const videoProviderSetting=Object.freeze({
 log:'video_provider',
 parse:value=>typeof value==='string'&&value===value.trim()&&value.length>0&&value.length<=200&&!/[\n\r]/.test(value)?value:undefined,
 allowed:async(_db,{engine},value)=>{
  const read=await (engine.on(engine.profile??'default')?.videos.read()??Promise.resolve({state:'failed'})).catch(()=>null);
  if(!read||read.state!=='found') return 'unknown';
  return read.options.some(option=>option.name===value)?'yes':'no';
 },
 read:async on=>{ const read=await on.videos.read(); return read.state==='found'?{state:'found',value:read.active,options:(read.options??[]).map(option=>option.name)}:{state:read.state}; },
 ready:(read,value)=>Array.isArray(read.options)&&read.options.includes(/** @type {string} */(value)),
 write:(on,value)=>on.videos.write(value),
});

// What Settings › Tools draws for an Administrator: the rows the main Agent's profile can run now, and what each Agent's
// profile makes videos with (null when nothing was picked for it; `unread` when its profile did not answer). States: found, invalid, notAllowed (not an active
// Owner), noEngine, or the main profile's own failure.
/** @param {any} db the reader's session @param {{company:unknown}} request */
export async function readCompanyVideo(db,{company}) {
 if(!isUuid(company)) return {state:'invalid'};
 const {data:owner,error}=await db.rpc('is_company_owner',{c:company});
 if(error||owner!==true) return {state:'notAllowed'};
 const engine=await companyEngine(company,{reader:db});
 if(!engine) return {state:'noEngine'};
 const rows=await seenAgents(db,company);
 if(!rows) return {state:'failed'};
 // Every profile's in the part's one call (#4405): a call for each Agent held the listener's places.
 await engine.prefetch(videoPaths([engine.profile??'default',...rows.map(row=>row.profile)]));
 const reads=new Map();
 const readAt=profile=>{ if(!reads.has(profile)) reads.set(profile,engine.on(profile)?.videos.read().catch(()=>({state:'unreachable'}))??Promise.resolve({state:'failed'})); return reads.get(profile); };
 const main=await readAt(engine.profile??'default');
 if(main.state!=='found') return {state:main.state};
 const agents=await Promise.all(rows.map(async row=>{ const read=await readAt(row.profile); return {id:row.agent,name:row.name,value:read.state==='found'?read.active:null,...(read.state==='found'?{}:{unread:true})}; }));
 return {state:'found',options:main.options.map(option=>option.name),agents};
}
