'use client';
import { sideHost } from '@/lib/side-frame';
import { readOrder } from '@/lib/read-order';
import './command-search.css';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { useRouter } from 'next/navigation';
import { openPage } from '@/app/beside-store';
import { askPage } from '@/lib/page-asked';
import { useI18n } from '@/lib/i18n-client';
import { noChange } from '@/lib/hydrated';
import { locale } from '@/lib/i18n.mjs';
import { recentDay } from '@/lib/sidebar.mjs';
import { meant } from '@/addons/plan-board/public/meant.mjs';
import { useShellPlace } from './shell-place';
import { useCompanyHere } from './company-here';
import { named } from '@/lib/bidi';
import { shownName, useAgentRenames } from './agent-renames';
import { ShellIcon, type ShellIconName } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import { askChatFocus, askComposerFocus } from '@/lib/composer-focus';
import { goToWork, openOnBoard } from '@/lib/plan-board-open';
import { boxEntries, findInBox, firstChoice, fromMatch, keepRecent, matchSpan, perGroup, recentEntries, typedByName, workEntries, type BoxEntry, type BoxGroup } from '@/lib/command-search.mjs';
import { usePairs } from './beside-pairs';
import { PersonFace } from './person-face';
// The person's own Conversations, read by the Shell's server action (app/all-conversations-actions searchBoxConversations)
// and handed in, so this client module imports no server code. A hit inside messages (#1551) comes back as the
// Conversation's id and the Engine's snippet, from the Shell's searchBoxMessages; the title and the Agent are the ones
// its own read gave.
type BoxConversation={id:string,title:string,agent:string,agentName:string,at:string};
// A Member the box finds, as the Shell's server action reads them.
type BoxPerson=NonNullable<Awaited<ReturnType<typeof searchBoxPeople>>>[number];
type BoxMessage={id:string,snippet:string,message?:number};
// A message of a Team chat (#5082), of an Agent the server says the person is shown; `message` is its number in the chat's page.
type BoxTeamMessage={agent:string,message:number,who:string,at:string,snippet:string};
import type { searchBoxPeople } from './search-box-actions';
import { holdLeave } from './settings-draft';
import { useAppsSheet } from './apps-sheet-open';
import { useCompanyApps, useHeldApps } from './company-apps-read';
import { yearSaid } from '@/lib/work-date.mjs';
import { messageParam, seekWords } from '@/lib/team-chat-sought';

// The one search box (#1476, A148; design-reference-conversation/2-commands-skills-search.html, .pal): Ctrl K (⌘ K on a
// Mac), or the sidebar's search button, opens it over any page of the Company. It finds by name the person's own
// Conversations, the views they may open, the actions their Role may take and the settings pages their Role opens
// (lib/command-search.mjs), never anything they may not see. The input is a combobox over one listbox: ↑ ↓ move, Enter
// opens, Esc, Cancel or a press outside close it and give the focus back where it was. It is the browser's modal dialog,
// so the page behind it is inert and Tab stays inside it. It is drawn on the page's body, so it opens over Settings too,
// whose overlay makes the workspace inert; a question that holds the whole Shell (first run) keeps the key.

const opens=new Set<()=>void>();
const isMac=()=>typeof navigator!=='undefined'&&/Mac|iPhone|iPad|iPod/.test(navigator.userAgent||'');
// The top bar's two keys name what the reader's keyboard prints: Ctrl elsewhere, ⌘ on a Mac, and the server and first
// draw agree on Ctrl.
export const useMac=()=>useSyncExternalStore(noChange,isMac,()=>false);
// The top bar's search button opens the same box (#3701; design-reference-layout: topbar()'s "Search or jump to…").
export const openSearchBox=()=>{ const host=sideHost(); if(host) host.search(); else opens.forEach(open=>open()); };
export function SearchBoxButton() {
 const {t}=useI18n(); const mac=useMac();
 return <button type="button" className="top-search" id="btn-search" aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K" onClick={openSearchBox}><ShellIcon name="search"/><span className="top-search__t">{t('topSearch')}</span><kbd className="kbd" aria-hidden="true">{t(mac?'topSearchKeyMac':'topSearchKey')}</kbd></button>;
}

