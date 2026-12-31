'use client';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react';
import { noChange, useHydrated } from '@/lib/hydrated';
import { useI18n } from '@/lib/i18n-client';
import { useShellPlace } from './shell-place';
import { useSidebarAsks, useSidebarChats, useSidebarRefresh } from './sidebar-live';
import { addSavedView, applySavedView, arrangeConversations, conversationsFiltered, defaultGroup, defaultRows, groupFolded, isQuiet, projectsFiltered, quietFirst, quietMore, removeSavedView, renameSavedView, standingCounts, standingOf, toggleGroup, waitsOnReader, updateSavedView, type ConversationGroup, type SavedView, type SidebarView } from '@/lib/sidebar.mjs';
import { ShellIcon } from '@/components/shell-icon';
import { dismissToast, toast } from './toast';
import { refreshOnceReached } from './refresh-reached';
import type { MoreMenuItem } from '@/app/more-menu';
import { markConversations } from './conversation-archive-actions';
import { publishStanding, publishUnread } from './unread-count';
import { usePlaces, type Moves } from './conversation-places';
import { RowOwner, RowStanding, RowWho, rowWords, snoozedUntil, useNow, type RowPlace } from './conversation-row';
import { ChatFacts, RowCard, useRowCard } from './conversation-card';
import { ChatRowLink, ChatRowMenu } from './conversation/linked-chat-row';
import { ConversationLabelsDialog, useConversationLabels, type ConversationLabel } from './conversation-labels';
import { ConversationSnoozeDialog } from './conversation-snooze';
import { SavedViewDialog, SavedViewsMenu } from './conversation-saved-views';
import { markStyle } from './projects';
import { useConversationArchive } from './conversation-archive';
import { useConversationRename } from './conversation-rename';
import { useProjects, useProjectsMissed, useShownProjects } from './projects';
import { FilterOn, FoldButton, ViewMenu, agentChoices, useSectionFold, useSidebarView, useViewActs, type ViewChoice } from './sidebar-view';
import { PersonFace, type PersonPhoto } from '@/app/person-face';
import { useConversationAddress } from './conversation-address';
import { leftAtWork } from './conversation/left-at';
import { shownName, useAgentRenames } from './agent-renames';
import { TryAgain } from './try-again';

// `tasksDone` (#1508, B12): its Agent finished its whole to-do list while it was unread; the row says so in its time's place.
// `agent` and `created` (#3426): whose it is and when it was started, for the person's own view of the list. `owner` with
// the other person's name and photo is another person's Conversation an Administrator lists (#3904). `status` is
// whether its Agent works on it or waits on the person (#1485), which Group by status orders by (#3905). `line` is the
// Engine session list's preview (#3906), shown under its Agent's head when its last words are not known. `labels` are the reader's own coloured
// labels on it (#3908). `snoozedUntil` is set while the reader's own snooze keeps it in the Snoozed group (#3909). `asks`
// and `last` are what it ended with (#4434): a question nobody answered yet, and its Agent's last words.
export type Chat={id:string,title:string,line?:string,at:string,created?:string,agent?:string,owner?:string,ownerName?:string,ownerPhoto?:string|null,pinned?:boolean,unread?:boolean,snoozedUntil?:string,status?:'running'|'waiting'|'idle',tasksDone?:boolean,asks?:boolean,last?:string,labels?:ConversationLabel[]};
// The projects the last read showed, each its Agent and its Conversations, kept in this browser (#3972) beside the
// Projects section's height (app/sidebar-projects.tsx): the server knows none of it, so it is read once hydrated, when the
// rows are first drawn. `now` is the read's, written down once it lands; null while it is on its way.
type ShownProjects={agent:string,conversations:string[]}[];
// Kept under the reader and the Company, so another person in this browser never has a row held out by it.
const shownKey=(person:string,company:string)=>`gw-projects-shown:${person}:${company}`;
function useHeldShown(person:string,company:string,now:ShownProjects|null):ShownProjects {
 const kept=useSyncExternalStore(noChange,()=>{ if(!company||!person) return null; try { return localStorage.getItem(shownKey(person,company)); } catch { return null; } },()=>null);
 const written=now?JSON.stringify(now):null;
 useEffect(()=>{ if(!company||!person||written===null) return; try { if(localStorage.getItem(shownKey(person,company))!==written) localStorage.setItem(shownKey(person,company),written); } catch { /* Nothing kept. */ } },[person,company,written]);
 return useMemo(()=>{
  try {
   const list:unknown=JSON.parse(kept??'[]');
   return Array.isArray(list)?list.flatMap(one=>one&&typeof one.agent==='string'&&Array.isArray(one.conversations)?[{agent:one.agent as string,conversations:(one.conversations as unknown[]).filter((id):id is string=>typeof id==='string')}]:[]):[];
  } catch { return []; }
 },[kept]);
}

const ownsChat=(chat:Chat,person?:string)=>!chat.owner||!person||chat.owner===person;
const labels:Record<string,string>={pinned:'conversationsPinned',today:'today',yesterday:'yesterday',thisWeek:'sbViewDayThisWeek',thisMonth:'sbViewDayThisMonth',older:'sbViewDayOlder',
 waiting:'sbViewStatusWaiting',finished:'sbViewStatusFinished',working:'sbViewStatusWorking',recent:'sbViewStatusRecent',snoozed:'sbViewSnoozed'};
