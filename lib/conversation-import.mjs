import { agentEngine } from './engine/handle.mjs';
import { turnsOnSocket } from './conversation-start.mjs';
import { logActionFailure } from './diagnostics.mjs';

// The largest log the Engine's importer reads (hermes_cli/foreign_sessions_browser.py MAX_LOG_BYTES, the pinned
// v0.23.0): a bigger one it refuses, so the route refuses it before its bytes are read.
export const foreignLogLimit=32*1024*1024;
// The apps a session comes from, in the importer's own names (hermes_cli/foreign_sessions.py _SOURCE_LABELS).
export const foreignSources=/** @type {const} */(['claude','codex']);

/** @typedef {{state:'imported',conversation:string}|{state:'refused',error:string,status:number}} ConversationImport */

// A session from another app as a private Conversation (#1498, spec #1460 story 86, as Hermes Desktop imports one): the
// person's uploaded Claude Code or Codex log is imported by the Agent's Engine into the Agent's own profile
// (lib/engine/turns.mjs importSession, docs/engine-probes/conversation-socket.md section 10), and the database writes the
// Conversation that holds the session the Engine made, as the person's own with that Agent
// (import_engine_conversation). Only where the Company's Conversations run on the Engine's socket: the Run API refuses a
// turn on an imported session. gtmworks reads nothing of the log and keeps none of it: the session is the Engine's.
// The Engine keeps one import of a foreign session per profile; one already held by another person's Conversation is
// refused to this one.
/** @param {any} db the person's session
 * @param {{company:string,conversation:string,agent:string,source:typeof foreignSources[number],data:Uint8Array}} brought
 * @returns {Promise<ConversationImport>} */
export async function importConversation(db,{company,conversation,agent,source,data}) {
 if(!await turnsOnSocket(db,company)) return {state:'refused',error:'conversationImportOff',status:409};
 const target=await agentEngine(db,{company,agent,presence:true});
 if(target.state==='profileMissing'||target.state==='missing'||target.state==='invalid') return {state:'refused',error:'conversationImportAgentGone',status:target.state==='profileMissing'?409:404};
 if(target.state!=='found') return {state:'refused',error:'conversationImportUnreachable',status:502};
 const imported=await target.engine.turns.import({source,data});
 if(imported.state==='notSession') return {state:'refused',error:'conversationImportNotSession',status:400};
 if(imported.state==='tooLarge') return {state:'refused',error:'conversationImportTooLarge',status:413};
 if(imported.state!=='imported') return {state:'refused',error:'conversationImportUnreachable',status:502};
 const {data:held,error}=await db.rpc('import_engine_conversation',{c:company,conversation,agent,session:imported.session});
 if(!error&&typeof held==='string') return {state:'imported',conversation:held};
 // The Engine's import stays in the Agent's profile even when no Conversation came to hold it: another person's import of
 // the same log may already have been given it again and be held by their Conversation, and the person's own retry is
 // given it again and holds it then.
 if(error?.code==='23505') return {state:'refused',error:'conversationImportTaken',status:409};
 if(error?.code==='42501') return {state:'refused',error:'conversationNotAllowed',status:403};
 if(error?.code==='P0002') return {state:'refused',error:'conversationImportAgentGone',status:404};
 if(error?.code==='55000') return {state:'refused',error:'conversationImportOff',status:409};
 logActionFailure('conversation',new Error('Imported session not held on a Conversation'));
 return {state:'refused',error:'conversationImportFailed',status:500};
}
