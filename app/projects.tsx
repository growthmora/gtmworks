'use client';
import { readOrder } from '@/lib/read-order';
import './projects.css';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { read as readRoute } from '@/lib/together.mjs';
import { useI18n } from '@/lib/i18n-client';
import { AgentsOlder, agentsOlder } from './agents-older';
import { ShellIcon } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import { lookColours } from '@/lib/agent-look';
import { useSidebarChats, useSidebarProjectMarks } from './sidebar-live';
import { noChange, readStore } from '@/lib/hydrated';
import { TryAgain } from './try-again';

// A person's projects (#1497; design-reference-conversation/9-projects-floating-box.html): each is one of the Engine's
// own projects, a folder of an Agent's work folder, read back from the Engine through app/api/projects each time (ADR
// 0033: gtmworks stores none). This provider reads them once for the sidebar (app/sidebar-projects.tsx), the open
// Conversation's head (ProjectHead) and a new Conversation started in one (app/c/[slug]/chat), and holds the idea panel
// (IDEA.md) that the sidebar's menu and the head's bulb open.

type Project={id:string,name:string,folder:string,color:string|null,hidden:boolean,active:boolean,conversations:string[],at?:string};
type AgentProjects={agent:string,name:string,mark?:string,unreachable?:true,projects:Project[]};
type Read={agents:AgentProjects[]};
export type Placed=Project&{agent:string,agentName:string};
type Projects={company:string,slug:string,read:Read|null,refresh:()=>Promise<void>,
 act:(body:Record<string,unknown>)=>Promise<{ok:true,data:Record<string,unknown>}|{ok:false,error:string}>,
 projectOf:(conversation:string|undefined)=>Placed|null,find:(agent:string,id:string)=>Placed|null,
 openIdea:(project:Placed)=>void};

// What the provider hands down changes only with the Company: the projects read reaches each reader through a store it
// subscribes to (`useProjects`), never through a new context value. A context value that changes reaches every Suspense
// boundary under it, and one whose content is still streaming in from the server is then drawn again in the browser
// beside its streamed copy (a Conversation's transcript, #172, #3535): the projects read lands at any time while a page
// opens.
type Held=Omit<Projects,'read'|'projectOf'|'find'>&{subscribe:(listener:()=>void)=>()=>void,get:()=>Read|null,
 missed:{subscribe:(listener:()=>void)=>()=>void,get:()=>boolean}};
const ProjectsContext=createContext<Held|null>(null);
const unread=()=>null;
const placedIn=(read:Read|null):Placed[]=>read?read.agents.flatMap(agent=>agent.projects.map(project=>({...project,agent:agent.agent,agentName:agent.name}))):[];
export function useProjects():Projects|null {
 const held=useContext(ProjectsContext);
 const read=useSyncExternalStore(held?.subscribe??noChange,held?.get??unread,unread);
 return useMemo(()=>{
  if(!held) return null;
  const placed=placedIn(read);
  const {company,slug,refresh,act,openIdea}=held;
  return {company,slug,read,refresh,act,openIdea,
   projectOf:(conversation:string|undefined)=>conversation?placed.find(project=>!project.hidden&&project.conversations.includes(conversation))??null:null,
   find:(agent:string,id:string)=>placed.find(project=>project.agent===agent&&project.id===id)??null};
 },[held,read]);
}
const notMissed=()=>false;
/** Whether the newest projects read failed before any landed (#3972): what a page held from an earlier read is then let
 * go, since no read may come to replace it. An older read that fails while a newer one is on its way lets nothing go. */
export function useProjectsMissed():boolean {
 const held=useContext(ProjectsContext);
 return useSyncExternalStore(held?.missed.subscribe??noChange,held?.missed.get??notMissed,notMissed);
}
/** A project's key in the sidebar and in the person's own order of projects (#3426): its Agent and the Engine's id. */
export const projectKey=(project:{agent:string,id:string})=>`${project.agent} ${project.id}`;

