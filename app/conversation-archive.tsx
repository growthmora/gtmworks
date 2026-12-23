'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { ArchiveConfirm } from '@/app/archive-confirm';
import { archiveConversations } from '@/app/conversation-archive-actions';
import type { ArchiveStop } from '@/lib/archive-stops';
import { dismissToast, toast } from '@/app/toast';
import { refreshOnceReached } from '@/app/refresh-reached';
import { counted } from '@/lib/i18n.mjs';

// One Conversation a person archives or restores (#674): its id and the title it is shown by.
export type ArchivedChat={id:string,title:string};
type Asking={chats:ArchivedChat[],stops:ArchiveStop[]};

// Archiving and restoring the person's own Conversations from any place that lists them (All conversations, the
// sidebar, the chat's head; design-reference-card: cvArchive, cvRestore). Archiving first asks the database what it
// would stop and, only when something does, asks once naming each thing ("Archive and stop"); then "Archived" with Undo,
// which restores them. Restoring says "Restored". Each is written in the Engine at the click (#1098): one the Engine
// did not take is named and left as it was, and an Engine that did not answer changes nothing and says so.
// An answer that never reached the page says that instead (#4217): the act may be done, so the page is read again. `changed`
// runs with the ids each time some changed, after the page's own server reads are asked again (the sidebar, the counts).
// `confirm` is the dialog to draw while it asks.
export function useConversationArchive(company:string,changed?:(ids:string[],archived:boolean)=>void) {
 const {t,locale}=useI18n(); const router=useRouter();
 const [asking,setAsking]=useState<Asking|null>(null);
 const done=(ids:string[],archived:boolean)=>{ router.refresh(); changed?.(ids,archived); };
 // The mark is the Engine session's own (#1098): a Conversation the Engine did not take stays as it was, and is named.
 const titles=(chats:ArchivedChat[])=>new Intl.ListFormat(locale,{type:'conjunction'}).format(chats.map(chat=>chat.title));
 const unknown=()=>{ toast(t('conversationArchiveUnknown'),{icon:'alert'}); refreshOnceReached(()=>router.refresh()); };
 // `pin`: the ones the archive this undoes took out of Pinned, as it answered them (#4435, #4324); a plain Restore pins none.
 const restore=async(chats:ArchivedChat[],pin:string[]=[])=>{
  const result=await archiveConversations(company,'restore',chats.map(chat=>chat.id),pin).catch(()=>null);
  if(!result) { unknown(); return; }
  if(result.state!=='done') { toast(t(result.state==='refused'&&result.engine==='down'?'conversationRestoreEngineDown':'conversationRestoreRefused'),{icon:'x'}); return; }
  const missed=chats.filter(chat=>!result.done.includes(chat.id));
  done(result.done,false);
  if(missed.length) toast(t('conversationsPartlyRestored',result.done.length,titles(missed)),{icon:'restore'});
  else if(result.unpinned) toast(t('sbRowRestoredUnpinned'),{icon:'alert'});
  else toast(result.done.length>1?t('conversationsRestoredToast',result.done.length):t('conversationRestoredToast'),{icon:'restore'});
 };
 const archiveNow=async(chats:ArchivedChat[])=>{
  const result=await archiveConversations(company,'archive',chats.map(chat=>chat.id)).catch(()=>null);
  if(!result) { unknown(); return; }
  if(result.state!=='done') { toast(t(result.state==='refused'&&result.engine==='down'?'conversationArchiveEngineDown':'conversationArchiveRefused'),{icon:'x'}); return; }
  const archived=chats.filter(chat=>result.done.includes(chat.id));
  const missed=chats.filter(chat=>!result.done.includes(chat.id));
  done(result.done,true);
  const undo={label:t('boardUndo'),run:()=>{ dismissToast(); void restore(archived,result.pinned); }};
  if(missed.length) toast(t('conversationsPartlyArchived',result.done.length,titles(missed)),{icon:'archive',action:undo});
  else toast(result.done.length>1?t('conversationsArchivedToast',result.done.length):t('conversationArchivedToast'),{icon:'archive',action:undo});
 };
 const archive=async(chats:ArchivedChat[])=>{
  if(!chats.length) return;
  const result=await archiveConversations(company,'stops',chats.map(chat=>chat.id)).catch(()=>null);
  // Archived at once only when the database answered that nothing stops; an answer that did not come archives nothing.
  if(result?.state!=='stops') { toast(t('archiveCheckFailed'),{icon:'x'}); return; }
  if(result.stops.length) setAsking({chats,stops:result.stops}); else await archiveNow(chats);
 };
 let confirm=null;
 if(asking) {
  const titled=new Map(asking.chats.map(chat=>[chat.id,chat]));
  const stops=asking.stops.map((stop):ArchiveStop=>({...stop,title:titled.get(stop.about)?.title??''}));
  confirm=<ArchiveConfirm stops={stops}
   heading={t(...counted('conversationArchiveConfirm',asking.chats.length))}
   confirm={()=>{ const chosen=asking.chats; setAsking(null); void archiveNow(chosen); }} cancel={()=>setAsking(null)}/>;
 }
 return {archive,restore:(chats:ArchivedChat[])=>restore(chats),confirm};
}
