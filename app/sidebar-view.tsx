'use client';
import { createContext, Fragment, useContext, useId, useLayoutEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { counted } from '@/lib/i18n.mjs';
import { ShellIcon, type ShellIconName } from '@/components/shell-icon';
import { defaultSidebarView, moveBy, moveTo, sidebarSections, sidebarView, type SidebarSection, type SidebarView } from '@/lib/sidebar.mjs';
import { useMoreMenu } from './more-menu';
import { useSidebarRefresh } from './sidebar-live';
import { toast } from './toast';
import './archive-confirm.css';
import './sidebar-view.css';

// The person's own view of the sidebar (#3426; decision 0208): how their Conversations and projects are sorted, grouped
// and filtered, and which sections show, in which order, folded or not. The Shell reads it with the sidebar's own reads
// (public.sidebar_view_kept), so the first draw is already theirs, and every change is drawn at once and kept for them on the
// server (app/api/sidebar/view), so the same person on the laptop and the phone sees the same view. As Hermes Desktop's
// own sidebar view, over gtmworks's lists: an Agent here is Desktop's profile.

export type ViewAgent={id:string,name:string};
// `drawn`: the sections this person's sidebar draws (a Viewer has no Projects), which Customize lists. `customize` opens
// Customize; when it closes, the focus goes back to `back` (by default what had it when it opened).
type SidebarViewPlace={view:SidebarView,change:(next:(view:SidebarView)=>SidebarView)=>void,reset:()=>void,customize:(back?:HTMLElement|null)=>void,agents:ViewAgent[],drawn:readonly SidebarSection[]};
const ViewContext=createContext<SidebarViewPlace|null>(null);
/** The person's sidebar view; outside a Company's Shell (no provider) the default, which changes nothing. */
export function useSidebarView():SidebarViewPlace {
 return useContext(ViewContext)??{view:defaultSidebarView,change:()=>{},reset:()=>{},customize:()=>{},agents:[],drawn:sidebarSections};
}

type Make=(view:SidebarView)=>SidebarView;
type Kept={view:unknown,revision:number};
// How many times running one save is answered that another browser kept a view since, before it says it was not kept.
const rebaseMost=3;
/**
 * `initial`: the Shell's read of the view kept for `person`, with its revision; `known` false when that read failed, and
 * the default is drawn. Every save names `person`, the one this sidebar was drawn for: after another tab signed in as
 * someone else, the route keeps nothing of this one (app/api/sidebar/view), so it never changes another person's view.
 */
export function SidebarViewProvider({company,person,initial,agents,drawn,admin=false,children}:{company:string,person:string,initial:{known:boolean,view:unknown,revision:number},agents:ViewAgent[],drawn:readonly SidebarSection[],admin?:boolean,children:ReactNode}) {
 const {t}=useI18n(); const refresh=useSidebarRefresh();
 const scopeOf=(of:SidebarView)=>`${of.conversations.everyone}:${of.conversations.people.join(',')}`;
 const [view,setView]=useState(()=>sidebarView(initial.view,{admin}));
 // The People choice the server's recent chats were last read for (#3904): only a change to it asks the sidebar poll again.
 const listScope=useRef(scopeOf(sidebarView(initial.known?initial.view:null,{admin})));
 const [customizing,setCustomizing]=useState(false); const back=useRef<HTMLElement|null>(null);
 // Saves go one at a time, each the newest view: a later change never lands before an earlier one, and a run of quick
 // changes sends only the last. `undefined` is nothing to send; null is Reset view, said done only once it is kept.
 const next=useRef<SidebarView|null|undefined>(undefined); const sending=useRef(false);
 // The revision of the view kept for the person that this sidebar builds on, which each save names (#3489), and the
 // changes made since it, not yet kept. A save over an older revision is answered the view another browser of theirs
 // kept since: the changes held are made again on it and sent, so neither browser puts back the other's older choices.
 // Until the view is known (the Shell's read failed), it is read first the same way, so a default drawn for a failed
 // read never replaces the person's own choices.
 const known=useRef(initial.known); const revision=useRef(initial.revision); const held=useRef<Make[]>([]);
 // The view drawn now, for a change made from it: the next change builds on the last, not on a render's stale copy.
 const current=useRef(view);
 const rebased=(kept:Kept)=>{
  if(Number.isSafeInteger(kept.revision)) revision.current=kept.revision; known.current=true;
  let made=sidebarView(kept.view,{admin}); for(const make of held.current) made=sidebarView(make(made),{admin});
  current.current=made; setView(made);
 };
 const send=async()=>{
  if(sending.current) return; sending.current=true;
  if(!known.current) {
   // A body that cannot be read is a failed read too: the lock is let go either way.
   const kept=await fetch(`/api/sidebar/view?company=${company}&person=${person}`,{cache:'no-store'}).then(answer=>answer.ok?answer.json() as Promise<Kept>:null).catch(()=>null);
   if(!kept) { sending.current=false; toast(t('sbViewNotSaved'),{icon:'x'}); return; }
   rebased(kept);
   // A Reset view held stays a Reset view; any other change is sent as the view it is now made on.
   if(next.current!==null) next.current=current.current;
  }
  let rebases=0, keptSomething=false;
  while(next.current!==undefined) {
   const body=next.current; next.current=undefined; const sent=held.current.length;
   const answer=await fetch('/api/sidebar/view',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,person,view:body,revision:revision.current})})
    .then(async answer=>({status:answer.status,body:await answer.json().catch(()=>null) as (Kept&{error?:string})|null}),()=>null);
   if(answer?.status===200&&answer.body) {
    if(Number.isSafeInteger(answer.body.revision)) revision.current=answer.body.revision;
    held.current.splice(0,sent); keptSomething=true;
    if(next.current===undefined&&body===null) toast(t('sbViewResetDone'),{icon:'restore'});
    continue;
   }
   if(answer?.status===409&&answer.body?.error==='sidebarViewChanged'&&rebases++<rebaseMost) {
    rebased(answer.body);
    next.current=(next.current===undefined?body:next.current)===null?null:current.current;
    continue;
   }
   // Still changed by another browser after that many: the view kept is read again before the next change is sent.
   if(answer?.status===409&&answer.body?.error==='sidebarViewChanged') known.current=false;
   if(next.current===undefined) toast(t('sbViewNotSaved'),{icon:'x'});
  }
  sending.current=false;
  // A changed People filter changes which Conversations the sidebar's read lists (#3904).
  if(keptSomething&&listScope.current!==scopeOf(current.current)) { listScope.current=scopeOf(current.current); refresh?.(); }
 };
 const change=(make:Make)=>{
  const made=sidebarView(make(current.current),{admin}); current.current=made; setView(made);
  held.current.push(make); next.current=made; void send();
 };
 // Reset view replaces the whole view, whatever is kept: made again on a view another browser kept, it is still the default.
 const reset=()=>{
  const made=sidebarView(null,{admin}); current.current=made; setView(made);
  held.current.push(()=>sidebarView(null,{admin})); next.current=null; void send();
 };
 const customize=(to?:HTMLElement|null)=>{ back.current=to??(document.activeElement instanceof HTMLElement?document.activeElement:null); setCustomizing(true); };
 // Closed, the focus goes back to what opened it; if Customize hid that (More, or the Conversations and their menu), to
 // a door to Customize that still shows.
 const closed=()=>{
  setCustomizing(false); const opener=back.current; back.current=null;
  const shows=(element:Element|null):element is HTMLElement=>element instanceof HTMLElement&&element.isConnected&&!element.closest('[hidden]')&&element.getClientRects().length>0;
  [opener,document.getElementById('btn-more'),document.querySelector('.lhead .sb-viewbtn')].find(shows)?.focus();
 };
 const value={view,change,reset,customize,agents,drawn};
 return <ViewContext.Provider value={value}>{children}{customizing&&<CustomizeSidebar close={closed}/>}</ViewContext.Provider>;
}

