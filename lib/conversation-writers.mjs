// Who wrote each person's message in a Conversation (#3903): a row about people (ADR 0033), joined to the Engine's
// message by the send key (#2755), then by the message's own uid, or its row while either side knows no uid (#4482: the
// Engine writes a session's rows again, lib/conversation-same-message.mjs), never keeping the message's words. Messages from
// before this table, or whose send key never reached an Engine row, are its owner's.
import { photoHref } from './person-profile.mjs';
import { logActionFailure } from './diagnostics.mjs';
import { serviceDb } from './company-engine.mjs';
import { sameMessage, uidsOf } from './conversation-same-message.mjs';

/** @typedef {{id:string,name:string,photo:string|null}} Writer */
/** @typedef {{rpc:(name:string,args:object)=>PromiseLike<{data?:unknown,error:any}>}} Service */
/** @typedef {{from:(table:string)=>any}} Database */
/** @typedef {{row:number,uid?:string,standsFor?:readonly string[]}} Message */

/** Records the writer of a person's message, by its send key and, once known, the Engine's row of it and the message's uid.
 * A write that fails leaves the message going and is logged by name, as a sign-in or a fallback's record is.
 * @param {Service} service @param {{company:string,conversation:string,sendKey?:string,person:string,row?:number,uid?:string}} sent */
export async function recordConversationWriter(service,{company,conversation,sendKey,person,row,uid}) {
 if(!sendKey) return;
 const {error}=await Promise.resolve(service.rpc('record_conversation_writer',{c:company,conversation,send_key:sendKey,person,message_row:row??null,message_uid:uid??null})).catch(failure=>({error:failure}));
 if(error) logActionFailure('conversation',new Error(`Conversation writer not recorded: ${error.code||error.message||'unknown error'}`));
}

/** The writer's record of a message a rate limit's retry sent again, moved to the row the Engine wrote it on (#4482), and told
 * that message's uid once it is known. The server's own client writes it, as no page may be open; a write that fails leaves
 * the message going and is logged. @param {{conversation:string,from:Message,to:Message}} sent */
export async function moveConversationWriter({conversation,from,to}) {
 const db=serviceDb();
 if(!db) return;
 const {error}=await Promise.resolve(db.rpc('move_conversation_writer',{conversation,from_row:from.row,from_uid:from.uid??null,to_row:to.row,to_uid:to.uid??null})).catch(failure=>({error:failure}));
 if(error) logActionFailure('conversation',new Error(`Conversation writer not moved to its message sent again: ${error.code||error.message||'unknown error'}`));
}

/** Who wrote each of the person messages a page draws (`writerOf`): the writer recorded of it, else the Conversation's owner.
 * Only those messages' records are read, by their uids and rows: the API cuts a read at 1,000 rows, and a Conversation may
 * hold more (#4542). `owner` may be absent on a row a test read alone; then only the recorded writers are known.
 * @param {Database} db
 * @param {{company:string,conversation:string,owner?:string,messages:readonly Partial<Message>[]}} at
 * @returns {Promise<(message:Partial<Message>)=>Writer|null>} */
export async function conversationWriters(db,{company,conversation,owner,messages}) {
 const recorded=async(/** @type {string} */ column,/** @type {(string|number)[]} */ values)=>{
  if(!values.length) return [];
  const {data}=await Promise.resolve(db.from('conversation_writers').select('person_id,message_row,message_uid')
   .eq('company_id',company).eq('conversation_id',conversation).in(column,values)).catch(()=>({data:null}));
  return Array.isArray(data)?data:[];
 };
 const peopleOf=async(/** @type {string[]} */ ids)=>{
  if(!ids.length) return [];
  const {data}=await Promise.resolve(db.from('people').select('id,name,photo').in('id',ids)).catch(()=>({data:null}));
  return Array.isArray(data)?data:[];
 };
 // By the uid, and by the row for a record or a message that knows no uid; `sameMessage` says which is which. The owner is
 // read beside them, so a Conversation nobody else wrote in waits for one read.
 const [byUid,byRow,own]=await Promise.all([recorded('message_uid',messages.flatMap(uidsOf)),
  recorded('message_row',messages.flatMap(message=>message.row!==undefined?[message.row]:[])),peopleOf(owner?[owner]:[])]);
 const rows=[...byUid,...byRow];
 const others=[...new Set(rows.map(row=>row.person_id))].filter(id=>typeof id==='string'&&id!==owner);
 const people=[...own,...await peopleOf(others)];
 const byId=new Map(people.map(person=>[person.id,{id:person.id,name:String(person.name||''),photo:photoHref(person.id,person.photo)}]));
 const records=rows.flatMap(row=>row.message_row?[{row:Number(row.message_row),uid:row.message_uid,who:byId.get(row.person_id)}]:[]);
 return message=>records.find(record=>record.who&&sameMessage(message,record))?.who??(owner?byId.get(owner)??null:null);
}

/** The person who wrote the message on the Engine row `row`, known by its `uid` where the record has one, or `fallback` for an
 * old or unmapped message.
 * @param {Database} db @param {{company:string,conversation:string,row?:number|null,uid?:string|null,fallback:string}} at
 * @returns {Promise<string>} */
export async function conversationWriterAt(db,{company,conversation,row,uid,fallback}) {
 if(typeof row!=='number'||!Number.isSafeInteger(row)||row<=0) return fallback;
 const recorded=async(/** @type {string} */ column,/** @type {string|number} */ value)=>{
  const {data,error}=await Promise.resolve(db.from('conversation_writers').select('person_id,message_row,message_uid').eq('company_id',company).eq('conversation_id',conversation).eq(column,value).maybeSingle()).catch(()=>({data:null,error:true}));
  return !error&&typeof data?.person_id==='string'&&sameMessage({row,uid:uid??undefined},{row:data.message_row,uid:data.message_uid})?data.person_id:null;
 };
 return (uid?await recorded('message_uid',uid):null)??await recorded('message_row',row)??fallback;
}

/** Whether the writer of the person's message on the Engine row `row`, known by its `uid`, may send in its Conversation now (#4324), by the
 * database's own rule for a send (conversation_may_send); null when that could not be read. The server's own client asks: a
 * message sent at a rate limit's reset goes with no page open, when its writer's session may have ended.
 * @param {{conversation:string}&Message} at @returns {Promise<boolean|null>} */
export async function writerMaySend({conversation,row,uid}) {
 const db=serviceDb();
 if(!db) return null;
 const {data,error}=await Promise.resolve(db.rpc('conversation_writer_may_send',{conversation,message_row:row,message_uid:uid??null})).catch(failure=>({data:null,error:failure}));
 if(error) logActionFailure('conversation',new Error(`Whether a retry's writer may still send not read: ${error.code||error.message||'unknown error'}`));
 return !error&&typeof data==='boolean'?data:null;
}
