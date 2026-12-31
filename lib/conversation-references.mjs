import { workSegments } from './engine/handle.mjs';
import { pictureType } from './file-preview.mjs';
import { noAgentGets } from './agent-toolsets.mjs';
import { referenceLink, referencesIn, stagedName } from './reference-text.mjs';
import { imageLine, linkReference, pastedContent, turnFileKind } from './attachments.mjs';
import { withWorkCopies } from './team-chat-words.mjs';
import { compareNames } from './arabic-search.mjs';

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
 * `kept`: the message is one the Conversation's session already holds (Try again, checked against it): a file the Engine
 * staged for it is named by the Engine's own path, which stays as it is. Any other absolute path is still refused. A set
 * names the staged paths the session's row of the message held (an edit, #1504): only those stay as they are, and any
 * other reference in the words is checked as a new message's.
 * @param {string} text @param {{kept?:boolean|ReadonlySet<string>}} [options] @returns {{state:'ok',references:Reference[]}|{state:'outside'|'locked'|'invalid',raw:string}} */
export function checkReferences(text,{kept=false}={}) {
 const held=(/** @type {Reference} */ reference)=>reference.kind==='file'&&!!stagedName(reference.target)&&(kept===true||typeof kept==='object'&&kept.has(reference.target));
 const references=referencesIn(text).filter(reference=>!held(reference));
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
// The most one message reads in all, files and folders' listings alike, so a message naming many cannot hold more than this.
const referencesLimit=16*1024*1024;

/** @typedef {{state:'found',name:string,type:string,size:number,body:Uint8Array}|{state:string}} Download */
/** @typedef {{list:(folder:unknown)=>Promise<{state:string,entries:{name:string,isFolder:boolean,size:number|null,time:string|null}[]|null}>,download:(file:{folder?:unknown,name?:unknown})=>Promise<Download>}} ReferenceFiles */
/** @typedef {(staged:{name:string,type:string,body:Uint8Array,image:boolean})=>Promise<{state:'attached',ref:string|null}|{state:string}>} Attach */
/** @typedef {(path:string)=>Promise<unknown>} Detach */
/** @typedef {(files:{name:string,body:Uint8Array}[])=>Promise<{state:'copied',paths:string[],made?:{name:string,digest:string}[]}|{state:string}>} CopyToWork */
/** @typedef {{name:string,digest:string,write?:number}} WorkCopy */
/** @typedef {(copies:WorkCopy[])=>Promise<unknown>} Uncopy */

const sizeWords=(/** @type {number|null} */ size)=>size===null?'':size<1024?` (${size} B)`:size<1024*1024?` (${Math.round(size/1024)} KB)`:` (${(size/1024/1024).toFixed(1)} MB)`;

/**
 * The message as the Engine is sent it: each file staged on the Engine and named by the reference it answered, each image
 * attached to the Turn, each folder staged as the list of what it holds. A link and a tool stay as they are. Refused
 * (`missing`, `tooLarge`, `unreachable`) when one cannot be: nothing is sent then, and the words stay in the box.
 * Every reference is read before anything is staged, and the images go last: an image the Engine holds for the next
 * Turn (`image.attach_bytes`) would go with whatever is sent next, so one staged before a later failure is let go
 * (`image.detach`), and `images` names those staged for a send that may still fail.
 * @param {{files:ReferenceFiles,attach:Attach,detach:Detach,hold?:()=>unknown}} engine @param {string} text @param {{kept?:boolean|ReadonlySet<string>}} [options]
 * @returns {Promise<{state:'ready',text:string,images:string[],names:Map<string,string>}|{state:'outside'|'locked'|'invalid'|'missing'|'tooLarge'|'unreachable',raw?:string}>}
 */
export async function prepareReferences({files,attach,detach,hold},text,options={}) {
 const checked=checkReferences(text,options);
 if(checked.state!=='ok') return checked;
 // Each file or folder is read once, however many times the words name it, and staged once for all of them.
 /** @type {{references:Reference[],staged:{name:string,type:string,body:Uint8Array,image:boolean}}[]} */
 const read=[];
 /** @type {Map<string,{references:Reference[]}>} */
 const seen=new Map(); let total=0;
 for(const reference of checked.references) {
  if(reference.kind==='url'||reference.kind==='tool') continue;
  const segments=/** @type {string[]} */(workSegments(reference.target.replace(/\/+$/,'')));
  const again=seen.get(`${reference.kind}:${segments.join('/')}`);
  if(again) { again.references.push(reference); continue; }
  const folder=segments.slice(0,-1).join('/'); const name=/** @type {string} */(segments.at(-1));
  if(reference.kind==='folder') {
   const listed=await files.list(segments.join('/'));
   if(listed.state==='missing'||listed.state==='invalid') return {state:'missing',raw:reference.raw};
   if(listed.state!=='found'||!listed.entries) return {state:'unreachable'};
   const lines=listed.entries.map(entry=>`- ${entry.name}${entry.isFolder?'/':sizeWords(entry.size)}`);
   const listing=`The folder ${segments.join('/')}/ of your work folder holds:\n${lines.join('\n')||'(nothing)'}\n`;
   const body=new TextEncoder().encode(listing); total+=body.byteLength;
   if(total>referencesLimit) return {state:'tooLarge',raw:reference.raw};
   const entry={references:[reference],staged:{name:`${name}-folder.txt`,type:'text/plain',body,image:false}};
   read.push(entry); seen.set(`${reference.kind}:${segments.join('/')}`,entry);
   continue;
  }
  const got=await files.download({folder,name});
  if(got.state==='tooLarge') return {state:'tooLarge',raw:reference.raw};
  if(got.state==='missing'||got.state==='invalid') return {state:'missing',raw:reference.raw};
  if(got.state!=='found'||!('body' in got)) return {state:'unreachable'};
  total+=got.body.byteLength;
  if(got.body.byteLength>referenceLimit||total>referencesLimit) return {state:'tooLarge',raw:reference.raw};
  const entry={references:[reference],staged:{name,type:got.type,body:got.body,image:reference.kind==='image'}};
  read.push(entry); seen.set(`${reference.kind}:${segments.join('/')}`,entry);
 }
 // A file or a folder is named in the words by the reference the Engine answered, put in from the last so each
 // reference's place in the words stays where it was read.
 /** @type {{start:number,end:number,ref:string}[]} */
 const named=[];
 for(const {references,staged} of read.filter(each=>!each.staged.image)) {
  const attached=await attach(staged);
  if(attached.state!=='attached'||!('ref' in attached)||!attached.ref) return {state:'unreachable'};
  for(const reference of references) named.push({start:reference.start,end:reference.end,ref:attached.ref});
 }
 let sent=text;
 const names=new Map(named.map(({start,end,ref})=>[text.slice(start,end),ref]));
 for(const {start,end,ref} of named.sort((one,other)=>other.start-one.start)) sent=sent.slice(0,start)+ref+sent.slice(end);
 // An image goes with the Turn: its token stays in the words, as Desktop sends `@image:`, and names it in the thread.
 /** @type {string[]} */
 const images=[];
 const pictures=read.filter(each=>each.staged.image);
 // A retry scheduled at a rate limit's reset would carry the images if it fired before this message is sent: it is let go first.
 if(pictures.length) await hold?.();
 for(const {staged} of pictures) {
  const attached=await attach(staged);
  if(attached.state!=='attached'||!('ref' in attached)||!attached.ref) { await letImagesGo(detach,images); return {state:'unreachable'}; }
  images.push(attached.ref);
 }
 return {state:'ready',text:sent,images,names};
}

/** The message a command wrote with the person's references in it as the Engine is sent them (#5585): each by the name it was
 * staged under (`names`, prepareReferences), and those the command left out of its message, as /blueprint does, after it.
 * @param {string} message @param {readonly Reference[]} references @param {ReadonlyMap<string,string>} names */
export function withStaged(message,references,names) {
 let sent=message; const held=referencesIn(message);
 for(const {start,end,raw} of held.toReversed()) sent=sent.slice(0,start)+(names.get(raw)??raw)+sent.slice(end);
 const left=new Set(references.map(({raw})=>raw)); for(const {raw} of held) left.delete(raw);
 return left.size?`${sent}\n\n${[...left].map(raw=>names.get(raw)??raw).join('\n')}`:sent;
}

// The Engine's own words for a message of images alone (tui_gateway/session_history.py), which Hermes Desktop sends as
// its text (use-prompt-actions/submit.ts): the thread reads it as no words of the person's (lib/conversation-messages.ts).
const imagesAlone='What do you see in this image?';
/**
 * The message as the Engine is sent it with what the person attached in the box (#1494, probe section 18), staged as
 * Hermes Desktop attaches them through the same staging as "@" (prepareReferences): each file of any kind but an image
 * staged in the session's own attachments (`file.attach`, its bytes, never a path) and named by the `@file:` reference
 * the Engine answered; each link by its `@url:` reference, which the Engine fetches. Those references head the words, a
 * line each and a blank line before the words, as the Desktop puts them; `refs` are those the Engine already holds, a
 * message's own sent again (Try again), and go first, as they were, with
 * `paths`, where the Agent's tools open them. The images go last, staged with
 * `image.attach_bytes` for the next submit: `images` names them, to be let go should the send not go. Refused when the
 * Engine refuses a file (`refused`: nothing goes, and the person is told) or cannot be reached (`unreachable`).
 * The Engine stages a file on its own disk, which the Agent's tools (in the Work sandbox, ADR 0018) cannot open (#3558, #4633):
 * each one is also copied into the Agent's own `attachments/` folder of the work folder (`copy`, the Team chat's guarded
 * copy) and the words end with the block naming where its tools open each (lib/team-chat-words.mjs withWorkCopies), which
 * the thread never draws. A copy that cannot be made leaves the block out: the model still sees the image, and what the Engine
 * reads of a file, as before.
 * The copies it wrote (`copies`, each by name and the SHA-256 of its bytes; never one it found already there) are taken back should the send not go
 * (`letCopiesGo`, #3612).
 * `steer` (#5168): the words go into the running Turn, which reads no reference and takes no staged image. Each image is
 * let go once the Engine keeps its file, and named by its path after the words, the line the Engine itself names one by
 * (docs/engine-probes/conversation-socket.md 24.5); every other file, a long paste included, is read from its copy alone,
 * so one whose copy cannot be made is `unreachable`.
 * @param {{attach:Attach,detach:Detach,hold?:()=>unknown,copy?:CopyToWork,uncopy?:Uncopy}} engine
 * @param {{text:string,files:{name:string,type:string,body:Uint8Array}[],links:string[],refs:string[],paths?:string[],steer?:boolean}} attached
 * @returns {Promise<{state:'ready',text:string,images:string[],copies:WorkCopy[]}|{state:'refused'|'unreachable'}>}
 */
export async function prepareAttachments({attach,detach,hold,copy,uncopy},{text,files,links,refs,paths:before=[],steer=false}) {
 const references=[...refs];
 const pictures=files.filter(each=>turnFileKind(each.type)==='image'); const others=files.filter(each=>!pictures.includes(each));
 // Every file but a long paste, whose words the Engine puts in the message, is copied where the Agent's tools open it (#4633).
 // The copies are made before any image is staged, so a copy's wait never holds an image the Engine keeps for the next Turn.
 const worked=[...others.filter(each=>steer||!pastedContent.test(each.name)),...pictures];
 const copying=worked.length&&copy?copy(worked.map(file=>({name:file.name,body:file.body}))).catch(()=>null):null;
 /** @type {'refused'|'unreachable'|null} */
 let failed=null;
 for(const file of others) {
  const attached=await attach({...file,image:false});
  if(attached.state!=='attached'||!('ref' in attached)||!attached.ref) { failed=attached.state==='refused'?'refused':'unreachable'; break; }
  references.push(attached.ref);
 }
 references.push(...links.map(linkReference));
 /** @type {string[]} */
 const images=[];
 const copied=await copying;
 const paths=copied?.state==='copied'&&'paths' in copied&&copied.paths.length===worked.length?copied.paths:[];
 /** @type {WorkCopy[]} */
 const copies=paths.length&&copied&&'made' in copied&&Array.isArray(copied.made)?copied.made:[];
 if(steer&&others.length&&!paths.length) failed??='unreachable';
 if(failed) { await letCopiesGo(uncopy,copies); return {state:failed}; }
 // A retry scheduled at a rate limit's reset would carry the images if it fired before this message is sent: it is let go first.
 if(pictures.length&&!steer) await hold?.();
 for(const file of pictures) {
  const attached=await attach({...file,image:true});
  if(attached.state!=='attached'||!('ref' in attached)||!attached.ref) { await letImagesGo(detach,images); await letCopiesGo(uncopy,copies); return {state:attached.state==='refused'?'refused':'unreachable'}; }
  images.push(attached.ref);
 }
 if(steer) await letImagesGo(detach,images);
 const words=withWorkCopies(text||(images.length&&!references.length?imagesAlone:''),[...before,...paths]);
 const sent=references.length?`${references.join('\n')}${words?`\n\n${words}`:''}`:words;
 return steer?{state:'ready',text:[sent,...images.map(imageLine)].join('\n'),images:[],copies}:{state:'ready',text:sent,images,copies};
}

/** The copies a send wrote into the Agent's work folder, taken back when it did not go (#3612, Omar 2026-12-17: keep a sent
 * image's copy, remove a refused send's new ones). Best effort. @param {Uncopy|undefined} uncopy @param {WorkCopy[]} copies */
export async function letCopiesGo(uncopy,copies) {
 if(uncopy&&copies.length) await uncopy(copies).catch(()=>{});
}

/** The images staged for a send that did not go, let go so the next Turn does not carry them. Best effort: one the Engine
 * no longer holds is gone already. @param {Detach} detach @param {string[]} images */
export async function letImagesGo(detach,images) {
 for(const path of images) await detach(path).catch(()=>{});
}

// The last send of each Conversation still staging or sending. Kept on globalThis, so the send route and the command
// route, each its own bundle in development, wait for the same one.
const sending=/** @type {Map<string,Promise<unknown>>} */((/** @type {any} */(globalThis)[Symbol.for('gtmworks.conversationSends')]??=new Map()));
/** A Conversation's send, from staging its references to the Engine taking its message, run after the one before it:
 * an image staged on the session is the next submitted message's (docs/engine-probes/conversation-socket.md section 10),
 * so no other send may go between. @template T @param {string} conversation @param {()=>Promise<T>} send @returns {Promise<T>} */
export function oneSendAtATime(conversation,send) {
 const before=sending.get(conversation)??Promise.resolve();
 const mine=before.catch(()=>{}).then(send);
 const tail=mine.catch(()=>{});
 sending.set(conversation,tail);
 void tail.then(()=>{ if(sending.get(conversation)===tail) sending.delete(conversation); });
 return mine;
}

/** The Engine's files and staging, as prepareReferences and workEntries read them, for one Conversation.
 * @param {{files:{list:(folder:string)=>Promise<any>,download:(file:{folder?:unknown,name?:unknown})=>Promise<any>},turns:{attach:(staged:any)=>Promise<any>,detach:(image:{conversation:string,path:string})=>Promise<any>,letRetryGo?:(held:{conversation:string})=>unknown,copyToWork?:(files:{name:string,body:Uint8Array}[])=>Promise<any>,uncopyFromWork?:(copies:{name:string,digest:string}[])=>Promise<any>}}} engine
 * `withheld`: whether a place of the Agent's own folder is not this person's to list or read, as the Library's is not
 * (lib/library-attachments.mjs copiesWithheld): the copies of what people sent in private Conversations, for anyone but an
 * Administrator. Without one, they are no one's. What the person attaches or sends again is never read here.
 * @param {string} conversation @param {(path:string[])=>Promise<boolean>} [withheld]
 * @returns {{files:ReferenceFiles,attach:Attach,detach:Detach,hold:()=>unknown,copy?:CopyToWork,uncopy?:Uncopy}} */
export const referenceEngine=(engine,conversation,withheld=async path=>path[0]==='attachments')=>({files:{
  list:async folder=>{
   const at=workSegments(folder)??[];
   if(await withheld(at)) return {state:'missing',entries:null};
   const listed=await engine.files.list(/** @type {string} */(folder));
   const hidden=!at.length&&listed.entries?.some((/** @type {{name:string}} */ entry)=>entry.name==='attachments')&&await withheld(['attachments']);
   return hidden?{...listed,entries:listed.entries.filter((/** @type {{name:string}} */ entry)=>entry.name!=='attachments')}:listed;
  },
  download:async file=>await withheld([...workSegments(file.folder)??[],String(file.name)])?{state:'missing'}:engine.files.download(file)},
 attach:staged=>engine.turns.attach({conversation,...staged}),detach:path=>engine.turns.detach({conversation,path}),
 hold:()=>engine.turns.letRetryGo?.({conversation}),
 ...(engine.turns.copyToWork?{copy:(/** @type {{name:string,body:Uint8Array}[]} */ files)=>/** @type {any} */(engine.turns.copyToWork)(files)}:{}),
 ...(engine.turns.uncopyFromWork?{uncopy:(/** @type {{name:string,digest:string}[]} */ copies)=>/** @type {any} */(engine.turns.uncopyFromWork)(copies)}:{})});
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
 entries.sort((one,other)=>(other.time??'').localeCompare(one.time??'')||compareNames(one.name,other.name));
 return {state:'listed',entries};
}

/** The Agent's tools "@" offers: the toolsets its session has on, as the Engine lists them, without one no Agent gets.
 * @param {unknown} rows @returns {{name:string,description:string}[]} */
export function toolsOf(rows) {
 if(!Array.isArray(rows)) return [];
 return rows.filter(row=>row&&typeof row.name==='string'&&toolName.test(row.name)&&row.enabled!==false&&!noAgentGets.includes(row.name))
  .map(row=>({name:row.name,description:typeof row.description==='string'?row.description:''}));
}
/** The staged files a message the session holds names, by the Engine's own paths: what an edit of it keeps (#1504).
 * @param {string} text @returns {Set<string>} */
export const stagedReferences=text=>new Set(referencesIn(text).flatMap(reference=>reference.kind==='file'&&stagedName(reference.target)?[reference.target]:[]));
