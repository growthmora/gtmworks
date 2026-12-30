'use client';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import { ownDirection } from '@/lib/bidi';
import { commentLimit } from '@/lib/card-comment-limit.mjs';
import { useKeptText } from './kept-text';
import { useFitBox } from '@/lib/fit-box';
import type { CompanyCard } from '@/lib/company-card.mjs';
import type { BoardAnswer } from './card-window';
import { CardDescription } from './card-description';
import { readDraft } from '@/lib/unsent-draft';
import { nextMoment } from './card-window-edit';
import { usePersonName } from './person-face';
import { boardChoice, boardQuery } from './board-read';
import { toast } from './toast';
import { CauseFix, causeKey } from './run-cause';
import { useI18n } from '@/lib/i18n-client';
import './card-talk.css';

// Talking to the work on a Card (spec #831, #838; design-reference-card: cwCalloutHTML, cwComposerHTML, cwSideHTML's
// stop and start, sendNote, cwAnswer): the comment field under the tabs, the callout at the top of a Card stopped on a
// question with its answer box, or stopped after two failures with Continue, and Stop and Start at the end of the
// Assignee row. Each is one request to gtmworks (app/api/board/card/comments, app/api/board/card/run), which writes the
// person's name on the Engine and asks it to go on; the window then reads the Card again and the board takes the
// answer's read. A refusal leaves what was typed and says why in one line.
// What is typed is kept in the person's browser for that Card and that box (#1746, app/kept-text.ts), so a reload, Back
// or Forward brings it back; sending clears it.

type Say=(key:string,...values:unknown[])=>string;
type Done=(answer:BoardAnswer)=>void;

