'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { openPage } from '@/app/beside-store';
import { ShellIcon } from '@/components/shell-icon';
import { useI18n } from '@/lib/i18n-client';
import { directionOf } from '@/lib/bidi';
import { ownMost, putMessage } from '@/lib/board-put.mjs';
import { newId } from '@/lib/new-id';
import { whiteboardsOpened } from '@/lib/whiteboards/opened';
import type { ConversationMessage } from '@/lib/conversations';
import { useBoardBeside } from '@/app/beside-board';
import { useConversationText } from '@/app/conversation/text';
import { sendAnswered } from '@/app/conversation-composer';
import { useSidebarRefresh } from '@/app/sidebar-live';
import { useReads } from '@/app/settled';
import { toast } from '@/app/toast';
import '@/app/archive-confirm.css';
import './board-put.css';
import { whileSaving } from '@/app/while-saving';

// "Put on a whiteboard" (#5242): the window a reply's ⋯ menu opens. It asks which board, the likeliest one ready, and for one line
// more, and sends the Agent that wrote the reply a plain message (lib/board-put.mjs) that asks it to do the writing with its own
// tools: in a private Conversation as the person's next message there, by the composer; from a Team chat in a new private one, as
// "Hand to an Agent" does, so the Team chat holds nothing of a board. Nothing is kept here.

/** The reply put on a board, as its chat stood when the window was asked for: its words, the whiteboards the chat's Agent changed, the
 * latest first, and where its older messages are read from, null when all of them are drawn. */
export type PutAsked={words:string,changed:string[],older:number|null};
export type PutChat={id:string,agent:string,agentName:string,team:boolean};
type Board={id:string,name:string|null};
type Listed={boards:Board[],person:string};

/** The whiteboards that messages' Agents changed, the latest first. */
export const boardsChanged=(messages:readonly ConversationMessage[])=>[...new Set(messages.flatMap(message=>message.steps?.list.flatMap(step=>step.whiteboard??[])??[]).reverse())];

const noChange=9007199254740991, waiting='reading';
// Sends on their way, and those no answer came back for, by what they send: pressed again they are the same send, whatever was closed
// or opened in between.
const going=new Map<string,Promise<string|null>>(), unanswered=new Map<string,{conversation:string,sendKey:string}>();
const once=(key:string,send:()=>Promise<string|null>)=>{
 const now=going.get(key)??send().finally(()=>going.delete(key));
 going.set(key,now); return now;
};

const mostPages=20;
type OlderPage={state?:string,messages?:ConversationMessage[],nextOffset?:number,hasMore?:boolean,more?:boolean};
/** The board a chat's older messages say was changed last, of those the person may put it on: read page by page, as scrolling up reads
 * them, `mostPages` of them at most. */
async function changedBefore(company:string,id:string,team:boolean,from:number|null,offered:(id:string)=>boolean,signal:AbortSignal) {
 const place=team?`/api/team-chat?company=${company}&agent=${id}`:`/api/conversations?company=${company}&conversation=${id}&intent=read&limit=50`;
 for(let offset=from,pages=0;offset!==null&&pages<mostPages;pages++) {
  const response=await fetch(`${place}&offset=${offset}`,{cache:'no-store',signal}); if(!response.ok) return null;
  const page=await response.json() as OlderPage; const found=boardsChanged(page.messages??[]).find(offered); if(found) return found;
  offset=(page.hasMore??page.more)&&page.nextOffset!==undefined&&page.nextOffset>offset?page.nextOffset:null;
 }
 return null;
}