// Whether a view is what the list opens on.
const isDefault=(view:SidebarView['conversations'])=>view.sort==='activity'&&view.group===defaultGroup&&view.then==='none'&&view.rows===defaultRows;
// A pin or mark the reader just changed is drawn so at once, while the list it was made over is the one shown: the
// sidebar's poll, asked again after each change, brings the next list, which holds it. `archived` takes the row out, and `back`
// is a row Undo put back that this list was read without (#4435).
type Marked={pinned?:boolean,unread?:boolean,snoozedUntil?:string|null,archived?:boolean,back?:Chat,over:Chat[]|null};

// The person's own Conversations in this company, by their newest message (#673), grouped by its local day (so the groups render after mount,
// in the browser's time zone, never the server's); the one search box finds any of them by its title (#1476). Each row's Done button and menu archive it (#674;
// design-reference-card: .thread-row, .thread-more) and its menu renames it (#881); an archived one leaves the list, which holds
// current ones only.
// The person's own view (#3426, app/sidebar-view): the head's view options sort the list by last activity, when each was
// started or its name; group it by status, as it opens (#4434: Waiting on you above Pinned, Finished, Working, Recent and
// Older), by day, by Agent, by project or not at all, Pinned staying on top in those; and filter it to the unread ones or to
// some Agents (lib/sidebar.mjs arrangeConversations). Every group carries its count and folds. While the pointer, the
// keyboard or an open menu is on the list its rows keep their places (usePlaces), so none moves under a press. A filter that hides rows says so in
// the head, with one press to clear it; the unread count still counts every unread Conversation. The head's chevron folds
// the list, which stays folded.
// Pinned and unread (#1479; design-reference-conversation/7-conversations-list.html): a pinned one sits in Pinned above the
// days; an unread one has its title in semibold, and the head counts what is unread with "Mark all as read", but where the
// groups by status each carry their own count. The
// row's menu pins and unpins it and marks it read or unread, each with Undo, as Done and Snooze have (#4435). The open Conversation is never unread:
// opening it reads it, a reply that lands while it is open is read as the poll sees it, and leaving it reads it once more,
// so only what arrives after the reader left marks it.
// A page whose read of them failed passes null (#776): the list shown last for this Company in this tab stays. The Shell is
// drawn again by a refresh, so the list is kept here, outside its components, and in the browser only: the server
// never draws a list from shared state, which could be another reader's. Keyed by the reader and the Company: another
// account signed in from another tab never gets this reader's list.
const shownLast=new Map<string,Chat[]>();
const markAtMost=500;
// How long after an act the focus may still move to the row it names (ms): a person who has moved on keeps their place.
const goesFor=5000;
const isAhead=(time:string)=>Date.parse(time)>Date.now();
// The activity time each Conversation was shown with (#3028): a read takes it, so it is never older than what it read,
// whichever clock timed that activity.
const shownAt=(list:Chat[]|null|undefined,ids:string[])=>Object.fromEntries((list??[]).filter(chat=>ids.includes(chat.id)).map(chat=>[chat.id,chat.at]));
const inBrowser=typeof window!=='undefined';
// What the reader's Conversations count to (#1479, #4434): how many are unread, how many wait on them and how many
// finished since they last read them.
const countsOf=(chats:Chat[],person:string)=>({unread:chats.filter(chat=>chat.unread&&ownsChat(chat,person)).length,...standingCounts(chats,person)});
// What the list last counted from its rows, the marks the reader just made drawn on them, and the read it made them over.
// ChatCounts takes it while that read is the latest one, so a press changes the counts at once, and they stay so where
// Inbox's panel then stands in the list's place (#5463).
type Counted=ReturnType<typeof countsOf>&{of:string,over:Chat[]|null};
let counted:Counted|null=null;
const counters=new Set<()=>void>();
function tellCounted(next:Counted) { counted=next; counters.forEach(counter=>counter()); }
const onCounted=(counter:()=>void)=>{ counters.add(counter); return ()=>{ counters.delete(counter); }; };

// The read mark the page makes by itself (#5250): through a route, whose address every build knows, so it goes on working
// on a page left open across an update. One that fails says nothing; the next activity asks again. Answers the ones marked.
const markReadHere=(company:string,person:string,chats:string[],shown:Record<string,string>):Promise<string[]>=>
 fetch('/api/conversation-read',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,person,chats,shown})})
  .then(async response=>{ const answer=response.ok?await response.json() as {done?:string[]}:null; return answer?.done??[]; }).catch(()=>[]);
// Tells the list, while it is drawn, that the chat just left has been read.
const leftReads=new Set<(chat:string)=>void>();
const onLeftRead=(reader:(chat:string)=>void)=>{ leftReads.add(reader); return ()=>{ leftReads.delete(reader); }; };
// Opening a Conversation reads it, and leaving it reads it again: its own reply, landed while it was open, is read. One left
// while its Turn is at work is not: this read is timed as the server gets it, and would take what the Turn ended with too.
function useOpenedRead({company,person,read,current}:{company:string,person:string,read:Chat[]|null,current?:string}) {
 const opened=useRef<string|undefined>(undefined);
 // The chats as last read, for the activity times a read takes (#3028): set before the read below, in the same commit.
 const readNow=useRef(read);
 useEffect(()=>{ readNow.current=read; },[read]);
 useEffect(()=>{
  const last=opened.current; opened.current=current; const left=last&&last!==current&&leftAtWork(last)?undefined:last;
  const ids=[...new Set([left,current].filter((id):id is string=>!!id))];
  if(!ids.length||!company) return;
  void markReadHere(company,person,ids,shownAt(readNow.current,ids)).then(done=>{ if(left&&left!==current&&done.includes(left)) leftReads.forEach(reader=>reader(left)); });
 },[current,company,person]);
 // A reply that lands in the open Conversation is read as the poll sees it.
 // Keyed by its last activity, so each newer reply the poll sees is read again.
 const openChat=current?read?.find(chat=>chat.id===current):undefined;
 const openReply=openChat?.unread?openChat.at:null;
 useEffect(()=>{ if(openReply&&current&&company) void markReadHere(company,person,[current],{[current]:openReply}); },[openReply,current,company,person]);
}

