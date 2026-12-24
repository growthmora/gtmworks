import 'server-only';
import { cache } from 'react';
import { supabase } from './supabase';
import { readAgentTools, readCompanyApps, readCompaniesUsage, testAgentTool, testCompanyApp, type AgentTool, type AgentsUsage } from './company-apps.mjs';
import { appsUnreadLine } from './diagnostics.mjs';
import { seenAgents } from './engine/handle.mjs';
import { engineOf } from './company-engine.mjs';
import { appSearchWords, presetOf } from './app-catalogue.mjs';
import { serverOf } from './company-servers.mjs';
import en from './messages/apps.en.json';
import type { AppItem } from '@/app/settings-apps-client';
import type { AgentToolItem } from '@/app/connected-tools';
import { compareNames } from './arabic-search.mjs';

type Text=Record<string,string>;
const catalogues:Text[]=[en];

// A Company's apps as Settings, Apps and the Connect apps sheet draw them (#30, #201): each with its state read now from
// the Company's own profile in the Engine (lib/company-apps.mjs), in the reader's words; search reads an app's
// words. null when the Engine or the database cannot be read; it never rejects. Settings, Apps and the sheet ask
// for it through GET /api/company-apps, so no page waits on the Engine (#898, ADR 0030); an app that is on reads
// `checking` until its own test (companyAppTest) answers, so the list never waits on a test.
export const companyAppItems=cache(async(company:string):Promise<AppItem[]|null>=>{
 try {
  const db=await supabase();
  const [apps,owner]=await Promise.all([readCompanyApps(db,{company,test:false,kept:true}),db.rpc('is_company_owner',{c:company}).then(({data,error})=>!error&&data===true)]);
  if(!apps) return null;
  const text:Text=en;
  return apps.map(entry=>{
   // A command server the Owner added (#459) reads as one that runs in the work sandbox; one added under a preset's name
   // (Open Design) keeps the preset's words.
   const style=entry.source==='custom'&&!(entry.auth==='command'&&presetOf(entry.key))?entry.auth==='command'?'command':'custom':entry.key;
   const name=entry.source==='own'&&!entry.preset?text.ownName:entry.name;
   const use=text[`use.${style}`], can=text[`can.${style}`]??text['can.app'];
   // A command server's command, arguments and key names (#459, #1021) reach the Owner's browser only: an argument or a
   // name can hold what the Owner would not show every Member, as a token never is. So can a server's address, whose path
   // or query is a key to some: a Member who is not an Owner is told the server alone.
   const shown=owner?entry:{...entry,command:undefined,args:undefined,keys:undefined,files:undefined,agents:entry.agents.map(({keys:_keys,files:_files,...agent})=>({...agent,...(agent.url?{url:serverOf(agent.url)}:{})}))};
   return {...shown,name,use,can,
    words:appSearchWords({name,style,category:entry.category},catalogues)};
  });
 } catch { return null; }
});

// One of the Company's apps tested on its own (#898): its state and each Agent's; null when it cannot be tested.
export const companyAppTest=cache(async(company:string,app:string)=>{
 try { return await testCompanyApp(await supabase(),{company,app}); } catch { return null; }
});


// One Agent's connected tools now, each with what it is for in the reader's words, for its details (#204); null when
// they cannot be read.
// The last good list of each Agent's tools, kept in this web process for a minute (#770, ADR 0030): a read that fails
// meanwhile answers it, so a slow moment never reads as "can't be read". Nothing is kept in a table (ADR 0017).
const lastTools=new Map<string,{tools:AgentTool[],at:number}>();
const toolsKeptFor=60000;
// One Agent's connected tools, each with what it is for in the reader's words, for its details (#204): the catalogue
// and the profile's settings only, so the list shows at once; each connected app reads `checking` until its own test
// (agentToolTest) answers (#770). null when they cannot be read and none was read in the last minute; a failed read is
// logged once with its cause (docs/production-logs.md: apps_unread).
export const agentToolItems=cache(async(company:string,agent:string):Promise<AgentToolItem[]|null>=>{
 const key=`${company}:${agent}`; let why='failed';
 try {
  const tools=await readAgentTools(await supabase(),{company,agent,test:false,kept:true,cause:cause=>{ why=cause; }});
  if(tools) lastTools.set(key,{tools,at:Date.now()});
  else console.log(appsUnreadLine({company,agent,cause:why}));
  // Only a read the Engine failed answers from the last good list: an Agent the reader does not see (or whose profile is
  // gone) reads nothing, so the list one reader kept never reaches another who may not see that Agent.
  const engineFailed=!tools&&why!=='noProfile'&&why!=='database';
  const shown=tools??(engineFailed?(()=>{ const kept=lastTools.get(key); return kept&&Date.now()-kept.at<toolsKeptFor?kept.tools:null; })():null);
  const text:Text=en;
  return shown&&shown.map(tool=>({...tool,use:text[`use.${tool.key}`]??text['use.custom']}));
 } catch { console.log(appsUnreadLine({company,agent,cause:'failed'})); return null; }
});
// One connected app of an Agent tested on its own (#770); null when it cannot be tested.
export const agentToolTest=cache(async(company:string,agent:string,app:string)=>{
 try { return await testAgentTool(await supabase(),{company,agent,app}); } catch { return null; }
});

// The token use and cost of every Company this person manages (Owner or Manager) over the last `days` (#347, #32,
// #3369), each Agent's Hermes profile's own with its per-day and per-model rows, for the usage screens: one row per
// profile, by Company name, with its slug for the Agent's own chat. A Company whose Engine or database does not answer
// has no rows; a profile Hermes does not answer for has unknown usage (nulls).
export type UsageRow=AgentsUsage&{company_id:string,company_name:string,company_slug:string};
type Managed={company_id:string,companies:{name:string,slug:string}|null};
const managedCompanies=cache(async(person:string):Promise<Managed[]|null>=>{
 const {data,error}=await (await supabase()).from('members').select('company_id,companies(name,slug)').eq('person_id',person).in('role',['owner','manager']).is('removed_at',null);
 return error?null:((data||[]) as unknown as Managed[]).sort((a,b)=>compareNames(a.companies?.name,b.companies?.name));
});
export const managedUsage=cache(async(person:string,days:number):Promise<UsageRow[]>=>{
 const db=await supabase();
 const managed=await managedCompanies(person)??[];
 // One read for every Company, its profiles a few calls at a time across them all (#899).
 const reads=await readCompaniesUsage(db,{companies:managed.map(({company_id})=>company_id),days});
 return managed.flatMap(({company_id,companies},at)=>(reads[at]||[]).map(entry=>({...entry,company_id,company_name:companies?.name||'',company_slug:companies?.slug||''})));
});
// What the reader's usage is read of, for the key its last good read is kept under (lib/settings-part-kept.mjs): every
// Company they manage, its Engine, and each Agent they see there with the name its row shows. Null when any is unknown.
export async function usageView(person:string):Promise<{agent:string,profile:string}[]|null> {
 const db=await supabase();
 const managed=await managedCompanies(person); if(!managed) return null;
 const views=await Promise.all(managed.map(async({company_id,companies})=>{
  const [seen,record]=await Promise.all([seenAgents(db,company_id),engineOf(company_id)]);
  return seen?[{agent:[company_id,companies?.slug,companies?.name,record?.address].join(' '),profile:''},...seen.map(row=>({agent:`${row.agent} ${row.name}`,profile:row.profile}))]:null;
 }));
 return views.some(view=>view===null)?null:views.flatMap(view=>view!);
}
