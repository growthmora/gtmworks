'use client';
import { useEffect, useId, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { ReaderTime, clockOf, useZone } from '@/app/agent-made';
import { counted, locale } from '@/lib/i18n.mjs';
import { dateFormatter } from '@/lib/activity-log.mjs';
import { useConversationText } from '@/app/conversation/text';
import { named } from '@/lib/bidi';
import Link from '@/lib/link';
import type { KanbanNotice, KanbanState } from '@/lib/kanban-notice.mjs';

// A Run its person stopped (#878; design-reference: stopRun's note): it stopped mid-reply, or before it replied, and
// Try again sends the person's message again. Under the transcript while the Run's end is seen live (`status`), and in
// the stopped turn itself once the Engine's session holds it (#1330).
export function StopNote({said,agent,again,status=false}:{said:boolean,agent:string,again?:()=>void,status?:boolean}) {
 const {c,cb}=useConversationText();
 return <p className={`note note--icon${status?' convo-status':''}`} role={status?'status':undefined} data-outcome="stopped"><ShellIcon name="stop" className="note__icon"/><span>{cb(said?'conversationStoppedMidReply':'conversationStoppedBefore',agent)}
  {again&&<> <button type="button" className="link-btn" onClick={again}>{c('conversationTryAgain')}</button></>}</span></p>;
}

// Who stopped a Team chat's Turn (#2082, ADR 0041 item 7), under the Engine's own line for it: the name of the Member, which
// every Member of the chat reads. gtmworks keeps that name and nothing of the chat's words.
export function StoppedByNote({name}:{name:string}) {
 const {t}=useI18n();
 return <p className="note note--icon" data-outcome="stopped-by"><ShellIcon name="stop" className="note__icon"/><span>{named(t,'teamChatStoppedBy',name)}</span></p>;
}

// When a limit resets or its retry is sent (#2520), in the reader's own zone: the time alone when it is less than a day
// away, where a clock time names one moment, the next that reads so, also past the reader's midnight (#2854); else the
// day with it, so a reset three days away is never read as tonight. `at` is the moment the distance is read from: a line
// that stays on screen passes its own ticking clock. A reset already past reads the same way, a day back.
const aDay=24*60*60*1000;
function useMoment(when:Date,at?:number) {
 const zone=useZone();
 const [mounted]=useState(()=>Date.now());
 const day=dateFormatter(locale,{weekday:'long',day:'numeric',month:'short',timeZone:zone}).format(when);
 return {near:Math.abs(when.getTime()-(at??mounted))<aDay,day,time:clockOf(when,zone),zone};
}

// The time now, drawn again every `every` ms while the line is shown (the retry's count each second, the limit's day each
// minute, #2669).
function useClock(every:number) {
 const [now,setNow]=useState(()=>Date.now());
 useEffect(()=>{ const tick=setInterval(()=>setNow(Date.now()),every); return ()=>clearInterval(tick); },[every]);
 return now;
}
// A retry at a rate limit's reset (#1493; Hermes Desktop's "Retrying at HH:mm — in 12m 03s" with Cancel): when it is sent,
// in the reader's own clock, and a count of the time left, drawn again each second. Cancel lets the retry go: the person's
// message stays, to send again.
export function RetryLine({at,agent,cancel}:{at:number,agent:string,cancel?:()=>void}) {
 const {c,cb}=useConversationText();
 const now=useClock(1000);
 const left=Math.max(0,Math.ceil((at-now)/1000)); const minutes=Math.floor(left/60); const seconds=left%60;
 const secondsText=c(...counted('stepsSeconds',seconds)); const minutesText=c(...counted('stepsMinutes',minutes));
 const wait=!minutes?secondsText:seconds?c('stepsMinutesSeconds',minutesText,secondsText):minutesText;
 const when=new Date(at); const moment=useMoment(when,now);
 // A retry a day or more away says the allowance ran out and names the day (#2520): a count of minutes in the thousands says nothing.
 const stamp=(text:string)=><time dateTime={when.toISOString()} data-utc={moment.zone}>{text}</time>;
 return <p className="note note--icon convo-status" role="status" data-outcome="retry-at"><ShellIcon name="clock" className="note__icon"/><span>{moment.near
  ?cb('conversationRetryAt',agent,stamp(moment.time),<span data-left={left}>{wait}</span>)
  :cb('conversationRetryAtLater',agent,stamp(moment.day),stamp(moment.time))}
  {cancel&&<> <button type="button" className="link-btn" onClick={cancel}>{c('conversationRetryCancel')}</button></>}</span></p>;
}
// A Cancel of that retry that failed says the retry was not cancelled and why (#2924); a send's failure would name a
// message and the box, though none was sent. The key is a word of the chats area.
export function retryNotCancelled(failure:string) {
 if(failure==='conversationEngineNotReached'||failure==='conversationHermesFailed') return 'conversationRetryNotCancelledEngine';
 if(failure==='conversationNotAllowed') return 'conversationRetryNotCancelledRole';
 if(failure==='conversationNotFound') return 'conversationRetryNotCancelledGone';
 return 'conversationRetryNotCancelledFailed';
}
// A Turn a rate limit ended that is not retried (#1493): it says so, with the reset the Engine named, and Try again. A
// reset a day or more away says the allowance ran out and names the day (#2520); one a day or more away is retried only when
// the person presses Retry at the reset (`arm`), never on its own.
// The distance is read on the line's own clock, a minute apart, so a line left open across hours (or the reader's
// midnight) reads as one drawn now would (#2669). `kept`: the line of an earlier Turn, read from the session in the thread
// under its message (#3028), which is no alert; a Team chat's line under the sender's own failed message is drawn the same
// and is one (`said`).
export function LimitLine({agent,resets,arm,again,kept=false,said=!kept}:{agent:string,resets?:string,arm?:()=>void,again?:()=>void,kept?:boolean,said?:boolean}) {
 const {c,cb}=useConversationText();
 const now=useClock(60_000);
 const when=resets?new Date(resets):null; const moment=useMoment(when&&!Number.isNaN(when.getTime())?when:new Date(now),now);
 const known=!!when&&!Number.isNaN(when.getTime());
 const stamp=(text:string)=><time dateTime={known?when.toISOString():undefined} data-utc={moment.zone}>{text}</time>;
 return <p className={`note${kept?'':' convo-status'}`} role={said?'alert':undefined} data-outcome="rate-limit">{cb(known&&!moment.near?'conversationRateLimitedOut':'conversationRateLimited',agent)}
  {known&&<> {moment.near?cb('conversationRateLimitResets',stamp(moment.time)):cb('conversationRateLimitResetsOn',stamp(moment.day),stamp(moment.time))}</>}
  {arm&&<> <button type="button" className="link-btn" onClick={arm}>{c('conversationRetryArm')}</button></>}
  {again&&<> <button type="button" className="link-btn" onClick={again}>{c('conversationTryAgain')}</button></>}</p>;
}

// The Engine's compaction summary (#875) is written for the model, not for a person (#2142): the thread draws one folded
// line — the words it kept, and the time — that opens to the summary's own text for whoever wants it. Folded on every
// load; opening it is this view's and is not remembered.
export function SummaryNote({at,text}:{at:string,text:string}) {
 const {c}=useConversationText();
 const [open,setOpen]=useState(false);
 const id=useId();
 const body=text.trim();
 return <div className="sumfold">
  <button type="button" className="note note--icon sumfold__line" aria-expanded={open} aria-controls={id} onClick={()=>setOpen(!open)}>
   <ShellIcon name="spark" className="note__icon"/><span><b>{c('conversationEngineSummary')}</b> <ReaderTime at={at} className="sumfold__time"/></span>
   {!!body&&<ShellIcon name="chevronDown" className="chev sumfold__chev"/>}</button>
  {!!body&&open&&<p className="sumfold__body" id={id} dir="auto">{body}</p>}
 </div>;
}

// The Engine's Kanban notice (#2882, lib/kanban-notice.mjs): one line saying what happened to which Task, its title opening
// the Task on the Kanban board, and that the board told the Agent, whose answer comes under it.
const noticeWords:Record<KanbanState,string>={completed:'conversationKanbanCompleted',gaveUp:'conversationKanbanGaveUp',crashed:'conversationKanbanCrashed',
 timedOut:'conversationKanbanTimedOut',blocked:'conversationKanbanBlocked',review:'conversationKanbanReview',changes:'conversationKanbanChanges',
 triage:'conversationKanbanTriage',changed:'conversationKanbanChanged'};
export function NoticeNote({notice,at,agent,slug}:{notice:KanbanNotice,at:string,agent:string,slug:string}) {
 const {cb}=useConversationText();
 const task=<Link className="link-btn" href={`/c/${slug}/work/kanban?card=${encodeURIComponent(notice.task)}`} dir="auto">{notice.title||notice.task}</Link>;
 return <p className="note note--icon" data-notice={notice.state}><ShellIcon name="board" className="note__icon"/>
  <span>{cb(noticeWords[notice.state],task)} <span className="muted">· {cb('conversationKanbanTold',agent)} <ReaderTime at={at}/></span></span></p>;
}

// A turn cut off before it replied (#1408): it ended with steps and no reply, as when its Engine restarted, and Try again
// sends the person's message again. Its words are a stopped turn's, in its own form. The one this page just saw the
// Engine's restart cut names that as why (`restarted`, #1486).
export function CutNote({agent,restarted=false,again}:{agent:string,restarted?:boolean,again?:()=>void}) {
 const {c,cb}=useConversationText();
 return <p className="note note--icon" data-outcome="cut"><ShellIcon name="alert" className="note__icon"/><span>{cb(restarted?'conversationCutOffRestart':'conversationCutOff',agent)}
  {again&&<> <button type="button" className="link-btn" onClick={again}>{c('conversationTryAgain')}</button></>}</span></p>;
}

// A /bg's task whose end this process can no longer hear (#1757): it may still run, so its Conversation says its end is
// not known, not that it is done; its reply shows once the Engine has stored it and the session is read.
export function BackgroundEndNote() {
 const {c}=useConversationText();
 return <p className="note note--icon convo-status" role="status" data-outcome="background-lost"><ShellIcon name="alert" className="note__icon"/><span>{c('conversationBackgroundEndNotKnown')}</span></p>;
}

// The page cannot reach gtmworks's server while a Turn works (#1588): the line in the working line's place says so, with
// the alert icon and a warning's colour, until the first live read comes back, rather than going on as if it were thinking.
export function NoConnectionLine() {
 const {c}=useConversationText();
 return <p className="note note--icon convo-status" role="status" data-outcome="no-connection"><ShellIcon name="alert" className="note__icon"/><span>{c('conversationNoConnection')}</span></p>;
}
