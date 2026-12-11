'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { counted, localeFor } from '@/lib/i18n.mjs';
import { recentDay } from '@/lib/sidebar.mjs';
import { ShellIcon } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import { toast } from '@/app/toast';
import { useConversationArchive, type ArchivedChat } from '@/app/conversation-archive';
import { useConversationDelete } from '@/app/conversation-delete';
import { MoreMenu, type MoreMenuItem } from '@/app/more-menu';
import { useConversationAddress } from '@/app/conversation-address';
import { FilterChips, FilterEmpty, ListFilter, ListSort, filtersOn, noFilters, statusWords, useNumber, type ListFilters } from '@/app/conversation-list-tools';
import { conversationSorts, type ConversationSort } from '@/lib/conversation-filter.mjs';
import type { ConversationAsked, ConversationCursor, ConversationPage, ConversationTab, ListedChat } from '@/lib/all-conversations';
// A page of the list as the server action reads it (app/all-conversations-actions.ts conversationListPage), handed in by the
// page so this module imports no server code.
export type ListPageReader=(company:string,tab:ConversationTab,asked:ConversationAsked,after:ConversationCursor|null)=>Promise<ConversationPage|null>;

const subscribe=()=>()=>{};
// A search asks the database once typing pauses.
const searchPause=250;
// How long a page whose Runs are not read yet waits before it is read again (#1601).
const settlePause=1000;
// The rows shown: a page of the server's, or pages joined by Show more (`extended`).
type ShownPage=ConversationPage&{extended?:boolean};
// The order chosen is the person's own, kept in their browser only (#1495): keyed by them, so another account signed in
// in the same browser keeps its own. A browser that keeps nothing (a private window) starts from Updated each time.
const sortKey=(person:string)=>`gtmworks:conversations-sort:${person}`;
const storedSort=(person:string):ConversationSort|null=>{
 try { const kept=window.localStorage.getItem(sortKey(person)); return conversationSorts.includes(kept as ConversationSort)?kept as ConversationSort:null; } catch { return null; }
};
const keepSort=(person:string,sort:ConversationSort)=>{ try { window.localStorage.setItem(sortKey(person),sort); } catch {} };
// What the person asks the list for: which Conversations (Show), the filters, the order and the search.
type Asked={show:ConversationTab,filters:ListFilters,sort:ConversationSort,q:string};
const choicesOf=(asked:Asked)=>({...asked.filters,sort:asked.sort,q:asked.q});

