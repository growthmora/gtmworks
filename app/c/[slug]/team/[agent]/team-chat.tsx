'use client';
import { readOrder } from '@/lib/read-order';
import { withinLimit } from '@/lib/within-limit';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { AgentFace } from '@/components/agent-face';
import { ShellIcon } from '@/components/shell-icon';
import { newChatRead, useChatRead } from '@/app/details-after';
import { AgentDetails, HeadPill, type DetailsAgent } from '@/app/agent-details';
import { useDetailsPanel } from '@/app/details-panel';
import { usePageHolds } from '@/app/frame';
import type { AgentDetailsView } from '@/app/agent-details-server';
import { ConversationTurns, useConversationText } from '@/app/conversation-thread';
import type { Selected } from '@/app/conversation/cite-words';
import { useTeamLive } from './team-live';
import { useKeepsPage } from '@/lib/quiet-moment';
import { useTeamPlace } from './team-place';
import { repliesIn, withoutTurnReply } from './team-turn-reply';
import type { Asking } from '@/app/conversation/engine-run';
import { AskingCard, type AskingPost } from '@/app/conversation/asking-card';
import { ChatSay } from '@/app/conversation/request-box';
import { CitePlace } from '@/app/conversation/cites';
import { mentionSource } from '@/app/conversation/mentions';
import { ArriveAtMessage } from '@/app/conversation/arrive';
import { PageTalkPlace, type PageTalk } from '@/app/agent-made-page';
import { referenceText } from '@/lib/reference-text.mjs';
import { hasThing, type BoardCarried } from '@/lib/carried-boards.mjs';
import { carryOf } from '@/app/conversation/carried';
import { MessageBox, type MessageBoxHandle, type Sent } from '@/app/conversation-composer';
import { citesOf } from '@/lib/cites.mjs';
import { answered, marksOf } from '@/lib/team-chat-marks.mjs';
import { earlierLeast, wordsIn } from '@/lib/team-chat-earlier.mjs';
import type { KeepReaction } from '@/app/message-reactions';
import type { Reacted } from '@/lib/team-chat-reactions';
import { isCommand, refusalKey, runSlash, slashSource } from '@/app/conversation/slash';
import { addCommandNote, notePlace, type CommandNote } from '@/lib/command-notes';
import type { TeamCommandRun } from '@/lib/team-chat-commands';
import NewPrivateChatLink from '@/app/new-private-chat-link';
import { WorkingLine } from '@/app/run-activity';
import { stoppedByAfter, type ConversationMessage } from '@/lib/conversations';
import type { ConversationRecord } from '@/lib/conversation-frame';
import { useAgentLost } from '@/app/sidebar-live';
import { AgentNoAccess } from '@/app/agent-no-access';
import { shownName, useAgentRenames } from '@/app/agent-renames';
import { useHydrated } from '@/lib/hydrated';
import { handImagesOver, keepSentImages, sentImageName } from '@/lib/sent-images';
import { tellTeamChatSeen } from '@/app/shell-mentions';
import { useBroughtToNewest, useLooking } from '@/app/chat-told';
import { useComposerPlace } from '@/app/composer-place';
import { toast } from '@/app/toast';
import type { TeamRunEnd } from '@/lib/team-chat';
import { drawnBehind, filesOf, holdFiles, keepRun, keepSent, letNextIn, mustWait, namedOwn, notAnswered, notHeld, readAsked, readRun, readSent, sentAs, sentPlace, withSent, type Asked, type AskedBy, type SentMessage } from './team-sent';
import type { NotAnswered } from '@/lib/model-causes';
import { TeamShelfPanel, type ShelfResumes } from './team-shelf';
import { useTabName } from '@/app/tab-name';

// The Team chat's starters (#3706; design-reference-layout: Team chat starters, "they fill the box"): what each says, and
// the words it puts in the box for the person to change or send.
const starters=[['teamChatStarterPriorities','teamChatStarterPrioritiesWords'],['teamChatStarterCampaign','teamChatStarterCampaignWords'],['teamChatStarterReview','teamChatStarterReviewWords']] as const;

const commandsRoute='/api/team-chat-commands';
// An Agent's team chat (#1027, ADR 0037) drawn with the Conversation thread's own parts: the messages, the Member's name
// over each of their own, and the composer. A turn's Steps are drawn live (#2081, ADR 0041) by the same parts a private
// Conversation's Turn is, from gtmworks's own live read of the watch it holds on the chat (./team-live.ts), and the session
// is read when the turn ends, which holds the reply and the Steps that stay above it (#4530). Before a turn's first Step, or where the watch cannot be had, the page
// says the Agent is writing and reads the session as it did. Any Member who may write stops the turn (#2082, ADR 0041 item 5):
// the Stop is the composer's own, sent to gtmworks's own route, which stops the turn through the watch; the Engine's line for a
// stopped turn is drawn with the name of who stopped it, for every Member. A question or a Permission request the turn waits on
// (#2083, ADR 0041 item 6) is drawn as the card a private Conversation draws, for every Member, and any Member who may write
// answers it there; the press goes to gtmworks's own route, which answers through the watch. The first answer settles it, and
// the card says who answered, for every Member; a Viewer sees the card and cannot answer.
// A Member attaches files to a message (#2084, ADR 0041 item 10) as a private Conversation's box takes them: by the attach
// button, a paste and a drop, with the same limits. The files go to the Engine with the message and gtmworks keeps no copy; the
// message names them for every Member, by the name the Engine kept each under.
const pollEvery=2000;
const pollIdle=5000;
const pollFor=5*60*1000;
// How long a read of the chat may take before it counts as one that failed: one whose answer never comes (a phone changed
// network, a computer slept) would keep its connection for good, and a browser has six to one address (#5012).
const answerWithin=20000;
// How many reads in a row may fail before the page says the chat cannot be read (#4214): one is a moment on the network.
const unreadAfter=3;
// How many pages before the newest a read goes back through for the last message seen (#5161), each at least `earlierLeast`
// messages long: a chat that moved on by more starts again on its newest page.
const reachBack=3;
// The wait before a send whose answer never came is asked again under its key: the Engine answers the Run it started.
const askAgainAfter=1000;
// The server's clean() of a stored body: control characters become spaces (a tab, LF and CR of a paste included), then
// trimmed. The page's own copy is cleaned the same way so it matches the one the session stores.
const cleanText=(text:string)=>text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]+/g,' ').trim();

