'use client';
import { readOrder } from '@/lib/read-order';
import { Fragment, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { openPage } from '@/app/beside-store';
import { useI18n } from '@/lib/i18n-client';
import { noChange } from '@/lib/hydrated';
import { counted } from '@/lib/i18n.mjs';
import Link from '@/lib/link';
import { ShellIcon, type ShellIconName } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import { lookChoices } from '@/lib/agent-look-words.mjs';
import { useMoreMenu } from './more-menu';
import { toast } from './toast';
import { useShellPlace } from './shell-place';
import { useSidebarChats } from './sidebar-live';
import { ProjectMark, markStyle, projectKey, useProjects, type Placed } from './projects';
import { useChatRows, type Chat } from './recent-chats';
import { FilterOn, FoldButton, ViewMenu, agentChoices, useMoveSaid, useSectionFold, useSidebarView, useViewActs } from './sidebar-view';
import { arrangeProjects, moveTo, projectsFiltered, type SidebarView } from '@/lib/sidebar.mjs';
import './archive-confirm.css';
import { TryAgain } from './try-again';

const colourWord=(colour:string)=>`lookColour${colour[0].toUpperCase()}${colour.slice(1)}`;

// Projects in the sidebar (#1497; design-reference-conversation/9-projects-floating-box.html: projectsSec, prjRow,
// prjMenu, delDlg, picker), between the Agents and the person's Conversations: each project of each Agent this person
// sees, with its mark, its name and how many of the person's Conversations are in it, which a press folds and opens. A
// hidden one is under "Hidden · N". Its ⋯ starts a new Conversation in it, renames it in place, gives it one of the
// faces' eight colours, opens its idea, hides or shows it, and deletes it, which leaves the folder's files where they
// are and offers Undo. The + opens a folder of an Agent's work folder as a project. Every act is the Engine's own,
// through app/api/projects; the list is read back from the Engine after each. A project's Conversations are drawn as the
// flat list draws them (useChatRows), unread dot and menu included; a folded project with an unread one shows the dot.
// The sidebar's list holds the newest Conversations, so older ones in a project are in All conversations, as it says.
// The person's own view (#3426, app/sidebar-view): the head's view options sort the projects by their newest listed
// Conversation, by name, or by hand (a project's row dragged, or moved up and down from its ⋯ by the keyboard), and
// filter them by Agent, a filter that hides some saying so under the head with one press to clear it; the head's chevron
// folds the section, which stays folded.
// The Projects section's height as it was last drawn, kept in this browser (#3028 review): while a later page reads the
// Engine's projects, the section holds that much, so a person with projects keeps the Conversations under it in place.
// The server knows none of it, so the first draw holds the heading's place alone and this follows once hydrated.
const heightKey=(company:string)=>`gw-projects-height:${company}`;
function keepHeight(company:string,height:number) { try { if(localStorage.getItem(heightKey(company))!==String(height)) localStorage.setItem(heightKey(company),String(height)); } catch { /* Nothing kept. */ } }
function useHeldHeight(company:string|undefined):number|null {
 return useSyncExternalStore(noChange,()=>{ if(!company) return null; try { return Number(localStorage.getItem(heightKey(company)))||null; } catch { return null; } },()=>null);
}

export default function SidebarProjects({slug,chats:drawn,person}:{slug:string,chats:Chat[]|null,person?:string}) {
 const {t}=useI18n(); const projects=useProjects(); const router=useRouter();
 const {conversation:current}=useShellPlace();
 const polled=useSidebarChats(); const listed=polled!==undefined?polled:drawn;
 const {chats,row:chatRow,dialogs}=useChatRows({slug,company:projects?.company??'',listed,read:listed,current,person});
 const [folded,setFolded]=useState<Record<string,boolean>>({});
 const [showHidden,setShowHidden]=useState(false);
 const [renaming,setRenaming]=useState<string|null>(null);
 const [deleting,setDeleting]=useState<Placed|null>(null);
 const [picking,setPicking]=useState(false);
 const section=useRef<HTMLElement>(null); const held=useHeldHeight(projects?.company);
 const {view,change:changeView}=useSidebarView(); const acts=useViewActs(); const {folded:sectionFolded}=useSectionFold('projects');
 const {say,live}=useMoveSaid(); const [dragged,setDragged]=useState<string|null>(null);
 useLayoutEffect(()=>{ const height=section.current?.getBoundingClientRect().height; if(height&&projects?.read) keepHeight(projects.company,height); });
 if(!projects) return null;
 // Until the Engine's projects are read, the section's place is held (#3028): its head, and room for its rows, the height
 // it last had in this browser, so the Conversations under it do not move when the read lands under the pointer. Folded, it
 // holds only its head. A section that held rows (taller than a head, 44px on a phone) or was folded keeps the head of one
 // that has projects; any other is its name and its + alone, as a person with no project has it (#4436).
 const had=sectionFolded||(held??0)>44;
 if(!projects.read) return <section className="sb-sec prj-sec" aria-labelledby="lbl-projects" aria-busy="true" style={held&&!sectionFolded?{minHeight:held}:undefined}>
  {/* The head the read draws, its buttons waiting: the same height, so nothing under it moves when the read lands. */}
  <div className="prj-head"><h2 className="sb-label" id="lbl-projects">{t('projects')}</h2>
   {had&&<FoldButton section="projects" name={t('projects')} controls="sb-projects"/>}
   <button type="button" className="ibtn prj-add" aria-label={t('projectOpenFolder')} title={t('projectOpenFolder')} aria-haspopup="dialog" disabled><ShellIcon name="plus"/></button>
   {had&&<button type="button" className="ibtn sb-viewbtn" aria-label={t('sbViewProjects')} title={t('sbViewProjects')} aria-haspopup="menu" disabled><ShellIcon name="sort"/></button>}</div>
  {had&&!sectionFolded&&<ul className="prj-list" id="sb-projects" aria-labelledby="lbl-projects"/>}
 </section>;
 const {act,refresh}=projects;
 const key=projectKey;
 const all=projects.read.agents.flatMap(agent=>agent.projects.map(project=>{ const placed={...project,agent:agent.agent,agentName:agent.name}; return {...placed,key:key(placed)}; }));
 // Each project by the newest of all the person's Conversations in it (lib/conversation-projects.mjs), or of one the
 // sidebar lists when that is newer (a Turn heard since the projects were read), for Sort by last activity.
 const newer=(a:string,b:string)=>(Date.parse(b)||-Infinity)>(Date.parse(a)||-Infinity)?b:a;
 const activity=Object.fromEntries(all.map(project=>[project.key,project.conversations.flatMap(id=>chats?.find(chat=>chat.id===id)?.at??[]).reduce(newer,project.at??'')]));
 const visible=arrangeProjects(all.filter(project=>!project.hidden),view,activity); const unseen=arrangeProjects(all.filter(project=>project.hidden),view,activity);
 const shown=visible.shown; const hidden=unseen.shown;
 const filtered=projectsFiltered(view); const filteredOut=visible.hidden+unseen.hidden;
 const setProjects=(part:Partial<typeof view.projects>)=>changeView(was=>({...was,projects:{...was.projects,...part}}));
 // By hand: the whole order the person keeps, every project in it (one hidden in the Engine keeps its place for when it
 // is shown again), unfiltered. A project moves to the place of a project shown beside it, or of the one it was dropped
 // on, and its new place among those shown is said aloud. Choosing By hand starts from the order on the screen.
 const manual=view.projects.sort==='manual';
 const wholeOrder=(sort=view.projects.sort,on:SidebarView=view)=>arrangeProjects(all,{...on,projects:{...on.projects,sort,agents:[]}},activity).shown.map(project=>project.key);
 const shownKeys=shown.map(project=>project.key);
 // The move is made on the order kept, so made again on a view another browser kept since (#3489) it moves this project
 // only, and keeps the places that browser gave the others.
 const moved=(on:SidebarView,project:Placed,onto:string)=>{ const whole=wholeOrder(on.projects.sort,on); return moveTo(whole,key(project),whole.indexOf(onto)); };
 const moveOnto=(project:Placed,onto:string)=>{
  changeView(was=>({...was,projects:{...was.projects,order:moved(was,project,onto)}}));
  const placed=moved(view,project,onto).filter(one=>shownKeys.includes(one));
  say(t('sbViewMoved',project.name,placed.indexOf(key(project))+1,placed.length));
 };
 const chooseSort=(sort:typeof view.projects.sort)=>setProjects(sort==='manual'&&!view.projects.order.length?{sort,order:wholeOrder()}:{sort});
 const sortWords={activity:'sbViewSortActivity',name:'sbViewSortName',manual:'sbViewSortManual'} as const;
 const agentsOf=projects.read.agents.map(agent=>({id:agent.agent,name:agent.name}));
 const menu=<ViewMenu label={t('sbViewProjects')} on={filtered||view.projects.sort!=='activity'} acts={acts} groups={[
  {key:'sort',label:t('sbViewSort'),kind:'radio',choices:(['activity','name','manual'] as const).map(sort=>({key:sort,label:t(sortWords[sort]),checked:view.projects.sort===sort,run:()=>chooseSort(sort)}))},
  {key:'filter',label:t('sbViewFilter'),kind:'check',choices:agentChoices(agentsOf,view.projects.agents,toggle=>changeView(was=>({...was,projects:{...was.projects,agents:toggle(was.projects.agents)}})))},
 ]}/>;
 const failed=(error:string)=>toast(t(error),{icon:'x'});
 const change=async(project:Placed,body:Record<string,unknown>)=>{
  const answer=await act({agent:project.agent,id:project.id,...body});
  if(!answer.ok) { failed(answer.error); return false; }
  await refresh(); return true;
 };
 // A new Conversation in a project makes it the Agent's active one in the Engine, as the Desktop's sidebar does.
 const startIn=(project:{agent:string,id:string})=>{
  void act({agent:project.agent,act:'active',id:project.id,on:true}).then(()=>refresh());
  const at=`/c/${slug}/chat/${project.agent}?project=${encodeURIComponent(project.id)}`; openPage(at,router.push);
 };
 const remove=async(project:Placed)=>{
  setDeleting(null);
  if(!await change(project,{act:'delete'})) return;
  toast(t('projectDeleted',project.name),{icon:'trash',action:{label:t('boardUndo'),undoes:true,run:()=>{
   // Made again with its name and colour, and hidden again if it was: the Engine gives it a new id.
   void act({agent:project.agent,act:'make',folder:project.folder,name:project.name,...(project.color?{color:project.color}:{})}).then(async answer=>{
    if(!answer.ok) failed(answer.error);
    else if(project.hidden) { const hid=await act({agent:project.agent,act:'hidden',id:String(answer.data.project),on:true}); if(!hid.ok) failed(hid.error); }
    return refresh();
   });
  }}});
 };
 const row=(project:Placed)=>{
  const n=project.conversations.length; const open=!project.hidden&&(folded[key(project)]??project.conversations.includes(current??''));
  const here=project.conversations.includes(current??'');
  const inside=project.conversations.flatMap(id=>chats?.find(chat=>chat.id===id)??[]);
  const unread=!open&&inside.some(chat=>chat.unread);
  const movable=manual&&!project.hidden;
  const at=shownKeys.indexOf(key(project));
  const head=renaming===key(project)?<Rename project={project} done={async name=>{ setRenaming(null); if(name&&name!==project.name) await change(project,{act:'rename',name}); }}/>
   :<div className={`thread-row prj-row${dragged===key(project)?' is-dragged':''}`} draggable={movable||undefined} data-project={key(project)}
    onDragStart={movable?event=>{ event.dataTransfer.effectAllowed='move'; event.dataTransfer.setData('text/plain',project.name); setDragged(key(project)); }:undefined}
    onDragOver={movable?event=>{ if(dragged&&dragged!==key(project)) event.preventDefault(); }:undefined}
    onDrop={movable?event=>{ event.preventDefault(); const from=all.find(one=>one.key===dragged); setDragged(null); if(from&&from.key!==key(project)) moveOnto(from,key(project)); }:undefined}
    onDragEnd={movable?()=>setDragged(null):undefined}>
    <button type="button" className={`sb-item prj-item${here?' is-active':''}${project.hidden?' is-hidden':''}`} aria-expanded={project.hidden?undefined:open}
     aria-label={[project.name,t(...counted('projectConversations',n)),here?t('projectOpenHere'):'',unread?t('teamChatNew'):'',project.hidden?t('projectHiddenMark'):''].filter(Boolean).join(', ')}
     onClick={()=>{ if(!project.hidden) setFolded(was=>({...was,[key(project)]:!open})); }}>
     <ProjectMark color={project.color}/><span className="prj-item__n"><bdi>{project.name}</bdi></span>{unread&&<span className="sb-unread sb-unread--dot" aria-hidden="true"/>}<span className="prj-n num" aria-hidden="true">{n}</span>
     {!project.hidden&&<ShellIcon name="chevronDown" className="prj-chev"/>}</button>
    <ProjectMenu project={project} items={[
     ...(project.hidden?[]:[{key:'new',icon:'compose' as const,label:t('projectNewConversation'),run:()=>startIn(project)}]),
     {key:'rename',icon:'pencil',label:t('projectRename'),run:()=>setRenaming(key(project))},
     // By hand, the keyboard's way to move a project: one place up or down.
     ...(movable&&at>0?[{key:'up',icon:'up' as const,label:t('sbViewMoveProjectUp'),run:()=>moveOnto(project,shownKeys[at-1])}]:[]),
     ...(movable&&at>=0&&at<shownKeys.length-1?[{key:'down',icon:'arrowDown' as const,label:t('sbViewMoveProjectDown'),run:()=>moveOnto(project,shownKeys[at+1])}]:[])]}
     colour={colour=>void change(project,{act:'colour',color:colour}).then(done=>{ if(done) toast(t('projectColoured',project.name,t(colourWord(colour)))); })}
     after={[{key:'idea',icon:'bulb',label:t('projectIdeaTitle'),run:()=>projects.openIdea(project),apart:true},
      project.hidden?{key:'show',icon:'eye',label:t('projectShow'),run:()=>void change(project,{act:'hidden',on:false}).then(done=>{ if(done) toast(t('projectShown',project.name),{icon:'eye'}); })}
       :{key:'hide',icon:'eyeOff',label:t('projectHide'),run:()=>void change(project,{act:'hidden',on:true}).then(done=>{ if(done) toast(t('projectHiddenToast',project.name),{icon:'eyeOff'}); })},
      {key:'delete',icon:'trash',label:t('projectDelete'),danger:true,apart:true,run:()=>setDeleting(project)}]}/>
   </div>;
  return <li key={key(project)} className={`prj${here?' is-active':''}`}>{head}
   {open&&<div role="list" className="prj-convs" aria-label={t('projectConversationsIn',project.name)}>{inside.length?inside.map(chat=><div role="listitem" key={chat.id} className="thread-row prj-conv">{chatRow(chat)}</div>)
    :n?null:<p className="prj-none">{t('projectNoConversations')}</p>}
    {inside.length<n&&<p className="prj-none"><Link className="link-btn" href={`/c/${slug}/conversations`}>{t('projectOlderConversations')}</Link></p>}</div>}
  </li>;
 };
 return <section ref={section} className="sb-sec prj-sec" aria-labelledby="lbl-projects">
  <div className="prj-head"><h2 className="sb-label" id="lbl-projects">{t('projects')}</h2>
   {!!all.length&&<FoldButton section="projects" name={t('projects')} controls="sb-projects"/>}
   <button type="button" className="ibtn prj-add" aria-label={t('projectOpenFolder')} title={t('projectOpenFolder')} aria-haspopup="dialog" onClick={()=>setPicking(true)}><ShellIcon name="plus"/></button>
   {/* Last in the head, as the Conversations': its menu opens under it to the inside, within the sidebar. */}
   {!!all.length&&menu}</div>
  {!!all.length&&filtered&&!sectionFolded&&<div className="sb-filterline"><FilterOn hidden={filteredOut} clear={()=>setProjects({agents:[]})}/></div>}
  {/* With no project the section is its head and its + (#4436). */}
  {!!all.length&&!sectionFolded&&<ul className="prj-list" id="sb-projects" aria-labelledby="lbl-projects">{shown.map(row)}
   {!!hidden.length&&<li className="prj-hid"><button type="button" className="sb-item prj-hidbtn" aria-expanded={showHidden} onClick={()=>setShowHidden(!showHidden)}><ShellIcon name="eyeOff"/>
    <span className="od-fill">{t('projectsHidden',hidden.length)}</span><span className="prj-hidbtn__a">{t(showHidden?'projectsFold':'projectsShow')}</span></button></li>}
   {showHidden&&hidden.map(row)}
   {!shown.length&&!hidden.length&&<li className="prj-zero">{t('sbViewNoProjectMatch')}</li>}</ul>}
  {live}
  {dialogs}
  {deleting&&<DeleteProject project={deleting} cancel={()=>setDeleting(null)} confirm={()=>void remove(deleting)}/>}
  {picking&&<FolderPicker close={()=>setPicking(false)} opened={(folder,made)=>{ setPicking(false); toast(t('projectMade',folder),{icon:'folder'}); startIn(made); }}/>}
 </section>;
}

// Rename in place (design: .prj-rename): Enter saves, Escape keeps the name, and an empty name keeps the old one.
function Rename({project,done}:{project:Placed,done:(name:string|null)=>void}) {
 const {t}=useI18n(); const [value,setValue]=useState(project.name); const input=useRef<HTMLInputElement>(null); const ended=useRef(false);
 useEffect(()=>{ input.current?.focus(); input.current?.select(); },[]);
 const end=(name:string|null)=>{ if(ended.current) return; ended.current=true; done(name?.trim()||null); };
 return <div className="prj-rename"><ProjectMark color={project.color}/><label className="sr-only" htmlFor={`rn-${project.id}`}>{t('projectName')}</label>
  <input ref={input} id={`rn-${project.id}`} className="prj-in" value={value} maxLength={120} autoComplete="off" spellCheck={false}
   onChange={event=>setValue(event.target.value)} onBlur={()=>end(value)}
   onKeyDown={event=>{ if(event.key==='Enter') { event.preventDefault(); end(value); } else if(event.key==='Escape') { event.preventDefault(); end(null); } }}/></div>;
}

type Item={key:string,icon:ShellIconName,label:string,run:()=>void,apart?:boolean,danger?:boolean};
// A project's ⋯ (design: prjMenu): the items, then its colours as swatches, then the rest. Opened as every "More" menu
// (app/more-menu.tsx, useMoreMenu): from its button, or by a right-click, a long press or Shift+F10 on the project's row
// (#2532); the keyboard starts on the first item, the arrows move through every item and swatch, Escape gives the
// keyboard back, and a press outside closes it.
function ProjectMenu({project,items,after,colour}:{project:Placed,items:Item[],after:Item[],colour:(colour:string)=>void}) {
 const {t}=useI18n();
 const {open,box,button,pop,close,keys,toggle,under}=useMoreMenu({area:'.prj-row',across:true});
 const item=(one:Item)=><Fragment key={one.key}>{one.apart&&<div className="menu__sep" role="separator"/>}
  <button type="button" className={`menu__item${one.danger?' is-danger':''}`} role="menuitem" onClick={()=>{ close(); one.run(); }}><ShellIcon name={one.icon}/>
   <span className="menu__t">{one.label}</span></button></Fragment>;
 const label=t('projectMoreOf',project.name);
 return <div ref={box} className="more-menu thread-menu">
  <button ref={button} type="button" className={`thread-more${open?' is-on':''}`} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={under} onClick={toggle}><ShellIcon name="dots"/></button>
  {open&&<div ref={pop} className="menu more-menu__pop prj-menu" role="menu" aria-label={label} onKeyDown={keys}>
   {items.map(item)}
   <div className="menu__label" id={`swl-${project.id}`}>{t('projectColour')}</div>
   <div className="swatches" role="group" aria-labelledby={`swl-${project.id}`}>{lookChoices.colour.map(one=><button key={one} type="button" className="swatch" role="menuitemradio" aria-checked={project.color===one}
    aria-label={t(colourWord(one))} title={t(colourWord(one))} style={markStyle(one)} onClick={()=>{ close(); if(project.color!==one) colour(one); }}>{project.color===one&&<ShellIcon name="check"/>}</button>)}</div>
   {after.map(item)}
  </div>}
 </div>;
}

/** A native modal dialog that opens once drawn and closes back through `onClose`, as app/archive-confirm.tsx's. */
function useModal() {
 const box=useRef<HTMLDialogElement>(null);
 useLayoutEffect(()=>{ const dialog=box.current; if(dialog&&!dialog.open) dialog.showModal(); },[]);
 return box;
}

// Delete, with the line that the files stay (design: delDlg): Cancel has the keyboard first.
function DeleteProject({project,cancel,confirm}:{project:Placed,cancel:()=>void,confirm:()=>void}) {
 const {t}=useI18n(); const box=useModal(); const chosen=useRef(false);
 const quoted=<>“<bdi>{project.name}</bdi>”</>;
 const [before,after]=t('projectDeleteTitle','{0}').split('{0}');
 return <dialog ref={box} role="alertdialog" className="gw modal modal--sm cf-dlg prj-dlg" aria-labelledby="prj-del-t" aria-describedby="prj-del-d" onClose={()=>chosen.current?confirm():cancel()}>
  <div className="modal__inner">
   <header className="modal__head"><ProjectMark color={project.color} large/><div className="modal__titles"><h2 className="modal__title" id="prj-del-t">{before}{quoted}{after}</h2></div></header>
   <div className="modal__body"><p id="prj-del-d">{t('projectDeleteSay',project.agentName,'{1}').split('{1}').map((part,index)=>index?<Fragment key={index}><bdi className="pth" dir="ltr">{project.folder}</bdi>{part}</Fragment>:part)}</p></div>
   <footer className="modal__foot modal__foot--end">
    <button type="button" className="btn btn--secondary" autoFocus onClick={()=>box.current?.close()}>{t('cancel')}</button>
    <button type="button" className="btn btn--danger" onClick={()=>{ chosen.current=true; box.current?.close(); }}><ShellIcon name="trash"/>{t('projectDelete')}</button></footer>
  </div>
 </dialog>;
}

type Folder={name:string,project:string|null};
// The words of a folder read that failed, beside its Try again: the same errors, told to a press on Make, ask for one.
const unreadWords:Record<string,string>={projectUnavailable:'projectFoldersUnread',projectEngineNotReached:'projectFoldersNotAnswered'};
// A folder of an Agent's work folder, opened as a project (design: picker): whose work folder, where in it, its
// folders, each a choice unless it is already a project; a folder's chevron opens it. "Open as a project" makes it one,
// named after the folder, and opens a new Conversation in it. An Agent with no folder at all says where one is made
// (#5472): the Agent's page, which draws its "New folder" for an Administrator or a Manager only.
function FolderPicker({close,opened}:{close:()=>void,opened:(name:string,made:{agent:string,id:string})=>void}) {
 const {t}=useI18n(); const projects=useProjects(); const box=useModal();
 const agents=(projects?.read?.agents??[]).filter(agent=>!agent.unreachable);
 const [agent,setAgent]=useState(agents[0]?.agent??'');
 const [at,setAt]=useState('');
 const [read,setRead]=useState<{key:string,folders?:Folder[],error?:string}|null>(null); const [tries,setTries]=useState(0); const [reads]=useState(readOrder);
 const [made,setMade]=useState<string|null>(null);
 const [chosen,setChosen]=useState<string|null>(null);
 const [busy,setBusy]=useState(false);
 // Closed while the project was being made: it is made and listed, but the page stays where the person went since.
 const live=useRef(true);
 useEffect(()=>()=>{ live.current=false; },[]);
 const name=agents.find(one=>one.agent===agent)?.name??'';
 const company=projects?.company;
 const place=`${agent} ${at}`;
 const go=(nextAgent:string,nextAt:string)=>{ setAgent(nextAgent); setAt(nextAt); setChosen(null); setMade(null); };
 useEffect(()=>{
  if(!agent||!company) return;
  const query=new URLSearchParams({company,intent:'folders',agent,folder:at}), key=`${agent} ${at}`;
  return reads.ask(async signal=>{
   const answer=await fetch(`/api/projects?${query}`,{cache:'no-store',signal});
   const data=await answer.json().catch(()=>null) as {folders?:Folder[],error?:string}|null;
   return answer.ok&&Array.isArray(data?.folders)?{key,folders:data.folders}:{key,error:data?.error??'projectUnavailable'};
  },setRead,{failed:()=>setRead({key,error:'projectUnavailable'})});
 },[agent,at,company,reads,tries]);
 const shown=read?.key===place?read:null;
 const folders=shown?.folders??null; const error=made??shown?.error??null;
 const path=(folder:string)=>at?`${at}/${folder}`:folder;
 const make=async()=>{
  if(!chosen||!projects) return;
  setBusy(true);
  const answer=await projects.act({agent,act:'make',folder:path(chosen)});
  if(!live.current) { if(answer.ok) void projects.refresh(); return; }
  setBusy(false);
  if(!answer.ok) { setMade(answer.error); return; }
  await projects.refresh();
  if(live.current) opened(chosen,{agent,id:String(answer.data.project)});
 };
 const segments=at?at.split('/'):[];
 let list:ReactNode;
 if(error) list=<li className="pk-li"><p className="pk-note" role="alert"><span>{t(made?error:unreadWords[error]??error)}</span>{!made&&<> <TryAgain again={()=>setTries(n=>n+1)}/></>}</p></li>;
 else if(!folders) list=<li className="pk-li"><p className="pk-note" role="status">{t('projectFoldersReading')}</p></li>;
 else if(!folders.length) list=<li className="pk-li"><p className="pk-note">{t('projectFoldersNone')}{!at&&` ${t('projectFoldersMake')}`}</p></li>;
 else list=folders.map(folder=>{ const selected=chosen===folder.name; return <li key={folder.name} className="pk-li">
  <button type="button" className="pk-row" role="radio" aria-checked={selected} aria-disabled={folder.project?true:undefined} onClick={()=>{ if(!folder.project) setChosen(folder.name); }}>
   <ShellIcon name="folder"/><span className="pk-row__txt"><span className="pk-row__n"><bdi>{folder.name}</bdi></span>{folder.project&&<span className="pk-row__m">{t('projectFolderTakenBy',folder.project)}</span>}</span>
   {selected&&<ShellIcon name="check" className="pk-row__sel"/>}</button>
  <button type="button" className="ibtn pk-open" aria-label={t('projectFolderOpen',folder.name)} title={t('projectFolderOpen',folder.name)} onClick={()=>go(agent,path(folder.name))}><ShellIcon name="chevron"/></button>
 </li>; });
 return <dialog ref={box} className="gw modal modal--sm cf-dlg pk-dlg" aria-labelledby="pk-t" onClose={close}>
  <div className="modal__inner">
   <header className="modal__head"><div className="modal__titles"><h2 className="modal__title" id="pk-t">{t('projectOpenFolder')}</h2></div>
    <button type="button" className="ibtn" aria-label={t('close')} onClick={()=>box.current?.close()}><ShellIcon name="x"/></button></header>
   <div className="modal__body pk-body">
    <div className="pk-agents" role="radiogroup" aria-label={t('projectWhoseFolder')}>{agents.map(one=><button key={one.agent} type="button" className="pk-agent" role="radio" aria-checked={one.agent===agent}
     onClick={()=>{ if(one.agent!==agent) go(one.agent,''); }}><AgentFace agent={one.agent} name={one.name} size={18}/><span>{one.name}</span></button>)}</div>
    <nav className="pk-crumbs" aria-label={t('projectWhereYouAre')}><ol>
     <li><button type="button" className="pk-crumb" aria-current={segments.length?undefined:'location'} onClick={()=>go(agent,'')}>{t('projectWorkFolderOf',name)}</button></li>
     {segments.map((segment,index)=><li key={index}><ShellIcon name="chevron"/><button type="button" className="pk-crumb" aria-current={index===segments.length-1?'location':undefined} onClick={()=>go(agent,segments.slice(0,index+1).join('/'))}>{segment}</button></li>)}
    </ol></nav>
    <ul className="pk-list" role="radiogroup" aria-label={t('projectFolders')}>{list}</ul>
   </div>
   <footer className="modal__foot pk-foot"><p className="pk-note" role="status">{chosen?<>{t('projectPickedSay',name,'{1}').split('{1}').map((part,index)=>index?<Fragment key={index}><bdi className="pth" dir="ltr">{path(chosen)}</bdi>{part}</Fragment>:part)}</>:t('projectPickNote')}</p>
    <button type="button" className="btn btn--secondary" onClick={()=>box.current?.close()}>{t('cancel')}</button>
    <button type="button" className="btn btn--primary" disabled={!chosen||busy} onClick={()=>void make()}><ShellIcon name="folder"/>{t('projectOpenAs')}</button></footer>
  </div>
 </dialog>;
}
