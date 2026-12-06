import { workSegments } from './engine/handle.mjs';
import { pictureType } from './file-preview.mjs';
import { noAgentGets } from './agent-toolsets.mjs';
import { referenceLink, referencesIn } from './reference-text.mjs';

/** @typedef {import('./reference-text.mjs').Reference} Reference */

// "@" in a private Conversation (#1501, spec #1460 story 51; design-reference-conversation: 2-commands-skills-search,
// "“@” and references"): a person references a file, a folder or an image of the Agent's own work folder, a link or one
// of the Agent's tools, and it goes to the Agent as the Engine's own reference (v0.23.0 agent/context_references.py,
// the `@kind:value` tokens Hermes Desktop's composer sends: apps/desktop/src/app/chat/composer/hooks/use-at-completions.ts).
//
// A reference is written in the message as Hermes writes it: `@file:`, `@folder:`, `@image:`, `@url:` or `@tool:`, then
// its value, quoted as format_reference_value quotes one (a backtick, a double or a single quote, the first the value
// does not hold) when it holds a space or a bracket. A file, folder or image is named by its path inside the Agent's own
// folder of the work folder, a relative path of plain names (lib/engine/files.mjs workSegments): anything else, an
// absolute path or one that climbs out included, is refused before the Engine is asked. `@git:`, `@diff` and `@staged`
// wait for group 21's lock (vault decision 0129) and are refused too.
//
// Why gtmworks hands the Engine a file's bytes (read in the pinned Engine's code, not run: no Work sandbox in the probe):
// the Engine expands `@file:` and `@folder:` on its own disk, relative to the session's working folder
// (tui_gateway/prompt_turn.py, `preprocess_context_references(prompt, cwd=_session_cwd(session), allowed_root=cwd)`).
// An install's Agents work in the Work sandbox over ssh (ADR 0018), where `/work/<profile>` is; the Engine's own disk
// holds no `/work` (scripts/engine-template.yml), so the Engine's expansion finds nothing there. Hermes's own answer for a
// remote backend is to stage the file on the Engine (`file.attach` with the bytes, tui_gateway/methods_prompt.py), whose
// `@file:` reference it then expands (`_agent_staged_path`), as Hermes Desktop does with a file it cannot hand over by
// path. So gtmworks reads the file inside the sandbox, where the Library reads it (never through the Engine's read-only
// mount, where a link swapped in would resolve on the Engine's own disk), stages it with `file.attach` (an image with
// `image.attach_bytes`, for the model to see it), and sends the reference the Engine answered. A folder is staged as the
// list of what it holds. A link stays `@url:`, which the Engine fetches itself; a tool stays `@tool:`, as Desktop sends it.
// Written on #1501 for Omar: the Engine's `@file:` and `@folder:` do not reach a remote backend's files by path.

const toolName=/^[a-z][a-z0-9_-]{0,63}$/i;

/** Whether every reference of a message may be sent: a path inside the Agent's own folder, a link, a tool's name.
 * `outside`: a path that is not one; `locked`: `@git:`, `@diff` or `@staged`; `invalid`: a link or a tool that is not one.
 * @param {string} text @returns {{state:'ok',references:Reference[]}|{state:'outside'|'locked'|'invalid',raw:string}} */
export function checkReferences(text) {
 const references=referencesIn(text);
 for(const reference of references) {
  if(reference.kind==='git'||reference.kind==='diff'||reference.kind==='staged') return {state:'locked',raw:reference.raw};
  if(reference.kind==='url'&&!referenceLink(reference.target)) return {state:'invalid',raw:reference.raw};
  if(reference.kind==='tool'&&!toolName.test(reference.target)) return {state:'invalid',raw:reference.raw};
  if(['file','folder','image'].includes(reference.kind)) {
   const segments=workSegments(reference.kind==='folder'?reference.target.replace(/\/+$/,''):reference.target);
   if(!segments?.length) return {state:'outside',raw:reference.raw};
   if(reference.kind==='image'&&!pictureType(segments.at(-1)??'')) return {state:'invalid',raw:reference.raw};
  }
 }
 return {state:'ok',references};
}

// The line a refused reference brings back to the box, by the state it was refused with.
export const referenceRefusals=Object.freeze({outside:'conversationReferenceOutside',locked:'conversationReferenceLocked',invalid:'conversationReferenceInvalid',
 missing:'conversationReferenceMissing',tooLarge:'conversationReferenceTooLarge',unreachable:'conversationHermesFailed'});

// The longest file a reference hands the Engine: the Engine inlines at most half the model's context of it anyway, and
// a longer one is for the Agent's own tools, in its folder.
const referenceLimit=4*1024*1024;

/** @typedef {{state:'found',name:string,type:string,size:number,body:Uint8Array}|{state:string}} Download */
/** @typedef {{list:(folder:unknown)=>Promise<{state:string,entries:{name:string,isFolder:boolean,size:number|null,time:string|null}[]|null}>,download:(file:{folder?:unknown,name?:unknown})=>Promise<Download>}} ReferenceFiles */
/** @typedef {(staged:{name:string,type:string,body:Uint8Array,image:boolean})=>Promise<{state:'attached',ref:string|null}|{state:string}>} Attach */

const sizeWords=(/** @type {number|null} */ size)=>size===null?'':size<1024?` (${size} B)`:size<1024*1024?` (${Math.round(size/1024)} KB)`:` (${(size/1024/1024).toFixed(1)} MB)`;

