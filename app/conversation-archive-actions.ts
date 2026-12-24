'use server';
import { withActionLog, logActionFailure } from '@/lib/diagnostics.mjs';
import { supabase } from '@/lib/supabase';
import { actionAllowed } from '@/lib/route-permissions.mjs';
import { archiveIntents, type ArchiveAnswer, type ArchiveIntent } from '@/lib/archive-stops';
import { isUuid } from '@/lib/uuid.mjs';

// What archiving would stop in these Conversations (#674), or archiving or restoring them: each the signed-in person's
// own. `stops` answers what the one confirmation names (each line `about` its Conversation, which the asking page
// titles); the others answer the Conversations they changed, or refused when none changed. Archiving is the session's
// own archived mark (#881, #1098), kept nowhere else: it is written on the Engine at the click, then the person's act is
// logged (log_conversations_archived); a Conversation the Engine did not take is left as it was, and an Engine that is
// down changes nothing (`engine: 'down'`). The page that asked reads itself again
// (useConversationArchive), so nothing here imports the server's cache. An archive answers which of the reader's own
// were pinned (`pinned`), as only this read knows them now, whatever page or tab pinned them (#4324); `pin`: those, which
// the restore that undoes it pins again (#4435).
export const archiveConversations=withActionLog('archiveConversations',async function archiveConversations(company:string,intent:ArchiveIntent,chats:string[],pin:string[]=[]):Promise<ArchiveAnswer<string>> {
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user||!archiveIntents.includes(intent)||!await actionAllowed(db,'archiveConversations',company,undefined,user.id)) return {state:'refused'};
 const ids=(Array.isArray(chats)?chats:[]).filter(isUuid);
 // The page asks for `archiveAtOnce` at a time: a longer list is refused, never cut unsaid.
 if(ids.length>500) return {state:'refused'};
 if(intent==='stops') {
  // The work archiving stops is a Turn open on the Engine's socket (#1473): every private Conversation's since #1511.
  const {turnsNow}=await import('@/lib/conversation-session-marks');
  return {state:'stops',stops:await turnsNow(db,company,ids,user.id)};
 }
 const archived=intent!=='restore';
 // Loaded here, not at the top: the chat's client modules import this file, and its Engine code is the server's alone.
 const {markConversations}=await import('@/lib/conversation-session-marks');
 // Read before the unpin below, beside the Engine's write.
 const [written,held]=await Promise.all([markConversations(db,company,ids,archived,user.id),
  archived?db.from('conversations').select('id').eq('company_id',company).eq('person_id',user.id).not('pinned_at','is',null):null]);
 if(held?.error) logActionFailure('archiveConversations',held.error);
 if(!written) return {state:'refused'};
 // Nothing the Engine did not take changes: the page names those itself, from the ones it asked for and these.
 if(!written.marked.length) return written.down?{state:'refused',engine:'down'}:{state:'refused'};
 const {error}=await db.rpc('log_conversations_archived',{c:company,chats:written.marked,archived});
 // The session's mark is the archive: one that is written stands even when its log is not.
 if(error) logActionFailure('archiveConversations',error);
 // Archiving a pinned Conversation unpins it (#1479), and restoring one unpins it again, so it comes back to its day,
 // not to Pinned, also when the unpin at its archive was not written; an Undo names the ones that were pinned (`pin`),
 // which go back to Pinned. The archive stands either way: it is the session's.
 const again=archived||!Array.isArray(pin)?[]:written.marked.filter(id=>pin.includes(id));
 const rest=written.marked.filter(id=>!again.includes(id));
 const marked=async(ids:string[],pinned:boolean)=>{
  if(!ids.length) return true;
  const {error:failed}=await db.rpc('pin_conversations',{c:company,chats:ids,pinned});
  if(failed) logActionFailure('archiveConversations',failed);
  return !failed;
 };
 const wasPinned=new Set((held?.data??[]).map(row=>row.id as string)); const pinnedBefore=written.marked.filter(id=>wasPinned.has(id));
 const [,pinned]=await Promise.all([marked(rest,false),marked(again,true)]);
 return {state:'done',done:written.marked,...(pinnedBefore.length?{pinned:pinnedBefore}:{}),...(pinned?{}:{unpinned:true as const})};
});

// A Conversation's title is its session's title (#881): renaming writes it on the Engine. `invalid` is a title the
// Engine does not take (empty, too long, or another of the Agent's sessions holds it).
export const renameConversation=withActionLog('renameConversation',async function renameConversation(company:string,chat:string,title:string):Promise<{state:'done',title:string}|{state:'invalid'|'refused'}> {
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 const name=typeof title==='string'?title.replace(/\s+/g,' ').trim():'';
 if(!user||!isUuid(chat)||!await actionAllowed(db,'renameConversation',company,undefined,user.id)) return {state:'refused'};
 if(!name||Array.from(name).length>100) return {state:'invalid'};
 const {titleConversation}=await import('@/lib/conversation-session-marks');
 const answer=await titleConversation(db,company,chat,name,user.id);
 if(answer==='marked') return {state:'done',title:name};
 return answer==='invalid'?{state:'invalid'}:{state:'refused'};
});

