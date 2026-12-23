import { companyEngine, seenAgents } from './engine/handle.mjs';
import { modelOffered, readModelAccess } from './provider-models.mjs';
import { isUuid } from './uuid.mjs';
import { moaPreset } from './moa-line.mjs';
import { moaPaths } from './engine-read-plans.mjs';

// The Company's Mixture of Agents (#3707, the Models slice; docs/engine-probes/models.md M4): the models every Agent asks
// for a hard question (its advisers) and the one that combines their answers, the Engine's own default preset of each
// Agent's profile (lib/engine/moa.mjs), applied to every Agent at once when an Administrator saves it (lib/company-apply.mjs,
// ADR 0036 item 8) and never stored. A person uses it in a chat with /moa. A value is one line (lib/moa-line.mjs), and each
// model in it must be one a switched-on Provider of the Company offers (#620), as the pickers offer only those. Each call
// of an adviser is a model call the Company pays for.

/** @type {import('./company-apply.mjs').CompanySetting} */
export const moaSetting=Object.freeze({
 log:'moa_preset',
 parse:value=>moaPreset(value)?/** @type {string} */(value):undefined,
 allowed:async(db,{company,engine,access=readModelAccess},value)=>{
  const preset=moaPreset(value);
  if(!preset) return 'no';
  const found=await access(db,{company,engine}).catch(()=>null);
  return !found?'unknown':[...preset.advisers,preset.aggregator].every(slot=>modelOffered(found,slot))?'yes':'no';
 },
 read:on=>on.moa.read(),
 write:(on,value)=>on.moa.write(moaPreset(value)),
});

// What Settings › Models draws for an Administrator: what each Agent's profile holds (null when its profile did not
// answer, or holds a preset gtmworks cannot read). States: found, invalid, notAllowed (not an active Owner), noEngine, failed.
/** @param {any} db the reader's session @param {{company:unknown}} request */
export async function readCompanyMoa(db,{company}) {
 if(!isUuid(company)) return {state:'invalid'};
 const {data:owner,error}=await db.rpc('is_company_owner',{c:company});
 if(error||owner!==true) return {state:'notAllowed'};
 const engine=await companyEngine(company,{reader:db});
 if(!engine) return {state:'noEngine'};
 const rows=await seenAgents(db,company);
 if(!rows) return {state:'failed'};
 await engine.prefetch(moaPaths(rows.map(row=>row.profile)));
 const agents=await Promise.all(rows.map(async row=>{
  const read=await (engine.on(row.profile)?.moa.read().catch(()=>({state:'unreachable'}))??Promise.resolve({state:'failed'}));
  return {id:row.agent,name:row.name,value:read.state==='found'?read.value:null};
 }));
 return {state:'found',agents};
}