/** The counts of the reader's chats, told to the browser's tab and a phone's menu button from here alone, beside both of
 * the side's panels (app/shell.tsx), from what those panels read (#5463). The chat opened and the chat left are read from
 * here too, so one left for Inbox, which takes the list away, is read as one left for any other page is (#5470). */
export function ChatCounts({company,person,chats:drawn,current:here}:{company:string,person:string,chats:Chat[]|null,current?:string}) {
 const polled=useSidebarChats(); const read=polled!==undefined?polled:drawn;
 const place=useShellPlace(); const current=here??place.conversation;
 useOpenedRead({company,person,read:read??null,current});
 const of=`${person}:${company}`;
 if(read&&inBrowser) shownLast.set(of,read);
 const listed=read??(inBrowser?shownLast.get(of):undefined)??[];
 const held=useSyncExternalStore(onCounted,()=>counted,()=>null);
 // Until the list says, or once what it said is of an older read: the same rules on the read itself. The open one is never unread.
 const {unread,waiting,finished}=held?.of===of&&held.over===read?held
  :countsOf(listed.map(chat=>({...chat,unread:ownsChat(chat,person)&&chat.id!==current&&chat.unread})),person);
 useEffect(()=>{ publishUnread(unread); },[unread]);
 // What the phone's menu button says with the list closed (#4434), whatever the list's grouping and filter: the
 // Conversations that wait, and the Team chats that do.
 const asks=Object.keys(useSidebarAsks()??{}).length;
 useEffect(()=>{ publishStanding(waiting+asks,finished); },[waiting,asks,finished]);
 // Counts no longer drawn (another Company's page) count nothing.
 useEffect(()=>()=>{ publishUnread(0); publishStanding(0,0); },[]);
 return null;
}
export default function RecentChats({slug,company,person,chats:drawnChats,current:drawn,admin=false,writer=true,people=[]}:{slug:string,company:string,person:string,chats:Chat[]|null,current?:string,admin?:boolean,writer?:boolean,people?:readonly PersonPhoto[]}) {
 const place=useShellPlace(); const current=drawn??place.conversation;
 // The Shell's list until the sidebar's poll has read them again (#789: a page move does not draw the Shell again).
 const polled=useSidebarChats(); const read=polled!==undefined?polled:drawnChats;
 // A Conversation opened that the list does not hold (one just started, an older one) asks the poll at once, so a new
 // chat joins the list as the page opens on it.
 const refresh=useSidebarRefresh(); const missing=!!current&&!!read&&!read.some(chat=>chat.id===current);
 const asked=useRef<string|null>(null);
 useEffect(()=>{ if(!missing||!current||asked.current===current) return; asked.current=current; refresh?.(); },[missing,current,refresh]);
 const {t}=useI18n();
 const shownKey=`${person}:${company}`;
 if(read&&inBrowser) shownLast.set(shownKey,read);
 const listed=read??(inBrowser?shownLast.get(shownKey):undefined)??null;
 const {chats,mark,change,undo,row,dialogs,moves,menuOpen}=useChatRows({slug,company,listed,read:read??null,current,person});
 const unread=chats?chats.filter(chat=>chat.unread&&ownsChat(chat,person)):[];
 // What ChatCounts says while this list's read is the latest one.
 const counts=countsOf(chats??[],person);
 useEffect(()=>{ tellCounted({of:shownKey,over:read??null,unread:counts.unread,waiting:counts.waiting,finished:counts.finished}); },[shownKey,read,counts.unread,counts.waiting,counts.finished]);
 // A chat ChatCounts read as it was left is drawn read at once, before the next poll says so.
 useEffect(()=>onLeftRead(chat=>mark([chat],{unread:false})),[mark]);
 const browser=useHydrated();
 // A Conversation in a project the sidebar shows is listed under it (app/sidebar-projects.tsx), not here (#1497).
 const placed=useShownProjects();
 const {view,change:changeView,agents}=useSidebarView(); const acts=useViewActs(); const {folded}=useSectionFold('conversations');
 const {labels:allLabels,state:labelsState}=useConversationLabels();
 const [savingView,setSavingView]=useState(false); const [renamingView,setRenamingView]=useState<SavedView|null>(null);
 const newViewId=()=>typeof crypto!=='undefined'&&typeof crypto.randomUUID==='function'?crypto.randomUUID():`view-${Date.now()}-${Math.random().toString(36).slice(2)}`;
 const saveView=(name:string)=>{ const id=newViewId(),seen=view.conversations; changeView(was=>addSavedView(was,name,id,seen)); };
 const renameView=(id:string,name:string)=>changeView(was=>renameSavedView(was,id,name));
 const applyView=(id:string)=>changeView(was=>applySavedView(was,id,{people:people.map(one=>one.id),labels:labelsState==='read'?allLabels.map(one=>one.id):null}));
 const updateView=(saved:SavedView)=>{ const seen=view.conversations; changeView(was=>updateSavedView(was,saved.id,seen)); toast(t('sbViewSavedUpdated',saved.name),{icon:'check'}); };
 const deleteView=(saved:SavedView)=>{ changeView(was=>removeSavedView(was,saved.id)); toast(t('sbViewSavedDeleted',saved.name),{icon:'trash'}); };
 const savedTop=(close:()=>void)=><SavedViewsMenu views={view.saved} close={close} save={()=>setSavingView(true)} apply={applyView} rename={setRenamingView} update={updateView} remove={deleteView}/>;
 const projects=useProjects();
 const readAll=async()=>{ const done=await change(unread.map(chat=>chat.id),'read',true); if(done) toast(t('conversationsMarkedReadToast',done.length),{icon:'readAll',action:undo(done,'read',false)}); };
 const conversations=view.conversations;
 const setConversations=(part:Partial<typeof conversations>)=>changeView(was=>({...was,conversations:{...was.conversations,...part}}));
 // Grouped by project, the list holds every Conversation under its project; otherwise one a project of the Projects
 // section holds is listed there (app/sidebar-projects.tsx), not here (#1497). A project that section does not show (the
 // section hidden, or the project left out by its filter) leaves its Conversations here, so none is lost (#3426).
 // While the projects are read again (#3972), the projects the last read in this browser showed stand in for them, as
 // the Projects section holds the height it last had (app/sidebar-projects.tsx): no Conversation of one leaves from above
 // a row when the read lands. A read that fails lets them go, so none is lost.
 const missed=useProjectsMissed();
 const shownNow=projects?.read?placed.map(project=>({agent:project.agent,conversations:project.conversations})):null;
 const heldShown=useHeldShown(person,company,shownNow);
 const shown=shownNow??(missed?[]:heldShown);
 const underProjects=projects&&!view.sections.hidden.includes('projects')?shown.filter(project=>!projectsFiltered(view)||view.projects.agents.includes(project.agent)):[];
 const grouped=new Set(underProjects.flatMap(project=>project.conversations));
 const now=useNow();
 // Labels that could not be read hide no Conversation and name no group (#4231): the list is arranged without them until they are.
 const arrangedBy=labelsState!=='failed'?view:{...view,conversations:{...conversations,labels:[],group:conversations.group==='label'?defaultGroup:conversations.group,then:conversations.then==='label'?'none' as const:conversations.then}};
 // One in a project also stands in Waiting on you while it waits (#4434).
 const inList=!chats?[]:conversations.group==='project'?chats:chats.filter(chat=>!grouped.has(chat.id)||arrangedBy.conversations.group==='status'&&waitsOnReader(chat,person));
 const arranged=arrangeConversations(inList,arrangedBy,{now,agents,people,person,projects:placed,projectOf:(id:string)=>placed.find(project=>project.conversations.includes(id))??null,labels:allLabels});
 const {groups,onList}=usePlaces([...arranged.groups,...(arranged.snoozed.length?[{key:'snoozed',items:arranged.snoozed}]:[])],
  JSON.stringify([company,{...arrangedBy.conversations,folded:null},allLabels.map(one=>one.id),[...grouped]]),{moves,menuOpen,current});
 // How many rows of a quiet group (Recent, Older) show, by the group; one folded starts short again.
 const [more,setMore]=useState<Record<string,number>>({});
 const filtered=conversationsFiltered(view);
 const togglePerson=(id:string,on:boolean)=>changeView(was=>{ const chosen=was.conversations.people; const next=on?[...chosen.filter(one=>one!==id),id]:chosen.filter(one=>one!==id);
  return {...was,conversations:{...was.conversations,everyone:false,people:next}}; });
 const toggleLabel=(id:string,on:boolean)=>changeView(was=>{ const chosen=was.conversations.labels; const next=on?[...chosen.filter(one=>one!==id),id]:chosen.filter(one=>one!==id);
  return {...was,conversations:{...was.conversations,labels:next}}; });
 const sortWords={activity:'sbViewSortActivity',created:'sbViewSortCreated',name:'sbViewSortName'} as const;
 const groupWords={day:'sbViewGroupDay',status:'sbViewGroupStatus',label:'sbViewGroupLabel',agent:'sbViewGroupAgent',person:'sbViewGroupPerson',project:'sbViewGroupProject',none:'sbViewGroupNone'} as const;
 const thenWords={day:'sbViewThenDay',status:'sbViewThenStatus',label:'sbViewThenLabel',agent:'sbViewThenAgent',person:'sbViewThenPerson',project:'sbViewThenProject',none:'sbViewGroupNone'} as const;
 const rowsWords={one:'sbViewRowsOne',two:'sbViewRowsTwo'} as const;
 const groupChoices:readonly ('day'|'status'|'label'|'agent'|'person'|'project'|'none')[]=['status','day','agent','label',...(admin?['person'] as const:[]),...(projects?['project'] as const:[]),'none'];
 const thenChoices=groupChoices.filter(one=>one==='none'||one!==conversations.group);
 const peopleChoices:ViewChoice[]=!admin?[]:[
  {key:'me',heading:t('sbViewPeople'),label:t('sbViewPeopleMe'),checked:!conversations.everyone&&!conversations.people.length,run:()=>setConversations({everyone:false,people:[]})},
  {key:'everyone',label:t('sbViewPeopleEveryone'),checked:conversations.everyone,run:()=>setConversations({everyone:true,people:[]})},
  ...people.map(one=>{ const on=!conversations.everyone&&conversations.people.includes(one.id);
   return {key:one.id,label:one.name,checked:on,run:()=>togglePerson(one.id,!on)}; })];
 const labelChoices:ViewChoice[]=allLabels.map((one,index)=>({key:`label:${one.id}`,heading:index===0?t('labels'):undefined,label:one.name,checked:conversations.labels.includes(one.id),run:()=>toggleLabel(one.id,!conversations.labels.includes(one.id))}));
 const menu=<ViewMenu label={t('sbViewConversations')} on={filtered||!isDefault(conversations)} acts={acts} top={savedTop} groups={[
  {key:'sort',label:t('sbViewSort'),kind:'radio',choices:(['activity','created','name'] as const).map(sort=>({key:sort,label:t(sortWords[sort]),checked:conversations.sort===sort,run:()=>setConversations({sort})}))},
  // By project only where the reader has projects (app/projects.tsx): a Viewer's list has none to group under. By person
  // only for an Administrator (#3904).
  {key:'group',label:t('sbViewGroup'),kind:'radio',choices:groupChoices.map(group=>({key:group,label:t(groupWords[group]),checked:conversations.group===group,run:()=>setConversations({group})}))},
  // Then by is the second group under each outer group, different from the first (#3910).
  {key:'then',label:t('sbViewThen'),kind:'radio',choices:thenChoices.map(then=>({key:`then:${then}`,label:t(thenWords[then]),checked:conversations.then===then,run:()=>setConversations({then})}))},
  {key:'rows',label:t('sbViewRows'),kind:'radio',choices:(['one','two'] as const).map(rows=>({key:rows,label:t(rowsWords[rows]),checked:conversations.rows===rows,run:()=>setConversations({rows})}))},
  {key:'filter',label:t('sbViewFilter'),kind:'check',choices:[{key:'unread',label:t('sbViewUnread'),checked:conversations.unread,run:()=>setConversations({unread:!conversations.unread})},
   ...agentChoices(agents,conversations.agents,toggle=>changeView(was=>({...was,conversations:{...was.conversations,agents:toggle(was.conversations.agents)}}))),...peopleChoices,...labelChoices]},
 ]}/>;
 const savedDialogs=<>
  {savingView&&<SavedViewDialog title={t('sbViewSaveTitle')} submit={t('sbViewSaveGo')} done={name=>{ setSavingView(false); if(name) saveView(name); }}/>}
  {renamingView&&<SavedViewDialog title={t('sbViewRenameTitle')} submit={t('sbViewRenameGo')} initial={renamingView.name} done={name=>{ const one=renamingView; setRenamingView(null); if(name&&one&&name!==one.name) renameView(one.id,name); }}/>}
 </>;
 const head=<div className="lhead">
  <h2 className="lhead__t" id="lbl-conversations">{t('conversations')}</h2>
  {!!unread.length&&(folded||arrangedBy.conversations.group!=='status')&&<span className="lcount" title={t('conversationsUnread',unread.length)}><span aria-hidden="true">{unread.length}</span><span className="sr-only">{t('conversationsUnread',unread.length)}</span></span>}
  <FoldButton section="conversations" name={t('conversations')} controls="sb-conversations"/>
  {!!unread.length&&<button type="button" className="ibtn sb-viewbtn" aria-label={t('conversationsMarkAllReadNamed',unread.length)} title={t('conversationsMarkAllRead')} onClick={()=>void readAll()}><ShellIcon name="check"/></button>}
  {menu}
 </div>;
 // A filter that hides rows says so under the head, with one press to clear it (folded, the head alone shows).
 const notice=filtered&&!folded?<div className="sb-filterline"><FilterOn hidden={arranged.hidden} clear={()=>setConversations({unread:false,agents:[],everyone:false,people:[],labels:[]})}/></div>:null;
 // The head is drawn whatever the list holds: its view options open Customize, which may be the one way back to a section.
 if(!chats) return <>{head}{savedDialogs}<p className="sb-empty"><span>{t('sidebarNotRead')}</span>{refresh&&<> <TryAgain again={refresh}/></>}</p></>;
 if(!chats.length) return <>{head}{savedDialogs}<p className="sb-empty">{writer?t('noChatsYet'):t('noChatsYetViewer')}</p></>;
 if(!browser||folded) return <>{head}{notice}{dialogs}{savedDialogs}</>;
 const named=(group:{key:string,name?:string})=>labels[group.key]?t(labels[group.key]):group.key==='project:'?t('sbViewNoProject'):group.key==='label:'?t('sbViewNoLabel'):group.name||'';
 // A group: its head, which says its name and how many it holds and folds it, and its rows, or the groups inside it.
 const draw=(group:ConversationGroup<Chat>,id:string,under:string|null=null)=>{
  const {key}=group; const place:RowPlace={key,under}; const bare=key==='all'; const shut=!bare&&groupFolded(view,key,under);
  const ownerId=key.startsWith('person:')?key.slice('person:'.length):null; const owner=ownerId?people.find(one=>one.id===ownerId):undefined;
  const count=group.groups?new Set(group.groups.flatMap(inner=>inner.items.map(chat=>chat.id))).size:group.items.length;
  const spot=under===null?key:`${under}>${key}`; const room=isQuiet(view,key,under)?more[spot]??quietFirst:Infinity;
  const fold=()=>{ setMore(was=>({...was,[spot]:quietFirst})); changeView(was=>toggleGroup(was,key,under)); };
  // By the keyboard the focus goes on to the first row shown: the button may be gone.
  const showMore=(event:MouseEvent<HTMLButtonElement>)=>{
   const list=event.currentTarget.previousElementSibling; const at=list?.children.length??0;
   setMore(was=>({...was,[spot]:room+quietMore}));
   if(event.detail===0) window.setTimeout(()=>list?.children[at]?.querySelector('a')?.focus());
  };
  return <div key={key} className={`thread-group${under!==null?' thread-group--inner':''}${ownerId?' thread-group--person':''}${key==='pinned'?' thread-group--pin':''}`} data-group={key} data-under={under??undefined}>
   {!bare&&<h3 className="thread-head"><button type="button" className="thread-head__fold" aria-expanded={!shut} aria-controls={shut||group.groups?undefined:`${id}-body`} title={t(shut?'sbViewUnfold':'sbViewFold',named(group))} onClick={fold}>
    {ownerId&&<PersonFace person={ownerId} name={group.name||owner?.name||''} photo={owner?.photo} size={18}/>}{key.startsWith('label:')&&group.color&&<span className="sb-label-mark" style={markStyle(group.color)} aria-hidden="true"/>}
    <span className="sb-label" id={id}><bdi>{named(group)}</bdi></span> <span className="thread-head__n">{count}</span><ShellIcon name="chevronDown"/></button></h3>}
   {!shut&&(group.groups?group.groups.map((inner,index)=>draw(inner,`${id}-${index}`,key))
    :<><ul id={`${id}-body`} aria-labelledby={bare?'lbl-conversations':id}>{group.items.slice(0,room).map(chat=><li key={chat.id} className="thread-row">{row(chat,place)}</li>)}</ul>
     {group.items.length>room&&<button type="button" className="thread-showmore" aria-describedby={id} onClick={showMore}>{t('sbViewShowMore')}</button>}</>)}
  </div>;
 };
 return <>{head}{notice}<div id="sb-conversations" {...onList}>{groups.map(group=>draw(group,`sb-group-${group.key.replace(/[^\w-]/g,'_')}`))}
  {!groups.length&&<p className="sb-empty">{t('sbViewNoMatch')}</p>}</div>{dialogs}{savedDialogs}</>;
}

