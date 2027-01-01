'use client';
import type { BoardCarried } from '@/lib/carried-boards.mjs';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { LiveRun } from '@/app/run-activity';
import type { LiveMade } from '@/lib/made-agents.mjs';
import type { LiveBeat } from '@/lib/live-beat.mjs';
import type { LiveMoved } from '@/lib/holding.mjs';
import { caughtUp, viewFolder, withThought } from '@/lib/live-steps.mjs';
import type { LiveChange, LiveDelta, LiveDetail, LiveLine, LiveReacted, LiveRetry, LiveSent, LiveSteer, LiveSumming, LiveThought, LiveView, LiveWait } from '@/lib/live-steps.mjs';
import type { StepDetail } from '@/lib/step-detail.mjs';
import type { LiveAsking, LiveAskingLine, LiveSettled } from '@/lib/conversation-live.mjs';
import type { RunEnd } from '@/lib/run-outcome.mjs';
import { sentImageName, steerKey } from '@/lib/sent-images';
import { isAsked, type ConversationMessage, type MessageFile, type Thought } from '@/lib/conversations';
import { useRouter } from 'next/navigation';
import { invalidateAgentAbouts } from '@/app/agent-abouts';
import type { Refreshed } from '@/app/conversation/engine-page';
import type { Filing } from '@/lib/turn-filing';
import type { LiveShelf } from '@/lib/engine/turns.mjs';
import { shelfChanged, shelfSeenOf } from '@/app/conversation/shelf';
import { doubtReach, onReach } from '@/lib/install-reach';

