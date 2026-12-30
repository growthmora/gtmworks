import { createHash, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { supabaseSettings } from './supabase-settings.mjs';
import { fileBucket, imageType, imageTypes, largestFile, profilePhotoName } from '../addons/plan-board/contract.mjs';
import { isUuid } from './uuid.mjs';

// The Plan board's files in the install's storage (#1375, spec #1365 stories 45 to 47, ADR 0045): attachments, uploaded
// covers, uploaded stickers and the images of a card's description (#1719), each in its Company's folder of the private
// bucket `plan-board`
// (supabase/migrations/20270617013750_plan_board_files.sql), never in the Engine. Only the server's own key reaches the
// bucket. gtmworks's gate (lib/plan-board-gate.mjs) stores, sends and deletes a file on the Add-on's word
// (addons/plan-board/contract.mjs, fileHeaders), always inside the Company the gate let the person in for, so no answer of
// the Add-on reaches another Company's files. A file is deleted by its row: the list public.plan_board_file_drops holds
// every file no row names, the Add-on writing to it in the transaction that deletes a row, and the worker deletes what
// is on it (supabase/migrations/20270617013750_plan_board_files.sql). A file a row names that is not stored yet (a copy,
// or an image carried from the Add-on's schema) waits on public.plan_board_file_writes, and the worker writes it
// (`writeWaitingFiles`, supabase/migrations/20270621017190_plan_board_file_writes.sql).

/** Where the storage answers and the server's key, read at run time; null where the server has none (a unit test). */
function storageOf(env=process.env) {
 const url=supabaseSettings(env).url, key=env.SUPABASE_SERVICE_ROLE_KEY;
 return url&&key?{url:url.replace(/\/$/,''),key}:null;
}
/** A file's path in the bucket: its Company's folder and its id, both checked. @param {string} company @param {string} id */
function pathOf(company,id) {
 if(!isUuid(company)||!isUuid(id)) throw new Error('A Plan board file is named by its Company and its own id.');
 return `${company.toLowerCase()}/${id.toLowerCase()}`;
}
/**
 * A type a file is kept with: the one the browser gave when it is a plain media type of at most 191 letters (the Add-on's
 * column, 0011_attachments.sql), else bytes. @param {string|null|undefined} type
 */
export function fileType(type) {
 const said=String(type??'').split(';')[0].trim().toLowerCase();
 return said.length<=191&&/^[a-z0-9][a-z0-9!#$&^_.+-]{0,63}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/.test(said)?said:'application/octet-stream';
}

/**
 * The type a sent file is kept with (#1719): an image's, read from its own bytes, whatever its sender called it, so an
 * image is kept as the image it is, and a file that only says it is one (an SVG, a page), or an MP4 video, is kept as bytes; any other, the
 * type the browser gave (`fileType`). @param {string|null|undefined} type @param {Buffer} bytes
 */
export function keptType(type,bytes) {
 const said=fileType(type), image=imageType(bytes);
 // A video a page plays (#5555) is one by its bytes too: an MP4 file names its kind in its first box.
 const claimed=imageTypes.includes(said)||(said==='video/mp4'&&bytes.toString('latin1',4,8)!=='ftyp');
 return image??(claimed?'application/octet-stream':said);
}

/**
 * A file a page sent, stored in its Company's folder under a new id: the id, its size and its type (`keptType`); `tooLarge` when it
 * is past `largestFile` (nothing is kept), and null when it could not be listed or the storage did not take it. The
 * whole body is read first; `listing` then names the id (`listUpload`), so a file is listed only once nothing is left to
 * wait for but the one write to storage, given up after `storeWait`. A write that failed stays listed for the worker.
 * @param {string} company @param {ReadableStream<Uint8Array>|null} body @param {string|null} type the request's type
 * @param {{storage?:{url:string,key:string}|null,fetching?:typeof fetch,listing?:()=>Promise<string|null>}} [options]
 * @returns {Promise<{id:string,size:number,type:string}|{tooLarge:true}|null>}
 */
export async function storeFile(company,body,type,{storage=storageOf(),fetching=fetch,listing=async()=>randomUUID()}={}) {
 if(!storage) return null;
 /** @type {Uint8Array[]} */
 const parts=[];
 let size=0;
 if(body) {
  const reader=body.getReader();
  for(;;) {
   const {done,value}=await reader.read();
   if(done) break;
   size+=value.byteLength;
   if(size>largestFile) { await reader.cancel().catch(()=>{}); return {tooLarge:true}; }
   parts.push(value);
  }
 }
 const listed=Date.now();
 const id=await listing();
 if(!id) return null;
 // A write begins at most `storeWait` after its listing and is given up `storeWait` later, so it is over long before the
 // worker may take the upload (ten minutes on): a gate held up past that writes nothing.
 if(Date.now()-listed>storeWait) return null;
 const bytes=Buffer.concat(parts);
 const kept=keptType(type,bytes);
 const answer=await fetching(`${storage.url}/storage/v1/object/${fileBucket}/${pathOf(company,id)}`,{method:'POST',
  headers:{authorization:`Bearer ${storage.key}`,apikey:storage.key,'content-type':kept,'x-upsert':'false','cache-control':'no-store'},
  body:bytes,signal:AbortSignal.timeout(storeWait)}).catch(()=>null);
 if(!answer?.ok) { await answer?.body?.cancel(); return null; }
 await answer.body?.cancel();
 return {id,size,type:kept};
}

/**
 * A file of a Company, as the storage answers it (its body to stream), or null when it is not there. With `range`, a
 * `Range` header, only those bytes (206), or 416 when the file has none there (#5555).
 * @param {string} company @param {string} id @param {{storage?:{url:string,key:string}|null,fetching?:typeof fetch,range?:string|null}} [options]
 */
export async function readFile(company,id,{storage=storageOf(),fetching=fetch,range=null}={}) {
 if(!storage||!isUuid(id)) return null;
 const answer=await fetching(`${storage.url}/storage/v1/object/authenticated/${fileBucket}/${pathOf(company,id)}`,{
  headers:{authorization:`Bearer ${storage.key}`,apikey:storage.key,...(range?{range}:{})},signal:AbortSignal.timeout(60000)}).catch(()=>null);
 if(range&&answer?.status===416) return answer;
 if(!answer?.ok||!answer.body) { await answer?.body?.cancel(); return null; }
 return answer;
}

/**
 * The id a card front's cover copy of a file is kept under (#3916): made from the file's own id alone, so the same cover
 * always asks for one copy and deleting the original can delete it too.
 * @param {string} id the original file's id
 */
export function frontFileId(id) {
 if(!isUuid(id)) throw new Error('A Plan board file is named by its own id.');
 const hex=createHash('sha256').update(`plan-board-front:${id.toLowerCase()}`).digest('hex');
 return `${hex.slice(0,8)}-${hex.slice(8,12)}-4${hex.slice(13,16)}-8${hex.slice(17,20)}-${hex.slice(20,32)}`;
}

/** A front-sized WebP copy of an image's bytes (#3916): about 480 px wide, never enlarged. Null where no image library is available. @param {Buffer} bytes */
async function resizeFront(bytes) {
 try {
  const { default: sharp }=await import('sharp');
  return await sharp(bytes,{animated:false}).rotate().resize({width:480,withoutEnlargement:true}).webp({quality:80}).toBuffer();
 } catch { return null; }
}

/**
 * A card front's cover copy of an image (#3916): the WebP kept beside the original in its Company's folder, made on its
 * first ask and kept there, or the original bytes are left to be sent while no copy can be made.
 * @param {string} company @param {string} id the original file's id
 * @param {{storage?:{url:string,key:string}|null,fetching?:typeof fetch,resizing?:(bytes:Buffer)=>Promise<Buffer|null>}} [options]
 * @returns {Promise<Response|null>}
 */
export async function frontFile(company,id,{storage=storageOf(),fetching=fetch,resizing=resizeFront}={}) {
 if(!isUuid(id)) return null;
 const front=frontFileId(id);
 const kept=await readFile(company,front,{storage,fetching});
 if(kept) return kept;
 const source=await readFile(company,id,{storage,fetching});
 if(!source) return null;
 let bytes=null;
 try { bytes=await resizing(Buffer.from(await source.arrayBuffer())); }
 catch { /* no copy can be made: the original is sent */ }
 if(!bytes?.length) return null;
 await writeFile(company,front,{bytes,type:'image/webp'},{storage,fetching});
 return new Response(bytes,{status:200,headers:{'content-type':'image/webp','content-length':String(bytes.length)}});
}

/**
 * A person's profile photo (#3514), from the install's private `profile-photos` bucket (20270712034180_your_profile.sql),
 * by the name public.people.photo gives it, as the storage answers it; null for a name of any other shape or a file not
 * there. The gate reads it on the Add-on's word alone, for a face the Add-on says the reader may see (lib/plan-board-gate.mjs sentPhoto).
 * @param {string} name
 */
export async function readProfilePhoto(name,{storage=storageOf(),fetching=fetch}={}) {
 if(!storage||!profilePhotoName.test(name)) return null;
 const answer=await fetching(`${storage.url}/storage/v1/object/authenticated/profile-photos/${name}`,{
  headers:{authorization:`Bearer ${storage.key}`,apikey:storage.key},signal:AbortSignal.timeout(60000)}).catch(()=>null);
 if(!answer?.ok||!answer.body) { await answer?.body?.cancel(); return null; }
 return answer;
}

/**
 * Files of a Company deleted from the storage, by their ids; an id that is no id is left alone. Whether they went.
 * `fronts`: with a deleted file, its card front's cover copy too (#3916).
 * @param {string} company @param {string[]} ids
 * @param {{storage?:{url:string,key:string}|null,fetching?:typeof fetch,fronts?:boolean}} [options]
 */
export async function dropFiles(company,ids,{storage=storageOf(),fetching=fetch,fronts=false}={}) {
 const prefixes=ids.filter(id=>isUuid(id)).flatMap(id=>fronts?[pathOf(company,id),pathOf(company,frontFileId(id))]:[pathOf(company,id)]);
 if(!storage||!prefixes.length) return false;
 const answer=await fetching(`${storage.url}/storage/v1/object/${fileBucket}`,{method:'DELETE',
  headers:{authorization:`Bearer ${storage.key}`,apikey:storage.key,'content-type':'application/json'},
  body:JSON.stringify({prefixes}),signal:AbortSignal.timeout(30000)}).catch(()=>null);
 await answer?.body?.cancel();
 return Boolean(answer?.ok);
}

/**
 * A file written to its Company's folder as it waits there (#1719): a copy of the Company's file `source`, made by the
 * storage itself, or the bytes given, with their type. Written again over what a write that failed half way left. Whether
 * it is there now; `gone` when the source is not in the storage, so no copy can ever be made of it.
 * @param {string} company @param {string} id @param {{source?:string|null,type?:string|null,bytes?:Buffer|null}} what
 * @returns {Promise<boolean|'gone'>}
 */
export async function writeFile(company,id,{source=null,type=null,bytes=null},{storage=storageOf(),fetching=fetch}={}) {
 if(!storage) return false;
 const headers={authorization:`Bearer ${storage.key}`,apikey:storage.key,'x-upsert':'true'};
 const answer=source
  ?await fetching(`${storage.url}/storage/v1/object/copy`,{method:'POST',headers:{...headers,'content-type':'application/json'},
   body:JSON.stringify({bucketId:fileBucket,sourceKey:pathOf(company,source),destinationKey:pathOf(company,id)}),signal:AbortSignal.timeout(storeWait)}).catch(()=>null)
  :await fetching(`${storage.url}/storage/v1/object/${fileBucket}/${pathOf(company,id)}`,{method:'POST',
   headers:{...headers,'content-type':String(type),'cache-control':'no-store'},body:bytes,signal:AbortSignal.timeout(storeWait)}).catch(()=>null);
 if(!answer) return false;
 const said=await answer.text().catch(()=>'');
 if(answer.ok) return true;
 // The storage says a missing object is not found, as a 404 or as a 400 that says so.
 return source&&(answer.status===404||/not.?found/i.test(said))?'gone':false;
}

/** A database answer's data, or its error thrown. @template T @param {{data?:T,error:{message:string}|null}} answer */
const dataOf=answer=>{ if(answer.error) throw new Error(answer.error.message); return answer.data; };
/** A bytea as PostgREST writes it, its hex text after \x, as bytes; null for anything else. @param {unknown} hex */
const byteaOf=hex=>typeof hex==='string'&&/^\\x(?:[0-9a-f]{2})+$/i.test(hex)?Buffer.from(hex.slice(2),'hex'):null;

/**
 * The worker's pass for files a row names that are not in the storage yet (#1719, public.plan_board_file_writes): each
 * written to its Company's folder (`writeFile`), then taken off the list. One whose row was deleted meanwhile (its file
 * is on the list of files to delete) is not written, unless a copy waiting is made from it; a copy whose source still
 * waits to be written waits for it; one whose source is gone is let go, with a line in the log. A file waiting holds its
 * own delete and its source's until it is taken off (plan_board_files_to_drop). The pass reads every file waiting, a
 * hundred at a time, and tries each once: one whose write fails is tried again on the next pass, and holds up no other.
 * @param {any} db the worker's own client @returns {Promise<number>} files written
 */
export async function writeWaitingFiles(db,{storage=storageOf(),fetching=fetch}={}) {
 if(!storage) return 0;
 let written=0, kept=0;
 /** @type {unknown} */
 let failed=null;
 for(;;) {
  // The files taken off move those after them up; those kept stay ahead of them, in the order they were asked.
  const waiting=dataOf(await db.from('plan_board_file_writes').select('company_id,file,source,type').order('asked_at').order('file').range(kept,kept+99));
  if(!waiting?.length) break;
  for(const row of waiting) {
   try {
    const of=(/** @type {string} */ table,/** @type {string} */ columns,/** @type {string} */ file)=>db.from(table).select(columns).eq('company_id',row.company_id).eq('file',file).maybeSingle();
    const copied=async()=>Boolean(dataOf(await db.from('plan_board_file_writes').select('file').eq('company_id',row.company_id).eq('source',row.file).limit(1))?.length);
    if(!dataOf(await of('plan_board_file_drops','file',row.file))||await copied()) {
     if(row.source&&dataOf(await of('plan_board_file_writes','file',row.source))) { kept++; continue; }
     const bytes=row.source?null:byteaOf(dataOf(await of('plan_board_file_writes','bytes',row.file))?.bytes);
     if(row.source||bytes) {
      const done=await writeFile(row.company_id,row.file,{source:row.source,type:row.type,bytes},{storage,fetching});
      if(!done) throw new Error('Writing a Plan board file to storage failed.');
      if(done==='gone') console.error(`A copy of Plan board file ${row.source} was not made: it is not in the storage.`);
      else written++;
     }
    }
    dataOf(await db.from('plan_board_file_writes').delete().eq('company_id',row.company_id).eq('file',row.file));
   } catch(error) { kept++; failed??=error; }
  }
 }
 if(failed) throw failed;
 return written;
}

/** A pass's count, or its error, without stopping the passes after it. @param {Promise<number>} pass */
const settled=pass=>pass.then(value=>({value,error:/** @type {unknown} */(null)}),error=>({value:0,error}));
/**
 * The worker's pass for the Plan board's files (#1375, #1719): the files waiting to be written are written first, then
 * the files no row names deleted, each pass whatever the other did. @param {any} db the worker's own client
 */
export async function keepPlanBoardFiles(db,{storage=storageOf(),fetching=fetch}={}) {
 const writes=await settled(writeWaitingFiles(db,{storage,fetching}));
 const drops=await settled(dropForgottenFiles(db,{storage,fetching}));
 for(const pass of [writes,drops]) if(pass.error) throw pass.error;
 return {written:writes.value,dropped:drops.value};
}

/** @type {any} */
let service;
/** The server's own client of the database, for the list of files waiting to go; null where the server has none. */
function serviceDb(env=process.env) {
 if(service!==undefined) return service;
 const url=supabaseSettings(env).url, key=env.SUPABASE_SERVICE_ROLE_KEY;
 service=url&&key?createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}}):null;
 return service;
}

