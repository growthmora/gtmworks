import 'server-only';
import type { supabase } from './supabase';
import { ownerNames } from './company-owners.mjs';
import { ownRow } from './conversation-steer';
import { agentEngine, askedTurn, giveSignIn, openTurn, turnsWriter } from './engine/handle.mjs';
import type { TurnAsk } from './engine/turns.mjs';
import { beginsTurn } from './queued-rows.mjs';
import { logSignInSaved } from './sign-in-log.mjs';
import { deliveryOf } from './team-chat-message.mjs';
import { readReactions } from './team-chat-reactions';

// The box an Agent's Turn waits on for a sign-in or a one-time code (#5402, ADR 0098), in a private Conversation and in an Agent's
// Team chat. Who may answer is one rule, read here for the box and again at the press: a sign-in is the Company's, so an
// Administrator alone saves it; a code is the person's whose message the Turn answers, or an Administrator's. "Not now" is any
// Member's who may write there. What is typed goes from the request to the Engine's socket and is kept nowhere: never logged,
// never in an error, never in the Activity log's row, which holds who, which Agent and which site.

type Database=Awaited<ReturnType<typeof supabase>>;
type SignInAsk=Extract<TurnAsk,{kind:'signIn'}>;
export type SignInAt={company:string,person:string,request:string}&({conversation:string,run:string}|{agent:string});
export type SignInTyped={name:string,password:string}|{code:string}|{skip:true};
type Given=Awaited<ReturnType<typeof giveSignIn>>;
type Waiting={ask:SignInAsk,agent:string,started:()=>Promise<boolean>,give:(value:string)=>Promise<Given>};
export type SignInRefused={state:'gone'|'taken'|'declined'|'notFound'|'notAllowed'|'invalid'|'unreachable'|'failed'};

/** The box of a private Conversation's open Turn: the Conversation's owner or an Administrator reads it, as its page does. */
async function ofConversation(db:Database,{company,person,conversation,run,request}:SignInAt&{conversation:string,run:string}):Promise<Waiting|SignInRefused> {
 const {data:found}=await ownRow<{agent_id:string|null,person_id:string}>(db,{company,conversation,person,columns:'agent_id,person_id'});
 if(!found?.agent_id) return {state:'notFound'};
 const ask=openTurn(conversation)===run?askedTurn({conversation,turn:run,request}):null;
 if(ask?.kind!=='signIn') return {state:'gone'};
 return {ask,agent:found.agent_id,give:value=>giveSignIn({conversation,turn:run,request,value}),started:async()=>{
  const writer=turnsWriter(conversation);
  if(writer!==undefined) return writer===person;
  // This process started again since the message was sent: the newest one gtmworks recorded, else the Conversation's own person.
  const {data,error}=await db.from('conversation_writers').select('person_id').eq('company_id',company).eq('conversation_id',conversation).order('created_at',{ascending:false}).limit(1);
  return !error&&(data?.[0]?.person_id??found.person_id)===person;
 }};
}

/** The box of an Agent's Team chat, on an Agent the reader may see. The Turn answers the newest message that began one, and who
 * wrote it is gtmworks's own record by that message's delivery id; a Turn no Member's message began is nobody's. */
async function ofTeamChat(db:Database,{company,agent,request}:SignInAt&{agent:string}):Promise<Waiting|SignInRefused> {
 const target=await agentEngine(db,{company,agent});
 if(target.state!=='found') return {state:target.state==='invalid'||target.state==='missing'||target.state==='profileMissing'?'notFound':'unreachable'};
 const {teamChat,sessions}=target.engine;
 if(teamChat.unsettled(agent)) return {state:'declined'};
 const open=teamChat.signIn(agent,request);
 if(!open) return {state:'gone'};
 return {ask:open.ask,agent,give:value=>teamChat.giveSignIn(agent,{request,value}),started:async()=>{
  if(!open.session) return false;
  const newest=await sessions.find(open.session,beginsTurn);
  const delivery=newest.state==='found'?deliveryOf(newest.message):null;
  if(!delivery) return false;
  const read=await readReactions(db,{company,agent,messages:[],deliveries:[delivery]});
  return read?.own.has(delivery)===true;
 }};
}

const waiting=(db:Database,at:SignInAt)=>'agent' in at?ofTeamChat(db,at):ofConversation(db,at);

/** Whether this person may type what the box asks for, by their Role now. Null when it could not be read. */
async function mayGive(db:Database,company:string,{ask,started}:Waiting):Promise<boolean|null> {
 const {data:administrator,error}=await db.rpc('is_company_owner',{c:company});
 if(error) return null;
 return administrator===true||ask.want==='code'&&await started();
}

/** What a page draws of the box for this reader: whether they may answer it, and the Administrators' names. */
export async function readSignInBox(db:Database,at:SignInAt):Promise<{state:'read',may:boolean,who:string[]}|SignInRefused> {
 const open=await waiting(db,at);
 if('state' in open) return open;
 const [may,who]=await Promise.all([mayGive(db,at.company,open),ownerNames(db,at.company)]);
 return may===null?{state:'failed'}:{state:'read',may,who};
}

/** A press on the box. */
export async function answerSignInBox(db:Database,at:SignInAt,typed:SignInTyped):Promise<{state:'given'}|SignInRefused> {
 const {data:writer,error}=await db.rpc('conversation_can_write',{c:at.company});
 if(error) return {state:'failed'};
 if(writer!==true) return {state:'notAllowed'};
 const open=await waiting(db,at);
 if('state' in open) return open;
 if('skip' in typed) return open.give('');
 if(('code' in typed)!==(open.ask.want==='code')) return {state:'invalid'};
 const may=await mayGive(db,at.company,open);
 if(may===null) return {state:'failed'};
 if(!may) return {state:'notAllowed'};
 const given=await open.give('code' in typed?typed.code:JSON.stringify({identifier:typed.name,password:typed.password}));
 if(given.state==='given'&&!('code' in typed)) await logSignInSaved({company:at.company,agent:open.agent,person:at.person,site:open.ask.origin});
 return given;
}
