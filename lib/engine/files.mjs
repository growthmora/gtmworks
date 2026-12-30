import { workFolder } from '../agent-toolsets.mjs';
import { isOlder, markOlder } from './older-plugin.mjs';
import { engineRequest } from './transport.mjs';
import { downloadTime } from './sessions.mjs';
import { agentName, boundedJson, manage, query, reachable, refusal } from './wire.mjs';
import { heldName, libraryName, libraryUploadLimit } from '../library-rules.mjs';
import { pictureType } from '../file-preview.mjs';
import { createHash } from 'node:crypto';

// The Library of an Agent (#194) reads one named folder through the Engine's dashboard file routes, and never copies a
// file into gtmworks. It has two roots (#353), each a name gtmworks chooses and never a path segment a browser sends, so
// a work folder called `images` is still a folder of `work` and cannot collide with the images root.
//
// `work` is the Agent's own folder in its Company's work folder (#395, ADR 0018): `/work/<profile>` in the work sandbox,
// where every command of that Agent starts (#393, sandbox/work-shell) and where its file tools write. Every Agent of the
// Company can read and change all of the work folder; the Library opens on the Agent's own part of it. The Engine sees
// the same volume read-only at `/opt/data/work` (scripts/engine-template.yml), inside the dashboard's managed files root
// (`/opt/data`, hermes_cli/web_server_files.py _managed_files_policy), so a folder is listed by the Engine with each
// entry's size and time and the path it resolves to. A file's bytes are never read through that mount: what the work
// folder holds is written by whoever talks to an Agent, so a link swapped in between the listing and the read would
// resolve on the Engine's own disk (another Agent's memory, a private Conversation). They are read through the profile's
// ssh workspace instead (v0.23.0 /api/fs/read-text and /api/fs/download with `profile`, hermes_cli/ssh_workspace_fs.py),
// inside the sandbox, where a link reaches nothing an Agent's own terminal cannot.
//
// `images` is where the Engine writes a generated image (`agent/provider_media.py`: GENERATED_SUBDIR under the
// profile's cache_dir, outside the folders the gateway sweeps), on the Engine's own disk, where no Agent writes: it is
// listed and read through the managed files routes (/api/files, /api/files/download), never through the ssh workspace,
// which holds none of the Engine's files.
// `videos` is where the Engine writes a generated video (#1141; `agent/video_gen_provider.py` `save_url_video`, kind
// `cache/generated/videos` under the profile's home, docs/engine-probes/toolsets.md): the same kind of folder as
// `images`, on the Engine's own disk where no Agent writes, and read the same way and under the same guards.
// `audio` is where Hermes keeps the speech it makes for a profile (#4567; tools/tts_tool.py, `cache/audio` under the
// profile's home): the same kind of folder again, read the same way, for a voice note a chat holds
// (lib/reply-voice-notes.mjs) or a Routine or a Card hands over (lib/reply-files.mjs); the Library's own page lists none of it.
// `toolDocuments` is its document cache (`cache/documents`), where a file an MCP tool returns is saved and named to the
// Agent; it too is read for a reply's file alone, and so is the sound such a tool returns, from `audio`.
// `toolImages` is Hermes's picture cache (`cache/images` under the profile's home), where an MCP tool's image and a picture
// of the Agent's Screen are saved and named to the Agent. It also holds pictures people sent, so it is read for a reply's
// file alone, by the names those two tools give (lib/reply-files.mjs), and no route of the Library's takes it as a root.
// The sandbox's path is the one every Agent's start folder is pinned under (lib/agent-toolsets.mjs).
const engineWork='/opt/data/work'; const sandboxWork=workFolder;
// The folders the Engine writes a generated file into, each under the profile's home, by the Library root that reads
// it. None is ever named by a browser: the root's name is, and gtmworks builds the path.
const generatedFolders={images:'cache/generated/images',videos:'cache/generated/videos',audio:'cache/audio',toolImages:'cache/images',toolDocuments:'cache/documents'};
/** @typedef {'work'|'images'|'videos'|'audio'|'toolImages'|'toolDocuments'} LibraryRoot */
/** @typedef {Exclude<LibraryRoot,'work'>} GeneratedRoot */
// A Library root, by name: `work` unless the caller names one. Anything else is null — refused before the Engine is
// asked, so no other folder of a profile is ever read through the Library.
/** @param {unknown} raw @returns {LibraryRoot|null} */
export function libraryRoot(raw) {
 if(raw===undefined) return 'work';
 return raw==='work'||raw==='images'||raw==='videos'||raw==='audio'||raw==='toolImages'||raw==='toolDocuments'?raw:null;
}
// Where the Engine writes a profile's generated files of one kind (`images`, `videos` or `audio`), as the path it hands an Agent
// for one (`video_generate` returns it; a generated image is saved there the same way): the profile's home under the
// Engine's profiles folder (`<HERMES_HOME>/profiles/<profile>`, HERMES_HOME being /opt/data as the work folder's mount
// is). A reply's `MEDIA:` line naming a file directly inside it is that Agent's own image or video
// (lib/reply-files.mjs, #1141, #1190); the file itself is still read through the root of that name, which asks the
// Engine for the home.
/** @param {string} profile @param {GeneratedRoot} kind */
export const generatedFolder=(profile,kind)=>`/opt/data/profiles/${profile}/${generatedFolders[kind]}`;
// Whether the Company's work sandbox answers (#398): one read of the Engine's own ssh workspace, the backend its Agents'
// terminal, files and code run in. A folder the sandbox holds lists; a sandbox that is not running answers the Engine's
// 503 (`SSH workspace is unavailable`), a 502 when its dial fails, or a listing with an error instead of entries. No
// polling and no retry: the next page or command reads it again. `unreachable` is the Engine itself not answering (which
// Settings names separately), `refused` its key.
/** @param {{address:string,key:string,managementAddress?:string}|null} connection @returns {Promise<{state:'running'|'notRunning'|'refused'|'unreachable'}>} */
export async function readWorkSandbox(connection) {
 if(!connection||!reachable(connection)) return {state:'unreachable'};
 try {
  // The page that reads it waits for it, so it gets the management reads' own 5 s, not more.
  const {response,result}=await manage(connection,`/api/fs/list?path=${encodeURIComponent(sandboxWork)}`);
  if([502,503].includes(response.status)) return {state:'notRunning'};
  if(!response.ok) return {state:refusal(response)};
  if(typeof result?.error==='string'&&result.error) return {state:'notRunning'};
  return Array.isArray(result?.entries)?{state:'running'}:{state:'unreachable'};
 } catch { return {state:'unreachable'}; }
}
// A file gtmworks serves as an attachment is read to its end, up to this size: a longer one is refused, never held.
const libraryLimit=libraryUploadLimit;
// The preview's first part, as the Engine's own read-text cuts it (files.py _FS_TEXT_PREVIEW_MAX_BYTES).
export const previewLimit=512*1024;

