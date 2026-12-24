import { ownReplyFile, readReplyFile } from './reply-files.mjs';
import { generatedFolder } from './engine/handle.mjs';
import { replyMediaKind } from './file-preview.mjs';

// The voice notes a Turn left (#4567), read from its own rows in the Engine's session: gtmworks's plugin answers its
// voice_note tool with the names of the sounds Hermes wrote in the profile's audio folder (lib/engine/gtmworks-plugin/
// voice_note.py), and the words are the ones the call carried. gtmworks keeps neither: every read finds them again, and a
// sound is read where it lies through the Library's guarded read, for whoever may read the chat (lib/reply-files.mjs).

const voiceNoteTool='gtmworks_voice_note';
/** The key of a voice note under its reply: the row of the tool's answer, and the sound's place in it. */
const voiceNoteKey=/^v(\d{1,15})-(\d{1,2})$/;

/** @param {unknown} raw */
const parsed=raw=>{ if(typeof raw!=='string') return raw; try { return JSON.parse(raw); } catch { return null; } };

/** The paths of the sounds a row of the voice note tool names, in its profile's own audio folder; none for any other row, or
 * a note that was not recorded. @param {any} row @param {string} profile @returns {string[]} */
function voiceNotePaths(row,profile) {
 if(row?.role!=='tool'||row.tool_name!==voiceNoteTool) return [];
 const answer=/** @type {any} */(parsed(row.content));
 if(answer?.success!==true||!Array.isArray(answer.voice_note)) return [];
 return answer.voice_note.map((/** @type {unknown} */ name)=>`${generatedFolder(profile,'audio')}/${name}`).filter((/** @type {string} */ path)=>!!ownReplyFile(path,profile));
}

// The words the call carried, whether the Agent called the tool itself or through Hermes's bridge (`tool_call`).
/** @param {any[]} rows @param {unknown} call */
function wordsOf(rows,call) {
 for(const row of rows) for(const each of Array.isArray(parsed(row?.tool_calls))?/** @type {any[]} */(parsed(row.tool_calls)):[]) {
  if(each?.id!==call) continue;
  const args=/** @type {any} */(parsed(each.function?.arguments));
  const inside=each.function?.name===voiceNoteTool?args:/** @type {any} */(parsed(args?.arguments));
  return typeof inside?.text==='string'?inside.text.toWellFormed().trim():'';
 }
 return '';
}

/** The voice notes among a Turn's rows, as files of its reply: each a sound with the words it says (`said`), the words once
 * when a long one came in several sounds. @param {any[]} rows @param {string} profile @param {(row:any)=>number} idOf
 * @returns {import('./conversations').MessageFile[]} */
export const voiceNotes=(rows,profile,idOf)=>rows.flatMap(row=>voiceNotePaths(row,profile).map((path,n)=>{
 const name=path.slice(path.lastIndexOf('/')+1);
 return {id:n,name,...(replyMediaKind(name)==='audio'?{media:/** @type {const} */('audio')}:{}),said:n?'':wordsOf(rows,row.tool_call_id),key:`v${idOf(row)}-${n}`};
}));

/** A reply's files with its Turn's voice notes first; one the reply also named by its path is drawn once, as the note.
 * @template {import('./conversations').MessageFile} File @param {File[]} files @param {import('./conversations').MessageFile[]} notes @returns {(File|import('./conversations').MessageFile)[]} */
export const withVoiceNotes=(files,notes)=>notes.length?[...notes,...files.filter(file=>!notes.some(note=>note.name===file.name))]:files;

/** The sound of the voice note `key` names in a chat's `session`, found again by its row and read through the Library's guarded
 * read; null for a key that is no voice note's. Whoever asks was let into the chat first.
 * @param {any} engine the chat's own Agent's @param {string} session @param {string} key @param {{company:string,idOf:(row:any)=>number,look?:boolean}} how
 * @returns {Promise<Awaited<ReturnType<typeof readReplyFile>>|null>} */
export async function readVoiceNote(engine,session,key,{company,idOf,look}) {
 const named=voiceNoteKey.exec(key);
 if(!named) return null;
 const [,row,n]=named.map(Number);
 const pathsOf=(/** @type {any} */ each)=>voiceNotePaths(each,engine.profile);
 const found=await engine.sessions.find(session,(/** @type {any} */ each)=>idOf(each)===row&&n<pathsOf(each).length,{message:row});
 if(found.state!=='found') return {state:found.state==='missing'?'missing':'notNow'};
 return readReplyFile(engine,pathsOf(found.message)[n],company,{look});
}
