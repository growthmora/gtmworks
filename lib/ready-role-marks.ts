import 'server-only';
import type { supabase } from './supabase';
import { companyEngine, seenAgents } from './engine/handle.mjs';
import { listedSessions } from './conversation-list';
import { madeIn } from './made-agents.mjs';
import { askedRole } from './ready-roles';
import type { RoleId } from './role-templates.mjs';

type Database=Awaited<ReturnType<typeof supabase>>;

// What the gallery says of a role it already asked Lead for (#2983, decision 0192), read from what the Engine holds and
// nothing gtmworks stores for it:
//   asked: one of the reader's own Conversations with Lead opens with the role's ask (lib/ready-roles.ts askedRole), as the
//     Engine previews that session's first message; its card opens that Conversation instead of asking again.
//   made: Lead's make-Agent tool answered in that Conversation's session with a profile that is one of the Company's
//     Agents now; its card opens that Agent.
// The Conversations read are the reader's own, as the database gives them (row-level security): another Owner's ask is
// not theirs to open. The newest ask of each role is the one read. A read that fails marks nothing, and the browser's own
// memory of a press (app/ready-made-asks.ts) still keeps a second press from asking again.
export type RoleMark={state:'asked',conversation:string}|{state:'made',conversation:string,agent:string,name:string};
export type RoleMarks=Partial<Record<RoleId,RoleMark>>;

// shortcut: the reader's 200 newest Conversations with Lead are read; an ask older than those is not marked. Upgrade if a
// person keeps that many Conversations with Lead after asking for a role.
const newest=200;

export async function readyRoleMarks(db:Database,{company,lead}:{company:string,lead:string}):Promise<RoleMarks> {
 try {
  const {data,error}=await db.from('conversations').select('id,hermes_session_id').eq('company_id',company).eq('agent_id',lead)
   .not('hermes_session_id','is',null).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(newest);
  if(error||!data?.length) return {};
  const rows=data as {id:string,hermes_session_id:string}[];
  const listed=await listedSessions(db,company,lead,rows.map(row=>row.hermes_session_id));
  if(!listed) return {};
  const asks=new Map<RoleId,{id:string,hermes_session_id:string}>();
  for(const row of rows) {
   const role=askedRole(listed.get(row.hermes_session_id)?.preview??'');
   if(role&&!asks.has(role)) asks.set(role,row);
  }
  if(!asks.size) return {};
  const [seen,engine]=await Promise.all([seenAgents(db,company),companyEngine(company).catch(()=>null)]);
  const leadProfile=seen?.find(row=>row.agent===lead)?.profile;
  const on=leadProfile?engine?.on(leadProfile):null;
  const agents=new Map((seen??[]).filter(row=>!row.main&&typeof row.profile==='string').map(row=>[row.profile as string,row]));
  const marks:RoleMarks={};
  await Promise.all([...asks].map(async([role,row])=>{
   const made=on?await madeIn(on,row.hermes_session_id).catch(()=>new Set<string>()):new Set<string>();
   const agent=[...made].map(profile=>agents.get(profile)).find(Boolean);
   marks[role]=agent?{state:'made',conversation:row.id,agent:agent.agent,name:agent.name}:{state:'asked',conversation:row.id};
  }));
  return marks;
 } catch { return {}; }
}
