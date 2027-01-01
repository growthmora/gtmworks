'use client';
import { Suspense, memo, useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { AgentDetails, type DetailsAgent } from '@/app/agent-details';
import { useDetailsPanel } from '@/app/details-panel';
import type { AgentDetailsView } from '@/app/agent-details-drawn';
import type { DetailsTab } from '@/lib/agent-details.mjs';
import type { MessageBoxHandle } from '@/app/conversation-composer';
import { ChatPlaceholder } from '@/app/conversation/placeholder';
import type { ThreadConversation } from '@/app/conversation/record';
import { ReadAloudPlace } from '@/app/read-aloud';
import { FirstRunToast } from '@/app/first-run-toast';
import { useNoModel } from '@/app/no-model-hint';
import { ChatComposer } from '@/app/conversation/chat-composer';
import type { Chooses } from '@/app/conversation/composer';
import type { Selected } from '@/app/conversation/cite-words';
import { ChatView } from '@/app/conversation/chat-view';
import { ChatSay } from '@/app/conversation/request-box';
import { PageTalkPlace } from '@/app/agent-made-page';
import { usePagePress, type PressNow } from '@/app/conversation/page-press';
import { ChatHead, ChatMore } from '@/app/conversation/head';
import { newChatRead } from '@/app/details-after';
import { newLive } from '@/app/conversation/live-store';
import { engineKey, heldAsk, newConversationStore } from '@/app/conversation/engine-page';
import { useSaidCommand } from '@/app/said-command';
import { useAgentLost } from '@/app/sidebar-live';
import { AgentNoAccess } from '@/app/agent-no-access';
import { shownName, useAgentRenames } from '@/app/agent-renames';
import { conversationTitle } from '@/lib/conversation-title.mjs';
import { useLooking } from '@/app/chat-told';

// Drawn as the reference's chat (design-reference: renderChat): a floating title pill, the Conversation's messages and
// composer (app/conversation-thread.tsx), its usage, and the Agent's details beside it while the Agent is still
// attached. In a team, a line at the top says the chat is between this person and the Agent only (#25).
// The record arrives after the page (#172): until then the transcript shows the reference's placeholder, under the title
// the sidebar gives the chat. The title and the composer stay outside the part that loads, so the same box takes a
// message from the start, keeping what was typed, its caret and its focus; a message sent before the record arrives
// is drawn and has its reply asked for once it is there (#1896). `children` is the transcript (EngineLoaded), drawn by
// the server once the record is read. `archived` (#674): the Conversation is archived; its head's menu restores it, and a line
// over the composer says so, and that writing in it brings it back. `unnamed`: the page's read of the Engine held
// nothing of the session yet, so `title` is its Agent's name (#1228). `own`: the reader owns the Conversation; another
// person's (an Administrator's read, #3902) draws no composer and no acts. `chooses` (#5604): the reader picks this Conversation's
// model, their own, as a Manager or an Administrator. `modelReadAt`: when the page
// was drawn, for the Administrator's own empty Conversation with the main Agent, where first run lands: the browser reads whether
// the Company has a model at all, and the box says when it has none (app/no-model-hint.tsx, #4942).
export default function ConversationView({slug,agent,details,tab,company,conversation,title,titled=false,unnamed=false,writer,own=true,chooses,person='',personName='',first,invites,archived=false,modelReadAt,children}:{slug:string,agent:DetailsAgent|null,details:Promise<AgentDetailsView>|AgentDetailsView|null,tab?:DetailsTab,company:string,conversation:ThreadConversation,title:string,titled?:boolean,unnamed?:boolean,writer:boolean,own?:boolean,chooses?:Chooses,person?:string,personName?:string,first?:'alone'|'team',invites?:number,archived?:boolean,modelReadAt?:number,children:ReactNode}) {
 const renamed=useAgentRenames();
 const shownConversation=useMemo(()=>conversation.agent_id?{...conversation,agent_name:shownName(renamed,conversation.agent_id,conversation.agent_name)}:conversation,[conversation,renamed]);
 const shownAgent=useMemo(()=>agent?{...agent,name:shownName(renamed,agent.id,agent.name)}:agent,[agent,renamed]);
 const [isArchived,setArchived]=useState(archived);
 // This chat's own archive and restore show at once; the server's answer, read again after one from elsewhere (the
 // sidebar's menu), wins whenever it changes.
 const [served,setServed]=useState(archived);
 if(served!==archived) { setServed(archived); setArchived(archived); }
 const composer=useRef<MessageBoxHandle>(null); const pressNow=useRef<PressNow|null>(null); const [live]=useState(newLive); const [store]=useState(()=>newConversationStore(company,conversation.id)); const [chatRead]=useState(newChatRead);
 // The same object for the page's life: a new context value reaching a transcript that still streams in would make React
 // draw it again in the browser and leave the streamed copy hidden in the page (#172, #253).
 const view=useMemo(()=>({slug,agent:shownAgent,company,conversation:shownConversation,writer,person,personName,suggest:(text:string,later?:boolean,files?:readonly File[])=>composer.current?.insert(text,later,files),cite:(cite:Selected)=>composer.current?.cite(cite),live,store,chatRead,...(writer&&own?{send:(words:string)=>pressNow.current?.(words)??Promise.resolve('conversationFailed')}:{})}),[slug,shownAgent,company,shownConversation,writer,person,personName,live,store,chatRead,own]);
 const say=useCallback((text:string)=>composer.current?.say(text),[]);
 const fill=useCallback((text:string)=>composer.current?.fill(text),[]);
 const pageTalk=usePagePress({agent:shownConversation.agent_id,writer:writer&&own,archived:isArchived,send:pressNow,quote:view.suggest});
 const start=useCallback((command:string)=>composer.current?.start(command),[]);
 // Said from here, not from the transcript, so it holds while the messages still load (#5081).
 useLooking(conversation.id);
 // A chat opened from its Agent's Learning tab with /refine written in its box (#3707).
 useSaidCommand(start,writer);
 // Read aloud (#1482) works in the person's own Conversation with an Agent, for a person who may write here; the same object for the
 // page's life, as `view` is.
 const agentId=shownConversation.agent_id; const agentName=shownConversation.agent_name; const agentFace=shownConversation.face;
 const lost=useAgentLost(agentId);
 const panel=useDetailsPanel(!lost&&details&&agent?agent.id:null);
 const model=useNoModel(modelReadAt===undefined?null:company,modelReadAt??0);
 const reading=useMemo(()=>writer&&agentId&&person?{company,conversation:shownConversation.id,person,slug,agent:{id:agentId,name:agentName,face:agentFace}}:null,[writer,agentId,agentName,agentFace,company,shownConversation.id,person,slug]);
 const shownTitle=unnamed?conversationTitle({agent:shownConversation.agent_name}):title;
 if(lost) return <div className="convo"><AgentNoAccess name={agentName}/></div>;
 return <ReadAloudPlace where={reading}><ChatView value={view}><PageTalkPlace value={pageTalk}><ChatSay value={writer&&own?say:null}>{first&&!model.unknown&&<FirstRunToast mode={first} agent={shownConversation.agent_name} invites={invites} noModel={model.noModel}/>}<div className="convo"><div className="chat">
  <ChatHead panel={panel} agent={shownAgent} conversation={shownConversation} title={shownTitle} titled={titled} unnamed={unnamed} more={own?<ChatMore slug={slug} company={company} conversation={shownConversation} title={shownTitle} unnamed={unnamed} archived={isArchived} changed={setArchived}/>:undefined}/>
  <Transcript ask={heldAsk(engineKey(company,shownConversation.id))}>{children}</Transcript>
  {own&&<ChatComposer company={company} conversation={shownConversation} writer={writer} chooses={chooses} person={person} box={composer} press={pressNow} archived={isArchived} restored={()=>setArchived(false)} noModel={model.noModel}/>}
 </div>{shownAgent&&details&&<AgentDetails panel={panel} agent={shownAgent} details={details} tab={tab} slug={slug} chat={chatRead} suggest={writer?fill:undefined} pen={writer}/>}</div></ChatSay></PageTalkPlace></ChatView></ReadAloudPlace>;
}

// The transcript's boundary renders only when the transcript itself changes. This frame renders again while it
// hydrates on a phone, where the details panel's media query answers differently; reaching the boundary while its
// content still streams in, that render would make React draw the transcript in the browser beside its hidden streamed
// copy (#172), as a new context value would.
const Transcript=memo(function Transcript({children,ask}:{children:ReactNode,ask:string}) {
 return <Suspense fallback={<ChatPlaceholder ask={ask}/>}>{children}</Suspense>;
});
