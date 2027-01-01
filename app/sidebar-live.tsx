'use client';
import { readOrder } from '@/lib/read-order';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { useSettingsRedraw } from '@/app/settings-redraw';
import { noChange } from '@/lib/hydrated';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { AgentFace } from '@/components/agent-face';
import { faceStateWords, type AgentFaceState, type FailurePlace } from '@/lib/agent-face-states';
import { endedAgents, forgetEnded, onWatchedRunEnded, shownState, useChatKnows } from '@/lib/live-runs';
import type { FaceState } from '@/components/face-life';
import { sessionWatch, writesAre } from '@/app/session-lost';
import { pageDrafts } from '@/lib/unsent-draft';
import { useShellPlace } from '@/app/shell-place';
import type { SidebarChat } from '@/lib/sidebar-chats';
import { besideNow, tellGuest } from '@/app/beside-store';
import { inSideFrame, sideHost } from '@/lib/side-frame';
import type { TabsNews } from '@/app/chat-tabs-store';
import { doubtReach } from '@/lib/install-reach';
import type { Paused } from '@/lib/agent-paused.mjs';

const pollEvery=5000;
// How long one read may be out before it is let go (#5014): the timer's reads, one every `pollEvery`, are then four at most
// when none is answered, under the six connections a browser opens to one server.
const answerWithin=20000;
// How soon a read is asked again when it still answers working for an Agent whose watched Run just ended (#3558).
const againSoon=1000;
const busyStates=new Set<string>(['working','thinking']);
// How many answers of the same Agents pass before a draw that did not show them is asked for again: about a minute.
const redrawEvery=12;
// What the sidebar shows that changes while a page stays open: the state of each Agent the reader sees (#699), by Agent id;
// and, since the Shell is drawn once by the Company's layout and a page move no longer draws it again (#789), their recent
// chats (null when that read failed: the list shown stays) and how many things wait on them. The page's own draw leaves
// the last two to the Shell's props until the first poll answers.
// `team`: the reader's team chats with something new, each Agent with its chat's last message time (#1028; null when that
// read failed: the marks shown stay).
// `asks`: those Agents whose Team chat waits for the reader's answer, which the phone's menu button counts with the
// Conversations that wait (app/recent-chats.tsx ChatCounts); true for one that also has a Turn open, which an Agent's
// page may still stop (app/agent-stop.tsx).
// `projects`: a mark of each Agent's projects as the server last read them (#1692, lib/project-marks.mjs); an Agent not
// read yet has none. The projects themselves are read by app/projects.tsx when a mark changes.
// `pauses`: what is paused of the Company's Agents (#5938, app/pause-line.tsx); null when that read failed: the line shown stays.
export type SidebarNow={agents:Record<string,AgentFaceState>,pauses?:Paused[]|null,asks?:Record<string,boolean>,chats?:SidebarChat[]|null,approvals?:number,team?:Record<string,string>|null,projects?:Record<string,string>,hidden?:boolean,hiddenBeside?:boolean,role?:string,tabs?:Record<string,SidebarChat|null>,boards?:Record<string,string|null>,open?:TabsNews};
type Live=SidebarNow;
// The Conversations open as tabs (#5035, app/chat-tabs.tsx) go with the poll and come back in its answer's `tabs`, so a tab outside the
// recent chats has its title too, with no request of its own; null is one the reader may no longer open, or archived.
// The boards open as tabs (#5171) go with it too, by their tabs' own addresses, and come back in `boards`, each by its name: null is one the
// reader may no longer open, archived or closed, and one left out could not be read, so what was last said of it stands.
let tabbed:string[]=[], tabbedBoards:string[]=[];
// A page drawn beside another (#5172, app/beside.tsx) asks for nothing itself: the open window's one poll answers for both, with
// `beside`, the Agent whose chat is there, in it and `hiddenBeside` for it, and tells the page beside each answer.
let told:((answer:SidebarNow)=>void)|null=null;
export const sidebarTold=(answer:SidebarNow)=>told?.(answer);
export const askForTabs=(conversations:string[],boards:string[])=>{ tabbed=conversations; tabbedBoards=boards; };
// The install's list of the person's tabs (#5795, app/chat-tabs-store.ts) comes with the poll where a strip is drawn, when it is another
// than the one this browser has, whose revision is read as each poll is asked.
let tabsHad:(()=>string|null)|null=null;
export const askForOpenTabs=(revision:(()=>string|null)|null)=>{ tabsHad=revision; };
export const useSidebarOpenTabs=()=>useLive(live=>live.open,undefined);
export const useSidebarTabs=()=>useLive(live=>live.tabs,undefined);
export const useSidebarBoards=()=>useLive(live=>live.boards,undefined);
// What the sidebar reads is a store, not a context value: a context whose value changes while a page still streams in
// (a poll answer landing during the first load) makes React draw that page's part in the browser beside its streamed
// copy (#172, #789). A store reaches only the parts that read it, once they are on the page.
// `busy` is whether a poll it waits for is out (#2752): the sidebar's regions hold `aria-busy` until its answer is drawn, so it is set by the
// same layout effect that sets the answer, and they settle in one draw with it.
// `first` is what the page was drawn with on the server (#2856): a part that streams in late is put together in the browser
// after the store may have moved, and must match the server's copy before it follows the store.
type LiveStore={get:()=>Live,first:()=>Live,subscribe:(listener:()=>void)=>()=>void,set:(live:Live,busy:boolean)=>void,busy:()=>boolean};
function liveStore(first:Live):LiveStore {
 let current=first; let busy=false; const listeners=new Set<()=>void>();
 return {get:()=>current,first:()=>first,busy:()=>busy,subscribe:listener=>{ listeners.add(listener); return ()=>{ listeners.delete(listener); }; },
  set:(live,asking)=>{ if(live===current&&asking===busy) return; current=live; busy=asking; listeners.forEach(listener=>listener()); }};
}
const Now=createContext<{store:LiveStore,refresh:()=>void}|null>(null);
// One part of what the sidebar last read, or `outside` beyond its reach (Settings, a test). While the page's server copy is
// being matched, it is the part the server drew (#2856); React draws the part again with what was read since at once.
function useLive<T>(pick:(live:Live)=>T,outside:T):T {
 const store=useContext(Now)?.store;
 const read=()=>store?pick(store.get()):outside;
 const drawn=()=>store?pick(store.first()):outside;
 return useSyncExternalStore(store?store.subscribe:noChange,read,drawn);
}