// A folder or file inside the work folder is named by a relative path of plain segments: no absolute path, no `..`, no
// hidden name, no backslash and no NUL, at most eight names of 128 characters each. '' is the work folder
// itself. Anything else is refused here, before the Engine is asked (null).
/** @param {unknown} raw @returns {string[]|null} */
export function workSegments(raw) {
 if(raw===undefined||raw==='') return [];
 if(typeof raw!=='string'||raw.length>512) return null;
 const parts=raw.split('/');
 if(parts.length>8) return null;
 for(const part of parts) if(!heldName(part)) return null;
 return parts;
}
// The Company's shared space is a profile of its own, `cs-<company id without dashes>` (lib/shared-skills.mjs sharedSpace),
// and its folder of the work folder is where the Agents put what they share (`/work/cs-<company>/marketing/`). A `space`
// a caller names is read only when it is exactly that shape; the caller checks it is its own Company's.
const spaceName=/^cs-[0-9a-f]{32}$/;
/** @param {unknown} raw @returns {boolean} */
export const isSharedSpace=raw=>typeof raw==='string'&&spaceName.test(raw);
const folderOf=path=>path.slice(0,path.lastIndexOf('/'));
/** @param {unknown} mtime @returns {string|null} */
const fileTime=mtime=>Number.isFinite(mtime)&&/** @type {number} */(mtime)>0?new Date(/** @type {number} */(mtime)*1000).toISOString():null;
// The Engine path a root starts at for the profile this connection is bound to. The profile must be one the Engine's
// own profile list names (v0.23.0 web_routers/profiles.py 84-92): the images and videos roots are inside its home, and
// the work root is the profile's own folder of the work folder. gtmworks builds the path it asks about and never takes one from a
// browser.
// With a `space`, the work root is the Company's shared space's folder of the work folder instead of the profile's own:
// the sandbox is the Company's, so the profile's key reads both, and the profile must still be one the Engine holds.
// `whole` is the Company's work folder itself (#2984): a file a worker handed in on a Card from outside every Agent's
// folder (`/work/<task>/…`). Its first folder is never a profile's the Engine names, nor a shared space's (listedFile),
// whatever the caller asked, so another Agent's own files stay theirs.
/** @param {any} connection @param {LibraryRoot} root @param {string} [space] @param {boolean} [whole] */
async function rootPath(connection,root,space,whole=false) {
 const home=await profileHome(connection);
 if(home.state!=='found') return home;
 return {state:'found',path:root==='work'?whole?engineWork:`${engineWork}/${space??connection.profile}`:`${home.path}/${generatedFolders[root]}`,profiles:home.names};
}
// The profile's home on the Engine, as the Engine's own profile list names it.
/** @param {any} connection @returns {Promise<{state:'found',path:string}|{state:string,path:null}>} */
async function profileHome(connection) {
 if(!agentName.test(connection.profile)) return {state:'missing',path:null,names:[]};
 const {response,result}=await manage(connection,'/api/profiles');
 if(!response.ok) return {state:refusal(response),path:null,names:[]};
 const profiles=Array.isArray(result?.profiles)?result.profiles:[];
 const found=profiles.find(profile=>profile?.name===connection.profile);
 const home=typeof found?.path==='string'?found.path.replace(/\/+$/,''):'';
 // Every profile the Engine names: their folders of the work folder are theirs, never read from the whole folder.
 const names=profiles.map(profile=>profile?.name).filter(name=>typeof name==='string');
 return home.startsWith('/')?{state:'found',path:home,names}:{state:'missing',path:null,names:[]};
}
// One folder of a root, as `/api/files?path=` reports it (v0.23.0 web_routers/files.py 616 with
// web_server_files.py _managed_file_entry): a name, whether it is a folder, its size, its time and the path it resolves
// to. An entry the Engine resolved outside this folder is a link out of it, and is neither listed nor read. The folder
// the Engine resolved must be the one gtmworks asked for — a root, or a folder inside it, that is a link somewhere else is
// not this Agent's Library at all (missing) — and no entry is used before that check. `unmade` says the Engine has no
// such folder at all (404) rather than a folder that is a link.
/** @param {any} connection @param {string} base @param {string[]} segments */
async function readFolder(connection,base,segments,named=/** @param {string} name */name=>workSegments(name)?.length===1) {
 const target=[base,...segments].join('/');
 const {response,result}=await manage(connection,`/api/files?path=${encodeURIComponent(target)}`);
 if(response.status===404) return {state:'missing',entries:null,folder:null,unmade:true};
 if(!response.ok) return {state:refusal(response),entries:null,folder:null,unmade:false};
 if(!Array.isArray(result?.entries)) return {state:'unreachable',entries:null,folder:null,unmade:false};
 const folder=typeof result.path==='string'?result.path.replace(/\/+$/,''):'';
 if(folder!==target) return {state:'missing',entries:null,folder:null,unmade:false};
 const entries=[]; const own=new Set();
 for(const entry of result.entries) {
  const name=entry?.name; const at=typeof entry?.path==='string'?entry.path.replace(/\/+$/,''):'';
  if(typeof name!=='string'||!named(name)) continue;
  if(entry.broken_link===true||!at||folderOf(at)!==folder) continue;
  const isFolder=entry.is_directory===true;
  const size=!isFolder&&Number.isSafeInteger(entry.size)&&entry.size>=0?entry.size:null;
  entries.push({name,isFolder,size,time:isFolder?null:fileTime(entry.mtime)});
  // The entries that are themselves, not a link to another entry of the same folder: the Engine resolves a link before it
  // deletes (docs/engine-probes/library-writes.md), so only these may be deleted.
  if(at===`${folder}/${name}`) own.add(name);
 }
 return {state:'found',entries,folder,unmade:false,own};
}
// The empty answer a Library root gives when the Engine has no such folder yet: the generated images folder is made with
// the first image (#353), the generated videos folder with the first video (#1141), and an Agent's own work folder with its first command (#395, sandbox/work-shell), so a profile
// with neither reads as the empty folder it is rather than a missing one. A folder that is a link somewhere else is
// still missing — only the Engine's own 404 of a root itself is empty.
const unmadeRoot=(segments,read)=>!segments.length&&read.unmade===true;
/** @param {any} connection @param {unknown} [folder] @param {unknown} [root] @param {unknown} [space] the Company's shared space, for its work root */
export async function listAgentFiles(connection,folder='',root='work',space=undefined) {
 const segments=workSegments(folder); const at=libraryRoot(root);
 if(!segments||!at||space!==undefined&&(at!=='work'||!isSharedSpace(space))) return {state:'invalid',entries:null};
 if(!reachable(connection)) return {state:'unreachable',entries:null};
 try {
  const base=await rootPath(connection,at,/** @type {string|undefined} */(space));
  if(base.state!=='found') return {state:base.state,entries:null};
  const read=await readFolder(connection,base.path,segments);
  if(unmadeRoot(segments,read)) return {state:'found',entries:[]};
  return {state:read.state,entries:read.entries};
 } catch { return {state:'unreachable',entries:null}; }
}
// A download is read to its end, up to the size gtmworks serves; null when it is longer than that. With `cut`, a body
// longer than the limit is its first `limit` bytes instead: an Engine that ignores a Range still sends no more than that.
/** @param {Response} response @param {number} [limit] @param {boolean} [cut] */
export async function boundedBytes(response,limit=libraryLimit,cut=false) {
 const reader=response.body?.getReader(); if(!reader) return new Uint8Array(0);
 const chunks=[]; let size=0;
 for(;;) {
  const {done,value}=await reader.read();
  if(done) break;
  if(size+value.byteLength>limit) {
   await reader.cancel().catch(()=>{});
   if(!cut) return null;
   chunks.push(value.subarray(0,limit-size)); size=limit; break;
  }
  size+=value.byteLength;
  chunks.push(value);
 }
 const body=new Uint8Array(size); let at=0; for(const chunk of chunks) { body.set(chunk,at); at+=chunk.byteLength; }
 return body;
}
// One file of a root, named by its folder and its own name: the folder is listed first, so a name the folder no longer
// holds, a folder itself and a link out of the folder are refused before the Engine is asked for the file. The path guard
// runs over both names, and the root over its own closed list, before anything is asked. States: found (the entry, and
// where its bytes are read: the Engine's own path for the images and videos roots, the sandbox's path for the work
// root), invalid, missing, refused (the key) or unreachable.
/** @param {any} connection @param {{folder?:unknown,name?:unknown,root?:unknown,space?:unknown,whole?:unknown}} file */
async function listedFile(connection,{folder='',name,root='work',space=undefined,whole=false}={}) {
 const segments=workSegments(folder); const one=workSegments(name); const at=libraryRoot(root);
 if(!segments||!one||one.length!==1||!at) return {state:'invalid'};
 if(space!==undefined&&(at!=='work'||!isSharedSpace(space))) return {state:'invalid'};
 if(whole!==false&&(whole!==true||at!=='work'||space!==undefined)) return {state:'invalid'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const base=await rootPath(connection,at,/** @type {string|undefined} */(space),whole===true);
  if(base.state!=='found') return {state:base.state};
  if(whole===true&&segments.length&&(base.profiles?.includes(segments[0])||isSharedSpace(segments[0]))) return {state:'missing'};
  const read=await readFolder(connection,base.path,segments);
  if(read.state!=='found') return {state:read.state};
  const entry=read.entries.find(item=>item.name===name);
  if(!entry) return {state:'missing'};
  if(entry.isFolder) return {state:'invalid'};
  const path=at!=='work'?`${read.folder}/${name}`:whole===true?[sandboxWork,...segments,name].join('/'):[sandboxWork,space??connection.profile,...segments,name].join('/');
  return {state:'found',entry,root:at,path};
 } catch { return {state:'unreachable'}; }
}
// The bytes of a listed file: from the profile's ssh workspace for the work root, from the Engine's managed files for
// the images and videos roots and any other file on the Engine's own disk (`engine`: a person's image, readPersonImage).
// The answer is the response, its body unread.
/** @param {any} connection @param {{root:LibraryRoot|'engine',path:string}} listed @param {Record<string,string>} [headers] */
const fetchFile=(connection,listed,headers={})=>engineRequest(connection,{listener:'management',path:listed.root==='work'
 ?`/api/fs/download?path=${encodeURIComponent(listed.path)}&profile=${encodeURIComponent(connection.profile)}`
 :`/api/files/download?path=${encodeURIComponent(listed.path)}`,
 headers,deadline:downloadTime,signal:AbortSignal.timeout(downloadTime),stream:true});