/** The projects the sidebar can show, those the Engine hides left out, each with its key, in the Engine's order. */
export function useShownProjects() {
 const read=useProjects()?.read;
 return read?read.agents.flatMap(agent=>agent.projects.filter(project=>!project.hidden).map(project=>({key:projectKey({agent:agent.agent,id:project.id}),agent:agent.agent,name:project.name,conversations:project.conversations}))):[];
}

/** A project's colour on its mark, as the faces set theirs (design: markStyle). */
export function markStyle(color:string|null):Record<string,string> {
 const shades=lookColours[(color&&color in lookColours?color:'slate') as keyof typeof lookColours];
 return {'--m1':shades[0],'--m2':shades[2]};
}
export const ProjectMark=({color,large=false}:{color:string|null,large?:boolean})=><span className={`prj-mark${large?' prj-mark--lg':''}`} style={markStyle(color)} aria-hidden="true"/>;

type IdeaRead={answer:Response,data:{text?:string,exists?:boolean,error?:string}|null};
async function readIdea(company:string,agent:string,id:string,signal?:AbortSignal):Promise<IdeaRead> {
 const answer=await fetch(`/api/projects?${new URLSearchParams({company,intent:'idea',agent,id})}`,{cache:'no-store',signal});
 return {answer,data:await answer.json().catch(()=>null) as IdeaRead['data']};
}
async function readProjects(company:string,person:string):Promise<Read|null> {
 const answer=await readRoute(`/api/projects?company=${encodeURIComponent(company)}&person=${encodeURIComponent(person)}`).catch(()=>null);
 return answer?.ok?await answer.json().catch(()=>null) as Read|null:null;
}

