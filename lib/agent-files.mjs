import { agentEngine } from './engine/handle.mjs';
import { libraryRoot, looksBinary, previewLimit, workSegments } from './engine/handle.mjs';
import { filePreviewKind, pictureType } from './file-preview.mjs';
import { sheetPreview } from './attachment-preview.mjs';
import { isUuid } from './uuid.mjs';
import { libraryOrder } from './library-order.mjs';

// The Library of an Agent (#194, ADR 0016, ADR 0017): the files an Agent made, read through its Company's Engine and
// never copied into gtmworks, and never named by an address or a path gtmworks holds. The Library has three roots (#353,
// #1141): `work`, the Agent's own folder in the Company's work folder (#395, ADR 0018), which every Agent of the Company
// can read and change, `images`, the folder the Engine writes a generated image into, and `videos`, the one it writes a
// generated video into (the Engine driver, lib/engine/). `db` is the signed-in person's own session: company_app_agents
// lists the Agents they see and the profile each runs on, so a hidden Agent, another Company's Agent and an Agent with
// no profile are all missing here. Who may open the Library at
// all (the Owner and Managers) is the route's own check (lib/route-permissions.mjs). The profile never leaves this file.
// A Library answer here is one of: found (with the folder's entries), missing (no such Agent, Agent profile or folder),
// invalid (a root that is not the Library's, or a folder or a name that could leave it), refused (the Engine's key),
// unreachable, tooLarge (a file over the size gtmworks serves as an attachment), or — for a preview only — sandboxStopped
// (the Engine just listed the work folder, so it is up, but the work sandbox that holds the file's bytes did not answer).

// The work folder's `attachments/` holds a copy of each file the Agent was sent in a private Conversation (#3558), which
// its owner and Administrators alone read (ADR 0072). So the Library and the project folders show it, read it and change
// it for an Administrator only. A Role that cannot be read is not an Administrator's. `path` is the plain names of a
// place in the Agent's own work folder; one the path guard refuses is refused by it.
/** @param {any} db @param {string} company @param {string[]} path */
export async function copiesWithheld(db,company,path) {
 if(path[0]!=='attachments') return false;
 const {data}=await db.rpc('is_company_owner',{c:company});
 return data!==true;
}
/** @param {any} db @param {string} company @param {string} root @param {unknown} folder @param {unknown} [name] */
const withheld=async(db,company,root,folder,name)=>root==='work'&&await copiesWithheld(db,company,[...workSegments(folder)??[],...(typeof name==='string'?[name]:[])]);

// The Engine profile an Agent runs on, or null when this person does not see it in this Company.
// The Agent's profile as the person sees it (the Engine handle), or null when they do not see it or the Company has no
// Engine this install reaches.
/** @param {any} db @param {string} company @param {string} agent */
const agentProfile=async(db,company,agent)=>(await agentEngine(db,{company,agent})).engine;

// Each folder of the folder read carries how many files it holds and when the newest of them was saved, as the reference
// writes a folder's row (#194; design-reference: filesWord and libraryHTML): the Engine lists a folder's entries, so a
// folder's own entries are read for it, inside the same root. A folder that cannot be read now keeps no count (null),
// which is not "Empty".
/** @param {any} target the profile's handle @param {unknown} folder @param {import('./engine/files.mjs').LibraryRoot} root @param {import('./engine/files.mjs').LibraryEntry[]} entries */
async function counted(target,folder,root,entries) {
 const parent=typeof folder==='string'?folder:'';
 return await Promise.all(entries.map(async entry=>{
  if(!entry.isFolder) return {...entry,files:null,latest:null};
  const inside=await target.files.list(parent?`${parent}/${entry.name}`:entry.name,root);
  if(inside.state!=='found') return {...entry,files:null,latest:null};
  const times=inside.entries.filter(item=>!item.isFolder&&typeof item.time==='string').map(item=>item.time).sort();
  return {...entry,files:inside.entries.filter(item=>!item.isFolder).length,latest:times.at(-1)??null};
 }));
}

// One folder of one of the Agent's Library roots ('' for the root itself), each entry with its name, whether it is a
// folder, its size and its time — and, for a folder, how many files it holds and when the newest was saved. Every list
// is newest first (#1609, lib/library-order.mjs). A Company with no Engine of its own, or an Agent whose profile the
// Engine does not answer for, has nothing this page can show.
/** @param {any} db @param {{company:string,agent:unknown,folder?:unknown,root?:unknown}} request */
export async function agentLibrary(db,{company,agent,folder='',root='work'}) {
 if(!isUuid(agent)) return {state:'missing',entries:null};
 const at=libraryRoot(root);
 if(!at) return {state:'invalid',entries:null};
 const target=await agentProfile(db,company,agent);
 if(!target||await withheld(db,company,at,folder)) return {state:'missing',entries:null};
 const read=await target.files.list(folder,at);
 if(read.state!=='found') return {state:read.state,entries:null};
 const shown=[];
 for(const entry of read.entries) if(!await withheld(db,company,at,folder,entry.name)) shown.push(entry);
 return {state:'found',entries:libraryOrder(await counted(target,folder,at,shown))};
}

