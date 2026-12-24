import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { personOf } from './cookie-session.mjs';
import { supabaseConfig } from './supabase-config';
import { isUuid } from './uuid.mjs';
import { assistantReadFailed } from './outside-assistant.mjs';
import { permission } from './route-permissions.mjs';

// What every tool of the Outside assistant's door shares (ADR 0051, #2134 to #2136): the person's own database client the
// bearer token names, the checks the browser's routes make (the Company a slug names, may they write, is this Agent picked
// for them, is this Conversation theirs), and the plain words of an answer or a refusal. Every read is the person's own, so
// membership, Role and row-level security apply as they do in the browser. The one exception is `service()`, the service
// client a send's session needs, held here as the browser's route holds it (docs/threat-model.md). Where each tool lives: app/mcp/route.ts and
// lib/outside-assistant-turn-tools.ts.
export type PersonDb=SupabaseClient;
export type Owned={id:string,company_id:string,agent_id:string|null,agent_name:string,hermes_session_id:string|null,lead_opening:boolean,person_id:string,created_at:string};

export const companyNotFound='That Company was not found, or this person is not a Member of it.';
export const conversationNotFound='That Conversation was not found, or is not this person\'s.';
export const agentNotPicked='That Agent was not found, or is not picked for this person.';
export const viewerReason='This person is a Viewer in that Company, so the Outside assistant cannot send messages there.';
export const assistantUnread='The assistant\'s own name could not be read. Sign in again to reconnect it.';
export const tooLong='A message can be up to 20,000 characters. Shorten it and send again.';
export const engineNotReached='The agent engine could not be reached. Try again.';

/** One tool's answer, as the JSON its text carries. */
export const text=(body:unknown)=>({content:[{type:'text' as const,text:JSON.stringify(body)}]});
/** One tool's refusal, in the plain words the assistant repeats to its person. */
export const failure=(message:string)=>({content:[{type:'text' as const,text:message}],isError:true as const});

/** A read that failed says nothing of what it asked: the tool answers that it could not check, never "not found". */
function checked(error:unknown) { if(error) throw new Error(assistantReadFailed); }

/** The Company a slug names, read as the person the token names; null when they are not a Member of it. */
export async function companyOf(db:PersonDb,slug:string):Promise<{id:string,name:string}|null> {
 const {data,error}=await db.from('companies').select('id,name').eq('slug',slug).maybeSingle();
 checked(error);
 return data??null;
}

/** Whether the person is a Member of the Company, a Viewer among them. */
export async function memberOf(db:PersonDb,company:string,person:string):Promise<boolean> {
 const asked=await permission(db,'viewer',company,person);
 checked(asked==='failed');
 return asked==='allowed';
}

/** Whether this person may send in the Company, read as the browser's composer reads it; a Viewer may not. */
export async function mayWrite(db:PersonDb,company:string):Promise<boolean> {
 const {data,error}=await db.rpc('conversation_can_write',{c:company});
 checked(error);
 return data===true;
}

/** The Agent the id names, when this person may talk to it; null when it is hidden from them or gone. The table's own
 * row-level security shows only the Agents picked for them, so a hidden one is absent here. */
export async function pickedAgent(db:PersonDb,company:string,agent:string|null):Promise<string|null> {
 if(!agent||!isUuid(agent)) return null;
 const {data,error}=await db.from('hermes_agents').select('id').eq('id',agent).eq('company_id',company).maybeSingle();
 checked(error);
 return data?data.id:null;
}

/** One of the person's own Conversations in any Company; another person's is not found, as it is in the browser. */
export async function ownConversation(db:PersonDb,person:string,conversation:string):Promise<Owned|null> {
 if(!isUuid(conversation)) return null;
 const {data,error}=await db.from('conversations')
  .select('id,company_id,agent_id,agent_name,hermes_session_id,lead_opening,person_id,created_at')
  .eq('id',conversation).maybeSingle();
 checked(error);
 if(!data) return null;
 // A Conversation is its owner's or a Company Administrator's (#3902, #3903); a row a stub reads without its owner
 // field is taken as the reader's, as the owner-filtered read it replaces was.
 if(typeof data.person_id==='string'&&data.person_id!==person) {
  const {data:admin,error:gate}=await db.rpc('is_company_owner',{c:data.company_id});
  checked(gate);
  if(admin!==true) return null;
 }
 return data;
}

/** The service client the Conversation's Engine work needs, as the browser's route makes it. */
export function service() {
 return createClient(supabaseConfig.url,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}});
}

// The key /mcp shows the database's API with an assistant's token, which the API takes from nowhere else
// (public.check_outside_assistant). Read again after a minute, so a database put back from a backup, with a key of its own,
// is met without a restart; a read that failed keeps nothing.
const keyFor=60000;
let doorKey:{key:string,read:number}|null=null;
/** The person an assistant's token names, with their own database client, as personOf; `unread` when the server's key could not be read or Auth
 * could not be asked. */
export async function assistantPerson(token:string) {
 if(!doorKey||Date.now()-doorKey.read>keyFor) {
  const {data,error}=await service().rpc('outside_assistant_door_key');
  if(error||typeof data!=='string') { doorKey=null; return 'unread' as const; }
  doorKey={key:data,read:Date.now()};
 }
 return personOf(token,{'x-gtmworks-assistant-door':doorKey.key},'unread' as const);
}
