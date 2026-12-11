import { call, linkOf, ready, Refused } from './socket.mjs';

// A Team chat message's files (#2084, ADR 0041 item 10), put on the Engine the way docs/engine-probes/team-chat-file.md
// measured on the pinned Engine: a Bot Chat Run takes words only, so each file is written with the Engine's own `file.attach`
// on a socket session that resumed the Bot Chat (the management socket this process holds, as a private Conversation's files
// are), and the Run's words open with the `@file:` line each answered. The Engine reads the file from its own disk for the
// turn, and the chat keeps the line. The file lands in the Agent's own `attachments/` folder, named as the Engine names it (a
// taken name is numbered, never written over); gtmworks keeps no copy, and its bytes pass here only on their way.
// An image goes as a file too: a Run cannot take a picture (`image.attach_bytes` waits for a socket session's next prompt).
// Where each concern of the Conversation lives: docs/conversation-code.md.

/** The `@file:` line the Engine answered, or null for an answer that names none (a reference with a space unquoted is no
 * reference the Engine would read back whole). @param {any} answer */
const refOf=answer=>typeof answer?.ref_text==='string'&&answer.ref_text.startsWith('@file:')&&!/\s/.test(answer.ref_text.replace(/^@file:(`[^`]*`|"[^"]*"|'[^']*')$/,''))?answer.ref_text:null;

/**
 * The files of one Team chat message put on the Engine for the Agent's Bot Chat `session`, in their order. Answers each one's
 * `@file:` line, or `refused` when the Engine took one of them not, `unreachable` when it could not be asked. A file the
 * Engine wrote before a later one failed stays in the Agent's folder: the pinned Engine has no way to take one back.
 * @param {import('../handle.mjs').ProfileConnection} connection
 * @param {{session:string,files:{name:string,type:string,body:Uint8Array}[]}} staged
 * @returns {Promise<{state:'attached',refs:string[]}|{state:'refused'|'unreachable'}>}
 */
export async function attachTeamChatFiles(connection,{session,files}) {
 if(!files.length) return {state:'attached',refs:[]};
 const link=linkOf(connection);
 if(!await ready(link)) return {state:'unreachable'};
 let live;
 try {
  // The Bot Chat resumed on this socket answers a socket session of its own, which `file.attach` takes (the probe's question 2).
  const resumed=await call(link,'session.resume',{session_id:session,profile:connection.profile});
  live=typeof resumed?.session_id==='string'&&resumed.session_id?resumed.session_id:null;
 } catch { return {state:'unreachable'}; }
 if(!live) return {state:'refused'};
 const refs=[];
 for(const file of files) {
  const type=/^[\w.+-]+\/[\w.+-]+$/.test(file.type)?file.type:'application/octet-stream';
  let answer;
  try { answer=await call(link,'file.attach',{session_id:live,data_url:`data:${type};base64,${Buffer.from(file.body).toString('base64')}`,name:file.name}); }
  catch(error) { return {state:error instanceof Refused?'refused':'unreachable'}; }
  const ref=refOf(answer);
  if(!ref) return {state:'refused'};
  refs.push(ref);
 }
 return {state:'attached',refs};
}
