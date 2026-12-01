import { keyProfile, keyValue, spaceState } from './providers.mjs';
import { spaceName } from './skills.mjs';
import { speechEnvs } from './speech.mjs';
import { manage, query, reachable, refusal, stepState } from './wire.mjs';

// The keys a Company's tools use (#1132, spec #1126, vault decision 0099): web search, image and video generation and the
// other tools the Engine gives every Agent. The Engine publishes them, per profile, as rows of its keys list (GET /api/env,
// v0.23.0 hermes_cli/web_routers/config_env.py 264-330; docs/engine-probes/tool-keys.md): a tool's key is a secret row of
// category `tool` that the Engine's own checklist shows (not `advanced`), owned by no Provider and by no messaging
// platform's card. gtmworks keeps no list of their names: each one's name, what it is for, where to get it and the tools
// that use it are the Engine's own words. The keys the Company's speech uses are Settings → Voice's (lib/company-speech.mjs),
// which also sets the provider that reads them, so they are left to it. Only whether a key is set leaves the driver: the
// row's redacted preview is dropped, and the value goes into the PUT bodies only.
// A key belongs to one profile, as a Provider's does (lib/engine/providers.mjs): the Engine reads a profile's own .env in
// its own secret scope, and a tool reads a key written there at a later Run with no restart, never another profile's
// (docs/engine-probes/tool-keys.md, K2). So it is written to the Company's shared space, which holds the Company's choice
// and is where an Agent made later is given it from (lib/engine/agents.mjs giveProviders), and to each Agent's profile.
const envName=/^[A-Z][A-Z0-9_]{2,63}$/;
// Read when used, not when the module loads: the drivers import one another.
const voiceKey=name=>Object.values(speechEnvs).includes(name);
/** @param {any} row */
const isToolKey=row=>row?.category==='tool'&&row.is_password===true&&row.advanced!==true&&row.channel_managed!==true&&!row.provider;
const text=value=>typeof value==='string'?value.trim():'';
// Where to get a key is a link the screen opens, so only an https address is passed on.
const link=value=>{ try { const url=new URL(text(value)); return url.protocol==='https:'&&!url.username&&!url.password?url.href:null; } catch { return null; } };
/** @typedef {{name:string,description:string,url:string|null,tools:string[],set:boolean}} ToolKeyRow */
// One profile's tools' keys as the Engine lists them, in the Engine's order; `missing` for a profile it does not serve.
/** @param {any} connection @param {string} profile @returns {Promise<{state:'found',rows:ToolKeyRow[]}|{state:string,rows:null}>} */
export async function toolKeyTable(connection,profile) {
 const read=await manage(connection,`/api/env${query(profile)}`);
 if(!read.response.ok) return {state:read.response.status===404?'missing':refusal(read.response),rows:null};
 if(!read.result||typeof read.result!=='object'||Array.isArray(read.result)) return {state:'failed',rows:null};
 /** @type {ToolKeyRow[]} */
 const rows=[];
 for(const [name,row] of Object.entries(read.result)) {
  if(!envName.test(name)||!isToolKey(row)||voiceKey(name)) continue;
  rows.push({name,description:text(row.description),url:link(row.url),tools:Array.isArray(row.tools)?row.tools.filter(tool=>typeof tool==='string'&&/^[a-z0-9_]{1,64}$/.test(tool)):[],set:row.is_set===true});
 }
 return {state:'found',rows};
}
// Agent profiles only, and the Company's own profile when it is the space's Company's: the space is named apart.
const targets=(space,profiles)=>typeof space==='string'&&spaceName.test(space)&&Array.isArray(profiles)
 &&profiles.every(name=>typeof name==='string'&&keyProfile.test(name)&&!name.startsWith('cs-')&&(!name.startsWith('co-')||name.slice(3)===space.slice(3)));
/** @param {any} connection @param {string} profile */
const profileTable=(connection,profile)=>toolKeyTable(connection,profile).catch(()=>({state:'unreachable',rows:null}));