// What a file read that is not a success means. The Engine refuses a path that resolves outside the root it reads under,
// and a sensitive file, with a 403: for a file the folder listed, that is a file this Agent does not have (missing), and
// only a 401 is the key refused.
/** @param {Response} response */
const fileRefusal=response=>[403,404].includes(response.status)?'missing':response.status===413?'tooLarge':response.status===401?'refused':'unreachable';
// One file's bytes, up to the size gtmworks serves, with the Engine's type: found, missing, tooLarge, refused or
// unreachable.
/** @param {any} connection @param {{root:LibraryRoot|'engine',path:string}} listed */
async function fileBytes(connection,listed) {
 const response=await fetchFile(connection,listed);
 if(!response.ok) { await response.body?.cancel().catch(()=>{}); return {state:fileRefusal(response)}; }
 const body=await boundedBytes(response);
 if(!body) return {state:'tooLarge'};
 const type=(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
 return {state:'found',type:type||'application/octet-stream',body};
}

// A person's image in a Conversation (#880, #1316), read where the Engine keeps it. The pinned release commits each image a
// Run's input carried under the profile's own content-addressed `cache/documents/native-inputs/<sha256>/<name>`
// (gateway/session_api_media.py commit_api_images) and keeps the person's message as text naming that path
// (`[Image attached at: <path>]`, restore_api_images); no part of the session holds the bytes. gtmworks takes the path
// only from that line, and reads it only when it is exactly one raster picture directly inside one digest folder of this
// profile's own native-inputs folder: the folder is listed first (a link out of it is refused, as a Library folder's is),
// the bytes are read through the Engine's managed files routes, and they must be the bytes the folder's digest names, as
// the Engine's own replay requires (agent/image_replay.py _retained_data_url). The Engine sweeps a settled image after its
// media cache age, so an image it no longer keeps is missing.
const nativeInputs='cache/documents/native-inputs';
const socketImages='images';
const digestName=/^[0-9a-f]{64}$/;
/** @param {any} connection @param {string} path
 * @returns {Promise<{state:'found',type:string,body:Uint8Array<ArrayBuffer>}|{state:'missing'|'refused'|'unreachable'|'tooLarge'}>} */
export async function readPersonImage(connection,path) {
 if(typeof path!=='string'||!reachable(connection)) return {state:typeof path==='string'?'unreachable':'missing'};
 try {
  const home=await profileHome(connection);
  if(home.state!=='found') return {state:home.state==='missing'?'missing':/** @type {'refused'|'unreachable'} */(home.state)};
  // An image a Turn on the Engine's socket carried (#1494, docs/engine-probes/conversation-socket.md line 18.18) is one the
  // Engine wrote directly in the profile's own images folder, named by the `@image:` line of the person's row: read the
  // same way, from that folder's listing, with no digest to hold it to.
  const staged=`${home.path}/${socketImages}`;
  if(path.startsWith(`${staged}/`)) {
   const name=workSegments(path.slice(staged.length+1));
   const type=name?.length===1?pictureType(name[0]):'';
   if(!name||!type) return {state:'missing'};
   const read=await readFolder(connection,home.path,[socketImages]);
   if(read.state!=='found') return {state:read.state==='refused'||read.state==='unreachable'?read.state:'missing'};
   const entry=read.entries.find(item=>item.name===name[0]);
   if(!entry||entry.isFolder) return {state:'missing'};
   const bytes=await fileBytes(connection,{root:'engine',path:`${read.folder}/${name[0]}`});
   return bytes.state==='found'?{state:'found',type,body:bytes.body}:{state:bytes.state==='invalid'?'missing':bytes.state};
  }
  const base=`${home.path}/${nativeInputs}`;
  const parts=path.startsWith(`${base}/`)?workSegments(path.slice(base.length+1)):null;
  if(parts?.length!==2||!digestName.test(parts[0])) return {state:'missing'};
  const [digest,name]=parts; const type=pictureType(name);
  if(!type) return {state:'missing'};
  const read=await readFolder(connection,base,[digest]);
  if(read.state!=='found') return {state:read.state==='refused'||read.state==='unreachable'?read.state:'missing'};
  const entry=read.entries.find(item=>item.name===name);
  if(!entry||entry.isFolder) return {state:'missing'};
  const bytes=await fileBytes(connection,{root:'engine',path:`${read.folder}/${name}`});
  if(bytes.state!=='found') return {state:bytes.state==='invalid'?'missing':bytes.state};
  if(createHash('sha256').update(bytes.body).digest('hex')!==digest) return {state:'missing'};
  return {state:'found',type,body:bytes.body};
 } catch { return {state:'unreachable'}; }
}

// A file a Member sent with a Team chat message (#4534), read where `file.attach` put it (#2084,
// docs/engine-probes/team-chat-file.md): directly in the profile's own `attachments` folder on the Engine's disk, which the
// message's `@file:` line names from the Engine's home, from the profile's, or by its whole path. That folder also holds what
// the profile's private Conversations carried (#3558), so a path is read only when the caller took it from such a line.
const attachments='attachments';
const attachmentPath=/^(?:(?:\/opt\/data\/)?profiles\/([^/]+)\/)?attachments\/([^/]+)$/;
// The Engine keeps a sent file under names the Library refuses (a colon, more than 128 characters), and it is the message's all the same.
const oneName=/** @param {string} name */name=>name!=='.'&&name!=='..'&&!/[/\u0000-\u001f\u007f]/.test(name);
/** The name of the file such a line names in the profile's own folder; null for any other path.
 * @param {unknown} path @param {string} profile @returns {string|null} */
export function attachedFile(path,profile) {
 const at=typeof path==='string'?attachmentPath.exec(path):null;
 return at&&(at[1]===undefined||at[1]===profile)&&oneName(at[2])?at[2]:null;
}
/** `look`: whether it is there and its size, with none of its bytes. @param {any} connection @param {string} path @param {{look?:boolean}} [how]
 * @returns {Promise<{state:'found',name:string,body:Uint8Array<ArrayBuffer>,size?:number|null}|{state:'missing'|'refused'|'unreachable'|'tooLarge'}>} */
export async function readAttachedFile(connection,path,{look=false}={}) {
 const name=attachedFile(path,connection?.profile);
 if(!name) return {state:'missing'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const home=await profileHome(connection);
  if(home.state!=='found') return {state:home.state==='missing'?'missing':/** @type {'refused'|'unreachable'} */(home.state)};
  const read=await readFolder(connection,home.path,[attachments],oneName);
  if(read.state!=='found') return {state:read.state==='refused'||read.state==='unreachable'?read.state:'missing'};
  // Only an entry that is itself: a link to another file of the folder would hand over one the message does not name.
  const entry=read.entries.find(item=>item.name===name);
  if(!read.own.has(name)||entry?.isFolder!==false) return {state:'missing'};
  if(look) return entry.size!==null&&entry.size>libraryLimit?{state:'tooLarge'}:{state:'found',name,size:entry.size,body:new Uint8Array(0)};
  const bytes=await fileBytes(connection,{root:'engine',path:`${read.folder}/${name}`});
  return bytes.state==='found'?{state:'found',name,body:bytes.body}:{state:bytes.state==='invalid'?'missing':bytes.state};
 } catch { return {state:'unreachable'}; }
}

// The images a Conversation's socket staged in the profile's own images folder (#1761): every `upload_*` file the Engine
// wrote there (`image.attach_bytes` writes each with mkstemp, line 18.18) whose time is `since` or later (epoch
// milliseconds, on the Engine's clock), by the Engine's path, which `image.detach` names it by. A profile with no such
// folder yet has written none.
/** @param {any} connection @param {number} since
 * @returns {Promise<{state:'found',paths:string[]}|{state:'unreachable'}>} */
export async function listSocketUploads(connection,since) {
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const home=await profileHome(connection);
  if(home.state!=='found') return {state:'unreachable'};
  const read=await readFolder(connection,home.path,[socketImages]);
  if(read.state==='missing'&&read.unmade) return {state:'found',paths:[]};
  if(read.state!=='found') return {state:'unreachable'};
  return {state:'found',paths:read.entries.filter(entry=>!entry.isFolder&&entry.name.startsWith('upload_')&&(entry.time===null||Date.parse(entry.time)>=since))
   .map(entry=>`${read.folder}/${entry.name}`)};
 } catch { return {state:'unreachable'}; }
}

