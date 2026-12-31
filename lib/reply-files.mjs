import { generatedFolder, isSharedSpace, workSegments } from './engine/handle.mjs';
import { isAgentProfile, isMainAgentProfile, workFolder } from './agent-toolsets.mjs';
import { replyMediaType } from './file-preview.mjs';
import { sharedSpace } from './shared-skills.mjs';

// The files an Agent hands its person in a reply (#708, ADR 0028). The Agent names each by a `MEDIA:<path>` tag, the
// Engine's own way of naming a file in a reply, with the file's path in its own work folder (`/work/<profile>/…`, or a
// path relative to that folder), or — for a video or an image the Engine generated for it (#1141, #1190) — the path the
// Engine gave it, directly inside the profile's own generated videos or images folder, or a voice note's sound in the
// audio folder Hermes keeps for the profile (#4567), where only the speech Hermes made and a tool's sound count, or what a
// tool saved and named: an MCP tool's image or a picture of its Screen in the profile's picture cache, and an MCP tool's
// file in its document cache, each by the name the tool gives. gtmworks reads the file where it lies, through the Library's
// own guarded read (downloadAgentFile: the work root, or the videos, images, audio, picture or document cache root,
// the folder listed first, up to 25 MB), when its person opens it; no copy is kept. A tag that names anything else
// (another Agent's folder, any other file on the Engine, a `..` or a hidden name), or a file that is not there, is
// named as a file that could not be attached: the person never reads a path.
// The Company's shared folder (#2481) is the Agent's too: the Agents are told to work in `/work/cs-<company>/marketing/`
// (SOUL.md), so a path under `/work/cs-<company>/` is read the same way, on the shared space's own folder of the work
// folder, and is the Company's, never another Agent's. A path in another Agent's own folder is refused, as before.

// The file a tag names, by the Library root it is read through, or null: a path in the Agent's own work folder (an
// absolute one must be under it, a relative one is inside it), a path in the Company's shared space's folder of the work
// folder (`space` names it, #2481), or exactly one name directly inside the profile's own generated videos or images
// folder. Every part is a plain name (workSegments), so nothing outside them is ever asked for.
// How Hermes names the speech it makes (tools/tts_tool.py): the same folder may hold a sound a person sent.
const speechPrefix='tts_';
// How Hermes names what an MCP tool's image (gateway/platforms/base.py cache_image_from_bytes) and a capture of the Screen
// (tools/computer_use/tool.py) are saved as: the same folder also holds the pictures people sent (`upload_*`, `api_*`).
const toolImage=/^(?:img_[0-9a-f]{12}|computer_use_[0-9a-f]{32})\.(?:png|jpg|jpeg|gif|webp|bmp)$/;
// And what an MCP tool's sound and file are saved as (cache_audio_from_bytes, cache_document_from_bytes).
const toolSound=/^audio_[0-9a-f]{12}\.\w{1,5}$/, toolDocument=/^doc_[0-9a-f]{12}_/;
/** Which names of a folder of the profile's are a reply's file; a folder not named here holds no other kind. */
const replyNames=/** @type {Partial<Record<import('./engine/files.mjs').GeneratedRoot,(name:string)=>boolean>>} */({
 audio:name=>name.startsWith(speechPrefix)||toolSound.test(name),toolImages:name=>toolImage.test(name),toolDocuments:name=>toolDocument.test(name)});
/** @param {string} path @param {string} profile @returns {{root:import('./engine/files.mjs').LibraryRoot,folder:string,name:string,space?:string}|null} */
export function ownReplyFile(path,profile) {
 for(const root of /** @type {import('./engine/files.mjs').GeneratedRoot[]} */(['videos','images','audio','toolImages','toolDocuments'])) {
  const generated=`${generatedFolder(profile,root)}/`;
  if(!path.startsWith(generated)) continue;
  const parts=workSegments(path.slice(generated.length));
  const name=parts?.length===1?parts[0]:null;
  if(!name||replyNames[root]?.(name)===false) return null;
  return {root,folder:'',name};
 }
 const shared=/^\/work\/([^/]+)\//.exec(path);
 if(shared&&isSharedSpace(shared[1])) {
  const parts=workSegments(path.slice(shared[0].length));
  if(!parts?.length) return null;
  return {root:'work',folder:parts.slice(0,-1).join('/'),name:/** @type {string} */(parts.at(-1)),space:shared[1]};
 }
 const own=`${workFolder}/${profile}/`;
 const inside=path.startsWith(own)?path.slice(own.length):/^[/~\\]/.test(path)?null:path.replace(/^(\.\/)+/,'');
 const parts=inside===null?null:workSegments(inside);
 if(!parts?.length) return null;
 return {root:'work',folder:parts.slice(0,-1).join('/'),name:/** @type {string} */(parts.at(-1))};
}
/** Whether a place already found is in the Agent's `attachments/` folder of the work folder, which holds the copies of
 * what its people sent it in private Conversations (#3558): nothing in it is handed over where more than that person
 * reads. @param {ReturnType<typeof handedInFile>} at */