/** How long one write of a file to storage may take, after which it is given up. */
const storeWait=60000;

/**
 * A new file's id, listed before the file is stored (public.plan_board_file_drops, as an upload): the Add-on takes it off
 * the list in the transaction that makes its row, so a file no row takes (its request refused, its answer lost, the
 * server stopped) is deleted by the worker, ten minutes on (plan_board_files_to_drop), well after the write to storage
 * was given up (`storeWait`). Null when it could not be listed: nothing is stored then.
 * @param {string} company @returns {Promise<string|null>}
 */
export async function listUpload(company,{db=serviceDb()}={}) {
 if(!db||!isUuid(company)) return null;
 const id=randomUUID();
 const {error}=await db.from('plan_board_file_drops').insert({company_id:company,file:id,upload:true});
 return error?null:id;
}

/**
 * After a file's write to storage: whether its upload is still listed and not taken by the worker, so the Add-on may
 * take it. One the worker took meanwhile is listed again for it (public.plan_board_file_stored), and is no file. The
 * check is asked again while the database does not answer (`waits`), so a failed check does not leave the file off the list.
 * @param {string} company @param {string} id @param {{db?:any,waits?:number[]}} [options]
 */
export async function uploadStored(company,id,{db=serviceDb(),waits=[250,1000,4000]}={}) {
 if(!db) return false;
 for(let tries=0;;tries++) {
  /** @type {{data:unknown,error:unknown}} */
  let answer;
  try { answer=await db.rpc('plan_board_file_stored',{company,stored:id}); } catch(thrown) { answer={data:null,error:thrown}; }
  if(!answer.error) return answer.data===true;
  if(tries>=waits.length) return false;
  await new Promise(resolve=>setTimeout(resolve,waits[tries]));
 }
}

