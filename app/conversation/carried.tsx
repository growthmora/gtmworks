'use client';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { offerThingBox, useBoardBeside } from '@/app/beside-board';
import { useComposerPlace } from '@/app/composer-place';
import { toast } from '@/app/toast';
import { ShellIcon } from '@/components/shell-icon';
import { carriedKey, carriedRef, maxCarried, type BoardKind, type BoardRef, type BoardCarried, type CarriedRef } from '@/lib/carried-boards.mjs';
import type { BoardSeen } from '@/lib/carried-check.mjs';
import { readStore } from '@/lib/hydrated';
import { readOrder } from '@/lib/read-order';
import { useI18n } from '@/lib/i18n-client';
import { isolate, named } from '@/lib/bidi';

// What the next message of a chat carries (#5173), in its box: "Sees: <board>" while a board is open beside the chat, and each Task and
// node put into the message from it (app/beside-board.ts). The message holds only what these chips say, by ids; the server reads the
// rest and refuses what may not be named (lib/carried-check.mjs). A board whose chip was taken off is remembered by this browser, for
// that chat and that board, until it is put back from the box's + menu.

/** The chat a box writes in. `conversation`: a private one's id, a new chat's own included; a Team chat has none. */
export type CarryChat={company:string,agent:string,conversation?:string};
/** A Task's and a node's own icon and word. */
export const thingLooks={kanban:{icon:'todo',kind:'carriedTask',mark:'task'},whiteboard:{icon:'branch',kind:'carriedNode',mark:'node'},plan:{icon:'branch',kind:'carriedNode',mark:'node'}} as const satisfies Record<BoardKind,object>;
export const boardIcons={whiteboard:'branch',kanban:'board',plan:'calendar'} as const satisfies Record<BoardKind,string>;
/** What a message carries as its request names it: nothing at all when it carries nothing. */
export const carryOf=(carries:readonly BoardCarried[]=[]):{carry?:string}=>carries.length?{carry:JSON.stringify(carries.map(carriedRef) satisfies CarriedRef[])}:{};
/** The same as one text, which tells a message sent again from another. */
export const keysOf=(carries:readonly BoardCarried[])=>carries.map(carriedKey).join('\n');

// ---- the boards whose chip is off ----
const mostOff=200;
const offStores=new Map<string,ReturnType<typeof offStore>>();
function offStore(name:string) {
 const kept=readStore<readonly string[]>([]);
 const again=()=>{ try { const held=JSON.parse(localStorage.getItem(name)??'[]'); kept.set(Array.isArray(held)?held.filter(one=>typeof one==='string'):[]); } catch { /* storage off: this visit's stand */ } };
 const heard=(event:StorageEvent)=>{ if(event.key===name) again(); };
 if(typeof window!=='undefined') again();
 return {get:kept.get,subscribe:(listener:()=>void)=>{ const off=kept.subscribe(listener); window.addEventListener('storage',heard); return ()=>{ off(); window.removeEventListener('storage',heard); }; },
  put:(key:string,off:boolean)=>{ again(); kept.set([...kept.get().filter(one=>one!==key),...(off?[key]:[])].slice(-mostOff)); try { localStorage.setItem(name,JSON.stringify(kept.get())); } catch { /* as above */ } }};
}
const offFor=(person:string,company:string)=>{ const name=`gtmworks.board-off.${person}.${company}`; const found=offStores.get(name)??offStore(name); offStores.set(name,found); return found; };
const none:readonly string[]=[];