// The open Run of a Conversation whose messages are the Engine's, as it happens (#876): read from gtmworks's own live
// route (app/api/conversation-live), never from the Engine. Its view is the Run's steps so far and the call it makes
// now, its reply the words written so far. `follow` starts reading it, at once on a page that opened while a Run works
// and after each send; once the Run's end is seen, `ended` reads the session again, which then holds the reply and its
// steps, and only once that read came back are the live view and the sent message let go, so nothing is drawn twice or
// goes missing. A read that is cut short, or a session read that fails, is asked again, more slowly each time, and the
// page says it cannot reach the server until one comes back (#1588).
// What the Run waits on its person for (#878) is on the same read: `asking` is the card while it is open and once it
// settled (answered here or in another tab, or no longer waited on), until the Run's end.
// `at`: when this page first saw it settle, the time a settled request shows.
// `partsBefore` (#3225): how many question parts the followed Turn asked before this card, so the thread knows the session's
// own copy of it by its place (sessionAheadOfLive, below); none once the Turn's count is not known (a recovered question).
export type Asking={card:LiveAsking,settled:LiveSettled|null,at:string|null,partsBefore?:number};
// The words of each part a card asks (#3225): a question's parts, or its one text; a Permission request asks none.
const questionTexts=(card:LiveAsking)=>card.kind==='question'?card.parts?.map(part=>part.text)??[card.text]:[];
// How the last Run followed here ended when it did not finish (#879): failed or stopped, with the cause the Engine named.
// It stays until the next send, and is drawn under the person's message; a reload shows the session's "no reply" instead.
// A stopped one (#878) says whether it had begun its reply (`said`); one the Engine's restart cut says so (`restarted`, #1486).
type Unfinished=Extract<RunEnd,{end:'ended'}>&{outcome:'failed'|'stopped'|'unknown',said?:boolean,run?:string,row?:number,uid?:string,armable?:true,restarted?:true,refused?:true,lost?:true,unfollowed?:true};
// A Turn a provider's rate limit ended, retried at the limit's reset (#1493): the retry's name, when it is sent on this
// page's own clock (the server says how long it waits, so the two clocks need not agree), and the reset it waits for.
// Told by the live read from the Turn's end, and again each time it is read while the retry waits; let go once the retry
// begins, ends or is cancelled.
type Retry={run:string,at:number};
type Line=LiveLine|LiveChange|LiveDelta|LiveDetail|LiveThought|LiveWait|LiveSumming|LiveAskingLine|LiveMade|LiveRetry|LiveSteer|LiveSent|LiveReacted|LiveBeat|LiveShelf|LiveMoved;
const isRetry=(line:object):line is LiveRetry=>'retry' in line&&!('end' in line);
// A view says how long its Turn and its call made now have run (#1549): counted on from here on this page's clock, so the
// page and the server need not agree on the time, and a page opened mid-Turn counts from the Turn's start.
// The same start read again (the same Turn's `began`, the same call) arrives sooner or later: a line's delay only makes
// it read later, so the earliest reading is held, and the count never goes back. Each call's start is held by its name
// (`calls`) for as long as the Turn's start is, so a view that names no call made now (a read opened again) forgets none.
const steady=(held:number|undefined,ran:number|undefined,at:number)=>ran===undefined?undefined:held!==undefined?Math.min(held,at-ran):at-ran;
export const onThisClock=(view:LiveView,before:LiveRun|null,at=Date.now()):LiveRun=>{
 const same=before?.run===view.run&&before.began===view.began?before:null;
 const since=steady(same?.since,view.ran,at);
 const call=view.now?.call;
 const nowSince=steady(call?same?.calls?.[call]:undefined,view.now?.ran,at);
 const calls=call&&nowSince!==undefined?{...same?.calls,[call]:nowSince}:same?.calls;
 // When the last call ended (#5660), which the Agent thinks since: the same end read again is held as a start is. A server from before
 // tells none, and this page then knows the ones it saw.
 const held=same&&!same.now&&same.steps.length===view.steps.length?same.rested:undefined;
 const rested=view.now?undefined:view.idle!==undefined?steady(held,view.idle,at):held??(same&&(same.now||view.steps.length>same.steps.length)?at:undefined);
 return {...view,...(rested!==undefined?{rested}:{}),...(since!==undefined?{since}:{}),...(calls?{calls}:{}),now:view.now&&{...view.now,...(nowSince!==undefined?{since:nowSince}:{})}};
};
// A steer sent into the open Turn (#1499), as the page draws it: waiting for the current Step to end, or landed after the
// first `after` Steps of the view, with the files it carries (#5168). One that becomes the next Turn, or is let go with a stop, leaves the Turn (`steerMoved`), as does one told with another.
export type ShownSteer={id:string,text:string,files?:MessageFile[],carries?:BoardCarried[],state:'waiting'|'landed',after?:number};
// How many Steps a view tells: a read again tells them one by one from the first, and none drawn goes away meanwhile.
const stepsIn=(view:Pick<LiveView,'steps'|'now'>)=>view.steps.length+(view.now?1:0);
export type MovedSteer={id:string,text:string,files?:string[],carries?:BoardCarried[],state:'next'|'dropped'|'refused'};
// A person's message sent from another page of this Conversation (#1589), drawn at once: its words, the names of the
// images staged with it, the Turn it starts, the Engine's row of it once written and its own uid once known (#4477), when it was sent (#5220), and the Outside
// assistant it came through when it came from one (#2135). `id` names the drawn message and is this page's own, negative
// so it never stands for a message the Engine holds.
type ShownSent={id:number,turn:string,text:string,files:string[],row:number|null,uid?:string,at:string,via?:string,carries?:BoardCarried[]};
// A Turn's message as its `sent` line named it.
export type TurnMessage={row:number,uid?:string};
// `runEnded` (#1066): told the moment the live read says a Run this page saw working ended well, for the reply's wait
// (lib/waits). A Run this page started (its person's send, an answer, Try again, or the first message handed over from
// the Agent's empty chat, `mine`) was seen working from the press; one the page found open when it opened only once the
// live read carries a step or a word of it.
// `letGo` (#1101): told each Run's end with the Run's id and the key of the send that started it (#2755), so the messages it carried stop drawing as sent and the Agent
// stops working on them even when the Engine never stored them (a Run that failed before its model call). A Turn whose
// send's answer was lost and that never began (#1940) is told `lost`: its message is drawn as not sent, not as failed.
// `namedRun`: told each Run the live read names, so a message handed from the Agent's empty chat (#876) is kept under it.
// `steerMoved` (#1499): told each steer that becomes the Conversation's next Turn or is let go with a stopped one.
// `filing` (#2755): where each line that carries its send's key (the server puts it on every line of a Turn it relays) is filed by
// that key, with the Steps and the end it tells, so a send's Turn is joined to its message whatever order they arrive in.
// `mineTurn` (#1511): the name of that first message's Turn, which the first read follows by its name, so one that ended
// before the page opened is told by its own end.
export function useEngineRun(company:string,conversation:string,open:boolean,ended:()=>Promise<Refreshed>,runEnded:(run:string|null)=>void,mine=false,letGo:(run:string|null,lost?:boolean,key?:string,stopped?:boolean)=>void=()=>{},namedRun:(run:string)=>void=()=>{},steerMoved:(steer:MovedSteer)=>void=()=>{},mineTurn:string|null=null,limited:string|null=null,filing?:Filing) {
 // The main Agent's tool made an Agent (#885): the server added it to the Company's list and says so (`{made}`), so the
 // page is drawn again and the sidebar and the Agents list show it with no reload.
 const router=useRouter(); const routerRef=useRef(router); useEffect(()=>{ routerRef.current=router; });
 const [view,setView]=useState<LiveRun|null>(null);
 // What each call of the open Turn opens to (#1475), by its `call`, as its `{detail}` lines send it; let go with the view.
 const [details,setDetails]=useState<ReadonlyMap<string,StepDetail>>(()=>new Map());
 const [reply,setReply]=useState('');
 // A socket Turn's thinking as it is written (#1487), a new piece in its place when the model reasons again after a call (#5523), and
 // whether the reply's words are the last thing it wrote: the work before them is over then, until a call or more thinking (#5660).
 const [thoughts,setThoughts]=useState<readonly Thought[]>([]);
 const [writing,setWriting]=useState(false);
 // The Engine's own words while a provider makes the Turn wait (#2520), shown in the working line until the Turn goes on.
 const [wait,setWait]=useState('');
 // The Engine sums up the earlier Conversation before it answers (#5481): the working line says so until the Turn goes on.
 const [summing,setSumming]=useState(false);
 const [working,setWorking]=useState(open);
 const [asking,setAsking]=useState<Asking|null>(null);
 const [sends,setSends]=useState<readonly ShownSent[]>([]);
 const sentCount=useRef(0);
 // The Turns whose message the session has taken: their drawn copy is retired for good, so a read again that plays the
 // line back, or a cut that later drops the row, never draws it again (#1589).
 const retiredSends=useRef(new Set<string>());
 // The person's message each Turn answers, as its `sent` line named it: kept after its send is retired, so the open Turn is
 // known on the session's read by it (`repliedInRead`).
 const [turnMessages,setTurnMessages]=useState<ReadonlyMap<string,TurnMessage>>(()=>new Map());
 const [steers,setSteersState]=useState<readonly ShownSteer[]>([]);
 const steersRef=useRef<readonly ShownSteer[]>([]);
 // The steers this page sent (#1847), and those let go that it neither sent nor drew yet: Stop can let a steer go before
 // the page's own request has its name, so its words are given back once that name comes.
 const sentSteers=useRef(new Set<string>()); const unheldDrops=useRef(new Map<string,string>()); const steersAsked=useRef(0);
 const setSteers=useCallback((next:readonly ShownSteer[]|((now:readonly ShownSteer[])=>readonly ShownSteer[]))=>{ steersRef.current=typeof next==='function'?next(steersRef.current):next; setSteersState(steersRef.current); },[]);
 const heldRef=useRef<Asking|null>(null); useEffect(()=>{ heldRef.current=asking; });
 // The question parts each card of the followed Turn came after, by the card's id (#3225): a read again replays the Turn's
 // cards from its start, so each is counted once.
 const askedParts=useRef<{run:string,before:Map<string,number>,total:number,known:boolean}|null>(null);
 // A limit a day or more away that a page opened after (#2520): the Turn's end said it, and its retry waits for a press.
 const [unfinished,setUnfinished]=useState<Unfinished|null>(()=>limited?{end:'ended',outcome:'failed',cause:'rateLimit',resetsAt:limited,armable:true}:null);
 const [retry,setRetryState]=useState<Retry|null>(null);
 const retryRef=useRef<Retry|null>(null);
 const setRetry=useCallback((next:Retry|null)=>{ retryRef.current=next; setRetryState(next); },[]);
 // The Runs whose live read has begun (#877): a message the Engine queued waits until its own Run is one of them.
 const [begun,setBegun]=useState<ReadonlySet<string>>(()=>new Set());
 // Whether a live read is on, the one looking for the next Run included: none on, the row holds no Run that works.
 const [following,setFollowing]=useState(open);
 // Whether the page cannot reach gtmworks's server (#1588): the page is cut off (lib/install-reach.ts), or the live read did not
 // come back. It stays until a live read comes back, which is the first word that the page can reach the server again.
 const [noConnection,setNoConnection]=useState(false);
 const reading=useRef<AbortController|null>(null);
 // The words and thinking drawn so far, and the Turn they are of: a read again of that Turn plays it from its start, and they
 // stay until it has caught up; one that follows another Turn lets them go (#4789). Kept across the reads `online` asks anew.
 const drawn=useRef<{run:string|null,said:string,thought:string,steps?:true}>({run:null,said:'',thought:''});
 // A limit the poll told while a live read runs waits for that read's end (#2669 review): the poll never replaces an open
 // Turn's state, and the read's end, a Turn's or none, then offers the limit the poll last told, after its own outcome.
 const pendingLimit=useRef<{at:number|null,was:number|null}|null>(null);
 const applyLimit=useCallback((at:number|null,was:number|null)=>{
  if(at!==null) { const resetsAt=new Date(at).toISOString(); setUnfinished(now=>now?.armable&&now.resetsAt===resetsAt?now:{end:'ended',outcome:'failed',cause:'rateLimit',resetsAt,armable:true}); }
  else if(was!==null) { const gone=new Date(was).toISOString(); setUnfinished(now=>now?.armable&&now.resetsAt===gone?null:now); }
 },[]);
 const endedRef=useRef(ended); useEffect(()=>{ endedRef.current=ended; });
 const runEndedRef=useRef(runEnded); useEffect(()=>{ runEndedRef.current=runEnded; });
 const letGoRef=useRef(letGo); useEffect(()=>{ letGoRef.current=letGo; });
 const namedRunRef=useRef(namedRun); useEffect(()=>{ namedRunRef.current=namedRun; });
 const steerMovedRef=useRef(steerMoved); useEffect(()=>{ steerMovedRef.current=steerMoved; });
 const mineRef=useRef(mine);
 const mineTurnRef=useRef(mineTurn);
 // A message sent while a Run is followed starts its own Run, which the row holds after it: once a Run ends the next one
 // the row holds is followed, in the order they were started, until the row holds none.
 // `poll`: asked by the sidebar's poll alone, which may name a Turn that ended meanwhile (#4665).
 const again=useRef<'send'|'poll'|null>(null);
 // The waits a read is between tries in (#1588), all of them: an `online` event ends each, so a background catch-up's
 // wait never hides the live read's own wake.
 const wake=useRef<Set<()=>void>>(new Set());
 // The read in flight now, and how it was asked for, so `online` asks it again rather than wait on a dead connection.
 const followingNow=useRef<[boolean,boolean,string|null]>([false,false,null]);
 // A card settles once: the first word on it (this page's press, or the live read's) stays.
 const settle=useCallback((settled:LiveSettled)=>setAsking(now=>now?.card.id===settled.id&&!now.settled?{...now,settled,at:new Date().toISOString()}:now),[]);
 // `next`: the read that looks for the next Run once one ended, which shows the Agent working only once it finds one.
 // `opened`: the read the page starts when it opens on a Run it did not start.
 // `turn`: the Turn a send of this page started, by its name (#1511): the read is told its end even when it already ended.
 const follow=useCallback((next=false,opened=false,turn:string|null=null)=>{
  if(turn) mineTurnRef.current=turn;
  // A send of this page sets the Agent working at once, also while a read is still out (the one looking for the next Turn
  // after the last one's end): until that read finds the new Turn, a read of the session holding the sent message (which
  // then no longer stands for its send) must not draw the Agent as done, or a live voice call is told the Agent is done
  // while its own Turn runs (#3741).
  // What a page or the sidebar's poll found open may have ended meanwhile (`opened`, #4665): the line that says why the last
  // Turn has no reply stays until the read finds a Turn.
  if(reading.current) { again.current=opened&&again.current!=='send'?'poll':'send'; if(!next) { setWorking(true); if(!opened) setUnfinished(null); } return; }
  followingNow.current=[next,opened,turn];
  const stopped=new AbortController(); reading.current=stopped;
  setFollowing(true);
  if(!next||again.current) { setWorking(true); if(!opened) setUnfinished(null); }
  // Whether this page saw the Run working: it started it, or the read carried a step or a word of its reply (the empty
  // view every read opens with is neither), across the reads a cut-short one repeats.
  let seen=!next&&!opened;
  // The Run the read follows, as its view lines name it, and the Run a terminal line names when no view came first.
  let readRun:string|null=null; let endRun:string|null=null; let dropped:string[]=[]; let unsent:string[]=[];
  // The key of the send that started the Turn each line names, as the line carries it (#2755).
  let readKey:string|undefined; let endKey:string|undefined;
  // The wait before a read is asked again, ended by `online` rather than waited out.
  const rest=(ms:number)=>new Promise<void>(resolve=>{
   const done=()=>{ clearTimeout(timer); wake.current.delete(done); resolve(); };
   const timer=setTimeout(done,ms); wake.current.add(done);
  });
  // The sends the Engine lost, once the read that says so is drawn: no row of one makes it not sent.
  const letLost=async(turns:readonly string[])=>{ await rest(0); for(const each of turns) letGoRef.current(each,true); };
  // The transcript read, asked again a few times in the background when it may answer later.
  const catchUp=async(lostRuns:readonly string[])=>{
   for(let tries=0;;tries++) {
    const outcome=stopped.signal.aborted?'stop':await endedRef.current();
    // A read that landed is the one that decides a lost send: it holds the message if the Engine stored it, and the
    // drawn one goes then; no row of it makes it not sent. A read that failed offers nothing (CodeRabbit on #2033).
    if(lostRuns.length&&outcome==='read') await letLost(lostRuns);
    if(stopped.signal.aborted||outcome!=='again'||tries>=3) return;
    await rest(Math.min(1000*2**tries,15000));
   }
  };
  // What was drawn inside a Turn's live bubble goes with that Turn, at its end or once another is followed.
  const letDrawnGo=()=>{ drawn.current={run:null,said:'',thought:''}; setDetails(new Map()); setReply(''); setThoughts([]); setWriting(false); setAsking(null); setSteers([]); };
  const read=async(failures:number):Promise<void>=>{
   let end:string|null=null; let said=''; let thoughtSaid=''; let thought:Thought[]=[]; let told:Unfinished|null=null;
   // Each change goes into the view this read has told so far (#5542), never the one drawn, which an earlier read told.
   const fold=viewFolder();
   // Another process of gtmworks's server holds the Turn from here on (#4494): it is read there at once.
   let moved=false;
   // The asked Turn whose own end this read told, its name let go (#1944).
   let toldOwn:string|null=null;
   try {
    // The Turn this page sent is asked for by its name until a read answers.
    // Kept until this read's end line comes: a read cut before it asks for the same Turn again.
    const asked=mineTurnRef.current;
    const shelf=shelfSeenOf(conversation);
    const response=await fetch(`/api/conversation-live?company=${encodeURIComponent(company)}&conversation=${encodeURIComponent(conversation)}${asked?`&turn=${encodeURIComponent(asked)}`:''}${shelf!==undefined?`&shelf=${shelf}`:''}`,{cache:'no-store',signal:stopped.signal});
    // The server answered: whatever it says, the page's connection is back.
    setNoConnection(false);
    // Signed out, no longer allowed, or the Conversation or its Agent gone: no later read can answer, so the read ends.
    if(response.status===401||response.status===403||response.status===404) { await response.arrayBuffer().catch(()=>{}); end='none'; }
    else {
     if(!response.ok||!response.body) throw new Error('unread');
     const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
     let buffer='';
     for(;;) {
      const {done,value}=await reader.read();
      if(done) break;
      buffer+=value;
      for(let at=buffer.indexOf('\n');at>=0;at=buffer.indexOf('\n')) {
       const rawLine=JSON.parse(buffer.slice(0,at)) as Line; buffer=buffer.slice(at+1);
       const line=fold(rawLine); if(!line) continue;
       // The stream's beat (#2512) only keeps the gateway from cutting a read while the Turn is silent: nothing is drawn for it.
       if('beat' in line) continue;
       if('moved' in line) { moved=true; continue; }
       // The shelf above the box changed during the Turn (#3028): it reads the shelf again.
       if('shelf' in line) { shelfChanged(conversation); continue; }
       const kept=(rawLine as {key?:unknown}).key; const key=typeof kept==='string'?kept:undefined;
       // The retry of a Turn a rate limit ended waits for the limit's reset: nothing works on it yet.
       if(isRetry(line)) { setRetry({run:line.retry.run,at:Date.now()+line.retry.in}); setWorking(false); }
       else if('end' in line) {
        end=line.end; const named=(line as {run?:unknown}).run; endRun=typeof named==='string'?named:null; endKey=key;
        // Only the asked Turn's own end, or a read that found none open, lets its name go: the end of a Turn it was queued
        // behind leaves the next read asking for it, so its own end, failure cause and all, still reaches the page.
        if(asked&&mineTurnRef.current===asked&&(endRun===asked||end==='none')) { mineTurnRef.current=null; if(endRun===asked) toldOwn=asked; }
        // A Turn a rate limit ended names the retry scheduled at its reset; a retry's own end (cancelled, or once it ran)
        // lets it go.
        const scheduled=(line as {retry?:{run:string,in:number}}).retry;
        if(scheduled) setRetry({run:scheduled.run,at:Date.now()+scheduled.in});
        else if(endRun&&retryRef.current?.run===endRun) setRetry(null);
        // Messages queued behind this Turn that the Engine let go with it: their sends end with it.
        const ids=(list:unknown)=>Array.isArray(list)?list.filter((each):each is string=>typeof each==='string'):[];
        dropped=ids((line as {dropped?:unknown}).dropped); unsent=ids((line as {unsent?:unknown}).unsent);
        // A message seen sent whose Turn just ended: one the Engine wrote stays until the session's read draws it, with
        // the row it names; one it never wrote goes, as the sender's page lets its own go (#1101, #1589). One queued
        // behind a Turn the Engine let go with it goes too.
        const {row:written,uid:writtenUid}=line as {row?:unknown,uid?:unknown};
        setSends(now=>now.flatMap(send=>{
         if(dropped.includes(send.turn)) return [];
         if(send.turn!==endRun||send.row!==null) return [send];
         return typeof written==='number'?[{...send,row:written,...(typeof writtenUid==='string'?{uid:writtenUid}:{})}]:[];
        }));
        told='outcome' in line&&line.outcome?line as Unfinished:null;
        if(endRun&&end==='ended') filing?.frame(key,{kind:'end',turn:endRun,...(told?.outcome?{outcome:told.outcome}:{}),...(told?.lost?{lost:true}:{}),...(typeof written==='number'?{row:written}:{})});
        // The Turn's time stops at its end, while its reply is read, and the wait the Engine told goes with it (#2669): the
        // session's read after the end may take a while, and nothing waits any more.
        if(end==='ended') { const at=Date.now(); setView(now=>now&&now.until===undefined?{...now,until:at}:now); setWait(''); setSumming(false); }
        // The reply's wait starts as the end line is read, not when the stream closes after it. A Run that failed or
        // was stopped has no reply to wait for: only one that ended well is timed.
        if(end==='ended'&&seen&&!told) runEndedRef.current(readRun);
       }
       // The Engine's wait line (#2520): it says what the Turn waits on until the next word, call or thought, or its end.
       else if('wait' in line) { setWait(line.wait); if(line.wait) { seen=true; setWorking(true); } }
       else if('summing' in line) { setSumming(line.summing); if(line.summing) { seen=true; setWorking(true); } }
       else if('detail' in line) { const {call,...detail}=line.detail; setDetails(now=>new Map(now).set(call,detail)); }
       else if('thought' in line) { thoughtSaid+=line.thought; thought=withThought(thought,line); seen=true; if(caughtUp(thoughtSaid,drawn.current.thought)) { drawn.current.thought=thoughtSaid; setThoughts(thought); } if(!line.over) setWriting(false); setWait(''); setSumming(false); setWorking(true); }
       else if('delta' in line) { said+=line.delta; seen=true; if(caughtUp(said,drawn.current.said)) { drawn.current.said=said; setReply(said); } setWriting(!line.over); setWait(''); setSumming(false); setWorking(true); }
       // A message another page of the Conversation sent (#1589), drawn at once: a read again that plays it back draws it
       // once, under the id it was drawn by first.
       else if('sent' in line) {
        const {turn,text,files,carries,row,uid,via,joined,ago=0}=line.sent;
        // It waited with another message and began with it (#5168): it waits no more, and the session's one row holds both.
        if(joined) { setBegun(current=>current.has(turn)?current:new Set([...current,turn])); void endedRef.current(); }
        if(typeof row==='number') setTurnMessages(now=>{ const held=now.get(turn); return held?.row===row&&held.uid===uid?now:new Map([...now,[turn,{row,...(uid?{uid}:{})}]]); });
        if(!retiredSends.current.has(turn)) setSends(now=>{
         const held=now.find(each=>each.turn===turn);
         return [...now.filter(each=>each.turn!==turn),{id:held?.id??-(++sentCount.current),turn,text,files:files??[],row:row??held?.row??null,...(uid??held?.uid?{uid:uid??held?.uid}:{}),at:held?.at??new Date(Date.now()-ago).toISOString(),...(via?{via}:{}),...(carries?{carries}:{})}];
        });
       }
       else if('asking' in line) {
        const card=line.asking;
        // A new question replaces the card the Run asked before (#1328): the session then holds that one with its answer,
        // and is read again, so it stays in the thread where it was asked.
        if(heldRef.current&&heldRef.current.card.id!==card.id) void endedRef.current();
        if(askedParts.current?.run!==card.run) askedParts.current={run:card.run,before:new Map(),total:0,known:true};
        const parts=askedParts.current;
        // A question recovered from the Engine's playback may follow questions this read was never told: from it on, the
        // Turn's count is not known, and no card is matched to the session's copies by its place.
        if(card.kind==='question'&&card.recovered) parts.known=false;
        if(!parts.before.has(card.id)) { parts.before.set(card.id,parts.total); parts.total+=questionTexts(card).length; }
        const partsBefore=parts.known?parts.before.get(card.id):undefined;
        setAsking(now=>now?.card.id===card.id?(now.settled?now:{...now,card}):{card,settled:null,at:null,partsBefore});
       }
       else if('settled' in line) settle(line.settled);
       // The Agent reacted to a message (#4567): it is drawn from the session, whose read holds it on the message's row.
       else if('reacted' in line) void endedRef.current();
       else if('made' in line) { invalidateAgentAbouts(); routerRef.current.refresh(); }
       // A steer keeps its place among the others as a read again tells it once more; one that moved on leaves the Turn.
       else if('steer' in line) {
        const {id,text,files,carries,state,after}=line.steer;
        // A read again tells each steer once more: a `waiting` line leaves a steer that landed as it is.
        if(state==='waiting'||state==='landed') { const shown:ShownSteer={id,text,...(files?{files:files.map((name,at)=>({id:at,name,own:sentImageName(steerKey(id),at)}))}:{}),...(carries?{carries}:{}),state,...(after!==undefined?{after}:{})}; setSteers(now=>now.some(each=>each.id===id)?now.map(each=>each.id===id&&!(state==='waiting'&&each.state==='landed')?shown:each):[...now,shown]); }
        // A steer let go goes back to the box only on a page that held it: a read that opens after its Turn ended is told
        // too (#1837), and a page that never drew it has nothing to give back.
        else { const held=steersRef.current.some(each=>each.id===id)||sentSteers.current.has(id); if(state==='dropped'&&!held&&steersAsked.current>0) unheldDrops.current.set(id,text); setSteers(now=>now.filter(each=>each.id!==id)); if(state!=='merged'&&(state!=='dropped'||held)) steerMovedRef.current({id,text,...(files?{files}:{}),...(carries?{carries}:{}),state}); }
       }
       else {
        // A view says the Turn goes on: a wait the Engine told earlier, of a Turn that ended since a read was cut, is over (#2520).
        setWait(''); setSumming(false);
        // Another Turn than the one drawn (#4789): that one ended and no read told its end, so what it drew goes here, and the
        // session, which holds its reply, is read.
        if(drawn.current.run!==null&&drawn.current.run!==line.run) { said=''; thoughtSaid=''; thought=[]; letDrawnGo(); void catchUp([]); }
        drawn.current.run=line.run;
        readRun=line.run; readKey=key; filing?.frame(key,{kind:'steps',turn:line.run,steps:line.steps.length+(line.now?1:0)}); namedRunRef.current(line.run); if(line.steps.length||line.now) { seen=true; drawn.current.steps=true; setWriting(false); } setView(before=>before&&before.run===line.run&&stepsIn(line)<stepsIn(before)?before:onThisClock(line,before)); setWorking(true); setBegun(current=>current.has(line.run)?current:new Set([...current,line.run]));
        // The retry began: the Turn it retries no longer says it did not finish. Another Turn open is the server's word
        // that no retry waits (a send let it go, and its end was not read here).
        const waited=retryRef.current;
        if(waited) setRetry(null);
        if(opened||waited?.run===line.run) setUnfinished(null);
       }
      }
     }
    }
   } catch { if(stopped.signal.aborted) return; end='unreachable'; doubtReach(); }
   if(stopped.signal.aborted) return;
   if(end==='ended'||end==='gone'||end==='none') {
    // No Turn open at all: no retry waits either.
    if(end==='none') setRetry(null);
    // The end and its message are the person's at once, whatever the session read does: a read that cannot answer must
    // not keep the Agent thinking (#1101).
    const settleEnd=():string|null=>{
     reading.current=null; letDrawnGo(); setView(null); setWait(''); setSumming(false);
     // The message this Run carried is the person's from here, kept or stored: the Agent is not working on it (#1101).
     const bare=told?.run??endRun??readRun;
     if(bare) namedRunRef.current(bare);
     // A steer's Turn the Engine refused after it was carried on never began (#1847): the message drawn for it goes, and
     // no failure is shown; the words are in the box of the page that sent it, as the refusal is that steer's answer.
     if(bare&&told?.refused) steerMovedRef.current({id:bare,text:'',state:'refused'});
     // A lost send is not drawn as not sent yet (#1940): the read after this end decides. It is the person's, ended, and
     // offers no "Send again" until a successful read finds no row of its words (`catchUp`).
     letGoRef.current(bare,undefined,endKey??readKey);
     // The last word says that a Stop let it go, rather than a restart.
     for(const each of dropped) letGoRef.current(each,false,undefined,told?.outcome==='stopped'&&!unsent.includes(each));
     // A Run that did not finish says so; one that ended well, or one the Engine no longer knows, says nothing more.
     // A lost one's message says it was not sent (#1940).
     if(end==='ended'||end==='gone') setUnfinished(told?.refused||told?.lost?null:told?.outcome==='stopped'?{...told,said:!!said.trim()}:told);
     // A limit the poll told while this read was open is newer than the Turn's end, and the poll does not tell it again
     // while it holds: it is drawn after the end, over a failure of the Turn's own, as Retry is what the person can do now.
     const pending=pendingLimit.current; pendingLimit.current=null;
     if(pending) applyLimit(pending.at,pending.was);
     return bare;
    };
    if(told) {
     // A failed or stopped Run shows its line now; its transcript catches up without holding the next Run.
     const bare=settleEnd(); setWorking(false);
     void catchUp([...(told.lost===true&&bare?[bare]:[]),...unsent]);
     // A follow asked while this read told the asked Turn's own failed or stopped end (#1944) lets that end's line go, as
     // any new follow does: unless a newer send named its own Turn meanwhile, that read asks for the told Turn by its name
     // again, and is told its end again, so the line that says why stays.
     if(again.current&&toldOwn&&mineTurnRef.current===null) mineTurnRef.current=toldOwn;
     if(end!=='none'||again.current) { const asked=again.current; again.current=null; if(!asked) setWorking(false); follow(!asked,asked==='poll'); }
     else { again.current=null; setFollowing(false); }
     return;
    }
    // The live words stay until a read of the session holds the reply: a read that may answer later is asked again, one
    // that never will lets them go.
    let outcome=await endedRef.current();
    for(let tries=0;outcome==='again';tries++) {
     // The Turn is over and nothing of it is drawn: a read that cannot answer must not keep the Agent thinking (#1101, #5302).
     if(stopped.signal.aborted) return;
     if(!seen&&!again.current&&!drawn.current.said&&!drawn.current.thought&&!drawn.current.steps) setWorking(false);
     await rest(Math.min(1000*2**tries,15000));
     if(stopped.signal.aborted) return;
     outcome=await endedRef.current();
    }
    if(stopped.signal.aborted) return;
    settleEnd();
    // A message the Engine lost while this Turn ran (#5897) is not sent, as the session's read, drawn by then, says.
    if(outcome==='read'&&unsent.length) void letLost(unsent);
    // The next Run the row holds, if any: after one that ended, or after a send made meanwhile.
    if(outcome==='read'&&(end!=='none'||again.current)) { const asked=again.current; again.current=null; if(!asked) setWorking(false); follow(!asked,asked==='poll'); } else { again.current=null; setWorking(false); setFollowing(false); }
    return;
   }
   if(moved) { await read(0); return; }
   // A read cut short replays the Run's events from its start, so the words are drawn again from the first, and the
   // card it waits on, if any, again from the Run's record. The page says it cannot reach the server until one comes back.
   setNoConnection(true);
   await rest(Math.min(1000*2**failures,15000));
   if(!stopped.signal.aborted) await read(end==='unreachable'?failures+1:0);
  };
  void read(0);
 },[company,conversation,settle,setRetry,setSteers,filing,applyLimit]);
 // The page's own word on the install (#1588, lib/install-reach.ts): a lost one says so in place of "Thinking", and one that is back asks the read
 // again at once, whether it was between tries or still waiting on the old connection, rather than wait it out.
 useEffect(()=>{
  const down=()=>setNoConnection(true);
  const up=()=>{
   for(const each of [...wake.current]) each();
   const stopped=reading.current;
   // No read on to bring the word itself: the page's own is the only one.
   if(!stopped) { setNoConnection(false); return; }
   // The read still waiting on the old connection is let go, and the same read is asked again now: its late end is
   // ignored, so it cannot overwrite the read that replaces it.
   reading.current=null; stopped.abort(); again.current=null;
   follow(...followingNow.current);
  };
  return onReach(up,down);
 },[follow]);
 // A read in progress stops only when the page goes or follows another Conversation (#1077). The page can be drawn again
 // with no open Run while the read after a Run's end still waits for the reply: an Agent was made, and the live route
 // had already let the row go. That read is what lets the live turn go, so it goes on.
 useEffect(()=>()=>{ reading.current?.abort(); reading.current=null; },[follow]);
 // The first message handed from the Agent's empty chat (`mine`) is this page's own Turn, followed even when it ended
 // before the page opened (#1511): the live read then says so, and what the Turn did that gtmworks keeps (an Agent the
 // main Agent made, told by a `{made}` line) is kept as that read ends, as it is for a Turn the page saw end.
 useEffect(()=>{ if(open||mineRef.current) follow(false,!mineRef.current); },[open,follow]);
 // The person's messages a read of the session holds: a message another page sent is the session's from then on, and its
 // drawn copy is retired for good (#1589), so a later cut that takes its row back draws nothing. A row a read no longer
 // holds, of a Turn that is not the one open, was cut; a Turn whose row never reached this page is known by its words.
 // `holds`: whether the read holds a message, by its uid, or its row where no uid is known (lib/conversation-same-message.mjs).
 const retireSends=useCallback(({holds,read,open,words,begun}:{holds:(send:ShownSent)=>boolean,read:boolean,open:string|null,words:readonly string[],begun:ReadonlySet<string>})=>{
  const held=(send:ShownSent)=>send.row!==null?holds(send)||read&&send.turn!==open:begun.has(send.turn)&&words.includes(send.text);
  setSends(now=>{
   const gone=now.filter(held);
   if(!gone.length) return now;
   for(const send of gone) retiredSends.current.add(send.turn);
   return now.filter(send=>!held(send));
  });
 },[]);
 // The limit a day or more away that this Conversation holds for a press (#2669), as the sidebar's poll reads it while
 // no Turn is followed here: another tab's Turn may have ended on it. A limit held now is offered as a page opened after
 // it offers it (`limited`); the limit gone (armed, or replaced by a new message, here or elsewhere) takes back an offer
 // of that reset. A page that follows a Turn learns its end from the live read instead.
 const heldLimit=useCallback((at:number|null,was:number|null)=>{
  if(reading.current) { pendingLimit.current={at,was:pendingLimit.current?pendingLimit.current.was:was}; return; }
  applyLimit(at,was);
 },[applyLimit]);
 // A steer this page sends (#1847): a steer let go while its answer is on the way is kept until that answer names it, and
 // only then (`steerAsking`). Answered, its words come back when it was let go before the answer came; none is kept once
 // no answer is awaited, so a page that sent nothing keeps nothing.
 const steerAsking=useCallback(()=>{ steersAsked.current+=1; },[]);
 const steerSent=useCallback((id:string|null)=>{
  steersAsked.current=Math.max(0,steersAsked.current-1);
  // Drawn again: its images are this tab's own copies from here on.
  if(id) { sentSteers.current.add(id); setSteers(now=>[...now]); }
  const text=id?unheldDrops.current.get(id)??null:null;
  if(id) unheldDrops.current.delete(id);
  if(!steersAsked.current) unheldDrops.current.clear();
  return text;
 },[setSteers]);
 return {view,details,reply,thoughts,writing,wait,summing,working,turnMessages,unfinished,follow,begun,following,noConnection,asking,settle,retry,steers,sends,retireSends,steerAsking,steerSent,heldLimit};
}
// The limit a day or more away the Conversation holds for a press (#2669), as the sidebar's poll reads it (`limit`: none
// for null, undefined while the poll does not list this Conversation): a change is told to the live read (`heldLimit`), so
// a tab left idle while another tab's Turn ended on a far limit offers Retry, and takes the offer back once that limit goes.
export function useLimitElsewhere(limit:number|null|undefined,heldLimit:(at:number|null,was:number|null)=>void) {
 const seen=useRef<number|null|undefined>(undefined);
 useEffect(()=>{
  const before=seen.current; seen.current=limit;
  if(limit===undefined||limit===before) return;
  heldLimit(limit,before??null);
 },[limit,heldLimit]);
}

