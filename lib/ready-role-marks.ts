import 'server-only';
import type { supabase } from './supabase';
import type { SessionMessage } from './engine.mjs';
import { companyEngine, openTurn, seenAgents } from './engine/handle.mjs';
import { rateLimits } from './engine/turns/retry.mjs';
import { failedSurface } from './stopped-turn';
import { listedSessions } from './conversation-list';
import { madeIn } from './made-agents.mjs';
import { askedRole } from './ready-roles';
import { engineNote } from './engine-notes.mjs';
import { queuedRow } from './queued-rows.mjs';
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
//   failed: the newest ask that made no Agent ended on the Engine's failed-turn boundary (a provider's limit, the Engine's
//     restart, a stop before any step), nothing came after it, and this process runs no Turn of it now (#3193): no Agent
//     is coming from it. Its card says the ask did not finish, with the provider's limit and its reset when the Engine
//     named them, and asks again in that same Conversation, the Engine's own Regenerate of the ask's row, so no second
//     Conversation asks for the role (decision 0192). `at` is when the Engine ended it (epoch ms), so a press this browser
//     made since then counts over it.
// An ask whose Agent the Engine holds but the Company's list does not have yet is still being added, so it stays asked.
// The Conversations read are the reader's own, as the database gives them (row-level security): another Owner's ask is
// not theirs to open. Every ask of a role is read for an Agent made from it, and the newest ask that made no Agent the
// Company removed is the one an asked card opens. A read that fails marks nothing, and the browser's own memory of a
// press still keeps a second press from asking again.
export type RoleMark={state:'asked',conversation:string}|{state:'made',conversation:string,agent:string,name:string}
 |{state:'removed',conversations:string[]}
 |{state:'failed',conversation:string,row:number|null,at:number,cause?:'rateLimit',resetsAt?:number};
export type RoleMarks=Partial<Record<RoleId,RoleMark>>;

// shortcut: the reader's 200 newest Conversations with Lead are read; an ask older than those is not marked. Upgrade if a
// person keeps that many Conversations with Lead after asking for a role.
const newest=200;
// shortcut: each ask's session is read for the make answer back 20 pages (1,000 messages); an answer further back than that
// is not found and the role stays asked. Upgrade with the plugin's own record of the session an Agent was made in.
const pages=20;

export async function readyRoleMarks(db:Database,{company,lead,person}:{company:string,lead:string,person?:string}):Promise<RoleMarks> {
 try {
  let query=db.from('conversations').select('id,hermes_session_id').eq('company_id',company).eq('agent_id',lead);
  if(person) query=query.eq('person_id',person);
  const {data,error}=await query.not('hermes_session_id','is',null).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(newest);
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
   if(!open) { marks[role]={state:'removed',conversations:reads.map(({row})=>row.id)}; return; }
   const failed=on&&!open.made?.size?await failedAsk(on,role,open.row).catch(()=>null):null;
   marks[role]=failed??{state:'asked',conversation:open.row.id};
  }));
  return marks;
 } catch { return {}; }
}

// The ask's Conversation as its session ends (#3193): failed when its newest message is the Engine's failed-turn boundary
// closing the role's own ask, the person's last message, and this process has no Turn of it open (a retry waiting for the
// limit's reset is one); null otherwise, or when the session cannot be read. Any failed-turn boundary counts, whether it
// names an error (lib/stopped-turn.ts isFailedRow) or not: a turn the Engine's restart lost, or one stopped before any
// step, is closed with the same boundary and made no Agent either.
async function failedAsk(on:{sessions:{messages:(session:string)=>Promise<{state:string,messages:SessionMessage[]|null,prefix:SessionMessage[]}>}},role:RoleId,{id,hermes_session_id}:{id:string,hermes_session_id:string}):Promise<RoleMark|null> {
 if(openTurn(id)) return null;
 const read=await on.sessions.messages(hermes_session_id);
 if(read.state!=='found'||!read.messages) return null;
 const messages=[...read.prefix,...read.messages];
 const last=messages.at(-1);
 if(last?.role!=='assistant'||last.display_kind!=='failed_turn') return null;
 const asked=messages.findLast(message=>message.role==='user'&&message.display_kind!=='hidden'&&!engineNote(message)&&!queuedRow(message));
 if(typeof asked?.content!=='string'||askedRole(asked.content)!==role) return null;
 const row=typeof asked.id==='number'&&Number.isSafeInteger(asked.id)&&asked.id>0?asked.id:null;
 const ended=Number(last.timestamp);
 const surface=failedSurface(last);
 const resets=Number(surface.resets_at);
 const limit=typeof surface.code==='string'&&rateLimits.has(surface.code)?{cause:'rateLimit' as const,...(Number.isFinite(resets)&&resets>0?{resetsAt:Math.round(resets*1000)}:{})}:{};
 return {state:'failed',conversation:id,row,at:Number.isFinite(ended)&&ended>0?Math.round(ended*1000):0,...limit};
}
