'use client';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { noChange, useHydrated } from '@/lib/hydrated';
import { useI18n } from '@/lib/i18n-client';
import { useShellPlace } from './shell-place';
import { useSidebarChats, useSidebarRefresh } from './sidebar-live';
import { locale } from '@/lib/i18n.mjs';
import { addSavedView, applySavedView, arrangeConversations, conversationsFiltered, dayGroup, projectsFiltered, recentDay, removeSavedView, renameSavedView, updateSavedView, type SavedView } from '@/lib/sidebar.mjs';
import { ShellIcon } from '@/components/shell-icon';
import { toast } from './toast';
import type { MoreMenuItem } from '@/app/more-menu';
import { markConversations } from './conversation-archive-actions';
import { publishUnread } from './unread-count';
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
import { shownName, useAgentRenames } from './agent-renames';

// `tasksDone` (#1508, B12): its Agent finished its whole to-do list while it was unread; the row says so in its time's place.
// `agent` and `created` (#3426): whose it is and when it was started, for the person's own view of the list. `owner` with
// the other person's name and photo is another person's Conversation an Administrator lists (#3904). `status` is
// whether its Agent works on it or waits on the person (#1485), which Group by status orders by (#3905). `line` is the
// Engine session list's preview, shown under the title in Two-line rows (#3906). `labels` are the reader's own coloured
// labels on it (#3908). `snoozedUntil` is set while the reader's own snooze hides it in the Snoozed fold (#3909).
export type Chat={id:string,title:string,line?:string,at:string,created?:string,agent?:string,owner?:string,ownerName?:string,ownerPhoto?:string|null,pinned?:boolean,unread?:boolean,snoozedUntil?:string,status?:'running'|'waiting'|'idle',tasksDone?:boolean,labels?:ConversationLabel[]};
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
 waiting:'sbViewStatusWaiting',working:'sbViewStatusWorking',unread:'sbViewStatusUnread',other:'sbViewStatusOther'};
// A pin or mark the reader just changed is drawn so at once, while the list it was made over is the one shown: the
// sidebar's poll, asked again after each change, brings the next list, which holds it.
type Marked={pinned?:boolean,unread?:boolean,snoozedUntil?:string|null,over:Chat[]|null};