// What a read of the chat answers (app/api/team-chat GET).
type ChatRead={messages:ConversationMessage[],writing:boolean,failedMessage:number|null,runEnd?:TeamRunEnd|null,more:boolean,nextOffset:number,reacted?:{at:string,older:[number,Reacted][]}|null};
// The reactions put or taken off since the last read on messages of an older page (#5083), laid on those the page holds.
const withReacted=(messages:ConversationMessage[],older:readonly [number,Reacted][]):ConversationMessage[]=>{
 if(!older.length) return messages;
 const changed=new Map(older);
 return messages.map(message=>{ const now=changed.get(message.id); return now?{...message,reaction:{agent:null,...message.reaction,...now}}:message; });
};
type FailedTurn={id:number,asked?:Asked}&NotAnswered;
// The message a Run of the reader's ended without a reply to (#3250), marked so the thread says so under it, and not said
// again by the session's own line right under it. Not once the session says who stopped that Turn: a read may tell the Run's
// end before the stop's line is there.
const withUnanswered=(messages:ConversationMessage[],failed:FailedTurn|null,owner:boolean)=>!failed||stoppedByAfter(messages,messages.findIndex(message=>message.id===failed.id))?messages:messages.flatMap((message,at)=>message.id===failed.id?[notAnswered(message,failed,owner)]:message.kind==='noReply'&&messages[at-1]?.id===failed.id?[]:[message]);
// The session's past cards (#2834) the live read also draws, told by the question's words or the command asked for.
const withoutLive=(record:ConversationRecord,asking:readonly Asking[]):ConversationRecord=>{
 if(!asking.length) return record;
 const live=new Set(asking.flatMap(({card})=>card.kind==='question'?(card.parts??[{text:card.text}]).map(part=>`question:${part.text}`):card.kind==='permission'?[`permission:${card.command}`]:[]));
 const drawnLive=(message:ConversationMessage)=>message.kind==='asked'&&!!message.cards?.some(each=>each.kind==='reply'&&live.has(each.card.kind==='question'?`question:${each.card.question}`:`permission:${each.card.command}`));
 return record.messages.some(drawnLive)?{...record,messages:record.messages.filter(message=>!drawnLive(message))}:record;
};

