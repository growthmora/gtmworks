import { companyEngine, seenAgents } from './engine/handle.mjs';
import { webPaths } from './engine-read-plans.mjs';
import { isUuid } from './uuid.mjs';

// The Company's web search (#3707, the Tools and safety slice; design-reference-layout/app/settings-engine.js "Web search
// uses"): what every Agent searches the web with, the Engine's own search backend of each Agent's profile, applied to every
// Agent at once when an Administrator picks one (lib/company-apply.mjs) and never stored. A value is the backend's own key
// the Engine's picker names (lib/engine/web-search.mjs): only a backend the Engine says the main Agent's profile can use
// now is applied, and an Agent whose own profile cannot use it is named, not written.
// The driver checks the same shape again (lib/engine/web-search.mjs): only the handle is imported from lib/engine/ (ADR 0009).
const backendKey=/^[a-z0-9][a-z0-9_-]{0,63}$/;
/** @type {import('./company-apply.mjs').CompanySetting} */
export const webSearchSetting=Object.freeze({
 log:'web_search',
 parse:value=>typeof value==='string'&&backendKey.test(value)?value:undefined,
 allowed:async(_db,{engine},value)=>{
  const read=await (engine.on(engine.profile??'default')?.webSearch.read()??Promise.resolve({state:'failed'})).catch(()=>null);
  if(!read||read.state!=='found') return 'unknown';
  return read.options.some(option=>option.key===value)?'yes':'no';
 },
 read:async on=>{ const read=await on.webSearch.read(); return read.state==='found'?{state:'found',value:read.active,options:(read.options??[]).map(option=>option.key)}:{state:read.state}; },
 ready:(read,value)=>Array.isArray(read.options)&&read.options.includes(/** @type {string} */(value)),
 write:(on,value)=>on.webSearch.write(value),
});

// What Settings › Tools draws for an Administrator: the backends the main Agent's profile can use now, by the Engine's key
// and the name of its row, and what each Agent's profile searches with (null when it has none; `unread` when its profile did not answer). States:
// found, invalid, notAllowed (not an active Owner), noEngine, or the main profile's own failure.
/** @param {any} db the reader's session @param {{company:unknown}} request */
export async function readCompanyWebSearch(db,{company}) {
 if(!isUuid(company)) return {state:'invalid'};
 const {data:owner,error}=await db.rpc('is_company_owner',{c:company});
 if(error||owner!==true) return {state:'notAllowed'};
 const engine=await companyEngine(company,{reader:db});
 if(!engine) return {state:'noEngine'};
 const rows=await seenAgents(db,company);
 if(!rows) return {state:'failed'};
 // Every profile's in the part's one call (#4405): a call for each Agent held the listener's places.
 await engine.prefetch(webPaths([engine.profile??'default',...rows.map(row=>row.profile)]));
 const reads=new Map();
 const readAt=profile=>{ if(!reads.has(profile)) reads.set(profile,engine.on(profile)?.webSearch.read().catch(()=>({state:'unreachable'}))??Promise.resolve({state:'failed'})); return reads.get(profile); };
 const main=await readAt(engine.profile??'default');
 if(main.state!=='found') return {state:main.state};
 const agents=await Promise.all(rows.map(async row=>{ const read=await readAt(row.profile); return {id:row.agent,name:row.name,value:read.state==='found'?read.active:null,...(read.state==='found'?{}:{unread:true})}; }));
 return {state:'found',options:main.options.map(({key,name})=>({key,name})),agents};
}
