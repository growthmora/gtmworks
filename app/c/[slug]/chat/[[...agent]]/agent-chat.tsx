'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { later } from '@/lib/later';
import { useI18n } from '@/lib/i18n-client';
import { AgentFace } from '@/components/agent-face';
import { Greeting } from '@/components/face-moments';
import { ShellIcon } from '@/components/shell-icon';
import { hasThing, type BoardCarried } from '@/lib/carried-boards.mjs';
import { carryOf } from '@/app/conversation/carried';
import { MessageBox, sendAnswered, type MessageBoxHandle, type Sent } from '@/app/conversation-composer';
import { type CallableAgent } from '@/app/composer-place';
import { newId } from '@/lib/new-id';
import { AgentEmptyChat, type EmptyChat } from '@/app/agent-empty-chat';
import { PrivateLine } from '@/app/private-line';
import { AgentDetails, HeadBack, HeadPill, type DetailsAgent } from '@/app/agent-details';
import { useDetailsPanel } from '@/app/details-panel';
import { OpenedMark } from '@/app/agent-made';
import { OpenedHere, useAgentLost, useAgentState, useSidebarRefresh } from '@/app/sidebar-live';
import { AgentNoAccess } from '@/app/agent-no-access';
import { PageMarks } from '@/app/shell-place';
import { FirstRunToast } from '@/app/first-run-toast';
import Link from '@/lib/link';
import { NoModelHint } from '@/app/no-model-hint';
import { continuePage } from '@/lib/page-fade';
import type { ReadyRole } from '@/lib/ready-roles';
import type { RoleMarks } from '@/lib/ready-role-marks';
import type { DetailsTab } from '@/lib/agent-details.mjs';
import type { AgentDetailsView } from '@/app/agent-details-server';
import { sentIntoNewChat } from '@/lib/arrivals';
import { firstSentTo } from '@/lib/unsent-draft';
import { goOnWritingAt, ownKeyboard } from '@/lib/composer-focus';
import { handSent } from '@/lib/sending';
import { ImportFromApp } from '@/app/conversation-import';
import { ProjectEmpty, ProjectHead, ProjectTitleOf, useProjects } from '@/app/projects';
import { useConversationRecord } from '@/app/conversation/record';
import { ConversationTurns } from '@/app/conversation/turns';
import { CommandLine } from '@/app/conversation/command-line';
import { commandsRoute, isCommand, noteOf, refusalKey, runSlash, useConversationSlash, type CommandAnswer } from '@/app/conversation/slash';
import { addCommandNote, useCommandNotes } from '@/lib/command-notes';
import { newChatTab } from '@/app/chat-tabs-store';
import { useSaidCommand } from '@/app/said-command';
import { ProviderLimitLine } from '@/app/provider-limit';
import { startedHere } from '@/app/conversation-places';
import type { ProviderLimits } from '@/lib/provider-limit';
import { useTabName } from '@/app/tab-name';
import { useKeepsPage } from '@/lib/quiet-moment';

const ReadyMade=later(()=>import('@/app/ready-made'),file=>file.default);

// An Agent's details, or their read on its way: the panel is drawn at once and takes them as they land (decision 0042).
type Details=AgentDetailsView|Promise<AgentDetailsView>;
// A picked Agent's details. The server action is loaded only when an Agent is picked, so the chat's own bundle and its
// tests never load it.
const readPicked=(company:string,agent:string,slug:string)=>import('@/app/agent-details-actions').then(({pickedAgentDetails})=>pickedAgentDetails(company,agent,slug));
// An Agent's details while they are read.
const reading:AgentDetailsView={status:'idle',tab:'activity',tabs:{activity:null,tasks:null,files:null,memory:null,log:null}};

// An Agent the picker can open, with everything its empty chat and its details draw: read on the server for every Agent
// this reader sees while the opened chat shows the picker (#171).
export type ShownAgent={agent:DetailsAgent,empty:EmptyChat,details:Details|null};

