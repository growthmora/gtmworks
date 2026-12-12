import { hex } from './words.mjs';

// The gateway's own Turn in a Conversation's session (#2882), read in the pinned Engine's code, not run by a probe. The
// Engine's Kanban notifier writes its notice into the session a Task was made from and runs the Agent's answer in the
// gateway itself (gateway/wake.py, api_server_runs.run_internal_session_turn), never on this socket. While it runs, the
// gateway's durable ledger refuses a prompt.submit here and the socket forwards it to the session's owner instead
// (tui_gateway/methods_prompt.py _submit_to_ledger_owner, tui_gateway/owner_forward.py): answered
// `{status:'queued', admission_id, forwarded:true}`, listed on a `session.info` as `pending_submissions` under the id the
// forward gave it (`desktop-forward-<hex>`), and once the owner runs it after its own Turn only that Turn's
// `message.start` and `message.complete` are relayed, no words. The owner stores the person's row stamped with that id
// (`display_metadata.submission_id`).
// A test wakes a session (`wake`, with the notice's words) and ends the gateway's Turn with the Agent's answer
// (`wakeEnd`), after which each message forwarded meanwhile runs, in the order sent.

/** @param {any} ctx */
export function ownerOf(ctx) {
 const {settings,state,at,emit,infoOf}=ctx;
 /** @type {Map<string,{forwarded:{chat:any,text:string,input:string}[]}>} */
 const owned=new Map();
 const write=(stored,row)=>{ const rowId=++state.rows; settings.sessions.get(stored)?.messages.push({...row,id:rowId,row_id:rowId,timestamp:at()}); return rowId; };
 state.wake=(/** @type {string} */ stored,/** @type {string} */ notice)=>{
  write(stored,{role:'user',content:notice,display_kind:'internal_notification'});
  owned.set(stored,{forwarded:[]});
 };
 state.wakeEnd=(/** @type {string} */ stored,/** @type {string} */ answer)=>{
  const held=owned.get(stored); if(!held) return;
  owned.delete(stored);
  write(stored,{role:'assistant',content:answer,finish_reason:'stop'});
  for(const {chat,text,input} of held.forwarded) {
   write(stored,{role:'user',content:text,display_kind:'internal_notification',display_metadata:{submission_id:input}});
   emit(chat,'message.start',{turn_id:hex(12)});
   const reply=`Reply to: ${text}`;
   write(stored,{role:'assistant',content:reply,finish_reason:'stop'});
   emit(chat,'message.complete',{text:reply,status:'complete'});
   emit(chat,'session.info',infoOf(chat));
  }
 };
 /** A send while the gateway runs its own Turn in the chat's session: forwarded, and true; false when none runs.
  * @param {any} chat @param {string} text @param {(result:any)=>void} ok */
 const forward=(chat,text,ok)=>{
  const held=owned.get(chat.stored); if(!held) return false;
  const admission=`adm_${hex(12)}`; const input=`desktop-forward-${hex(32)}`;
  held.forwarded.push({chat,text,input});
  ok({status:'queued',admission_id:admission,forwarded:true});
  emit(chat,'session.info',{stored_session_id:chat.stored,pending_submissions:[{admission_id:admission,status:'queued',user:text,input_id:input}]});
  return true;
 };
 return {forward};
}