// `on`: whether the reader's Role has projects at all. Off, it reads nothing and hands down no projects, but stays around
// the page: a provider drawn for some Roles alone makes React throw the whole page away when an open page follows a
// changed Role (#4402), with everything its parts remembered (#4468).
export function ProjectsProvider({company,slug,person,on=true,chats,children}:{company:string,slug:string,person:string,on?:boolean,chats?:readonly {id:string}[]|null,children:ReactNode}) {
 const [read,setRead]=useState<Read|null>(null);
 const [store]=useState(()=>readStore<Read|null>(null)); const {subscribe,get}=store;
 const [missed]=useState(()=>readStore(false));
 // `pending`: a read a changed mark asked for failed and is asked again, whatever the poll tells meanwhile, until any read
 // lands; `failures` sets how long the next try waits.
 const pending=useRef(false); const failures=useRef(0);
 // Each read is drawn only when it is newer than the one drawn: two on their way at once (a changed mark, a new
 // Conversation, a person's own act) never put an older list back when the first asked lands last. False when it failed.
 const [reads]=useState(readOrder);
 const readInOrder=useCallback(async()=>{
  const taken=await reads.take(()=>readProjects(company,person)); const got=taken?.answer;
  if(got||!taken) { pending.current=false; failures.current=0; } else if(!reads.drawn()) missed.set(true);
  if(got) { setRead(got); store.set(got); }
  return !taken||!!got;
 },[company,person,store,missed,reads]);
 const refresh=useCallback(async()=>{ await readInOrder(); },[readInOrder]);
 // Read once the tab shows, and again whenever the sidebar's poll brings a different list of Conversations: one just
 // started in a project joins it there. A tab in the background reads nothing until it shows (#1692). `chats` are the
 // Conversations the page was drawn with, before this read was asked: a first poll that tells the same ones asks nothing
 // again, as it did on every page (the read asks each Agent's profile). Without them the first poll's list is the one held.
 const polled=useSidebarChats(); const listed=(polled??chats)?.map(chat=>chat.id).join(',');
 useEffect(()=>{
  // `listed` is what this read follows: only its change matters.
  void listed;
  if(!on) return;
  const readNow=()=>{ document.removeEventListener('visibilitychange',shown); void readInOrder(); };
  const shown=()=>{ if(document.visibilityState==='visible') readNow(); };
  if(document.visibilityState==='visible') readNow(); else document.addEventListener('visibilitychange',shown);
  return ()=>{ document.removeEventListener('visibilitychange',shown); };
 },[readInOrder,listed,on]);
 // And again when another Member changed an Agent's projects (#1692): the poll carries a mark of each Agent's projects as
 // the server last read them, and the read carries the mark of what it read. A mark the poll changed that is not the
 // drawn one reads them again, once; a poll whose marks did not change reads nothing, and a person's own act, read at
 // once, leaves the poll's older mark to catch up with no second read. Marks that come before the first read is drawn
 // are compared once it is. A read for a changed mark that fails leaves it pending and is tried again, 5 seconds later
 // and twice as long after each failure, up to a minute: the poll brings the same marks and asks nothing again. Marks
 // that land after the tab went into the background wait, still pending, until it shows.
 const marks=useSidebarProjectMarks();
 const told=useRef(marks);
 const [again,setAgain]=useState(0);
 const retry=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
 useEffect(()=>()=>clearTimeout(retry.current),[]);
 useEffect(()=>{
  void again;
  if(!on||!marks||!read||marks===told.current&&!pending.current) return;
  if(document.visibilityState!=='visible') {
   const shown=()=>{ if(document.visibilityState==='visible') setAgain(count=>count+1); };
   document.addEventListener('visibilitychange',shown);
   return ()=>document.removeEventListener('visibilitychange',shown);
  }
  const before=told.current; told.current=marks;
  const agents=read.agents;
  if(!pending.current&&!Object.entries(marks).some(([agent,mark])=>mark!==before?.[agent]&&mark!==agents.find(one=>one.agent===agent)?.mark)) return;
  pending.current=false;
  void readInOrder().then(landed=>{
   if(landed) return;
   pending.current=true;
   clearTimeout(retry.current);
   const wait=Math.min(5000*2**failures.current,60000); failures.current+=1;
   retry.current=setTimeout(()=>setAgain(count=>count+1),wait);
  });
 },[marks,read,readInOrder,again,on]);
 const act=useCallback(async(body:Record<string,unknown>)=>{
  const answer=await fetch('/api/projects',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,...body})}).catch(()=>null);
  const data=await answer?.json().catch(()=>null) as Record<string,unknown>|null;
  if(!answer?.ok||!data) return {ok:false as const,error:typeof data?.error==='string'?data.error:'projectUnavailable'};
  return {ok:true as const,data};
 },[company]);
 const [idea,setIdea]=useState<Placed|null>(null);
 const value=useMemo(()=>({company,slug,refresh,act,openIdea:setIdea,subscribe,get,missed}),[company,slug,refresh,act,subscribe,get,missed]);
 if(!on&&idea) setIdea(null);
 return <ProjectsContext.Provider value={on?value:null}>{children}{idea&&<IdeaPanel key={`${idea.agent} ${idea.id}`} project={idea} close={()=>setIdea(null)}/>}</ProjectsContext.Provider>;
}

/** The project before a Conversation's title, in its head (design: .head-pill__prj). */
export const ProjectTitleOf=({project}:{project:Placed})=><><span className="head-pill__prj"><ProjectMark color={project.color}/><bdi>{project.name}</bdi></span><span className="head-pill__sep" aria-hidden="true">/</span></>;
export function ProjectTitle({conversation}:{conversation:string}) {
 const project=useProjects()?.projectOf(conversation);
 return project?<ProjectTitleOf project={project}/>:null;
}

/** A new Conversation in a project, before its first message (design: newc): where the Agent works, and the idea's
 * way in while the project has none. */
