import { workSegments } from './engine/handle.mjs';
import { workFolder } from './agent-toolsets.mjs';
import { pictureType } from './file-preview.mjs';

// The files an Agent hands its person in a reply (#708, ADR 0028). The Agent names each by a `MEDIA:<path>` tag, the
// Engine's own way of naming a file in a reply, with the file's path in its own work folder (`/work/<profile>/…`, or a
// path relative to that folder). gtmworks reads the file where it lies, through the Library's own guarded read
// (downloadAgentFile: the work root, the folder listed first, up to 25 MB), when its person opens it; no copy is kept. A
// tag that names anything else (another Agent's folder, the Engine's own files, a `..` or a hidden name), or a file
// that is not there, is named as a file that could not be attached: the person never reads a path.

// The file a tag names inside the Agent's own work folder, or null: an absolute path must be under the Agent's own
// folder, and every part is a plain name (workSegments), so nothing outside it is ever asked for.
/** @param {string} path @param {string} profile @returns {{folder:string,name:string}|null} */
export function ownWorkFile(path,profile) {
 const own=`${workFolder}/${profile}/`;
 const inside=path.startsWith(own)?path.slice(own.length):/^[/~\\]/.test(path)?null:path.replace(/^(\.\/)+/,'');
 const parts=inside===null?null:workSegments(inside);
 if(!parts?.length) return null;
 return {folder:parts.slice(0,-1).join('/'),name:/** @type {string} */(parts.at(-1))};
}
// A file an Agent named by a MEDIA line, read for a person who opens it from where it lies, its Agent's own work folder in
// the Company's work sandbox, through the Library's guarded download (a Card's, #843, and a Conversation's, #880): no
// copy is kept. A tag naming anything outside that folder is missing; the work sandbox stopped, or its Engine not
// answering or refusing, is a file that cannot be read now (`notNow`), never one that is gone. It is served as a raster
// image by its name, else as bytes to download.
/** @param {{profile:string,files:{download:(file:{folder?:unknown,name?:unknown,root?:unknown})=>Promise<any>}}} agent @param {string} path
 * @returns {Promise<{state:'found',name:string,type:string,body:Uint8Array<ArrayBuffer>}|{state:'missing'|'notNow'|'tooLarge'}>} */
export async function readAgentWorkFile(agent,path) {
 const at=ownWorkFile(path,agent.profile);
 if(!at) return {state:'missing'};
 const read=await agent.files.download({...at,root:'work'});
 if(read.state==='found') return {state:'found',name:read.name,type:pictureType(read.name)||'application/octet-stream',body:read.body};
 if(read.state==='tooLarge') return {state:'tooLarge'};
 return {state:read.state==='unreachable'||read.state==='refused'?'notNow':'missing'};
}