/**
 * A list of the reader's Conversations as the sidebar draws it: each with the reader's own marks (a pin or a read just
 * changed is drawn at once, while the list it was made over is shown), and the row each draws, its title linked and its
 * menu pinning, reading, renaming and archiving it. The flat list here and a project's Conversations in the sidebar
 * (app/sidebar-projects.tsx, #1497) draw the same row. The open Conversation is never unread.
 */
export function useChatRows({slug,company,listed,read,current,person}:{slug:string,company:string,listed:Chat[]|null,read:Chat[]|null,current?:string,person?:string}) {
 const {t}=useI18n(); const refresh=useSidebarRefresh(); const {view,agents}=useSidebarView(); const two=view.conversations.rows==='two'; const now=useNow(); const renamed=useAgentRenames();
 const {labels:allLabels,marks}=useConversationLabels(); const [labeling,setLabeling]=useState<Chat|null>(null); const [snoozing,setSnoozing]=useState<Chat|null>(null);
 const [marked,setMarked]=useState<Record<string,Marked>>({});
 const over=read;
 // The list shown when a change lands: a mark is made over it, and drawn while it is the one shown.
 const shownNow=useRef(over);
 useEffect(()=>{ shownNow.current=over; },[over]);
 const mark=useCallback((ids:string[],change:Omit<Marked,'over'>)=>setMarked(was=>{ const now=shownNow.current; return {...was,...Object.fromEntries(ids.map(id=>[id,{...(was[id]?.over===now?was[id]:{}),...change,over:now}]))}; }),[]);
 // The marks stay the reader's own Conversations only (#3904): another person's row shows no pin or unread dot.
 // While a row's menu is open the list is drawn as it was (#4138): a Conversation that answers moves to the top, or from
 // Yesterday to Today, and its row would take the open menu with it.
 const [menu,setMenu]=useState<{of:string,listed:Chat[]|null,over:Chat[]|null}|null>(null);
 // A mark is drawn over the list it was made over, also while a menu holds that list and a newer one has been read (#4435).
 const stands=(one?:Marked)=>!!one&&(one.over===over||!!menu&&one.over===menu.over);
 // Each row's link as this list draws it now, and the one whose menu closed last: the held list let go may draw that row again
 // in another group, and the focus its menu gave back would be gone with the old one (#4162).
 const links=useRef(new Map<string,HTMLAnchorElement>()); const closed=useRef<{of:string,link?:HTMLAnchorElement}|null>(null);
 const [moves,setMoves]=useState<Moves>({count:0,ids:[]});
 // A row the reader moved themselves (a pin, a snooze) keeps the focus it had where it stands now.
 const moved=(ids:string[])=>{
  const of=ids.find(id=>links.current.get(id)?.closest('.thread-row')?.contains(document.activeElement));
  if(of) closed.current={of,link:links.current.get(of)};
  setMoves(was=>({count:was.count+1,ids}));
 };
 const menuTurned=(of:string,on:boolean)=>{ closed.current=on?null:{of,link:links.current.get(of)}; setMenu(was=>on?{of,listed:was?was.listed:listed,over:was?was.over:over}:was?.of===of?null:was); };
 useEffect(()=>{
  const last=closed.current; if(menu||!last) return;
  closed.current=null;
  // After the press that closed it: one on something that takes the focus keeps it there.
  window.setTimeout(()=>{ const link=links.current.get(last.of); if(link!==last.link&&document.activeElement===document.body) link?.focus(); });
 },[menu,moves]);
 const base=menu?menu.listed:listed;
 const back=Object.values(marked).flatMap(one=>one.back&&stands(one)&&!base?.some(chat=>chat.id===one.back!.id)?[one.back]:[]);
 const chats=(base&&back.length?[...base,...back]:base)?.flatMap(chat=>{ const held=stands(marked[chat.id])?marked[chat.id]:undefined; const mine=ownsChat(chat,person);
  const labels=(marks[chat.id]??[]).flatMap(id=>{ const label=allLabels.find(one=>one.id===id); return label?[label]:[]; });
  const until=held&&'snoozedUntil' in held?held.snoozedUntil:chat.snoozedUntil;
  return held?.archived?[]:[{...chat,pinned:mine&&(held?.pinned??!!chat.pinned),unread:mine&&chat.id!==current&&(held?.unread??!!chat.unread),labels,snoozedUntil:until||undefined}]; })??null;
 const address=useConversationAddress(slug);
 // Where the focus goes once the rows are drawn again (#4435): from a row the keyboard took off its place (Done, a snooze) to
 // the row after it, and back to a row that Undo brought back. Only while nothing else has taken it, and not much later.
 const goes=useRef<{of:string,link?:HTMLAnchorElement,before:number}|null>(null);
 const goOn=(id:string)=>{
  const own=links.current.get(id); if(!own||!document.activeElement?.matches(':focus-visible')) return;
  const rows=[...(own.closest('section')??document).querySelectorAll<HTMLAnchorElement>('.thread-row > a.thread-item')]; const at=rows.indexOf(own);
  const link=rows[at+1]??rows[at-1]; if(link) goes.current={of:id,link,before:performance.now()+goesFor};
 };
 const comeBack=(id:string)=>{ goes.current={of:id,before:performance.now()+goesFor}; };
 useEffect(()=>{
  const to=goes.current; if(!to) return;
  if(performance.now()>to.before) { goes.current=null; return; }
  const link=to.link??links.current.get(to.of);
  if(document.activeElement!==document.body||!link?.isConnected) return;
  goes.current=null; link.focus();
 });
 // Done takes the row out at once, and Undo puts it back as it was, pin and unread mark included; the poll then says the same.
 const outs=useRef(new Map<string,Chat>());
 const {archive,confirm}=useConversationArchive(company,(ids,archived)=>{
  for(const id of ids) { if(archived) goOn(id); else comeBack(id); mark([id],archived?{archived}:{archived,back:outs.current.get(id)}); }
  if(!archived) moved(ids);
  refresh?.();
 });
 const {rename,dialog}=useConversationRename(company);
 // One change to the reader's own marks: drawn at once, written on their rows, then the poll is asked again. Undo puts
 // back exactly the Conversations that changed.
 const undo=(ids:string[],kind:'pin'|'read',on:boolean)=>({label:t('boardUndo'),undoes:true as const,run:()=>{ void change(ids,kind,on); }});
 // The action takes 500 at a time (markConversations), so a longer list goes in parts; a part that fails says so, and
 // the ones that changed stay changed and are what Undo puts back.
 const change=async(ids:string[],kind:'pin'|'read',on:boolean)=>{
  const done:string[]=[]; let failed=false;
  for(let from=0;from<ids.length;from+=markAtMost) {
   const part=ids.slice(from,from+markAtMost);
   const answer=await markConversations(company,kind,part,on,kind==='read'&&on?shownAt(listed,part):{}).catch(()=>null);
   // A part the action changed only some of (an Agent the reader no longer sees) counts as failed for the rest.
   if(answer?.state==='done') { done.push(...answer.done); if(answer.done.length<part.length) failed=true; } else failed=true;
  }
  if(done.length) { mark(done,kind==='pin'?{pinned:on}:{unread:!on}); if(kind==='pin') moved(done); refresh?.(); }
  // Nothing changed: say so. Some changed: say how many, with Undo for those; the caller's own line is not said.
  if(failed&&!done.length) { toast(t('conversationMarkFailed'),{icon:'x'}); return null; }
  if(failed) { toast(t('conversationsPartlyMarked',done.length),{icon:'x',action:undo(done,kind,!on)}); return null; }
  return done;
 };
 // Snoozes it, or unsnoozes it (`until` null). `back`: an Undo, which puts back what the row was when it was pressed.
 // Answers whether the dialog that asked is done with: one whose answer was lost is, since the snooze may stand (#4217).
 const setSnooze=async(chat:Chat,until:string|null,back=false)=>{
  const response=await fetch('/api/conversation-snooze',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,person,chats:[chat.id],until})}).catch(()=>null);
  const answer=await response?.json().catch(()=>null) as {done?:unknown}|null|undefined;
  if(!response||!answer) { toast(t('conversationArchiveUnknown'),{icon:'alert'}); refreshOnceReached(()=>refresh?.()); return true; }
  if(!response.ok||!Array.isArray(answer.done)||!answer.done.includes(chat.id)) { toast(t('conversationSnoozeFailed'),{icon:'x'}); return false; }
  const hides=until&&isAhead(until)?until:null;
  if(back) comeBack(chat.id); else if(hides) goOn(chat.id);
  mark([chat.id],hides?{snoozedUntil:hides,unread:false}:{snoozedUntil:null,...(back?{unread:!!chat.unread}:{})}); moved([chat.id]);
  refresh?.();
  // Its time before: the one it was snoozed to, or else its last activity, a time already past, which leaves it out of
  // Snoozed at the place and the unread mark it had, also when an earlier snooze is what had put it there.
  const was=chat.snoozedUntil??(isAhead(chat.at)?null:chat.at);
  toast(hides?snoozedUntil(t,hides,new Date()):t('conversationUnsnoozedToast'),{icon:'clock',...(back?{}:{action:{label:t('boardUndo'),undoes:true,run:()=>{ dismissToast(); void setSnooze(chat,was,true); }}})});
  return true;
 };
 const unsnooze=(chat:Chat)=>setSnooze(chat,null);
 const pin=async(chat:Chat,on:boolean)=>{ const done=await change([chat.id],'pin',on); if(done) toast(t(on?'conversationPinnedToast':'conversationUnpinnedToast'),{icon:on?'pin':'unpin',action:undo(done,'pin',!on)}); };
 const readOne=async(chat:Chat,on:boolean)=>{ const done=await change([chat.id],'read',on); if(done) toast(t(on?'conversationMarkedReadToast':'conversationMarkedUnreadToast'),{icon:on?'markRead':'unread',action:undo(done,'read',!on)}); };
 const card=useRowCard(!!menu);
 const nameOf=(chat:Chat)=>{ const known=agents.find(one=>one.id===chat.agent); return known&&shownName(renamed,known.id,known.name); };
 const facts=(chat:Chat,id:string)=><ChatFacts chat={chat} agent={nameOf(chat)} person={person} now={now} id={id}/>;
 const rested=card.shown; const restedOn=rested&&chats?.find(chat=>chat.id===rested.of);
 // A row, in a group or under its project (no `place`): two lines, its title and then who it is and how it stands
 // (app/conversation-row.tsx, #4434), or one line with how it stands at its end.
 const row=(chat:Chat,place:RowPlace={key:''})=>{ const here=chat.id===current; const mine=ownsChat(chat,person); const marks:MoreMenuItem[]=!mine?[]:[
  chat.pinned?{key:'unpin',icon:'unpin',label:t('conversationUnpin'),run:()=>void pin(chat,false)}:{key:'pin',icon:'pin',label:t('conversationPin'),run:()=>void pin(chat,true)},
  chat.unread?{key:'read',icon:'markRead',label:t('conversationMarkRead'),run:()=>void readOne(chat,true)}
   :{key:'unread',icon:'unread',label:t('conversationMarkUnread'),note:here?t('conversationMarkUnreadHere'):undefined,off:here,run:()=>void readOne(chat,false)}];
  const done=()=>{ outs.current.set(chat.id,chat); void archive([{id:chat.id,title:chat.title}]); };
  const snoozed=!!chat.snoozedUntil;
  const agentName=nameOf(chat);
  // What the card says that the row's own words do not, so a screen reader hears each once.
  const words=two?rowWords(chat,place):undefined;
  const describedBy=restedOn?.id===chat.id?[(!two||words)&&agentName&&`${card.id}-agent`,chat.last&&words!==chat.last&&`${card.id}-last`].filter(Boolean).join(' ')||undefined:undefined;
  const doors=card.doors(chat.id);
  const standing=<RowStanding chat={chat} place={place} person={person} now={now}/>;
  const labelMarks=!!chat.labels?.length&&<span className="thread-labels">{chat.labels.map(label=><span key={label.id} className="thread-label-mark" role="img" aria-label={label.name} title={label.name} style={markStyle(label.color)}/>)}</span>;
  const snoozeItems:MoreMenuItem[]=!mine?[]:[
   {key:'snooze',icon:'clock',label:t(snoozed?'conversationSnoozeChange':'conversationSnoozeMenu'),run:()=>setSnoozing(chat)},
   ...(snoozed?[{key:'unsnooze',icon:'clock' as const,label:t('conversationUnsnooze'),run:()=>void unsnooze(chat)}]:[])];
  return <>
  <ChatRowLink chat={chat} drawn={link=>{ if(link) links.current.set(chat.id,link); }} here={here} href={`/c/${slug}/conversations/${chat.id}`} two={two} doors={doors} describedBy={describedBy}>
   {!two&&<RowOwner chat={chat} place={place} person={person} size={18}/>}
   <span className="thread-item__txt"><span className="od-truncate" dir="auto">{chat.title}</span>
    {two&&<span className="thread-item__meta"><span className="sr-only">, </span><RowWho chat={chat} agent={agentName} place={place} person={person}/>{labelMarks}<span className="sr-only">, {chat.unread&&!['finished','unanswered'].includes(standingOf(chat,person))&&<>{t('teamChatNew')}, </>}</span>{standing}</span>}</span>
   {!two&&<>{labelMarks}{standing}{chat.unread&&<span className="sb-unread sb-unread--dot" data-new><span className="sr-only">, {t('teamChatNew')}</span></span>}</>}
  </ChatRowLink>
  <div className="thread-acts" {...doors}>
   {!mine?null:snoozed
    ?<button type="button" className="thread-done thread-unsnooze" onClick={()=>void unsnooze(chat)}>{t('conversationUnsnooze')}</button>
    :<button type="button" className="thread-done" onClick={done}>{t('conversationDone')}</button>}
   <ChatRowMenu chat={chat} label={t('conversationMoreOf',chat.title)} onOpen={on=>menuTurned(chat.id,on)} facts={id=>facts(chat,id)}
    items={[
     ...marks,
     ...snoozeItems,
     {key:'labels',icon:'label',label:t('conversationLabelsMenu'),run:()=>setLabeling(chat)},
     {key:'rename',icon:'pencil',label:t('conversationRename'),run:()=>rename({id:chat.id,title:chat.title})},
     ...address(chat),
     // Another person's has none: it would archive it for them too (#4435).
     ...(mine?[{key:'done',icon:'check' as const,label:t('conversationDone'),apart:true,run:done}]:[])]}/>
  </div>
  </>; };
 return {chats,mark,change,undo,row,moves,menuOpen:!!menu,dialogs:<>{confirm}{dialog}{rested&&restedOn&&<RowCard chat={restedOn} agent={nameOf(restedOn)} person={person} now={now} id={card.id} row={rested.row} keyed={rested.keyed} close={card.close}/>}{labeling&&<ConversationLabelsDialog key={labeling.id} chat={labeling} close={()=>setLabeling(null)}/>}{snoozing&&<ConversationSnoozeDialog key={snoozing.id} chat={snoozing} close={()=>setSnoozing(null)} snooze={until=>setSnooze(snoozing,until)}/>}</>};
}
