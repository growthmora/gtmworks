import { createHash } from 'node:crypto';
import { workFolder } from '../../agent-toolsets.mjs';
import { libraryName } from '../../library-rules.mjs';
import { deleteAgentFile, downloadAgentFile, listAgentFiles, makeAgentFolder, uploadAgentFile } from '../files.mjs';
import { resumeSession } from './resume.mjs';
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

/** Copies one send found already there and took as its own (a Team chat file or a private Conversation's image with the
 * same bytes), by profile and path, in this process: a refused send never takes back a copy another send adopted
 * (#3622's review). Each with when it was taken (`takes`), as it is of the file there then: once that file is gone, one
 * written under its name is its writer's again (#5302). */
const adopted=new Map(); let takes=0;
// The write (`takes`) that made the file now under each name: a refused send takes back the file it wrote, never one with the
// same bytes another send wrote there after it was gone (#5302).
const writes=new Map();
// Copies a refused send is taking back now: never adopted meanwhile, so the check and the delete cannot be split by an
// adoption (#3622's review). A send that finds one being taken back writes a numbered copy of its own instead.
const removing=new Set();
// How many times each copy was taken back: a send whose read of it overlapped a removal does not adopt it.
const removals=new Map();
const adoptedKey=(/** @type {string} */ profile,/** @type {string} */ path)=>`${profile}\n${path}`;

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

/** A copy's refusal as the send's: what the Library would never take is `refused`, a sandbox or an Engine that did not
 * answer is `unreachable`. @param {string} state */
const copyState=state=>['invalid','missing','tooLarge','exists'].includes(state)?'refused':'unreachable';

/**
 * One file's bytes into the Agent's own `attachments/` folder of the work folder (made by the caller). A copy already there
 * that holds the same bytes is this file's copy, the one an earlier staging of the same send left (a staging lost to a
 * restart or an eviction, or one that failed on a later file, #3269): its path is answered and no second copy is written.
 * The Engine numbers its own file anew on such a staging, so the copy is looked for under the name the Member gave and its
 * numbered names as well as the Engine's: the folder is listed once, and only a file of the same size is read, in the
 * sandbox, and its SHA-256 compared; nothing is written over it. With none, the copy is made under the Engine's name, a name
 * already there numbered, never written over. Answers the path the Agent's tools open it at.
 * @param {import('../handle.mjs').ProfileConnection} connection @param {{kept:string,given:string}} names the Engine's, the Member's
 * @param {Uint8Array} body
 * `made` says whether this call wrote the file, or found it already there.
 * @returns {Promise<{state:'copied',path:string,made:boolean,write?:number}|{state:'refused'|'unreachable'}>}
 */
async function copyToWork(connection,{kept,given},body) {
 const pathOf=(/** @type {string} */ named)=>`${workFolder}/${connection.profile}/${teamChatFolder}/${named}`;
 const begun=takes;
 const sizes=await listedSizes(connection);
 const looked=new Set([kept,...Array.from({length:mostNumbered},(_,n)=>numbered(given,n+1))]);
 for(const named of looked) {
  // A copy being taken back, or taken back while it was read, is not this send's: it writes one of its own (#3622's review).
  const key=adoptedKey(connection.profile,pathOf(named)); const seen=removals.get(key)??0;
  if(sizes.get(named)===body.byteLength&&!removing.has(key)&&await holdsBytes(connection,named,body)&&!removing.has(key)&&(removals.get(key)??0)===seen) { adopted.set(key,++takes); return {state:'copied',path:pathOf(named),made:false}; }
 }
 for(let n=1;n<=mostNumbered;n++) {
  const named=numbered(kept,n);
  if(!libraryName(named)) return {state:'refused'};
  const write=++takes;
  const written=await uploadAgentFile(connection,{folder:teamChatFolder,name:named,body});
  if(written.state==='uploaded') {
   // The name was free, so a file taken there before this send is gone. One taken since may be this very copy, and stays taken.
   const key=adoptedKey(connection.profile,pathOf(named)); if((adopted.get(key)??Infinity)<=begun) adopted.delete(key);
   writes.set(key,Math.max(writes.get(key)??0,write));
   return {state:'copied',path:pathOf(named),made:true,write};
  }
  if(written.state!=='exists') return {state:copyState(written.state)};
 }
 return {state:'refused'};
}