export function BoardPut({slug,company,chat,asked,send,close}:{slug:string,company:string,chat:PutChat,asked:PutAsked,send?:(words:string)=>Promise<string|null>,close:()=>void}) {
 const {t}=useI18n(); const {c}=useConversationText(); const router=useRouter(); const refreshList=useSidebarRefresh();
 const {id:chatId,team:inTeam}=chat; const box=useRef<HTMLDialogElement>(null); const pressed=useRef(false); const alive=useRef(true);
 const beside=useBoardBeside(); const [open]=useState(beside?.kind==='whiteboard'?beside.id:null);
 const [listed,setListed]=useState<Listed|'failed'|null>(null); const [asks,setAsks]=useState(0); const [order]=useReads(true); const [older]=useReads(); const [check]=useReads();
 // The board it goes on: '' is a new one, and null is not known yet, while the chat's older messages are read for the one it changed last.
 const [board,setBoard]=useState<string|null>(null); const [own,setOwn]=useState(''); const [busy,setBusy]=useState(false); const [failed,setFailed]=useState('');
 useEffect(()=>order.ask(async signal=>{
  const response=await fetch(`/api/whiteboards?company=${encodeURIComponent(company)}`,{cache:'no-store',signal}); if(!response.ok) return null;
  const {boards,person}=await response.json() as {boards:{id:string,title:string|null,topic:string|null,archived:boolean}[],person:string};
  return {boards:boards.filter(one=>!one.archived).map(one=>({id:one.id,name:one.title??one.topic})),person};
 },setListed,{failed:()=>setListed('failed')}),[order,company,asks]);
 useEffect(()=>{
  if(!listed||listed==='failed') return;
  const ids=new Set(listed.boards.map(one=>one.id)); const offered=(id:string)=>ids.has(id);
  // One the person picked meanwhile stays.
  const choose=(found:string|null|undefined)=>setBoard(now=>now??found??whiteboardsOpened(listed.person,company).map(one=>one.id).find(offered)??'');
  const near=[...open?[open]:[],...asked.changed].find(offered);
  if(near||!ids.size||asked.older===null) return choose(near);
  return older.ask(async signal=>({found:await changedBefore(company,chatId,inTeam,asked.older,offered,signal)}),({found})=>choose(found),{failed:()=>choose(null)});
 },[listed,older,company,chatId,inTeam,asked,open]);
 useLayoutEffect(()=>{ alive.current=true; const dialog=box.current; if(dialog&&!dialog.open) dialog.showModal(); return ()=>{ alive.current=false; }; },[]);
 const boards=listed&&listed!=='failed'?listed.boards:[]; const shut=()=>box.current?.close();
 const nameOf=(one:Board)=>one.name??c('boardUntitled');

 /** The board as it is now, for it may have been archived, or closed to the person, since the list was read. */
 const checked=async(signal:AbortSignal):Promise<'open'|'archived'|'gone'|'unread'>=>{
  if(!board) return 'open'; // A new one.
  const response=await fetch(`/api/whiteboards/${board}?company=${encodeURIComponent(company)}&since=${noChange}`,{cache:'no-store',signal}).catch(()=>null);
  if(response?.status===404||response?.status===403) return 'gone'; if(!response?.ok) return 'unread';
  const read=await response.json().catch(()=>null) as {board?:{archived:boolean,edits:boolean}}|null;
  return !read?.board?'unread':read.board.archived?'archived':read.board.edits?'open':'gone';
 };
 const toNewChat=async(key:string,message:string)=>{
  const held=unanswered.get(key)??{conversation:newId(),sendKey:newId()}; unanswered.set(key,held);
  const {failure,lost}=await sendAnswered({company,...held,agent:chat.agent,message,pinned:true},[]);
  if(!lost) unanswered.delete(key);
  if(failure) return failure;
  refreshList?.();
  toast(c('boardPutSent',chat.agentName),{action:{label:c('boardPutOpen'),run:()=>{ openPage(`/c/${slug}/conversations/${held.conversation}`,router.push); }}});
  return null;
 };
 const put=async()=>{
  if(busy||board===null) return;
  setBusy(true); setFailed('');
  const fail=(line:string)=>{ if(alive.current) { setFailed(line); setBusy(false); } else toast(line,{icon:'alert'}); };
  // Closed while it is asked, nothing was sent, and nothing is.
  const asking=await check.take(checked); if(!asking||!alive.current) return; const now=asking.answer??'unread';
  if(now==='archived'||now==='gone') { if(alive.current) { setBoard(null); setListed(null); setAsks(count=>count+1); } return fail(c(now==='archived'?'boardPutArchived':'boardPutGone')); }
  if(now==='unread') return fail(c('boardPutUnread'));
  const chosen=boards.find(one=>one.id===board);
  const message=putMessage({board:chosen?{href:`${location.origin}/c/${slug}/work/whiteboards/${chosen.id}`,name:nameOf(chosen)}:null,
   chat:`${location.origin}/c/${slug}/${chat.team?'team':'conversations'}/${chat.id}`,team:chat.team,words:asked.words,own});
  const key=JSON.stringify([company,chat.id,message]);
  const failure=await once(key,()=>chat.team?toNewChat(key,message):send?.(message)??Promise.resolve('conversationFailed'));
  if(failure) return fail(t(failure));
  shut();
 };
 return <dialog ref={box} className="gw modal cf-dlg board-put" aria-labelledby="bp-title" onClose={close}
  onMouseDown={event=>{ pressed.current=event.target===event.currentTarget; }}
  onMouseUp={event=>{ const outside=pressed.current&&event.target===event.currentTarget; pressed.current=false; if(outside&&!busy) shut(); }}>
  <form className="modal__inner" onSubmit={event=>{ event.preventDefault(); void put(); }}>
   <header className="modal__head"><div className="modal__titles"><h2 className="modal__title" id="bp-title">{c('boardPut')}</h2></div>
    <button type="button" className="circle-btn" aria-label={t('close')} title={t('close')} onClick={shut}><ShellIcon name="x"/></button></header>
   <div className="modal__body">
    {listed==='failed'?<p className="board-put__failed" role="alert">{c('boardPutUnread')} <button type="button" className="link-btn" onClick={()=>{ setListed(null); setAsks(asks+1); }}>{c('boardAgain')}</button></p>
     :<div><label className="set-label" htmlFor="bp-board">{c('boardPutWhich')}</label>
      <select id="bp-board" className="set-input" value={board??waiting} disabled={!listed} {...whileSaving(busy)} aria-busy={board===null} onChange={event=>{ if(busy) return; setBoard(event.target.value); setFailed(''); }}>
       {board===null&&<option value={waiting}>{c('boardPutReading')}</option>}{listed&&<>{boards.map(one=><option key={one.id} value={one.id} dir={directionOf(nameOf(one),'ltr')}>{nameOf(one)}</option>)}<option value="">{c('boardPutNew')}</option></>}</select></div>}
    <div><label className="set-label" htmlFor="bp-own">{c('boardPutOwn')}</label>
     <input id="bp-own" className="set-input" dir="auto" autoComplete="off" value={own} maxLength={ownMost} readOnly={busy} placeholder={c('boardPutOwnHint')} onChange={event=>setOwn(event.target.value)}/></div>
    <p className="board-put__note">{c(chat.team?'boardPutTeam':'boardPutHere',chat.agentName)}</p>
    {failed&&<p className="board-put__failed" role="alert">{failed}</p>}
   </div>
   <footer className="modal__foot modal__foot--end"><button type="button" className="btn btn--secondary" disabled={busy} onClick={shut}>{t('cancel')}</button>
    <button type="submit" className="btn btn--primary" aria-busy={busy||undefined} disabled={board===null} {...whileSaving(busy)}>{c(busy?'boardPutSending':'boardPutGo')}</button></footer>
  </form>
 </dialog>;
}
