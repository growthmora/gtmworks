import { createClient } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { supabaseConfig } from '@/lib/supabase-config';
import { markOpen, startOpen } from '@/lib/chat-open-timing';
import { mustRead } from '@/lib/read-failed';
import { isNewFor, orderAgents } from '@/lib/sidebar.mjs';
import { madeColumns, madeOf } from '@/lib/agent-made';
import { isRoleId, newAgentStart, readyRoleLooks, readyRoleNames, readyRoles, type ReadyRole } from '@/lib/ready-roles';
import { emptyChatFacts, type EmptyChatFacts } from '@/lib/empty-chat.mjs';
import { agentDetails } from '@/app/agent-details-server';
import type { AgentDetailsView } from '@/app/agent-details-drawn';
import type { DetailsAgent } from '@/app/agent-details';
import type { EmptyChat } from '@/app/agent-empty-chat';
import { companyHasModel } from '@/lib/provider-keys.mjs';
import { pickTab, type DetailsTab } from '@/lib/agent-details.mjs';
import { openOnVisit, openingMayApply } from '@/lib/lead-opening.mjs';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { pageReadAt } from '@/lib/settings-sections.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import type { PageParams, ScreenInPieces } from '@/lib/screen-read';
import { screenReader } from '@/lib/screen-reader';

// One of the Company's Agents as this screen reads it, the details' `made` columns included.
type AgentRow={id:string,connection_id:string,name:string,is_default:boolean,created_at?:string|null,requested_by?:string|null,requester_opened_at?:string|null,requester?:unknown};
export type NewChatScreen={
 company:string,team:boolean,
 /** The Agent the chat opens with; null in a Company with none. `lead`: the main one's id. `isNew`: Lead made it at this reader's
  * request, and they open it for the first time (#13). */
 agent:DetailsAgent|null,lead:string|null,isNew:boolean,
 tab:DetailsTab,
 /** What its empty chat shows this reader (#170), and the Owners to ask for an Agent (#17), null when none is to be asked. */
 empty:EmptyChat,askOf:string[]|null,
 /** Every Agent the picker offers (#171), each with its own empty chat; none where the picker is not shown. */
 agents:{agent:DetailsAgent,empty:EmptyChat}[],
 /** What the reader's Role lets them do: write here, and what an Administrator alone does. */
 writer:boolean,owner:boolean,
 /** The Agent's project the chat is for (#1497), by the Engine's own id, checked again on the send. */
 project:string|null,
 /** Lead's chat opened to ask for an Agent (#13), and the ready-made gallery over it (#14). `back`: closing it goes back to the new
  * chat it was opened from (#3238). */
 newAgent:boolean,back:boolean,
 gallery:{company:string,person:string,roles:ReadyRole[],picked:string|null,back:boolean,query:string|null,category:string|null}|null,
 /** The ready-made roles a new chat's "@" can name (#3238), for who may add one. */
 roles:ReturnType<typeof readyRoleNames>|null,
 /** Where first run landed, with the invitations it sent. */
 first:'alone'|'team'|null,invites:number,
 /** When this was read: what the Engine alone can say is read by the browser after it. */
 readAt:number,
};
/** The Agent's details, still on their way: the page draws the chat without waiting for them (decision 0042). */
type NewChatParts={details:Promise<AgentDetailsView>|null};

/** All that a new chat is drawn from (#5784), with the values of its address: `agent` is what follows /chat, and nothing for the
 * main Agent. Opening an Agent: its empty Conversation (design-reference: emptyChatHTML). The first message starts the Conversation and
 * the page moves to it. "New agent" opens it as ?new=agent (#13): for
 * the Owner, Lead's chat ready to type, with a hint line; no form. ?new=ready opens the ready-made gallery over it (#14).
 * Only the Owner adds an Agent (decision 0074, point 8): any other Member at either address gets Lead's ordinary chat,
 * with no hint line and no gallery (#1012). The server decides it, as the database decides who may write.
 * It is read from the database alone (ADR 0030, #4909): what the Engine says (a provider's limit, no model at all, the roles
 * already asked for) is read by the browser after it (new-chat.tsx). Only
 * an Owner's visit that Lead's opening may still take (#434) asks the Engine first. `opened`: told the Company once the reader may read it, for the page's log line. */