// One file of a root is fetched by gtmworks and never by an address the browser holds: the file is `listedFile`
// first, so a name the folder no longer holds, a folder itself and a link out of the folder are refused before the
// Engine is asked for any bytes. The file's type is the Engine's, and its body is never written down.
// shortcut: a download's answer carries no path of its own, so a link swapped between the listing and this one request is
// only as narrow as the folder's own check above. For the work root that link resolves inside the sandbox, which holds
// nothing an Agent's terminal cannot already read; the bytes are handed on as an attachment, never as a page.
// `look` asks the folder's listing alone: whether the file is there, and its size, with none of its bytes.
/** @param {any} connection @param {{folder?:unknown,name?:unknown,root?:unknown,space?:unknown,whole?:unknown,look?:unknown}} file */
export async function downloadAgentFile(connection,file={}) {
 const listed=await listedFile(connection,file);
 if(listed.state!=='found') return {state:listed.state};
 if(file.look) return listed.entry.size!==null&&listed.entry.size>libraryLimit?{state:'tooLarge'}:{state:'found',name:listed.entry.name,type:'',size:listed.entry.size,body:new Uint8Array(0)};
 try {
  const read=await fileBytes(connection,listed);
  if(read.state!=='found') return {state:read.state};
  return {state:'found',name:listed.entry.name,type:read.type,size:read.body.byteLength,body:read.body};
 } catch { return {state:'unreachable'}; }
}

