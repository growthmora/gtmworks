import 'server-only';
import type { supabase } from './supabase';
import { agentEngine, stoppableTurn } from './engine/handle.mjs';
import { noteSession, sessionFor } from './conversation-list';

type Database=Awaited<ReturnType<typeof supabase>>;
type Found={id:string,agent_id:string|null,hermes_session_id:string|null,open_runs?:string[]|null};
export type SessionWrite='marked'|'missing'|'invalid'|'refused'|'unreachable';

// A Conversation's title and archived mark are its session's own (#881, spec #864): they are written on the Engine,
// through the Engine handle on the profile the reader sees its Agent on, and the lists' last read is told at once.
// The rows are read as the reader, so only their own Conversations are written; one with no session yet (its first Run
// not started) has no mark to write, and is `missing`.
async function rowsOf(db:Database,company:string,ids:string[]) {
 const {data,error}=await db.from('conversations').select('id,agent_id,hermes_session_id,open_runs').eq('company_id',company).in('id',ids);
 return error?null:(data||[]) as Found[];
}
async function write(db:Database,company:string,row:Found,change:{archived:boolean}|{title:string}):Promise<SessionWrite> {
 if(!row.agent_id||!row.hermes_session_id) return 'missing';
 const target=await agentEngine(db,{company,agent:row.agent_id});
 if(target.state==='missing'||target.state==='invalid') return 'missing';
 if(target.state!=='found') return 'unreachable';
 const session=row.hermes_session_id;
 const answer:SessionWrite='archived' in change?await target.engine.sessions.mark(session,change.archived) as SessionWrite:await target.engine.sessions.title(session,change.title);
 if(answer==='marked') noteSession(company,target.agent.profile,session,'archived' in change?{archived:change.archived}:{title:change.title.trim()});
 return answer;
}

/** Archives or restores each of the reader's own Conversations on its session (#1098): the mark is the session's own,
 * kept nowhere else. Answers the ids the Engine marked, and whether every write that was not taken found the Engine
 * not answering (`down`; a key it refuses is not that): one with no session the Engine holds (its first Run not started), or whose Agent is gone, is not
 * taken either, and changes nothing. Null when the rows could not be read. */
export async function markConversations(db:Database,company:string,ids:string[],archived:boolean):Promise<{marked:string[],down:boolean}|null> {
 const rows=await rowsOf(db,company,ids);
 if(!rows) return null;
 const answers=await Promise.all(rows.map(async row=>[row.id,await write(db,company,row,{archived}).catch(()=>'unreachable' as const)] as const));
 // Archiving stops the work its confirmation named (#674): each Run the row holds is stopped on its Agent's profile, and
 // the row lets it go once its end is seen, as any stopped Run. A Run the Engine cannot stop now goes on.
 if(archived) await Promise.all(rows.filter(row=>row.agent_id&&row.open_runs?.length&&answers.some(([id,answer])=>id===row.id&&answer==='marked')).map(async row=>{
  const target=await agentEngine(db,{company,agent:row.agent_id}).catch(()=>null);
  if(target?.state==='found') await Promise.all((row.open_runs??[]).map(run=>target.engine.runs.stop(run).catch(()=>false)));
 }));
 // A Turn on the Engine's socket (#1473) is no Run the row holds: the holder's open Turn is stopped as Stop stops it; a
 // `/bg` task it follows goes on, as turnsNow told (#1502).
 if(archived) await Promise.all(rows.filter(row=>row.agent_id&&stoppableTurn(row.id)&&answers.some(([id,answer])=>id===row.id&&answer==='marked')).map(async row=>{
  const target=await agentEngine(db,{company,agent:row.agent_id}).catch(()=>null);
  if(target?.state==='found') await target.engine.turns.stop({conversation:row.id}).catch(()=>'unreachable');
 }));
 const missed=answers.filter(([,answer])=>answer!=='marked');
 return {marked:answers.flatMap(([id,answer])=>answer==='marked'?[id]:[]),down:missed.length>0&&missed.every(([,answer])=>answer==='unreachable')};
}

/** The reader's own Conversations among `ids` with a Turn open on the Engine's socket (#1473), as what archiving them
 * stops: each one's Agent at work. A `/bg` task the Conversation follows is not among them: nothing stops it on the
 * socket, so archiving does not promise to (#1502). */
export async function turnsNow(db:Database,company:string,ids:string[]) {
 const open=ids.filter(id=>stoppableTurn(id));
 if(!open.length) return [];
 const {data}=await db.from('conversations').select('id,agent_id,agent_name').eq('company_id',company).in('id',open);
 return ((data||[]) as {id:string,agent_id:string|null,agent_name:string|null}[]).map(row=>({kind:'run' as const,agent:row.agent_name,agent_id:row.agent_id,about:row.id,title:''}));
}

/** Renames one of the reader's own Conversations on its session. */
export async function titleConversation(db:Database,company:string,id:string,title:string):Promise<SessionWrite> {
 const rows=await rowsOf(db,company,[id]);
 if(!rows) return 'unreachable';
 const row=rows[0];
 return row?await write(db,company,row,{title}).catch(()=>'unreachable' as const):'missing';
}