// The Company's tools' keys as its space holds them, and, for the profiles named, those a key the space holds is missing
// from (lacking: a profile the Engine has not made yet lacks every one), those still holding one the space no longer
// holds (leftover: a removal that stopped part way), and those the Engine could not read (unread).
/** @param {any} connection @param {{space:string,profiles:string[]}} target */
export async function readToolKeys(connection,{space,profiles}) {
 const none=state=>({state,keys:null,lacking:null,leftover:null,unread:null});
 if(!targets(space,profiles)) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 try {
  const table=await toolKeyTable(connection,space);
  if(table.state!=='found'||!table.rows) return none(spaceState(table.state));
  const held=table.rows.filter(row=>row.set).map(row=>row.name);
  /** @type {Record<string,string[]>} */
  const lacking={}; /** @type {Record<string,string[]>} */ const leftover={}; const unread=[];
  const tables=await Promise.all(profiles.map(profile=>profileTable(connection,profile)));
  tables.forEach((own,at)=>{
   const profile=profiles[at];
   if(own.state==='missing') { if(held.length) lacking[profile]=held; return; }
   if(own.state!=='found'||!own.rows) { unread.push(profile); return; }
   const missed=held.filter(name=>!own.rows.some(row=>row.name===name&&row.set));
   const kept=own.rows.filter(row=>row.set&&!held.includes(row.name)).map(row=>row.name);
   if(missed.length) lacking[profile]=missed;
   if(kept.length) leftover[profile]=kept;
  });
  return {state:'found',keys:table.rows,lacking,leftover,unread};
 } catch { return none('unreachable'); }
}

// A key entered or replaced: the space first, then each profile, each asked even after one fails so the next set finds
// the others done. `was` says whether the space held the key before, so the change is logged as entered or replaced.
// profilesOnly writes the profiles alone, for an Agent made while the change ran.
/** @param {any} connection @param {{space:string,profiles:string[],name:string,value:string,profilesOnly?:boolean}} key */
export async function setToolKey(connection,{space,profiles,name,value,profilesOnly=false}) {
 const none=state=>({state,was:null,profiles:null});
 if(!targets(space,profiles)||typeof name!=='string'||!envName.test(name)) return none('failed');
 if(typeof value!=='string'||!keyValue.test(value)) return none('invalid');
 if(!reachable(connection)) return none('unreachable');
 try {
  const table=await toolKeyTable(connection,space);
  if(table.state!=='found'||!table.rows) return none(spaceState(table.state));
  const row=table.rows.find(found=>found.name===name);
  if(!row) return none('unknownKey');
  if(!profilesOnly) {
   const written=await manage(connection,`/api/env${query(space)}`,{method:'PUT',body:{key:name,value}});
   // The Engine refuses a value that reads as its own redacted preview.
   if(written.response.status===400) return none('invalid');
   if(!written.response.ok||written.result?.ok!==true) return none(stepState(written));
  }
  /** @type {Record<string,string>} */
  const states={};
  for(const profile of profiles) {
   try {
    const written=await manage(connection,`/api/env${query(profile)}`,{method:'PUT',body:{key:name,value}});
    states[profile]=written.response.ok&&written.result?.ok===true?'written':stepState(written);
   } catch { states[profile]='unreachable'; }
  }
  return {state:'written',was:row.set,profiles:states};
 } catch { return none('unreachable'); }
}
// A key removed from the space and each profile; a 404 is a profile that held none (or that the Engine has not made).
/** @param {any} connection @param {{space:string,profiles:string[],name:string}} key */
export async function removeToolKey(connection,{space,profiles,name}) {
 const none=state=>({state,profiles:null});
 if(!targets(space,profiles)||typeof name!=='string'||!envName.test(name)) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 const remove=async profile=>{
  try {
   const removed=await manage(connection,`/api/env${query(profile)}`,{method:'DELETE',body:{key:name}});
   if(removed.response.status===404) return 'nothing';
   return removed.response.ok&&removed.result?.ok===true?'removed':stepState(removed);
  } catch { return 'unreachable'; }
 };
 try {
  const table=await toolKeyTable(connection,space);
  if(table.state!=='found'||!table.rows) return none(spaceState(table.state));
  if(!table.rows.some(found=>found.name===name)) return none('unknownKey');
  const fromSpace=await remove(space);
  if(fromSpace!=='removed'&&fromSpace!=='nothing') return none(fromSpace);
  /** @type {Record<string,string>} */
  const states={};
  for(const profile of profiles) states[profile]=await remove(profile);
  return {state:fromSpace==='removed'||Object.values(states).includes('removed')?'removed':'nothing',profiles:states};
 } catch { return none('unreachable'); }
}
