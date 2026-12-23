import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { agentEngine, companyEngine, followSubagents, turnEnded, turnMessages, withShelf } from '@/lib/engine/handle.mjs';
import { ranOutAccounts } from '@/lib/ran-out-accounts.mjs';
import { placedName, readProviderNames } from '@/lib/provider-names.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import type { LiveDelta, LiveDetail, LiveLine, LiveRetry, LiveSent, LiveSteer, LiveThought, LiveWait } from '@/lib/live-steps.mjs';
import { turnLines, type LiveAskingLine } from '@/lib/conversation-live.mjs';
import { createClient } from '@supabase/supabase-js';
import { supabaseConfig } from '@/lib/supabase-config';
import { logActionFailure } from '@/lib/diagnostics.mjs';
import type { PermissionChoice } from '@/lib/engine.mjs';
import { adoptMadeAgents, type LiveMade } from '@/lib/made-agents.mjs';
import { connectionsTool, noteToolSignIns } from '@/lib/company-apps.mjs';
import { adoptAgentActs, agentRemovalTool, madeAgentTool, agentSettingTool, giveAppsTool } from '@/lib/agent-acts.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { withBeat } from '@/lib/live-beat.mjs';
import { untilMoved, type LiveMoved } from '@/lib/holding.mjs';
import { sessionEnded } from '@/lib/cookie-session.mjs';
import { whileAllowed } from '@/lib/team-chat-live.mjs';
import { readableConversation } from '@/lib/conversation-access';
import { conversationWriterAt } from '@/lib/conversation-writers.mjs';

// The open Turn of a private Conversation as it happens (#1473, ADR 0046): the Turn runs on the Engine's socket, which
// gtmworks's server holds in this process (lib/engine/turns.mjs) from the Turn's start to its end, whether or not a page
// is open; this route reads it from there and relays it to the Conversation's owner or an Administrator of its Company
// (lib/conversation-access), one JSON line each, as it carries the Screen's stream (ADR 0011, ADR 0060: no browser
// reaches the Engine or holds its key). A view line is the
// Turn's steps so far and the call it makes now; a `{delta}` line is the next words of the reply; the last line says how
// it ended. Between them (#1484), what the Turn waits on its person for, a question or a request to act, with the choices
// of the request this person's Role may send (permission_choices: "Always allow" for an Owner and a Manager only).
// Nothing of it is kept. Since #1511 no Conversation's turn is a Run: every Company's run on the socket.
// With `subagents=1` (#1488), the Conversation's sub-agents instead, which work on after the Turn that handed them work
// ended: every one's view each time one changes (`{relay}`, lib/engine/turns.mjs followSubagents), until none works,
// then `{end:'none'}`.
// Both streams write `{beat:true}` after every 20 s with nothing else written (#2512): the install's gateway ends a read that
// stays silent for 60 s, and a Turn can be silent longer; the page skips the line (lib/live-beat.mjs).
// `{moved:true}` ends either stream when another web process holds the Turns from here on (#4494): the page reads again.
type LiveBeat=import('@/lib/live-beat.mjs').LiveBeat;
type LiveSubagents={relay:import('@/lib/engine/turns.mjs').SubagentView[]};
type LiveShelf=import('@/lib/engine/turns.mjs').LiveShelf;
type Line=LiveBeat|LiveMoved|LiveShelf|LiveLine|LiveDelta|LiveDetail|LiveThought|LiveWait|LiveAskingLine|LiveMade|LiveRetry|LiveSteer|LiveSent|LiveSubagents;
type Database=Awaited<ReturnType<typeof supabase>>;
type Engine=Extract<Awaited<ReturnType<typeof agentEngine>>,{state:'found'}>['engine'];
// no-transform: the server's compression would hold the lines back until enough of them came.
const headers={'Content-Type':'application/x-ndjson; charset=utf-8','Cache-Control':'no-store, no-transform','X-Accel-Buffering':'no'};
const refuse=(error:string,status:number)=>NextResponse.json({error},{status,headers:{'Cache-Control':'no-store'}});
const encoder=new TextEncoder();
const line=(value:Line)=>encoder.encode(`${JSON.stringify(value)}\n`);
const only=(value:Line)=>new Response(line(value),{headers});
// The server's own client, for what only the server writes: the Agents the main Agent made and its acts.
const service=()=>createClient(supabaseConfig.url,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}});