const groupLabel:Record<BoxGroup,string>={conversations:'searchGroupConversations',messages:'searchGroupMessages',views:'searchGroupViews',boards:'searchGroupBoards',cards:'searchGroupCards',tasks:'searchGroupTasks',people:'searchGroupPeople',pairs:'besidePairs',actions:'searchGroupActions',apps:'searchGroupApps',roles:'searchGroupRoles',settings:'searchGroupSettings'};
const kindLabel:Record<BoxGroup,string>={conversations:'searchKindConversation',messages:'searchKindConversation',views:'searchKindView',boards:'searchKindBoard',cards:'searchKindCard',tasks:'searchKindTask',people:'searchKindPerson',pairs:'besidePairKind',actions:'searchKindAction',apps:'searchKindApp',roles:'searchKindRole',settings:'searchKindSetting'};
// What is looked for among its likes, one result after another (#5370): the box opened again soon after one was opened has the
// words still, selected, with what they found. A place gone to by its name is not.
const lookedThrough:ReadonlySet<BoxGroup>=new Set(['conversations','messages','boards','cards','tasks']); const lookFor=2*60*1000;
const lookedAt=(company:string,words:string,row:string)=>({company,words,row,until:Date.now()+lookFor});
// Ctrl K by the key's place, so it also works on an Arabic keyboard (where that key types noon).
const searchKey=(event:KeyboardEvent)=>event.code==='KeyK'&&(event.ctrlKey||event.metaKey)&&!event.altKey&&!event.shiftKey&&!event.isComposing;

function Marked({name,words}:{name:string,words:string[]}) {
 const span=words.length?matchSpan(name,words[0]):null;
 if(!span) return <>{name}</>;
 return <>{name.slice(0,span[0])}<mark className="hl">{name.slice(span[0],span[1])}</mark>{name.slice(span[1])}</>;
}