// The sidebar's one poll (#699, spec #694): every 5 seconds while the tab is visible, and never while it is hidden, it
// asks /api/sidebar for the Agents' states, the recent chats and the count of what waits, so the faces follow within 5
// seconds with no page move. A newer page brings its own `states`; an answer asked for since then is kept only while it
// answers that page's. `refresh` asks at once, after the reader opened something that changes a face (OpenedHere).
// `agents` are the Agents the page was drawn with. The poll answers a state for each Agent the reader sees now (#1433): when
// an Administrator hid one from them or showed them one meanwhile, the Agents differ, and the page is drawn again once,
// so the sidebar, the team chats, the composer's Agents and the page itself list the Agents the reader sees, with no
// reload. A draw that still lists the old Agents (its own read failed) is asked for again for the same answer only
// once every `redrawEvery` answers: the page mends itself once the read does, and a read that keeps failing is not asked
// for every 5 seconds. `role` is the reader's Role the page was drawn for: given another, the page is drawn again the same
// way, so it offers what they may do now, and takes nothing they are writing. The Plan board's page is not (#4431): drawing it again
// loads the board inside it anew, with what is being written there; its own socket closes, and the page is drawn for the new
// Role once the person goes to another.
export function SidebarLive({company,person,agents,role,states,pauses,children}:{company:string,person:string,agents:string[],role?:string,states:Record<string,AgentFaceState>,pauses?:Paused[]|null,children:ReactNode}) {
 const {t}=useI18n(); const words=useRef(t); useEffect(()=>{ words.current=t; });
 const [session]=useState(sessionWatch);
 // The page is this person's from its first drawing: what it writes says so, and the browser's unsent drafts are theirs.
 useLayoutEffect(()=>{ pageDrafts(person); return writesAre(person); },[person]);
 const [polled,setPolled]=useState<{basis:SidebarNow,now:SidebarNow}|null>(null);
 // The number of the poll the regions wait for with `aria-busy` (#2752), 0 for none: until its answer or a newer one is drawn.
 // The timer's next poll does not take its place while it is out, so a slow server's answers settle them too (#5014).
 const [waited,setWaited]=useState(0); const polls=useRef(0);
 // A page drawn again says nothing of the tabs, so what was last said of them stands, for the same reader in the same Company alone.
 const [reader,setReader]=useState({company,person}); if(reader.company!==company||reader.person!==person) { setReader({company,person}); setPolled(null); }
 const said=polled?.now; const tabs=said?.tabs, boards=said?.boards;
 const basis=useMemo(()=>({agents:states,pauses}),[states,pauses]); const redrawnNow=useMemo(()=>({...basis,tabs,boards}),[basis,tabs,boards]);
 const now=polled?.basis===basis?polled.now:redrawnNow;
 // Asked by a part of the page whose effects ran before the poll began (its children's do, where a page is drawn whole at once): kept until it does.
 const early=useRef(false); const notYet=useCallback(()=>{ early.current=true; },[]); const ask=useRef<()=>void>(notYet);
 const redraws=useSettingsRedraw(); const routed=useRef(redraws);
 useLayoutEffect(()=>{ routed.current=redraws; },[redraws]);
 const place=useShellPlace();
 const openAgent=place.agent&&(place.chat||place.section==='team')?place.agent:null;
 const openRef=useRef<string|null>(openAgent); useEffect(()=>{ openRef.current=openAgent; },[openAgent]);
 const onPlan=useRef(false); useEffect(()=>{ onPlan.current=place.section==='plan'; },[place.section]);
 const hiddenOpen=useRef(new Set<string>());
 const drawn=standingKey(agents,role);
 const redrawn=useRef<{listed:string,answers:number}|null>(null);
 // A page drawn with other Agents asks again, even for the ones asked for before: that draw may not show them. Only a
 // draw that lists the same Agents again keeps the guard, so a read that keeps failing is not asked for every 5 seconds.
 useEffect(()=>{ redrawn.current=null; },[drawn]);
 useEffect(()=>{
  let stopped=false; let timer:ReturnType<typeof setTimeout>|undefined;
  const begun=()=>{ if(early.current) { early.current=false; ask.current(); } };
  // Only the newest poll's answer is drawn: one asked before a change the reader just made (a pin, a read mark) would
  // draw the list from before it, after the refresh the change asked for began.
  // The timer's poll and one asked at once are often out together (lib/read-order.ts).
  const reads=readOrder();
  // An Agent whose watched Run ended (lib/live-runs): a read that says it is no longer working lets the chat forget the
  // end; one that still answers it working was read before the server heard of the end, and is asked again soon.
  const settle=(answer:SidebarNow)=>{
   let again=false;
   for(const agent of endedAgents()) {
    const state=answer.agents?.[agent];
    if(state&&busyStates.has(state)) again=true; else forgetEnded(agent);
   }
   return again;
  };
  const redraw=(answer:SidebarNow)=>{
   if(!answer.agents||typeof answer.agents!=='object') return;
   const listed=standingKey(Object.keys(answer.agents),role&&answer.role&&!onPlan.current?answer.role:role);
   // Drawn again as it stands: a later change asks again, even for one a failed draw was asked for before.
   if(listed===drawn) { redrawn.current=null; return; }
   // The Agent this chat has open was hidden from the reader (#3467): keep the page where it is, so its chat tells them
   // they no longer have access instead of drawing the missing page. A deleted Agent still draws the missing page.
   const watching=openRef.current;
   if(watching&&!Object.hasOwn(answer.agents,watching)&&(answer.hidden===true||hiddenOpen.current.has(watching))) { redrawn.current=null; return; }
   if(listed===redrawn.current?.listed&&++redrawn.current.answers<redrawEvery) return;
   redrawn.current={listed,answers:0}; routed.current.inPlace();
  };
  const take=(answer:SidebarNow,watching:string|null)=>{
   if(watching&&answer.agents&&!Object.hasOwn(answer.agents,watching)&&answer.hidden===true) hiddenOpen.current.add(watching);
   else if(watching&&answer.agents&&Object.hasOwn(answer.agents,watching)) hiddenOpen.current.delete(watching);
   setPolled(was=>kept(was,basis,answer)); redraw(answer); return settle(answer);
  };
  if(inSideFrame()) {
   const heard=(answer:SidebarNow)=>{ if(take({...answer,hidden:answer.hiddenBeside},openRef.current)) { clearTimeout(timer); timer=setTimeout(()=>ask.current(),againSoon); } };
   told=heard; ask.current=()=>sideHost()?.refresh(); begun();
   const over=onWatchedRunEnded(()=>ask.current());
   return ()=>{ if(told===heard) told=null; clearTimeout(timer); ask.current=notYet; over(); };
  }
  const poll=async(atOnce=false)=>{
   const mine=++polls.current; let soon=false; let answered=false;
   // The next read is timed as this one is asked, and again from its answer: one never answered (a phone changed network, a
   // computer slept) does not hold the sidebar as it was until a reload (#5014).
   clearTimeout(timer); timer=setTimeout(()=>void poll(),pollEvery);
   if(document.visibilityState==='visible') {
    setWaited(out=>atOnce||!out?mine:out);
    try {
     // The poll names the reader it draws for: after another tab signed in as someone else, the route answers nothing.
     const watching=openRef.current, beside=besideNow().guest?.agent;
     const taken=await reads.take(async()=>{
      const response=await fetch(`/api/sidebar?company=${company}&person=${person}${watching?`&watch=${encodeURIComponent(watching)}`:''}${beside?`&beside=${encodeURIComponent(beside)}`:''}${tabbed.length?`&tabs=${tabbed.join(',')}`:''}${tabbedBoards.length?`&boards=${encodeURIComponent(tabbedBoards.join(','))}`:''}${tabsHad?`&open=${tabsHad()??''}`:''}`,{cache:'no-store',signal:AbortSignal.timeout(answerWithin)});
      return {status:response.status,now:response.ok?await response.json() as SidebarNow:null};
     });
     if(taken?.answer) session(taken.answer.status,words.current);
     const answer=taken?.answer?.now;
     if(answer) {
      answered=true; soon=take(answer,watching); tellGuest(answer);
     }
    } catch { doubtReach(); } finally { setWaited(out=>out===mine||answered&&out<mine?0:out); }
    // Only the newest one's end moves the next: older ones ending at their limit would put it off again and again.
    if(!stopped&&mine===polls.current) { clearTimeout(timer); timer=setTimeout(()=>void poll(),soon?againSoon:pollEvery); }
   }
  };
  ask.current=()=>{ void poll(true); };
  timer=setTimeout(()=>void poll(),pollEvery); begun();
  // A Run the open chat watched ended (lib/live-runs): its Agent's state is read again at once, so a failure or a
  // question shows its own state without waiting for the next poll.
  const ended=onWatchedRunEnded(()=>ask.current());
  return ()=>{stopped=true;reads.fence();clearTimeout(timer);ask.current=notYet;ended();};
 },[company,person,basis,drawn,role,session,notYet]);
 const refresh=useCallback(()=>ask.current(),[]);
 const [store]=useState(()=>liveStore(now));
 useLayoutEffect(()=>{ store.set(now,waited>0); },[store,now,waited]);
 const value=useMemo(()=>({store,refresh}),[store,refresh]);
 return <Now value={value}>{children}</Now>;
}

