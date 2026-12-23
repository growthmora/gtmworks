// Who wrote each person's message in a Conversation (#3903): a row about people (ADR 0033), joined to the Engine's
// message by the send key (#2755) or the Engine's row number, never keeping the message's words. Messages from before
// this table, or whose send key never reached an Engine row, are its owner's.
import { photoHref } from './person-profile.mjs';
import { logActionFailure } from './diagnostics.mjs';
import { serviceDb } from './company-engine.mjs';

/** @typedef {{id:string,name:string,photo:string|null}} Writer */
/** @typedef {{rpc:(name:string,args:object)=>PromiseLike<{data?:unknown,error:any}>}} Service */
/** @typedef {{from:(table:string)=>any}} Database */

/** Records the writer of a person's message, by its send key and, once known, the Engine's row of it. A write that
 * fails leaves the message going and is logged by name, as a sign-in or a fallback's record is.
 * @param {Service} service @param {{company:string,conversation:string,sendKey?:string,person:string,row?:number}} sent */
export async function recordConversationWriter(service,{company,conversation,sendKey,person,row}) {
 if(!sendKey) return;
 const {error}=await Promise.resolve(service.rpc('record_conversation_writer',{c:company,conversation,send_key:sendKey,person,message_row:row??null})).catch(failure=>({error:failure}));
 if(error) logActionFailure('conversation',new Error(`Conversation writer not recorded: ${error.code||error.message||'unknown error'}`));
}

/** The people who wrote this Conversation's person messages by their Engine row, and its owner as the default writer.
 * `owner` may be absent on a row a test read alone; then only the recorded writers are known.
 * @param {Database} db @param {{company:string,conversation:string,owner?:string}} at
 * @returns {Promise<{byRow:Map<number,Writer>,owner:Writer|null}>} */
export async function conversationWriters(db,{company,conversation,owner}) {
 const written=await Promise.resolve(db.from('conversation_writers').select('person_id,message_row')
  .eq('company_id',company).eq('conversation_id',conversation)).catch(()=>({data:null}));
 const rows=Array.isArray(written?.data)?written.data:[];
 const ids=[...new Set([...rows.map(row=>row.person_id),...(owner?[owner]:[])].filter(id=>typeof id==='string'))];
 const read=ids.length?await Promise.resolve(db.from('people').select('id,name,photo').in('id',ids)).catch(()=>({data:null})):{data:[]};
 const people=Array.isArray(read?.data)?read.data:[];
 const byId=new Map(people.map(person=>[person.id,{id:person.id,name:String(person.name||''),photo:photoHref(person.id,person.photo)}]));
 const byRow=new Map();
 for(const row of rows) {
  const rowNumber=Number(row.message_row);
  const who=typeof row.person_id==='string'?byId.get(row.person_id):undefined;
  if(Number.isSafeInteger(rowNumber)&&rowNumber>0&&who) byRow.set(rowNumber,who);
 }
 return {byRow,owner:owner?byId.get(owner)??null:null};
}

/** The person who wrote the message on the Engine row `row`, or `fallback` for an old or unmapped message.
 * @param {Database} db @param {{company:string,conversation:string,row?:number|null,fallback:string}} at
 * @returns {Promise<string>} */
export async function conversationWriterAt(db,{company,conversation,row,fallback}) {
 if(typeof row!=='number'||!Number.isSafeInteger(row)||row<=0) return fallback;
 const {data,error}=await Promise.resolve(db.from('conversation_writers').select('person_id').eq('company_id',company).eq('conversation_id',conversation).eq('message_row',row).maybeSingle()).catch(()=>({data:null,error:true}));
 return !error&&typeof data?.person_id==='string'?data.person_id:fallback;
}

/** Whether the writer of the person's message on the Engine row `row` may send in its Conversation now (#4324), by the
 * database's own rule for a send (conversation_may_send); null when that could not be read. The server's own client asks: a
 * message sent at a rate limit's reset goes with no page open, when its writer's session may have ended.
 * @param {{conversation:string,row:number}} at @returns {Promise<boolean|null>} */
export async function writerMaySend({conversation,row}) {
 const db=serviceDb();
 if(!db) return null;
 const {data,error}=await Promise.resolve(db.rpc('conversation_writer_may_send',{conversation,message_row:row})).catch(failure=>({data:null,error:failure}));
 if(error) logActionFailure('conversation',new Error(`Whether a retry's writer may still send not read: ${error.code||error.message||'unknown error'}`));
 return !error&&typeof data==='boolean'?data:null;
}
