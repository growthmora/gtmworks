'use client';
// The Conversation's transcript once its messages are read (#1753): the turns the Engine's page holds and the Run open
// as it happens, in place of the placeholder. Where each part of the Conversation lives: docs/conversation-code.md.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { useSidebarChats } from '@/app/sidebar-live';
import { LeadWelcome } from '@/app/lead-welcome';
import { PrivateLine } from '@/app/private-line';
import { sameSentWords } from '@/lib/reference-text.mjs';
import { notOwnSends } from './own-sends';
import type { ConversationRecord } from '@/lib/conversation-frame';
import { carriedOf, sentHere, sentTurn, takeSent, type Carried, type Sending } from '@/lib/sending';
import { useReplyWait } from '@/lib/waits';
import { isAside, isAsked, unanswered, type ConversationMessage } from '@/lib/conversations';
import { keepsEnd, type Asked, type Seen } from '@/lib/conversation-moves';
import { postMessage, postMessageAnswer, postMessageWithFilesAnswer } from '@/app/conversation-composer';
import { ChatPlaceholder } from '@/app/conversation/placeholder';
import { retryNotCancelled } from '@/app/conversation/notes';
import { ConversationTurns } from '@/app/conversation/turns';
import { useConversationRecord } from '@/app/conversation/record';
import { useConversationText } from '@/app/conversation/text';
import type { Steer } from '@/app/conversation/composer';
import { TranscriptMoves } from '@/app/conversation-moves';
import { toast } from '@/app/toast';
import { BranchConfirm, branchAsked as askedOf, useConversationBranches } from '@/app/conversation-branch';
import { AskingCard } from '@/app/conversation/asking-card';
import { useView } from '@/app/conversation/chat-view';
import { engineKey, heldAsk, useEnginePage, useReadAgain, useReadOnce, type EngineRead } from '@/app/conversation/engine-page';
import { repliedInRead, sessionAheadOfLive, useEngineRun, useLimitElsewhere, type MovedSteer } from '@/app/conversation/engine-run';
import type { LiveStore } from '@/app/conversation/live-store';
import { drawnRerun, useRerun } from '@/app/conversation/rerun';

// The transcript once its record is read, in place of the placeholder.
// A first read of the messages that failed (#768), with no earlier read kept in this browser: one line with "Try again",
// which reads the session again, in place of an empty Conversation.
function ConversationNotRead({again}:{again:()=>void}) {
 const {t}=useI18n(); const {c}=useConversationText();
 return <p className="note convo-status" role="alert" data-outcome="unread">{t('conversationUnread')} <button type="button" className="link-btn" onClick={again}>{c('conversationTryAgain')}</button></p>;
}

// Where the reader is in the transcript, held while the messages before the oldest are read: the first turn still in
// view and how far its top sits from the transcript's top, so the page drawn above, or anything drawn at the end, leaves
// that turn where it is. `oldest`: the oldest message drawn when the read began; the page has landed once it is another.
type Held={turn:Element|null,gap:number,oldest?:number};
// What a first read that failed draws while the page follows a Turn (#1921): nothing read yet.
const emptyPage={messages:[],nextOffset:0,hasMore:false};
// Put a transcript at its end, keeping the position this page asked for: the scroll it causes is the page's, not the
// person's, and its event is not taken for them leaving the end (#1574). One that moves nothing leaves the request an
// earlier one made pending, whose scroll event has not come yet.
function toEnd(view:HTMLElement,asked:{current:Asked|null}) {
 const before=view.scrollTop;
 view.scrollTop=view.scrollHeight;
 if(view.scrollTop!==before) asked.current={top:view.scrollTop,client:view.clientHeight};
}
function placeIn(view:HTMLElement,oldest?:number):Held {
 const top=view.getBoundingClientRect().top;
 const turn=[...view.querySelectorAll('.turns > li')].find(each=>each.getBoundingClientRect().bottom>top)??null;
 return {turn,gap:turn?turn.getBoundingClientRect().top-top:0,oldest};
}

