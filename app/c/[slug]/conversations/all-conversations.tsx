'use client';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useHydrated } from '@/lib/hydrated';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { counted, locale } from '@/lib/i18n.mjs';
import { recentDay } from '@/lib/sidebar.mjs';
import { newId } from '@/lib/new-id';
import { ShellIcon } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import { PersonFace, type PersonPhoto } from '@/app/person-face';
import { toast } from '@/app/toast';
import { useConversationArchive, type ArchivedChat } from '@/app/conversation-archive';
import { useConversationDelete } from '@/app/conversation-delete';
import { MoreMenu, type MoreMenuItem } from '@/app/more-menu';
import { useConversationAddress } from '@/app/conversation-address';
import { keepPageNarrowed, pageNarrowed } from '@/app/narrowed';
import { broughtOver, goesOver } from '@/lib/quiet-moment';
import { FilterChips, FilterEmpty, ListFilter, ListSort, filtersOn, noFilters, statusWords, useNumber, type ListFilters } from '@/app/conversation-list-tools';
import { conversationSorts, type ConversationSort } from '@/lib/conversation-filter.mjs';
import type { ConversationAsked, ConversationCursor, ConversationPage, ConversationTab, ListedChat } from '@/lib/all-conversations';
import { shownName, useAgentRenames } from '@/app/agent-renames';
import { yearSaid } from '@/lib/work-date.mjs';
import { useChatNames } from '@/app/chat-name';
import { cutOffSince, doubtReach, onReach } from '@/lib/install-reach';
// A page of the list as the server action reads it (app/all-conversations-actions.ts conversationListPage), handed in by the
// page so this module imports no server code.
export type ListPageReader=(company:string,tab:ConversationTab,asked:ConversationAsked,after:ConversationCursor|null)=>Promise<ConversationPage|null>;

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
type People=readonly (PersonPhoto&{former?:boolean})[];

// The line is the first message's opening words (lib/conversation-list.ts), and many titles are too: then it only says
// the title again, whole or cut short.
const sameWords=(title:string,line:string)=>title.trim().startsWith(line.trim().replace(/(\.{3}|…)$/,''));

