import { createHash } from 'node:crypto';
import { workFolder } from '../../agent-toolsets.mjs';
import { libraryName } from '../../library-rules.mjs';
import { downloadAgentFile, listAgentFiles, makeAgentFolder, uploadAgentFile } from '../files.mjs';
import { call, linkOf, ready, Refused } from './socket.mjs';

// A Team chat message's files (#2084, ADR 0041 item 10), put on the Engine the way docs/engine-probes/team-chat-file.md
// measured on the pinned Engine: a Bot Chat Run takes words only, so each file is written with the Engine's own `file.attach`
// on a socket session that resumed the Bot Chat (the management socket this process holds, as a private Conversation's files
// are), and the Run's words open with the `@file:` line each answered. The Engine reads the file from its own disk for the
// turn, and the chat keeps the line. The file lands in the Agent's own `attachments/` folder, named as the Engine names it (a
// taken name is numbered, never written over); gtmworks keeps no copy, and its bytes pass here only on their way.
// An image goes as a file too: a Run cannot take a picture (`image.attach_bytes` waits for a socket session's next prompt).
//
// The Engine's disk is not where the Agent's tools look (#3255): they run in the Work sandbox, which sees `/work` only
// (scripts/engine-managed.yml `ssh_sync_files: false`), so a binary file the Engine names by its place on its own disk is
// one the Agent cannot open. Each file is therefore also written, with the same bytes, into the Agent's own folder of the
// Company's work folder, `/work/<profile>/attachments/<name>`, through the plugin's guarded Library upload
// (gtmworks-plugin/library.py, the write `generated.py` uses for a generated image): in the sandbox, as the profile's own
// ssh user, never through a link and never over a file already there (a taken name is numbered; one that already holds the
// same bytes, left by an earlier staging of the same send, is read and reused, #3269). The path answered for
// each is the one the Run's words give the Agent (lib/team-chat-words.mjs withWorkCopies). Only the files of this send are
// written, never a path the message names; a copy that fails stops the send, so no turn starts with a file it cannot open.
// Where each concern of the Conversation lives: docs/conversation-code.md.

/** The folder of the Agent's work folder a Team chat message's files are copied into. */
const teamChatFolder='attachments';
// How many numbered names a copy tries when the Engine's name is already taken in the work folder.
const mostNumbered=20;

/** The `@file:` line the Engine answered, or null for an answer that names none (a reference with a space unquoted is no
 * reference the Engine would read back whole). @param {any} answer */