// What the reader's page was drawn for: the Agents they see, in one order, and their Role, to compare one read with another.
const standingKey=(agents:string[],role='')=>[role,...[...agents].sort()].join(' ');

// An answer of the poll keeps what did not change as it was, so a poll that changes nothing draws nothing again, and
// one Agent's new state leaves the chats as they were: sixteen faces drawn again every 5 seconds made a long task
// on a slow CPU (tests/face-frames.spec.ts, #697).
const same=(a:unknown,b:unknown)=>a===b||JSON.stringify(a)===JSON.stringify(b);
function kept(was:{basis:SidebarNow,now:SidebarNow}|null,basis:SidebarNow,answer:SidebarNow) {
 const prior=was?.basis===basis?was.now:{...basis,tabs:was?.now.tabs,boards:was?.now.boards};
 // A chats read that failed (null) keeps the list shown.
 const chats=Array.isArray(answer.chats)?answer.chats:prior.chats;
 const approvals=typeof answer.approvals==='number'?answer.approvals:prior.approvals;
 const team=answer.team&&typeof answer.team==='object'?answer.team:prior.team;
 const projects=answer.projects&&typeof answer.projects==='object'?answer.projects:prior.projects;
 const tabs=answer.tabs&&typeof answer.tabs==='object'?answer.tabs:prior.tabs;
 const boards=answer.boards&&typeof answer.boards==='object'?Object.fromEntries(Object.entries({...prior.boards,...answer.boards}).filter(([tab])=>tabbedBoards.includes(tab))):prior.boards;
 const pauses=Array.isArray(answer.pauses)?answer.pauses:prior.pauses;
 const open=answer.open&&typeof answer.open==='object'?answer.open:prior.open;
 const asks=same(prior.asks,answer.asks)?prior.asks:answer.asks;
 const now={agents:same(prior.agents,answer.agents)?prior.agents:answer.agents,pauses:same(prior.pauses,pauses)?prior.pauses:pauses,asks,chats:same(prior.chats,chats)?prior.chats:chats,approvals,team:same(prior.team,team)?prior.team:team,
  projects:same(prior.projects,projects)?prior.projects:projects,tabs:same(prior.tabs,tabs)?prior.tabs:tabs,boards:same(prior.boards,boards)?prior.boards:boards,open:same(prior.open,open)?prior.open:open};
 if(now.agents===prior.agents&&now.pauses===prior.pauses&&now.asks===prior.asks&&now.chats===prior.chats&&now.approvals===prior.approvals&&now.team===prior.team&&now.projects===prior.projects&&now.tabs===prior.tabs&&now.boards===prior.boards&&now.open===prior.open) return was?.basis===basis?was:{basis,now:prior};
 return {basis,now};
}

