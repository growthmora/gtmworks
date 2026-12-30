import 'server-only';
import type { supabase } from './supabase';
import { roleOf } from './conversation-commands.mjs';
import { roleAtLeast } from './member-roles.mjs';

type Database=Awaited<ReturnType<typeof supabase>>;
type Moved=import('./engine/turns/model.mjs').Moved;

// Who picks the model and the thinking level of a Conversation, and reads them (#5604, ADR 0111): its own person, while their Role
// in the Company is Manager or Administrator. An Administrator who writes in another person's Conversation picks nothing there.
export async function choosesModel(db:Database,{company,person,owner}:{company:string,person:string,owner:string|null|undefined}):Promise<boolean> {
 return owner===person&&roleAtLeast(await roleOf(db,company,person),'manager');
}
// The models a send moved its Conversation between, for who may pick them; nothing for anyone else, whose answer is as it was.
export async function movedTold(db:Database,{company,person,conversation}:{company:string,person:string,conversation:string},moved?:Moved):Promise<{moved?:Moved}> {
 if(!moved) return {};
 const {data}=await db.from('conversations').select('person_id').eq('id',conversation).eq('company_id',company).maybeSingle();
 return await choosesModel(db,{company,person,owner:data?.person_id})?{moved}:{};
}
