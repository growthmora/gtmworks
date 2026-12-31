import { supabase } from '@/lib/supabase';
import type { ScreenInPieces } from '@/lib/screen-read';
import { screenReader } from '@/lib/screen-reader';
import { agentDetails } from '@/app/agent-details-server';
import type { AgentDetailsView } from '@/app/agent-details-drawn';
import { madeColumns, madeOf, type Made } from '@/lib/agent-made';
import { isNewFor } from '@/lib/sidebar.mjs';
import { teamChatPage, type TeamChatPage } from '@/lib/team-chat';
import { shelfResumes } from '@/lib/team-chat-shelf';
import { isUuid } from '@/lib/uuid.mjs';

export type TeamChatScreen={
 /** The Agent its address names. */
 id:string,
 company:{id:string,name:string},role:string,personName:string,
 /** The Agent's name; empty when no read gave it. */
 name:string,
 /** The Agent as its details name it; null when its row could not be read, and the chat is then drawn with no details. */
 agent:{id:string,connection_id:string,name:string,main:boolean,made:Made|null}|null,isNew:boolean,
 /** The chat's Agent and its newest messages; null when it could not be read, which the screen says in their place, with Try again. */
 chat:Pick<Extract<TeamChatPage,{state:'found'}>,'agent'|'record'|'writer'|'writing'|'more'|'nextOffset'>|null,
 /** What of the chat's shelf the reader may set going again. */
 resumes:ReturnType<typeof shelfResumes>,
};
/** What the Agent's details beside the chat show, still on their way; null with a null `agent`, whose chat has none. */
type TeamChatParts={details:Promise<AgentDetailsView>|null};

/** All that an Agent's Team chat is drawn from, with the values of its address. The Agent's details follow: the page draws the
 * chat beside them, never behind their reads (#4171). As opening the page always did, it makes the chat the first time. */
export async function teamChatScreen({slug,agent:id}:{slug:string,agent:string}):Promise<ScreenInPieces<TeamChatScreen,TeamChatParts>> {
 const [db,{reader,ends}]=await Promise.all([supabase(),screenReader(slug,`/c/${slug}/team/${id}`)]);
 if(ends) return ends;
 const {company,person,user,role}=reader;
 if(!isUuid(id)) return {kind:'missing'};
 const [read,{data:row}]=await Promise.all([teamChatPage(db,{company:company.id,agent:id}),db.from('hermes_agents').select(`id,connection_id,name,is_default,${madeColumns}`).eq('id',id).eq('company_id',company.id).maybeSingle()]);
 if(read.state==='missing') return {kind:'missing'};
 const chat=read.state==='found'?{agent:read.agent,record:read.record,writer:read.writer,writing:read.writing,more:read.more,nextOffset:read.nextOffset}:null;
 const name=('agent' in read?read.agent.name:null)??row?.name??'';
 const agent=row&&name?{id,connection_id:row.connection_id,name,main:row.is_default,made:madeOf(row,user.id)}:null;
 const details=agent?agentDetails(db,{company:company.id,companyName:company.name,agent:id,name:agent.name,slug,me:user.id,role}):null;
 // Handed over unread: a page that moves on drops them.
 details?.catch(()=>{});
 return {kind:'screen',person:user.id,data:{
  id,company:{id:company.id,name:company.name},role,personName:person?.name??'',name,agent,isNew:!!row&&isNewFor(row,user.id),chat,resumes:shelfResumes(role),
 },parts:{details}};
}