export default function TeamChat({slug,company,agent,personName,record:first,writer,writing:openAtFirst,more:moreAtFirst,nextOffset:offsetAtFirst,resumes={goal:false,loop:false},details=null}:{slug:string,company:string,agent:{id:string,name:string,connection_id?:string,main?:boolean,made?:DetailsAgent['made']},personName:string,record:ConversationRecord,writer:boolean,writing:boolean,more:boolean,nextOffset:number,resumes?:ShelfResumes,details?:Promise<AgentDetailsView>|AgentDetailsView|null}) {
 const {t}=useI18n(); const {c,cb}=useConversationText();
 const [chatRead]=useState(newChatRead);
 const renamed=useAgentRenames(); const agentName=shownName(renamed,agent.id,agent.name);
 const detailsAgent=useMemo<DetailsAgent>(()=>({id:agent.id,connection_id:agent.connection_id??'',name:agentName,main:agent.main===true,made:agent.made??null}),[agent.id,agent.connection_id,agent.main,agent.made,agentName]);
 const lost=useAgentLost(agent.id); const panel=useDetailsPanel(!lost&&details?agent.id:null);
 // The browser tab names the chat as the strip of open tabs does (#5418).
 useTabName(lost?undefined:t('chatTabsTeam',agentName));
 // The chat has a head of its own, so the page's gives way to it (also where the chat was read by the browser).
 usePageHolds({chat:true});
 const [record,setRecord]=useState(first);
 // The messages just sent, drawn with the stored ones until the session holds them: a send is answered before its turn starts,
 // and the Engine queues it behind the turn already working the chat. One the Engine never stored stays (./team-sent.ts).
 const [sent,setSent]=useState<SentMessage[]>([]);
 const [open,setOpen]=useState(openAtFirst);
 const [more,setMore]=useState(moreAtFirst);
 const run=useRef<string|null>(null);
 const [older,setOlder]=useState(false);
 const [moreFailed,setMoreFailed]=useState(false);
 const cursor=useRef(offsetAtFirst);
 // The moment the last read told of the Members' reactions (#5083): the next is told of those changed since.
 const reactedAt=useRef<string|null>(null);
 // The newest message the page last read: a poll whose page does not hold it reads the pages before it (#5161), as one long
 // Turn is enough to push it off. Where a few of them do not hold it either, the tab was hidden for long, so the transcript
 // starts again on the newest page and the way back is offered.
 const newestSeen=useRef<number|null>(first.messages.at(-1)?.id??null);
 // The message a Run of this reader's ended without a reply to, as the server ties it by the Run's delivery (#3250): said under
 // it until the reader's next send.
 const [failedTurn,setFailedTurn]=useState<FailedTurn|null>(null);
 // Every one of them, whatever was sent since: while one is the chat's newest, the session's aged guess is not used for it.
 // Another Member's newer message is open.
 const unansweredIds=useRef(new Set<number>());
 // The replies the page held when the open Turn's first line was read: one the session holds beyond them is this Turn's own.
 const heldReplies=useRef(new Set<number>());
 // Every reply of the Agent's the page has read, noted as each read answers (not when React draws it), so the Turn that
 // begins right after another ended, its first line already buffered, holds the reply that Turn left.
 const seenReplies=useRef(new Set(repliesIn(first.messages)));
 const sentRef=useRef<SentMessage[]>([]);
 useEffect(()=>{ sentRef.current=sent; },[sent]);
 // Changed here at once and drawn next, so the read that let a message go is the one that says nobody is writing (#4397).
 const changeSent=(next:(list:SentMessage[])=>SentMessage[])=>{ sentRef.current=next(sentRef.current); setSent(sentRef.current); };
 // What the Run of the reader's latest send was sent with, for "Try again" once the session holds its message (#5378).
 const askedBy=useRef<AskedBy|null>(null);
 const nextId=useRef(-1);
 // What this tab kept of the reader's sends is drawn once the page is the browser's, as the server drew it without them
 // (#4397). One whose Run was still open is followed on from here.
 const place=useComposerPlace(); const owner=place?.owner===true;
 const inBrowser=useHydrated();
 const keepAt=inBrowser&&place?.person?sentPlace(place.person,company,agent.id):null;
 const [keeping,setKeeping]=useState<string|null>(null);
 if(keepAt&&keeping!==keepAt) {
  const held=readSent(keepAt);
  setKeeping(keepAt);
  if(held.length) setSent([...held,...sent]);
  if(held.some(each=>!each.end)) setOpen(true);
 }
 useEffect(()=>{ if(keepAt&&keeping===keepAt) keepSent(keepAt,sent); },[keepAt,keeping,sent]);
 // Nor does a reload forget the Run of a message the session already holds (#4414): the first read names it.
 useEffect(()=>{ if(keepAt) { run.current??=readRun(keepAt); askedBy.current??=readAsked(keepAt); } },[keepAt]);
 const readOnce=useRef(false);
 // The order of the chat's reads (ADR 0063, #4455): the poll's, a Turn's end's, a Stop's and "Try again"'s of its newest page,
 // where an answer older than the one laid on the page changes nothing (#4214) and leaves the newer one, `last`, to speak; and
 // of its older pages, each asked from the window drawn then.
 const [reads]=useState(readOrder); const [olderReads]=useState(readOrder); const last=useRef<ChatRead|null>(null);
 // The chat could not be read a few times in a row: what is drawn is what was last read, and nobody can say who is writing.
 const [unread,setUnread]=useState(false); const missed=useRef(0);
 // A read of this page's own has answered: until then what is drawn may be the router's copy from an earlier look.
 const [readHere,setReadHere]=useState(false);

 // A message the person sent leaves the page's own list once the session holds it (notHeld), and its images go with it (#4534)
 // once it is certain which message it is. A read made before the server kept its writer still names it: `own` (#4455).
 const [own,setOwn]=useState<ReadonlySet<number>>(new Set());
 // Which of the messages that wait begins the next Turn: the one a read of the session finds stored (`known`), or, as that Turn's
 // first line can come before any read does, the first of them (letNextIn). `over`: the Turn drawn last was read to its end, so what
 // begins is another, not the same one read again after a cut.
 // shortcut: a Turn another Member's message began takes the reader's next message for its own, so that one stands over its live reply
 // until it ends; upgrade if the Engine comes to name a Turn's message on its stream.
 const nextTurn=useRef({over:false,known:false});
 const covered=(stored:ConversationMessage[])=>changeSent(list=>[...notHeld(stored,list,(mine,one,certain)=>{
  if(list.some(each=>each.message.id===mine.id&&each.waits)) nextTurn.current.known=true;
  if(!certain) return;
  handImagesOver(mine.files,one.files); setOwn(ids=>new Set(ids).add(one.id));
 })]);

 // The page of messages before the newest `from` rows, or null when it could not be read.
 const pageBefore=(from:number,signal:AbortSignal)=>fetch(`/api/team-chat?company=${company}&agent=${agent.id}&offset=${from}`,{cache:'no-store',signal})
  .then(async response=>response.ok?await response.json() as ChatRead:null);
 // The newest page with the few before it, back to the last message seen, as one page; the newest alone when they do not
 // reach it. When one of them could not be read nothing is drawn and the next read tries again, a few times: then the newest
 // alone is drawn, so pages that cannot be read never keep a new message off the page.
 const notReached=useRef(0);
 const backToSeen=async(newest:ChatRead,signal:AbortSignal):Promise<ChatRead|null>=>{
  const seen=newestSeen.current; let {messages,more,nextOffset}=newest;
  const holds=()=>messages.some(message=>message.id===seen);
  if(seen===null||!messages.length||holds()||notReached.current>=unreadAfter) return newest;
  for(let pages=0;more&&pages<reachBack;pages++) {
   const page=await pageBefore(nextOffset,signal).catch(()=>null);
   if(!page) { notReached.current++; return null; }
   const known=new Set(messages.map(message=>message.id));
   messages=[...page.messages.filter(message=>!known.has(message.id)),...messages]; ({more,nextOffset}=page);
   if(holds()) return {...newest,messages};
  }
  return newest;
 };
 // The session is read once: the newest page laid over the history already read, a message of both drawn once, and the
 // one the page sent let go once the session holds it. Answers what the read said, or null when it could not be read.
 const sync=async(until?:AbortSignal):Promise<ChatRead|null>=>{
  // The Run this read names, if any: only its own answer speaks for it. A message still the page's own is followed to its
  // Run's end, the oldest first, so one sent right after it does not leave it on its way for ever (#4397).
  const going=sentRef.current.filter(one=>one.run&&!one.end);
  // After a reload the Run of the latest send comes from what the tab kept, and is followed on once the session holds its message.
  const latest=going.at(-1);
  if(latest?.run) { run.current=latest.run; if(latest.asked) askedBy.current={run:latest.run,asked:latest.asked}; }
  const named=going[0]?.run??run.current;
  // A read made while nobody looks at this tab says so: it is no opening of the chat (#5084).
  const looked=document.visibilityState==='visible';
  const taken=await reads.take(asked=>withinLimit(asked,signal=>fetch(`/api/team-chat?company=${company}&agent=${agent.id}${looked?'':'&hidden=1'}${named?`&run=${encodeURIComponent(named)}`:''}${reactedAt.current?`&reacted=${encodeURIComponent(reactedAt.current)}`:''}`,{cache:'no-store',signal})
   .then(async response=>response.ok?await backToSeen(await response.json() as ChatRead,signal):null),answerWithin),until);
  if(!taken) return last.current;
  const body=taken.answer;
  if(!body) { if(++missed.current>=unreadAfter) setUnread(true); return null; }
  missed.current=0; notReached.current=0; setUnread(false); setReadHere(true); last.current=body; if(looked) tellTeamChatSeen(agent.id); if(body.reacted) reactedAt.current=body.reacted.at;
  const gap=!!body.more&&body.messages.length>0&&!body.messages.some(message=>message.id===newestSeen.current);
  if(gap) {
   // Nor do the pages before it reach the last one read (`backToSeen`): the newest page is drawn whole and the older one is
   // asked for, rather than a transcript with a hole in it.
   setRecord(current=>({...current,messages:body.messages}));
   // A page of older messages still on its way was asked from the window this one replaced: it does not join it.
   olderReads.fence();
   cursor.current=body.nextOffset; setMore(body.more);
  } else {
   setRecord(current=>{
    const known=new Set(body.messages.map(message=>message.id));
    return {...current,messages:[...withReacted(current.messages.filter(message=>!known.has(message.id)),body.reacted?.older??[]),...body.messages]};
   });
   // The page holds what came before this page already, or its own way back to it: a page read again never offers it anew.
  }
  if(body.messages.length) newestSeen.current=body.messages.at(-1)!.id;
  for(const id of repliesIn(body.messages)) seenReplies.current.add(id);
  covered(body.messages);
  // The Run ended and the session never gave the page the message it carried: the page's copy is what there is of it, marked
  // with why (#4397). One whose message is stored, on a page older than this one, leaves the copy nothing to stand for.
  const {runEnd}=body;
  if(named&&runEnd) changeSent(list=>list.some(one=>one.run===named&&!one.end)?list.flatMap(one=>one.run!==named||one.end?[one]:runEnd.unstored?[{...one,end:{cause:runEnd.cause,resets:runEnd.resets}}]:[]):list);
  // The Run this page started is its own answer: once a read sees it ended, the session speaks for the chat again, and a
  // Run that ended with no reply marks its own message as not answered. Whichever read sees it first (the poll's, or the live
  // Turn's end) records it, so a read after it, which no longer names the Run and gets the session's aged guess that the
  // Agent is writing, does not take that turn for an open one (#2434). A read sent before the send's answer named no Run:
  // the session it read may not hold the message yet, so its "not writing" says nothing of the Run, and taking it for the
  // Run's end let the Run go before it was ever read (#2434, 1 of 50 repeats). The not-answered line is drawn under the
  // message the Run delivered, which the server names (#3250), never under another Member's newer one.
  const ended=!!named&&named===run.current&&!body.writing;
  // The tab keeps the latest send's Run once the page's copy of its message is gone, until it is read as answered (#4414).
  const answered=ended&&!!runEnd&&body.failedMessage===null; const ownCopy=sentRef.current.some(one=>one.run===run.current);
  if(keepAt&&run.current) keepRun(keepAt,answered||ownCopy?null:run.current,askedBy.current);
  if(ended) {
   if(body.failedMessage!==null) { setFailedTurn({id:body.failedMessage,cause:runEnd?.cause,limited:runEnd?.limited,resets:runEnd?.resets,asked:askedBy.current?.run===named?askedBy.current.asked:undefined}); unansweredIds.current.add(body.failedMessage); }
   run.current=null;
  }
  return body;
 };
 // The newest message is a turn of this reader's that ended with no reply: the session's guess that it is open is not used. Nor
 // is it for one that was there before a message the Engine never stored: it works a chat's messages in turn, so that one's Run
 // ended after it (#4397).
 const failedNewest=(messages:ConversationMessage[])=>{ const newest=messages.at(-1)?.id; return newest!==undefined&&(unansweredIds.current.has(newest)||sentRef.current.some(one=>one.end&&one.known.includes(newest))); };
 const syncRef=useRef(sync); useEffect(()=>{ syncRef.current=sync; });

 // The session is read while the page is open: every couple of seconds while a turn is open, and every five seconds
 // otherwise, so another Member's message or a Routine's result shows without a reload. A page of history already loaded
 // stays, and the newest page is laid over it. An open turn's Steps come live (useTeamLive), whose end is
 // read at once, so the reply is in with its own Steps before the live parts go.
 // The timer keeps one read out at a time while answers come: the next is timed from the last answer. One still out after five seconds
 // no longer holds the next back (#5012), and the order of reads drops its answer if it lands after the newer one's. A page
 // that comes back to the front asks at once, in the place of the reads still out, so coming back often never piles them up.
 // shortcut: a turn still open after five minutes stops being followed by this read until the page is opened again (its
 // live Steps go on); upgrade if a team chat turn is seen to run that long.
 // The page opens with its messages drawn: the details beside them read after this read is asked (app/details-after.ts).
 useChatRead(chatRead,true);
 useEffect(()=>{
  let gone=false; let timer:ReturnType<typeof setTimeout>;
  // The polls still out, and the last one asked, which times the next.
  const out=new Set<AbortController>(); let latest:AbortController|null=null;
  const started=Date.now();
  const read=async()=>{
   if(gone) return;
   clearTimeout(timer); const mine=new AbortController(); latest=mine;
   if(document.visibilityState==='visible') {
    timer=setTimeout(read,pollIdle); out.add(mine);
    try {
     let body=await syncRef.current(mine.signal);
     // A Run that ended says nothing of a message newer than its own: the chat is asked at once who is writing now.
     if(body?.runEnd&&!failedNewest(body.messages)) body=await syncRef.current(mine.signal)??body;
     out.delete(mine);
     if(gone||mine.signal.aborted) return;
     // Read or not: a chat that cannot be read is not asked every two seconds for ever.
     if(open&&Date.now()-started>pollFor) { setOpen(false); return; }
     if(body) {
      // A turn seen while idle is followed faster; a turn still open after five minutes falls back to the idle read, so
      // a failed or stopped turn does not keep a page asking twice a second.
      const stuck=failedNewest(body.messages);
      if(body.writing&&!open&&!stuck) { setOpen(true); return; }
      if((!body.writing||stuck)&&!sentRef.current.some(one=>!one.end)&&open) { setOpen(false); return; }
     }
    } catch { out.delete(mine); /* The next read tries again. */ }
   }
   // A read asked after this one times the next.
   if(gone||mine!==latest) return;
   clearTimeout(timer); timer=setTimeout(read,open?pollEvery:pollIdle);
  };
  const back=()=>{ if(document.visibilityState!=='visible') return; for(const each of [...out]) each.abort(); void read(); };
  // The first read is at once: a page the router drew from its cache (a team chat opened again from the sidebar) shows
  // what arrived since, and the read records the open, so the sidebar's mark goes (#1028). The server's draw records
  // none: a prefetch of the sidebar's link draws it too.
  timer=setTimeout(read,!readOnce.current?0:open?600:pollIdle);
  readOnce.current=true;
  document.addEventListener('visibilitychange',back);
  return ()=>{ gone=true; clearTimeout(timer); document.removeEventListener('visibilitychange',back); };
 },[open,company,agent.id]);

 // The turn's live Steps. Its end reads the session: 'again' asks for it once more, as a turn's reply may land a moment later.
 // The replies the page held when the open Turn began, drawn by: a reply beyond them waits for the Turn's end (#2731).
 const [turnHeld,setTurnHeld]=useState<ReadonlySet<number>>(()=>new Set());
 const live=useTeamLive({company,agent:agent.id,began:()=>{
  heldReplies.current=new Set(seenReplies.current); setTurnHeld(heldReplies.current);
  const {over,known}=nextTurn.current; if(over) nextTurn.current={over:false,known:false};
  if(over&&!known) changeSent(letNextIn);
 },ended:async()=>{
  nextTurn.current.over=true;
  const body=await syncRef.current().catch(()=>null);
  if(!body) return 'again';
  // The reply is in: the session holds one the page did not when this Turn began, so the live words go at once, and are
  // never drawn beside it. A Turn queued behind this one keeps the chat open, which says nothing of this Turn's reply.
  if(repliesIn(body.messages).some(id=>!heldReplies.current.has(id))) return 'read';
  // A reply that has not landed yet: the session's turn is still open, so the live parts stay and the read is asked again.
  // Nor does a Turn of the reader's that ended unanswered, whatever the session's guess (#2434, #3250): once a read took the
  // Run's answer, a read no longer names the Run, and the failed message, the chat's newest, would read as a Turn still open,
  // keeping the live parts and Stop for every retry. The read is asked again only while the server says a Turn is writing:
  // asking again while a later Member's message waits would hold the next Turn's live lines and prompts behind this read
  // (#3282), and a session-only reader keeps the server's own view of an open Turn.
  const ownFailed=failedNewest(body.messages)||body.failedMessage!==null&&body.messages.at(-1)?.id===body.failedMessage;
  return body.writing&&!ownFailed?'again':'read';
 }});

 // One load of older messages (#5142), asked for by the reader's scroll, by a chat too short to scroll (`filling`), by the button
 // and by a cite's jump, one at a time: it goes on until it drew a few messages or reached the chat's start. A failure, an answer
 // that never comes included (#5017), says so and leaves the next load to a press.
 const loading=useRef<Promise<boolean>|null>(null); const failed=useRef(false);
 const loadEarlier=async(filling:boolean):Promise<boolean>=>{
  const known=new Set(record.messages.map(message=>message.id));
  for(let words=0;;) {
   const from=cursor.current;
   const taken=await olderReads.take(asked=>withinLimit(asked,signal=>pageBefore(from,signal),answerWithin)
    .then(async body=>{ await settled(); return body; }));
   if(!taken) return false;
   const body=taken.answer;
   // An answer that passes nothing and promises more would be asked for without end.
   if(!body||body.more&&body.nextOffset<=from) { failed.current=true; setMoreFailed(true); return false; }
   const fresh=body.messages.filter(message=>!known.has(message.id));
   if(fresh.length) {
    for(const {id} of fresh) known.add(id);
    hold(filling);
    setRecord(current=>{ const held=new Set(current.messages.map(message=>message.id)); return {...current,messages:[...fresh.filter(message=>!held.has(message.id)),...current.messages]}; });
   }
   // A chat opened in the middle of a long Turn drew nothing until now: these are the last messages seen (#5161).
   newestSeen.current??=body.messages.at(-1)?.id??null;
   cursor.current=body.nextOffset; setMore(body.more); words+=wordsIn(fresh);
   if(!body.more||words>=earlierLeast) return true;
  }
 };
 const earlier=(filling=false):Promise<boolean>=>{
  if(!more) return Promise.resolve(false);
  if(loading.current) return loading.current;
  failed.current=false; setOlder(true); setMoreFailed(false);
  return loading.current=loadEarlier(filling).finally(()=>{ loading.current=null; setOlder(false); });
 };
 useEffect(()=>()=>{ olderReads.fence(); },[olderReads]);

 // The reader's place, as an open Conversation keeps it: at the end until they leave it, then where they read.
 const unstored=sent.filter(one=>one.end).length;
 const {box:transcript,scrolled,hold,settled,newest,followEnd}=useTeamPlace({agent:agent.id,oldest:record.messages[0]?.id,last:record.messages.at(-1)?.id,count:record.messages.length,read:readHere,rows:`${record.messages.length}:${sent.length}:${unstored}:${failedTurn}`,sent:sent.length,gone:lost,
  earlier:more&&!older?filling=>{ if(!failed.current) void earlier(filling); }:null});
 useLooking(agent.id); useBroughtToNewest(newest);

 // A copy this tab kept through a reload is not drawn beside the stored message the page came with, before any read lets it go.
 // A card the live read draws while its Turn is open (#2083) is drawn there alone: the session's copy of it (#2834), read by a
 // poll meanwhile, waits until the Turn's end lets the live one go; so does the Turn's reply (#2731, ./team-turn-reply.ts).
 const turnBegan=live.view?.began;
 const shown=useMemo(()=>withoutLive({...record,messages:withSent(withUnanswered(withoutTurnReply(namedOwn(record.messages,own,personName),live.working?turnHeld:null,turnBegan),failedTurn,owner),drawnBehind(notHeld(record.messages,sent),live.working),owner)},live.asking),[record,sent,live.asking,live.working,turnHeld,turnBegan,failedTurn,owner,own,personName]);
 // Stop (#2082): the turn running now, by the chat alone: its generation and the Engine's method are the server's. The Engine's
 // line for it and the name kept for the stop are read at once, so the stopper sees who stopped it without waiting for a poll.
 const stopTurn=async():Promise<string|null>=>{
  const response=await fetch('/api/team-chat-stop',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,agent:agent.id})}).catch(()=>null);
  if(!response?.ok) {
   const body=await response?.json().catch(()=>null) as {error?:string}|null;
   return typeof body?.error==='string'&&/^(teamChat[A-Za-z]+|signedOut)$/.test(body.error)?body.error:'teamChatStopFailed';
  }
  await syncRef.current().catch(()=>null);
  return null;
 };
 const stopFor=writer&&(open&&!unread||live.working)?{label:c('conversationStop',agentName),run:stopTurn}:undefined;
 // An answer to the card (#2083): the bodies the private Conversation's card sends, to the Team chat's own route, by the chat
 // and the Engine's id of the prompt alone.
 const answerPost:AskingPost=async body=>{
  const prompt=body.intent==='permit'?body.permission:body.question;
  const payload=body.intent==='permit'?{company,agent:agent.id,prompt,choice:body.choice}:{company,agent:agent.id,prompt,parts:body.parts};
  try {
   const response=await fetch('/api/team-chat-answer',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
   return {ok:response.ok,body:await response.json() as Record<string,unknown>};
  } catch { return {ok:false,body:{}}; }
 };
 // Each card the Turn asked, in order, each settled one saying who answered it.
 const card=live.asking.length?<>{live.asking.map(asking=><Fragment key={asking.card.id}>
  <AskingCard company={company} conversation={agent.id} agent={{id:agent.id,name:agentName}} asking={asking} writer={writer} chips={false} settle={live.settle} post={answerPost}/>
  {asking.settled?.by&&<p className="note" data-outcome="answered-by">{t('teamChatAnsweredBy',asking.settled.by)}</p>}
 </Fragment>)}</>:undefined;
 // What the chat draws and whether a Turn is at work as an answer comes, not as it was asked for.
 const now=useRef({working:false,open:false,messages:shown.messages}); useEffect(()=>{ now.current={working:live.working,open,messages:shown.messages}; });
 const noted=(line:Omit<CommandNote,'key'|'after'|'during'>)=>addCommandNote(agent.id,{...line,...notePlace(now.current.messages,now.current.working||now.current.open)});
 // The page's own copy of a message, under a number no stored message has.
 const ownMessage=(message:string,more:Partial<ConversationMessage>={}):ConversationMessage=>{
  const id=Math.min(nextId.current,...sentRef.current.map(one=>one.message.id-1)); nextId.current=id-1;
  // `queued` and not `sending`: the Conversation's thread draws a `sending` message with a live turn of its own, and a
  // team chat turn is drawn live by the chat's own read (#2081).
  return {id,author:'person',author_name:personName,body:cleanText(message),created_at:new Date().toISOString(),kind:'queued',...more};
 };
 // The Run that carries the reader's latest send, and what it was sent with.
 const ran=(started:string,asked:Asked)=>{ run.current=started; askedBy.current={run:started,asked}; };
 // `pressed` (#4565): the page whose button the Member pressed, whose words these are.
 // `boxed`: the message as the box holds it, with the one it answers (#5083), which the server is told by its number alone.
 const send=async(boxed:string,sendKey:string,files:readonly File[]=[],pressed?:string,carries:readonly BoardCarried[]=[]):Promise<string|null>=>{
  const {words:message,to,mentions}=pressed?{words:boxed,to:null,mentions:[]}:marksOf(boxed);
  // Whom it mentions (#5084), by their ids: the server reads their names itself and refuses one who may not read this chat.
  const people=[...new Set(mentions.flatMap(({ref})=>ref?[ref]:[]))];
  // A message's files are named under it at once (#2084), each by the name the page has and the line it would be sent as,
  // matched to the one the Engine kept it under once the session holds the message (sentAs).
  // An image is drawn from this browser's own copy from now on (#4534).
  keepSentImages(sendKey,files); holdFiles(sendKey,files);
  const asked:Asked={key:sendKey,boxed,...(pressed?{pressed}:{}),...(carries.length?{carries}:{}),...(files.length?{files:files.length}:{})};
  const named=files.map((file,n)=>({id:n,name:file.name,ref:referenceText('file',file.name),own:sentImageName(sendKey,n)}));
  const mine=ownMessage(message,{...(pressed?{pressed}:{}),...(carries.length?{carries:[...carries]}:{}),...(to?{answers:to}:{}),...(mentions.length?{mentions:mentions.map(({name,ref})=>({name,...(ref===place?.person?{own:true as const}:{})}))}:{}),...(named.length?{files:named}:{})}); const {id}=mine;
  const known=[...record.messages,...sent.map(one=>one.message)].map(message=>message.id);
  // The same words sent again take the place of the copy that was never stored.
  const replaced=sent.filter(one=>one.end&&sentAs(one.message)===sentAs(mine));
  changeSent(list=>[...list.filter(one=>!replaced.some(old=>old.message.id===one.message.id)),{message:mine,known,asked,...mustWait(list,now.current.working)}]); setOpen(true);
  // A new message is the reader's try again: the turn that was not answered no longer stands over the chat (#3250). One that
  // does not go leaves the chat as it was, its last turn still not answered and nobody writing (#4214).
  const wasFailed=failedTurn; const wasOpen=open;
  setFailedTurn(null);
  // The Run before stays named until the new one is: a send the server refuses leaves it followed, and its end still read.
  // Files go as a form (#2084), the same fields a message of words alone posts in JSON.
  const form=new FormData();
  if(files.length) { for(const [name,value] of Object.entries({company,agent:agent.id,message,sendKey,...(to?{answers:String(to.id)}:{}),...(people.length?{mentions:people.join(',')}:{}),...carryOf(carries)})) form.set(name,value); for(const file of files) form.append('files',file); }
  const post=()=>fetch('/api/team-chat',files.length?{method:'POST',body:form}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,agent:agent.id,message,sendKey,...(pressed?{pressed}:{}),...(to?{answers:to.id}:{}),...(people.length?{mentions:people}:{}),...carryOf(carries)})}).catch(()=>null);
  // No answer at all, or one that could not say: the message may have gone. The same key asked again starts no second Run.
  // A browser off its network sent nothing (#4240).
  const offline=navigator.onLine===false;
  let response=await post();
  if(!response&&!offline) { await new Promise(resolve=>setTimeout(resolve,askAgainAfter)); response=await post(); }
  if(response?.ok) {
   const body=await response.json().catch(()=>null) as {run?:string,refs?:string[]}|null;
   const started=body?.run; const refs=body?.refs;
   if(typeof started==='string') { ran(started,asked); changeSent(list=>list.map(one=>one.message.id===id?{...one,run:started,...(refs?{refs}:{})}:one)); }
  }
  if(!response?.ok) {
   changeSent(list=>[...replaced,...list.filter(one=>one.message.id!==id)]);
   if(!sentRef.current.some(one=>!one.end)) setOpen(wasOpen);
   setFailedTurn(now=>now??wasFailed);
   const body=await response?.json().catch(()=>null) as {error?:string}|null;
   const key=typeof body?.error==='string'&&(/^(teamChat[A-Za-z]+|pagePress[A-Za-z]+|carried[A-Za-z]+|signedOut)$/.test(body.error)||/^attach[A-Za-z]+Refused$/.test(body.error)||body.error==='conversationTooLong')?body.error:response||offline?'teamChatFailed':'teamChatMaybeSent';
   return key;
  }
  return null;
 };

 // "/" (#4476, ADR 0090): the Agent's Skills and the commands this Member may run here, in the private Conversation's own list.
 const slash=useMemo(()=>slashSource(commandsRoute,{company,agent:agent.id}),[company,agent.id]);
 // A message that begins with "/" is run first, when it names a command or a Skill. A refused one keeps its words with who can
 // run it, one that did not run keeps them with why; a command's words are one quiet line only its Member sees; and a message
 // it wrote is the Member's own in the chat, drawn in the words every Member reads it by, until the session holds it.
 const typed=async(message:string,sendKey:string,carries:readonly BoardCarried[]=[]):Promise<Sent>=>{
  const known=[...record.messages,...sent.map(one=>one.message)].map(each=>each.id);
  const offline=navigator.onLine===false;
  const {failure,answer}=await runSlash<TeamCommandRun>(commandsRoute,{company,agent:agent.id,text:marksOf(message).words.trim(),sendKey,...carryOf(carries)});
  if(!answer) return failure??(offline?'teamChatCommandUnreached':'commandUnknown');
  switch(answer.state) {
  case 'words': return await send(message,sendKey,[],undefined,carries);
  case 'refused': return {blocked:t(refusalKey(answer.who),answer.name),name:answer.name};
  case 'output': noted({name:answer.name,output:answer.output}); return null;
  case 'whoami': noted({name:answer.name,output:'',said:{kind:'whoami',role:answer.role}}); return null;
  case 'started': {
   if(answer.notice) noted({name:answer.name,output:answer.notice});
   const mine=ownMessage(answer.words,carries.length?{carries:[...carries]}:{});
   const asked:Asked={key:sendKey,boxed:message,...(carries.length?{carries}:{})};
   ran(answer.run,asked); setFailedTurn(null); setOpen(true);
   changeSent(list=>[...list.filter(one=>!(one.end&&sentAs(one.message)===sentAs(mine))),{message:mine,known,run:answer.run,asked,...mustWait(list,now.current.working)}]);
   return null;
  }
  default: return 'teamChatCommandFailed';
  }
 };
 // A command is run alone: words that answer a message, cite one or mention a Member are a message.
 const alone=(message:string)=>{ const {to,mentions}=marksOf(message); return !to&&!mentions.length&&!citesOf(message).cites.length&&isCommand(message.trim()); };
 // What the box sends: a command or a Skill is run, anything else is a message.
 const submit=(message:string,sendKey:string,files:readonly File[],carries:readonly BoardCarried[]=[]):Promise<Sent>=>!files.length&&!hasThing(carries)&&alone(message)?typed(message,sendKey,carries):send(message,sendKey,files,undefined,carries);
 // Try again (#5378) under a message the Agent did not answer: the same send, whom it mentions and its files with it, as a message
 // of its own. One send key for each until a press is answered, so a second press after a lost answer starts no second Run.
 const [resending,setResending]=useState(false); const againKeys=useRef(new Map<string,string>());
 const askAgain=async(asked:Asked,files:File[])=>{
  if(resending) return;
  setResending(true);
  const key=againKeys.current.get(asked.key)??crypto.randomUUID(); againKeys.current.set(asked.key,key);
  const answer=asked.pressed?await send(asked.boxed,key,files,asked.pressed,asked.carries):await submit(asked.boxed,key,files,asked.carries);
  setResending(false);
  if(typeof answer==='string') toast(t(answer),{icon:'alert'});
  else if(answer&&'blocked' in answer) toast(answer.blocked,{icon:'alert'});
  else againKeys.current.delete(asked.key);
 };
 const againOf=(id:number)=>{
  const asked=failedTurn?.id===id?failedTurn.asked:sent.find(one=>one.end&&one.message.id===id)?.asked;
  const files=writer&&asked?filesOf(asked):null;
  return asked&&files?()=>void askAgain(asked,files):undefined;
 };
 // "@" (#5084): the Members who may read this chat, read each time it opens.
 const members=useMemo(()=>mentionSource(company,agent.id),[company,agent.id]);

 const box=useRef<MessageBoxHandle>(null); const say=useCallback((text:string)=>box.current?.say(text),[]);
 const cite=useCallback((cited:Selected)=>box.current?.cite(cited),[]);
 // A message answered, and one reacted to (#5083): the first goes to the box, the second to the Team chat's own route.
 const answer=useCallback((message:ConversationMessage)=>box.current?.answer(answered(message)),[]);
 const keep=useCallback<KeepReaction>(async(message,reaction)=>{
  const response=await fetch('/api/team-chat-react',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,agent:agent.id,message,reaction})});
  if(response.ok) return {kept:{mine:reaction,agent:null}};
  const body=await response.json().catch(()=>null) as {error?:string}|null;
  return {failure:typeof body?.error==='string'&&/^(teamChat[A-Za-z]+|signedOut)$/.test(body.error)?body.error:'teamChatReactFailed'};
 },[company,agent.id]);
 // A page in a reply (#4565): a press on its button is the message of the Member who pressed, and a spot marked on it is quoted
 // in their box. A Viewer's press says why nothing went. One object, so no turn is drawn again for a send.
 const sendNow=useRef(send); useEffect(()=>{ sendNow.current=send; });
 const pageTalk=useMemo<PageTalk>(()=>({press:(words,page)=>writer?sendNow.current(words,crypto.randomUUID(),[],page):'pagePressNotYours',...(writer?{quote:(text:string)=>box.current?.insert(text)}:{})}),[writer]);
 const writing=open&&!unread;
 // What waits on a Member's answer is not at work, as in a private Conversation.
 useKeepsPage((writing||live.working)&&!live.asking.some(asking=>!asking.settled));
 if(lost) return <div className="convo team-chat"><AgentNoAccess name={agentName}/></div>;
 return <div className="convo team-chat">
  <div className="chat">
   <HeadPill panel={details?panel:undefined} agent={agentName} face={<span aria-hidden="true"><AgentFace agent={agent.id} size={18}/></span>} title={t('teamChatWith',agentName)} beside={writer&&<NewPrivateChatLink className="head-pen" slug={slug} agent={agent.id} name={agentName} shown={t('teamChatPrivate')}/>}/>
   <div className="team-body">
    <CitePlace box={transcript} older={earlier} hasOlder={more} reading={older} follow={followEnd} newest={async()=>(await syncRef.current())?.messages.map(message=>message.id)??null} cite={writer?cite:undefined}><div className="transcript" ref={transcript} onScroll={scrolled}>
     <div className="transcript__col">
      <p className="priv-line"><ShellIcon name="team"/><span>{t('teamChatLine',agentName)}</span></p>
      {more&&<p className="note"><button type="button" className="link-btn" onClick={()=>void earlier()} aria-disabled={older||undefined}>{older?t('teamChatEarlierLoading'):t('teamChatEarlier')}</button> <span role="status">{moreFailed&&t('teamChatEarlierFailed')}</span></p>}
      <PageTalkPlace value={pageTalk}><ChatSay value={writer?say:null}><ConversationTurns slug={slug} company={company} record={shown} writer={writer} asked={()=>{}} live={{...live,card,asks:live.asking.some(one=>!one.settled),sendAgain:{of:againOf,busy:resending}}} names team={writer?{answer,keep,older:()=>more?cursor.current:null}:undefined} details={!!details}/></ChatSay></PageTalkPlace>
     </div>
    </div><ArriveAtMessage/></CitePlace>
    <div className="composer-area">
     {unread&&<p className="note convo-status" role="alert" data-outcome="unread">{t('teamChatUnread')} <button type="button" className="link-btn" onClick={()=>void sync()}>{t('tryAgain')}</button></p>}
     {writing&&!live.working&&<WorkingLine open agent={agentName} face={agent.id} c={c}/>}
     {writer&&shown.messages.length===0&&!more&&<div className="chat-starters" role="group" aria-label={t('teamChatStartFrom')}>
      {starters.map(([name,words])=><button key={name} type="button" className="chat-starters__btn" onClick={()=>box.current?.fill(t(words,agentName))}>{t(name)}</button>)}
     </div>}
     <TeamShelfPanel company={company} agent={agent.id} agentName={agentName} person={place?.person??null} shelf={live.shelf} setShelf={live.setShelf} writer={writer} resumes={resumes}/>
     {writer
      ?<MessageBox ref={box} key={agent.id} draft={`team-chat:${company}:${agent.id}`} placeholder={t('teamChatWrite',agentName)} attach anyFile links={false} teamAgent={agentName} drawn shortcuts voice={{company,agent:agent.id}} to={agent.id} stop={stopFor} slash={slash} members={members} carry={{company,agent:agent.id}}
       send={(message,sendKey,files,_after,_links,_chats,_said,carries)=>submit(message,sendKey,files,carries)}/>
      :<p className="ro-line" role="note"><ShellIcon name="eye"/><span>{t('viewOnly')}</span></p>}
    </div>
   </div>
  </div>
  {details&&<AgentDetails key={agent.id} panel={panel} agent={detailsAgent} details={details} slug={slug} chat={chatRead} suggest={writer?text=>box.current?.fill(text):undefined}/>}
 </div>;
}