// The reader's recent chats and the count of what waits on them as the sidebar's poll last read them; undefined until
// it has answered, when the Shell's own read stands.
export const useSidebarChats=()=>useLive(live=>live.chats,undefined);
// The reader's own of them: an Administrator's list may hold other people's too (#3904), each with its owner's name.
export function useOwnSidebarChats() {
 const chats=useSidebarChats();
 return useMemo(()=>chats?.filter(chat=>chat.ownerName===undefined),[chats]);
}
// Whether the sidebar's poll is out (#2752): false once its answer is drawn, and where there is no sidebar to read.
function useSidebarBusy():boolean {
 const store=useContext(Now)?.store;
 return useSyncExternalStore(store?store.subscribe:noChange,()=>store?.busy()??false,()=>false);
}
// A part of the sidebar that reads through the poll: busy while the poll is out, settled once its answer is drawn.
export function SidebarRegion(props:ComponentPropsWithoutRef<'section'>) {
 return <section {...props} aria-busy={useSidebarBusy()}/>;
}
// What is paused of the Company's Agents, as the page was drawn with and the poll last read it (#5938).
export const useSidebarPauses=()=>useLive(live=>live.pauses,undefined);
export const useSidebarAsks=()=>useLive(live=>live.asks,undefined);
export const useSidebarApprovals=()=>useLive(live=>live.approvals,undefined);
// The reader's team chats with something new as the poll last read them (#1028); undefined until it has answered.
export const useSidebarTeam=()=>useLive(live=>live.team??undefined,undefined);
// The marks of the Agents' projects as the poll last read them (#1692); undefined until it has answered.
export const useSidebarProjectMarks=()=>useLive(live=>live.projects,undefined);
// Asks the sidebar's poll at once.
export const useSidebarRefresh=()=>useContext(Now)?.refresh;
// An Agent's state for this reader as the sidebar last read it; `drawn` (the state the page was drawn with) outside the
// sidebar's reach, as in Settings, or for an Agent it does not list.
export function useAgentState(agent:string,drawn:AgentFaceState='idle'):AgentFaceState {
 return useLive(live=>live.agents[agent],undefined)??drawn;
}
// The one state an Agent's live face shows (lib/live-runs shownState): the sidebar's, with what the chat this person has
// open knows of it, so the tile, the chat's head and the reply being worked on agree, and the words say the same.
function useShownState(agent:string|null|undefined,drawn:AgentFaceState='idle'):FaceState {
 return shownState(useAgentState(agent??'',drawn),useChatKnows(agent));
}
export function useAgentStates():(agent:string)=>AgentFaceState|undefined {
 const agents=useLive(live=>live.agents,undefined);
 return useCallback((agent:string)=>agents?.[agent],[agents]);
}
// Whether an Agent this page was drawn with was hidden from the reader while the page stayed open (#3467): the server
// drew it for them, and the sidebar's poll no longer lists it. An Agent never drawn was never theirs to lose.
export function useAgentLost(agent:string|undefined|null):boolean {
 const store=useContext(Now)?.store;
 return useSyncExternalStore(store?store.subscribe:noChange,
  ()=>!!store&&!!agent&&Object.hasOwn(store.first().agents,agent)&&!Object.hasOwn(store.get().agents,agent),()=>false);
}