// design-reference-card: renderConvos. The toolbar's Current, Archived and Both lists with their counts, the search behind
// its icon, Filter and the order (#1495; design-reference-conversation/7-conversations-list.html), and the rows: the
// Agent's face, the title, the newest message and its time, or, while its Agent works on it or waits on the person,
// that in words. A page holds fifty rows; "Show more" adds the next fifty after them. The search, the filters and the
// order ask the server, so they read every Conversation, not only the rows shown. A Conversation of the reader's own is
// archived from its row, or several at once by selecting them, with Undo, and restored from the Archived list (#674);
// its row's menu exports it and deletes it (#1261). Every row is a Conversation: Channels left (#923).
// The list from its first page on, as far as `reach` rows, each row once; null when a read fails (#1612). The server is asked
// for all of them at once, and for a page more while it answers fewer.
async function readThrough(read:ListPageReader,company:string,asking:Asked,reach:number):Promise<ShownPage|null> {
 // Cut off, nothing is asked: the list stays as it is, and is read once the install answers again.
 if(cutOffSince()!==null) return null;
 let found=await read(company,asking.show,{...choicesOf(asking),...(reach?{reach}:{})},null).catch(()=>null);
 if(!found) return null;
 let joined:ShownPage=reach?{...found,extended:true}:found;
 while(joined.items.length<reach&&found.next) {
  found=await read(company,asking.show,choicesOf(asking),found.next).catch(()=>null);
  if(!found) return null;
  const have=new Set(joined.items.map(item=>item.id));
  joined={...found,extended:true,items:[...joined.items,...found.items.filter(item=>!have.has(item.id))]};
 }
 return joined;
}
// The list as it was left, by a row, a tab, the side panel or a key: what was asked, the rows and how far down they were. Back
// puts it there again; the list opened any other way begins at its start. Its id is on the list's history entry (Next.js keeps
// its own state there, the mark is added beside it), and the rest in this tab's memory only, of the last lists seen.
const mark='gwConversationList', listsKept=10;
type LeftAt={id:string,person:string,company:string,asked:Asked,page:ShownPage,top:number};
const listsSeen=new Map<string,LeftAt>();
const markHere=()=>(window.history.state as Record<string,unknown>|null)?.[mark];
// Only the list its address names: one list drawn on may have more than one entry.
const cameBackTo=(person:string,company:string)=>{
 const at=typeof window==='undefined'?undefined:listsSeen.get(String(markHere())); if(at?.person!==person||at.company!==company) return null;
 return at.asked.show===(new URLSearchParams(window.location.search).get('tab')??'current')?at:null;
};
function keep(at:Omit<LeftAt,'top'>) {
 const top=listsSeen.get(at.id)?.top??0; listsSeen.delete(at.id); listsSeen.set(at.id,{...at,top}); if(listsSeen.size>listsKept) listsSeen.delete(listsSeen.keys().next().value!);
 if(markHere()!==at.id) window.history.replaceState({...(window.history.state as object|null),[mark]:at.id},'');
}
// How far down a list is, as it is scrolled; one out of sight, under the frame of the page on its way, has no height to read.
function noteTop(id:string|undefined,box:HTMLElement|null) { const list=id&&listsSeen.get(id); if(list&&box?.clientHeight) list.top=box.scrollTop; }
// Its search and filters outlive that memory (#5420, app/narrowed.ts): a reload reads the list again as it was narrowed.
type Narrowed=Pick<Asked,'filters'|'q'>;
const strings=(value:unknown)=>Array.isArray(value)?value.filter((one):one is string=>typeof one==='string'):[];
const narrowedHere=():Narrowed|null=>{
 const kept=pageNarrowed('conversations') as {q?:unknown,filters?:Partial<Record<keyof ListFilters,unknown>>}|null; if(!kept) return null;
 const {statuses,agents,owners,everyone}=kept.filters??{};
 return {q:typeof kept.q==='string'?kept.q:'',filters:{statuses:strings(statuses).filter((one):one is ListFilters['statuses'][number]=>one in statusWords),agents:strings(agents),owners:strings(owners),everyone:everyone===true}};
};
// How far Show more took the list, over the load a page makes of itself (#5814): read as far again, so its reader finds their place.
const reachOver='list-reach:'; let [[,reached]=['',0]]=broughtOver<number>(reachOver);
const sameList=(a:Asked,b:Asked)=>a.show===b.show&&JSON.stringify(choicesOf(a))===JSON.stringify(choicesOf(b));
export default function AllConversations({slug,company,person,tab,first,people,conversationListPage}:{slug:string,company:string,person:string,tab:ConversationTab,first:ConversationPage|null,people?:People,conversationListPage:ListPageReader}) {
 const {t}=useI18n();
 const renamed=useAgentRenames();
 const [back]=useState(()=>cameBackTo(person,company));
 const [page,setPage]=useState<ShownPage|null>(back?.page??first);
 const shownPage=useMemo(()=>page&&Object.keys(renamed).length?{...page,choices:{...page.choices,agents:page.choices.agents.map(agent=>({...agent,name:shownName(renamed,agent.id,agent.name)}))}}:page,[page,renamed]);
 // The toolbar's counts, from the same read as the rows: every later page carries the counts of its own read (#1636).
 const counts=page?.counts??null;
 // The last read asked failed (#4217): said over the rows it was to read again, or in their place, with Try again.
 const [failed,setFailed]=useState(!first&&!back);
 const [asked,setAsked]=useState<Asked>(back?.asked??{show:tab,filters:noFilters,sort:'updated',q:''});
 // What the rows shown answer (the server's first page answers nothing asked): "Show more" extends only a page of what is
 // asked now.
 const [shownFor,setShownFor]=useState<Asked>(asked);
 const [loading,setLoading]=useState(false);
 // How far the list is to be read again over a page's own load (#5814), until it was.
 const [reaches,setReaches]=useState(()=>reached);
 const ask=useRef(0);
 const field=useRef<HTMLInputElement>(null);
 const browser=useHydrated();
 // Each read answers only while it is the newest one asked.
 const load=(next:Asked,pause=0)=>{
  setAsked(next);
  const mine=++ask.current;
  window.setTimeout(async()=>{
   if(mine!==ask.current) return;
   const found=await readThrough(conversationListPage,company,next,drawn.current.reach(next));
   if(mine===ask.current) land(found,next);
  },pause);
 };
 // A page that was read takes the rows' place. A read that failed keeps the rows only when they answer the same choices:
 // rows of another list under the choices now pressed would say what is not so.
 const land=(found:ShownPage|null,next:Asked)=>{
  setFailed(!found);
  if(found) { setPage(found); setReaches(0); } else if(!sameList(next,shownFor)) setPage(null);
  setShownFor(next);
 };
 // How many rows a read of `next` goes to: as far as Show more took the list when it is the one shown, so an archive, an Undo
 // or a change from elsewhere leaves the reader where they are; a new list begins with its first page.
 const reach=(next:Asked)=>page?.extended&&sameList(next,shownFor)?page.items.length:reaches;
 // The three as this draw has them, for what answers later.
 const drawn=useRef({land,reach,again:()=>{}}); useEffect(()=>{ drawn.current={land,reach,again:()=>load(asked)}; });
 const search=(value:string)=>load({...asked,q:value},value.trim()?searchPause:0);
 const filter=(filters:ListFilters)=>load({...asked,filters});
 const order=(sort:ConversationSort)=>{ keepSort(person,sort); load({...asked,sort}); };
 // The list the page opened on.
 const [opened]=useState(tab);
 // The order this person chose before, in this browser, and what this list was narrowed by before a reload, once the page is
 // in it: drawn with its first page, unless the person asked for something else meanwhile.
 useEffect(()=>{
  if(back) return;
  const reach=reached; reached=0;
  const kept=storedSort(person)??'updated', narrowed=narrowedHere(); if(kept==='updated'&&!narrowed&&!reach) return;
  const mine=++ask.current; const next:Asked={show:opened,filters:noFilters,q:'',...narrowed,sort:kept};
  // A read that failed leaves the server's page as it is, in Updated.
  void readThrough(conversationListPage,company,next,reach).then(found=>{ if(mine!==ask.current) return;
   if(found) { setAsked(next); setPage(found); setShownFor(next); setReaches(0); } else if(reach) { setAsked(next); setFailed(true); } });
 },[person,company,opened,back,conversationListPage]);
 useEffect(()=>goesOver(over=>{ if(page?.extended) over[reachOver]=page.items.length; }),[page]);
 const [selected,setSelected]=useState<Set<string>|null>(null);
 // The server's page read again (an archive or a restore from the sidebar or a chat's head refreshes it): the list
 // follows it, and what is asked is asked again, so a row that changed list elsewhere leaves this one.
 const [served,setServed]=useState(first);
 // Each page taken in asks again, even with the same choices: a new request each time (#1601).
 const [reread,setReread]=useState<{asked:Asked}|null>(null);
 const plain=(value:Asked)=>value.show===tab&&!value.q.trim()&&!filtersOn(value.filters)&&value.sort==='updated';
 // A page read for another list (a link to it, or the address Show wrote) is that Show, with the filters, the order and the
 // search kept. One asked for before the person chose the list the address names now (#4435: Done in the sidebar, then
 // Archived at once) is of the list they left: what they chose is asked again.
 const named=useSearchParams().get('tab')??'current'; const left=tab!==named&&asked.show===named;
 if(served!==first) {
  const asking:Asked=asked.show===tab||left?asked:{...asked,show:tab};
  setServed(first); if(asking!==asked) { setAsked(asking); setSelected(null); }
  if(plain(asking)&&!reach(asking)) { if(first||asking.show!==shownFor.show||!plain(shownFor)) setPage(first); setFailed(!first); setShownFor(asking); } else setReread({asked:asking});
 }
 // A read asked before the server's page was taken in answers nothing now (#1601).
 const adopted=useRef(first);
 useEffect(()=>{ if(adopted.current===served) return; adopted.current=served; ++ask.current; },[served]);
 useEffect(()=>{ if(!reread) return; const mine=++ask.current; const asking=reread.asked;
  void readThrough(conversationListPage,company,asking,drawn.current.reach(asking)).then(found=>{ if(mine===ask.current) drawn.current.land(found,asking); });
 },[reread,company,conversationListPage]);
 // Back from a Conversation opened here: the rows as they were at once, where they were, then read again.
 const box=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>{ if(back&&box.current) box.current.scrollTop=back.top; },[back]);
 useEffect(()=>{ if(back) drawn.current.again(); },[back]);
 // Kept as it changes, once its rows answer what is asked.
 const id=useRef(back?.id);
 useEffect(()=>{ if(!page||shownFor!==asked) return; id.current??=newId();
  keep({id:id.current,person,company,asked,page}); noteTop(id.current,box.current);
  keepPageNarrowed('conversations',asked.q.trim()||filtersOn(asked.filters)?{q:asked.q,filters:asked.filters}:null); },[page,asked,shownFor,person,company]);
 // Once the install answers again, the browser reads what it could not.
 useEffect(()=>{ if(!failed) return; doubtReach(); return onReach(()=>drawn.current.again()); },[failed]);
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
 // The keyboard keeps its place when what had it leaves (#5742): Select and its bar take turns, and a row leaves with its
 // own act. `after` names the row that has it once the list is drawn; none names Select, or the search field.
 const select=useRef<HTMLButtonElement>(null), selectAll=useRef<HTMLButtonElement>(null), after=useRef<string>(undefined);
 const leaving=(ids:string[],stay:boolean)=>{
  if(selected) { after.current=''; return; }
  const rows=[...box.current?.querySelectorAll<HTMLElement>('.cv-row')||[]];
  const at=rows.findIndex(row=>row.contains(document.activeElement));
  const of=rows[at]?.dataset.id;
  if(!of||!ids.includes(of)) return;
  after.current=stay?of:[...rows.slice(at+1),...rows.slice(0,at).reverse()].find(row=>!ids.includes(row.dataset.id!))?.dataset.id??'';
 };
 useLayoutEffect(()=>{
  const to=after.current; after.current=undefined;
  if(to===undefined||document.activeElement!==document.body) return;
  const node=to==='all'?selectAll.current:to&&box.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(to)}"] .cv-open`);
  (node||select.current||field.current)?.focus({preventScroll:true});
 },[page,selected]);
 // Archived or restored rows leave this list at once, unless it shows both; Undo, or a change from elsewhere, reads it again.
 const {archive,restore,confirm,busy:archiving}=useConversationArchive(company,(ids,nowArchived)=>{
  // An Undo leaves with its toast and has the keyboard on the page: it goes to the row brought back.
  const undone=!nowArchived&&document.activeElement===document.body;
  setSelected(null);
  const now=latest.current, list=now.shownFor.show;
  leaving(ids,list==='both');
  if(undone) after.current=ids[0];
  if(list!=='both'&&nowArchived!==(list==='archived')) setPage(shown=>shown&&{...shown,items:shown.items.filter(item=>!ids.includes(item.id))});
  else load(now.asked);
 });
 // A deleted row leaves this list at once.
 const chatActs=useConversationDelete(company,slug,id=>{ leaving([id],false); setPage(shown=>shown&&{...shown,items:shown.items.filter(item=>item.id!==id)}); });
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
  if(to===asked.show&&!failed) return;
  setSelected(null);
  window.history.replaceState(null,'',`/c/${slug}/conversations${to==='current'?'':`?tab=${to}`}`);
  load({...asked,show:to});
 };
 const count=useNumber();
 const tokens=(value:number)=>t(...counted('conversationsTokens',value,new Intl.NumberFormat(locale,{notation:'compact',maximumFractionDigits:1}).format(value)));
 const now=new Date();
 const time=(value:string)=>new Date(value).toLocaleString(locale,recentDay(value,now)==='earlier'?{day:'numeric',month:'short',...yearSaid(value,undefined,now)}:{hour:'numeric',minute:'2-digit'});
 // A count that could not be read is left out, never shown as a zero.
 // Each list by its name and count in words (#3706; design-reference-layout #/conversations: "Current · 11").
 const segment=(key:ConversationTab,label:string,n:number|null)=>{ const on=key===asked.show;
  return <button type="button" aria-pressed={on} aria-label={n==null?label:`${label} ${count(n)}`} onClick={()=>open(key)}><span>{label}</span>{n!=null&&<span className="num chip__n" aria-hidden="true">· {count(n)}</span>}</button>; };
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
 // A row renamed elsewhere since the list was read is named as its sidebar row is.
 const items=useChatNames(page?.items||[],chat=>chat.face.name);
 const chosen=items.filter(chat=>selected?.has(chat.id));
 // A selected row's menu holds the acts on the selection, the ones of its bar (#2533): the act of the list shown, over every
 // Conversation chosen, with the same Undo.
 const selectionActs:MoreMenuItem[]=[{key:archived?'restore-selected':'archive-selected',icon:archived?'restore':'archive',label:t(archived?'allConversationsRestoreSelected':'allConversationsArchiveSelected'),note:`${count(chosen.length)} ${t('allConversationsSelected')}`,run:()=>act(chosen)}];
 const row=(chat:ListedChat)=>{ const shelved=both?chat.archived:archived; const selection=!!selected?.has(chat.id); const faceName=shownName(renamed,chat.face.id,chat.face.name); return <li key={chat.id} data-id={chat.id} className={`cv-row${both&&chat.archived?' is-archived':''}`}>
  {selected&&<button type="button" className="sel-box" role="checkbox" aria-checked={selected.has(chat.id)} aria-label={t('allConversationsSelectOne',chat.title)} onClick={()=>toggle(chat.id)}><span>{selected.has(chat.id)&&<ShellIcon name="check"/>}</span></button>}
  <Link className="cv-open" href={`/c/${slug}/conversations/${chat.id}`}>
   <span className="cv-face" aria-hidden="true" title={faceName}><AgentFace agent={chat.face.id} name={faceName} size={28}/></span>
   {chat.owner&&chat.owner.id!==person&&<span className="cv-owner" title={chat.owner.name}><PersonFace person={chat.owner.id} name={chat.owner.name} photo={chat.owner.photo} size={20}/><bdi className="cv-owner__n">{chat.owner.name}</bdi></span>}
   <span className="od-field"><span className="cv-t od-truncate"><bdi>{chat.title}</bdi></span>{chat.line&&!sameWords(chat.title,chat.line)&&<span className="cv-d od-truncate"><bdi>{chat.line}</bdi></span>}</span>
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
 return <div className="cvp" ref={box} aria-busy={browser&&reaches>0&&!failed||undefined} onScroll={()=>noteTop(id.current,box.current)}>
  <div className="board-tools bt2 cv-tools">
   <div className="segmented cv-seg" role="group" aria-label={t('allConversationsLists')}>{segment('current',t('allConversationsCurrent'),counts?.current??null)}{segment('archived',t('allConversationsArchived'),counts?.archived??null)}{segment('both',t('allConversationsBoth'),counts?counts.current+counts.archived:null)}</div>
   {/* The search is a field of the bar, always open (#3706; design-reference-layout #/conversations). */}
   <div className="bt-search is-open cv-search"><ShellIcon name="search"/><label className="sr-only" htmlFor="cv-q">{t('allConversationsSearch')}</label>
    <input ref={field} type="search" id="cv-q" autoComplete="off" dir="auto" placeholder={t('allConversationsSearch')} value={asked.q} maxLength={200} onChange={event=>search(event.target.value)}/></div>
   <ListFilter filters={asked.filters} counts={shownPage} people={people} onChange={filter}/>
   <ListSort sort={asked.sort} onChange={order}/>
   <span className="od-fill"/>
   {!selected&&!both&&items.length>0&&<button ref={select} type="button" className="link-btn cv-select" aria-label={t('allConversationsSelect')} onClick={()=>{ after.current='all'; setSelected(new Set()); }}>{t('allConversationsSelectShort')}</button>}
  </div>
  <FilterChips filters={asked.filters} counts={shownPage} people={people} onChange={filter}/>
  {selected&&<div className="bsel cv-sel" role="region" aria-label={t('allConversationsSelecting')}>
   <span className="bsel__n" aria-live="polite"><b className="num">{count(chosen.length)}</b> {t('allConversationsSelected')}</span>
   <button ref={selectAll} type="button" className="link-btn" onClick={()=>setSelected(new Set(items.map(chat=>chat.id)))}>{t('allConversationsSelectAll')}</button><span className="od-fill"/>
   <button type="button" className="btn btn--secondary btn--sm" onClick={()=>{ after.current=''; setSelected(null); }}>{t('cancel')}</button>
   <button type="button" className="btn btn--primary btn--sm" aria-busy={archiving||undefined} disabled={!chosen.length||archiving} onClick={()=>act(chosen)}><ShellIcon name={archived?'restore':'archive'}/><span>{t(archived?'allConversationsRestoreSelected':'allConversationsArchiveSelected')}</span></button>
  </div>}
  <div className="cv-body">
   {failed&&<p className={page?'note convo-status':'col-empty arch-empty'} role="alert"><b>{t('allConversationsFailed')}</b> <button type="button" className="link-btn" onClick={()=>load(asked)}>{t('tryAgain')}</button></p>}
   {!page?null
    :items.length?<>{current.length>0&&<ul className="panel-card cv-list" aria-label={lists}>{current.map(row)}</ul>}
     {shelved.length>0&&<><h2 className="cv-part" id="cv-archived">{t('allConversationsArchived')}</h2><ul className="panel-card cv-list" aria-labelledby="cv-archived">{shelved.map(row)}</ul></>}</>
    :filtered?<FilterEmpty filters={shownFor.filters} counts={shownPage} people={people} onChange={filter}/>
    :<div className="col-empty arch-empty"><b>{wanted?t('allConversationsNoMatch',wanted):t(archived?'allConversationsArchivedEmpty':'allConversationsEmpty')}</b></div>}
   {page?.next&&<button type="button" className="btn btn--secondary btn--sm cv-more" aria-busy={loading||undefined} disabled={loading||shownFor!==asked} onClick={more}>{t('allConversationsMore')}</button>}
  </div>
  {confirm}{chatActs.confirm}
 </div>;
}