// One file of that folder, as bytes with its name and type, for the download route.
/** @param {any} db @param {{company:string,agent:unknown,folder?:unknown,name:unknown,root?:unknown}} request */
export async function agentFileDownload(db,{company,agent,folder='',name,root='work'}) {
 if(!isUuid(agent)) return {state:'missing'};
 const at=libraryRoot(root);
 if(!at) return {state:'invalid'};
 const target=await agentProfile(db,company,agent);
 if(!target||await withheld(db,company,at,folder,name)) return {state:'missing'};
 return await target.files.download({folder,name,root:at});
}

// The rows a workbook's preview draws under its head row, as a CSV's table draws its own (#195, #1604).
const sheetRows=7;
// One file of that folder, as the preview may draw it (#195): its name, its kind (a picture, text, a table, a workbook or
// none), its type, its whole size and whether more follows — and the text only for the kinds drawn as text. The folder is
// listed first, so the file must still be one of its entries, and a name that could leave the folder is refused before
// the Engine is asked. A picture and anything the dialog cannot draw are answered from that listed entry: their type
// from the name and their listed size, with no read of their bytes, because the Engine's read-text refuses a large file
// (413) where the dialog only needs its icon and Download. The Engine's own text is read for text and table kinds
// alone. A workbook is a zip of XML, so its bytes are read whole through the download's own guard and its first sheet is
// drawn as the table (#1641): one over the size gtmworks serves, or one this cannot read, is its icon and Download as
// before. A vector image or a page is `none` and its content never leaves this file, so no answer can carry something
// the dialog would not draw.
/** @param {any} db @param {{company:string,agent:unknown,folder?:unknown,name:unknown,root?:unknown}} request */
export async function agentFilePreview(db,{company,agent,folder='',name,root='work'}) {
 if(!isUuid(agent)) return {state:'missing',preview:null};
 const at=libraryRoot(root);
 if(!at) return {state:'invalid',preview:null};
 const target=await agentProfile(db,company,agent);
 if(!target||await withheld(db,company,at,folder,name)) return {state:'missing',preview:null};
 const one=workSegments(name);
 if(!one||one.length!==1) return {state:'invalid',preview:null};
 const list=await target.files.list(folder,at);
 if(list.state!=='found') return {state:list.state,preview:null};
 const entry=list.entries.find(item=>item.name===name);
 if(!entry) return {state:'missing',preview:null};
 if(entry.isFolder) return {state:'invalid',preview:null};
 const picture=pictureType(entry.name);
 const kind=picture?'image':filePreviewKind(entry.name,'');
 const byteSize=Number.isSafeInteger(entry.size)&&entry.size>=0?entry.size:0;
 const none={name:entry.name,kind:'none',type:picture||'application/octet-stream',byteSize,truncated:false,text:null};
 if(kind!=='text'&&kind!=='table'&&kind!=='sheet') return {state:'found',preview:{...none,kind}};
 if(kind==='sheet') {
  const read=await target.files.download({folder,name,root:at});
  if(read.state==='unreachable'&&at==='work') return {state:'sandboxStopped',preview:null};
  if(read.state!=='found') return read.state==='tooLarge'?{state:'found',preview:none}:{state:read.state,preview:null};
  return {state:'found',preview:await sheetBody({name:read.name,type:read.type,body:read.body})??none};
 }
 const read=await target.files.read({folder,name,root:at});
 if(read.state==='unreachable'&&at==='work') return {state:'sandboxStopped',preview:null};
 if(read.state!=='found') return {state:read.state,preview:null};
 const drawn=filePreviewKind(read.name,read.type);
 return {state:'found',preview:{name:read.name,kind:drawn,type:read.type,byteSize:read.byteSize,truncated:read.truncated,
  text:drawn==='text'||drawn==='table'?read.text:null}};
}

/**
 * A workbook's first sheet as the preview draws it (#1641), or null for one this cannot read. The sheet's first row is
 * the table's head, and its other rows are counted as a CSV's are.
 * @param {{name:string,type:string,body:Uint8Array}} file
 */
async function sheetBody({name,type,body}) {
 const sheet=await sheetPreview(body,sheetRows+1);
 if(!sheet) return null;
 const head=sheet.total>1?sheet.rows[0]:null;
 return {name,kind:/** @type {const} */('sheet'),type,byteSize:body.byteLength,truncated:false,text:null,
  sheet:{head,rows:head?sheet.rows.slice(1):sheet.rows,total:head?sheet.total-1:sheet.total,sheets:sheet.sheets}};
}