// design-reference-card: renderConvos. The toolbar's Current, Archived and Both lists with their counts, the search behind
// its icon, Filter and the order (#1495; design-reference-conversation/7-conversations-list.html), and the rows: the
// Agent's face, the title, the newest message and its time, or, while its Agent works on it or waits on the person,
// that in words. A page holds fifty rows; "Show more" adds the next fifty after them. The search, the filters and the
// order ask the server, so they read every Conversation, not only the rows shown. A Conversation of the reader's own is
// archived from its row, or several at once by selecting them, with Undo, and restored from the Archived list (#674);
// its row's menu exports it and deletes it (#1261). Every row is a Conversation: Channels left (#923).
// The list from its first page on, as far as `reach` rows, each row once; null when a read fails (#1612).
async function readThrough(read:ListPageReader,company:string,asking:Asked,reach:number):Promise<ShownPage|null> {
 let found=await read(company,asking.show,choicesOf(asking),null).catch(()=>null);
 if(!found) return null;
 let joined:ShownPage=found;
 while(joined.items.length<reach&&found.next) {
  found=await read(company,asking.show,choicesOf(asking),found.next).catch(()=>null);
  if(!found) return null;
  const have=new Set(joined.items.map(item=>item.id));
  joined={...found,extended:true,items:[...joined.items,...found.items.filter(item=>!have.has(item.id))]};
 }
 return joined;
}
export default function AllConversations({slug,company,person,tab,first,conversationListPage}:{slug:string,company:string,person:string,tab:ConversationTab,first:ConversationPage|null,conversationListPage:ListPageReader}) {
 const {t,language}=useI18n();
 const [page,setPage]=useState<ShownPage|null>(first);
 // The toolbar's counts, from the same read as the rows: every later page carries the counts of its own read (#1636).
 const counts=page?.counts??null;
 const [asked,setAsked]=useState<Asked>({show:tab,filters:noFilters,sort:'updated',q:''});
 // What the rows shown answer (the server's first page answers nothing asked): "Show more" extends only a page of what is
 // asked now.
 const [shownFor,setShownFor]=useState<Asked>(asked);
 const [searching,setSearching]=useState(false);
 const [loading,setLoading]=useState(false);
 const ask=useRef(0);
 const field=useRef<HTMLInputElement>(null);
 const browser=useSyncExternalStore(subscribe,()=>true,()=>false);
 useEffect(()=>{ if(searching) field.current?.focus(); },[searching]);
 // An empty search closes when it loses the keyboard; while a press is down it closes once the press ends, so the
 // toolbar does not move under it (on a phone it wraps) and the chip or button pressed gets its click.
 const pressing=useRef(false), leaving=useRef(false);
 useEffect(()=>{
  const down=()=>{ pressing.current=true; };
  const up=()=>{ pressing.current=false; if(!leaving.current) return; leaving.current=false;
   window.setTimeout(()=>{ if(document.activeElement!==field.current) setSearching(false); },0); };
  document.addEventListener('pointerdown',down,true); document.addEventListener('pointerup',up,true); document.addEventListener('pointercancel',up,true);
  return ()=>{ document.removeEventListener('pointerdown',down,true); document.removeEventListener('pointerup',up,true); document.removeEventListener('pointercancel',up,true); };
 },[]);
 const leaveSearch=()=>{
  if(asked.q) return;
  if(pressing.current) leaving.current=true; else setSearching(false);
 };
 // Each read answers only while it is the newest one asked.
 const load=(next:Asked,pause=0)=>{
  setAsked(next);
  const mine=++ask.current;
  window.setTimeout(async()=>{
   if(mine!==ask.current) return;
   const found=await conversationListPage(company,next.show,choicesOf(next),null).catch(()=>null);
   if(mine===ask.current) { setPage(found); setShownFor(next); }
  },pause);
 };
 const search=(value:string)=>load({...asked,q:value},value.trim()?searchPause:0);
 const filter=(filters:ListFilters)=>load({...asked,filters});
 const order=(sort:ConversationSort)=>{ keepSort(person,sort); load({...asked,sort}); };
 // The list the page opened on.
 const [opened]=useState(tab);
 // The order this person chose before, in this browser, once the page is in it: drawn with its first page, unless the
 // person asked for something else meanwhile.
 useEffect(()=>{
  const kept=storedSort(person); if(!kept||kept==='updated') return;
  const mine=++ask.current; const next:Asked={show:opened,filters:noFilters,sort:kept,q:''};
  // A read that failed leaves the server's page as it is, in Updated.
  void conversationListPage(company,next.show,choicesOf(next),null).catch(()=>null).then(found=>{ if(found&&mine===ask.current) { setAsked(next); setPage(found); setShownFor(next); } });
 },[person,company,opened,conversationListPage]);
 const [selected,setSelected]=useState<Set<string>|null>(null);
 // The server's page read again (an archive or a restore from the sidebar or a chat's head refreshes it): the list
 // follows it, and what is asked is asked again, so a row that changed list elsewhere leaves this one.
 const [served,setServed]=useState(first);
 // Each page taken in asks again, even with the same choices: a new request each time (#1601).
 const [reread,setReread]=useState<{asked:Asked}|null>(null);
 const plain=(value:Asked)=>value.show===tab&&!value.q.trim()&&!filtersOn(value.filters)&&value.sort==='updated';
 // A page read for another list (a link to it, or the address Show wrote) is that Show, with the filters, the order and the
 // search kept.
 if(served!==first) {
  const asking:Asked=asked.show===tab?asked:{...asked,show:tab};
  setServed(first); if(asking!==asked) { setAsked(asking); setSelected(null); }
  if(plain(asking)) { setPage(first); setShownFor(asking); } else setReread({asked:asking});
 }
 // A read asked before the server's page was taken in answers nothing now (#1601).
 const adopted=useRef(first);
 useEffect(()=>{ if(adopted.current===served) return; adopted.current=served; ++ask.current; },[served]);
 useEffect(()=>{ if(!reread) return; const mine=++ask.current; const asking=reread.asked;
  void conversationListPage(company,asking.show,choicesOf(asking),null).catch(()=>null).then(found=>{ if(mine===ask.current) { setPage(found); setShownFor(asking); } });
 },[reread,company,conversationListPage]);
 // A page drawn while a Run it holds was not read yet is read again a moment later with the same choices, so "Waiting
 // on you" arrives without a reload (#1601); a few times at most while the Engine has not answered, and never over a
 // page extended or replaced meanwhile. A list extended by Show more is read again page by page, as far as it reached, so
 // every row shown takes its status and the filters hold over all of them (#1612).
 const settles=useRef(0);
 useEffect(()=>{
  if(!page?.settling) { settles.current=0; return; }
  if(settles.current>=3) return;
  settles.current++;
  const seen=page, asking=shownFor, mine=ask.current;
  const timer=window.setTimeout(()=>{
   if(mine!==ask.current) return;
   void readThrough(conversationListPage,company,asking,seen.extended?seen.items.length:0)
    .then(found=>{ if(found&&mine===ask.current) setPage(shown=>shown===seen?found:shown); });
  },settlePause);
  return ()=>window.clearTimeout(timer);
 },[page,shownFor,company,conversationListPage]);
 // The list the rows shown are of.
 const archived=shownFor.show==='archived', both=shownFor.show==='both';
 // What is on screen when an archive, a restore or an Undo is answered, not when it began (#1601).
 const latest=useRef({asked,shownFor});
 useEffect(()=>{ latest.current={asked,shownFor}; });
 // Archived or restored rows leave this list at once, unless it shows both; Undo, or a change from elsewhere, reads it again.
 const {archive,restore,confirm}=useConversationArchive(company,(ids,nowArchived)=>{
  setSelected(null);
  const now=latest.current, list=now.shownFor.show;
  if(list!=='both'&&nowArchived!==(list==='archived')) setPage(shown=>shown&&{...shown,items:shown.items.filter(item=>!ids.includes(item.id))});
  else load(now.asked);
 });
 // A deleted row leaves this list at once.
 const chatActs=useConversationDelete(company,slug,id=>setPage(shown=>shown&&{...shown,items:shown.items.filter(item=>item.id!==id)}));
 const address=useConversationAddress(slug);
 // The next page extends the page it was asked after, as it is now (a row archived meanwhile stays out of it); a page
 // replaced meanwhile (a new search, filter or order, the server's page read again) is left as it is.
 const more=async()=>{
  const after=page?.next;
  // The rows shown answer what is asked now: every change sets both to the same choices.
  if(!after||loading||shownFor!==asked) return;
  const mine=ask.current; setLoading(true);
  const next=await conversationListPage(company,asked.show,choicesOf(asked),after).catch(()=>null);
  setLoading(false);
  if(mine!==ask.current) return;
  if(!next) { toast(t('allConversationsFailed'),{icon:'x'}); return; }
  // A page read from the start again (the order moved meanwhile) brings rows already shown: each is shown once (#1601).
  setPage(shown=>{ if(!shown||shown.next!==after) return shown; const have=new Set(shown.items.map(item=>item.id));
   return {...next,extended:true,items:[...shown.items,...next.items.filter(item=>!have.has(item.id))]}; });
 };
 // Show is one more choice: it keeps the filters, the order and the search, and the address says which list is open, so a
 // reload or a link opens it again.
 const open=(to:ConversationTab)=>{
  if(to===asked.show) return;
  setSelected(null);
  window.history.replaceState(null,'',`/c/${slug}/conversations${to==='current'?'':`?tab=${to}`}`);
  load({...asked,show:to});
 };
 const count=useNumber();
 const tokens=(value:number)=>t(...counted('conversationsTokens',value,new Intl.NumberFormat(localeFor(language),{notation:'compact',maximumFractionDigits:1}).format(value)));
 const now=new Date();
 const time=(value:string)=>new Date(value).toLocaleString(localeFor(language),recentDay(value,now)==='earlier'?{day:'numeric',month:'short'}:{hour:'numeric',minute:'2-digit'});
 // A count that could not be read is left out, never shown as a zero.
 const segment=(key:ConversationTab,icon:'chat'|'archive'|'history',label:string,n:number|null)=>{ const on=key===asked.show;
  return <button type="button" aria-pressed={on} aria-label={n==null?label:`${label} ${count(n)}`} title={on?undefined:label} onClick={()=>open(key)}><ShellIcon name={icon}/>{on&&<span>{label}</span>}{n!=null&&<span className="num chip__n" aria-hidden="true">{count(n)}</span>}</button>; };
 const chatOf=(chat:ListedChat):ArchivedChat=>({id:chat.id,title:chat.title});
 const act=(chats:ListedChat[])=>void (archived?restore:archive)(chats.map(chatOf));
 const toggle=(id:string)=>setSelected(chosen=>{ const next=new Set(chosen); if(next.has(id)) next.delete(id); else next.add(id); return next; });
 const sort=shownFor.sort;
 // Where the time is: the tokens used by that order; else an archived one's mark and date in Both; else its Agent at work
 // on it or waiting on the person, in words; else the time of the order (its start by Created).
 const end=(chat:ListedChat)=>{
  if(sort==='tokens') return chat.tokens!=null?<span className="cv-time num">{tokens(chat.tokens)}</span>:null;
  if(!browser) return null;
  const when=sort==='created'?chat.created:chat.at;
  if(chat.archived&&both) return <time className="cv-time num" dateTime={when}><ShellIcon name="archive"/><span className="sr-only">{t('conversationArchivedMark')}</span>{time(when)}</time>;
  if(!chat.archived&&chat.status!=='idle') return <span className={`cv-time cv-status cv-status--${chat.status}`}>{t(statusWords[chat.status])}</span>;
  return <time className="cv-time num" dateTime={when}>{time(when)}</time>;
 };
 const items=page?.items||[];
 const chosen=items.filter(chat=>selected?.has(chat.id));
 // A selected row's menu holds the acts on the selection, the ones of its bar (#2533): the act of the list shown, over every
 // Conversation chosen, with the same Undo.
 const selectionActs:MoreMenuItem[]=[{key:archived?'restore-selected':'archive-selected',icon:archived?'restore':'archive',label:t(archived?'allConversationsRestoreSelected':'allConversationsArchiveSelected'),note:`${count(chosen.length)} ${t('allConversationsSelected')}`,run:()=>act(chosen)}];
 const row=(chat:ListedChat)=>{ const shelved=both?chat.archived:archived; const selection=!!selected?.has(chat.id); return <li key={chat.id} className={`cv-row${both&&chat.archived?' is-archived':''}`}>
  {selected&&<button type="button" className="sel-box" role="checkbox" aria-checked={selected.has(chat.id)} aria-label={t('allConversationsSelectOne',chat.title)} onClick={()=>toggle(chat.id)}><span>{selected.has(chat.id)&&<ShellIcon name="check"/>}</span></button>}
  <Link className="cv-open" href={`/c/${slug}/conversations/${chat.id}`}>
   <span className="cv-face" aria-hidden="true" title={chat.face.name}><AgentFace agent={chat.face.id} name={chat.face.name} size={28}/></span>
   <span className="od-field"><span className="cv-t od-truncate"><bdi>{chat.title}</bdi></span>{chat.line&&<span className="cv-d od-truncate"><bdi>{chat.line}</bdi></span>}</span>
   {end(chat)}
  </Link>
  {!selected&&<button type="button" className="ib cv-act" aria-label={t(shelved?'allConversationsRestoreOne':'allConversationsArchiveOne',chat.title)} title={t(shelved?'allConversationsRestoreTip':'allConversationsArchiveTip')} onClick={()=>void (shelved?restore:archive)([chatOf(chat)])}><ShellIcon name={shelved?'restore':'archive'}/></button>}
  <MoreMenu look="ib cv-act" className="more-menu cv-menu" area=".cv-row" door={!!selected} label={t(selection?'allConversationsSelecting':'allConversationsMoreOne',chat.title)} items={selection?selectionActs:[
   {key:'export',icon:'download',label:t('conversationExport'),run:()=>void chatActs.exportChat(chatOf(chat))},
   ...address(chat),
   {key:'delete',icon:'trash',label:t('conversationDelete'),run:()=>chatActs.ask(chatOf(chat))}]}/>
 </li>; };
 const wanted=shownFor.q.trim();
 const filtered=filtersOn(shownFor.filters)>0;
 const lists=t(archived?'allConversationsArchived':'allConversationsCurrent');
 // Both shows the archived ones as a part of their own at the end (the server orders them last), under "Archived".
 const current=both?items.filter(chat=>!chat.archived):items, shelved=both?items.filter(chat=>chat.archived):[];
 return <div className="cvp">
  <h1 className="sr-only">{t('allConversations')}</h1>
  <div className="board-tools bt2 cv-tools">
   <div className="segmented cv-seg" role="group" aria-label={t('allConversationsLists')}>{segment('current','chat',t('allConversationsCurrent'),counts?.current??null)}{segment('archived','archive',t('allConversationsArchived'),counts?.archived??null)}{segment('both','history',t('allConversationsBoth'),counts?counts.current+counts.archived:null)}</div>
   {searching||asked.q?<div className="bt-search is-open"><ShellIcon name="search"/><label className="sr-only" htmlFor="cv-q">{t('allConversationsSearch')}</label>
    <input ref={field} type="search" id="cv-q" autoComplete="off" dir="auto" placeholder={t('allConversationsSearch')} value={asked.q} maxLength={200} onChange={event=>search(event.target.value)} onBlur={leaveSearch}/></div>
    :<button type="button" className="ib" aria-label={t('allConversationsSearch')} title={t('allConversationsSearch')} onClick={()=>setSearching(true)}><ShellIcon name="search"/></button>}
   <ListFilter filters={asked.filters} counts={page} onChange={filter}/>
   <ListSort sort={asked.sort} onChange={order}/>
   <span className="od-fill"/>
   {!selected&&!both&&items.length>0&&<button type="button" className="ib" aria-label={t('allConversationsSelect')} title={t('allConversationsSelect')} onClick={()=>setSelected(new Set())}><ShellIcon name="multiSel"/></button>}
  </div>
  <FilterChips filters={asked.filters} counts={page} onChange={filter}/>
  {selected&&<div className="bsel cv-sel" role="region" aria-label={t('allConversationsSelecting')}>
   <span className="bsel__n" aria-live="polite"><b className="num">{count(chosen.length)}</b> {t('allConversationsSelected')}</span>
   <button type="button" className="link-btn" onClick={()=>setSelected(new Set(items.map(chat=>chat.id)))}>{t('allConversationsSelectAll')}</button><span className="od-fill"/>
   <button type="button" className="btn btn--secondary btn--sm" onClick={()=>setSelected(null)}>{t('cancel')}</button>
   <button type="button" className="btn btn--primary btn--sm" disabled={!chosen.length} onClick={()=>act(chosen)}><ShellIcon name={archived?'restore':'archive'}/><span>{t(archived?'allConversationsRestoreSelected':'allConversationsArchiveSelected')}</span></button>
  </div>}
  <div className="cv-body">
   {!page?<p className="col-empty arch-empty" role="alert"><b>{t('allConversationsFailed')}</b></p>
    :items.length?<>{current.length>0&&<ul className="panel-card cv-list" aria-label={lists}>{current.map(row)}</ul>}
     {shelved.length>0&&<><h2 className="cv-part" id="cv-archived">{t('allConversationsArchived')}</h2><ul className="panel-card cv-list" aria-labelledby="cv-archived">{shelved.map(row)}</ul></>}</>
    :filtered?<FilterEmpty filters={shownFor.filters} counts={page} onChange={filter}/>
    :<div className="col-empty arch-empty"><b>{wanted?t('allConversationsNoMatch',wanted):t(archived?'allConversationsArchivedEmpty':'allConversationsEmpty')}</b></div>}
   {page?.next&&<button type="button" className="btn btn--secondary btn--sm cv-more" aria-busy={loading||undefined} disabled={loading||shownFor!==asked} onClick={more}>{t('allConversationsMore')}</button>}
  </div>
  {confirm}{chatActs.confirm}
 </div>;
}