export function ProjectEmpty({project}:{project:Placed}) {
 const {t}=useI18n(); const projects=useProjects();
 const [none,setNone]=useState(false); const [reads]=useState(readOrder);
 const company=projects?.company;
 useEffect(()=>{
  if(!company) return;
  return reads.ask(signal=>readIdea(company,project.agent,project.id,signal),({answer,data})=>setNone(answer.ok&&typeof data?.text==='string'&&!data.text.trim()));
 },[company,project.agent,project.id,reads]);
 const [before,after]=t('projectNewWhere',project.agentName,'{1}').split('{1}');
 const [lead,trail]=t('projectNewIn','{0}').split('{0}');
 return <div className="newc"><AgentFace agent={project.agent} name={project.agentName} size={48}/>
  <p className="newc__t">{lead}<b><bdi>{project.name}</bdi></b>{trail}</p>
  <p className="newc__m">{before}<bdi className="newc__path" dir="ltr">{project.folder}</bdi>{after}</p>
  {none&&<p className="newc__m">{t('projectNoIdea')} <button type="button" className="link-btn link-btn--strong" onClick={()=>projects?.openIdea(project)}>{t('projectWriteIdea')}</button></p>}
 </div>;
}

/** The head's end in a project's Conversation: its folder's path and the idea's bulb (design: pathPill, ideaBtn). */
export function ProjectHead({conversation,project:given}:{conversation?:string,project?:Placed|null}) {
 const {t}=useI18n(); const projects=useProjects();
 const project=given??projects?.projectOf(conversation)??null;
 if(!project||!projects) return null;
 return <div className="prj-end">
  <span className="prj-path" title={t('projectPathTitle',project.agentName,project.folder)}><ShellIcon name="folder"/><span className="sr-only">{t('projectPathLabel')}</span><bdi className="prj-path__t" dir="ltr">{project.folder}</bdi></span>
  <button type="button" className="circle-btn" aria-label={t('projectIdeaOf',project.name)} title={t('projectIdeaButton')} onClick={()=>projects.openIdea(project)}><ShellIcon name="bulb"/></button>
 </div>;
}

type IdeaState={phase:'reading'}|{phase:'failed',error:string}|{phase:'empty'}|{phase:'editing',ask?:boolean}|{phase:'writing'};

