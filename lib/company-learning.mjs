import { companyEngine, seenAgents } from './engine/handle.mjs';
import { callGate } from './call-gate.mjs';
import { learningPaths, profilesOf } from './engine-read-plans.mjs';
import { isUuid } from './uuid.mjs';

// The Learning section (#28): what each of a Company's Agents learned. Every Agent learns by itself (#1483, ADR 0046):
// the install's managed configuration holds the Engine's two write approvals off for every profile, so no mode is read
// or drawn. What an Agent learned is the Skills the Engine's learning graph says it wrote on its own (#180, no version).
// The rules an Agent was told and the Company's shared lessons left with the rule record (#929). The Engine is reached
// only through the Engine handle (lib/engine/, ADR 0008); the profile never leaves this module.

// What the database holds of the section (#898, ADR 0030): the Agents the reader sees, drawn before the Engine is read,
// each with no learned Skills yet.
/** @param {any} db @param {{company:string}} request */
export async function readStoredLearning(db,{company}) {
 const stored=await storedLearning(db,company);
 return stored.state==='found'?{state:'found',agents:stored.rows.map(({id,name})=>({id,name,learned:null}))}:stored;
}
/** @param {any} db @param {string} company */
async function storedLearning(db,company) {
 if(!isUuid(company)) return /** @type {const} */({state:'failed',agents:null});
 const agentsAnswer=await seenAgents(db,company);
 if(!agentsAnswer) return /** @type {const} */({state:'failed',agents:null});
 const rows=agentsAnswer.map(row=>({id:row.agent,name:row.name,profile:row.profile}));
 return /** @type {const} */({state:'found',rows});
}

/** @param {any} db @param {{company:string}} request */
export async function readCompanyLearning(db,{company}) {
 const stored=await storedLearning(db,company);
 if(stored.state!=='found') return stored;
 const {rows}=stored;
 const target=rows.length?await companyEngine(company,{reader:db}):null;
 // Every Agent's Skills and learning graph in one call to the Engine (#2478).
 await target?.prefetch(learningPaths(profilesOf(rows.map(row=>row.profile))));
 // Every Agent's profile is read, a few calls at a time (#899, lib/call-gate.mjs).
 const gate=callGate();
 const reads=new Map(await Promise.all([...new Set(rows.map(row=>row.profile))].map(async profile=>{
  const at=gate(target?.on(profile));
  if(!target||!at) return /** @type {const} */([profile,{learned:null}]);
  const [skills,graph]=await Promise.all([at.skills.read(),at.skills.learned()]);
  const learned=skills.state!=='found'||graph.state!=='found'?null
   :skills.skills.filter(skill=>!skill.shared&&(graph.learned||[]).includes(skill.name)).map(skill=>({name:skill.name,description:skill.description}));
  return /** @type {const} */([profile,{learned}]);
 })));
 const agents=rows.map(({profile,...agent})=>({...agent,...reads.get(profile)}));
 return {state:'found',agents};
}