// An Agent's empty chat (design-reference: emptyChatHTML): what `empty` says the Agent shows its reader
// (app/agent-empty-chat.tsx), and the composer, with the Agent's details beside it; a suggestion fills the composer. A
// Viewer reads one quiet line where the composer would be.
// `agents` is every Agent this reader sees, the main one first, each with its own empty chat and details: picking its chip
// turns this page into that Agent's empty chat with no navigation, so the title, the details and the composer's
// placeholder follow the pick and the chip keeps the focus (design-reference: pick-new-agent). A message then starts the
// Conversation with the picked Agent. `newAgent` (design-reference: openLeadForAgent): the composer is focused, its
// example is an Agent to ask for, and one hint line above it says Lead makes the Agent right away. `isNew`: an Agent Lead
// made at this person's request, opened by them for the first time (#13). The hint line also links to the ready-made
// gallery (#14), which `gallery` opens over the chat (?new=ready); leaving it gives the focus back to the composer. Both
// are the Owner's alone (#1012).
// `askOf`: the Owners a Manager or a Contributor tells when they want an Agent, named on a fresh Lead's chat (#17). In a team, a line at the top says the
// chat is between this person and the Agent only (#25). `noModel` (#422): the Company has no model at all, so one line
// above the composer says so before anyone writes, with the way to Settings for the Owner (`owner`) and the Owner to
// ask for anyone else. `importable` (#1498): outside a project (#1497: the Engine imports a session where its log says), a writer may
// continue a Claude Code or Codex session with the Agent on screen instead of writing (app/conversation-import.tsx).
// `project` (#1497): a new Conversation in one of the opened Agent's projects (?project=, the sidebar's "New Conversation in
// this project"): the head names the project, the empty chat says where the Agent works, and the first message names it,
// so the Engine makes the session in its folder. No other Agent's chip is offered there, even while the project is read.
// `roles` (#3238): the ready-made roles the Owner may add, as the gallery names them, so a new chat's "@" that names no
// Agent can point at the one the word answers to; a mention of another Agent names it in the private line and the box
// before Send, since the first message goes to it.
// "/" lists the Agent on screen's Skills and the commands the person may run there, and a first message may be one (#4828,
// `runCommand`): it runs as in an open Conversation, by the same route (app/conversation/slash.ts).
// `tab` is the details' first tab for this page's own Agent (?tab=): the details may still be a promise, which names none.
export default function AgentChat({project:projectId=null,lead:mainId=null,slug,company,agent,details,tab,writer,team=false,empty={state:'known',example:null},newAgent=false,askOf=null,isNew=false,gallery=null,agents=[],roles,first,invites,noModel=null,importable=false,providerLimit=null}:{lead?:string|null,project?:string|null,slug:string,company:string,agent:DetailsAgent|null,details:Details|null,tab?:DetailsTab,writer:boolean,team?:boolean,empty?:EmptyChat,newAgent?:boolean,askOf?:string[]|null,isNew?:boolean,gallery?:{company:string,person:string,roles:ReadyRole[],marks:RoleMarks|Promise<RoleMarks>,picked?:string|null,back?:boolean,query?:string|null,category?:string|null}|null,agents?:ShownAgent[],roles?:{id:string,name:string,words?:string}[],first?:'alone'|'team',invites?:number,noModel?:{owner:boolean}|null,importable?:boolean,providerLimit?:{limits:ProviderLimits,owner:boolean}|null}) {
 const {t}=useI18n(); const router=useRouter();
 // One Conversation per Agent, made the first time it is needed: coming back to an Agent whose send failed keeps the
 // Conversation and its send key, so a retry is the same send and the Engine starts nothing twice (#355 review).
 const conversations=useRef(new Map<string,string>());
 const conversationOf=(id:string)=>{ const known=conversations.current.get(id); if(known) return known; const made=newId(); conversations.current.set(id,made); return made; };
 const [conversation,setConversation]=useState(newId);
 // The Agent this page opened with keeps the first id it was given, so coming back to it after a failed send reuses it.
 const openedAgent=agent?.id;
 useEffect(()=>{ if(openedAgent&&!conversations.current.has(openedAgent)) conversations.current.set(openedAgent,conversation); },[openedAgent]); // eslint-disable-line react-hooks/exhaustive-deps -- seed once, with the id the page opened on
 // A send that may have stored something keeps the picker closed until it answers: its navigation must not be overtaken.
 const [sending,setSending]=useState(false);
 // Whether the person has gone to another page, another chat's tab say, before the first message was answered (#5035).
 const left=useRef(false); useEffect(()=>{ left.current=false; return ()=>{ left.current=true; }; },[]);
 const chatTab=useRef<ReturnType<typeof newChatTab>>(null);
 const composer=useRef<HTMLDivElement>(null); const transcript=useRef<HTMLDivElement>(null); const picking=!!gallery; const wasPicking=useRef(picking);
 const box=useRef<MessageBoxHandle>(null);
 // A chat opened from an Agent's Learning tab with /learn or /bundles written in its box (#3707).
 useSaidCommand(command=>box.current?.start(command),writer);
 useEffect(()=>{ if(wasPicking.current&&!picking) composer.current?.querySelector('textarea')?.focus(); wasPicking.current=picking; },[picking]);
 // The Agent on screen: the one this page opened, or the one picked from its chips. The pick draws the new state at once,
 // with no navigation, and the focus follows it.
 const [picked,setPicked]=useState<string|null>(null);
 const shown=agents.find(choice=>choice.agent.id===picked)??{agent,empty,details};
 // A picked Agent's details are read when it is picked (#769), once per Agent: the panel is drawn at once with the Agent, as
 // the page's first one is, and what the read gives takes its place when it arrives. One that could not be read (`unread`)
 // leaves the chat without details, and so without the buttons that show them (#4548), until the Agent is picked again.
 const [pickedDetails,setPickedDetails]=useState<Record<string,AgentDetailsView>>({});
 const keepPicked=useCallback((agent:string,view:AgentDetailsView)=>setPickedDetails(held=>({...held,[agent]:view})),[]);
 const [unread,setUnread]=useState<string|null>(null);
 const wanted=picked&&!agents.find(choice=>choice.agent.id===picked)?.details&&!pickedDetails[picked]?picked:null;
 useEffect(()=>{
  if(!wanted) return;
  let gone=false;
  void readPicked(company,wanted,slug).then(view=>{ if(gone) return; if(view) keepPicked(wanted,view); else setUnread(wanted); }).catch(()=>{ if(!gone) setUnread(wanted); });
  return ()=>{ gone=true; };
 },[wanted,company,slug,keepPicked]);
 const current=shown.agent;
 // Try again in a picked Agent's details (#5845) reads them again; one that brings none leaves what is drawn.
 const rereadPicked=current&&!shown.details&&pickedDetails[current.id]?async()=>{ const view=await readPicked(company,current.id,slug).catch(()=>null); if(view) keepPicked(current.id,view); }:undefined;
 const shownDetails=shown.details??(current?pickedDetails[current.id]??(current.id===wanted&&wanted!==unread?reading:null):null);
 // The Agent the box's words call (#3238), as the send reads them: the first message goes to it, so the private line and
 // the box name it before Send. A project's message stays with its Agent, so it names no other there. Once a send is on
 // its way the words leave the box, and the line keeps naming its Agent: a send whose answer was lost may have opened the
 // Conversation with it, and the next send then cannot move it (start_engine_conversation keeps the row's Agent), so the
 // box follows the words until a send is attempted and no later draft may change the name.
 const [called,setCalled]=useState<CallableAgent|null>(null); const sentIn=useRef(false); const maybeBound=useRef(false);
 const takeCalled=useCallback((agent:CallableAgent|null)=>{ if(!sentIn.current) setCalled(agent); },[]);
 const named=!projectId&&called&&called.id!==current?.id?called:null;
 const chip=useRef<HTMLButtonElement|null>(null); const pickingAgent=useRef(false);
 // A chat opened for a project (?project=) is that Agent's own: no other Agent is picked, even before the project is read.
 // Another Agent picked is another Conversation, whose first message may call any Agent again.
 const pick=(id:string)=>{ if(id===current?.id||sending||projectId) return; pickingAgent.current=true; setUnread(null); setPicked(id); setConversation(conversationOf(id)); };
 // The pressed chip keeps the focus where the state the pick shows still draws it. Where it does not (the main Agent's
 // chat, a new Agent's), the focus moves into the empty chat that took its place, never back to the page.
 useEffect(()=>{ if(!pickingAgent.current) return; pickingAgent.current=false;
  if(chip.current) chip.current.focus(); else transcript.current?.querySelector<HTMLElement>('.empty-chat h2')?.focus();
 },[picked]);
 const opening=newAgent&&!picked;
 // The browser tab names the chat as the strip of open tabs does (#5418): a ready-made gallery opened over a chat stays
 // that chat.
 useTabName(t(newAgent&&!gallery?.back?'newAgent':'newChat'));
 // The box's identity (#3238): a ready-made card opened from a new chat's "@" is the same chat, so its words and files
 // stay through the gallery and back (`back`); New agent (?new=agent) and its own gallery keep the box they started.
 const boxKey=(gallery?!!gallery.back:!opening)?'chat':'new';
 // The unsent message this box keeps (#4239, as every other box, #1478): the opened Agent's new chat, its project's, or New agent's.
 const draftPlace=`${boxKey==='new'?'new-agent':'new-chat'}:${company}:${agent?.id??''}${projectId?`:${projectId}`:''}`;
 // The head's face shows the Agent's state as the sidebar's tile does, with what this chat knows (lib/live-runs).
 const headState=useAgentState(current?.id??'');
 const lost=useAgentLost(current?.id);
 const panel=useDetailsPanel(!lost&&current&&shownDetails?current.id:null);
 const projects=useProjects();
 const project=projectId&&current&&current.id===agent?.id?projects?.find(current.id,projectId)??null:null;
 // The id the address names goes with the first message whether or not the read has arrived: the server checks it, and
 // refuses a project that is not the Agent's (conversationProjectMissing), so no Conversation starts outside the one asked for.
 const inProject:Record<string,string>=projectId&&current&&current.id===agent?.id?{project:projectId}:{};
 // The first message is drawn the moment it is sent (#2784), as a message sent in an open Conversation is (#756,
 // lib/sending.ts): the same record and the same turns, with the Agent working on it, while the server opens the Engine's
 // session and sends it, which a busy Engine can take half a minute to answer. A refused send goes, and its words go back
 // to the box; an accepted one stays drawn until the page has moved to its Conversation, which draws it from there.
 const frame={conversation:{id:conversation,agent_id:current?.id??null,agent_name:current?.name??'',face:current?.id??''},messages:[],usage:null,pending:false,failed:false,working:null,canStop:false};
 const {record,sending:draw}=useConversationRecord({company,initial:frame});
 const drawing=record.messages.length>0; useKeepsPage(drawing);
 // The message drawn and the Agent working under it are at the transcript's end, in view on a short screen too (#2784 review).
 useEffect(()=>{ const box=transcript.current; if(drawing&&box) box.scrollTop=box.scrollHeight; },[drawing]);
 // "/" for the Agent on screen (#4828), so another one picked from the chips lists its own Skills.
 const slash=useConversationSlash(company,conversation,current?.id??null);
 // What the commands run in this chat answered, under what the empty chat shows; the newest is brought into view.
 const notes=useCommandNotes(conversation); const newest=useRef<HTMLOListElement>(null);
 useEffect(()=>{ newest.current?.lastElementChild?.scrollIntoView?.({block:'nearest'}); },[notes]);
 const refreshList=useSidebarRefresh();
 // The page moves to the Conversation just started; until it has, the box stays busy, so neither a suggestion nor a
 // second Enter can start another one.
 // Its tab, as it was when the message was sent, is the Conversation's from now on (#5035); a person who went to another one
 // meanwhile is left there.
 const moveTo=(into:string)=>{
  startedHere(into);
  chatTab.current?.becomes(into,current?.id??'',left.current);
  if(chatTab.current&&left.current) return new Promise<never>(()=>{});
  continuePage(`/c/${slug}/conversations/${into}`);
  // Its box is another one: the cursor goes on in it, unless the person has put the focus elsewhere meanwhile (#5236).
  const at=document.activeElement; if(ownKeyboard()&&(!at||at===document.body||composer.current?.contains(at))) goOnWritingAt(`/c/${slug}/conversations/${into}`);
  router.push(`/c/${slug}/conversations/${into}`);
  return new Promise<never>(()=>{});
 };
 // The first message drawn here as on its way stays so until the page has moved: it is handed to the Conversation, which
 // keeps it, never this page. There it rises in, as one sent in an open Conversation does (#132), and the page goes on
 // without fading in again (#135). Its Run and its files' names come with it, so a Run that never stores the row still
 // leaves the words and the names to draw (#1101), and the Engine's row of it, which the session's copy carries (#3301).
 const started=(into:string,key:string,body:string,{run,row}:{run?:string,row?:number},files:File[],after:string,carries:readonly BoardCarried[]=[])=>{
  box.current?.took();
  sentIntoNewChat(into);
  handSent(into,{key,body,...(run?{run}:{}),...(row!==undefined?{row}:{}),...(files.length?{files:files.map(file=>file.name)}:{}),...(after?{draft:after}:{}),...(carries.length?{carries}:{})});
  return moveTo(into);
 };
 // A refusal read from the server may leave the row it wrote dropped, so the box may follow the words again, unless an
 // earlier lost answer may have bound it.
 const stay=()=>{ if(!maybeBound.current) sentIn.current=false; setSending(false); };
 // A first message that begins with "/" (#4828), run on this chat's Agent under its Conversation's id and send key. A Skill,
 // or a command that writes a message, starts the Conversation; one that answers words says them here and leaves none,
 // but where it left the Agent work there (a /loop), which the page goes to. Null: the words name no command, and go as a message.
 const runCommand=async(into:string,typed:string,sendKey:string,after:string,carries:readonly BoardCarried[]):Promise<{sent:Sent}|null>=>{
  const offline=navigator.onLine===false;
  const {failure,answer}=await runSlash<CommandAnswer>(commandsRoute,{company,conversation:into,...(current?{agent:current.id}:{}),...inProject,text:typed,sendKey,...carryOf(carries)});
  // No answer at all: the command may have run, and sent again under its key it runs no second time. A browser off its network sent nothing.
  if(!answer) { const failed=failure??(offline?'conversationFailed':'commandUnknown'); if(failed==='commandUnknown') maybeBound.current=true; stay(); return {sent:failed}; }
  if(answer.state==='words') return null;
  if(answer.state==='refused') { stay(); return {sent:{blocked:t(refusalKey(answer.who),answer.name),name:answer.name}}; }
  if(answer.state==='started') {
   if(answer.notice) addCommandNote(into,{name:answer.name,output:answer.notice,after:null});
   draw(sendKey,answer.words,[],{files:[],links:[],chats:[],carries});
   return {sent:await started(into,sendKey,answer.words,answer,[],after,carries)};
  }
  const line=noteOf(answer);
  if(answer.state==='output'&&answer.began) { box.current?.took(); if(line) addCommandNote(into,{...line,after:null}); refreshList?.(); return {sent:await moveTo(into)}; }
  if(line) addCommandNote(conversation,{...line,after:null});
  // A /bg's background session is a Conversation of the person's own: the list shows it at once.
  if(answer.state==='background') refreshList?.();
  stay(); return {sent:null};
 };
 // "Continue from Claude Code or Codex" sits at the head's end (design-reference-layout, #3706).
 // Back goes to Chats, the main Agent's Team chat, as the rail's Chats does (app/shell-rail).
 // The main Agent's Team chat, read by the page whether or not the picker is offered (a specialist's first contact has none).
 const lead=mainId??agents.find(choice=>choice.agent.main)?.agent.id??(agent?.main?agent.id:undefined);
 const canImport=!!current&&writer&&!!importable&&!opening&&!gallery&&!sending;
 if(lost) return <div className="convo"><AgentNoAccess name={current?.name??''}/></div>;
 return <div className="convo">{first&&agent&&<FirstRunToast mode={first} agent={agent.name} invites={invites} noModel={!!noModel}/>}
  <div className="chat">
   <HeadPill panel={shownDetails?panel:undefined} agent={current?.name} back={lead&&<HeadBack href={`/c/${slug}/team/${lead}`} label={t('newChatBack')}/>} face={current&&<span aria-hidden="true" data-greet><AgentFace agent={current.id} size={24} state={headState} live/></span>} title={project?t('projectNewIn',project.name):t('newChat')} before={project&&<ProjectTitleOf project={project}/>} corner={(project||canImport)&&<>{project&&<ProjectHead project={project}/>}{canImport&&<ImportFromApp slug={slug} company={company} agent={{id:current.id,name:current.name}}/>}</>}/>
   <Greeting agent={current?.id}/>
   <div className="transcript" ref={transcript}><div className="transcript__col">
    {current&&team&&<PrivateLine agent={(named??current).name}/>}
    {drawing?<ConversationTurns slug={slug} company={company} record={record} writer={writer} asked={()=>{}} live={{view:null,reply:'',working:true}}/>
    :project?<ProjectEmpty project={project}/>:current?<AgentEmptyChat agent={current} empty={shown.empty} askOf={askOf} suggest={writer?text=>box.current?.insert(text):undefined} picker={agents.length>1&&!projectId?{agents:agents.map(choice=>({id:choice.agent.id,connection_id:choice.agent.connection_id,name:choice.agent.name})),onPick:pick,disabled:sending,chipRef:element=>{chip.current=element}}:undefined}/>:<div className="empty-chat"><p role="note">{t('conversationNoAgent')}</p></div>}
    {!drawing&&notes.length>0&&<ol className="turns" ref={newest} aria-label={t('conversationMessages')}>{notes.map(note=><CommandLine key={note.key} note={note} slug={slug}/>)}</ol>}
   </div></div>
   <div className="composer-area" ref={composer}>{current&&writer&&(providerLimit?.limits??null)&&<ProviderLimitLine limits={providerLimit?.limits??null} owner={providerLimit?.owner===true} where="composer" slug={slug}/>}
    {current&&writer&&noModel&&<NoModelHint owner={noModel.owner} slug={slug}/>}
    {current&&writer&&opening&&<div className="new-hint" role="note"><ShellIcon name="userPlus" className="new-hint__ic"/><p className="new-hint__t">{t('newAgentHint',current.name)}</p>
    <Link className="link-btn new-hint__alt" href={`/c/${slug}/chat?new=ready`}>{t('newAgentReadyMade')}</Link></div>}
    {/* The gallery is Lead's (the page opens it on Lead alone): a chip picked before it opened over the chat does not change whom the role is asked of. */}
    {agent&&gallery&&<ReadyMade slug={slug} company={company} person={gallery.person} agent={agent.id} companyName={gallery.company} lead={agent.name} roles={gallery.roles} marks={gallery.marks} picked={gallery.picked??null} back={gallery.back??false} query={gallery.query??null} category={gallery.category??null} providerLimit={providerLimit?.limits??null}/>}
    {current&&(writer?<MessageBox key={boxKey} draft={draftPlace} ref={box} focus={opening&&!gallery} drawn anyFile links={false} agent={(named??current).name} mention={{called:takeCalled,ready:roles,open:id=>router.push(`/c/${slug}/chat?new=ready&role=${encodeURIComponent(id)}${opening?'':'&back=chat'}`)}} placeholder={named?t('writeTo',named.name):opening?t('newAgentExample'):t('writeTo',current.name)} voice={{company,agent:current.id}} to={current.id} slash={slash} carry={{company,agent:(named??current).id,conversation}} send={async(message,sendKey,files,after,_links,_chats,_said,carries=[])=>{
    sentIn.current=true; setSending(true); chatTab.current=newChatTab();
    // A first message sent again after a reload goes to the Conversation it was first sent to (#4239), whose server knows its key.
    const into=firstSentTo(sendKey,current.id,conversation);
    if(!files.length&&!hasThing(carries)&&isCommand(message.trim())) { const ran=await runCommand(into,message.trim(),sendKey,after,carries); if(ran) return ran.sent; }
    const answered=draw(sendKey,message,files,{files,links:[],chats:[],carries});
    const {failure,answer={}}=await sendAnswered({company,conversation:into,agent:current.id,message,sendKey,...inProject,...carryOf(carries)},files).then(said=>({...said,answer:said.answer??undefined}));
    // A send whose answer was lost may have been taken: its Conversation holds the Agent it named, so the line keeps that
    // Agent for good.
    if(failure) { if(failure==='conversationFailed'||failure==='conversationMaybeSent') maybeBound.current=true; answered(failure); stay(); return failure; }
    return started(into,sendKey,message,answer,files,after,carries);
   }}/>:<p className="ro-line" role="note"><ShellIcon name="eye"/><span>{t('viewOnly')}</span></p>)}
    {/* The place of the usage line the Conversation draws under its box (app/conversation/composer.tsx), so the box stays where it is as a first message turns this page into one. */}
    {current&&<p className="chat-usage" aria-hidden="true">{'\u00a0'}</p>}</div>
  </div>
  {current&&shownDetails&&<AgentDetails key={current.id} panel={panel} agent={current} details={shownDetails} tab={current.id===agent?.id?tab:undefined} slug={slug} suggest={writer?text=>box.current?.fill(text):undefined} reread={rereadPicked} pen={writer&&(!!projectId||newAgent)}/>}
  {agent&&isNew&&<OpenedMark company={company} agent={agent.id}/>}
  {/* The Agent picked from the chips is this page's Agent for the Shell too: the search box's Ask names it (#1476). */}
  {picked&&<PageMarks agent={picked}/>}
  {/* Opening an Agent's chat wakes it for this reader (#699), the one picked from the chips too. */}
  <OpenedHere company={company} agent={current?.id}/>
 </div>;
}