// Deleting one of the person's own Conversations (#1261): the Engine's session first, then gtmworks's row, with what
// waits on it and one Activity log row (lib/conversation-session-marks.ts, deleteConversation). The page names each
// answer that is not `done`: `busy` a Run still open in it, `kept` one the switched-off record still names, `down` an
// Engine that did not answer, `half` a session the Engine deleted whose row stayed (deleting again removes it),
// `gone` one they have no more (#4217: an earlier press whose answer was lost, or another tab, deleted it); anything else is `refused`.
export const deleteConversation=withActionLog('deleteConversation',async function deleteConversation(company:string,chat:string):Promise<{state:'done'|'gone'}|{state:'busy'|'kept'|'down'|'half'|'refused'}> {
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user||!isUuid(chat)||!await actionAllowed(db,'deleteConversation',company,undefined,user.id)) return {state:'refused'};
 const {deleteConversation:remove}=await import('@/lib/conversation-session-marks');
 const answer=await remove(db,company,chat,user.id).catch(()=>'unreachable' as const);
 if(answer==='deleted') return {state:'done'};
 if(answer==='failed') { logActionFailure('deleteConversation',new Error('the Engine deleted the session; the row was not removed')); return {state:'half'}; }
 return answer==='busy'||answer==='kept'||answer==='gone'?{state:answer}:answer==='unreachable'?{state:'down'}:{state:'refused'};
});

// A person's pin and unread mark on their own Conversations (#1479, B79, B80), kept on their rows: `pin` puts them in
// Pinned or takes them out; `read` marks them read (opening one reads it too) or unread. Only the signed-in person's own
// rows change (pin_conversations, read_conversations); the answer names the ones that did, so an Undo puts back exactly
// those. Nothing is written on the Engine: both marks are about the person.
// A read is timed by this server's clock as well as the database's (#2904): the Conversation's activity is often a time
// this server heard, so a read now must not fall behind it when this server's clock runs ahead of the database's. It is
// `Date.now()`, the clock that activity is timed by (the browser suite moves only it, lib/test-hooks.mjs).
// It also takes the activity time the person was shown for each (`shown`, the sidebar's `at`, #3028): that time is the
// Engine session's, timed by the Engine's clock, which may run ahead of both, and a read is never older than what it read.
export const markConversations=withActionLog('markConversations',async function markConversations(company:string,mark:'pin'|'read',chats:string[],on:boolean,shown:Record<string,string>={}):Promise<{state:'done',done:string[]}|{state:'refused'}> {
 const db=await supabase();
 const ids=(Array.isArray(chats)?chats:[]).filter(isUuid).slice(0,500);
 if(mark!=='pin'&&mark!=='read'||typeof on!=='boolean'||!ids.length||!await actionAllowed(db,'markConversations',company)) return {state:'refused'};
 const at=(id:string)=>{ const time=shown&&typeof shown==='object'?(shown as Record<string,unknown>)[id]:undefined; return typeof time==='string'&&Number.isFinite(Date.parse(time))?new Date(time).toISOString():null; };
 const {data,error}=mark==='pin'?await db.rpc('pin_conversations',{c:company,chats:ids,pinned:on}):await db.rpc('read_conversations',{c:company,chats:ids,seen:on,server_now:new Date(Date.now()).toISOString(),shown:ids.map(at)});
 if(error) { logActionFailure('markConversations',error); return {state:'refused'}; }
 const done=((data||[]) as unknown[]).filter((id):id is string=>typeof id==='string');
 return done.length?{state:'done',done}:{state:'refused'};
});

// A Conversation's Engine session id (#1507, B93), for "Copy session ID": the stored id of its session
// (`hermes_session_id`), the one Hermes's own session routes and Desktop's "Copy ID" give; the live id of the socket
// never leaves the holder (ADR 0046). Read by its owner or an Administrator of its Company (#3902, conversations_read).
// `none`: no Turn has made its session yet. The page that drew the Conversation passes the id it read; this is asked
// only when that read held none, as a Turn may have made one since.
export const conversationSessionId=withActionLog('conversationSessionId',async function conversationSessionId(company:string,chat:string):Promise<{state:'done',session:string}|{state:'none'|'refused'}> {
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user||!isUuid(chat)||!await actionAllowed(db,'conversationSessionId',company,undefined,user.id)) return {state:'refused'};
 const {readableConversation}=await import('@/lib/conversation-access');
 const read=await readableConversation<{hermes_session_id:string|null}>(db,{company,person:user.id,conversation:chat,columns:'hermes_session_id'});
 if(read.state==='failed') { logActionFailure('conversationSessionId',new Error('Conversation session id not read')); return {state:'refused'}; }
 if(read.state==='missing') return {state:'refused'};
 return read.row.hermes_session_id?{state:'done',session:read.row.hermes_session_id}:{state:'none'};
});