export const isAttachmentCopy=at=>at?.root==='work'&&!at.space&&!at.whole&&at.folder.split('/')[0]==='attachments';
/** The same question of a path an Agent wrote. @param {string} profile */
export const inAttachments=profile=>(/** @type {string} */path)=>isAttachmentCopy(ownReplyFile(path,profile));
// A file a worker handed in on a Card with kanban_complete(artifacts=[…]) (#2984), where gtmworks may read it: a path the
// Agent could name in a reply (its own work folder or generated files, the Company's shared space), or a file of the
// Company's work folder outside every Agent's and every space's own folder (`/work/<task>/…`, `/work/<name>.txt`), which a
// worker writes there when its terminal starts at the work folder's root; the Engine's own name for the folder
// (`/opt/data/work/…`) is the same file. Read from the whole work folder (`whole`), its first part can never be a
// profile's or a space's folder, so another Agent's own files stay theirs: named here, never offered, and refused again
// by the Engine's own profile list where the file is read (lib/engine/files.mjs listedFile). Nor can it be another
// Task's own folder (`/work/t_<8 hex>/…`, the Engine's task id), whose Card may have other readers: only the Card's own
// (`card`). Any other path, the Engine's own disk among them, is null: named, never read.
const ownFolder=(/** @type {string} */ name)=>isAgentProfile(name)||isMainAgentProfile(name)||isSharedSpace(name);
// The Engine's own name for the work folder (`/opt/data/work`), which a worker may hand in as well as the sandbox's `/work`.
const engineWork='/opt/data/work';
// The Engine's own name for a Task (hermes_cli/kanban_db.py _new_task_id: `t_` and 8 hex).
const engineTaskId=/^t_[0-9a-f]{8}$/i;
/** @param {string} path @param {string} profile @param {string} card the Card it was handed in on @returns {{root:import('./engine/files.mjs').LibraryRoot,folder:string,name:string,space?:string,whole?:true}|null} */
export function handedInFile(path,profile,card) {
 if(!path.startsWith('/')) return null;
 const inWork=path.startsWith(`${engineWork}/`)?`${workFolder}${path.slice(engineWork.length)}`:path;
 const own=ownReplyFile(inWork,profile);
 if(own) return own;
 if(!inWork.startsWith(`${workFolder}/`)) return null;
 const parts=workSegments(inWork.slice(workFolder.length+1));
 if(!parts?.length||ownFolder(parts[0])||engineTaskId.test(parts[0])&&parts[0]!==card) return null;
 return {root:'work',folder:parts.slice(0,-1).join('/'),name:/** @type {string} */(parts.at(-1)),whole:true};
}
// A file an Agent named by a MEDIA line, read for a person who opens it from where it lies, its Agent's own work folder
// in the Company's work sandbox or its own generated videos or images folder on the Engine, through the Library's
// guarded download (a Card's, #843, and a Conversation's, #880): no copy is kept. A tag naming anything outside those
// folders is missing; the work sandbox stopped, or its Engine not answering or refusing, is a file that cannot be read
// now (`notNow`), never one that is gone. It is served as a raster image, a video or a sound by its name (#2481), else as
// bytes to download. A path in a shared space is read only when it is the space of the Agent's own Company.
/** @param {{profile:string,files:{download:(file:{folder?:unknown,name?:unknown,root?:unknown,space?:unknown,whole?:unknown,look?:unknown})=>Promise<any>}}} agent @param {string} path @param {string|null|undefined} company the Company the Agent is in
 * @param {{look?:boolean}} [how] `look`: whether it is there and its size, with none of its bytes
 * @returns {Promise<{state:'found',name:string,type:string,body:Uint8Array<ArrayBuffer>,size?:number|null}|{state:'missing'|'notNow'|'tooLarge'}>} */
export async function readReplyFile(agent,path,company,how) {
 return readFileAt(agent,ownReplyFile(path,agent.profile),company,how);
}
/** The same read, of a file already found where it may be read (ownReplyFile, handedInFile), or null for none.
 * @param {{profile:string,files:{download:(file:{folder?:unknown,name?:unknown,root?:unknown,space?:unknown,whole?:unknown,look?:unknown})=>Promise<any>}}} agent
 * @param {{root:import('./engine/files.mjs').LibraryRoot,folder:string,name:string,space?:string,whole?:true}|null} at @param {string|null|undefined} company @param {{look?:boolean}} [how]
 * @returns {Promise<{state:'found',name:string,type:string,body:Uint8Array<ArrayBuffer>,size?:number|null}|{state:'missing'|'notNow'|'tooLarge'}>} */
export async function readFileAt(agent,at,company,{look=false}={}) {
 if(!at) return {state:'missing'};
 if(at.space&&(!company||at.space!==sharedSpace(company))) return {state:'missing'};
 return servedFile(await agent.files.download(look?{...at,look}:at),look);
}
/** What the Engine's read of a chat's file is answered as: served as a raster image, a video or a sound by its name, else as
 * bytes to download; `look`: its size alone. @param {any} read @param {boolean} [look]
 * @returns {{state:'found',name:string,type:string,body:Uint8Array<ArrayBuffer>,size?:number|null}|{state:'missing'|'notNow'|'tooLarge'}} */
export function servedFile(read,look=false) {
 if(read.state==='found') return {state:'found',name:read.name,type:replyMediaType(read.name)||'application/octet-stream',body:read.body,...(look?{size:read.size}:{})};
 if(read.state==='tooLarge') return {state:'tooLarge'};
 return {state:read.state==='unreachable'||read.state==='refused'?'notNow':'missing'};
}
