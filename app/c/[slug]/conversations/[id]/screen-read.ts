import { createClient } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { supabaseConfig } from '@/lib/supabase-config';
import { companyOf, companyReader, removedHref } from '@/lib/company-reader';
import { mustRead, ReadFailed } from '@/lib/read-failed';
import { conversationColumns } from '@/lib/conversations';
import { conversationTitle } from '@/lib/conversation-title.mjs';
import { sessionFor } from '@/lib/conversation-list';
import { conversationFrame, type ConversationRecord } from '@/lib/conversation-frame';
import { madeColumns, madeOf } from '@/lib/agent-made';
import { agentDetails } from '@/app/agent-details-server';
import type { AgentDetailsView } from '@/app/agent-details-drawn';
import type { DetailsAgent } from '@/app/agent-details';
import { pickTab, type DetailsTab } from '@/lib/agent-details.mjs';
import { markOpen, startOpen } from '@/lib/chat-open-timing';
import { openOnVisit, openingMayApply } from '@/lib/lead-opening.mjs';
import { companyHasModel } from '@/lib/provider-keys.mjs';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { pageReadAt } from '@/lib/settings-sections.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { armableRetry, openTurn } from '@/lib/engine/handle.mjs';
import { referenceWords } from '@/lib/reference-text.mjs';
import { firstMessagesOf, type FirstMessages } from '@/lib/conversation-messages/first';
import { conversationReadGate } from '@/lib/conversation-access';
import type { PageParams, ScreenInPieces } from '@/lib/screen-read';

export type ConversationScreen={
 company:string,team:boolean,
 /** What the chat is drawn from before its messages are read (lib/conversation-frame). */
 frame:ConversationRecord,
 /** Its Agent, while it is still attached to the Company. */
 agent:DetailsAgent|null,
 tab:DetailsTab,
 title:string,titled:boolean,unnamed:boolean,archived:boolean,
 /** What the reader may do: write and act in it (`writer`, `acts`), and pick its model (`chooses`, null when they may not). `mine`:
  * they are the person it belongs to. `owner`: they are an Administrator. */
 mine:boolean,acts:boolean,writer:boolean,owner:boolean,chooses:'now'|'later'|null,
 personName:string,
 /** Where first run landed, with the invitations it sent. */
 first:'alone'|'team'|null,invites:number,
 /** When this was read, where the browser then reads whether the Company has a model at all, and the box says when it has none
  * (#4942); null where it has one. */
 modelReadAt:number|null,
 /** A Turn of it runs now, and when a limit's wait for the person's press ends (#2520). */
 open:boolean,limited:string|null,
};
/** What is still on its way: the page draws the chat without waiting for either (decision 0042). `messages`: the newest ones, read
 * beside the page a person opens (#3028); null where the browser reads them itself, the route's answer among them. */
type ConversationParts={details:Promise<AgentDetailsView>|null,messages:Promise<FirstMessages>|null};

/** All that a Conversation is drawn from, with the values of its address (#5784). A Conversation's owner or an Administrator of its
 * Company reads it (#3902); everyone else, in this Company or another, gets "not found". Its owner or a Company Administrator
 * writes and acts in it (#3903). `withMessages`: read its newest messages too, for a page drawn whole.
 * `opened`: told the Company once the reader may read it, for the page's log line. */