// An Agent's tile in the sidebar (design-reference-orb: the sidebar tile): its face with the state dot, and a name for
// assistive technology and a tooltip that end with the state in words (#4436: no line of its own says it), all following
// the sidebar's poll. `named` is what comes before the state in the name: the Agent's, Main, New and the Agent's line.
export function AgentTile({agent,href,current:drawn,named,title,children}:{agent:string,href:string,current?:boolean,named:string[],title:string,children:ReactNode}) {
 // The tile of the Agent whose Team chat or private Conversation is open is the current one (app/shell-place).
 const place=useShellPlace(); const current=drawn??((place.chat||place.section==='team')&&place.agent===agent);
 const {t}=useI18n(); const state=useAgentState(agent); const shown=useShownState(agent);
 return <Link className="agent-tile" data-agent={agent} data-beside={`team/${agent}`} data-birth href={href} aria-current={current?'true':undefined} aria-label={[...named,t(faceStateWords[shown])].join(' · ')} title={`${title} · ${t(faceStateWords[shown])}`}>
  <AgentFace agent={agent} size={24} state={state} dot live/><span className="agent-tile__text">{children}</span>
 </Link>;
}

// The reader opened a place where an Agent may have failed (a Conversation), or an Agent's chat
// (`agent`): the failure there is seen by them and the Agent wakes for them (#699). It is told once the page has mounted,
// never while the page is drawn on the server or prefetched, and the sidebar asks again at once so the face follows. It
// is the sidebar's to tell: a part drawn outside the Shell has no faces of the sidebar to change, and tells nothing.
// An Agent's live face outside the sidebar that shows what its tile does (#700): the state the sidebar last read, with
// what the chat this person has open knows of it, as an empty chat's big face draws it. `drawn` is the state the page was
// drawn with, for before the sidebar's read.
export function SharedFace({agent,size,drawn,dot}:{agent:string|null|undefined,size:number,drawn?:AgentFaceState,dot?:boolean}) {
 return <AgentFace agent={agent} size={size} state={useAgentState(agent??'',drawn)} dot={dot} live/>;
}
// The words for that state beside such a face; `quietIdle` says nothing of an idle Agent (#4459).
export function SharedState({agent,drawn,quietIdle,className}:{agent:string,drawn:AgentFaceState,quietIdle?:boolean,className?:string}) {
 const {t}=useI18n(); const shown=useShownState(agent,drawn);
 if(quietIdle&&shown==='idle') return null;
 return <span className={className}>{t(faceStateWords[shown])}</span>;
}

export function OpenedHere({company,agent,place}:{company:string,agent?:string|null,place?:FailurePlace|null}) {
 const refresh=useSidebarRefresh();
 const opened=agent||place?JSON.stringify({company,...(agent?{agent}:{}),...(place?{place}:{})}):null;
 useEffect(()=>{
  if(!opened||!refresh) return;
  void fetch('/api/agent-face',{method:'POST',headers:{'content-type':'application/json'},body:opened,cache:'no-store'})
   .then(response=>response.ok?response.json():null).then(result=>{ if(result?.changed) refresh(); }).catch(()=>{});
 },[opened,refresh]);
 return null;
}
