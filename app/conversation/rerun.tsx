'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { postMessageAnswer } from '@/app/conversation-composer';
import type { ConversationRecord } from '@/lib/conversation-frame';
import type { ConversationMessage } from '@/lib/conversations';
import { editedWords, leadingReferences } from '@/lib/reference-text.mjs';
import { sameMessage } from '@/lib/conversation-same-message.mjs';
import { messageTooLong } from '@/lib/message-length.mjs';
import { citesOf, withCites } from '@/lib/cites.mjs';
import { useI18n } from '@/lib/i18n-client';
import { useFitBox } from '@/lib/fit-box';

// Regenerate and edit (#1504; design-reference-conversation/6-acting-on-a-message.html, "Regenerate" and "Editing a sent
// message"): the Conversation run again from one of the person's messages, the Engine's own way (lib/conversation-rerun.ts).
// Regenerate is under the latest reply only, and Edit under the person's own messages, in their own Conversation on the
// Engine's socket, where the Engine names each message's row. The Engine keeps no earlier version to go back to
// (docs/engine-probes/conversation-socket.md, part 11), so no "‹ 2 of 2 ›" is drawn: what came after the message leaves
// the Conversation, and the editor's line says so.
type Text=(key:string,...values:unknown[])=>string;

/** What a press runs again: the person's message on the Engine's row `row`, known by its `uid` if the Engine writes it on
 * another row while the press is on its way (#4477), with new words for an edit. */
export type Rerunning={row:number,uid?:string,body?:string};
/** The Conversation's acts on a message, as ConversationTurns offers them. */
export type Rerun={regenerate:(asked:ConversationMessage)=>void,edit:(asked:ConversationMessage,words:string)=>Promise<boolean>};
/** Typed /retry (#1509): Regenerate on the person's last message, as its button runs it; true once the Engine took it. */
export type Retry=(asked:ConversationMessage)=>Promise<boolean>;

// The record drawn while a rerun is on its way: the messages after the one run again are gone from the Conversation, and
// an edited one shows its new words, until a read of the session holds the new row.
export function drawnRerun(record:ConversationRecord,rerunning:Rerunning|null):ConversationRecord {
 if(!rerunning) return record;
 const at=record.messages.findIndex(message=>message.author==='person'&&sameMessage(message,rerunning));
 if(at<0) return record;
 const kept=record.messages.slice(0,at+1);
 if(rerunning.body!==undefined) kept[at]={...kept[at],body:rerunning.body};
 return {...record,messages:kept};
}

/**
 * The page's regenerate and edit: each press posts the person's message by its row, with its own send key (a press asked
 * again after its answer was lost runs once), draws the Conversation cut there at once, and follows the Turn the Engine
 * starts; the cut stays drawn until a read of the session no longer holds that row. A refusal draws the Conversation as
 * it was and says why (`failed`); an edit keeps its words in the editor. Once the Engine took it, the messages this tab
 * sent and still draws on their own (`cut`) are let go: the cut took any after the message, and a read holds the rest.
 */
export function useRerun({company,conversation,messages,follow,refresh,failed,cut}:{company:string,conversation:string,messages:ConversationMessage[]|undefined,follow:(turn?:string)=>void,refresh:()=>void,failed:(error:string)=>void,cut:()=>void}) {
 const [pressed,setRerunning]=useState<Rerunning|null>(null);
 const keys=useRef(new Map<string,string>());
 // Once a read of the session no longer holds that message the cut drawn here is the session's own: the Engine wrote the
 // words as a new message, and no read holds the old one again.
 const rerunning=pressed&&messages&&!messages.some(message=>message.author==='person'&&sameMessage(message,pressed))?null:pressed;
 const run=async(asked:ConversationMessage,words?:string)=>{
  if(asked.row===undefined||rerunning) return false;
  const named={row:asked.row,...(asked.uid?{uid:asked.uid}:{})};
  const id=`${asked.uid??asked.row}:${words??''}`;
  const sendKey=keys.current.get(id)??crypto.randomUUID(); keys.current.set(id,sendKey);
  // The cut is drawn at once; an edit's words only once the Engine took them: a message is drawn by its words
  // (turns.tsx), so new words drawn while the editor is open would draw it again with the old ones.
  setRerunning(named);
  const {failure,answer}=await postMessageAnswer({company,conversation,intent:words===undefined?'regenerate':'edit',row:asked.row,sendKey,...(words!==undefined?{message:words}:{})});
  if(failure||(answer as {state?:string}|null)?.state==='nothing') {
   setRerunning(null);
   failed(failure??'conversationRerunMoved');
   refresh();
   return false;
  }
  keys.current.delete(id);
  if(words!==undefined) {
   setRerunning({...named,body:editedWords(asked.body,words)});
  }
  // The Turn the Engine started is followed by its name (#1511), so one that fails at once is told by its own end.
  // The cut starts a new generation of reads (#1914), as /undo's does: a read asked before it is dropped, and the cut's
  // own read draws the page. A refusal above keeps the plain refresh: nothing was cut.
  const turn=(answer as {run?:unknown}|null)?.run;
  cut(); follow(typeof turn==='string'?turn:undefined);
  return true;
 };
 // The same functions for the page's life: the transcript keeps them in the live store it feeds the frame, and a new
 // function each render would feed it a new value each render (#2215).
 const latest=useRef(run); useEffect(()=>{ latest.current=run; });
 const retry=useCallback((asked:ConversationMessage)=>latest.current(asked),[]) satisfies Retry;
 const rerun=useMemo(()=>({regenerate:(asked:ConversationMessage)=>void latest.current(asked),edit:(asked:ConversationMessage,words:string)=>latest.current(asked,words)}),[]) satisfies Rerun;
 return {rerunning,retry,rerun};
}