type Sent={ok:boolean,status:number,body:(BoardAnswer&{error?:string,at?:string})|null};
async function post(company:string,board:string,path:string,body:object):Promise<Sent> {
 try {
  const response=await fetch(`${path}?${boardQuery(company,board)}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  return {ok:response.ok,status:response.status,body:await response.json().catch(()=>null)};
 } catch { return {ok:false,status:0,body:null}; }
}
// A refusal that is about the person, not the send (#3403): a Member whose Role was lowered below the route's is refused
// 403 `boardNotAllowed`, and a person removed from the Company 404 `boardNotFound` (app/api/board/guard.ts notAllowed).
// Either says so in place of "Try again", and the box that would write goes, since pressing again cannot succeed. The
// status is matched too: a signed-out tab's 401 `boardNotAllowed` is not a Role change.
const accessRefusal=({status,body}:Sent)=>status===403&&body?.error==='boardNotAllowed'?'cwRoleChanged':status===404&&body?.error==='boardNotFound'?'cwNotMember':null;
const sends=(event:KeyboardEvent<HTMLTextAreaElement>,go:()=>void)=>{
 if(event.key==='Enter'&&!event.shiftKey&&!event.nativeEvent.isComposing) { event.preventDefault(); event.stopPropagation(); go(); }
};

// When the Agent reads a comment (#4908), said in the field's own placeholder: one at work is given it within seconds
// (Hermes's tools/kanban_tools.py inject_new_comments_from_env), one stopped on a question goes on with it, and any other
// reads it as it starts. A Card with no Agent, or a done one, has nobody to say it of.
const hintOf=(card:CompanyCard)=>!card.agent||card.column==='done'?'cwCommentHint':card.column==='running'?'cwCommentLive':card.symbol?.kind==='question'?'cwCommentAnswer':'cwCommentNext';
// Where a restart with a note stopped (app/api/board/card/recover, `at`).
const halfway:Record<string,string>={note:'cwRestartNote',stop:'cwRestartStop',start:'cwRestartStart'};

type Going={card:string,body:string,at:number,after:number,done:number|null};
/** The reader's comments on their way (#5323), for the window to draw after the Card's own. One is let go once a read of the
 * Card holds it: a read asked after it was answered (`done`), or one with a comment of the same words newer than the last
 * comment there was when it was sent (`after`). */
export function useGoing(card:CompanyCard|null,readAt:number,person:string) {
 const [going,setGoing]=useState<Going[]>([]); const name=usePersonName(person);
 const due=going.filter(one=>card?.id===one.card&&!(one.done!==null&&readAt>one.done)&&!card.comments.some(comment=>comment.id>one.after&&comment.body.trim()===one.body));
 return {
  drawn:due.map((one,index):CompanyCard['comments'][number]=>({id:-1-index,author:{person:name},body:one.body,at:one.at})),
  /** Sent, or refused with all that waited after it (`null`). */
  send:(body:string|null)=>setGoing(list=>!card?list:body===null?list.filter(one=>one.done!==null||one.card!==card.id)
   :[...list,{card:card.id,body,at:Date.now()/1000,after:Math.max(0,...card.comments.map(comment=>comment.id)),done:null}]),
  /** The first of them was answered. */
  answered:()=>{ const done=nextMoment(); setGoing(list=>{ const first=list.findIndex(one=>one.done===null&&one.card===card?.id); return list.map((one,index)=>index===first?{...one,done}:one); }); },
 };
}

/** The comment field (cwComposerHTML). On a Card stopped on a question a comment is the answer, and the Agent goes on.
 * Beside Post, a running Card's note can start it again (#4908): the comment, the Engine's reclaim and Ready in one press.
 * A comment leaves the box as it is sent (#5323), and the window draws it, told by `onGoing`: what is typed next is another one,
 * and those sent meanwhile go after it, in order. Refused, the words come back into the box, before any typed since (`null`
 * then takes the drawn ones away). The browser keeps the last words sent until they are answered, as any unsent ones (#1746). */
export function CommentField({company,board=boardChoice(company),card,person,c,onGoing,onDone}:{company:string,board?:string,card:CompanyCard,person:string,c:Say,onGoing?:(body:string|null)=>void,onDone:Done}) {
 // `gone` while the words the browser keeps are on their way: the box is empty. `line` holds the comments not answered yet.
 const [gone,setGone]=useState(false); const line=useRef<string[]>([]);
 const place=`card:${card.id}:comment`; const kept=useKeptText(person,place); const text=gone?'':kept.text;
 const field=useRef<HTMLTextAreaElement>(null); const hint=c(hintOf(card)); useFitBox(field,text,hint);
 const [sending,setSending]=useState(false); const [busy,setBusy]=useState(false); const [said,setSaid]=useState(''); const [shut,setShut]=useState(false);
 // A comment drawn above the box, or a refusal said under it, never pushes it out of sight.
 useEffect(()=>{ if(gone||said) field.current?.closest('.cw-comp')?.scrollIntoView({block:'nearest'}); },[gone,said]);
 async function send() {
  if(!text.trim()||busy) return;
  setGone(true); setSaid(''); onGoing?.(text.trim());
  if(line.current.push(text)>1) return;
  setSending(true);
  // Only the first answers the question the Card is stopped on: once it is answered there is nothing left to answer.
  for(let answer=card.symbol?.kind==='question';line.current.length;answer=false) {
   const sent=await post(company,board,'/api/board/card/comments',{company,card:card.id,body:line.current[0],answer});
   // Typed since: in the box, or, with the window closed by now, what the browser keeps beside the last words sent.
   const held=field.current?'':readDraft(person,place)?.text??''; const since=field.current?.value??(held===line.current.at(-1)?'':held);
   if(sent.ok) {
    line.current.shift();
    if(!line.current.length) { setSending(false); if(!since) { kept.clear(); setGone(false); } }
    onDone(sent.body??{}); continue;
   }
   const back=[...line.current,since].filter(words=>words.trim()); line.current=[];
   if(back.length>1) kept.write(back.join('\n\n'));
   setSending(false); setGone(false); onGoing?.(null);
   const access=accessRefusal(sent);
   const why=c(access??(sent.body?.error==='cardNotAsking'?'cwNotAsking':sent.body?.error==='cardTooLong'?'cwTooLong':'cwCommentFailed'));
   // The window may be closed by now: its words wait in the box, and the page says so.
   if(!field.current) { toast(why,{icon:'x'}); return; }
   if(access) setShut(true);
   setSaid(why);
   if(sent.body?.error==='cardNotAsking') onDone({});
  }
 }
 async function restart() {
  if(!text.trim()||busy) return;
  setBusy(true); setSaid('');
  const sent=await post(company,board,'/api/board/card/recover',{company,card:card.id,action:'restart',note:text});
  setBusy(false);
  if(sent.ok) { kept.clear(); toast(c('cwRestarted')); if(sent.body) onDone(sent.body); return; }
  const access=accessRefusal(sent);
  if(access) { setShut(true); setSaid(c(access)); return; }
  const at=sent.body?.error==='cardRestartHalfway'?sent.body.at:null;
  // Once the note is on the Task the field is empty, so a second press never posts it twice.
  if(at&&at!=='note') kept.clear();
  setSaid(c(at?halfway[at]??'cwActionFailed':sent.body?.error==='cardNotRunning'?'cwNotRunning':sent.body?.error==='cardTooLong'?'cwTooLong':'cwCommentFailed'));
  if(at&&at!=='note'||sent.body?.error==='cardNotRunning') onDone({});
 }
 return <>
  {!shut&&<div className="composer note-composer" data-composer="note">
   <div className="composer__row">
    <label className="sr-only" htmlFor="ta-note">{c('cwWriteComment')}</label>
    <textarea ref={field} className="composer__input" id="ta-note" data-pasted="markdown" rows={1} dir="auto" placeholder={hint} value={text} disabled={busy} maxLength={commentLimit}
     onChange={event=>{ setGone(false); kept.write(event.target.value); }} onKeyDown={event=>sends(event,()=>void send())}/>
    {card.column==='running'&&<button type="button" className="ib ib--sm" aria-label={c('cwRestart')} title={c('cwRestart')} disabled={!text.trim()||busy||sending} onClick={()=>void restart()}><ShellIcon name="regen"/></button>}
    <button type="button" className="composer__send" aria-label={c('cwPost')} title={c('cwPostTip')} disabled={!text.trim()||busy} onClick={()=>void send()}><ShellIcon name="send"/></button>
   </div>
  </div>}
  {said&&<p className="cw-said is-bad" role="alert">{said}</p>}
 </>;
}

/** The callout at the top (cwCalloutHTML): the question with its answer box, or a Card stopped after two failures with
 * Continue. A Viewer reads the question and is offered nothing that writes. Null for any other Card.
 * A Card the provider's usage limit stopped says so (#2984): when the limit resets, when the Engine's error says, and that
 * Continue before then stops the same way. `at` writes a moment in the reader's language. `roleChanged` says the reader's
 * Role was lowered while the window was open (#4468): the line stands where the answer box was.
 * A Card the model provider holds back says why, and that the Engine tries it again by itself (#5382). */
export function CardCallout({company,board=boardChoice(company),card,writer,roleChanged=false,person,c,sym,at,onDone,onLog}:{company:string,board?:string,card:CompanyCard,writer:boolean,roleChanged?:boolean,person:string,c:Say,sym:ReactNode,at:(epoch:number)=>string,onDone:Done,onLog?:()=>void}) {
 const {t}=useI18n(); const kept=useKeptText(person,`card:${card.id}:answer`); const answer=kept.text;
 const [empty,setEmpty]=useState(false); const [busy,setBusy]=useState(false); const [said,setSaid]=useState(''); const [shut,setShut]=useState(false);
 const kind=card.archived?null:card.symbol?.kind;
 const held=card.archived?null:card.held;
 if(!held&&kind!=='question'&&kind!=='failed') return null;
 const face=card.agent?<span className="cw-call__face" title={card.agent.name}><AgentFace agent={card.agent.id} size={28}/></span>:null;
 const head=(body:ReactNode)=><div className="cw-call__head">{sym}{face}<div className="cw-call__body">{body}</div></div>;
 async function act(go:()=>Promise<Sent>,refused:Record<string,string>,failed:string) {
  setBusy(true); setSaid('');
  const sent=await go();
  setBusy(false);
  if(sent.ok) { kept.clear(); if(sent.body) onDone(sent.body); return; }
  const error=sent.body?.error??'';
  // The Role line speaks of commenting: it answers the answer box only, and a refused Continue says it failed.
  const access=kind==='question'?accessRefusal(sent):null;
  if(access) { setShut(true); setSaid(c(access)); return; }
  // A text past the limit is not a stale Card: it says why and keeps the words without asking the window to read again.
  setSaid(c(error==='cardTooLong'?'cwTooLong':refused[error]??failed));
  if(refused[error]) onDone({});
 }
 if(held) return <section className="cw-call" aria-label={t('boardTileHeld')}>
  {head(<p className="cw-call__q" dir="auto">{t(causeKey[held.cause])} {heldUntil(held.resetsAt,c,at)}{c('cwHeldWhy')}<CauseFix cause={held.cause}/></p>)}
 </section>;
 if(kind==='question') {
  const send=()=>{
   if(busy) return;
   if(!answer.trim()) { setEmpty(true); document.getElementById('cw-ans')?.focus(); return; }
   void act(()=>post(company,board,'/api/board/card/comments',{company,card:card.id,body:answer,answer:true}),{cardNotAsking:'cwNotAsking'},'cwAnswerFailed');
  };
  // A Card its Agent made already waiting with no word of what it waits on (#1822) asks nothing: no question line, only
  // the answer box, under "Waiting on you".
  return <section className="cw-call cw-call--wait" aria-label={c(card.question?'cwQuestion':'cwWaitingOnYou')}>
   {head(<>{card.agent&&<p className="cw-call__from">{c('cwQuestionFrom',card.agent.name)}</p>}
    {card.question?<div className="cw-call__q" dir={ownDirection(card.question)}><CardDescription body={card.question} c={c}/></div>:null}</>)}
   {writer&&!shut&&<>
    <div className="cw-ans"><label className="sr-only" htmlFor="cw-ans">{c('cwYourAnswer')}</label>
     <textarea className="set-input set-textarea" id="cw-ans" data-pasted="markdown" rows={2} dir="auto" placeholder={c('cwYourAnswer')} value={answer} disabled={busy} maxLength={commentLimit}
      aria-describedby="cw-ans-err" aria-invalid={empty||undefined} onChange={event=>{ kept.write(event.target.value); if(event.target.value.trim()) setEmpty(false); }}
      onKeyDown={event=>sends(event,send)}/>
     <span className="set-err" id="cw-ans-err" hidden={!empty}>{c('cwAnswerEmpty')}</span></div>
    <div className="cw-call__acts"><button type="button" className="btn btn--primary btn--sm" disabled={busy} onClick={send}>{c('cwSendAnswer')}</button></div>
   </>}
   {(roleChanged||said)&&<p className="cw-said is-bad" role="alert">{roleChanged?c('cwRoleChanged'):said}</p>}
  </section>;
 }
 return <section className="cw-call cw-call--wait" aria-label={c('cwFailedCall')}>
  {head(card.limit?<p className="cw-call__q" dir="auto">{c('cwLimitWhy')} {limitWhen(card.limit.resetsAt,c,at)}<CauseFix cause="limit"/></p>:<p className="cw-call__q" dir="auto">{c('cwFailedWhy')} {t(causeKey[card.cause??'unknown'])}<CauseFix cause={card.cause??'unknown'}/></p>)}
  {(writer||onLog&&card.cause==='unknown')&&<div className="cw-call__acts">{onLog&&card.cause==='unknown'&&<button type="button" className="btn btn--secondary btn--sm" onClick={onLog}>{c('cwOpenLog')}</button>}
   {writer&&<button type="button" className="btn btn--primary btn--sm" disabled={busy}
   onClick={()=>void act(()=>post(company,board,'/api/board/card/run',{company,card:card.id,action:'continue'}),{cardNotStopped:'cwNotStopped'},'cwContinueFailed')}>
   <ShellIcon name="play"/><span>{c('cwContinue')}</span></button>}</div>}
  {said&&<p className="cw-said is-bad" role="alert">{said}</p>}
 </section>;
}

/** When the provider's limit resets, and what Continue does before then. A reset already past says Continue may go on. */
function limitWhen(resetsAt:number|null,c:Say,at:(epoch:number)=>string) {
 if(resetsAt==null) return c('cwLimitNoReset');
 return c(resetsAt*1000>Date.now()?'cwLimitResets':'cwLimitResetDue',at(resetsAt));
}

/** When the provider takes work again, where it said so and it is still to come. */
const heldUntil=(resetsAt:number|null,c:Say,at:(epoch:number)=>string)=>resetsAt!=null&&resetsAt*1000>Date.now()?`${c('cwHeldResets',at(resetsAt))} `:'';

/** Stop for an Agent working the Card, and Start for a Card stopped by a person, at the end of the Assignee row
 * (cwSideHTML's ctl). Null for any other Card. */
export function RunControl({company,board=boardChoice(company),card,c,onDone,onSaid}:{company:string,board?:string,card:CompanyCard,c:Say,onDone:Done,onSaid:(said:string)=>void}) {
 const [busy,setBusy]=useState(false);
 const kind=card.archived||!card.agent?null:card.symbol?.kind;
 if(kind!=='working'&&kind!=='stopped') return null;
 const action=kind==='working'?'stop':'continue';
 async function go() {
  setBusy(true); onSaid('');
  const sent=await post(company,board,'/api/board/card/run',{company,card:card.id,action});
  setBusy(false);
  if(sent.ok) { if(sent.body) onDone(sent.body); return; }
  const error=sent.body?.error;
  onSaid(c(error==='cardNotRunning'?'cwNotRunning':error==='cardNotStopped'?'cwNotStopped':action==='stop'?'cwStopFailed':'cwContinueFailed'));
  if(error==='cardNotRunning'||error==='cardNotStopped') onDone({});
 }
 const name=card.agent?.name??'';
 return <button type="button" className="ib ib--sm cw-run-ctl" disabled={busy} onClick={()=>void go()}
  aria-label={c(action==='stop'?'cwStop':'cwStart',name)} title={c(action==='stop'?'cwStopTip':'cwStartTip')}>
  <ShellIcon name={action==='stop'?'stop':'play'}/></button>;
}