/**
 * A file a page sent, as the gate takes it (#1375): listed once read (`listUpload`), written (`storeFile`), then checked
 * (`uploadStored`) whatever the write answered, since a write whose answer was lost may have landed: the check lists
 * again an upload the worker took meanwhile. The file, for the Add-on to take; `tooLarge`; or null, when it is no file
 * (it is then on the list for the worker, or was never listed nor written).
 * @param {string} company @param {ReadableStream<Uint8Array>|null} body @param {string|null} type
 * @param {{storage?:{url:string,key:string}|null,fetching?:typeof fetch,db?:any,waits?:number[]}} [options]
 * @returns {Promise<{id:string,size:number,type:string}|{tooLarge:true}|null>}
 */
export async function storeUpload(company,body,type,{storage=storageOf(),fetching=fetch,db=serviceDb(),waits}={}) {
 /** @type {string|null} */
 let id=null;
 const kept=await storeFile(company,body,type,{storage,fetching,listing:async()=>(id=await listUpload(company,{db}))});
 if(kept&&'tooLarge' in kept) return kept;
 if(!id) return null;
 const free=await uploadStored(company,id,{db,waits});
 return kept&&free?kept:null;
}

/**
 * Files of a Company deleted at once, which no row names (an upload the Add-on refused, its transaction rolled back):
 * deleted from storage, then taken off the list. One whose delete fails stays on the list for the worker.
 * @param {string} company @param {string[]} ids
 */
