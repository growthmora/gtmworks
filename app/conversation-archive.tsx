'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { ArchiveConfirm } from '@/app/archive-confirm';
import { archiveConversations } from '@/app/conversation-archive-actions';
import type { ArchiveAnswer, ArchiveIntent, ArchiveStop } from '@/lib/archive-stops';
import { dismissToast, toast } from '@/app/toast';
import { refreshOnceReached } from '@/app/refresh-reached';
import { counted } from '@/lib/i18n.mjs';
import { inParts } from '@/lib/in-parts.mjs';

// One Conversation a person archives or restores (#674): its id and the title it is shown by.
export type ArchivedChat={id:string,title:string};
type Asking={chats:ArchivedChat[],stops:ArchiveStop[]};
// How many one call takes, each a write on its Agent's Engine, and how many a line names before it counts the rest.
const atOnce=100, namedAtMost=5;

// Archiving and restoring the person's own Conversations from any place that lists them (All conversations, the
// sidebar, the chat's head; design-reference-card: cvArchive, cvRestore). Archiving first asks the database what it
// would stop and, only when something does, asks once naming each thing ("Archive and stop"); then "Archived" with Undo,
// which restores them. Restoring says "Restored". Each is written in the Engine at the click (#1098): one the Engine
// did not take is named and left as it was, and an Engine that did not answer changes nothing and says so.
// An answer that never reached the page says that instead (#4217): the act may be done, so the page is read again. `changed`
// runs with the ids each time some changed, after the page's own server reads are asked again (the sidebar, the counts).
// `confirm` is the dialog to draw while it asks, and `busy` whether an act is on its way, which many Conversations take a while.
// Many go a part at a time (lib/in-parts.mjs): the ones done are done when a later part is not taken, and the rest are named.
export function useConversationArchive(company:string,changed?:(ids:string[],archived:boolean)=>void) {
 const {t,locale}=useI18n(); const router=useRouter();
 const [asking,setAsking]=useState<Asking|null>(null); const [busy,setBusy]=useState(false);
 const done=(ids:string[],archived:boolean)=>{ router.refresh(); changed?.(ids,archived); };
 // The mark is the Engine session's own (#1098): a Conversation the Engine did not take stays as it was, and is named.
 const titles=(chats:ArchivedChat[])=>new Intl.ListFormat(locale,{type:'conjunction'}).format([...chats.slice(0,namedAtMost).map(chat=>chat.title),...(chats.length>namedAtMost?[t('conversationsMore',chats.length-namedAtMost)]:[])]);
 const write=async(intent:Exclude<ArchiveIntent,'stops'>,chats:ArchivedChat[],pin:string[]=[])=>{
  setBusy(true);
  const pinned=new Set(pin);
  // A part the Engine took none of leaves the others to be asked; an Engine that is down, or an answer that never came, ends it.
  const {taken,refused,unanswered}=await inParts(chats.map(chat=>chat.id),atOnce,part=>archiveConversations(company,intent,part,part.filter(id=>pinned.has(id))).catch(():null=>null),answer=>!!answer&&!(answer.state==='refused'&&answer.engine==='down'));
  setBusy(false);
  const answers=taken.filter((answer):answer is Extract<ArchiveAnswer<string>,{state:'done'}>=>answer?.state==='done');
  return {done:answers.flatMap(answer=>answer.done),pinned:answers.flatMap(answer=>answer.pinned??[]),unpinned:answers.some(answer=>answer.unpinned),
   // An answer that never came: the part it was for may be done.
   lost:unanswered.length>0&&!refused,down:!!refused};
 };
 const unknown=()=>{ toast(t('conversationArchiveUnknown'),{icon:'alert'}); refreshOnceReached(()=>router.refresh()); };
 // `pin`: the ones the archive this undoes took out of Pinned, as it answered them (#4435, #4324); a plain Restore pins none.
 const restore=async(chats:ArchivedChat[],pin:string[]=[])=>{
  const result=await write('restore',chats,pin); const back=new Set(result.done);
  if(result.lost) { if(back.size) done(result.done,false); unknown(); return; }
  if(!back.size) { toast(t(result.down?'conversationRestoreEngineDown':'conversationRestoreRefused'),{icon:'x'}); return; }
  const missed=chats.filter(chat=>!back.has(chat.id));
  done(result.done,false);
  if(missed.length) toast(t('conversationsPartlyRestored',result.done.length,titles(missed)),{icon:'restore'});
  else if(result.unpinned) toast(t('sbRowRestoredUnpinned'),{icon:'alert'});
  else toast(result.done.length>1?t('conversationsRestoredToast',result.done.length):t('conversationRestoredToast'),{icon:'restore'});
 };
 const archiveNow=async(chats:ArchivedChat[])=>{
  const result=await write('archive',chats); const gone=new Set(result.done);
  if(result.lost) { if(gone.size) done(result.done,true); unknown(); return; }
  if(!gone.size) { toast(t(result.down?'conversationArchiveEngineDown':'conversationArchiveRefused'),{icon:'x'}); return; }
  const archived=chats.filter(chat=>gone.has(chat.id)), missed=chats.filter(chat=>!gone.has(chat.id));
  done(result.done,true);
  const undo={label:t('boardUndo'),undoes:true as const,run:()=>{ dismissToast(); void restore(archived,result.pinned); }};
  if(missed.length) toast(t('conversationsPartlyArchived',result.done.length,titles(missed)),{icon:'archive',action:undo});
  else toast(result.done.length>1?t('conversationsArchivedToast',result.done.length):t('conversationArchivedToast'),{icon:'archive',action:undo});
 };
 const archive=async(chats:ArchivedChat[])=>{
  if(!chats.length) return;
  setBusy(true);
  const {taken,unanswered}=await inParts(chats.map(chat=>chat.id),atOnce,part=>archiveConversations(company,'stops',part).catch(():null=>null),answer=>answer?.state==='stops');
  setBusy(false);
  // Archived at once only when the database answered that nothing stops; an answer that did not come archives nothing.
  if(unanswered.length) { toast(t('archiveCheckFailed'),{icon:'x'}); return; }
  const stops=taken.flatMap(answer=>answer?.state==='stops'?answer.stops:[]);
  if(stops.length) setAsking({chats,stops}); else await archiveNow(chats);
 };
 let confirm=null;
 if(asking) {
  const titled=new Map(asking.chats.map(chat=>[chat.id,chat]));
  const stops=asking.stops.map((stop):ArchiveStop=>({...stop,title:titled.get(stop.about)?.title??''}));
  confirm=<ArchiveConfirm stops={stops}
   heading={t(...counted('conversationArchiveConfirm',asking.chats.length))}
   confirm={()=>{ const chosen=asking.chats; setAsking(null); void archiveNow(chosen); }} cancel={()=>setAsking(null)}/>;
 }
 return {archive,restore:(chats:ArchivedChat[])=>restore(chats),confirm,busy};
}