/** Writing in an archived Conversation brings it back (#881): its session's archived mark is cleared, always, since
 * another tab may have archived it since the lists' last read. Nothing is logged: the person wrote, they did not
 * restore. The rows are read as the reader now; the answer is the Engine's write, which the caller runs after its own
 * answer, so a send's acknowledgement never waits on the Engine. Null when there is nothing to clear. */
export async function unarchiveOnWrite(db:Database,company:string,id:string):Promise<(()=>Promise<void>)|null> {
 const rows=await rowsOf(db,company,[id]);
 const row=rows?.[0];
 if(!row?.agent_id||!row.hermes_session_id) return null;
 const target=await agentEngine(db,{company,agent:row.agent_id});
 if(target.state!=='found') return null;
 const {engine,agent}=target; const session=row.hermes_session_id;
 return async()=>{ if(await engine.sessions.mark(session,false)==='marked') noteSession(company,agent.profile,session,{archived:false}); };
}

/** One of the reader's own Conversations, read as them (another's is not read): undefined when it could not be read. */
async function ownRow(db:Database,company:string,id:string) {
 const {data,error}=await db.from('conversations').select('id,agent_id,agent_name,hermes_session_id').eq('company_id',company).eq('id',id).maybeSingle();
 return error?undefined:data as (Found&{agent_name:string})|null;
}

export type ConversationDelete='deleted'|'missing'|'kept'|'busy'|'refused'|'unreachable'|'failed';
/** The title the Activity log names a deleted Conversation by (#1261): the one its pages draw (lib/conversation-list.ts),
 * the session's title, else its preview, else its Agent's name. Never its content beyond that line. */
async function titleOf(db:Database,company:string,row:Found&{agent_name:string}) {
 const session=await sessionFor(db,company,row.agent_id,row.hermes_session_id).catch(()=>null);
 return session?.title||session?.preview||row.agent_name;
}
/** Deletes one of the reader's own Conversations (#1261) in one act, the Engine first: its session is deleted on the
 * Engine's own route, then the row goes with what waits on it in "Waiting on you", and one Activity log row names who
 * and its title (delete_conversation). Nothing changes in gtmworks unless the Engine removed the session or holds none
 * (its first Run never started, or its Agent's profile is gone). Answers:
 * - `missing`: not the reader's (or already gone);
 * - `kept`: the switched-off record still names it (a Conversation from before #883), so it cannot leave gtmworks, and
 *   the Engine is not asked;
 * - `busy`: a Run is still open in it, and the Engine refuses (docs/engine-probes/session-delete.md), or a first
 *   message from another tab gave it a session after it was read here (delete_conversation refuses that);
 * - `refused`/`unreachable`: the Engine refused the key or did not answer;
 * - `failed`: the Engine deleted the session but the row could not be removed. */
export async function deleteConversation(db:Database,company:string,id:string):Promise<ConversationDelete> {
 const row=await ownRow(db,company,id);
 if(row===undefined) return 'unreachable';
 if(!row) return 'missing';
 const deletable=await db.rpc('conversation_deletable',{c:company,chat:id});
 if(deletable.error) return 'unreachable';
 if(deletable.data!==true) return 'kept';
 const title=await titleOf(db,company,row);
 if(row.agent_id&&row.hermes_session_id) {
  const target=await agentEngine(db,{company,agent:row.agent_id}).catch(()=>null);
  if(!target) return 'unreachable';
  if(target.state==='found') {
   const answer=await target.engine.sessions.delete(row.hermes_session_id).catch(()=>'unreachable' as const);
   if(answer!=='deleted') return answer;
  } else if(target.state!=='profileMissing') return target.state==='missing'||target.state==='invalid'?'missing':'unreachable';
 }
 const removed=await db.rpc('delete_conversation',{c:company,chat:id,title,session:row.hermes_session_id});
 // A first message from another tab gave it a session meanwhile: its Run is starting, and nothing here changed.
 if(removed.error?.code==='GW002') return 'busy';
 if(removed.error) return 'failed';
 return removed.data===true?'deleted':'missing';
}

/** One of the reader's own Conversations as the Engine exports its session (#1261): the Engine's own file, its name the
 * Conversation's title. `missing` for one that is not theirs, has no session yet, or whose session the Engine no longer
 * holds. Nothing is logged. */
export async function exportConversation(db:Database,company:string,id:string):Promise<{state:'found',title:string,body:Uint8Array<ArrayBuffer>}|{state:'missing'|'refused'|'unreachable'|'tooLarge'}> {
 const row=await ownRow(db,company,id);
 if(row===undefined) return {state:'unreachable'};
 if(!row?.agent_id||!row.hermes_session_id) return {state:'missing'};
 const target=await agentEngine(db,{company,agent:row.agent_id}).catch(()=>null);
 if(!target) return {state:'unreachable'};
 if(target.state!=='found') return {state:['missing','invalid','profileMissing'].includes(target.state)?'missing':'unreachable'};
 const read=await target.engine.sessions.export(row.hermes_session_id).catch(()=>({state:'unreachable' as const}));
 if(read.state!=='found') return read;
 return {state:'found',title:await titleOf(db,company,row),body:read.body};
}
