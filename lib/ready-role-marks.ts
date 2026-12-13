import 'server-only';
import type { supabase } from './supabase';
import { companyEngine, seenAgents } from './engine/handle.mjs';
import { listedSessions } from './conversation-list';
import { madeIn } from './made-agents.mjs';
import { askedRole } from './ready-roles';
import type { RoleId } from './role-templates.mjs';

type Database=Awaited<ReturnType<typeof supabase>>;

// What the gallery says of a role it already asked Lead for (#2983, vault decision 0192), read from what the Engine holds and
// nothing gtmworks stores for it:
//   asked: one of the reader's own Conversations with Lead opens with the role's ask (lib/ready-roles.ts askedRole), as the
//     Engine previews that session's first message; its card opens that Conversation instead of asking again.
//   made: Lead's make-Agent tool answered in one of those Conversations' sessions with a profile that is one of the
//     Company's Agents now; its card opens that Agent.
//   removed: every ask made an Agent that neither the Company's list nor the Engine holds any more, so the role can be
//     added again; the browser's memory of those asks (app/ready-made-asks.ts) no longer counts.
// An ask whose Agent the Engine holds but the Company's list does not have yet is still being added, so it stays asked.
// The Conversations read are the reader's own, as the database gives them (row-level security): another Owner's ask is
// not theirs to open. Every ask of a role is read for an Agent made from it, and the newest ask that made no Agent the
// Company removed is the one an asked card opens. A read that fails marks nothing, and the browser's own memory of a
// press still keeps a second press from asking again.
export type RoleMark={state:'asked',conversation:string}|{state:'made',conversation:string,agent:string,name:string}
 |{state:'removed',conversations:string[]};
export type RoleMarks=Partial<Record<RoleId,RoleMark>>;

// shortcut: the reader's 200 newest Conversations with Lead are read; an ask older than those is not marked. Upgrade if a
// person keeps that many Conversations with Lead after asking for a role.
const newest=200;
// shortcut: each ask's session is read for the make answer back 20 pages (1,000 messages); an answer further back than that
// is not found and the role stays asked. Upgrade with the plugin's own record of the session an Agent was made in.
const pages=20;

export async function readyRoleMarks(db:Database,{company,lead}:{company:string,lead:string}):Promise<RoleMarks> {
 try {
  const {data,error}=await db.from('conversations').select('id,hermes_session_id').eq('company_id',company).eq('agent_id',lead)
   .not('hermes_session_id','is',null).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(newest);
  if(error||!data?.length) return {};
  const rows=data as {id:string,hermes_session_id:string}[];
  const listed=await listedSessions(db,company,lead,rows.map(row=>row.hermes_session_id));
  if(!listed) return {};
  // Each role's asks, newest first.
  const asks=new Map<RoleId,{id:string,hermes_session_id:string}[]>();
  for(const row of rows) {
   const role=askedRole(listed.get(row.hermes_session_id)?.preview??'');
   if(role) asks.set(role,[...asks.get(role)??[],row]);
  }
  if(!asks.size) return {};
  const [seen,engine]=await Promise.all([seenAgents(db,company),companyEngine(company).catch(()=>null)]);
  const leadProfile=seen?.find(row=>row.agent===lead)?.profile;
  const on=leadProfile?engine?.on(leadProfile):null;
  const agents=new Map((seen??[]).filter(row=>!row.main&&typeof row.profile==='string').map(row=>[row.profile as string,row]));
  // The profiles the Engine holds: one the Company's list lacks is still being added (lib/made-agents.mjs adoptMadeAgents).
  // Unread, every made profile counts as held, so no ask is taken for removed.
  const held=await engine?.on('default')?.plugin.madeAgents().catch(()=>null);
  const inEngine=(profile:string)=>held?.state!=='found'||held.agents.some((row:{profile:string})=>row.profile===profile);
  const marks:RoleMarks={};
  await Promise.all([...asks].map(async([role,rows])=>{
   const reads=await Promise.all(rows.map(async row=>({row,made:on?await madeIn(on,row.hermes_session_id,{pages}).catch(()=>null):null})));
   for(const {row,made} of reads) {
    const agent=[...made??[]].map(profile=>agents.get(profile)).find(Boolean);
    if(agent) { marks[role]={state:'made',conversation:row.id,agent:agent.agent,name:agent.name}; return; }
   }
   // An ask is removed when every Agent its session made is gone from the Engine too; any other ask (none made yet, its
   // session unread, or its Agent still being added) is asked, the newest of them opened.
   const removed=(made:Set<string>|null)=>!!made&&made.size>0&&[...made].every(profile=>!inEngine(profile));
   const open=reads.find(({made})=>!removed(made));
   marks[role]=open?{state:'asked',conversation:open.row.id}:{state:'removed',conversations:reads.map(({row})=>row.id)};
  }));
  return marks;
 } catch { return {}; }
}