/**
 * The sidebar's sections in the person's order, the hidden ones left out. More is not here: it stays in the foot.
 * `working`: sections whose part does work besides what it shows (the Conversations count what is unread for the page's
 * title and the phone's menu button, and read the open one; the Add-ons keep their last good read, app/sidebar-addons):
 * hidden, they stay drawn, unseen, after the shown ones. Each is held in one box (`.sb-part`, no box of its own while
 * shown) in one list with the rest, so hiding or showing it moves that box and does not draw the part anew: what it held
 * stays (the Add-ons page's word on an Add-on, read nowhere else at Settings' own address).
 */
export function SidebarSections({parts,working=[]}:{parts:Partial<Record<SidebarSection,ReactNode>>,working?:SidebarSection[]}) {
 const {view}=useSidebarView(); const hidden=(key:SidebarSection)=>view.sections.hidden.includes(key);
 const shown=view.sections.order.filter(key=>!hidden(key));
 return <>{[...shown,...working.filter(hidden)].map(key=>working.includes(key)
  ?<div key={key} className="sb-part" hidden={hidden(key)}>{parts[key]}</div>
  :<Fragment key={key}>{parts[key]}</Fragment>)}</>;
}

/** A part drawn only while the person shows its section (the rail's More, #3701). */
export function SidebarShown({section,children}:{section:SidebarSection,children:ReactNode}) {
 const {view}=useSidebarView();
 return view.sections.hidden.includes(section)?null:<>{children}</>;
}

