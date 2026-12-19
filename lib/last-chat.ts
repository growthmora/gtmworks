import type { SupabaseClient } from '@supabase/supabase-js';

// A person's own last Conversation with an Agent (#3707: /refine reviews the chat it is sent in), read with their session,
// so row-level security keeps it to Conversations they may open; null when they have none.
export async function lastChatWith(db:SupabaseClient,{company,agent,person}:{company:string,agent:string,person:string}):Promise<string|null> {
 const {data}=await db.from('conversations').select('id').eq('company_id',company).eq('agent_id',agent).eq('person_id',person)
  .order('last_message_at',{ascending:false}).limit(1);
 const id=data?.[0]?.id;
 return typeof id==='string'?id:null;
}
