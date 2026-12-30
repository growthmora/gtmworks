import '@/app/conversation.css';
import { notFound, redirect } from 'next/navigation';
import { after } from 'next/server';
import { headers } from 'next/headers';
import { carriesWholePage, renderKind } from '@/lib/diagnostics.mjs';
import { i18n } from '@/lib/i18n.mjs';
import { supabase } from '@/lib/supabase';
import { companyOf, companyReader, removedHref } from '@/lib/company-reader';
import { mustRead, ReadFailed } from '@/lib/read-failed';
import Page from '@/app/page-frame';
import ConversationView, { EngineLoaded } from './conversation';
import { OpenedHere } from '@/app/sidebar-live';
import { conversationColumns, faceOf } from '@/lib/conversations';
import { conversationTitle } from '@/lib/conversation-title.mjs';
import { sessionFor } from '@/lib/conversation-list';
import { conversationFrame } from '@/lib/conversation-frame';
import { madeColumns, madeOf } from '@/lib/agent-made';
import { agentDetails } from '@/app/agent-details-server';
import { pickTab } from '@/lib/agent-details.mjs';
import { logOpen, markOpen, startOpen } from '@/lib/chat-open-timing';
import { openOnVisit, openingMayApply } from '@/lib/lead-opening.mjs';
import { companyHasModel } from '@/lib/provider-keys.mjs';
import { pageReadAt } from '@/lib/settings-sections.mjs';
import { createClient } from '@supabase/supabase-js';
import { supabaseConfig } from '@/lib/supabase-config';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { armableRetry, openTurn } from '@/lib/engine/handle.mjs';
import { referenceWords } from '@/lib/reference-text.mjs';
import { firstMessagesOf } from '@/lib/conversation-messages/first';
import { FirstPreview } from '@/app/conversation/first-preview';
import { conversationReadGate } from '@/lib/conversation-access';