// A file's first part, for the read-only preview (#195). In the work root the Engine reads the first 512 KB of the file
// in the sandbox and says how big the whole file is, what type it is and whether more follows (v0.23.0 GET
// /api/fs/read-text, web_routers/files.py 1032-1079), and the answer must name the file asked for. In the images and
// videos roots, where only the Engine writes, the same first 512 KB is asked for as a range and cut there whatever the Engine sends,
// with the whole size from its Content-Range (or the folder's listing). The same guard as the download; a file that reads
// as binary is handed on with no text at all.
// A file reads as binary by the Engine's own rule (web_routers/files.py 157-163): a NUL, or more than 12% control bytes,
// in its first 4 KB.
/** @param {Uint8Array} data */
export const looksBinary=data=>{ const head=data.subarray(0,4096); if(!head.length) return false; if(head.includes(0)) return true;
 let odd=0; for(const byte of head) if(byte<32&&![9,10,13].includes(byte)) odd++; return odd/head.length>0.12; };
/** @param {any} connection @param {{folder?:unknown,name?:unknown,root?:unknown}} file */
export async function readAgentFile(connection,file={}) {
 const listed=await listedFile(connection,file);
 if(listed.state!=='found') return {state:listed.state};
 try {
  if(listed.root!=='work') {
   const response=await fetchFile(connection,listed,{Range:`bytes=0-${previewLimit-1}`});
   // An empty file has no first byte to give: the range is refused (416), and the file is the empty preview it is.
   if(response.status===416&&listed.entry.size===0) { await response.body?.cancel().catch(()=>{}); return {state:'found',name:listed.entry.name,type:'text/plain',byteSize:0,truncated:false,text:''}; }
   if(!response.ok) { await response.body?.cancel().catch(()=>{}); return {state:fileRefusal(response)}; }
   const data=/** @type {Uint8Array} */(await boundedBytes(response,previewLimit,true));
   const whole=Number(/\/(\d+)$/.exec(response.headers.get('content-range')||'')?.[1]??listed.entry.size??data.byteLength);
   const byteSize=Number.isSafeInteger(whole)&&whole>=data.byteLength?whole:data.byteLength;
   const type=(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase()||'application/octet-stream';
   return {state:'found',name:listed.entry.name,type,byteSize,truncated:byteSize>previewLimit,text:looksBinary(data)?null:new TextDecoder().decode(data,{stream:byteSize>data.byteLength})};
  }
  const {response,result}=await manage(connection,`/api/fs/read-text?path=${encodeURIComponent(listed.path)}&profile=${encodeURIComponent(connection.profile)}`);
  // A file over the Engine's own read ceiling (413) is refused rather than read.
  if(!response.ok) return {state:fileRefusal(response)};
  if(result?.path!==listed.path) return {state:'missing'};
  if(typeof result?.text!=='string'||!Number.isSafeInteger(result?.byteSize)||typeof result?.mimeType!=='string') return {state:'failed'};
  return {state:'found',name:listed.entry.name,type:result.mimeType,byteSize:result.byteSize,truncated:result.truncated===true,text:result.binary===true?null:result.text};
 } catch { return {state:'unreachable'}; }
}

// One file or one empty folder of a Library root is deleted. In the images and videos folders (#1260) through the
// Engine's own `DELETE /api/files` (v0.23.0 web_routers/files.py 966); in the work folder (#1263) through gtmworks's
// plugin, in the sandbox (libraryWrite below), since an install mounts the work folder read-only into the Engine (#395)
// and the Engine's own routes answer `Read-only file system` there (docs/engine-probes/library-writes.md). No root named
// is no root: the caller says which.
// In a generated folder:
// The entry must be one the folder lists as its own, so a name the folder no longer holds is missing and a link out of
// the folder is never named: the Engine deletes what a link points at (a link inside its files root to another profile's
// memory would delete that memory, library-writes.md), and a listing leaves out every entry that resolves elsewhere. The
// folder is deleted only when empty (`recursive` false): a full one is notEmpty, as the Engine refuses it (409).
// The Engine's answer must name the path asked. States: deleted, invalid, missing, notEmpty, refused or unreachable.
// shortcut: as for a download, a link swapped in between the listing and this one request is only as narrow as the
// listing's own check; only the Engine writes these folders, and no Agent's file tool reaches them (HERMES_WRITE_SAFE_ROOT).
/** @param {any} connection @param {{folder?:unknown,name?:unknown,root?:unknown}} file */
export async function deleteAgentFile(connection,{folder='',name,root}={}) {
 const segments=workSegments(folder); const one=workSegments(name); const at=root===undefined?null:libraryRoot(root);
 if(!segments||!one||one.length!==1||!at) return {state:'invalid'};
 if(at==='work') return await libraryWrite(connection,'DELETE','/library-files',{folder:segments.join('/'),name:/** @type {string} */(name)},'deleted');
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const base=await rootPath(connection,at);
  if(base.state!=='found') return {state:base.state};
  const read=await readFolder(connection,base.path,segments);
  if(read.state!=='found') return {state:read.state};
  // A name the folder no longer holds, and a link to another entry of this folder (Codex on #1265: deleting `alias.png`
  // would delete what it points at, `original.png`), are missing: nothing is asked of the Engine.
  if(!read.own.has(name)) return {state:'missing'};
  const path=`${read.folder}/${name}`;
  const {response,result}=await manage(connection,'/api/files',{method:'DELETE',body:{path,recursive:false},timeout:15000});
  if(response.ok) return {state:result?.path===path?'deleted':'unreachable'};
  if(response.status===404) return {state:'missing'};
  if(response.status===409) return {state:'notEmpty'};
  if(response.status===400) return {state:'invalid'};
  // A 403 is a path the Engine resolved outside its files root: for an entry the folder listed, one this Agent does not have.
  if(response.status===403) return {state:'missing'};
  return {state:response.status===401?'refused':'unreachable'};
 } catch { return {state:'unreachable'}; }
}

