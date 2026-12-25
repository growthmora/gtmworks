import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { supabaseConfig } from './supabase-config';
import type { supabase } from './supabase';
import type { MessageReaction } from './conversations';
import { isReaction, type Reaction } from './message-reactions.mjs';

type Database=Awaited<ReturnType<typeof supabase>>;

// The Members' reactions on the messages of an Agent's Team chat (#5083): one row for a person and a message, the one thing of a
// message gtmworks keeps, since Hermes keeps one reaction for all of a chat's people together and no name. What a page reads of
// them, one written, and those the Agent is told of with the next message sent (lib/team-chat.ts). A message is named by the number
// the page draws it by. The rows are written by the server alone (the service role), each act checked before it is asked here.
const asServer=()=>createClient(supabaseConfig.url,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}});

/** What a page draws of one message's: the reader's own, and everyone else's by name. */
export type Reacted=Required<Pick<MessageReaction,'mine'|'others'>>;
/** `own`: which of the deliveries asked for the reader wrote; `at`: the moment the next read asks from. */
export type ReactionsRead={at:string,own:Set<string>,of:Map<number,Reacted>};

/** The reactions on the messages a page holds, and on any message of the chat whose reactions changed since the page's last read,
 * so one put on an older message shows too. Null when they could not be read. */
export async function readReactions(db:Database,{company,agent,messages,deliveries,since}:{company:string,agent:string,messages:number[],deliveries:string[],since?:string}):Promise<ReactionsRead|null> {
 const {data,error}=await db.rpc('team_chat_reactions_of',{c:company,agent,messages,deliveries,...(since?{since}:{})});
 const read=data as {at?:unknown,own?:unknown,reactions?:unknown}|null;
 if(error||!read||typeof read.at!=='string'||!Array.isArray(read.own)||!Array.isArray(read.reactions)) return null;
 const of=new Map<number,Reacted>();
 for(const row of read.reactions as {message:unknown,reaction:unknown,name:unknown,mine:unknown}[]) {
  const message=Number(row?.message); const on=of.get(message)??{mine:null,others:[]}; of.set(message,on);
  if(!isReaction(row.reaction)) continue;
  if(row.mine===true) on.mine=row.reaction; else on.others.push({reaction:row.reaction,name:typeof row.name==='string'?row.name:''});
 }
 return {at:read.at,own:new Set((read.own as unknown[]).filter(one=>typeof one==='string')),of};
}

/** Keeps a person's reaction on a message, or takes theirs off. `ofAgent`: the chat's Agent wrote the message. */
export async function keepReaction({company,agent,person,message,reaction,ofAgent}:{company:string,agent:string,person:string,message:number,reaction:Reaction|null,ofAgent:boolean}):Promise<'kept'|'notAllowed'|'failed'> {
 const {error}=await asServer().rpc('write_team_chat_reaction',{c:company,agent,person,message,reaction,of_agent:ofAgent});
 return !error?'kept':error.code==='42501'||error.code==='P0002'?'notAllowed':'failed';
}

/** The reactions on the Agent's messages it has not been told of, taken by the message about to go under `key`. None when they
 * cannot be read: a message never waits for them. */
export async function takeReactions({company,agent,key}:{company:string,agent:string,key:string}):Promise<{message:number,reaction:Reaction,name:string}[]> {
 try {
  const {data,error}=await asServer().rpc('take_team_chat_reactions',{c:company,agent,key});
  return error||!Array.isArray(data)?[]:(data as {message:unknown,reaction:unknown,name:unknown}[]).flatMap(row=>isReaction(row?.reaction)?[{message:Number(row.message),reaction:row.reaction,name:String(row.name??'')}]:[]);
 } catch { return []; }
}
/** Gives back what a message that did not go had taken, for the next one. */
export async function giveReactionsBack({company,agent,key}:{company:string,agent:string,key:string}) {
 // shortcut: one try; what a failure here loses is one telling of a reaction, which its message still shows; upgrade if it is seen.
 try { await asServer().rpc('untake_team_chat_reactions',{c:company,agent,key}); } catch { /* As above. */ }
}