/** Whether a section is folded, and the press that folds or opens it; kept with the view, so it stays after a reload. */
export function useSectionFold(section:SidebarSection) {
 const {view,change}=useSidebarView();
 const folded=view.sections.folded.includes(section);
 const toggle=()=>change(was=>({...was,sections:{...was.sections,folded:folded?was.sections.folded.filter(key=>key!==section):[...was.sections.folded,section]}}));
 return {folded,toggle};
}

/** The button beside a section's head that folds and opens it (`controls`: its body's id), named for its section. */
export function FoldButton({section,name,controls}:{section:SidebarSection,name:string,controls:string}) {
 const {t}=useI18n(); const {folded,toggle}=useSectionFold(section);
 return <HeadChevron name={t('sbViewSectionNamed',name)} title={t(folded?'sbViewUnfold':'sbViewFold',name)} open={!folded} controls={folded?undefined:controls} press={toggle}/>;
}

/** The chevron of a section's head, down while what it `controls` is open. */
export function HeadChevron({name,title,open,controls,press}:{name:string,title:string,open:boolean,controls?:string,press:()=>void}) {
 return <button type="button" className="ibtn sb-fold" aria-label={name} aria-expanded={open} aria-controls={controls} title={title} onClick={press}><ShellIcon name="chevronDown"/></button>;
}

/** How a filter that hides rows says so in its section's head: one press clears it. */
export function FilterOn({hidden,clear}:{hidden:number,clear:()=>void}) {
 const {t}=useI18n();
 const said=hidden?t(...counted('sbViewFiltered',hidden)):t('sbViewFilteredNone');
 return <button type="button" className="sb-filtered" aria-label={t('sbViewClearFilter',said)} title={t('sbViewClearFilter',said)} onClick={clear}>
  <ShellIcon name="filter"/><span aria-hidden="true">{said}</span><ShellIcon name="x"/>
 </button>;
}

export type ViewChoice={key:string,label:string,note?:string,heading?:string,checked:boolean,run:()=>void};
export type ViewGroup={key:string,label:string,kind:'radio'|'check',choices:ViewChoice[]};
type ViewAct={key:string,label:string,icon:ShellIconName,run:()=>void};

/**
 * A section's view options (#3426): a named button opening a menu of groups (Sort, Group, Filter), each choice a radio or
 * a checkbox item, then its acts (Customize, Reset view). A choice changes the list at once and leaves the menu open, so
 * several can be made; an act closes it. The keys are every "More" menu's (app/more-menu.tsx): the arrows, Home and End
 * move through the items, Escape gives the keyboard back to the button, a press outside closes it.
 */