type Work={kanban:{slug:string,name:string}[],tasks:{id:string,title:string,board?:{slug:string,name:string}}[],people:BoxPerson[]};
// Whether this opening's read of them is back: until it is, or when it failed, the box never says there is nothing.
type ReadState='reading'|'read'|'failed';
type PlanFound={q:string,failed?:boolean,boards:{id:string,name:string}[],cards:{id:string,name:string,archived?:boolean,list?:{name:string},board?:{name:string}}[]};
type Who={slug:string,company:string,person:string,role:string,writer:boolean,installOwner?:boolean,plan?:boolean,people?:(company:string)=>Promise<BoxPerson[]|null>,agents:{id:string,name:string,main:boolean}[],roles?:{id:string,name:string,words:string}[],conversations:(company:string)=>Promise<BoxConversation[]|null>,messages:(company:string,q:string)=>Promise<{items:BoxMessage[],team?:BoxTeamMessage[],away?:BoxConversation[],failed:boolean,older?:boolean}|null>};
export function CommandSearch(who:Who) {
 const {slug,company,person,role,writer,installOwner,plan=false,agents:drawnAgents,roles,conversations:readConversations,messages:readMessages,people:readPeople}=who;
 // A name saved at Settings' own address shows here at once (#3173); a read of the layout replaces these Agents.
 const renamed=useAgentRenames();
 const agents=useMemo(()=>drawnAgents.map(agent=>({...agent,name:shownName(renamed,agent.id,agent.name)})),[drawnAgents,renamed]);
 const {t}=useI18n(); const router=useRouter(); const place=useShellPlace(); const openApps=useAppsSheet();
 const lookingIn=useCompanyHere();
 const anchor=useRef<HTMLSpanElement>(null); const box=useRef<HTMLDialogElement>(null); const field=useRef<HTMLInputElement>(null); const list=useRef<HTMLDivElement>(null);
 const returnTo=useRef<HTMLElement|null>(null); const pressed=useRef(false);
 // Which opening the box is in: a read started by an earlier opening that comes back late is not this opening's.
 const [reads]=useState(()=>({conversations:readOrder(),work:readOrder(),people:readOrder(),messages:readOrder(),plan:readOrder(),archive:readOrder()}));
 const [open,setOpen]=useState(false); const [query,setQuery]=useState('');
 // The row a person moved to, by its id: rows that come in above it (a slower read's) never put another under Enter.
 const [selected,setSelected]=useState<string|null>(null);
 const [conversations,setConversations]=useState<BoxConversation[]|null|undefined>(undefined);
 // The Engine's hits inside messages, kept with the words they answer: typing on makes them another query's, not shown.
 // With them come the person's Conversations put away (#5304) that hold the words, in their name or in a message.
 const [messages,setMessages]=useState<{q:string,items:BoxMessage[],team:BoxTeamMessage[],away:BoxConversation[],failed:boolean,older?:boolean}|null>(null);
 // The work and the people (#3701): the Kanban boards and their Tasks, and the Members, read as the person each time the
 // box opens; the Plan board's boards and cards are the Add-on's own search, as the person types (as "In messages").
 const [work,setWork]=useState<Work>({kanban:[],tasks:[],people:[]});
 const [workRead,setWorkRead]=useState<{board:ReadState,people:ReadState}>({board:'reading',people:'reading'});
 const [planFound,setPlanFound]=useState<PlanFound|null>(null);
 // The archived Tasks of every board, by name (#5276): asked for once an opening, when words are typed, never as the box opens.
 const [archive,setArchive]=useState<{state:'unasked'|ReadState,tasks:Work['tasks']}>({state:'unasked',tasks:[]});
 const [kept,setKept]=useState<BoxEntry[]>([]);
 const recentKey=`gw-search-recent:${person}:${company}`;
 const looked=useRef<ReturnType<typeof lookedAt>|null>(null);

 // What a closing leaves to do: done as the dialog's `close` comes in, or first by an opening that beats it. Chrome sends
 // it at the next frame, so until then the dialog is shut while `open` still says otherwise.
 const shut=useCallback(()=>{ setOpen(false); setQuery(''); const back=returnTo.current; returnTo.current=null; if(back?.isConnected) back.focus(); },[]);
 const show=useCallback(()=>{
  if(open&&box.current?.open!==false) return;
  if(anchor.current?.closest('[inert]')) return;
  // Another dialog holds the page (the Apps sheet, a Card, Paperclip's Update ready or What's new): nothing is opened
  // under it, as "N" waits for it too. The phone drawer (#sidebar) is the one the box opens over.
  if(document.querySelector('dialog:modal, [role="dialog"]:not(#sidebar), [role="alertdialog"]')) return;
  // The box closed a moment ago is taken away first, so this is an opening like any other.
  if(open) flushSync(shut);
  returnTo.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
  const again=looked.current?.company===company&&Date.now()<looked.current.until?looked.current:null; looked.current=null;
  setQuery(again?.words??''); setSelected(again?.row??null);
  // What was found stands until this opening's reads take its place.
  if(!again) { setConversations(undefined); setMessages(null); setWork({kanban:[],tasks:[],people:[]}); setPlanFound(null); }
  try { setKept(JSON.parse(localStorage.getItem(recentKey)||'[]')); } catch { setKept([]); }
  setOpen(true);
  // Read every time it opens, so a Conversation renamed or started a moment ago is found.
  reads.conversations.fence(); reads.work.fence(); reads.people.fence(); reads.archive.fence();
  reads.conversations.ask(()=>readConversations(company),setConversations,{failed:()=>setConversations(null)});
  setWorkRead({board:'reading',people:readPeople?'reading':'read'}); setArchive(now=>({state:'unasked',tasks:again?now.tasks:[]}));
  reads.work.ask(signal=>fetch(`/api/board/every?company=${encodeURIComponent(company)}`,{cache:'no-store',signal}).then(async answer=>answer.ok?await answer.json() as {cards?:Work['tasks'],boards?:Work['kanban']}:null),
   read=>{ setWork(now=>({...now,kanban:read.boards??[],tasks:read.cards??[]})); setWorkRead(now=>({...now,board:'read'})); },{failed:()=>setWorkRead(now=>({...now,board:'failed'}))});
  if(readPeople) reads.people.ask(()=>readPeople(company),people=>{ setWork(now=>({...now,people})); setWorkRead(now=>({...now,people:'read'})); },{failed:()=>setWorkRead(now=>({...now,people:'failed'}))});
 },[company,open,shut,recentKey,readConversations,readPeople,reads]);
 const hide=useCallback(()=>{ const dialog=box.current; if(dialog?.open) dialog.close(); else setOpen(false); },[]);

 useEffect(()=>{
  opens.add(show);
  const keys=(event:KeyboardEvent)=>{
   if(!searchKey(event)) return;
   // gtmworks takes Ctrl K everywhere, the Message box included; pressed again it closes the box.
   event.preventDefault();
   if(box.current?.open) hide(); else show();
  };
  document.addEventListener('keydown',keys);
  return ()=>{ opens.delete(show); document.removeEventListener('keydown',keys); };
 },[show,hide]);

 // The box is put in the page only when it is opened (#2392): a box of its own at every page load was inserted into
 // the body as the page hydrated and could be taken for a node React did not draw. It opens once it is drawn.
 useEffect(()=>{ const dialog=box.current; if(open&&dialog&&!dialog.open) dialog.showModal(); },[open]);
 // The field is drawn once the box is open, and takes the focus then.
 useEffect(()=>{ if(open) { field.current?.focus(); field.current?.select(); } },[open]);

 // The Apps an Owner added to Connect apps, by name (#3028 review): the list Connect apps read, asked for only while the box is open.
 const heldApps=useHeldApps({company,person});
 const added=useMemo(()=>(heldApps??[]).filter(app=>app.source==='custom').map(app=>({key:app.key,name:app.name})),[heldApps]);
 const pool=useMemo(()=>[...boxEntries({slug,role,writer,installOwner,plan,agents,roles,added,t}),
  ...workEntries({slug,t,kanban:work.kanban,tasks:work.tasks,archived:archive.tasks,people:work.people,planBoards:planFound?.boards,planCards:planFound?.cards})],[slug,role,writer,installOwner,plan,agents,roles,added,t,work,archive.tasks,planFound]);
 const pairs=usePairs({person,company});
 // Every Conversation the box holds, those put away after the others and said to be, as an archived Task is.
 const away=messages?.away;
 const chats=useMemo(()=>{ const held=new Set(conversations?.map(chat=>chat.id)); return [...(conversations??[]).map(chat=>({...chat,archived:false})),...(away??[]).flatMap(chat=>held.has(chat.id)?[]:[{...chat,archived:true}])]; },[conversations,away]);
 const entries=useMemo(()=>[
  ...chats.map((chat):BoxEntry=>({group:'conversations',id:`conversation:${chat.id}`,name:chat.title,line:chat.agentName,href:`/c/${slug}/conversations/${chat.id}`,face:chat.agent,at:chat.at,archived:chat.archived})),
  ...pool,...pairs.entries,
 ],[chats,pool,slug,pairs.entries]);
 const wanted=query.trim();
 // The Engine's search starts at two characters, after a pause in typing (#1551): one read per pause, at once across the
 // profiles the person's Conversations are on (the Shell's action). A read that comes back for other words is not shown.
 const notice=[...wanted].length>=2?wanted:null;
 useEffect(()=>{
  if(!open||!notice) return;
  let leave=()=>{};
  const timer=setTimeout(()=>{ leave=reads.messages.ask(()=>readMessages(company,notice),found=>setMessages({q:notice,items:found.items??[],team:found.team??[],away:found.away??[],failed:found.failed,older:found.older}),{failed:()=>setMessages({q:notice,items:[],team:[],away:[],failed:true})}); },250);
  return ()=>{ leave(); clearTimeout(timer); };
 },[open,notice,company,readMessages,reads]);
 // The Plan board's own search (#1390), through its gate as the person, from the first letter typed, after a pause.
 const planQuery=plan&&wanted?wanted:null;
 useEffect(()=>{
  if(!open||!planQuery) return;
  let leave=()=>{};
  const timer=setTimeout(()=>{
   leave=reads.plan.ask(signal=>fetch(`/c/${slug}/plan/addon/api/search?${new URLSearchParams({q:planQuery,limit:String(perGroup),names:'1'})}`,{credentials:'same-origin',cache:'no-store',signal})
    .then(async answer=>answer.ok?await answer.json() as Omit<PlanFound,'q'>:null),
    found=>setPlanFound({q:planQuery,boards:found.boards??[],cards:found.cards??[]}),{failed:()=>setPlanFound({q:planQuery,failed:true,boards:[],cards:[]})});
  },250);
  return ()=>{ leave(); clearTimeout(timer); };
 },[open,planQuery,slug,reads]);
 // The archive is one list for the whole opening, so it is asked for once, after the same two letters and pause.
 const archiveDue=open&&!!notice&&archive.state==='unasked';
 useEffect(()=>{
  if(!archiveDue) return;
  const timer=setTimeout(()=>{
   setArchive(now=>({...now,state:'reading'}));
   reads.archive.ask(signal=>fetch(`/api/board/archive?every=1&company=${encodeURIComponent(company)}`,{cache:'no-store',signal}).then(async answer=>answer.ok?await answer.json() as {cards?:Work['tasks']}:null),
    read=>setArchive({state:'read',tasks:read.cards??[]}),{failed:()=>setArchive({state:'failed',tasks:[]})});
  },250);
  return ()=>clearTimeout(timer);
 },[archiveDue,company,reads]);
 const answered=messages&&messages.q===notice?messages:null;
 // Until this opening's read is back, a search that finds nothing else is not yet "nothing": it says it is still looking.
 const reading=conversations===undefined||(!!notice&&(!answered||archive.state==='unasked'||archive.state==='reading'))||workRead.board==='reading'||workRead.people==='reading'||(!!planQuery&&planFound?.q!==planQuery);
 const missed=workRead.board==='failed'||workRead.people==='failed'||archive.state==='failed'||(!!planQuery&&planFound?.q===planQuery&&!!planFound.failed);
 // What was typed names something, or is in a message; where it is neither, it is read on the other keyboard (#5334). A Latin
 // word may still be in a message being read, and Enter would open the wrong thing: it waits for that. Arabic is read at once.
 const asTyped=!!answered&&answered.items.length+answered.team.length>0||reading&&/[a-z]/i.test(wanted);
 const said=useMemo(()=>asTyped?wanted:meant(wanted,words=>findInBox(entries,words).items.length>0),[entries,wanted,asTyped]);
 const found=useMemo(()=>findInBox(entries,said),[entries,said]);
 // The hits are the person's own Conversations, drawn in today's title and Agent from their own read; one already under
 // Conversations by its name is not shown twice. The four shown are counted after that, so four names cannot hide the
 // only hit inside a message.
 const messageEntries=useMemo(()=>{
  const byId=new Map(chats.map(chat=>[chat.id,chat]));
  const named=new Set(found.items.filter(entry=>entry.group==='conversations').map(entry=>entry.id));
  const own=(answered?.items??[]).flatMap((hit):BoxEntry[]=>{
   const chat=byId.get(hit.id); if(!chat||named.has(`conversation:${chat.id}`)) return [];
   return [{group:'messages',id:`conversation:${chat.id}`,name:chat.title,line:fromMatch(hit.snippet,found.words[0]),href:`/c/${slug}/conversations/${chat.id}${hit.message===undefined?'':`?${messageParam}=${hit.message}`}`,...(hit.message===undefined?{}:{message:hit.message}),face:chat.agent,at:chat.at,archived:chat.archived}];
  }).slice(0,perGroup);
  // After them the Team chats' (#5082), as many as the server chose, each a message with who said it, under today's name of its Agent.
  const team=(answered?.team??[]).flatMap((hit):BoxEntry[]=>{
   const agent=agents.find(one=>one.id===hit.agent);
   return agent?[{group:'messages',id:`team-message:${hit.agent}:${hit.message}`,name:agent.name,line:fromMatch(hit.snippet,found.words[0]),said:{who:hit.who||t('teamChatMember'),message:hit.message},href:`/c/${slug}/team/${hit.agent}?${messageParam}=${hit.message}`,face:hit.agent,at:hit.at}]:[];
  });
  return [...own,...team];
 },[answered,chats,found,slug,agents,t]);
 // "In messages" sits right after Conversations, in the box's fixed order.
 const groups=useMemo(()=>{
  if(!wanted) return [];
  const at=found.groups.findIndex(({group})=>group==='conversations');
  const hitGroup=messageEntries.length?[{group:'messages' as const,items:messageEntries}]:[];
  return [...found.groups.slice(0,at+1),...hitGroup,...found.groups.slice(at+1)];
 },[wanted,found,messageEntries]);
 const recent=useMemo(()=>recentEntries(kept,entries),[kept,entries]);
 // The pairs of pages kept, and the one on screen to keep (#5172), are there before a word is typed.
 const items=useMemo(()=>wanted?groups.flatMap(({items:shown})=>shown):[...recent,...pairs.entries],[wanted,groups,recent,pairs.entries]);
 // The row highlighted holds until the words change or the person moves, though a slower read puts rows above it (#5174).
 // One that is not the name typed holds once every read is back (#5193, #5304): a message or a Plan card may still come above it.
 const choice=wanted&&!items.some(entry=>entry.id===selected)?firstChoice(items,said):undefined;
 if(choice&&(!reading||typedByName(choice,said))) setSelected(choice.id);
 const current=Math.max(0,items.findIndex(entry=>entry.id===(choice?.id??selected)));
 useEffect(()=>{ list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({block:'nearest'}); },[current,items]);

 // On the Settings page (#3812) and an Agent's own page (#4130) every way out asks the Agent's draft first, which keeps
 // the page and puts the focus on Save while a change is unsaved (app/settings-draft.ts).
 const onSettings=()=>!!document.querySelector('.sov-root, .ag-tabs');
 // The box closes first: Save, outside it, could not take the focus while it is open.
 const held=()=>{ if(!onSettings()) return false; returnTo.current=null; hide(); return holdLeave(t('settingsSaveFirst')); };
 const go=(entry:BoxEntry)=>{
  if(held()) return;
  if(wanted&&lookedThrough.has(entry.group)) looked.current=lookedAt(company,query,entry.id);
  // A pair of pages is kept in a list of its own (#5172).
  if(pairs.has(entry.id)) { returnTo.current=null; hide(); askPage(()=>pairs.take(entry.id)); return; }
  // A message is no page of its own to come back to, and what was said in it is not kept in the browser.
  if(!entry.said) try { localStorage.setItem(recentKey,JSON.stringify(keepRecent(recent,entry.group==='messages'?{id:entry.id}:entry))); } catch { /* storage off: Recent stays as it was */ }
  const sought=entry.said?.message??entry.message; if(sought!==undefined) seekWords(sought,wanted);
  // Opening something goes there; the focus is the page's, not the button's that opened the box.
  returnTo.current=null; hide();
  // An App opens Connect apps on its own page, over the page that is open (#3075).
  if(entry.app) { openApps?.(null,entry.app); return; }
  // What was said is read where it stands; any other chat is opened to write in it.
  if(entry.id==='action:new-chat') askComposerFocus(entry.href); else if(sought===undefined) askChatFocus(entry.href);
  // Work opens the board the person viewed last, asked now as the rail's own does (#4547).
  askPage(()=>{
   if(entry.id==='view:work'&&plan) { void goToWork(slug,address=>openPage(address,router.push)); return; }
   // A board or a card, while the Plan board is on screen, is opened by the board itself (#5009).
   if(!openOnBoard(entry.href)) router.push(entry.href);
  });
 };
 // No result: "Ask … about …" puts the words, unsent, in the Message box on the page and names its Agent (a
 // Conversation or a new chat with an Agent); on any other page it starts a new Conversation with the main Agent.
 const lead=agents.find(agent=>agent.main)??agents[0];
 const here=place.chat&&place.agent?agents.find(agent=>agent.id===place.agent):undefined;
 const asked=here??lead;
 const ask=()=>{
  if(held()) return;
  returnTo.current=null; hide();
  if(here) { askComposerFocus(location.pathname+location.search,wanted); return; }
  const href=`/c/${slug}/chat`;
  // A new chat with the main Agent may open its opening Conversation instead, on an Administrator's first visit.
  askComposerFocus(href,wanted,`/c/${slug}/conversations/`); openPage(href,router.push);
 };
 const clear=()=>{ setQuery(''); setSelected(null); field.current?.focus(); };

 // A Conversation's row says its Agent and its day, with its time at the end, as the sidebar's list does.
 const when=(entry:BoxEntry)=>{
  if(!entry.at||Number.isNaN(Date.parse(entry.at))) return null;
  const day=recentDay(entry.at);
  return {yesterday:day==='yesterday',day:t(day),time:new Date(entry.at).toLocaleString(locale,day==='earlier'?{day:'numeric',month:'short',...yearSaid(entry.at)}:{hour:'numeric',minute:'2-digit'})};
 };
 const lineOf=(entry:BoxEntry)=>{ if(entry.said) return entry.line??''; const at=when(entry); return [entry.line,at?.day].filter(Boolean).join(' · '); };
 const put=`${t('searchArchived')} · `;
 // The box looks in the Company in view alone, so a person in more than one is told where it found nothing (#5463).
 const nothing=lookingIn?named(t,'searchNothingIn',wanted,lookingIn):t('searchNothing',wanted);
 const words=(entry:BoxEntry,line:string)=>entry.group==='messages'?<Marked name={line} words={found.words}/>:line;
 const option=(entry:BoxEntry,index:number,line?:string)=><div key={entry.id} id={`pal-o${index}`} role="option" aria-selected={index===current} className="pal__item"
  title={[entry.name,entry.said?`${t('teamChat')} · ${entry.said.who}: ${line}`:line&&(entry.archived?put:'')+line].filter(Boolean).join(' · ')}
  onMouseDown={event=>event.preventDefault()} onMouseMove={()=>{ if(index!==current) setSelected(entry.id); }} onClick={()=>go(entry)}>
  <span className="pal__ic" aria-hidden="true">{entry.face?<AgentFace agent={entry.face} size={20}/>:entry.person?<PersonFace person={entry.person} name={entry.name}/>:<ShellIcon name={(entry.icon??'search') as ShellIconName}/>}</span>
  {entry.said?<span className="pal__t"><span className="pal__said"><bdi dir="auto">{entry.name}</bdi> <span className="pal__kind">{t('teamChat')}</span></span>
   <span className="pal__d pal__said"><bdi dir="auto" className="pal__who">{entry.said.who}</bdi><span>: </span><bdi dir="auto"><Marked name={line??''} words={found.words}/></bdi></span></span>
  :<span className="pal__t"><bdi dir="auto"><Marked name={entry.name} words={found.words}/></bdi>{line?<span className="pal__d" dir={entry.archived?undefined:'auto'}>{entry.archived?<>{put}<bdi dir="auto">{words(entry,line)}</bdi></>:words(entry,line)}</span>:null}</span>}
  {entry.at&&when(entry)&&<time className="pal__end" dateTime={entry.at}>{entry.said&&when(entry)?.yesterday?t('yesterday'):when(entry)?.time}</time>}
  <span className="pal__go wide-only" aria-hidden="true"><kbd className="kbd">↵</kbd></span>
 </div>;
 // A pair kept has the press that removes it at its end, beside the option, which holds no button of its own.
 const row=(entry:BoxEntry,index:number,line?:string)=>entry.group!=='pairs'?option(entry,index,line):<div key={entry.id} className="pal__row" role="presentation">{option(entry,index,line)}
  <button type="button" className="ibtn pal__x" aria-label={t('besidePairRemove',entry.name)} title={t('besidePairRemove',entry.name)} onClick={()=>{ pairs.remove(entry.id); field.current?.focus(); }}><ShellIcon name="x"/></button></div>;
 let body:ReactNode;
 let index=0;
 if(!wanted) body=<>{recent.length>0&&<div role="group" aria-labelledby="pal-recent"><p className="pal__label" id="pal-recent">{t('searchBoxRecent')}</p>
  {recent.map(entry=>option(entry,index++,[t(kindLabel[entry.group]),lineOf(entry)].filter(Boolean).join(' · ')))}</div>}
  {pairs.entries.length>0&&<div role="group" aria-labelledby="pal-pairs"><p className="pal__label" id="pal-pairs">{t('besidePairs')}</p>{pairs.entries.map(entry=>row(entry,index++))}</div>}</>;
 else body=groups.map(({group,items:shown})=><div key={group} role="group" aria-labelledby={`pal-g-${group}`}><p className="pal__label" id={`pal-g-${group}`}>{t(groupLabel[group])}</p>
  {shown.map(entry=>row(entry,index++,lineOf(entry)))}</div>);

 const keys=(event:React.KeyboardEvent<HTMLInputElement>)=>{
  if(event.nativeEvent.isComposing) return;
  if((event.key==='ArrowDown'||event.key==='ArrowUp')&&items.length) { event.preventDefault(); const n=items.length; setSelected(items[(current+(event.key==='ArrowDown'?1:-1)+n)%n].id); }
  else if(event.key==='Home'&&items.length&&!query) { event.preventDefault(); setSelected(null); }
  else if(event.key==='Enter'&&items[current]) { event.preventDefault(); go(items[current]); }
 };
 // Esc closes the box alone: a layer under it that closes on Escape (a sheet or a menu) never sees the key.
 const dialog=<dialog ref={box} className="gw pal" aria-label={t('search')}
  onKeyDown={event=>{ if(event.key!=='Escape'||event.nativeEvent.isComposing) return; event.preventDefault(); event.stopPropagation(); hide(); }}
  onMouseDown={event=>{ pressed.current=event.target===event.currentTarget; }}
  onMouseUp={event=>{ const outside=pressed.current&&event.target===event.currentTarget; pressed.current=false; if(outside) hide(); }}
  onClose={shut}>
  {open&&<AppsRead company={company} person={person}/>}
  {open&&<div className="pal__in-box">
   <div className="pal__top">
    <span className="pal__sic" aria-hidden="true"><ShellIcon name="search"/></span>
    <label className="sr-only" htmlFor="pal-q">{t('search')}</label>
    <input ref={field} id="pal-q" className="pal__in" type="text" role="combobox" autoComplete="off" spellCheck={false} dir={query?'auto':undefined}
     aria-expanded={items.length>0} aria-controls="pal-list" aria-autocomplete="list" aria-activedescendant={items.length?`pal-o${current}`:undefined}
     placeholder={t('searchBoxPlaceholder')} value={query} onChange={event=>{ setQuery(event.target.value); setSelected(null); }} onKeyDown={keys}/>
    <kbd className="kbd wide-only" aria-hidden="true">{t('searchKeyEscape')}</kbd>
    <button type="button" className="link-btn pal__cancel" onClick={hide}>{t('cancel')}</button>
   </div>
   <div className="pal__body">
    <div id="pal-list" role="listbox" aria-label={t('searchBoxResults')} ref={list}>{body}</div>
    {wanted&&!items.length&&!reading&&<div className="pal__empty"><strong dir="auto">{nothing}</strong><p>{t('searchNothingLine')}</p>
     <div className="pal__acts">{writer&&asked&&<button type="button" className="pal__ask" onClick={ask}><ShellIcon name="chat"/><span dir="auto">{t('searchAsk',asked.name,wanted)}</span></button>}
      <button type="button" className="link-btn" onClick={clear}>{t('settingsFindClear')}</button></div></div>}
    {conversations===null&&<p className="pal__note">{t('searchConversationsNotRead')}</p>}
    {wanted&&missed&&<p className="pal__note">{t('searchWorkNotRead')}</p>}
    {(answered?.failed||answered?.older)&&<p className="pal__note">{t(answered.failed?'searchMessagesNotRead':'searchTeamChatsOlder')}</p>}
    <p className={wanted&&!items.length&&reading?'pal__note':'sr-only'} role="status">{wanted?(items.length?t('searchBoxCount',items.length):reading?t('searchBoxReading'):nothing):''}</p>
   </div>
   <div className="pal__foot wide-only" aria-hidden="true">
    <span><kbd className="kbd">↑</kbd><kbd className="kbd">↓</kbd>{t('searchKeysMove')}</span>
    <span><kbd className="kbd">↵</kbd>{t('searchKeysOpen')}</span>
   </div>
  </div>}
 </dialog>;
 return <span ref={anchor} hidden>{open&&createPortal(dialog,document.body)}</span>;
}

// Asks for the Company's Apps (Connect apps' own read, kept for its few seconds) while the box is open, never at every page.
function AppsRead(reader:{company:string,person:string}) { useCompanyApps(reader,{shows:true,tests:false}); return null; }