/**
 * The message as the Engine is sent it: each file staged on the Engine and named by the reference it answered, each image
 * attached to the Turn, each folder staged as the list of what it holds. A link and a tool stay as they are. Refused
 * (`missing`, `tooLarge`, `unreachable`) when one cannot be: nothing is sent then, and the words stay in the box.
 * @param {{files:ReferenceFiles,attach:Attach}} engine @param {string} text
 * @returns {Promise<{state:'ready',text:string}|{state:'outside'|'locked'|'invalid'|'missing'|'tooLarge'|'unreachable',raw?:string}>}
 */
export async function prepareReferences({files,attach},text) {
 const checked=checkReferences(text);
 if(checked.state!=='ok') return checked;
 let sent=text;
 for(const reference of [...checked.references].reverse()) {
  if(reference.kind==='url'||reference.kind==='tool') continue;
  const segments=/** @type {string[]} */(workSegments(reference.target.replace(/\/+$/,'')));
  const folder=segments.slice(0,-1).join('/'); const name=/** @type {string} */(segments.at(-1));
  /** @type {{name:string,type:string,body:Uint8Array,image:boolean}} */
  let staged;
  if(reference.kind==='folder') {
   const listed=await files.list(segments.join('/'));
   if(listed.state==='missing'||listed.state==='invalid') return {state:'missing',raw:reference.raw};
   if(listed.state!=='found'||!listed.entries) return {state:'unreachable'};
   const lines=listed.entries.map(entry=>`- ${entry.name}${entry.isFolder?'/':sizeWords(entry.size)}`);
   const listing=`The folder ${segments.join('/')}/ of your work folder holds:\n${lines.join('\n')||'(nothing)'}\n`;
   staged={name:`${name}-folder.txt`,type:'text/plain',body:new TextEncoder().encode(listing),image:false};
  } else {
   const read=await files.download({folder,name});
   if(read.state==='tooLarge') return {state:'tooLarge',raw:reference.raw};
   if(read.state==='missing'||read.state==='invalid') return {state:'missing',raw:reference.raw};
   if(read.state!=='found'||!('body' in read)) return {state:'unreachable'};
   if(read.body.byteLength>referenceLimit) return {state:'tooLarge',raw:reference.raw};
   staged={name,type:read.type,body:read.body,image:reference.kind==='image'};
  }
  const attached=await attach(staged);
  if(attached.state!=='attached'||!('ref' in attached)) return {state:'unreachable'};
  // An image goes with the Turn: its token stays in the words, as Desktop sends `@image:`, and names it in the thread.
  if(staged.image) continue;
  if(!attached.ref) return {state:'unreachable'};
  sent=sent.slice(0,reference.start)+attached.ref+sent.slice(reference.end);
 }
 return {state:'ready',text:sent};
}

/** The Engine's files and staging, as prepareReferences and workEntries read them, for one Conversation.
 * @param {{files:{list:(folder:string)=>Promise<any>,download:(file:{folder?:unknown,name?:unknown})=>Promise<any>},turns:{attach:(staged:any)=>Promise<any>}}} engine
 * @param {string} conversation @returns {{files:ReferenceFiles,attach:Attach}} */
export const referenceEngine=(engine,conversation)=>({files:{list:folder=>engine.files.list(/** @type {string} */(folder)),download:file=>engine.files.download(file)},
 attach:staged=>engine.turns.attach({conversation,...staged})});
// The status a refused message is answered with: the Engine's failure is a bad gateway, a file it cannot be sent a conflict.
/** @param {string} state */
export const referenceStatus=state=>state==='unreachable'?502:state==='missing'||state==='tooLarge'?409:400;

/** @typedef {{kind:'file'|'folder'|'image',path:string,name:string,size:number|null,time:string|null}} WorkEntry */
/** What "@" lists of one folder of the Agent's own work folder: its files, folders and images, the newest first.
 * @param {ReferenceFiles} files @param {string} folder @returns {Promise<{state:'listed',entries:WorkEntry[]}|{state:'invalid'|'unreachable'}>} */
export async function workEntries(files,folder) {
 const segments=workSegments(folder);
 if(!segments) return {state:'invalid'};
 const listed=await files.list(segments.join('/'));
 if(listed.state==='missing') return {state:'listed',entries:[]};
 if(listed.state==='invalid') return {state:'invalid'};
 if(listed.state!=='found'||!listed.entries) return {state:'unreachable'};
 const at=segments.length?`${segments.join('/')}/`:'';
 const entries=listed.entries.map(entry=>({kind:/** @type {'file'|'folder'|'image'} */(entry.isFolder?'folder':pictureType(entry.name)?'image':'file'),
  path:`${at}${entry.name}`,name:entry.name,size:entry.size,time:entry.time}));
 entries.sort((one,other)=>(other.time??'').localeCompare(one.time??'')||one.name.localeCompare(other.name));
 return {state:'listed',entries};
}

/** The Agent's tools "@" offers: the toolsets its session has on, as the Engine lists them, without one no Agent gets.
 * @param {unknown} rows @returns {{name:string,description:string}[]} */
export function toolsOf(rows) {
 if(!Array.isArray(rows)) return [];
 return rows.filter(row=>row&&typeof row.name==='string'&&toolName.test(row.name)&&row.enabled!==false&&!noAgentGets.includes(row.name))
  .map(row=>({name:row.name,description:typeof row.description==='string'?row.description:''}));
}
