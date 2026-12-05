import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { supabaseSettings } from './supabase-settings.mjs';
import { fileBucket, largestFile } from '../addons/plan-board/contract.mjs';
import { isUuid } from './uuid.mjs';

// The Plan board's files in the install's storage (#1375, spec #1365 stories 45 to 47, ADR 0045): attachments, uploaded
// covers and uploaded stickers, each in its Company's folder of the private bucket `plan-board`
// (supabase/migrations/20270617013750_plan_board_files.sql), never in the Engine. Only the server's own key reaches the
// bucket. gtmworks's gate (lib/plan-board-gate.mjs) stores, sends and deletes a file on the Add-on's word
// (addons/plan-board/contract.mjs, fileHeaders), always inside the Company the gate let the person in for, so no answer of
// the Add-on reaches another Company's files; the worker deletes a Company's files once its Plan board data is deleted.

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
 * column, 0007_attachments.sql), else bytes. @param {string|null|undefined} type
 */
export function fileType(type) {
 const said=String(type??'').split(';')[0].trim().toLowerCase();
 return said.length<=191&&/^[a-z0-9][a-z0-9!#$&^_.+-]{0,63}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/.test(said)?said:'application/octet-stream';
}

/**
 * A file a page sent, stored in its Company's folder under a new id: the id, its size and its type; `tooLarge` when it
 * is past `largestFile` (nothing is kept), and null when the storage did not take it.
 * @param {string} company @param {ReadableStream<Uint8Array>|null} body @param {string|null} type the request's type
 * @returns {Promise<{id:string,size:number,type:string}|{tooLarge:true}|null>}
 */
export async function storeFile(company,body,type,{storage=storageOf(),fetching=fetch}={}) {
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
 const id=randomUUID(), kept=fileType(type);
 const answer=await fetching(`${storage.url}/storage/v1/object/${fileBucket}/${pathOf(company,id)}`,{method:'POST',
  headers:{authorization:`Bearer ${storage.key}`,apikey:storage.key,'content-type':kept,'x-upsert':'false','cache-control':'no-store'},
  body:Buffer.concat(parts),signal:AbortSignal.timeout(60000)}).catch(()=>null);
 if(!answer?.ok) { await answer?.body?.cancel(); return null; }
 await answer.body?.cancel();
 return {id,size,type:kept};
}

/**
 * A file of a Company, as the storage answers it (its body to stream), or null when it is not there.
 * @param {string} company @param {string} id
 */
export async function readFile(company,id,{storage=storageOf(),fetching=fetch}={}) {
 if(!storage||!isUuid(id)) return null;
 const answer=await fetching(`${storage.url}/storage/v1/object/authenticated/${fileBucket}/${pathOf(company,id)}`,{
  headers:{authorization:`Bearer ${storage.key}`,apikey:storage.key},signal:AbortSignal.timeout(60000)}).catch(()=>null);
 if(!answer?.ok||!answer.body) { await answer?.body?.cancel(); return null; }
 return answer;
}

/**
 * Files of a Company deleted from the storage, by their ids; an id that is no id is left alone. Whether they went.
 * @param {string} company @param {string[]} ids
 */
export async function dropFiles(company,ids,{storage=storageOf(),fetching=fetch}={}) {
 const prefixes=ids.filter(id=>isUuid(id)).map(id=>pathOf(company,id));
 if(!storage||!prefixes.length) return false;
 const answer=await fetching(`${storage.url}/storage/v1/object/${fileBucket}`,{method:'DELETE',
  headers:{authorization:`Bearer ${storage.key}`,apikey:storage.key,'content-type':'application/json'},
  body:JSON.stringify({prefixes}),signal:AbortSignal.timeout(30000)}).catch(()=>null);
 await answer?.body?.cancel();
 return Boolean(answer?.ok);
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

/**
 * Files of a Company whose rows are gone (an attachment or a sticker upload deleted, or a file the Add-on refused), deleted
 * from the storage for good: written first on the list the worker reads (public.plan_board_file_drops), deleted, then
 * taken off it. A delete the storage refused, or one the server stopping cut off, stays on the list for the worker.
 * @param {string} company @param {string[]} ids
 */
export async function forgetFiles(company,ids,{storage=storageOf(),fetching=fetch,db=serviceDb()}={}) {
 const files=[...new Set(ids.filter(id=>isUuid(id)).map(id=>id.toLowerCase()))];
 if(!isUuid(company)||!files.length) return;
 const listed=db?!(await db.from('plan_board_file_drops').upsert(files.map(file=>({company_id:company,file})),{onConflict:'company_id,file',ignoreDuplicates:true})).error:false;
 if(await dropFiles(company,files,{storage,fetching})&&listed) await db.from('plan_board_file_drops').delete().eq('company_id',company).in('file',files);
}

/**
 * The worker's pass for files whose delete did not finish at once (#1375): each one listed more than a minute ago is
 * deleted from its Company's folder and taken off the list. @param {any} db the worker's own client @returns {Promise<number>}
 */
export async function dropForgottenFiles(db,{storage=storageOf(),fetching=fetch,now=Date.now()}={}) {
 if(!storage) return 0;
 const {data,error}=await db.from('plan_board_file_drops').select('company_id,file')
  .lt('asked_at',new Date(now-60000).toISOString()).order('asked_at').limit(500);
 if(error) throw new Error(error.message);
 /** @type {Map<string,string[]>} */
 const byCompany=new Map();
 for(const row of data??[]) byCompany.set(row.company_id,[...(byCompany.get(row.company_id)??[]),row.file]);
 let dropped=0;
 /** @type {unknown} */
 let failed=null;
 // As in the erasure pass, one Company that fails holds up no other.
 for(const [company,files] of byCompany) {
  try {
   for(let index=0;index<files.length;index+=100) {
    const some=files.slice(index,index+100);
    if(!await dropFiles(company,some,{storage,fetching})) throw new Error('Deleting a Company\'s Plan board files failed.');
    const {error:gone}=await db.from('plan_board_file_drops').delete().eq('company_id',company).in('file',some);
    if(gone) throw new Error(gone.message);
    dropped+=some.length;
   }
  } catch(error) { failed??=error; }
 }
 if(failed) throw failed;
 return dropped;
}

/**
 * The worker's pass (#1375): for each Company whose Plan board data an Administrator deleted and the Add-on has erased
 * (public.addon_erasures), every file of its folder stored up to the request goes, and the request's files are marked
 * erased. A file stored after the request (on a board made after it, which stays) stays. One Company that fails is
 * tried again on the next pass. @param {any} db the worker's own client @returns {Promise<number>} files deleted
 */
export async function erasePlanBoardFiles(db,{storage=storageOf(),fetching=fetch}={}) {
 if(!storage) return 0;
 const {data:erasures,error}=await db.rpc('plan_board_files_to_erase');
 if(error) throw new Error(error.message);
 let deleted=0;
 // One Company whose files cannot be deleted holds up no other: each is tried, and the pass fails at its end, naming
 // the first failure, so the loop logs it and tries the failed ones again.
 /** @type {unknown} */
 let failed=null;
 for(const erasure of erasures??[]) {
  try {
   const before=new Date(erasure.requested_at).getTime();
   // The listing pages by offset over the live folder, so a file deleted meanwhile can make it skip one: the folder is
   // listed again until a whole pass finds nothing left to delete, and only then is the request's files marked erased.
   for(;;) {
    /** @type {string[]} */
    const going=[];
    for(let offset=0;;offset+=1000) {
     const answer=await fetching(`${storage.url}/storage/v1/object/list/${fileBucket}`,{method:'POST',
      headers:{authorization:`Bearer ${storage.key}`,apikey:storage.key,'content-type':'application/json'},
      body:JSON.stringify({prefix:`${String(erasure.company_id).toLowerCase()}/`,limit:1000,offset,sortBy:{column:'name',order:'asc'}}),signal:AbortSignal.timeout(30000)});
     if(!answer.ok) throw new Error(`Listing a Company's Plan board files failed: ${answer.status}`);
     const page=await answer.json();
     for(const file of page) if(file.id&&isUuid(file.name)&&new Date(file.created_at).getTime()<=before) going.push(file.name);
     if(page.length<1000) break;
    }
    if(!going.length) break;
    for(let index=0;index<going.length;index+=100) {
     if(!await dropFiles(erasure.company_id,going.slice(index,index+100),{storage,fetching})) throw new Error('Deleting a Company\'s Plan board files failed.');
    }
    deleted+=going.length;
   }
   const {error:marked}=await db.rpc('plan_board_files_erased',{erasure:erasure.id});
   if(marked) throw new Error(marked.message);
  } catch(error) { failed??=error; }
 }
 if(failed) throw failed;
 return deleted;
}