// The project's idea, IDEA.md in its folder (design: ideaPanel): read when it opens; empty, it offers "Generate idea"
// (the Agent's own model writes one from the project's name and what its folder holds) or "Write it yourself". Written,
// it is a text box that saves as it is typed, half a second after the last key; "Generate again" asks before it
// replaces what is there. Escape, the close button or a press on the scrim closes it, saving what is still waiting.
function IdeaPanel({project,close}:{project:Placed,close:()=>void}) {
 const {t}=useI18n(); const projects=useProjects();
 const box=useRef<HTMLDialogElement>(null);
 const [state,setState]=useState<IdeaState>({phase:'reading'});
 const [text,setText]=useState('');
 const [saved,setSaved]=useState<'saved'|'saving'|'failed'|'changed'|'older'>('saved');
 const waiting=useRef<{timer:ReturnType<typeof setTimeout>,text:string}|null>(null);
 const area=useRef<HTMLTextAreaElement>(null);
 useLayoutEffect(()=>{ const dialog=box.current; if(dialog&&!dialog.open) dialog.showModal(); },[]);
 const at={agent:project.agent,id:project.id};
 // The idea these words were written over, as it was read or last saved: a save replaces that one only. `lost`: what was
 // sent with no answer, which may be the idea by now. `unsaved`: words typed that no save has kept yet.
 const base=useRef<string|null>(null); const lost=useRef<string[]>([]); const unsaved=useRef(false); const closing=useRef(false);
 const {agent,id}=project; const company=projects?.company??'';
 const [reads]=useState(readOrder); const [tries,setTries]=useState(0);
 useEffect(()=>reads.ask(signal=>readIdea(company,agent,id,signal),({answer,data})=>{
   if(!answer.ok||typeof data?.text!=='string') { setState({phase:'failed',error:data?.error??'projectIdeaUnreadable'}); return; }
   base.current=data.exists?data.text:null; setText(data.text); setState(data.text.trim()?{phase:'editing'}:{phase:'empty'});
  },{failed:()=>setState({phase:'failed',error:'projectIdeaUnreadable'})}),[company,agent,id,reads,tries]);
 // Saves go one after another, so a later one always lands last, and the line under the box tells the newest one.
 const queue=useRef<Promise<void>>(Promise.resolve()); const newest=useRef(0);
 const save=(value:string)=>{
  const mine=++newest.current;
  queue.current=queue.current.then(async()=>{
   const send=()=>projects?.act({...at,act:'idea',text:value,was:base.current});
   let answer=await send();
   if(answer&&!answer.ok&&answer.error==='projectIdeaChanged'&&lost.current.length) {
    const now=(await reads.take(()=>readIdea(company,agent,id)))?.answer?.data?.text;
    if(now!==undefined&&lost.current.includes(now)) { base.current=now; answer=await send(); }
   }
   if(answer?.ok) { base.current=value; lost.current=[]; } else if(answer?.error!=='projectIdeaChanged') lost.current.push(value);
   if(mine!==newest.current) return;
   unsaved.current=!answer?.ok;
   setSaved(answer?.ok?'saved':answer?.error==='projectIdeaChanged'?'changed':answer?.error===agentsOlder?'older':'failed');
  });
  return queue.current;
 };
 const flush=()=>{ const held=waiting.current; if(!held) return queue.current; clearTimeout(held.timer); waiting.current=null; return save(held.text); };
 // A key still waiting when the panel goes is saved then.
 useEffect(()=>()=>{ void flush(); },[]); // eslint-disable-line react-hooks/exhaustive-deps -- on unmount only, with what is still waiting
 const typed=(value:string)=>{
  setText(value); setSaved('saving'); newest.current++; unsaved.current=true; closing.current=false;
  if(waiting.current) clearTimeout(waiting.current.timer);
  waiting.current={text:value,timer:setTimeout(()=>{ waiting.current=null; void save(value); },500)};
 };
 // What is typed is saved before the Agent writes anew, so it can never land over the new idea.
 const generate=async()=>{
  setState({phase:'writing'}); await flush(); newest.current++;
  const answer=await projects?.act({...at,act:'generate'});
  if(answer?.ok&&typeof answer.data.text==='string') { base.current=answer.data.text; unsaved.current=false; setText(answer.data.text); setSaved('saved'); setState({phase:'editing'}); return; }
  const error=answer&&!answer.ok?answer.error:'projectIdeaRefused';
  // An idea saved elsewhere while the model wrote is newer than this panel's text: it says so rather than draw the old one.
  if(error==='projectIdeaChanged'||!text.trim()) { setState({phase:'failed',error}); return; }
  setState({phase:'editing'}); setSaved(error===agentsOlder?'older':'failed');
 };
 useEffect(()=>{ if(state.phase==='editing'&&!state.ask) area.current?.focus(); },[state]);
 // Closing waits for what was typed to be kept. If it could not be, the panel stays with the words and says so; pressed
 // again, or while it waits, it closes.
 const shut=async()=>{
  if(unsaved.current&&!closing.current&&(waiting.current||saved!=='changed')) {
   closing.current=true;
   if(waiting.current) await flush(); else { await queue.current; if(unsaved.current) { setSaved('saving'); await save(text); } }
   if(unsaved.current) return;
  }
  box.current?.close();
 };
 let body:ReactNode; let foot:ReactNode=null;
 if(state.phase==='reading') body=<p className="idea__st" role="status"><span>{t('projectIdeaReading')}</span></p>;
 else if(state.phase==='failed') body=<div className="idea__empty"><p className="idea__et">{t('projectIdeaFailed')}</p>{state.error===agentsOlder&&projects?<p><AgentsOlder company={projects.company} onUpdated={()=>setState({phase:'empty'})}/></p>:<p role="alert"><span>{t(state.error)}</span> <TryAgain again={()=>setTries(n=>n+1)}/></p>}</div>;
 else if(state.phase==='writing') {
  body=<div className="idea__doc" aria-busy="true">{text}</div>;
  foot=<p className="idea__st is-writing" role="status"><ShellIcon name="spark"/><span>{t('projectIdeaWriting',project.agentName)}</span></p>;
 } else if(state.phase==='empty') body=<div className="idea__empty"><p className="idea__et">{t('projectIdeaNone')}</p><p>{t('projectIdeaNoneSay')}</p>
  <div className="idea__acts"><button type="button" className="sbtn sbtn--primary" onClick={()=>void generate()}><ShellIcon name="spark"/>{t('projectIdeaGenerate')}</button>
   <button type="button" className="sbtn" onClick={()=>setState({phase:'editing'})}><ShellIcon name="pencil"/>{t('projectIdeaWrite')}</button></div></div>;
 else {
  body=<><label className="sr-only" htmlFor="idea-text">{t('projectIdeaFile')}</label>
   <textarea ref={area} id="idea-text" data-pasted="markdown" className="idea__ta" spellCheck dir="auto" value={text} readOnly={!!state.ask} onChange={event=>typed(event.target.value)}/>
   {state.ask&&<div className="idea__ask" role="group" aria-labelledby="idea-ask"><p id="idea-ask"><b>{t('projectIdeaReplace')}</b> {t('projectIdeaReplaceSay',project.agentName)}</p>
    <div className="idea__askacts"><button type="button" className="sbtn sbtn--quiet" autoFocus onClick={()=>setState({phase:'editing'})}>{t('projectIdeaKeep')}</button>
     <button type="button" className="sbtn sbtn--primary" onClick={()=>void generate()}><ShellIcon name="spark"/>{t('projectIdeaReplaceIt')}</button></div></div>}</>;
  foot=<><p className="idea__st" role={saved==='older'?undefined:'status'}>{saved==='older'&&projects?<AgentsOlder company={projects.company} onUpdated={()=>{ setSaved('saving'); void save(text); }}/>:saved==='saving'?<span>{t('projectIdeaSaving')}</span>:saved==='failed'||saved==='changed'?<span>{t(saved==='failed'?'projectIdeaNotSaved':'projectIdeaChangedTyped')}</span>:<><ShellIcon name="check"/><span>{t('projectIdeaSaved')}</span></>}</p>
   <button type="button" className="sbtn" disabled={!!state.ask} onClick={()=>text.trim()?setState({phase:'editing',ask:true}):void generate()}><ShellIcon name="spark"/>{t('projectIdeaAgain')}</button></>;
 }
 return <dialog ref={box} className="gw idea" aria-labelledby="idea-h" aria-describedby="idea-m" onClose={close}
  onCancel={event=>{ event.preventDefault(); void shut(); }}
  onMouseDown={event=>{ if(event.target===event.currentTarget) void shut(); }}>
  <header className="idea__head"><span className="idea__ht"><h2 className="idea__h" id="idea-h"><ShellIcon name="bulb"/>{t('projectIdeaTitle')} <span className="idea__file">{t('projectIdeaFile')}</span></h2>
   <span className="idea__m" id="idea-m"><ProjectMark color={project.color}/><bdi>{project.name}</bdi><span aria-hidden="true">·</span><span>{t('projectIdeaWhere',project.agentName)}</span></span></span>
   <button type="button" className="circle-btn" aria-label={t('projectIdeaClose')} title={t('projectIdeaClose')} onClick={()=>void shut()}><ShellIcon name="x"/></button></header>
  <div className="idea__body">{body}</div>
  {foot&&<div className="idea__foot">{foot}</div>}
 </dialog>;
}