export function ViewMenu({label,groups,acts,on,top}:{label:string,groups:ViewGroup[],acts:ViewAct[],on:boolean,top?:(close:()=>void)=>ReactNode}) {
 const id=useId();
 const {open,box,button,pop,close,keys,toggle,under}=useMoreMenu();
 return <div ref={box} className="more-menu sb-viewmenu">
  <button ref={button} type="button" className={`ibtn sb-viewbtn${on?' is-on':''}`} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={under} aria-controls={open?id:undefined} onClick={toggle}><ShellIcon name="sort"/></button>
  {open&&<div ref={pop} className="menu more-menu__pop sb-viewpop" id={id} role="menu" aria-label={label} onKeyDown={keys}>
   {top?.(close)}
   {top&&groups.length>0&&<div className="menu__sep" role="separator"/>}
   {groups.map((group,index)=><Fragment key={group.key}>{index>0&&<div className="menu__sep" role="separator"/>}
    <div role="group" aria-labelledby={`${id}-${group.key}`}>
     <div className="menu__label" id={`${id}-${group.key}`}>{group.label}</div>
     {group.choices.map(choice=><Fragment key={choice.key}>{choice.heading&&<div className="menu__label">{choice.heading}</div>}
      <button type="button" className="menu__item" role={group.kind==='radio'?'menuitemradio':'menuitemcheckbox'} aria-checked={choice.checked} onClick={choice.run}>
       <span className="menu__t">{choice.note?<><span>{choice.label}</span><span className="menu__d">{choice.note}</span></>:choice.label}</span>
       <span className="sb-viewpop__mark" aria-hidden="true">{choice.checked&&<ShellIcon name="check"/>}</span>
      </button></Fragment>)}
    </div></Fragment>)}
   {acts.map((act,index)=><Fragment key={act.key}>{index===0&&<div className="menu__sep" role="separator"/>}
    <button type="button" className="menu__item" role="menuitem" onClick={()=>{ close(); act.run(); }}><ShellIcon name={act.icon}/><span className="menu__t">{act.label}</span></button></Fragment>)}
  </div>}
 </div>;
}

/** The acts every view menu ends with: Customize the sidebar and Reset view. */
export function useViewActs():ViewAct[] {
 const {t}=useI18n(); const {customize,reset}=useSidebarView();
 return [{key:'customize',label:t('sbViewCustomizeOpen'),icon:'gear',run:()=>customize()},{key:'reset',label:t('sbViewReset'),icon:'restore',run:reset}];
}

/**
 * The Agents a view menu filters by, each a checkbox. A press toggles its one Agent in the list the change is made on
 * (`toggle` gets how), never sets the list it was drawn with: made again on the kept view (a failed read, above), it
 * adds or takes away that Agent only, and the others kept there stay.
 */
export function agentChoices(agents:ViewAgent[],chosen:readonly string[],toggle:(change:(was:readonly string[])=>string[])=>void):ViewChoice[] {
 return agents.map(agent=>({key:agent.id,label:agent.name,checked:chosen.includes(agent.id),
  run:()=>{ const on=!chosen.includes(agent.id); toggle(was=>on?[...was.filter(id=>id!==agent.id),agent.id]:was.filter(id=>id!==agent.id)); }}));
}

const sectionWords:Record<SidebarSection,string>={agents:'agents',projects:'projects',conversations:'conversations',addons:'settingsAddons',more:'shellMore'};

/** One move said aloud, for the keyboard and screen readers (a list reordered by a key is otherwise silent). */
export function useMoveSaid() {
 const [said,setSaid]=useState('');
 return {said,say:setSaid,live:<p className="sr-only" role="status" aria-live="polite">{said}</p>};
}

/**
 * Customize the sidebar (#3426): each section shown or hidden by its checkbox, and ordered by dragging its row or by its
 * Move up and Move down buttons; More stays at the foot, where #3418 put it, and shows or hides only. More and
 * Conversations both open this window, so one of them always shows (lib/sidebar.mjs). Reset view puts every choice back.
 */