const refOf=answer=>typeof answer?.ref_text==='string'&&answer.ref_text.startsWith('@file:')&&!/\s/.test(answer.ref_text.replace(/^@file:(`[^`]*`|"[^"]*"|'[^']*')$/,''))?answer.ref_text:null;

/** The name the Engine kept a file under, held to the Library's rule for a name: a character the rule refuses becomes `_`,
 * a leading dot goes, and a name over 128 characters keeps its end. @param {any} answer @param {string} given */
export function workName(answer,given) {
 const named=typeof answer?.name==='string'&&answer.name?answer.name:typeof answer?.path==='string'?answer.path.split('/').at(-1)??'':given;
 const plain=String(named).replace(/[/:\\\u0000-\u001f\u007f]/g,'_').replace(/^\.+/,'').trim()||'attachment';
 if(plain.length<=128) return plain;
 const dot=plain.lastIndexOf('.'); const suffix=dot>0&&plain.length-dot<=16?plain.slice(dot):'';
 return plain.slice(0,128-suffix.length)+suffix;
}

/** `name` numbered: `brief.txt`, then `brief-2.txt`, `brief-3.txt`, kept within the Library's 128 characters.
 * @param {string} name @param {number} n */
const numbered=(name,n)=>{
 if(n<2) return name;
 const dot=name.lastIndexOf('.'); const stem=dot>0?name.slice(0,dot):name; const suffix=dot>0?name.slice(dot):'';
 const mark=`-${n}`;
 return `${stem.slice(0,128-suffix.length-mark.length)}${mark}${suffix}`;
};

/** The Engine's name for a file without the number the Engine gave it: a file staged again (#3269) is numbered in the
 * Engine's own `attachments/` folder, which already holds the first staging's file, and the copy in the work folder is
 * looked for from the name the Member gave, so the first staging's copy is found. A name the Engine changed otherwise is
 * kept. @param {string} kept @param {string} given */
const unnumbered=(kept,given)=>{
 const mark=/-(\d+)(?=\.[^.]*$|$)/.exec(kept);
 const n=mark?Number(mark[1]):0;
 return n>=2&&numbered(given,n)===kept?given:kept;
};

/** A copy's refusal as the send's: what the Library would never take is `refused`, a sandbox or an Engine that did not
 * answer is `unreachable`. @param {string} state */
const copyState=state=>['invalid','missing','tooLarge','exists'].includes(state)?'refused':'unreachable';

/**
 * One file's bytes into the Agent's own `attachments/` folder of the work folder (made by the caller); a name already
 * there is numbered, never written over. A file of that name that already holds the same bytes is this file's copy, the
 * one an earlier staging of the same send left (a staging lost to a restart or an eviction, or one that failed on a later
 * file, #3269): its path is answered and no second copy is written. Whether it holds them is read through the Library, in
 * the sandbox, and nothing is written over it: the folder is listed once, and only a file of the same size is read and its
 * SHA-256 compared. Answers the path the Agent's tools open it at.
 * @param {import('../handle.mjs').ProfileConnection} connection @param {string} name @param {Uint8Array} body
 * @returns {Promise<{state:'copied',path:string}|{state:'refused'|'unreachable'}>}
 */
async function copyToWork(connection,name,body) {
 /** @type {Map<string,number|null>|null} each file's size in the folder, listed at the first taken name */
 let sizes=null;
 for(let n=1;n<=mostNumbered;n++) {
  const named=numbered(name,n);
  if(!libraryName(named)) return {state:'refused'};
  const path=`${workFolder}/${connection.profile}/${teamChatFolder}/${named}`;
  const written=await uploadAgentFile(connection,{folder:teamChatFolder,name:named,body});
  if(written.state==='uploaded') return {state:'copied',path};
  if(written.state!=='exists') return {state:copyState(written.state)};
  sizes??=await listedSizes(connection);
  if(sizes.get(named)===body.byteLength&&await holdsBytes(connection,named,body)) return {state:'copied',path};
 }
 return {state:'refused'};
}

/** The size of each file directly in the work folder's `attachments/`, by name (a folder is left out), and a
 * folder that could not be listed is an empty map, so every taken name is numbered as before. @param {any} connection */
async function listedSizes(connection) {
 const listed=await listAgentFiles(connection,teamChatFolder);
 return new Map((listed.entries??[]).filter(entry=>!entry.isFolder).map(entry=>[entry.name,entry.size??null]));
}

/** Whether the file `name` of the work folder's `attachments/` holds exactly `body`, read in the sandbox.
 * @param {any} connection @param {string} name @param {Uint8Array} body */
async function holdsBytes(connection,name,body) {
 const read=await downloadAgentFile(connection,{folder:teamChatFolder,name});
 return read.state==='found'&&digestOf(read.body)===digestOf(body);
}
const digestOf=(/** @type {Uint8Array} */ bytes)=>createHash('sha256').update(bytes).digest('hex');

/**
 * The files of one Team chat message put on the Engine for the Agent's Bot Chat `session`, in their order, and copied into
 * the Agent's work folder. Answers each one's `@file:` line and the path its tools open it at, or `refused` when the Engine
 * or the work folder took one of them not, `unreachable` when either could not be asked. A file the Engine or the work folder
 * took before a later one failed stays there: the pinned Engine has no way to take one back.
 * @param {import('../handle.mjs').ProfileConnection} connection
 * @param {{session:string,files:{name:string,type:string,body:Uint8Array}[]}} staged
 * @returns {Promise<{state:'attached',refs:string[],paths:string[]}|{state:'refused'|'unreachable'}>}
 */
export async function attachTeamChatFiles(connection,{session,files}) {
 if(!files.length) return {state:'attached',refs:[],paths:[]};
 const link=linkOf(connection);
 if(!await ready(link)) return {state:'unreachable'};
 let live;
 try {
  // The Bot Chat resumed on this socket answers a socket session of its own, which `file.attach` takes (the probe's question 2).
  const resumed=await call(link,'session.resume',{session_id:session,profile:connection.profile});
  live=typeof resumed?.session_id==='string'&&resumed.session_id?resumed.session_id:null;
 } catch { return {state:'unreachable'}; }
 if(!live) return {state:'refused'};
 // The folder is made once for the send; one already there is the same folder.
 const folder=await makeAgentFolder(connection,{folder:'',name:teamChatFolder});
 if(folder.state!=='made'&&folder.state!=='exists') return {state:copyState(folder.state)};
 const refs=[]; const paths=[];
 for(const file of files) {
  const type=/^[\w.+-]+\/[\w.+-]+$/.test(file.type)?file.type:'application/octet-stream';
  let answer;
  try { answer=await call(link,'file.attach',{session_id:live,data_url:`data:${type};base64,${Buffer.from(file.body).toString('base64')}`,name:file.name}); }
  catch(error) { return {state:error instanceof Refused?'refused':'unreachable'}; }
  const ref=refOf(answer);
  if(!ref) return {state:'refused'};
  // The name the Member gave, held to the same rule, is where a copy of an earlier staging is looked for first.
  const given=workName(null,file.name);
  const copied=await copyToWork(connection,unnumbered(workName(answer,file.name),given),file.body);
  if(copied.state!=='copied') return {state:copied.state};
  refs.push(ref); paths.push(copied.path);
 }
 return {state:'attached',refs,paths};
}