export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return refuse('signedOut',401);
  const params=request.nextUrl.searchParams;
  const company=params.get('company'); const conversation=params.get('conversation');
  if(!isUuid(company)||!isUuid(conversation)) return refuse('conversationFailed',400);
  // Signed out, refused and could not be checked are three answers (#4225): a Role that could not be read refuses nobody.
  const allowed=await routePermission(db,'app/api/conversation-live/route.ts','GET',company,user.id);
  if(allowed==='failed') return refuse('conversationUnchecked',503);
  if(allowed!=='allowed') return refuse('conversationNotAllowed',403);
  // The Conversation's owner or an Administrator of its Company (lib/conversation-access).
  const read=await readableConversation<{id:string,agent_id:string|null,hermes_session_id:string|null}>(db,{company,person:user.id,conversation,columns:'id,agent_id,hermes_session_id'});
  if(read.state!=='found') return refuse('conversationNotFound',404);
  const found=read.row; const owner=found.person_id;
  if(!found.agent_id) return only({end:'none'});
  const target=await agentEngine(db,{company,agent:found.agent_id,presence:true});
  if(target.state==='missing'||target.state==='profileMissing') return refuse('conversationNotFound',404);
  // The reader's access is read again while the read stays open, with the checks that admitted it, as a Team chat's is
  // (#2691): one signed out since, removed from the Company, no longer its Administrator, or no longer shown the Agent, is
  // let go. Only a refusal ends it: a check that failed keeps the reader until the next.
  const still=async()=>{
   if(await sessionEnded(db,user.id)) return false;
   if(await routePermission(db,'app/api/conversation-live/route.ts','GET',company,user.id)==='refused') return false;
   if((await readableConversation(db,{company,person:user.id,conversation})).state==='missing') return false;
   const again=await agentEngine(db,{company,agent:found.agent_id!});
   return again.state!=='missing'&&again.state!=='profileMissing';
  };
  if(params.get('subagents')==='1') {
   // Only an Agent the reader is known to see, on an Engine that answers: the views are its sub-agents' words.
   if(target.state!=='found') return only({end:'unreachable'});
   // A process that holds nothing of the session yet (one started since the Turn) resumes it on the socket, so the
   // Engine's Turn that answers the sub-agents' result is followed here; a read never makes a session.
   if(found.hermes_session_id) await target.engine.turns.open({conversation,session:found.hermes_session_id,resumeOnly:true}).catch(()=>null);
   return subagentStream(request,conversation,still);
  }
  // A Turn the Engine runs that this process did not see begin (it started again since, #1486) is resumed first, and
  // read from its start.
  if(target.state==='found'&&found.hermes_session_id) await target.engine.turns.recover({conversation,session:found.hermes_session_id,of:{company,agent:found.agent_id}}).catch(()=>false);
  const {data:may}=await db.rpc('permission_choices',{c:company});
  // The Turn the page sent and follows by its name (#1511): told by its own end even when it ended before this read.
  const mine=params.get('turn'); if(mine!==null&&!/^[\w-]{1,100}$/.test(mine)) return refuse('conversationFailed',400);
  return turnStream(request,db,{still,company,conversation,person:owner,session:found.hermes_session_id,may:(may as PermissionChoice[]|null)??[],mine,
   ...(target.state==='found'?{engine:target.engine,main:target.agent.main===true,profile:target.agent.profile}:{})});
 } catch { return refuse('conversationFailed',500); }
}