/** The size of each file directly in the work folder's `attachments/`, by name (a folder is left out); a folder that
 * could not be listed is an empty map, and the copy is made as it was before #3269. @param {any} connection */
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
 * Files copied into the Agent's own `attachments/` folder of the work folder, through the same guarded copy as a Team chat
 * message's (copyToWork): a private Conversation's images (#3558), which the Engine stages for the model to see on its own
 * disk only. The folder is made once; answers the path each one's tools open it at, in order, and the names this call
 * wrote (`made`: a copy found already there, an earlier message's, is not one), or why none could be. A copy that fails
 * takes back the ones this call wrote before it (#3612, Omar: a refused send's new copies are removed).
 * @param {import('../handle.mjs').ProfileConnection} connection @param {{name:string,body:Uint8Array}[]} files
 * Each copy it wrote is named with the SHA-256 of its bytes, so taking it back removes only that very file.
 * @returns {Promise<{state:'copied',paths:string[],made:{name:string,digest:string,write?:number}[]}|{state:'refused'|'unreachable'}>}
 */
export async function copyFilesToWork(connection,files) {
 if(!files.length) return {state:'copied',paths:[],made:[]};
 const folder=await makeAgentFolder(connection,{folder:'',name:teamChatFolder});
 if(folder.state!=='made'&&folder.state!=='exists') return {state:copyState(folder.state)};
 const paths=[]; /** @type {{name:string,digest:string,write?:number}[]} */ const made=[];
 for(const file of files) {
  const named=workName(null,file.name);
  const copied=await copyToWork(connection,{kept:named,given:named},file.body);
  if(copied.state!=='copied'||!('path' in copied)) { await removeWorkCopies(connection,made); return {state:copied.state==='copied'?'unreachable':copied.state}; }
  paths.push(copied.path);
  if(copied.made) made.push({name:copied.path.split('/').at(-1)??'',digest:digestOf(file.body),write:copied.write});
 }
 return {state:'copied',paths,made};
}

/**
 * The copies a send wrote into the Agent's `attachments/` folder taken back when the send did not go (#3612): only copies
 * this send wrote are given, never one it found already there. One that another send has since adopted is kept, and so is
 * a file that no longer holds the bytes this send wrote (someone put another file under its name since): only the very
 * file this send wrote is removed (#3622's review). Best effort: one gone already stays gone.
 * @param {import('../handle.mjs').ProfileConnection} connection @param {{name:string,digest:string,write?:number}[]} copies
 */
export async function removeWorkCopies(connection,copies) {
 for(const {name,digest,write} of copies) {
  const key=adoptedKey(connection.profile,`${workFolder}/${connection.profile}/${teamChatFolder}/${name}`);
  const another=()=>write!==undefined&&writes.get(key)!==write;
  if(!name||adopted.has(key)||removing.has(key)||another()) continue;
  // Marked before the read, and adopted checked again just before the delete, with no wait between that check and it.
  removing.add(key);
  try {
   const read=await downloadAgentFile(connection,{folder:teamChatFolder,name}).catch(()=>null);
   if(read?.state!=='found'||digestOf(read.body)!==digest||adopted.has(key)||another()) continue;
   removals.set(key,(removals.get(key)??0)+1);
   await deleteAgentFile(connection,{folder:teamChatFolder,name,root:'work'}).catch(()=>null);
  } finally { removing.delete(key); }
 }
}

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
  const resumed=await resumeSession(link,session,connection.profile);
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
  const copied=await copyToWork(connection,{kept:workName(answer,file.name),given:workName(null,file.name)},file.body);
  if(copied.state!=='copied') return {state:copied.state};
  refs.push(ref); paths.push(copied.path);
 }
 return {state:'attached',refs,paths};
}