export async function newChatScreen({slug,agent:parts,asked:{new:mode,tab,first,invites,project,role:pickedRole,back,say,q:askedQuery,cat:askedCategory}}:{slug:string,agent?:string[],asked:PageParams},opened?:(company:string)=>void):Promise<ScreenInPieces<NewChatScreen,NewChatParts>> {
 const timing=startOpen();
 const db=await supabase(); const {reader,ends}=await screenReader(slug,`/c/${slug}/chat${parts?.length?`/${parts.join('/')}`:''}`);
 if(ends) return ends;
 const {user,company,person,role}=reader;
 // A new Conversation in one of the opened Agent's projects (#1497): the Engine's own id, checked again on the send.
 const inProject=parts&&typeof project==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(project)?project:null;
 if(parts&&(parts.length!==1||!isUuid(parts[0]))) return {kind:'missing'};
 const agents=mustRead(await db.from('hermes_agents').select(`id,connection_id,name,is_default,${madeColumns}`).eq('company_id',company.id).order('name'),'the Agents');
 markOpen('frame',timing);
 opened?.(company.id);
 const visible=orderAgents((agents||[]) as AgentRow[]);
 const agent=parts?visible.find(a=>a.id===parts[0]):visible.find(a=>a.is_default)||visible[0];
 if(parts&&!agent) return {kind:'missing'};
 // Any Member but a Viewer may write (#287); the database decides, as it does for every send.
 const writer=reader.canWrite;
 const owner=roleAtLeast(role,'owner');
 // Only the Owner opens Lead's chat for a new Agent and the gallery: no other Member asks for one (#1012).
 const newAgent=(mode==='agent'||mode==='ready')&&!!agent?.is_default&&writer&&owner;
 const alone=company.work_mode==='alone';
 // Which empty chat an Agent shows this reader (#170; lib/empty-chat.mjs reads it): the active Owners are read once, for
 // a Member told whom to ask for an Agent on a fresh Lead's chat, or reading the main Agent's empty chat, and a refused read fails the page.
 // The details are started beside it, since either may be drawn first.
 const main=!!agent?.is_default, fresh=main&&visible.length===1;
 const asks=!owner&&fresh;
 const factsRead=agent?emptyChatFacts(db,{company:company.id,agent:agent.id,me:user.id,main,fresh,alone,owner,asks}):Promise.resolve(null);
 const details=agent?agentDetails(db,{company:company.id,companyName:company.name,agent:agent.id,name:agent.name,slug,me:user.id,role,tab:pickTab(tab)}).finally(()=>markOpen('details',timing)):null;
 // Handed over unread: the chat is drawn without waiting for them (decision 0042); a page that moves on drops them.
 details?.catch(()=>{});
 // #434: on a Company with a model and no Conversation yet, the Owner opening Lead finds the first Conversation, which
 // Lead opened with its questions (lib/lead-opening.mjs). The database opens it once per Company; any later visit draws
 // the empty chat. Without a model the #422 notice shows instead, and the opening waits for one. The Owner's empty
 // Conversation from first run is opened the same way (app/c/[slug]/conversations/[id]/screen-read.ts). Until anyone writes,
 // a visit goes back to the opening, so one written by a link's prefetch (which reads this screen too) is still found.
 // A visit asking for a project is for a new Conversation there, so it never moves to the opening.
 // A visit that brings a learning command to write (#3707, lib/said-command.mjs) is for a new Conversation too.
 // The database says first whether the opening can still apply (#4909): a Company past its first Conversation asks the
 // Engine for no model here, so its page never waits on it.
 if(agent&&owner&&main&&!mode&&!inProject&&!say) {
  const opening=await openingMayApply(db,{company:company.id,person:user.id})?await openOnVisit(createClient(supabaseConfig.url,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}}),
   {model:companyHasModel(db,{company:company.id}).catch(()=>null),company:company.id,person:user.id,owner:person?.name||'',lead:agent.name,companyName:company.name}):null;
  markOpen('opening',timing);
  // The reads already on their way are not awaited once the page moves.
  if(opening) { factsRead.catch(()=>{}); return {kind:'go',to:`/c/${slug}/conversations/${opening}${first?`?first=${encodeURIComponent(String(first))}${invites?`&invites=${encodeURIComponent(String(invites))}`:''}`:''}`}; }
 }
 const facts=await factsRead;
 // Removed since the Agents were listed above (#5232): what the next visit draws, not a page that failed.
 if(facts?.state==='gone') return {kind:'missing'};
 const askOf=asks?facts?.owners??[]:null;
 const emptyOf=(own:Exclude<EmptyChatFacts,{state:'gone'}>,row:AgentRow):EmptyChat=>own.state==='known'?{state:'known',example:null}
  :own.state==='fresh'?{state:'fresh'}
  :own.state==='main'?{state:'main',reader:own.reader,owners:own.owners}
  :{state:'new',works:own.works,...newAgentStart(),made:madeOf(row,user.id)};
 const shown=(row:AgentRow):DetailsAgent=>({id:row.id,connection_id:row.connection_id,name:row.name,main:row.is_default,made:madeOf(row,user.id)});
 const empty:EmptyChat=!agent||!facts?{state:'known',example:null}:emptyOf(facts,agent);
 // The picker offers every Agent this reader sees (#171; design-reference: visibleAgents), so an Agent's empty chat can
 // become any of theirs with no navigation: each one's state is read beside the opened Agent's and handed to the client,
 // and its details when it is picked (#769). Only an Agent this reader already writes to shows the picker, so the others are read only then.
 const picker=empty.state==='known'?(await Promise.all(visible.map(async row=>{
  if(row.id===agent?.id) return {agent:shown(row),empty};
  const own=await emptyChatFacts(db,{company:company.id,agent:row.id,me:user.id,main:!!row.is_default,fresh:false,alone,owner,asks:false});
  return own.state==='gone'?null:{agent:shown(row),empty:emptyOf(own,row)};
 }))).filter(choice=>choice!==null):[];
 // The search box opens the gallery on one role (?role=, #3075). A card a new chat's "@" named (`back=chat`, #3238)
 // closes back to that chat, whose box still holds its words.
 const ready=mode==='ready'&&newAgent;
 const query=typeof askedQuery==='string'?askedQuery.slice(0,200):null;
 const category=askedCategory==='ads'||askedCategory==='content'||askedCategory==='numbers'||askedCategory==='code'?askedCategory:null;
 const gallery=ready?{company:company.name,person:user.id,roles:readyRoles(alone,await readyRoleLooks(db,company.id)),picked:isRoleId(pickedRole)?pickedRole:null,back:back==='chat',query,category}:null;
 markOpen('reads',timing);
 return {kind:'screen',person:user.id,data:{company:company.id,team:company.work_mode==='team',agent:agent?shown(agent):null,lead:visible.find(row=>row.is_default)?.id??null,isNew:!!agent&&isNewFor(agent,user.id),
  tab:pickTab(tab),empty,askOf,agents:picker,writer,owner,project:inProject,newAgent,back:back==='chat',gallery,
  roles:!inProject&&owner&&writer&&agent?.is_default?readyRoleNames():null,first:first==='alone'||first==='team'?first:null,invites:Number.parseInt(String(invites||'0'),10)||0,readAt:pageReadAt()},parts:{details}};
}