export async function conversationScreen({slug,id,asked:{tab,first,invites}}:{slug:string,id:string,asked:PageParams},{withMessages=false,opened}:{withMessages?:boolean,opened?:(company:string)=>void}={}):Promise<ScreenInPieces<ConversationScreen,ConversationParts>> {
 const timing=startOpen();
 const db=await supabase();
 // The person's own Companies and the Conversation are read beside the sign-in check (RLS reads nothing without one),
 // and the Conversation is then held to the Company in the address.
 const [reader,foundRead]=await Promise.all([companyOf(slug),
  isUuid(id)?db.from('conversations').select(`${conversationColumns},company_id,lead_opening,person_id,created_at`).eq('id',id).maybeSingle():{data:null,error:null}]);
 if(!reader) return {kind:'go',to:`/sign-in?next=${encodeURIComponent(`/c/${slug}/conversations/${id}`)}`};
 const {user,company}=reader;
 if(reader.removed) return {kind:'go',to:removedHref(reader.removed)};
 if(!company||!isUuid(id)) return {kind:'missing'};
 const found=mustRead(foundRead,'the Conversation');
 const conversation=found?.company_id===company.id?found:null;
 if(!conversation) return {kind:'missing'};
 const gate=await conversationReadGate(db,{company:company.id,person:user.id,owner:conversation.person_id});
 if(gate==='failed') throw new ReadFailed('who may read the Conversation');
 if(gate!=='allowed') return {kind:'missing'};
 const mine=conversation.person_id===user.id;
 // The newest messages go out beside the frame's reads (#3028); the transcript waits for them behind its own placeholder, so
 // the frame never does.
 const messages=withMessages?firstMessagesOf(db,company.id,conversation,user.id):null;
 markOpen('frame',timing);
 opened?.(company.id);
 // The reader's name and Role go out now, beside the screen's own reads (the Company's layout reads the same, lib/company-reader).
 const readerRead=companyReader(slug);
 // The Agent's details beside the chat, while it is still attached to the company, and the reader's role. The details'
 // reads go out now with them, not after the frame's reads (decision 0042): they are the longest, and the page
 // has loaded only once they are drawn.
 const agentRead=conversation.agent_id?db.from('hermes_agents').select(`id,connection_id,name,is_default,${madeColumns}`).eq('id',conversation.agent_id).eq('company_id',company.id).maybeSingle():Promise.resolve({data:null,error:null});
 const details=conversation.agent_id?agentDetails(db,{company:company.id,companyName:company.name,agent:conversation.agent_id,name:Promise.resolve(agentRead).then(({data})=>data?.name??''),slug,me:user.id,role:readerRead.then(read=>read?.role||''),tab:pickTab(tab),conversation:conversation.id,own:mine}).finally(()=>markOpen('details',timing)):null;
 // Handed to the screen only while the Agent is attached; a detached Agent's details are read and dropped.
 details?.catch(()=>{});
 // The frame's reads go out together: each is one round trip, and on a busy machine a chain of them is what makes the
 // chat slow to open (decision 0042). The session's own title and archived mark (#881), from the lists' memory, else one
 // bounded read of its Agent's list.
 const [agentAnswer,roleRead,held]=await Promise.all([
  agentRead,
  // Any Member but a Viewer may write (#287); the database decides, as it does for every send.
  readerRead,
  sessionFor(db,company.id,conversation.agent_id,conversation.hermes_session_id??null).catch(()=>null),
 ]);
 // An Agent that could not be read is not one that left the Company.
 const agent=mustRead(agentAnswer,'the Agent');
 const role=roleRead?.role||'', personName=roleRead?.person?.name||'', owner=roleAtLeast(role,'owner'), acts=mine||owner;
 markOpen('reads',timing);
 // #434, #882: the Owner's empty Conversation with the main Agent (first run makes one) is where it opens the Company's
 // first Conversation, once the Company has a model (lib/lead-opening.mjs). The opening is no message: the row is marked,
 // and the transcript draws it. Only a Conversation with no session yet asks, so every other
 // open costs nothing more. The database says first whether the opening can still apply (#4942, as a new chat does since
 // #4909): a Company past its first Conversation asks the Engine for no model here, so its page never waits on it.
 // Without a model the box says so above it, as a new chat's does (#422), and first run is not told that all is set: the
 // browser reads it once the page is drawn (ADR 0030). A Conversation opened now has its model.
 let asksModel=false;
 if(mine&&!conversation.hermes_session_id&&!conversation.lead_opening&&agent?.is_default&&owner) {
  const opening=await openingMayApply(db,{company:company.id,person:user.id})?await openOnVisit(createClient(supabaseConfig.url,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}}),
   {model:companyHasModel(db,{company:company.id}).catch(()=>null),company:company.id,person:user.id,conversation:id,owner:personName,lead:agent.name,companyName:company.name}):null;
  asksModel=!opening;
 }
 // The title and the archived mark are the session's own (#881), as the lists' last read of
 // the Engine holds them; a session it holds nothing of yet is named by its Agent and is not archived, as the lists draw
 // it (#1098: gtmworks keeps no mark of its own), until the sidebar's poll reads its title (`unnamed`, #1228).
 const title=held?.title||(held?.preview&&referenceWords(held.preview))||conversationTitle({agent:conversation.agent_name});
 // `open` (#876) says the socket this process holds follows a Turn of it (#1473), which the chat follows live from the start.
 const limited=armableRetry(conversation.id);
 return {kind:'screen',person:user.id,data:{company:company.id,team:company.work_mode==='team',frame:conversationFrame(conversation),
  agent:agent?{id:agent.id,connection_id:agent.connection_id,name:agent.name,main:agent.is_default,made:madeOf(agent,user.id)}:null,
  tab:pickTab(tab),title,titled:!!held?.title,unnamed:!held?.title&&!held?.preview,archived:held?.archived??false,
  mine,acts,writer:!!roleRead?.canWrite&&acts,owner,chooses:mine&&roleAtLeast(role,'manager')?conversation.hermes_session_id?'now':'later':null,
  personName,first:first==='alone'||first==='team'?first:null,invites:Number.parseInt(String(invites||'0'),10)||0,modelReadAt:asksModel?pageReadAt():null,
  open:!!openTurn(conversation.id),limited:limited===null?null:new Date(limited).toISOString()},parts:{details:agent?details:null,messages}};
}