// What a Turn of the Conversation did that gtmworks keeps (#885, #1133, #1134, #1136), read from its session:
// the Agents the main Agent's tool made, added naming the reader as the Owner whose ask it was, and the team tools' acts
// written into the Activity log (`adopted`, a `{made}` line for the page when it changed a list); and the sign-in Hermes's
// connections tool started (#1133), kept for the way back (`signIns`): the vendor's link comes back to gtmworks, the open
// sign-in row it matches names the person, the Company and the Agent whose profile the tool ran in, and nothing of it is
// told to the page. Turns name their messages' rows; without them the session's last turn is read.
function sessionHooks(db:Database,{company,conversation,person,engine,session}:{company:string,conversation:string,person:string,engine:Engine,session:string|null}) {
 // The writer of a Turn's message names the Administrator the main Agent's acts are logged under (#3903); an old
 // Conversation's message, with no writer row, is its owner's.
 const writerOf=(message?:{row:number,uid?:string})=>conversationWriterAt(db,{company,conversation,...message,fallback:person});
 const adopted=async(row?:number):Promise<LiveMade|null>=>{
  if(!session) return null;
  const messages=turnMessages(conversation);
  const owner=await writerOf(row===undefined?messages.at(-1):messages.find(message=>message.row===row)??{row});
  const [made,acts]=await Promise.all([
   adoptMadeAgents(service(),{company,owner,from:{on:engine,session}}).catch(()=>{ logActionFailure('conversation',new Error('Made Agent not added')); return []; }),
   adoptAgentActs(service(),{company,from:{on:engine,session}}).catch(()=>{ logActionFailure('conversation',new Error('Main Agent act not logged')); return {written:0,cursor:0,removed:[],added:[] as string[],unread:null}; }),
  ]);
  // Either read may add the Agent first (the make tool's own act names this reader too, #1353): the page is told it either way.
  const added=[...new Set([...made,...acts.added])];
  return added.length||acts.removed.length?{made:added,...(acts.removed.length?{removed:acts.removed}:{})}:null;
 };
 // `turns`: the messages of the Turns to read (#1473), each read from its own message on.
 const signIns=async(turns:ReturnType<typeof turnMessages>):Promise<void>=>{
  if(!session) return;
  const writer=turns.length?await writerOf(turns.at(-1)!):person;
  await noteToolSignIns(db,{company,conversation,profile:engine.profile,session,person:writer,on:engine,turns}).catch(()=>{ logActionFailure('conversation',new Error('App sign-in not kept')); });
 };
 return {adopted,signIns};
}

// The Conversation's sub-agents as they work (#1488), one line each time one changes.
function subagentStream(request:NextRequest,conversation:string,still:()=>Promise<boolean>) {
 const ended=new AbortController();
 request.signal.addEventListener('abort',()=>ended.abort(),{once:true});
 let refused=false;
 const views=untilMoved(whileAllowed(withBeat(followSubagents(conversation,ended.signal)),still,{refused:()=>{ refused=true; ended.abort(); }}));
 let moved=false;
 return new Response(new ReadableStream({
  async pull(controller) {
   try {
    const next=await views.next();
    // A reader let go is told nothing of the sub-agents, who may work on: the page asks again and hears why.
    if(next.done&&(refused||moved)) { controller.close(); return; }
    if(next.done) { controller.enqueue(line({end:'none'})); controller.close(); return; }
    if('moved' in next.value) { moved=true; ended.abort(); }
    controller.enqueue('beat' in next.value||'moved' in next.value?line(next.value):line({relay:next.value}));
   } catch { controller.enqueue(line({end:'unreachable'})); controller.close(); }
  },
  async cancel() { ended.abort(); await views.return?.(undefined); },
 }),{headers});
}