// A Conversation's owner or an Administrator of its Company reads it (#3902); everyone else, in this company or another,
// gets not found. Its owner or a Company Administrator writes and acts in it (#3903).
// ?tab=<key> opens the Agent's details on that tab.
export default async function ConversationPage({params,searchParams}:{params:Promise<{slug:string,id:string}>,searchParams:Promise<{tab?:string,first?:string,invites?:string}>}) {
 const timing=startOpen(); const {slug,id}=await params; const {tab,first:firstRun,invites}=await searchParams;
 const db=await supabase();
 // The person's own Companies and the Conversation are read beside the sign-in check (RLS reads nothing without one),
 // and the Conversation is then held to the Company in the address.
 const [{t},reader,foundRead]=await Promise.all([i18n(),companyOf(slug),
  isUuid(id)?db.from('conversations').select(`${conversationColumns},company_id,lead_opening,person_id,created_at`).eq('id',id).maybeSingle():{data:null,error:null}]);
 if(!reader) redirect(`/sign-in?next=${encodeURIComponent(`/c/${slug}/conversations/${id}`)}`);
 const {user,company}=reader;
 if(reader.removed) redirect(removedHref(reader.removed));
 if(!company||!isUuid(id)) notFound();
 const found=mustRead(foundRead,'the Conversation');
 const conversation=found?.company_id===company.id?found:null;
 if(!conversation) notFound();
 const gate=await conversationReadGate(db,{company:company.id,person:user.id,owner:conversation.person_id});
 if(gate==='failed') throw new ReadFailed('who may read the Conversation');
 if(gate!=='allowed') notFound();
 const own=conversation.person_id===user.id;
 // Whether it was a person's open, a prefetch or the page drawn again (#762).
 const asked=await headers(), address=`/c/${slug}/conversations/${id}`;
 const render=renderKind(asked,address);
 // A person's open, or the page read whole ahead of it, reads its newest messages now, beside the frame's reads (#3028), and draws them with the page; the
 // transcript waits for them behind its own placeholder, so the frame never does. A short prefetch or the page drawn again does
 // not ask the Engine: the transcript open already holds its messages, and reads them itself.
 const firstMessages=carriesWholePage(asked,address)?firstMessagesOf(db,company.id,conversation,user.id):undefined;
 markOpen('frame',timing);
 // The reader's name and Role go out now, beside the page's own reads (the Company's layout reads the same, lib/company-reader).
 const readerRead=companyReader(slug);
 // Each step's time, written once the response has gone (docs/production-logs.md: chat_opened).
 after(()=>logOpen(timing,company.id,id,render));
 // The Agent's details beside the chat, while it is still attached to the company, and the reader's role. The details'
 // reads go out now with them, not after the frame's reads (decision 0042): they are the page's longest, and the page
 // has loaded only once they are drawn.
 const agentRead=conversation.agent_id?db.from('hermes_agents').select(`id,connection_id,name,is_default,${madeColumns}`).eq('id',conversation.agent_id).eq('company_id',company.id).maybeSingle():Promise.resolve({data:null,error:null});
 const details=conversation.agent_id?agentDetails(db,{company:company.id,companyName:company.name,agent:conversation.agent_id,name:Promise.resolve(agentRead).then(({data})=>data?.name??''),slug,me:user.id,role:readerRead.then(read=>read?.role||''),tab,conversation:conversation.id,own}).finally(()=>markOpen('details',timing)):null;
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
 const person=roleRead?.person, role=roleRead?.role||'', writer=!!roleRead?.canWrite, canAct=own||roleAtLeast(role,'owner');
 markOpen('reads',timing);
 // #434, #882: the Owner's empty Conversation with the main Agent (first run makes one) is where it opens the Company's
 // first Conversation, once the Company has a model (lib/lead-opening.mjs). The opening is no message: the row is marked,
 // and the transcript draws it. Only a Conversation with no session yet asks, so every other
 // open costs nothing more. The database says first whether the opening can still apply (#4942, as a new chat does since
 // #4909): a Company past its first Conversation asks the Engine for no model here, so its page never waits on it.
 // Without a model the box says so above it, as a new chat's does (#422), and first run is not told that all is set: the
 // browser reads it once the page is drawn (ADR 0030). A Conversation opened now has its model.
 let modelReadAt:number|undefined;
 if(own&&!conversation.hermes_session_id&&!conversation.lead_opening&&agent?.is_default&&roleAtLeast(role,'owner')) {
  const opened=await openingMayApply(db,{company:company.id,person:user.id})?await openOnVisit(createClient(supabaseConfig.url,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}}),
   {model:companyHasModel(db,{company:company.id}).catch(()=>null),company:company.id,person:user.id,conversation:id,owner:person?.name||'',lead:agent.name,companyName:company.name}):null;
  if(!opened) modelReadAt=pageReadAt();
 }
 // The Agent's details are handed over unread: the chat is drawn without waiting for them, and they take their place
 // when read (decision 0042). The title and the archived mark are the session's own (#881), as the lists' last read of
 // the Engine holds them; a session it holds nothing of yet is named by its Agent and is not archived, as the lists draw
 // it (#1098: gtmworks keeps no mark of its own), until the sidebar's poll reads its title (`unnamed`, #1228).
 const title=held?.title||(held?.preview&&referenceWords(held.preview))||conversationTitle({agent:conversation.agent_name});
 const archived=held?.archived??false;
 return <Page title={t('chats')} agent={conversation.agent_id||undefined}>
  {/* Opening one's own Conversation wakes its Agent and sees a failure there, for this reader (#699). */}
  {own&&<OpenedHere company={company.id} agent={conversation.agent_id} place={{conversation:conversation.id}}/>}
  <main className="convo-page h-full"><ConversationView slug={slug} agent={agent?{id:agent.id,connection_id:agent.connection_id,name:agent.name,main:agent.is_default,made:madeOf(agent,user.id)}:null} details={agent?details:null} tab={pickTab(tab)} company={company.id} conversation={{id:conversation.id,agent_id:conversation.agent_id,agent_name:conversation.agent_name,face:faceOf(conversation)}} title={title} titled={!!held?.title} unnamed={!held?.title&&!held?.preview} writer={!!writer&&canAct} own={canAct} chooses={own&&roleAtLeast(role,'manager')?conversation.hermes_session_id?'now':'later':undefined} person={user.id} personName={person?.name||''} first={firstRun==='alone'||firstRun==='team'?firstRun:undefined} invites={Number.parseInt(invites||'0',10)||0} archived={archived} modelReadAt={modelReadAt}><Loaded frame={conversationFrame(conversation)} team={company.work_mode==='team'} open={!!openTurn(conversation.id)} limited={armableRetry(conversation.id)} owner={roleAtLeast(role,'owner')} first={firstMessages}/></ConversationView></main>
 </Page>;
}

// The chat, drawn from its frame: its messages are its Engine session's, read on their own request (#875), and `open`
// (#876) says the socket this process holds follows a Turn of it (#1473), which the chat follows live from the start. The boundary is kept so the
// page's first bytes leave before the transcript's script.
function Loaded({frame,team,open,limited,owner,first}:{frame:ReturnType<typeof conversationFrame>,team:boolean,open:boolean,limited:number|null,owner:boolean,first?:ReturnType<typeof firstMessagesOf>}) {
 // Everything outside this boundary is drawn by now, so the page's first bytes leave next.
 markOpen('firstByte');
 // The first messages read here are drawn in the page's HTML, and the transcript takes their place once hydrated (#3028).
 return <FirstPreview key={frame.conversation.id} first={first}><EngineLoaded initial={frame} team={team} open={open} limited={limited===null?undefined:new Date(limited).toISOString()} owner={owner} first={first}/></FirstPreview>;
}