function CustomizeSidebar({close}:{close:()=>void}) {
 const {t}=useI18n(); const {view,change,reset,drawn}=useSidebarView();
 const box=useRef<HTMLDialogElement>(null);
 useLayoutEffect(()=>{ const dialog=box.current; if(dialog&&!dialog.open) dialog.showModal(); },[]);
 const {say,live}=useMoveSaid();
 const [dragged,setDragged]=useState<SidebarSection|null>(null);
 // The sections this sidebar draws, in the person's order; More, in the foot, last and apart.
 const name=(key:SidebarSection)=>t(sectionWords[key]);
 // A move is made on the order kept, so made again on a view another browser kept since (#3489) it moves this section
 // only. A section this sidebar does not draw keeps its place after them, and More its place at the end, in the foot.
 const drawnOrder=(of:SidebarView)=>of.sections.order.filter(key=>key!=='more'&&drawn.includes(key)) as SidebarSection[];
 const place=(key:SidebarSection,move:(order:SidebarSection[])=>SidebarSection[])=>{
  change(was=>{ const to=move(drawnOrder(was)); return {...was,sections:{...was.sections,order:[...to,...was.sections.order.filter(one=>!to.includes(one)&&one!=='more'),'more']}}; });
  const to=move(order); say(t('sbViewMoved',name(key),to.indexOf(key)+1,to.length));
 };
 const order=drawnOrder(view);
 const shown=(key:SidebarSection)=>!view.sections.hidden.includes(key);
 // Hiding the last of More and Conversations would hide this window's doors: that checkbox is held.
 const held=(key:SidebarSection)=>shown(key)&&(key==='more'||key==='conversations')&&!shown(key==='more'?'conversations':'more');
 const show=(key:SidebarSection,on:boolean)=>change(was=>({...was,sections:{...was.sections,hidden:on?was.sections.hidden.filter(one=>one!==key):[...was.sections.hidden,key]}}));
 const drop=(event:DragEvent,key:SidebarSection)=>{ event.preventDefault(); if(dragged&&dragged!==key) place(dragged,list=>moveTo(list,dragged,list.indexOf(key))); setDragged(null); };
 const row=(key:SidebarSection,index:number|null)=>{
  const keep=held(key);
  return <li key={key} className={`sbc-row${dragged===key?' is-dragged':''}`} draggable={index!==null} data-section={key}
   onDragStart={event=>{ if(index===null) return; event.dataTransfer.effectAllowed='move'; event.dataTransfer.setData('text/plain',key); setDragged(key); }}
   onDragOver={event=>{ if(dragged&&index!==null) event.preventDefault(); }} onDrop={event=>drop(event,key)} onDragEnd={()=>setDragged(null)}>
   {index!==null?<span className="sbc-grip" title={t('sbViewDragHint')} aria-hidden="true"><ShellIcon name="grip"/></span>:<span className="sbc-grip"/>}
   <label className="sbc-show"><input type="checkbox" checked={shown(key)} aria-disabled={keep||undefined} aria-describedby={keep?`sbc-keep-${key}`:index===null?'sbc-foot':undefined}
    aria-label={t('sbViewShowSection',name(key))} onChange={event=>{ if(keep) return; show(key,event.target.checked); }}/>
    <span className="sbc-name">{name(key)}</span></label>
   {keep&&<span className="sbc-note" id={`sbc-keep-${key}`}>{t('sbViewKeepOne')}</span>}
   {index===null?<span className="sbc-note" id="sbc-foot">{t('sbViewAtFoot')}</span>:<span className="sbc-moves">
    <button type="button" className="ibtn" aria-label={t('sbViewMoveUp',name(key))} title={t('sbViewMoveUp',name(key))} disabled={index===0} onClick={()=>place(key,list=>moveBy(list,key,-1))}><ShellIcon name="up"/></button>
    <button type="button" className="ibtn" aria-label={t('sbViewMoveDown',name(key))} title={t('sbViewMoveDown',name(key))} disabled={index===order.length-1} onClick={()=>place(key,list=>moveBy(list,key,1))}><ShellIcon name="arrowDown"/></button>
   </span>}
  </li>;
 };
 return <dialog ref={box} className="gw modal modal--sm cf-dlg sbc-dlg" aria-labelledby="sbc-t" aria-describedby="sbc-d" onClose={close}>
  <div className="modal__inner">
   <header className="modal__head"><div className="modal__titles"><h2 className="modal__title" id="sbc-t">{t('sbViewCustomize')}</h2><p className="modal__sub" id="sbc-d">{t('sbViewCustomizeSay')}</p></div>
    <button type="button" className="ibtn" aria-label={t('close')} onClick={()=>box.current?.close()}><ShellIcon name="x"/></button></header>
   <div className="modal__body">
    <ol className="sbc-list" aria-label={t('sbViewSections')}>{order.map((key,index)=>row(key,index))}{row('more',null)}</ol>
    {live}
   </div>
   <footer className="modal__foot">
    <button type="button" className="btn btn--secondary" onClick={()=>{ reset(); }}><ShellIcon name="restore"/>{t('sbViewReset')}</button>
    <span className="od-fill"/>
    <button type="button" className="btn btn--primary" autoFocus onClick={()=>box.current?.close()}>{t('sbViewDone')}</button>
   </footer>
  </div>
 </dialog>;
}