/** Regenerate under the latest reply: its icon and its name. */
export function RegenerateButton({c,run}:{c:Text,run:()=>void}) {
 return <button type="button" className="mact" aria-label={c('messageRegenerate')} title={c('messageRegenerate')} data-act="regenerate" onClick={run}><ShellIcon name="regen"/></button>;
}
/** Edit under the person's own message. `message` names it, so the editor gives the focus back to it. */
// `off`: why this one is not edited, said as its name, the button off.
export function EditButton({c,message,off,open}:{c:Text,message:number,off?:string,open:()=>void}) {
 return <button type="button" className="mact" disabled={!!off} aria-label={off??c('messageEdit')} title={off??c('messageEdit')} data-act="edit" data-edit={message} onClick={open}><ShellIcon name="pencil"/></button>;
}

/**
 * The editor in the message's place: its words, one line on what follows, Cancel and "Rerun from this prompt", which is
 * off until the words change. Ctrl or ⌘ + Enter reruns and Esc cancels; the focus goes back to Edit when it closes.
 * While the rerun is on its way the editor stays, so a refusal leaves the person's words where they were. `busy`: another
 * one, a Regenerate, is on its way and not drawn yet, so this one waits for it.
 */
export function EditBox({c,message,time,agent,later,busy=false,close,say,rerun}:{c:Text,message:ConversationMessage,time:string,agent:string,later:boolean,busy?:boolean,close:()=>void,say:(words:string)=>void,rerun:(words:string)=>Promise<boolean>}) {
 // The words the bubble showed: the "@" references drawn above it as chips go with the edit as they were (the server
 // puts them back from the message's own row, lib/conversation-rerun.ts).
 const {words:own,cites}=citesOf(message.body); const shown=leadingReferences(own).words;
 const [words,setWords]=useState(shown);
 const [sending,setSending]=useState(false);
 const field=useRef<HTMLTextAreaElement>(null);
 useFitBox(field,words);
 useEffect(()=>{ const box=field.current; if(!box) return; box.focus(); box.setSelectionRange(box.value.length,box.value.length); },[]);
 // Cancel and a rerun pressed give the focus back to Edit; a rerun from the keyboard gives it to the composer (design).
 const back=(where:string)=>requestAnimationFrame(()=>document.querySelector<HTMLElement>(where)?.focus());
 const done=()=>{ close(); say(c('messageEditCancelled')); back(`[data-edit="${message.id}"]`); };
 // Words past the limit of one message (#1585) say so under the editor, and the rerun is off while they are there.
 const {t}=useI18n();
 const tooLong=messageTooLong(withCites(words,cites));
 const changed=!!words.trim()&&words.trim()!==shown.trim()&&!tooLong;
 const send=async(keyboard:boolean)=>{
  if(!changed||sending||busy) return;
  setSending(true);
  const sent=await rerun(words);
  setSending(false);
  if(sent) { close(); back(keyboard?'textarea.composer__input':`[data-edit="${message.id}"]`); }
 };
 const id=`edit-${message.id}`;
 return <div className="editbox" role="group" aria-labelledby={`${id}-l`}>
  <label className="sr-only" id={`${id}-l`} htmlFor={id}>{c('messageEditLabel',time)}</label>
  <textarea ref={field} id={id} className="editbox__in" data-pasted="words" rows={2} dir="auto" value={words} aria-describedby={later?`${id}-m`:undefined} onChange={event=>setWords(event.target.value)}
   onKeyDown={event=>{
    if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); if(!sending) done(); }
    else if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)) { event.preventDefault(); void send(true); }
   }}/>
  {tooLong&&<p role="alert" className="composer-error">{t('conversationTooLong')}</p>}
  {later&&<p className="editbox__line" id={`${id}-m`}><ShellIcon name="regen"/><span>{c('messageEditLineLater',agent)}</span></p>}
  <div className="editbox__acts">
   <button type="button" className="sbtn sbtn--quiet" disabled={sending} onClick={done}>{c('messageEditCancel')}</button>
   <button type="button" className="sbtn sbtn--primary" disabled={!changed||sending||busy} aria-busy={sending||undefined} onClick={()=>void send(false)}>{c('messageRerun')}</button>
  </div>
 </div>;
}