// The Conversation's open Turn on the Engine's socket, as its live lines (#1473), with what it waits on its person for
// and the Permission choices that person's Role may send (#1484). What the Turn did is kept by the hooks above: when one of the team tools' calls or a connections call ends, and when the Turn ends. The Turns that
// ended in this process while nobody read them are kept when their person next opens the Conversation; the sign-ins of
// every Turn this process knows are read, each from its own message, so a queued Turn that began first hides none.
// A Turn that ran out of every account it could use names the accounts of its Agent's provider that ran out (#731, #1511),
// as Settings › Providers names them, read from the Engine's credential pool now; one that cannot be read names none.
async function named<T extends Line>(db:Database,company:string,profile:string|null|undefined,value:T):Promise<T> {
 if(!('end' in value)||value.end!=='ended'||!('cause' in value)||value.cause!=='access') return value;
 try {
  const whole=await companyEngine(company); if(!whole) return value;
  const out=await ranOutAccounts(whole,profile);
  const rows=out.accounts.filter(row=>!out.ownProvider||row.provider===out.ownProvider).sort((a,b)=>a.provider.localeCompare(b.provider)||a.place-b.place);
  if(!rows.length) return value;
  const names=await readProviderNames(db,company);
  return {...value,ranOut:rows.map(row=>placedName(names,row.provider,row.account,row.place))};
 } catch { return value; }
}

function turnStream(request:NextRequest,db:Database,{still,company,conversation,person,session,may,mine,engine,main=false,profile}:{still:()=>Promise<boolean>,company:string,conversation:string,person:string,session:string|null,may:PermissionChoice[],mine:string|null,engine?:Engine,main?:boolean,profile?:string|null}) {
 const ended=new AbortController();
 request.signal.addEventListener('abort',()=>ended.abort(),{once:true});
 const hooks=engine?sessionHooks(db,{company,conversation,person,engine,session}):null;
 const kept=async(controller:ReadableStreamDefaultController,row?:number)=>{
  if(!hooks) return;
  await hooks.signIns(turnMessages(conversation));
  const made=main?await hooks.adopted(row):null;
  if(made) controller.enqueue(line(made));
 };
 const endedHere=turnEnded(conversation);
 // The shelf's changes ride this read (#3028, #3891): a `{shelf}` line tells the page to read the shelf again, only
 // when it changed since the page's last shelf read (`shelf`, its seen number).
 const since=request.nextUrl.searchParams.get('shelf');
 const shelfSince=since!==null&&/^\d{1,9}$/.test(since)?Number(since):undefined;
 const turn=untilMoved(whileAllowed(withBeat(withShelf(turnLines(conversation,ended.signal,may,{mine,sends:true}),conversation,ended.signal,shelfSince)),still,{refused:()=>ended.abort()}));
 let doneCalls=0; let doneSignIns=0;
 return new Response(new ReadableStream({
  async pull(controller) {
   try {
    const next=await turn.next();
    if(next.done) { controller.close(); return; }
    const value=next.value;
    if('moved' in value) ended.abort();
    if('beat' in value||'shelf' in value||'moved' in value) { controller.enqueue(line(value)); return; }
    if('end' in value&&(value.end==='ended'||value.end==='none'&&endedHere)) await kept(controller,'row' in value&&typeof value.row==='number'?value.row:undefined);
    if('steps' in value&&hooks) {
     const done=value.steps.filter(step=>[madeAgentTool,agentSettingTool,giveAppsTool,agentRemovalTool].includes(step.tool)&&step.state==='done').length;
     const signs=value.steps.filter(step=>step.tool===connectionsTool&&step.state==='done').length;
     if(done>doneCalls) { doneCalls=done; const made=main?await hooks.adopted():null; if(made) controller.enqueue(line(made)); }
     if(signs>doneSignIns) { doneSignIns=signs; await hooks.signIns(turnMessages(conversation)); }
    }
    controller.enqueue(line(await named(db,company,profile,value)));
   } catch { controller.enqueue(line({end:'unreachable'})); controller.close(); }
  },
  async cancel() { ended.abort(); await turn.return?.(undefined); },
 }),{headers});
}
