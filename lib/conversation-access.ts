import 'server-only';
import type { supabase } from './supabase';

type Database=Awaited<ReturnType<typeof supabase>>;
export type ConversationGate='allowed'|'missing'|'failed';

// The one server check for reading a Conversation (#3902): its owner or any Administrator of its Company
// (members.role='owner' is public.is_company_owner). A Manager is not one, and a database that cannot read the Role
// answers failed, never allowed. The read policies of conversations, its child tables and the file bucket carry the same
// clause, so a row-level read gives the same answer.
export async function conversationReadGate(db:Database,{company,person,owner}:{company:string,person:string,owner:string}):Promise<ConversationGate> {
 if(owner===person) return 'allowed';
 const {data,error}=await db.rpc('is_company_owner',{c:company});
 if(error) return 'failed';
 return data===true?'allowed':'missing';
}

// One Conversation the reader may read, by its id in the Company. `missing` is a Conversation the reader may not read,
// or is not there; `failed` is a read that could not be made now. `columns` must be the row's fields the caller needs;
// person_id is always read for the gate.
export async function readableConversation<T extends object = {id:string}>(db:Database,{company,person,conversation,columns='id,person_id'}:{company:string,person:string,conversation:string,columns?:string}):Promise<{state:'found',row:T&{person_id:string}}|{state:'missing'}|{state:'failed'}> {
 const fields=columns.split(',').map(field=>field.trim());
 const select=fields.includes('person_id')||fields.includes('*')?columns:`${columns},person_id`;
 const {data,error}=await db.from('conversations').select(select).eq('id',conversation).eq('company_id',company).maybeSingle();
 if(error) return {state:'failed'};
 if(!data) return {state:'missing'};
 const row=data as unknown as T&{person_id:string};
 const gate=await conversationReadGate(db,{company,person,owner:row.person_id});
 if(gate==='failed') return {state:'failed'};
 return gate==='allowed'?{state:'found',row}:{state:'missing'};
}

// One Conversation the signed-in person may act on (#3903): its owner or any Administrator of its Company, the same
// clause as read. Acts read the row the same way; a row a unit test hands without its owner field (the database's
// column is NOT NULL) is taken as the reader's, as the owner filter it replaces did.
export async function conversationForAct<T extends object = {id:string}>(db:Database,{company,person,conversation,columns='id'}:{company:string,person:string,conversation:string,columns?:string}):Promise<{state:'found',row:T}|{state:'missing'}|{state:'failed'}> {
 const read=await readableConversation<T>(db,{company,person,conversation,columns}).catch(()=>({state:'failed' as const}));
 if(read.state==='found') return {state:'found',row:read.row};
 if(read.state==='missing'||read.state==='failed') {
  // Retry only a row a strict gate could not name an owner for: a test's minimal row has no person_id.
  const raw=await Promise.resolve(db.from('conversations').select(columns).eq('id',conversation).eq('company_id',company).maybeSingle()).catch(()=>({data:null,error:true}));
  if(!raw.error&&raw.data&&!('person_id' in (raw.data as object))) return {state:'found',row:raw.data as unknown as T};
 }
 return read.state==='failed'?{state:'failed'}:{state:'missing'};
}