/** The board beside a chat, as its box shows it. */
type BoardChip={ref:BoardRef,off:boolean}&BoardSeen&{name?:string};
export function useCarried({chat,box,busy,added}:{chat?:CarryChat,box:RefObject<HTMLElement|null>,busy:boolean,added:()=>void}) {
 const {t}=useI18n(); const place=useComposerPlace();
 const beside=useBoardBeside(); const ref=chat?beside:null;
 const {company='',agent='',conversation}=chat??{};
 const store=offFor(place?.person??'',company); const offs=useSyncExternalStore(store.subscribe,store.get,()=>none);
 const offKey=ref?`${conversation??`team/${agent}`} ${carriedKey({board:ref})}`:''; const off=offs.includes(offKey);
 const asked=ref?new URLSearchParams({company,agent,...(conversation?{conversation}:{}),kind:ref.kind,board:ref.id}).toString():'';
 const [read,setRead]=useState<{of:string,seen:BoardSeen}|null>(null); const [asks,setAsks]=useState(0); const [reads]=useState(readOrder); const again=useCallback(()=>setAsks(count=>count+1),[]);
 // Read again and not answered, the board stays as it was last read: a message is checked by the server as it is sent.
 useEffect(()=>{
  if(!asked) return;
  const taken=(seen:BoardSeen)=>setRead(was=>seen.state==='unread'&&was?.of===asked?was:{of:asked,seen});
  return reads.ask(async signal=>{ const response=await fetch(`/api/carried-board?${asked}`,{cache:'no-store',signal}); return response.ok?await response.json() as BoardSeen:null; },taken,{failed:()=>taken({state:'unread'})});
 },[asked,asks,reads]);
 // Who is on a Plan board may change while the person is on another page.
 useEffect(()=>{ if(!asked) return; window.addEventListener('focus',again); return ()=>window.removeEventListener('focus',again); },[asked,again]);
 const seen=ref&&read?.of===asked?read.seen:null;
 const board:BoardChip|null=ref&&seen&&seen.state!=='closed'&&seen.state!=='gone'?{ref,off,...seen}:null;

 const [things,setThings]=useState<readonly BoardCarried[]>([]); const [layer,setLayer]=useState<BoardCarried|null>(null); const [said,setSaid]=useState('');
 const set=useCallback((next:readonly BoardCarried[])=>setThings(next.filter(one=>one.thing)),[]);
 // What a drop is answered from, which comes from another window at any time.
 const held=useRef({things,busy,t,seen,ref}); useEffect(()=>{ held.current={things,busy,t,seen,ref}; });
 const takes=!!chat;
 useEffect(()=>{
  if(!takes) return;
  const add=(asked:readonly BoardCarried[])=>{
   const {things:now,busy:sending,t:words,seen:board,ref:open}=held.current; const beside=(one:BoardCarried)=>!!open&&carriedKey({board:open})===carriedKey({board:one.board});
   const names=(all:readonly BoardCarried[])=>all.map(one=>one.thing?.words||words('carriedUnnamed')).join(', ');
   const refuse=(why:string,...values:unknown[])=>{ const line=words(why,...values); setSaid(line); toast(line,{icon:'alert'}); };
   if(sending) { refuse('carriedBusy'); return; }
   if(board?.state==='closed'&&asked.some(beside)) { refuse('carriedNotEveryone'); return; }
   const fresh=asked.filter(thing=>!now.some(one=>carriedKey(one)===carriedKey(thing))); if(!fresh.length) { setSaid(words('carriedAlready',names(asked))); return; }
   if(now.length+fresh.length>maxCarried) { refuse('carriedMost',maxCarried); return; }
   // A board names itself by its id: the chip that has read it knows what it is called.
   const named=fresh.map(one=>one.board.name||board?.state!=='sees'||!beside(one)?one:{...one,board:{...one.board,name:board.name}});
   held.current={...held.current,things:[...now,...named]}; setThings(held.current.things); setSaid(words('carriedAdded',names(named))); added();
  };
  const taken=offerThingBox({agent,at:()=>box.current?.getBoundingClientRect()??null,over:setLayer,add});
  return ()=>{ taken(); setLayer(null); };
 },[takes,agent,box,added]);

 const [adding,setAdding]=useState(false);
 // The board's own way (addons/plan-board/api/members), asked as this person: gtmworks adds nobody by itself (ADR 0068).
 const addAgent=async()=>{
  if(!ref||adding) return; setAdding(true);
  const [,,slug]=location.pathname.split('/');
  const answer=await fetch(`/c/${slug}/plan/addon/api/boards/${ref.id}/members`,{method:'POST',headers:{'Content-Type':'application/json','X-Plan-Board-Open':'1'},body:JSON.stringify({agent,role:'member'})}).catch(()=>null);
  setAdding(false); again();
  // One added meanwhile, or a person who may no longer add, is told by the chip as it is read again.
  if(answer?.ok) setSaid(t('carriedAgentAdded')); else if(answer?.status!==409) toast(t('carriedAddFailed'),{icon:'alert'});
 };
 const sees=board?.state==='sees'&&!off?[{board:{...board.ref,name:board.name}}]:[];
 return {board,things,layer,said,adding,addAgent,again,set,
  /** What the message sent now carries: the board only while its chip says "Sees". */
  now:():BoardCarried[]=>[...sees,...things],
  takeOff:()=>{ store.put(offKey,true); setSaid(t('carriedOff')); },putBack:board&&off?()=>{ store.put(offKey,false); again(); }:null,
  remove:(key:string)=>set(things.filter(one=>carriedKey(one)!==key)),clear:()=>set([])};
}