// The person's own Conversations in this company, by their newest message (#673), grouped by its local day (so the groups render after mount,
// in the browser's time zone, never the server's); the one search box finds any of them by its title (#1476). Each row's Done button and menu archive it (#674;
// design-reference-card: .thread-row, .thread-more) and its menu renames it (#881); an archived one leaves the list, which holds
// current ones only.
// The person's own view (#3426, app/sidebar-view): the head's view options sort the list by last activity, when each was
// started or its name; group it by day, by status (the Inbox: Waiting on you, Working, Unread, Everything else, #3905), by
// Agent, by project or not at all; and filter it to the unread ones or to some Agents, Pinned staying on top in every view
// (lib/sidebar.mjs arrangeConversations). A filter that hides rows says so in
// the head, with one press to clear it; the unread count still counts every unread Conversation. The head's chevron folds
// the list, which stays folded.
// Pinned and unread (#1479; design-reference-conversation/7-conversations-list.html): a pinned one sits in Pinned above the
// days; an unread one has its title in semibold and the accent dot, and the head counts them with "Mark all as read". The
// row's menu pins and unpins it and marks it read or unread, each with Undo. The open Conversation is never unread:
// opening it reads it, a reply that lands while it is open is read as the poll sees it, and leaving it reads it once more,
// so only what arrives after the reader left marks it.
// A page whose read of them failed passes null (#776): the list shown last for this Company in this tab stays. The Shell is
// drawn again by a refresh, so the list is kept here, outside its components, and in the browser only: the server
// never draws a list from shared state, which could be another reader's. Keyed by the reader and the Company: another
// account signed in from another tab never gets this reader's list.
const shownLast=new Map<string,Chat[]>();
const markAtMost=500;
// The activity time each Conversation was shown with (#3028): a read takes it, so it is never older than what it read,
// whichever clock timed that activity.
const shownAt=(list:Chat[]|null|undefined,ids:string[])=>Object.fromEntries((list??[]).filter(chat=>ids.includes(chat.id)).map(chat=>[chat.id,chat.at]));
const inBrowser=typeof window!=='undefined';
export default function RecentChats({slug,company,person,chats:drawnChats,current:drawn,lead,leadId,admin=false,writer=true,people=[]}:{slug:string,company:string,person:string,chats:Chat[]|null,current?:string,lead:string,leadId?:string,admin?:boolean,writer?:boolean,people?:readonly PersonPhoto[]}) {
 const place=useShellPlace(); const current=drawn??place.conversation;
 // A name saved for the main Agent at Settings' own address shows in the empty list at once (#3173).
 const renamed=useAgentRenames();
 const leadName=leadId?shownName(renamed,leadId,lead):lead;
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
 const {chats,mark,change,undo,row,dialogs}=useChatRows({slug,company,listed,read:read??null,current,person});
 const unread=chats?chats.filter(chat=>chat.unread&&ownsChat(chat,person)):[];
 useEffect(()=>{ publishUnread(unread.length); },[unread.length]);
 // A list that is no longer drawn (another Company's page) counts nothing.
 useEffect(()=>()=>publishUnread(0),[]);
 // Opening a Conversation reads it, and leaving it reads it again: its own reply, landed while it was open, is read.
 const opened=useRef<string|undefined>(undefined);
 // The list as last drawn, for the activity times a read takes (#3028): set before the read below, in the same commit.
 const readNow=useRef(read);
 useEffect(()=>{ readNow.current=read; },[read]);
 useEffect(()=>{
  const left=opened.current; opened.current=current;
  const ids=[...new Set([left,current].filter((id):id is string=>!!id))];
  if(!ids.length||!company) return;
  void markConversations(company,'read',ids,true,shownAt(readNow.current,ids)).then(answer=>{ if(left&&left!==current&&answer?.state==='done'&&answer.done.includes(left)) mark([left],{unread:false}); },()=>null);
 },[current,company,mark]);
 // A reply that lands in the open Conversation is read as the poll sees it.
 // Keyed by its last activity, so each newer reply the poll sees is read again.
 const openChat=current?read?.find(chat=>chat.id===current):undefined;
 const openReply=openChat?.unread?openChat.at:null;
 useEffect(()=>{ if(openReply&&current&&company) void markConversations(company,'read',[current],true,{[current]:openReply}).catch(()=>null); },[openReply,current,company]);
 const browser=useHydrated();
 // A Conversation in a project the sidebar shows is listed under it (app/sidebar-projects.tsx), not here (#1497).
 const placed=useShownProjects();
 const {view,change:changeView,agents}=useSidebarView(); const acts=useViewActs(); const {folded}=useSectionFold('conversations');
 const {labels:allLabels,state:labelsState}=useConversationLabels();
 const [savingView,setSavingView]=useState(false); const [renamingView,setRenamingView]=useState<SavedView|null>(null);
 const newViewId=()=>typeof crypto!=='undefined'&&typeof crypto.randomUUID==='function'?crypto.randomUUID():`view-${Date.now()}-${Math.random().toString(36).slice(2)}`;
 const saveView=(name:string)=>changeView(was=>addSavedView(was,name,newViewId()));
 const renameView=(id:string,name:string)=>changeView(was=>renameSavedView(was,id,name));
 const applyView=(id:string)=>changeView(was=>applySavedView(was,id,{people:people.map(one=>one.id),labels:labelsState==='read'?allLabels.map(one=>one.id):null}));
 const updateView=(saved:SavedView)=>{ changeView(was=>updateSavedView(was,saved.id)); toast(t('sbViewSavedUpdated',saved.name),{icon:'check'}); };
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
 const inList=!chats?[]:conversations.group==='project'?chats:chats.filter(chat=>!grouped.has(chat.id));
 const now=new Date();
 // Labels that could not be read hide no Conversation and name no group (#4231): the list is arranged without them until they are.
 const arrangedBy=labelsState!=='failed'?view:{...view,conversations:{...conversations,labels:[],group:conversations.group==='label'?'day' as const:conversations.group,then:conversations.then==='label'?'none' as const:conversations.then}};
 const arranged=arrangeConversations(inList,arrangedBy,{now,agents,people,person,projects:placed,projectOf:(id:string)=>placed.find(project=>project.conversations.includes(id))??null,labels:allLabels});
 const filtered=conversationsFiltered(view);
 const togglePerson=(id:string,on:boolean)=>changeView(was=>{ const chosen=was.conversations.people; const next=on?[...chosen.filter(one=>one!==id),id]:chosen.filter(one=>one!==id);
  return {...was,conversations:{...was.conversations,everyone:false,people:next}}; });
 const toggleLabel=(id:string,on:boolean)=>changeView(was=>{ const chosen=was.conversations.labels; const next=on?[...chosen.filter(one=>one!==id),id]:chosen.filter(one=>one!==id);
  return {...was,conversations:{...was.conversations,labels:next}}; });
 const sortWords={activity:'sbViewSortActivity',created:'sbViewSortCreated',name:'sbViewSortName'} as const;
 const groupWords={day:'sbViewGroupDay',status:'sbViewGroupStatus',label:'sbViewGroupLabel',agent:'sbViewGroupAgent',person:'sbViewGroupPerson',project:'sbViewGroupProject',none:'sbViewGroupNone'} as const;
 const thenWords={day:'sbViewThenDay',status:'sbViewThenStatus',label:'sbViewThenLabel',agent:'sbViewThenAgent',person:'sbViewThenPerson',project:'sbViewThenProject',none:'sbViewGroupNone'} as const;
 const rowsWords={one:'sbViewRowsOne',two:'sbViewRowsTwo'} as const;
 const groupChoices:readonly ('day'|'status'|'label'|'agent'|'person'|'project'|'none')[]=['day','status','label','agent',...(admin?['person'] as const:[]),...(projects?['project'] as const:[]),'none'];
 const thenChoices=groupChoices.filter(one=>one==='none'||one!==conversations.group);
 const peopleChoices:ViewChoice[]=!admin?[]:[
  {key:'me',heading:t('sbViewPeople'),label:t('sbViewPeopleMe'),checked:!conversations.everyone&&!conversations.people.length,run:()=>setConversations({everyone:false,people:[]})},
  {key:'everyone',label:t('sbViewPeopleEveryone'),checked:conversations.everyone,run:()=>setConversations({everyone:true,people:[]})},
  ...people.map(one=>{ const on=!conversations.everyone&&conversations.people.includes(one.id);
   return {key:one.id,label:one.name,checked:on,run:()=>togglePerson(one.id,!on)}; })];
 const labelChoices:ViewChoice[]=allLabels.map((one,index)=>({key:`label:${one.id}`,heading:index===0?t('labels'):undefined,label:one.name,checked:conversations.labels.includes(one.id),run:()=>toggleLabel(one.id,!conversations.labels.includes(one.id))}));
 const menu=<ViewMenu label={t('sbViewConversations')} on={filtered||conversations.sort!=='activity'||conversations.group!=='day'||conversations.then!=='none'||conversations.rows!=='one'} acts={acts} top={savedTop} groups={[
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
  {savingView&&<SavedViewDialog title={t('sbViewSaveTitle')} say={t('sbViewSaveSay')} submit={t('sbViewSaveGo')} done={name=>{ setSavingView(false); if(name) saveView(name); }}/>}
  {renamingView&&<SavedViewDialog title={t('sbViewRenameTitle')} say={t('sbViewRenameSay')} submit={t('sbViewRenameGo')} initial={renamingView.name} done={name=>{ const one=renamingView; setRenamingView(null); if(name&&one&&name!==one.name) renameView(one.id,name); }}/>}
 </>;
 const head=<div className="lhead">
  <h2 className="lhead__t" id="lbl-conversations">{t('conversations')}</h2>
  {!!unread.length&&<span className="lcount" title={t('conversationsUnread',unread.length)}><span aria-hidden="true">{unread.length}</span><span className="sr-only">{t('conversationsUnread',unread.length)}</span></span>}
  <FoldButton section="conversations" name={t('conversations')} controls="sb-conversations"/>
  {!!unread.length&&<button type="button" className="ibtn sb-viewbtn" aria-label={t('conversationsMarkAllReadNamed',unread.length)} title={t('conversationsMarkAllRead')} onClick={()=>void readAll()}><ShellIcon name="check"/></button>}
  {menu}
 </div>;
 // A filter that hides rows says so under the head, with one press to clear it (folded, the head alone shows).
 const notice=filtered&&!folded?<div className="sb-filterline"><FilterOn hidden={arranged.hidden} clear={()=>setConversations({unread:false,agents:[],everyone:false,people:[],labels:[]})}/></div>:null;
 // The head is drawn whatever the list holds: its view options open Customize, which may be the one way back to a section.
 if(!chats) return <>{head}{savedDialogs}<p className="sb-empty">{t('sidebarNotRead')}</p></>;
 if(!chats.length) return <>{head}{savedDialogs}<p className="sb-empty">{writer?t('noChatsYet',leadName):t('noChatsYetViewer')}</p></>;
 if(!browser||folded) return <>{head}{notice}{dialogs}{savedDialogs}</>;
 // As the reference writes it: "9:00 ص" today and yesterday, the day and month before that. A row outside a day's group
 // is timed by its own day.
 const time=(value:string,key:string)=>{ const shownDay=key==='today'||key==='yesterday'||key==='earlier'?key:recentDay(value,now); return new Date(value).toLocaleString(locale,shownDay==='earlier'?{day:'numeric',month:'short'}:{hour:'numeric',minute:'2-digit'}); };
 const named=(group:{key:string,name?:string})=>labels[group.key]?t(labels[group.key]):group.key==='project:'?t('sbViewNoProject'):group.key==='label:'?t('sbViewNoLabel'):group.name||'';
 const toggleFold=(key:string)=>changeView(was=>{ const folded=was.conversations.folded; return {...was,conversations:{...was.conversations,folded:folded.includes(key)?folded.filter(one=>one!==key):[...folded,key]}}; });
 const groupHead=(one:{key:string,name?:string,color?:string},id:string,fold?:{key:string,folded:boolean,body:string})=>{
  const ownerId=one.key.startsWith('person:')?one.key.slice('person:'.length):null;
  const owner=ownerId?people.find(person=>person.id===ownerId):undefined;
  const labelled=one.key.startsWith('label:');
  const label=named(one);
  const foldWords=fold?t(fold.folded?'sbViewUnfold':'sbViewFold',label):undefined;
  return <h2 className="sb-label" id={id}>
   {fold&&<button type="button" className="ibtn sb-fold" aria-expanded={!fold.folded} aria-controls={fold.folded?undefined:fold.body} aria-label={foldWords} title={foldWords} onClick={()=>toggleFold(fold.key)}><ShellIcon name="chevronDown"/></button>}
   {one.key==='pinned'&&<ShellIcon name="pin"/>}{ownerId&&<PersonFace person={ownerId} name={one.name||owner?.name||''} photo={owner?.photo} size={18}/>}{labelled&&one.color&&<span className="sb-label-mark" style={markStyle(one.color)} aria-hidden="true"/>}<bdi>{label}</bdi>
  </h2>;
 };
 const rows=(items:Chat[],labelledBy:string,by:string)=><ul aria-labelledby={labelledBy}>{items.map(chat=><li key={chat.id} className="thread-row">
  {row(chat,<time className="thread-item__time" dateTime={chat.at}>{time(chat.at,by)}</time>)}</li>)}</ul>;
 const snoozedTime=(value:string)=>{ const day=dayGroup(value,now); return time(value,day==='today'?'today':day==='yesterday'?'yesterday':'earlier'); };
 return <>{head}{notice}<div id="sb-conversations">{arranged.groups.map((group,index)=>{ const id=group.key in labels?`lbl-day-${group.key}`:`lbl-group-${index}`; const all=group.key==='all'; const ownerId=group.key.startsWith('person:')?group.key.slice('person:'.length):null; const labelled=group.key.startsWith('label:'); return <div key={group.key} className={`thread-group${group.key==='pinned'?' thread-group--pin':''}${ownerId?' thread-group--person':''}${labelled?' thread-group--label':''}`} data-group={group.key}>
  {!all&&groupHead(group,id)}
  {group.groups?group.groups.map((inner,innerIndex)=>{ const foldKey=`${group.key}>${inner.key}`; const folded=conversations.folded.includes(foldKey); const innerId=`sb-group-${index}-${innerIndex}`; const bodyId=`sb-sub-${index}-${innerIndex}`; return <div key={inner.key} className={`thread-group thread-group--inner${inner.key.startsWith('person:')?' thread-group--person':''}${inner.key.startsWith('label:')?' thread-group--label':''}`} data-group={inner.key} data-under={group.key}>
   {groupHead(inner,innerId,{key:foldKey,folded,body:bodyId})}
   {!folded&&rows(inner.items,innerId,inner.key)}
  </div>; })
  :rows(group.items,all?'lbl-conversations':id,group.key)}
 </div>; })}
 {!!arranged.snoozed.length&&<details className="thread-group thread-group--snoozed" data-group="snoozed">
  <summary className="sb-label"><ShellIcon name="chevronDown"/><span>{t('conversationSnoozed',arranged.snoozed.length)}</span></summary>
  <ul aria-label={t('conversationSnoozed',arranged.snoozed.length)}>{arranged.snoozed.map(chat=><li key={chat.id} className="thread-row">
   {row(chat,<time className="thread-item__time" dateTime={chat.snoozedUntil}>{snoozedTime(chat.snoozedUntil!)}</time>)}</li>)}</ul>
 </details>}
 {!arranged.groups.length&&!arranged.snoozed.length&&<p className="sb-empty">{t('sbViewNoMatch')}</p>}</div>{dialogs}{savedDialogs}</>;
}

/**
 * A list of the reader's Conversations as the sidebar draws it: each with the reader's own marks (a pin or a read just
 * changed is drawn at once, while the list it was made over is shown), and the row each draws, its title linked and its
 * menu pinning, reading, renaming and archiving it. The flat list here and a project's Conversations in the sidebar
 * (app/sidebar-projects.tsx, #1497) draw the same row. The open Conversation is never unread.
 */
export function useChatRows({slug,company,listed,read,current,person}:{slug:string,company:string,listed:Chat[]|null,read:Chat[]|null,current?:string,person?:string}) {
 const {t}=useI18n(); const refresh=useSidebarRefresh(); const {view}=useSidebarView(); const two=view.conversations.rows==='two';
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
 const [menu,setMenu]=useState<{of:string,listed:Chat[]|null}|null>(null);
 // Each row's link as this list draws it now, and the one whose menu closed last: the held list let go may draw that row again
 // in another group, and the focus its menu gave back would be gone with the old one (#4162).
 const links=useRef(new Map<string,HTMLAnchorElement>()); const closed=useRef<{of:string,link?:HTMLAnchorElement}|null>(null);
 const menuOpen=(of:string,on:boolean)=>{ closed.current=on?null:{of,link:links.current.get(of)}; setMenu(was=>on?{of,listed:was?was.listed:listed}:was?.of===of?null:was); };
 useEffect(()=>{
  const last=closed.current; if(menu||!last) return;
  closed.current=null;
  // After the press that closed it: one on something that takes the focus keeps it there.
  window.setTimeout(()=>{ const link=links.current.get(last.of); if(link!==last.link&&document.activeElement===document.body) link?.focus(); });
 },[menu]);
 const chats=(menu?menu.listed:listed)?.map(chat=>{ const held=marked[chat.id]?.over===over?marked[chat.id]:undefined; const mine=ownsChat(chat,person);
  const labels=(marks[chat.id]??[]).flatMap(id=>{ const label=allLabels.find(one=>one.id===id); return label?[label]:[]; });
  const snoozedUntil=held&&'snoozedUntil' in held?held.snoozedUntil:chat.snoozedUntil;
  return {...chat,pinned:mine&&(held?.pinned??!!chat.pinned),unread:mine&&chat.id!==current&&(held?.unread??!!chat.unread),labels,snoozedUntil:snoozedUntil||undefined}; })??null;
 const address=useConversationAddress(slug);
 const {archive,confirm}=useConversationArchive(company);
 const {rename,dialog}=useConversationRename(company);
 // One change to the reader's own marks: drawn at once, written on their rows, then the poll is asked again. Undo puts
 // back exactly the Conversations that changed.
 const undo=(ids:string[],kind:'pin'|'read',on:boolean)=>({label:t('boardUndo'),run:()=>{ void change(ids,kind,on); }});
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
  if(done.length) { mark(done,kind==='pin'?{pinned:on}:{unread:!on}); refresh?.(); }
  // Nothing changed: say so. Some changed: say how many, with Undo for those; the caller's own line is not said.
  if(failed&&!done.length) { toast(t('conversationMarkFailed'),{icon:'x'}); return null; }
  if(failed) { toast(t('conversationsPartlyMarked',done.length),{icon:'x',action:undo(done,kind,!on)}); return null; }
  return done;
 };
 const setSnooze=async(chat:Chat,until:string|null)=>{
  const answer=await fetch('/api/conversation-snooze',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,person,chats:[chat.id],until})})
   .then(async response=>response.ok?await response.json().catch(()=>null) as {done?:unknown}|null:null).catch(()=>null);
  const done=!!answer&&Array.isArray(answer.done)&&answer.done.includes(chat.id);
  if(!done){ toast(t('conversationSnoozeFailed'),{icon:'x'}); return false; }
  mark([chat.id],until?{snoozedUntil:until,unread:false}:{snoozedUntil:null});
  refresh?.();
  toast(t(until?'conversationSnoozedToast':'conversationUnsnoozedToast'),{icon:'clock'});
  return true;
 };
 const unsnooze=(chat:Chat)=>setSnooze(chat,null);
 const pin=async(chat:Chat,on:boolean)=>{ const done=await change([chat.id],'pin',on); if(done) toast(t(on?'conversationPinnedToast':'conversationUnpinnedToast'),{icon:on?'pin':'unpin',action:undo(done,'pin',!on)}); };
 const readOne=async(chat:Chat,on:boolean)=>{ const done=await change([chat.id],'read',on); if(done) toast(t(on?'conversationMarkedReadToast':'conversationMarkedUnreadToast'),{icon:on?'markRead':'unread',action:undo(done,'read',!on)}); };
 // Its Agent finished its whole to-do list while it was unread (#1508, B12): the row, in a project or not, says so in its
 // time's place.
 const row=(chat:Chat,time?:ReactNode)=>{ const here=chat.id===current; const mine=ownsChat(chat,person); const marks:MoreMenuItem[]=!mine?[]:[
  chat.pinned?{key:'unpin',icon:'unpin',label:t('conversationUnpin'),run:()=>void pin(chat,false)}:{key:'pin',icon:'pin',label:t('conversationPin'),note:t('conversationPinNote'),run:()=>void pin(chat,true)},
  chat.unread?{key:'read',icon:'markRead',label:t('conversationMarkRead'),run:()=>void readOne(chat,true)}
   :{key:'unread',icon:'unread',label:t('conversationMarkUnread'),note:t(here?'conversationMarkUnreadHere':'conversationMarkUnreadNote'),off:here,run:()=>void readOne(chat,false)}];
  const done=()=>void archive([{id:chat.id,title:chat.title}]);
  const snoozed=!!chat.snoozedUntil;
  const snoozeItems:MoreMenuItem[]=!mine?[]:[
   {key:'snooze',icon:'clock',label:t(snoozed?'conversationSnoozeChange':'conversationSnoozeMenu'),run:()=>setSnoozing(chat)},
   ...(snoozed?[{key:'unsnooze',icon:'clock' as const,label:t('conversationUnsnooze'),run:()=>void unsnooze(chat)}]:[])];
  return <>
  <ChatRowLink chat={chat} drawn={link=>{ if(link) links.current.set(chat.id,link); }} here={here} href={`/c/${slug}/conversations/${chat.id}`} two={two}>
   {!mine&&chat.owner&&<span className="thread-owner" title={chat.ownerName}><PersonFace person={chat.owner} name={chat.ownerName||''} photo={chat.ownerPhoto} size={18}/></span>}
   <span className="thread-item__txt"><span className="od-truncate" dir="auto">{chat.title}</span>
    {two&&chat.line&&<span className="thread-item__line od-truncate" dir="auto">{chat.line}</span>}</span>
   {!!chat.labels?.length&&<span className="thread-labels">{chat.labels.map(label=><span key={label.id} className="thread-label-mark" role="img" aria-label={label.name} title={label.name} style={markStyle(label.color)}/>)}</span>}
   {chat.unread&&chat.tasksDone?<span className="thread-item__time thread-item__done" data-tasks-done><span className="sr-only">, </span>{t('conversationTasksDone')}</span>:time}
   {chat.unread&&<span className="sb-unread sb-unread--dot" data-new><span className="sr-only">{t('teamChatNew')}</span></span>}
  </ChatRowLink>
  <div className="thread-acts">
   {snoozed&&mine
    ?<button type="button" className="thread-done thread-unsnooze" onClick={()=>void unsnooze(chat)}>{t('conversationUnsnooze')}</button>
    :<button type="button" className="thread-done" onClick={done}>{t('conversationDone')}</button>}
   <ChatRowMenu chat={chat} label={t('conversationMoreOf',chat.title)} onOpen={on=>menuOpen(chat.id,on)}
    items={[
     ...marks,
     ...snoozeItems,
     {key:'labels',icon:'label',label:t('conversationLabelsMenu'),run:()=>setLabeling(chat)},
     {key:'rename',icon:'pencil',label:t('conversationRename'),run:()=>rename({id:chat.id,title:chat.title})},
     ...address(chat),
     {key:'done',icon:'check',label:t('conversationDone'),apart:true,run:done}]}/>
  </div>
  </>; };
 return {chats,mark,change,undo,row,dialogs:<>{confirm}{dialog}{labeling&&<ConversationLabelsDialog key={labeling.id} chat={labeling} close={()=>setLabeling(null)}/>}{snoozing&&<ConversationSnoozeDialog key={snoozing.id} chat={snoozing} close={()=>setSnoozing(null)} snooze={until=>setSnooze(snoozing,until)}/>}</>};
}