// The Library's writes in the work folder (#1263): a file uploaded, a folder made, a file or an empty folder deleted, each
// in the Agent's own folder of the Company's work folder, through gtmworks's plugin on the Engine's management listener
// (gtmworks-plugin/library.py, docs/engine-probes/library-writes.md). The plugin writes in the work sandbox through the
// profile's own ssh workspace, as the Engine's `/api/fs/*` routes reach it, and never on the Engine's disk; it enters the
// folder asked for only when it is exactly that folder once every link is resolved, and never writes through, nor
// deletes, a name that is a link. The folder and the name pass #194's path guard here first, so a path that would leave
// the Agent's folder is refused (invalid) before the Engine is asked; the plugin checks them again. Its answer must name
// the path asked, inside the Agent's folder. States: the change's own (uploaded, made, deleted), invalid, missing (the
// folder or the entry is not there, or is a link), exists (a name already there), notEmpty, tooLarge, sandboxStopped (the
// profile's ssh workspace did not answer), refused (the key) or unreachable.
const libraryTime=120000;
/** @param {any} connection @param {string} method @param {string} route @param {{folder:string,name:string}} at @param {string} done @param {{body?:Uint8Array,replace?:boolean,expect?:string}} [send] */
async function libraryWrite(connection,method,route,{folder,name},done,{body,replace=false,expect}={}) {
 if(!reachable(connection)) return {state:'unreachable'};
 if(!agentName.test(connection.profile||'')) return {state:'missing'};
 const named=`&target=${encodeURIComponent(connection.profile)}&folder=${encodeURIComponent(folder)}&name=${encodeURIComponent(name)}${replace?'&replace=true':''}${replace&&expect?`&expect=${encodeURIComponent(expect)}`:''}`;
 const json=route==='/library-folders';
 try {
  const response=await engineRequest(connection,{listener:'management',method,
   path:`/api/plugins/gtmworks${route}${query(connection.profile)}${json?'':named}`,
   ...(json?{body:{target:connection.profile,folder,name}}:body?{body,headers:{'Content-Type':'application/octet-stream'}}:{}),deadline:libraryTime});
  const result=await boundedJson(response);
  if(isOlder(await markOlder(connection,'/api/plugins/gtmworks/',response,result))) return {state:'older'};
  const path=folder?`${folder}/${name}`:name;
  if(response.ok) return result?.path===path?{state:done}:{state:'unreachable'};
  const code=typeof result?.detail?.code==='string'?result.detail.code:null;
  if(response.status===401||response.status===403) return {state:'refused'};
  if(code==='missing') return {state:'missing'};
  if(code==='exists'||code==='notEmpty'||code==='tooLarge'||code==='changed') return {state:code};
  if(code==='invalid') return {state:'invalid'};
  if(code==='unavailable') return {state:'sandboxStopped'};
  if(code==='cut') return {state:'failed'};
  return {state:'unreachable'};
 } catch { return {state:'unreachable'}; }
}
// One file uploaded into a folder of the work folder (#1263): its bytes whole, at most the Library's upload limit (the
// size gtmworks serves a download back at), so one over it is tooLarge before the Engine is asked. A name already there is
// never written over (exists): the person picks another name or deletes the old file first.
// With `replace` (a project's IDEA.md, #1497) a file already of that name is replaced whole, in one rename in the sandbox;
// a folder or a link of that name is still `exists`. With `expect` too (the SHA-256 of the file the writer read, or `none`
// for no file), only while the file is still that one: a write that landed since is kept, and the answer is `changed`.
/** @param {any} connection @param {{folder?:unknown,name?:unknown,body:Uint8Array,replace?:boolean,expect?:string}} file */
export async function uploadAgentFile(connection,{folder='',name,body,replace=false,expect}) {
 const segments=workSegments(folder);
 if(!segments||!libraryName(name)) return {state:'invalid'};
 if(!(body instanceof Uint8Array)) return {state:'invalid'};
 if(body.byteLength>libraryUploadLimit) return {state:'tooLarge'};
 if(expect!==undefined&&!(replace&&/^(none|[0-9a-f]{64})$/.test(expect))) return {state:'invalid'};
 return await libraryWrite(connection,'POST','/library-files',{folder:segments.join('/'),name},'uploaded',{body,replace,...(expect!==undefined?{expect}:{})});
}
// One folder made in a folder of the work folder (#1263). A folder the Library could not open is invalid: its whole path
// is held to the rule the Library opens a folder by (workSegments: at most eight names and 512 characters).
/** @param {any} connection @param {{folder?:unknown,name?:unknown}} file */
export async function makeAgentFolder(connection,{folder='',name}) {
 const segments=workSegments(folder);
 if(!segments||!libraryName(name)||!workSegments([...segments,name].join('/'))) return {state:'invalid'};
 return await libraryWrite(connection,'POST','/library-folders',{folder:segments.join('/'),name},'made');
}