/** The chips in the box: the board beside the chat first, then what was put into the message. `board`: whether the words may carry one;
 * `after`: a chip was taken out, and the keyboard goes back to the words. */
export function CarriedChips({carrying,agent,board:shown,after}:{carrying:ReturnType<typeof useCarried>,agent:string,board:boolean,after:()=>void}) {
 const {t}=useI18n(); const {things}=carrying; const board=shown&&carrying.board&&!carrying.board.off?carrying.board:null;
 if(!board&&!things.length) return null;
 const off=()=>{ carrying.takeOff(); after(); };
 return <div className="boxchips boxchips--carried" role="group" aria-label={t('carriedChips')}>
  {board&&<SeesChip board={board} agent={agent} adding={carrying.adding} add={()=>void carrying.addAgent()} again={carrying.again} off={off}/>}
  {things.map(one=>{ const key=carriedKey(one), words=one.thing?.words||t('carriedUnnamed'), looks=thingLooks[one.board.kind]; return <span key={key} className="rchip-set rchip-set--ref" data-carried={looks.mark}>
   <span className="rchip" title={words}><ShellIcon name={looks.icon}/><span className="sr-only">{t(looks.kind)}</span><bdi className="rchip__n" dir="auto">{words}</bdi></span>
   <button type="button" className="rchip__x" aria-label={t('carriedRemove',words)} title={t('carriedRemove',words)} onClick={()=>{ carrying.remove(key); after(); }}><ShellIcon name="x"/></button></span>; })}
 </div>;
}
function SeesChip({board,agent,adding,add,again,off}:{board:BoardChip,agent:string,adding:boolean,add:()=>void,again:()=>void,off:()=>void}) {
 const {t}=useI18n(); const name=board.name||t('carriedUntitled');
 const cross=<button type="button" className="rchip__x" aria-label={t('carriedTakeOff',name)} title={t('carriedTakeOff',name)} onClick={off}><ShellIcon name="x"/></button>;
 if(board.state==='sees') return <span className="rchip-set" data-carried="board" data-state="sees">
  <span className="rchip" title={name}><ShellIcon name={boardIcons[board.ref.kind]}/><span className="rchip__k">{t('carriedSees')}</span><bdi className="rchip__n" dir="auto">{name}</bdi></span>{cross}</span>;
 if(board.state==='agentOff') {
  const who=board.admins.length?t('carriedAskOne',new Intl.ListFormat('en',{type:'disjunction'}).format(board.admins.slice(0,3))):t('carriedAskAdmin');
  return <span className="rchip-set rchip-set--off" data-carried="board" data-state="agentOff">
   <span className="rchip" title={t('carriedAgentNotOn',agent,name)}><ShellIcon name="alert"/><span className="rchip__n">{named(t,'carriedAgentNotOn',agent,name)}</span></span>
   {board.mayAdd?<button type="button" className="link-btn rchip__do" disabled={adding} onClick={add}>{t('carriedAddAgent',agent)}</button>:<span className="rchip__who" title={who}>{isolate(who,false)}</span>}{cross}</span>;
 }
 return <span className="rchip-set rchip-set--off" data-carried="board" data-state="unread"><span className="rchip"><ShellIcon name="alert"/><span className="rchip__n">{t('carriedNotRead')}</span></span>
  <button type="button" className="link-btn rchip__do" onClick={again}>{t('tryAgain')}</button></span>;
}

/** Over the box while a Task or a node is held over it. */
export function CarriedDropLayer({thing}:{thing:BoardCarried}) {
 const {t}=useI18n();
 return <div className="drop" aria-hidden="true" data-drop="carried"><span className="drop__ic"><ShellIcon name={thingLooks[thing.board.kind].icon}/></span><span className="drop__txt"><span className="drop__t">{t('carriedDrop')}</span>
  <span className="drop__m"><bdi dir="auto">{thing.thing?.words||t('carriedUnnamed')}</bdi></span></span></div>;
}