export async function forgetFiles(company,ids,{storage=storageOf(),fetching=fetch,db=serviceDb()}={}) {
 const files=[...new Set(ids.filter(id=>isUuid(id)).map(id=>id.toLowerCase()))];
 if(!db||!isUuid(company)||!files.length) return;
 if(await dropFiles(company,files,{storage,fetching})) await db.from('plan_board_file_drops').delete().eq('company_id',company).in('file',files);
}

/**
 * An upload once the Add-on answered (#1375), by its answer's status. Refused (a 4xx: the refusal is thrown inside the
 * Add-on's transaction, which rolled back), it is deleted at once. Any other answer leaves it as it is: taken by its row
 * on a success; on a 5xx the Add-on may have committed and lost its commit's acknowledgement, so the worker deletes it
 * only if no row took it off the list. @param {string} company @param {string} id @param {number} status
 */
export async function settleUpload(company,id,status,{storage=storageOf(),fetching=fetch,db=serviceDb()}={}) {
 if(status>=400&&status<500) await forgetFiles(company,[id],{storage,fetching,db});
}

/**
 * The worker's pass (#1375): the files on the list (public.plan_board_file_drops) it takes, each deleted from its
 * Company's folder and then taken off the list. A row deleted lists its file at once, an upload no row took after ten
 * minutes; one whose delete fails is taken again on the next pass, and one Company that fails holds up no other.
 * @param {any} db the worker's own client @returns {Promise<number>} files deleted
 */
export async function dropForgottenFiles(db,{storage=storageOf(),fetching=fetch}={}) {
 if(!storage) return 0;
 const {data,error}=await db.rpc('plan_board_files_to_drop');
 if(error) throw new Error(error.message);
 /** @type {Map<string,string[]>} */
 const byCompany=new Map();
 for(const row of data??[]) byCompany.set(row.company_id,[...(byCompany.get(row.company_id)??[]),row.file]);
 let dropped=0;
 /** @type {unknown} */
 let failed=null;
 for(const [company,files] of byCompany) {
  try {
   for(let index=0;index<files.length;index+=100) {
    const some=files.slice(index,index+100);
    if(!await dropFiles(company,some,{storage,fetching,fronts:true})) throw new Error('Deleting a Company\'s Plan board files failed.');
    // Only rows still taken: one listed again meanwhile (plan_board_file_stored) waits for the next pass.
    const {error:gone}=await db.from('plan_board_file_drops').delete().eq('company_id',company).in('file',some).not('taken_at','is',null);
    if(gone) throw new Error(gone.message);
    dropped+=some.length;
   }
  } catch(error) { failed??=error; }
 }
 if(failed) throw failed;
 return dropped;
}
