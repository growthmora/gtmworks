import { hasThing } from '@/lib/carried-boards.mjs';
import { carryOf } from '@/app/conversation/carried';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import type { ConversationMessage } from '@/lib/conversations';
import { carriedOf, type Carried, type Sending } from '@/lib/sending';
import { postMessageAnswer, postMessageWithFilesAnswer } from '@/app/conversation-composer';
import { toast } from '@/app/toast';
import type { useConversationRecord } from '@/app/conversation/record';
import type { useEngineRun } from '@/app/conversation/engine-run';

type DrawnRecord=ReturnType<typeof useConversationRecord>;

/** Whether the live read is still to be asked before Try again is offered on the message `id`. A page the browser kept from before the
 * message's Turn began (one opened again from the Inbox, #5897) follows nothing yet, so the live read says first, once for each
 * message, whether a Turn runs, and follows it if one does. */
export function useLiveFirst(id:number|null,follow:ReturnType<typeof useEngineRun>['follow']) {
 const [asked,setAsked]=useState<number|null>(null);
 const unasked=id!==null&&asked!==id;
 useEffect(()=>{
  if(!unasked) return;
  let gone=false;
  queueMicrotask(()=>{ if(!gone) { setAsked(id); follow(true); } });
  return ()=>{ gone=true; };
 },[unasked,id,follow]);
 return unasked;
}

/** The person's words asked again: Try again on the message left with no reply (`askAgain`), and Send again on a message
 * that was not sent (`sendAgainOf`, by its drawn id). `said` is the last message the session holds and `retried` the person's
 * message Try again sends; `cut` is told the turn cut off that a press answers, and `remember` the row or Run a press started,
 * which repeats words already drawn. */
export function useAskAgain({slug,company,conversation,writer,said,retried,remember,cut,follow,sent,sending,release}:{slug:string,company:string,conversation:string,writer:boolean,said:ConversationMessage|undefined,retried:ConversationMessage|undefined,
 remember:(id:string)=>void,cut:(id:number)=>void,follow:ReturnType<typeof useEngineRun>['follow'],sent:DrawnRecord['sent'],sending:DrawnRecord['sending'],release:DrawnRecord['release']}) {
 const {t}=useI18n();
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
    const answer=await fetch(`/c/${slug}/files/conversation/${conversation}/${file.key}`,{cache:'no-store'});
    if(!answer.ok) throw new Error('image unread');
    const body=await answer.blob();
    return new File([body],`image-${file.id+1}.${body.type.slice('image/'.length).replace('jpeg','jpg')}`,{type:body.type});
   }));
  } catch { return null; }
 };
 const askAgain=async()=>{
  if(retried?.author!=='person'||asking) return;
  setAsking(true);
  if(said?.author==='agent'&&said.cut) cut(said.id);
  const key=againKeys.current.get(retried.id)??crypto.randomUUID(); againKeys.current.set(retried.id,key);
  // The message's images go again with its words (#880), read back from the session that holds them: gtmworks has no copy.
  const images=await imagesOf(retried);
  if(!images) { setAsking(false); toast(t('conversationFailed'),{icon:'alert'}); return; }
  const fields={company,conversation,message:retried.body,messageId:retried.id,sendKey:key,rerun:true};
  const {failure,answer}=images.length?await postMessageWithFilesAnswer(fields,images):await postMessageAnswer(fields);
  setAsking(false);
  if(answer) againKeys.current.delete(retried.id);
  if(failure) toast(t(failure),{icon:'alert'});
  else {
   // The Run's own row for these words is the one the page hides; the Run id is the Engine's stamp on it, and a Turn on
   // the Engine's socket (#1473) names the row it wrote.
   const started=answer?.row!==undefined?`row:${answer.row}`:answer?.run;
   // A Turn that was running already answers the message itself (#5897): it wrote no copy of the words to hide.
   if(started&&!answer?.running) remember(started);
   // The Turn it started is followed by its name (#1511), so one that fails at once is told by its own end and cause.
   follow(false,false,answer?.run??null);
  }
 };
 // Send again (#1940): a message not sent, its answer lost and its Turn never begun, sent as a new message under a new
 // key, with the files, links and linked Conversations this tab still holds of it; the drawn one goes once the Engine
 // took the new one. Never sent on its own: only this press sends it. Nothing left to send (files alone, after a reload)
 // offers no press.
 const [resending,setResending]=useState(false);
 const resend=async(kept:Sending,carried:Carried)=>{
  if(resending) return false;
  setResending(true);
  const key=crypto.randomUUID();
  const held=carried.files.length+carried.links.length+carried.chats.length>0;
  // A press sent again is a press still (#4565): its words are the Agent's button's.
  const pressed=kept.pressed?{pressed:kept.pressed}:{};
  const settled=sending(key,kept.body,(held?kept.files:[]).map(name=>({name})),{...carried,...pressed,...(kept.carries?.length?{carries:kept.carries}:{})});
  const fields={company,conversation,message:kept.body,sendKey:key,...pressed,...(carried.links.length?{links:carried.links}:{}),...(carried.chats.length?{chats:carried.chats}:{}),...carryOf(kept.carries)};
  const {failure,answer}=carried.files.length?await postMessageWithFilesAnswer(fields,carried.files):await postMessageAnswer(fields);
  const over=settled(failure,answer)===true;
  setResending(false);
  if(failure) { toast(t(failure),{icon:'alert'}); return false; }
  release([kept.id]);
  if(!over) follow();
  return true;
 };
 const sendAgainOf=(id:number)=>{
  const kept=sent.find(each=>each.id===id&&each.lost);
  if(!writer||!kept) return undefined;
  const carried=carriedOf(conversation,kept.key);
  if(!kept.body.trim()&&!carried.files.length&&!carried.links.length&&!carried.chats.length&&!hasThing(kept.carries)) return undefined;
  return ()=>void resend(kept,carried);
 };
 return {asking,askAgain,resending,sendAgainOf,resend};
}