// `owner`: the reader is the Company's Owner, who fixes a model the Agent could not reply with (#422, #457). Anyone else
// reading Lead's empty Conversation is told to ask an Administrator for an Agent, and offered no sentence asking Lead (#1317).
// `limited` (#2520): when the limit a provider ended the last Turn on resets, when it is a day or more away and its retry waits
// for the person's press, so a page opened after it says so as the page that saw it end did.
export function EngineLoaded({initial,team,open=false,limited,owner=false,first}:{initial:ConversationRecord,team:boolean,open?:boolean,limited?:string,owner?:boolean,first?:Promise<EngineRead>}) {
 const {slug,agent,company,conversation,writer,person,personName,suggest,live:store,store:chat}=useView();
 const {record,sent:sentHereList,sending,release,unbegun,end,claim,handed,settle}=useConversationRecord({company,initial,filing:chat.filing,me:person?{id:person,name:personName??''}:undefined});
 const {c}=useConversationText(); const {t}=useI18n();
 // Where this Conversation parts from its person's others (#1491), read beside its usage after each read of its messages.
 const branches=useConversationBranches(company,conversation.id);
 const [branchAsked,setBranchAsked]=useState<ReturnType<typeof askedOf>|null>(null);
 // One new Conversation's id for each reply, kept while the page is open: a confirm opened again after an answer was
 // lost names the same branch, so the Engine makes no second one.
 const branchIds=useRef(new Map<number,string>());
 const branchIdOf=(reply:number)=>{ const held=branchIds.current.get(reply)??crypto.randomUUID(); branchIds.current.set(reply,held); return held; };
 const engine=useEnginePage(company,conversation.id,()=>void branches.read(),chat,first);
 // A Run's end reads the session again; the messages sent before it then leave the drawn list, as the session holds them.
 // A Run's end reads the session again; a sent message leaves the drawn list only once a read holds it (below).
 // The reply's wait (#1066): from the live read's end of a Run it saw working until the reply is drawn (lib/waits).
 const replyWait=useReplyWait({company,conversation:conversation.id});
 const [handedHere]=useState(()=>sentHere(conversation.id));
 // A steer the Engine runs as the next Turn (#1499) is drawn as a message sent, kept under that Turn, which is named by
 // the steer; one let go with a stopped Turn goes back into the box, so the words are not lost. Each once.
 const steerKey=useRef<{text:string,turn:string,key:string}|null>(null);
 const steersMoved=useRef(new Set<string>());
 const steerMoved=(steer:MovedSteer)=>{
  // Refused after its Turn's end carried it on (#1837, #1847): the Turn it named never begins, so the message drawn for it
  // goes, on every page that drew it: from the list as it is now, as it may have been drawn in this same moment (#1855).
  if(steer.state==='refused') { unbegun(steer.id); return; }
  if(steersMoved.current.has(steer.id)) return;
  steersMoved.current.add(steer.id);
  if(steer.state==='next') handed(`steer:${steer.id}`,steer.text,steer.id);
  else if(writer) suggest(steer.text,true);
 };
 // The Turn that first message started, followed by its name (#1511).
 const [handedTurn]=useState(()=>sentTurn(conversation.id));
 const run=useEngineRun(company,conversation.id,open,engine.endRead,replyWait.runEnded,handedHere,end,claim,steerMoved,handedTurn,limited,chat.filing);
 // A send a reload kept as queued behind a Turn (#1500) is the person's once no Turn is open: the Engine holds none.
 useEffect(()=>{ if(!run.following&&!run.working) settle(); },[run.following,run.working]); // eslint-disable-line react-hooks/exhaustive-deps
 // A Turn on the Engine's socket (#1473) that another tab of this person started is named by the sidebar's poll: this page,
 // already open, follows it as it would one it found open when it opened. A read still open that follows another Turn (its
 // view, or the retry it waits for at a rate limit's reset, #1493), or none yet, may have asked before this Turn began
 // (#1947: a message this tab queued that the other tab handed over), so the page asks to follow again, and does once
 // that read ends. A new Turn, or its activity moving, reads the session too, so the person's message is drawn while it
 // runs (#1699); and a Turn that began and ended between two polls is no longer named, so the Conversation's newer
 // activity (`at`) alone says it happened, and the page reads the session and draws what the Turn left.
 const chatElsewhere=useSidebarChats()?.find(chat=>chat.id===conversation.id);
 const elsewhereSeen=useRef<{turn?:string,at?:string}|null>(null);
 useEffect(()=>{
  const now=chatElsewhere?{turn:chatElsewhere.turn,at:chatElsewhere.at}:null;
  const before=elsewhereSeen.current; elsewhereSeen.current=now;
  if(!now) return; // The first sidebar read is the baseline, not a change (#3891).
  if(now.turn) {
   if(!run.following||run.view?.run!==now.turn&&run.retry?.run!==now.turn) run.follow(false,true);
   if(before&&(before.turn!==now.turn||before.at!==now.at)) void engine.refresh();
   return;
  }
  if(run.following||!before||before.at===now.at) return;
  // A failed catch-up stays pending: retry it, as `useReadAgain` does for a followed Turn, until a read lands or the
  // sidebar's activity changes again. The change is the only observation of a Turn that ended between polls.
  let stopped=false; let timer:ReturnType<typeof setTimeout>|undefined;
  const read=async(wait:number)=>{
   if(await engine.refresh()!=='again'||stopped) return;
   timer=setTimeout(()=>void read(Math.min(wait*2,15000)),wait);
  };
  void read(1000);
  return ()=>{ stopped=true; if(timer) clearTimeout(timer); };
 },[chatElsewhere?.turn,chatElsewhere?.at]); // eslint-disable-line react-hooks/exhaustive-deps
 // A far limit another tab's Turn ended on, as the poll reads it (#2669): offered here, and taken back once it goes.
 useLimitElsewhere(chatElsewhere?(chatElsewhere.limited??null):undefined,run.heldLimit);
 // The first message of a new Conversation, sent from the Agent's empty chat, is drawn here at once (#876).
 // The words typed after an early Enter there (#1417) open this box as the next message's start.
 useEffect(()=>{ const first=takeSent(conversation.id); if(!first) return; handed(first.key,first.body,first.run,first.files,first.row); if(first.draft) suggest(first.draft); },[conversation.id]); // eslint-disable-line react-hooks/exhaustive-deps
 // What the transcript draws: the Engine's messages once they were read, with the messages sent here that the session
 // does not hold yet, and the frame's own states.
 // The person's messages the page held when each sent message was first drawn: only a message the session holds beyond
 // those can be that send, so the same words said before (a second "Yes") never stand in for it. Kept as state, set while
 // drawing the first time a sent message is seen.
 const [before,setBefore]=useState<ReadonlyMap<number,ReadonlySet<number>>>(new Map());
 const [spent,setSpent]=useState<ReadonlyMap<number,number>>(new Map());
 const people=(engine.page?.messages??[]).filter(message=>message.author==='person');
 const drawnSent=record.messages.filter(message=>message.kind==='sending');
 if(drawnSent.some(message=>!before.has(message.id))) {
  const next=new Map(before);
  for(const message of drawnSent) if(!next.has(message.id)) next.set(message.id,new Set(people.map(drawn=>drawn.id)));
  setBefore(next);
 }
 const sent=useMemo(()=>{
  // A message sent is drawn after the Engine's messages until a read of the session holds it (#876): one of the person's
  // messages with the same words, not on the page when it was sent, stands for it, and each stands for one send.
  const used=new Set<number>(); const held:{id:number,by:number}[]=[];
  // eslint-disable-next-line react-hooks/memo-dependencies -- the dependencies are the reads this list answers
  const waiting=drawnSent.filter(message=>{
   const seen=before.get(message.id)??new Set(people.map(drawn=>drawn.id));
   // The Run the Engine stamped on the session's row of the message is the exact one this send started (#1101); words
   // stand for a send only where the row has no Run of its own, so an older message of the same words never stands in
   // for a kept one (#1101). A Turn's send names the Engine's row of its message (#1511): that row is the send's own,
   // even when the session held it before the send was drawn (a Try again whose first answer was lost). A command the
   // Engine stored as its own longer words (/plan, #1502) stays drawn as the person typed it.
   const words=people.find(drawn=>(!message.run||!drawn.run)&&sameSentWords(drawn.body,message.body)&&!seen.has(drawn.id)&&!used.has(drawn.id)&&(spent.get(drawn.id)??message.id)===message.id);
   const own=message.row!==undefined?people.find(drawn=>drawn.row===message.row&&!used.has(drawn.id)&&sameSentWords(drawn.body,message.body)):undefined;
   const found=own??(message.run?people.find(drawn=>drawn.run===message.run):undefined)??words;
   // The message stays drawn even when its Run ended before the Engine stored it (#1101); an ended one only stops
   // counting as waiting where the Agent's working state is read.
   if(!found) return true;
   used.add(found.id); held.push({id:message.id,by:found.id}); return false;
  // One the Engine queued waits its turn (#877) until the live read begins its own Run.
  }).map(message=>message.behind&&message.run&&run.begun.has(message.run)?{...message,behind:undefined}:message);
  return {waiting,held};
 },[record.messages,engine.page,before,spent,run.begun]); // eslint-disable-line react-hooks/exhaustive-deps
 useReadOnce(engine.refresh,!run.view&&sent.waiting.some(message=>message.behind&&!message.ended));
 // A Run seen here that did not finish (#879) says so under the person's message, with the cause the Engine named, once
 // no Run works and no sent message waits; a model the Agent could not reply with is told by its cause,
 // with the Owner's way to fix it. A last message of the person's with no Run open is #877's no reply, below.
 // A retry waiting for a rate limit's reset (#1493) says so itself; a Turn a rate limit ended is no model to fix.
 const ending=run.working||run.retry||sent.waiting.some(message=>!message.ended)||!run.unfinished?null:'unfinished' as const;
 const rateLimited=run.unfinished?.cause==='rateLimit';
 const cause=ending&&run.unfinished?.cause!=='rateLimit'?run.unfinished?.cause:undefined;
 // The Runs Try again started (#980): each repeats the words already drawn, stamped with its own Run id, and the page
 // hides that row. The Engine keeps the words twice; the Conversation holds them once, and this tab keeps the ids so a
 // reload draws it once too.
 // shortcut: another tab does not know them; upgrade when the Engine can adopt the unanswered message (#115325).
 const retryKey=`conversation-retries:${conversation.id}`;
 const [retryRuns,setRetryRuns]=useState<ReadonlySet<string>>(()=>{
  if(typeof window==='undefined') return new Set();
  try { const held=JSON.parse(sessionStorage.getItem(retryKey)??'[]'); return new Set(Array.isArray(held)?held.filter((id):id is string=>typeof id==='string'):[]); } catch { return new Set(); }
 });
 const rememberRetry=(id:string)=>setRetryRuns(current=>{
  if(current.has(id)) return current;
  const next=new Set([...current,id]);
  try { sessionStorage.setItem(retryKey,JSON.stringify([...next])); } catch { /* The ids stay in memory only. */ }
  return next;
 });
 // The cut turns (#1408) whose Try again was pressed here, which stay drawn while the Run that answers them works.
 const [retriedCuts,setRetriedCuts]=useState<ReadonlySet<number>>(()=>new Set());
 // Whether the live read has written words of the open Turn yet, without drawing the transcript again for each word.
 const replying=!!run.reply;
 // A first read that failed and may answer later while this page follows a Turn (#1921) draws what the page has, the
 // messages sent here and the live Turn, on an empty page, and the session is read again until a read lands; one that
 // never will answer, or no Turn followed, says it could not be read, with Try again, and is not read again.
 const unreadFollowed=!engine.page&&engine.mode==='unread'&&engine.unreadAgain&&(run.following||run.working);
 useReadAgain(engine.refresh,unreadFollowed);
 const drawnPage=engine.page??(unreadFollowed?emptyPage:null);
 // A person's message another page of this Conversation sent (#1589), drawn as sent from here, in the queue's place,
 // until the session's own row of it is read. One this page sent draws its own message already.
 const elsewhere=useMemo<ConversationMessage[]>(()=>{
  const mine=new Set(record.messages.flatMap(message=>message.kind==='sending'&&message.run?[message.run]:[]));
  const rows=new Set((drawnPage?.messages??[]).flatMap(message=>message.author==='person'&&message.row!==undefined?[message.row]:[]));
  // A message another page sent whose Turn began but whose row the Engine had not written when its line was read: the
  // session's read now holds its words, so the drawn copy goes with it (#2215).
  const newestWord=(drawnPage?.messages??[]).findLast(message=>message.author==='person')?.body;
  return notOwnSends(run.sends.filter(send=>!mine.has(send.turn)),record.messages).filter(send=>(send.row!==null?!rows.has(send.row):!(newestWord!==undefined&&sameSentWords(newestWord,send.text)))).map(send=>({
   id:send.id,author:'person' as const,author_name:'',body:send.text,created_at:send.at,kind:'sending' as const,
   ...(send.via?{via:send.via}:{}),
   ...(run.view&&send.turn!==run.view.run?{behind:true as const}:{}),
   ...(send.files.length?{files:send.files.map((name,at)=>({id:at,name}))}:{})}));
 },[record.messages,drawnPage,run.sends,run.view]);
 // The Engine's rows of the person's messages the session's read holds: a message another page sent is the session's from
 // then on, and the drawn copy is retired for good, so a cut that later takes its row back does not draw it again (#1589).
 const heldRows=useMemo(()=>new Set((drawnPage?.messages??[]).flatMap(message=>message.author==='person'&&message.row!==undefined?[message.row]:[])),[drawnPage]);
 const personWords=useMemo(()=>(drawnPage?.messages??[]).flatMap(message=>message.author==='person'?[message.body]:[]),[drawnPage]);
 const {retireSends,sends:syncedSends,begun,view}=run;
 const openNow=view?.run??null;
 // A read of the session retires what it holds, and a row it no longer has once its Turn is done (a cut); a row that
 // reaches this page after that read retires the copy too. Both let a message whose Turn began before its row came go.
 useEffect(()=>{ if(drawnPage) retireSends({rows:heldRows,read:true,open:openNow,words:personWords,begun}); },[drawnPage,heldRows,personWords,begun,openNow,retireSends]);
 useEffect(()=>{ retireSends({rows:heldRows,read:false,open:openNow,words:personWords,begun}); },[syncedSends,begun,heldRows,personWords,openNow,retireSends]);
 const shown=useMemo(()=>{
  // A Run waiting on its question is not working for the box (#138), which keeps its send arrow: the typed words answer it.
  // A question of several parts is answered on its card only (#1484): the box sends a message.
  const questioning=run.asking?.card.kind==='question'&&!run.asking.card.parts&&!run.asking.settled&&!sessionAheadOfLive(drawnPage?.messages??[],run.asking,run.openRow);
  const ended=cause==='noModel'?{noModel:{owner}}:cause?{modelRefused:{reason:cause,owner,...(run.unfinished?.resetsAt?{resetsAt:run.unfinished.resetsAt}:{}),...(run.unfinished?.ranOut?.length?{ranOut:run.unfinished.ranOut}:{})}}:{};
  // A retry's Run adds its own copy of the words it answers (#980); the Engine's row for it is hidden while the original
  // message is drawn, so the words stand alone. The original may be on an older page not read yet: then the retry's row
  // is the only copy and stays drawn until the person scrolls to it.
  // A retry's row is named by its Run's stamp, or by the Engine's row number for a Turn on its socket (#1473).
  const retryOf=(message:{run?:string,row?:number})=>!!message.run&&retryRuns.has(message.run)||message.row!==undefined&&retryRuns.has(`row:${message.row}`);
  const original=(message:{author:string,body:string,run?:string,row?:number})=>message.author==='person'&&!retryOf(message);
  const drawn=new Set((drawnPage?.messages??[]).filter(original).map(message=>message.body));
  // One retry row per message stands in while the original is off-page: a chain of retries keeps its first copy drawn and
  // hides the rest, and all of them go once the original is drawn.
  const kept=new Set<string>();
  const page=drawnPage?{...drawnPage,messages:drawnPage.messages.filter(message=>{
   if(message.author!=='person'||!retryOf(message)) return true;
   if(drawn.has(message.body)) return false;
   if(kept.has(message.body)) return false;
   kept.add(message.body); return true;
  })}:null;
  // The questions the Agent asked (#1328) are the session's: while a Run is followed, the card it waits on, or settled on,
  // is its live card, so the session's copy of it (its newest question, asked after the person's last message) is not
  // drawn twice; one the session still waits on at its end is that live card, or, with no Run followed, closed.
  const runFollowed=run.following||run.working;
  // The live card is that copy only while their states agree: a session copy already settled while the live card is still
  // open is an earlier question in the same words, and stays.
  // A question of several parts (#1484) is as many copies in the session, one per part, the last ones it asked.
  const liveTexts=run.asking?.card.kind==='question'?run.asking.card.parts?.map(part=>part.text)??[run.asking.card.text]:[];
  const liveQuestion=run.asking?.card.kind==='question'?{settled:!!run.asking.settled}:null;
  const pageMessages=page?.messages??[];
  const lastPerson=pageMessages.findLastIndex(message=>message.author==='person');
  const askedAt=pageMessages.flatMap((message,at)=>isAsked(message)&&at>lastPerson?[at]:[]);
  const liveCopies=new Set(liveTexts.length?askedAt.slice(-liveTexts.length):[]);
  // The words the Agent wrote with what it asked (#1637) are the live reply's while it is written: the session's copy of
  // those of the Turn followed now is drawn once the live words are let go, so they are never drawn twice.
  const liveWords=runFollowed&&replying;
  const asked=pageMessages.flatMap((read,at)=>{
   // The words are the live reply's while they are being written: they are blanked here for the live question's copy and
   // for a permission request's, which the live reply carries above its card. Its files stay drawn.
   const carried=liveWords&&isAsked(read)&&at>lastPerson&&!!read.body&&(liveCopies.has(at)||!read.cards?.length);
   const message=carried?{...read,body:''}:read;
   if(isAsked(message)&&!message.cards?.length&&!message.body) return [];
   const card=isAsked(message)&&message.cards?.[0]?.kind==='reply'?message.cards[0].card:null;
   if(!card||card.kind!=='question') return [message];
   // Its card is the live one, so the session's copy loses only the card: the files it names stay.
   if(liveCopies.has(at)&&liveTexts.includes(card.question)&&(liveQuestion?.settled||card.state==='open')) return message.files?.length?[{...message,cards:[]}]:[];
   if(card.state!=='open') return [message];
   return runFollowed?[]:[{...message,cards:[{kind:'reply' as const,card:{...card,state:'closed' as const}}]}];
  });
  const keptEnded=sent.waiting.filter(message=>message.ended);
  const activeSends=sent.waiting.filter(message=>!message.ended);
  // A turn the session holds with steps and no reply yet is the Run working now while the page follows it (#1408): its
  // live turn draws it, never as cut off. It is that Run's only while no person's message came after it, and one Try
  // again was pressed on here stays drawn under the Run that answers it.
  // A message sent meanwhile leaves it that Run's while the live read names that Run as the one working, or the Engine
  // queued the message behind it (#877); otherwise the message starts a Run after it.
  const lastCut=asked.at(-1)?.cut?asked.at(-1):undefined;
  const read=drawnPage?.messages??[];
  const cutRun=lastCut&&read.find(message=>message.author==='person'&&message.turn===lastCut.turn)?.run;
  const cutIsLive=!!lastCut&&runFollowed&&!retriedCuts.has(lastCut.id)&&(activeSends.every(message=>message.behind)||(!!cutRun&&run.view?.run===cutRun))
   &&!read.slice(read.indexOf(lastCut)+1).some(message=>message.author==='person');
  if(cutIsLive) asked.pop();
  // A Turn steered while it runs (#1499) is the live turn's from the person's message on: what the session holds of it so
  // far (its Steps before each steer, and the steer) is drawn by the live turn, which a read from its start replays.
  if(runFollowed&&run.steers.some(steer=>steer.state==='landed')) while(asked.at(-1)?.steer||asked.at(-1)?.steered) asked.pop();
  // A kept message takes its place by its time among the session's own, which keep the Engine's order; active sends are
  // last (#1101).
  const merged=page?asked:[];
  for(const message of keptEnded) {
   const at=merged.findIndex(existing=>existing.created_at>message.created_at);
   merged.splice(at<0?merged.length:at,0,message);
  }
  // What waits its turn is drawn last, the messages sent from any page of this Conversation in the order they were sent.
  const pending=[...activeSends,...elsewhere].sort((one,two)=>one.created_at.localeCompare(two.created_at));
  const base=page?{...record,messages:[...merged,...pending],pending:false,asking:questioning?true as const:undefined,failed:!!ending,noModel:undefined,modelRefused:undefined,...ended,working:null,canStop:false,unread:undefined}:record;
  const usage=engine.usage??base.usage;
  return usage===base.usage?base:{...base,usage};
 },[record,drawnPage,engine.usage,sent.waiting,elsewhere,ending,cause,owner,run.unfinished,run.asking,run.openRow,run.following,run.working,run.view?.run,run.steers,retryRuns,retriedCuts,replying]);
 // The live reply carries the Turn's words from its first. The words already drawn above an earlier question of this Turn
 // are taken out of it, so they stay above their own card once (#1637); a permission request's words stay in it, as their
 // session row has no card of its own.
 const liveReply=useMemo(()=>{
  if(!replying||!run.reply) return run.reply;
  const lastPerson=shown.messages.findLastIndex(message=>message.author==='person'&&!message.kind);
  let reply=run.reply;
  for(const message of shown.messages.slice(lastPerson+1)) {
   if(!isAsked(message)||!message.body) continue;
   const at=reply.indexOf(message.body);
   if(at>=0) reply=reply.slice(0,at)+reply.slice(at+message.body.length);
  }
  return reply.replace(/^\s+/,'');
 },[shown,run.reply,replying]);
 // Regenerate and edit (#1504): the Conversation run again from one of the person's messages, drawn cut there at once,
 // with the Turn the Engine starts followed; a Company whose Turns are Runs offers neither (no message names its row).
 const rerunning=useRerun({company,conversation:conversation.id,messages:engine.page?.messages,follow:turn=>run.follow(false,false,turn??null),refresh:()=>void engine.refresh(),failed:error=>toast(t(error),{icon:'alert'}),
  cut:()=>{ release(record.messages.flatMap(message=>message.kind==='sending'?[message.id]:[])); void engine.cut(); }});
 const drawnRecord=useMemo(()=>drawnRerun(shown,rerunning.rerunning),[shown,rerunning.rerunning]);
 // Stop and a typed answer go to the Run the page follows (#878): only its person writes here (`writer`).
 const followed=run.view?.run??run.asking?.card.run??null;
 const waiting=run.asking&&!run.asking.settled&&!sessionAheadOfLive(drawnPage?.messages??[],run.asking,run.openRow)?run.asking.card:null;
 // Typed /retry and /undo (#1509): /retry runs Regenerate on the person's last message, which the Engine wrote (`row`);
 // one sent here it has not written yet waits for the reply. /undo cut the session, so it is read again, and the messages
 // sent here that it still draws on their own are let go, as a rerun's cut lets them go.
 const lastAsked=[...drawnRecord.messages].reverse().find(message=>message.author==='person');
 const session=useMemo(():Steer|undefined=>writer?{
  retry:async()=>{
   // A typed /retry waits for the running Turn, as the Engine refuses one then (docs/engine-probes/conversation-socket.md,
   // line 21.19): also before its stream is followed, where no Stop is offered yet (#1918).
   if(run.working) return 'busy';
   if(!lastAsked) return 'nothing';
   // One sent here the Engine has not written yet, or a Regenerate still on its way, waits for the reply.
   if(lastAsked.row===undefined||rerunning.rerunning) return 'busy';
   await rerunning.retry(lastAsked);
   return null;
  },
   // eslint-disable-next-line react-hooks/memo-dependencies -- the reads the retry and the cut take, listed below
  undone:()=>{ release(record.messages.flatMap(message=>message.kind==='sending'?[message.id]:[])); void engine.cut(); },
 }:undefined,[writer,lastAsked,rerunning.retry,rerunning.rerunning,record.messages,run.working]); // eslint-disable-line react-hooks/exhaustive-deps
 const viewShown=!!run.view; const viewBackground=run.view?.background; const retryWaiting=!!run.retry; const waitingParts=waiting?.kind==='question'?waiting.parts?.length??0:0;
 const steer=useMemo(():Steer|undefined=>{
  if(!writer||!followed) return session;
  const post=async(body:object)=>postMessage({company,conversation:conversation.id,run:followed,...body});
  return {...session,
   // A /bg's task runs on no session the socket holds: nothing stops it from here (#1502).
   ...(run.working&&!run.view?.background?{stop:()=>post({intent:'stop'})}:{}),
   // Steer (#1499): only into the Turn the page follows while it runs, never a /bg's task or a retry waiting for its reset.
   ...(run.working&&run.view&&!run.view.background&&!run.retry?{steer:async(text:string,named?:string)=>{
    // eslint-disable-next-line react-hooks/memo-dependencies -- the Steer is rebuilt on the page's own signals, listed below
    run.steerAsking();
    // One key for the same words into the same Turn until an answer comes (#4235): asked again after a lost answer, by this page
    // or by the person's own press, the server answers with the steer it already took.
    const held=steerKey.current; const sendKey=named??(held?.text===text&&held.turn===followed?held.key:crypto.randomUUID());
    if(!named) steerKey.current={text,turn:followed,key:sendKey};
    let said:Awaited<ReturnType<typeof postMessageAnswer>>;
    for(let tries=0;;tries++) {
     said=await postMessageAnswer({company,conversation:conversation.id,run:followed,intent:'steer',text,sendKey});
     if(!said.lost||tries>=2) break;
     await new Promise(resolve=>setTimeout(resolve,1000*2**tries));
    }
    const {answer}=said; const failure=said.lost?'steerMaybeSent':said.failure;
    if(!said.lost&&!named) steerKey.current=null;
    // Let go by a Stop before this answer came (#1847): its words go back into the box once it is free.
    const steered=(answer as {steered?:unknown}|null)?.steered;
    const back=run.steerSent(typeof steered==='string'?steered:null);
    if(back!==null&&writer&&!steersMoved.current.has(steered as string)) { steersMoved.current.add(steered as string); suggest(back,true); }
    return failure;
   }}:{}),
   // The card shows the answer the Run took, which is another tab's when that one was first.
   ...(waiting?.kind==='question'&&!waiting.parts?{answer:async(text:string)=>{
    try {
     const response=await fetch('/api/conversations',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,conversation:conversation.id,run:followed,intent:'answer',question:waiting.id,text})});
     const body=await response.json() as {answer?:string|string[],error?:string};
     if(!response.ok) return body.error||'conversationFailed';
     if(body.answer!==undefined) run.settle({kind:'question',id:waiting.id,answer:body.answer});
     return null;
    } catch { return 'conversationFailed'; }
   }}:{}),
  };
 },[writer,followed,run.working,viewShown,viewBackground,retryWaiting,waiting?.id,waitingParts,company,conversation.id,session]); // eslint-disable-line react-hooks/exhaustive-deps
 // The reply's wait reads the session's messages as read, a retry's own row included (its Run is on it), and those sent
 // here that the session does not hold yet.
 // A question the Agent asked (#1328) is not its reply.
 const waitMessages=useMemo(()=>[...(engine.page?.messages??[]).filter(message=>!isAsked(message)),...sent.waiting],[engine.page,sent.waiting]);
 useEffect(()=>{ replyWait.drawn(waitMessages); },[waitMessages]); // eslint-disable-line react-hooks/exhaustive-deps
 // The queue above the box (#1500) hands its next message on only once nothing runs: no Turn works, no message sent here
 // waits its Turn, no retry waits for its reset and no lost turn holds the rest back. A retry waiting holds it (`held`).
 // A side task followed here (/background) is no Turn of this Conversation: a message sent beside it is answered at once.
 const busy=(run.working&&!run.view?.background)||!!run.retry||sent.waiting.some(message=>!message.ended);
 const held=!!run.retry;
 // A message sent while the placeholder stood (#1896) is drawn as sent from here, before the composer sends through this.
 useLayoutEffect(()=>{ store.drawEarly(sending); },[]); // eslint-disable-line react-hooks/exhaustive-deps
 // The value the frame, its title and its composer draw from; one object while nothing it holds changed, so feeding it
 // never re-renders them for nothing (#2215).
 const {follow}=run;
 const live=useMemo<Parameters<LiveStore['set']>[0]>(()=>({record:shown,asked:(turn?:string)=>follow(false,false,turn??null),sending,engine:true,steer,turn:{busy,held}}),[shown,follow,sending,steer,busy,held]);
 useEffect(()=>{ const frame=requestAnimationFrame(()=>store.set(live)); return ()=>cancelAnimationFrame(frame); },[live,store]);
 // A message sent from the composer before this transcript was drawn has its Run followed once it is (#876), as the old
 // record's transcript asks for its reply.
 const early=useSyncExternalStore(store.subscribe,store.early,()=>0);
 const answeredEarly=useRef(0);
 useEffect(()=>{ if(early>answeredEarly.current) { answeredEarly.current=early; run.follow(false,false,store.earlyTurn()); } },[early,run.follow]); // eslint-disable-line react-hooks/exhaustive-deps
 // The messages sent that a read of the session now holds are drawn from it alone: one still queued behind a working Run,
 // which the session does not hold yet, stays drawn as sent.
 // A message that stood for one send is spent on it, kept as state set while drawing: it never stands for another send
 // of the same words, also once the first is let go.
 if(sent.held.some(each=>!spent.has(each.by))) setSpent(new Map([...spent,...sent.held.map(each=>[each.by,each.id] as const)]));
 useEffect(()=>{ release(sent.held.map(each=>each.id)); },[sent.held.map(each=>each.id).join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
 const box=useRef<HTMLDivElement>(null); const stick=useRef(true); const preserve=useRef<Held|null>(null);
 // The scrollTop this page set last, and the height it set it in, until its own scroll event comes: only the person's
 // scroll leaves the end (#1574).
 const asked=useRef<Asked|null>(null);
 // The place and size the page last saw, at every follow, size change and scroll: a size change moves the place itself and
 // its scroll event comes later, so a place the last seen size explains is not the person's (#2380).
 const known=useRef<Seen|null>(null);
 const noted=(view:HTMLElement)=>{ const now={scrollTop:view.scrollTop,scrollHeight:view.scrollHeight,clientHeight:view.clientHeight}; known.current=now; return now; };
 // A card the Run waits on, and its settling, keep a reader at the bottom with it (#878).
 const askingKey=run.asking?`${run.asking.card.id}:${run.asking.settled?'settled':'open'}`:null;
 // The newest page opens on its last message; a page read above the oldest keeps the reader where they are. Until that
 // page is drawn (the oldest message drawn is another) the place stays held: a reply growing at the end, or a message
 // landing there, moves nothing above it.
 const oldest=shown.messages[0]?.id;
 useLayoutEffect(()=>{
  const view=box.current; if(!view) return;
  const held=preserve.current;
  if(held) {
   if(oldest===held.oldest) return;
   preserve.current=null;
   if(held.turn?.isConnected) view.scrollTop+=held.turn.getBoundingClientRect().top-view.getBoundingClientRect().top-held.gap;
  } else if(stick.current) toEnd(view,asked);
  noted(view);
 },[shown.messages.length,oldest,engine.page,run.reply,run.thought?.text.length,run.view?.steps.length,askingKey]);
 // A newest page of only tool calls and results can be shorter than the viewport: read the older pages until the
 // transcript scrolls or the history ends, so there is no history a person cannot reach (#875).
 // A last turn stopped or cut off (#1408) whose person's message is not read yet reads on too, however long the turn
 // drew: Try again sends that message.
 const answeredRead=engine.page?.messages.filter(message=>!isAside(message));
 const askedUnread=unanswered(answeredRead?.at(-1))&&answeredRead?.at(-2)?.author!=='person';
 const fill=useRef(()=>{});
 useLayoutEffect(()=>{
  fill.current=()=>{
   const view=box.current;
   // A failed older read is not retried here: the person can scroll again, and a good refresh clears it.
   if(!view||!engine.page||engine.older||engine.moreFailed||!engine.hasMore) return;
   if(!engine.page.messages.length||askedUnread||view.scrollHeight<=view.clientHeight+80) void engine.more();
  };
 });
 useLayoutEffect(()=>fill.current(),[engine.page?.nextOffset,engine.hasMore,engine.older,engine.moreFailed]);
 // The transcript can stop scrolling after a page is drawn: a long message folds as it is measured (#1474), or the window
 // grows. It is looked at again whenever its height or the view's changes, and a reader who has not scrolled away is put
 // back at the end, which that change moved too (#1574): the composer takes its height as a long message is typed, a long
 // reply's picture or diagram comes in once it landed, the window changes.
 const placeholder=!engine.page&&engine.mode==='reading';
 useEffect(()=>{
  const view=box.current; if(!view) return;
  const watch=new ResizeObserver(()=>{ fill.current(); if(!preserve.current&&stick.current) toEnd(view,asked); noted(view); });
  watch.observe(view); if(view.firstElementChild) watch.observe(view.firstElementChild);
  return ()=>watch.disconnect();
 },[placeholder]);
 const welcome=!shown.messages.length&&agent?.main;
 // A read of the session that already holds the reply the live read is writing draws it once: the stored one (#876), as
 // it does the open Turn's reply its live read has not told yet (#3028).
 const last=shown.messages.findLast(message=>!isAsked(message));
 const stored=!!run.reply&&last?.author==='agent'&&last.body.trim()===run.reply.trim()||repliedInRead(shown.messages,run.openRow);
 // A Turn that ended before its live read told anything (#1473: a Turn on the Engine's socket can end in a moment, before a slow
 // page's live read opens): the session's read already ends on the Agent's reply, after every message sent here, so it is drawn alone.
 const answered=!run.view&&!run.reply&&!run.thought&&!run.asking&&last?.author==='agent';
 // The session's last message is the person's and no Run of the row works (#877): the Agent gave no reply (its Run was
 // lost, or failed with the Engine). Try again asks it again with those words, as a new Run of their own.
 // A question the Agent asked (#1328) is neither, nor a limit's line (#3028): the person's message before it is still the one left with no reply.
 const drawnSaid=engine.page?.messages.filter(message=>!isAside(message));
 const said=drawnSaid?.at(-1);
 // The person's message the Run that did not finish carried: the last one, or the one before the turn the session holds
 // for it when it was stopped (#1330) or cut off before it replied (#1408).
 const retried=unanswered(said)?drawnSaid?.at(-2):said;
 // A kept message newer than the session's last one is the one a person means to retry; it was never stored, so the
 // no-reply action on the older message is not offered (#1101).
 const keptNewer=sent.waiting.some(message=>message.ended&&message.created_at>(said?.created_at??''));
 const idle=writer&&engine.mode==='engine'&&!run.following&&!run.working&&!sent.waiting.some(message=>!message.ended)&&!keptNewer;
 const noReply=idle&&said?.author==='person';
 // A turn cut off before it replied (#1408) offers the same Try again under its steps, once nothing works on it.
 const cutAgain=idle&&said?.author==='agent'&&!!said.cut&&retried?.author==='person';
 // The message a Run or Turn that did not finish answered: by the Run's stamp on its row, or the Engine's row number a
 // Turn on its socket names (#1473).
 const answers=(message:{run?:string,row?:number}|undefined,end:{run?:string,row?:number})=>!!message&&(message.run===end.run||end.row!==undefined&&message.row===end.row);
 const [asking,setAsking]=useState(false);
 // One send key per message left with no reply, kept until a press is answered: a second press after an answer that was
 // lost is answered with the Turn the first started (lib/conversation-start.mjs), and one after an answered press whose
 // Turn then failed is a Turn of its own (#1511).
 const againKeys=useRef(new Map<number,string>());
 // Under a reply that did not finish (#879), and on a message left with no reply (#980), it answers the words already in
 // the Conversation: one Run on them, its own copy of the row hidden (`retryRuns`), never a second message of its own and
 // never back in the box.
 // A person's images on the Engine as files to send again, from their own address; null when one cannot be read now.
 const imagesOf=async(message:{files?:{id:number,key?:string}[]}):Promise<File[]|null>=>{
  try {
   return await Promise.all((message.files??[]).filter(file=>file.key?.startsWith('i')).map(async file=>{
    const answer=await fetch(`/c/${slug}/files/conversation/${conversation.id}/${file.key}`,{cache:'no-store'});
    if(!answer.ok) throw new Error('image unread');
    const body=await answer.blob();
    return new File([body],`image-${file.id+1}.${body.type.slice('image/'.length).replace('jpeg','jpg')}`,{type:body.type});
   }));
  } catch { return null; }
 };
 const askAgain=async()=>{
  if(retried?.author!=='person'||asking) return;
  setAsking(true);
  if(said?.author==='agent'&&said.cut) { const cutTurn=said.id; setRetriedCuts(current=>new Set([...current,cutTurn])); }
  const key=againKeys.current.get(retried.id)??crypto.randomUUID(); againKeys.current.set(retried.id,key);
  // The message's images go again with its words (#880), read back from the session that holds them: gtmworks has no copy.
  const images=await imagesOf(retried);
  if(!images) { setAsking(false); toast(t('conversationFailed'),{icon:'alert'}); return; }
  const fields={company,conversation:conversation.id,message:retried.body,messageId:retried.id,sendKey:key,rerun:true};
  const {failure,answer}=images.length?await postMessageWithFilesAnswer(fields,images):await postMessageAnswer(fields);
  setAsking(false);
  if(answer) againKeys.current.delete(retried.id);
  if(failure) toast(t(failure),{icon:'alert'});
  else {
   // The Run's own row for these words is the one the page hides; the Run id is the Engine's stamp on it, and a Turn on
   // the Engine's socket (#1473) names the row it wrote.
   const started=answer?.row!==undefined?`row:${answer.row}`:answer?.run;
   if(started) rememberRetry(started);
   // The Turn it started is followed by its name (#1511), so one that fails at once is told by its own end and cause.
   run.follow(false,false,answer?.run??null);
  }
 };
 // Send again (#1940): a message not sent, its answer lost and its Turn never begun, sent as a new message under a new
 // key, with the files, links and linked Conversations this tab still holds of it; the drawn one goes once the Engine
 // took the new one. Never sent on its own: only this press sends it. Nothing left to send (files alone, after a reload)
 // offers no press.
 const [resending,setResending]=useState(false);
 const resend=async(kept:Sending,carried:Carried)=>{
  if(resending) return;
  setResending(true);
  const key=crypto.randomUUID();
  const held=carried.files.length+carried.links.length+carried.chats.length>0;
  const settled=sending(key,kept.body,(held?kept.files:[]).map(name=>({name})),carried);
  const fields={company,conversation:conversation.id,message:kept.body,sendKey:key,...(carried.links.length?{links:carried.links}:{}),...(carried.chats.length?{chats:carried.chats}:{})};
  const {failure,answer}=carried.files.length?await postMessageWithFilesAnswer(fields,carried.files):await postMessageAnswer(fields);
  const over=settled(failure,answer)===true;
  setResending(false);
  if(failure) { toast(t(failure),{icon:'alert'}); return; }
  release([kept.id]);
  if(!over) run.follow();
 };
 const sendAgainOf=(id:number)=>{
  const kept=sentHereList.find(each=>each.id===id&&each.lost);
  if(!writer||!kept) return undefined;
  const carried=carriedOf(conversation.id,kept.key);
  if(!kept.body.trim()&&!carried.files.length&&!carried.links.length&&!carried.chats.length) return undefined;
  return ()=>void resend(kept,carried);
 };
 // Cancel of a retry at a rate limit's reset (#1493): the stop of the Turn it is, which the holder lets go with nothing
 // sent; its end on the live read then says the limit, under the person's message, with Try again.
 // Retry at the reset (#2520): a limit a day or more away schedules nothing on its own; the press schedules the retry for
 // the reset, and the Turn it is is followed from here, its line saying when it is sent.
 const armRetry=async()=>{
  // The reset the person saw goes with the press, so a limit a newer Turn ended on is not armed in its place.
  const reset=run.unfinished?.resetsAt?Date.parse(run.unfinished.resetsAt):NaN;
  const {failure,answer}=await postMessageAnswer({company,conversation:conversation.id,intent:'arm',...(Number.isFinite(reset)?{resetsAt:reset}:{})});
  if(failure) toast(t(failure),{icon:'alert'});
  // The retry is followed by its name, so one that fails at once is told by its own end and cause.
  else run.follow(false,true,(answer as {retry?:{run?:string}}|null)?.retry?.run??null);
 };
 const cancelRetry=async()=>{
  if(!run.retry) return;
  const failure=await postMessage({company,conversation:conversation.id,run:run.retry.run,intent:'stop'});
  if(failure) toast(t(retryNotCancelled(failure)),{icon:'alert'});
 };
 // Until the first read lands the placeholder is the transcript, as the frame's own loading state draws it (#172).
 if(placeholder) return <ChatPlaceholder ask={heldAsk(engineKey(company,conversation.id))}/>;
 // The messages before the oldest read, kept where the reader is once they are drawn above (#875): from a scroll to the
 // top, and from the rail when the oldest prompt read so far is pressed (#1480).
 const readOlder=async()=>{
  const view=box.current;
  if(!view||!engine.hasMore||engine.older) return false;
  preserve.current=placeIn(view,oldest);
  const added=await engine.more();
  if(!added) preserve.current=null;
  return added;
 };
 return <TranscriptMoves box={box} messages={drawnRecord.messages} hasOlder={engine.hasMore} older={readOlder} follow={atEnd=>{ stick.current=atEnd; }}><div className="transcript" ref={box} aria-busy={engine.busy} onScroll={event=>{
  const view=event.currentTarget; const wanted=asked.current; asked.current=null;
  const was=known.current; const now=noted(view);
  // A scroll this page made to the end is not the person leaving it, though content may have shrunk or a frame changed
  // before its event came: only a scroll that neither it nor the size last seen explains moves them (#1574, #2325, #2380).
  stick.current=keepsEnd(wanted,was,now,stick.current);
  // Where they are kept is where they are when the page lands, a scroll or a jump while it is read included.
  if(preserve.current) preserve.current=placeIn(view,preserve.current.oldest);
  if(view.scrollTop<80&&view.scrollHeight>view.clientHeight+80) void readOlder();
 }}><div className="transcript__col">
  {team&&<PrivateLine agent={conversation.agent_name}/>}
  {welcome&&agent&&<LeadWelcome agent={agent} askOf={owner?null:[]} suggest={writer?suggest:undefined}/>}
  {engine.mode==='missing'&&<p className="note convo-status" role="alert" data-outcome="agent-missing">{t('conversationAgentMissing')}</p>}
  {!drawnPage&&engine.mode==='unread'?<ConversationNotRead again={()=>void engine.refresh()}/>:<ConversationTurns slug={slug} company={company} record={drawnRecord} writer={writer} asked={()=>run.follow()} subagentsEnded={()=>run.follow(true)} details={!!agent} live={{...(stored||answered?{view:null,reply:'',working:false}:{view:run.view,steers:run.steers,details:run.details,reply:liveReply,thought:run.thought,thinking:run.thinking,wait:run.wait,working:run.working,noConnection:run.noConnection,
   card:run.asking&&!sessionAheadOfLive(drawnPage?.messages??[],run.asking,run.openRow)?<AskingCard key={run.asking.card.id} company={company} conversation={conversation.id} asking={run.asking} writer={writer} chips={agent?.main===true} settle={run.settle}/>:undefined}),
   ending:ending??undefined,stopped:ending&&!rateLimited&&run.unfinished?.outcome==='stopped'?(run.unfinished.said?'reply':'before'):null,restarted:!!ending&&run.unfinished?.restarted===true,unfollowed:!!ending&&run.unfinished?.unfollowed===true,
   ...(run.retry?{retrying:{at:run.retry.at,cancel:()=>void cancelRetry()}}:{}),...(ending&&rateLimited?{limit:{...(run.unfinished?.resetsAt?{resets:run.unfinished.resetsAt}:{}),...(run.unfinished?.armable&&writer?{arm:()=>void armRetry()}:{})}}:{}),again:asking||!run.unfinished?.run||!answers(retried,run.unfinished)?undefined:()=>void askAgain(),
   retry:cutAgain&&!asking?()=>void askAgain():undefined,sendAgain:{of:sendAgainOf,busy:resending},question:run.asking?.card.kind==='question'&&!run.asking.settled&&!sessionAheadOfLive(drawnPage?.messages??[],run.asking,run.openRow)?run.asking.card.run:undefined}}
   branching={{lines:branches.lines,ask:reply=>setBranchAsked(askedOf(drawnRecord.messages,reply,!engine.hasMore,branchIdOf(reply.id)))}} rerun={engine.mode==='engine'?rerunning.rerun:undefined}/>}
  {branchAsked&&<BranchConfirm company={company} slug={slug} conversation={conversation.id} asked={branchAsked} agent={conversation.agent_name} close={()=>setBranchAsked(null)}/>}
  {noReply&&!ending&&<p className="note convo-status" role="alert" data-outcome="no-reply">{c('conversationNoReply')} <button type="button" className="link-btn" disabled={asking} onClick={()=>void askAgain()}>{c('conversationTryAgain')}</button></p>}
  {engine.failed&&engine.page&&<p className="note convo-status" role="alert" data-outcome="refresh" data-refresh>{c('conversationNoRefresh')} <button type="button" className="link-btn" onClick={engine.refresh}>{c('conversationTryAgain')}</button></p>}
 </div></div></TranscriptMoves>;
}