// The open Turn's reply the session's read already holds (#3028): the Engine stores a reply as its Turn ends, and its
// events can reach the page after a read of the session drew it. The reply on the person's row (`row`, the open Turn's) is
// then the Turn's end on the page too, and its live turn is not drawn beside it. Only a whole reply counts: a question the
// Turn waits on, a part before a steer and a Turn stopped or cut short are told by the live read itself.
export function repliedInRead(messages:readonly ConversationMessage[],row:number|null):boolean {
 if(row===null) return false;
 const at=messages.findIndex(message=>message.author==='person'&&message.row===row);
 const turn=messages[at]?.turn;
 return !!messages[at]?.silent||turn!==undefined&&messages.slice(at+1).some(message=>message.author==='agent'&&message.turn===turn&&!isAsked(message)&&!message.steered&&!message.stopped&&!message.cut);
}

// The live question card the session's read is ahead of (#3225): the Engine stopped waiting on it, or took its answer, and
// wrote that to the session before the socket's settle reached the page, so the read's copy of it is settled while the live
// card is still open. The copy is known by its place, not its words: `partsBefore` is how many question parts the followed Turn
// asked before this card (the live read's `asking` lines, counted above), so the session's questions after the person's last message (a steer aside) hold the card's own
// copies from there; one that holds fewer has not read this card yet, and its settled copies are earlier questions, which may
// be in the same words. While the read is ahead, the thread draws its settled copies and not the live card, so the question
// is one card, never two. `row`, the Engine's row of the followed Turn's message when known: a read whose last person message is
// another, an earlier Turn's read not yet caught up, holds none of this card's copies.
export function sessionAheadOfLive(messages:ConversationMessage[],asking:Asking|null,row:number|null=null):boolean {
 const texts=asking?questionTexts(asking.card):[];
 if(!asking||asking.settled||asking.partsBefore===undefined||!texts.length) return false;
 const before=asking.partsBefore;
 // A steer is the person's words inside the Turn, not the message that began it.
 const lastPerson=messages.findLastIndex(message=>message.author==='person'&&!message.steer);
 if(row!==null&&messages[lastPerson]?.row!==row) return false;
 const asked=messages.slice(lastPerson+1).flatMap(message=>{ const card=isAsked(message)&&message.cards?.[0]?.kind==='reply'?message.cards[0].card:null; return card?.kind==='question'?[card]:[]; });
 const copies=asked.slice(before,before+texts.length);
 return copies.length===texts.length&&copies.every((card,at)=>card.question===texts[at]&&card.state!=='open');
}
