import { headers } from 'next/headers';
import { supabase } from '@/lib/supabase';
import { mustRead, ReadFailed } from '@/lib/read-failed';
import type { ScreenRead } from '@/lib/screen-read';
import { screenReader } from '@/lib/screen-reader';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { pageReadAt } from '@/lib/settings-sections.mjs';
import { agentPageAddress, agentPageHref, type AgentPageTab } from '@/lib/agent-page.mjs';
import { isNewFor, orderAgents } from '@/lib/sidebar.mjs';
import { madeColumns, madeOf, type Made } from '@/lib/agent-made';
import { agentFaceStates, type AgentFaceState } from '@/lib/agent-face-states';
import { renderOf } from '@/lib/open-turns-read.mjs';
import { agentDetailsRead, type AgentDetailsRead } from '@/lib/agent-details-read';
import { lastChatWith } from '@/lib/last-chat';

type Row={id:string,name:string,is_default:boolean,created_at:string|null,requested_by:string|null,requester_opened_at:string|null,requester:unknown};
type Agent={id:string,name:string,is_default:boolean};

// The Agents the reader works with, the main one first, and each one's state for them. Row-level security gives a Viewer
// only the Agents they work with (public.can_see_agent), so an Agent they do not see has no page.
async function agentsSeen(company:string) {
 const db=await supabase();
 const [rows,faces]=await Promise.all([
  db.from('hermes_agents').select(`id,name,is_default,${madeColumns}`).eq('company_id',company).order('name').then(read=>mustRead(read,'the Agents')),
  headers().then(given=>agentFaceStates(db,company,undefined,renderOf(given))),
 ]);
 return {db,agents:orderAgents((rows||[]) as Row[]) as Row[],stateOf:(agent:string)=>faces.of(agent).state};
}

export type AgentsScreen={
 company:string,role:string,agents:(Agent&{state:AgentFaceState})[],
 /** When these reads started: each part the Engine backs is set against it. */
 readAt:number,
};

/** All that the list of the Agents is drawn from. */
export async function agentsScreen({slug}:{slug:string}):Promise<ScreenRead<AgentsScreen>> {
 const readAt=pageReadAt();
 const {reader,ends}=await screenReader(slug,agentPageHref(slug));
 if(ends) return ends;
 const {user,company,role}=reader;
 const {agents,stateOf}=await agentsSeen(company.id);
 return {kind:'screen',person:user.id,data:{company:company.id,role,agents:agents.map(({id,name,is_default})=>({id,name,is_default,state:stateOf(id)})),readAt}};
}

export type AgentScreen={
 company:{id:string,name:string},role:string,personName:string,
 agent:Agent,state:AgentFaceState,
 /** Who asked for the Agent and when; null for one nobody asked for. */
 made:Made|null,isNew:boolean,
 tab:AgentPageTab,
 /** Settings' Advanced settings are asked for by a person who may open them. */
 advanced:boolean,
 /** What Activity shows of the database: its open Run and its week's lines; null on every other tab. */
 activity:Pick<AgentDetailsRead,'run'|'recent'>|null,
 /** The Log tab's lines and how many there are; null on every other tab. */
 log:AgentDetailsRead['log']|null,
 /** The reader's own last chat with the Agent, for a writer on Learning; null when there is none to offer. */
 lastChat:string|null,
 /** When these reads started, as the list's. */
 readAt:number,
};

/** All that one Agent's page is drawn from: `parts` is its address after /agents, the Agent and its tab. */
export async function agentScreen({slug,parts,view}:{slug:string,parts:string[],view?:string}):Promise<ScreenRead<AgentScreen>> {
 const readAt=pageReadAt();
 const address=agentPageAddress(parts);
 if(!address?.agent) return {kind:'missing'};
 const {tab}=address;
 const {reader,ends}=await screenReader(slug,agentPageHref(slug,address.agent,tab));
 if(ends) return ends;
 const {user,person,company,role}=reader;
 const {db,agents,stateOf}=await agentsSeen(company.id);
 const agent=agents.find(one=>one.id===address.agent);
 if(!agent) return {kind:'missing'};
 const {id,name,is_default}=agent;
 // What the browser reads of the Engine after the page is drawn (ADR 0030) is no part of it.
 const [details,lastChat]=await Promise.all([
  tab==='activity'||tab==='log'?agentDetailsRead(db,{company:company.id,agent:id,me:user.id}):null,
  // /refine reviews the chat it is sent in: the person's own last chat with this Agent, read with their session.
  tab==='learning'&&roleAtLeast(role,'contributor')?lastChatWith(db,{company:company.id,agent:id,person:user.id}):null,
 ]);
 // A log that could not be read is not an empty one (#776).
 if(details?.unread) throw new ReadFailed('the Agent\'s log');
 return {kind:'screen',person:user.id,data:{
  company:{id:company.id,name:company.name},role,personName:person?.name||user.email||'',
  agent:{id,name,is_default},state:stateOf(id),made:madeOf(agent,user.id),isNew:isNewFor(agent,user.id),
  tab,advanced:tab==='settings'&&view==='advanced'&&roleAtLeast(role,'owner'),
  activity:details&&tab==='activity'?{run:details.run,recent:details.recent}:null,log:details&&tab==='log'?details.log:null,lastChat,readAt,
 }};
}