/**
 * A file whose bytes gtmworks already holds (a Card's file, #2984), as the Library's preview draws it: the same kinds
 * and the same cut as agentFilePreview, its text the first part the Engine's own read-text would give, and none for a
 * binary text or a kind the dialog does not draw.
 * @param {{name:string,type:string,body:Uint8Array}} file
 */
export async function bytesPreview({name,type,body}) {
 const kind=pictureType(name)?'image':filePreviewKind(name,'');
 const byteSize=body.byteLength;
 const none={name,kind:/** @type {'image'|'text'|'table'|'sheet'|'none'} */('none'),type,byteSize,truncated:false,text:/** @type {string|null} */(null)};
 if(kind==='sheet') return await sheetBody({name,type,body})??none;
 if(kind!=='text'&&kind!=='table') return {...none,kind};
 const data=body.subarray(0,previewLimit);
 if(looksBinary(data)) return none;
 return {...none,kind,truncated:byteSize>previewLimit,text:new TextDecoder().decode(data,{stream:byteSize>previewLimit})};
}

// A person changes an Agent's Library (#1260, #1263): deletes one file or one empty folder of any of its three roots,
// uploads a file to its work folder, or makes a folder there. The folder and the name pass #194's path guard, and an
// upload or a new folder anywhere but the work folder is refused (invalid), before the database or the Engine is asked.
// The database then checks that they may (check_library_change: an active Administrator or Manager who sees the Agent);
// then the Engine driver makes the change, under the guards of lib/engine/files.mjs (a generated root through the
// Engine's own delete, only an entry the folder lists as its own; the work folder through gtmworks's plugin, in the
// sandbox; a folder deleted only when empty); then one row of the Company's log names who did it, the Agent, the root
// and the path inside it (log_library_change), and never a file's content. A change the Engine made is told as made
// whatever the log says: a log the database refuses goes to the server's log, never back as a failure a retry would then
// find done. Beside the driver's own states (lib/engine/files.d.mts): notAllowed and failed.
/** @param {any} db @param {string} company @param {unknown} agent @param {{folder:unknown,name:unknown,root:unknown}} place @param {(target:any,at:'work'|'images'|'videos')=>Promise<{state:string}>} change @param {{act:string,done:string,workOnly:boolean}} what */
async function libraryChange(db,company,agent,{folder,name,root},change,{act,done,workOnly}) {
 if(!isUuid(agent)) return {state:'missing'};
 const at=root===undefined?null:libraryRoot(root);
 const segments=workSegments(folder); const one=workSegments(name);
 if(!at||workOnly&&at!=='work'||!segments||!one||one.length!==1) return {state:'invalid'};
 const target=await agentProfile(db,company,agent);
 if(!target) return {state:'missing'};
 const checked=await db.rpc('check_library_change',{c:company,agent});
 if(checked.error) return {state:checked.error.message==='agentLibraryNotAllowed'?'notAllowed':'failed'};
 if(await withheld(db,company,at,folder,name)) return {state:'missing'};
 const made=await change(target,at);
 if(made.state!==done) return {state:made.state};
 const path=[...segments,name].join('/');
 const logged=await db.rpc('log_library_change',{c:company,agent,act,root:at,path});
 if(logged.error) console.error(JSON.stringify({event:'agent_library_log_failed',company,agent,code:logged.error.code??null}));
 return {state:done};
}
/** @param {any} db @param {{company:string,agent:unknown,folder?:unknown,name:unknown,root?:unknown}} request */
export async function agentFileDelete(db,{company,agent,folder='',name,root}) {
 return await libraryChange(db,company,agent,{folder,name,root},(target,at)=>target.files.remove({folder,name,root:at}),{act:'deleted',done:'deleted',workOnly:false});
}
// One file into the work folder: its bytes whole (the route reads them up to the upload limit first).
/** @param {any} db @param {{company:string,agent:unknown,folder?:unknown,name:unknown,body:Uint8Array}} request */
export async function agentFileUpload(db,{company,agent,folder='',name,body}) {
 if(!(body instanceof Uint8Array)) return {state:'invalid'};
 return await libraryChange(db,company,agent,{folder,name,root:'work'},target=>target.files.upload({folder,name,body}),{act:'uploaded',done:'uploaded',workOnly:true});
}
// One folder made in the work folder.
/** @param {any} db @param {{company:string,agent:unknown,folder?:unknown,name:unknown}} request */
export async function agentFolderMake(db,{company,agent,folder='',name}) {
 return await libraryChange(db,company,agent,{folder,name,root:'work'},target=>target.files.makeFolder({folder,name}),{act:'folder_made',done:'made',workOnly:true});
}
