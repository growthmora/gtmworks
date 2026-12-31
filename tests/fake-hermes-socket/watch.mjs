import { hex } from './words.mjs';
import { vaultBox } from './vault.mjs';
import { offerPlugin, offerSkill, openBox } from './cards.mjs';
import { labelsOf } from './model.mjs';

// Part of the fake Engine's chat socket (tests/fake-hermes-socket.mjs), a file per concern since #1753: the watch of a
// Bot Chat (#2079, spec #2076), as docs/engine-probes/team-chat-viewer.md recorded it on the pinned Engine.
//
// The Engine sends a Bot Chat turn's Steps on the session's own event stream, to a viewer attached to the gateway with
// `session.resume`, and nothing of them on the Run that carried the message (question 1). The viewer stops the turn with
// `session.interrupt` and the turn's execution generation (question 2), joins a turn already running and is sent what
// follows (question 3), and is the one a question or a Permission request waits for (docs/engine-probes/bot-mode.md,
// question 7). gtmworks reaches that viewer through its plugin inside the Engine; the fake plays it on the chat socket,
// where a test's client stands for the plugin: the Bot Chat's stored id is the `session_id` of every call, no profile
// is named, and a frame is a JSON-RPC `event` whose `params` carry `type`, `payload`, `seq`, `execution_generation` and
// `admission_id`.
//
// The frames of a turn, in the order the probe recorded them, are: `session.info` (running), `message.start`,
// `agent.step`, `thinking.delta`, then for each tool call `tool.generating`, the words the model wrote before the call as
// `message.delta` (a `SAY` line, as the socket's turns have them: none when it wrote none), `tool.start` and
// `tool.complete`; after the calls `agent.step` and `session.usage`; the reply a piece at a time as `message.delta`;
// `session.info` (idle) and `message.complete`. A turn that is stopped sends `agent.print` "⚡ Interrupted during API
// call." and a `message.complete` of outcome `cancelled`, and leaves the Engine's own line as the Agent's message.
// Not played: a question with no viewer attached is declined at once and a flagged command waits and is refused
// (bot-mode.md, 7a and 7c): here a prompt waits for a viewer's answer, whoever is attached. A Run's own stop only ends
// the Run while the turn finishes with its reply (question 2); only `session.interrupt` cuts the turn.
// Not played either, because the probe did not record them: the frames the Engine adds around a turn (`platforms.changed`, a
// title's `session.info`, a second `session.usage`).

/**
 * The fake Engine's Bot Chat watch: the frames of a turn and the viewer's methods.
 * @param {any} ctx the fake chat socket's parts, which tests/fake-hermes-socket.mjs puts together
 */
export function watchOf(ctx) {
 const {settings,state:shared}=ctx;
 /** @type {Map<string,any>} */
 const chats=new Map();
 // The stream's epoch, a new one for each start of the Engine's process.
 let epoch='fake';
 const isBotChat=(/** @type {unknown} */ id)=>typeof id==='string'&&[...settings.botChats.values()].some(chat=>chat.id===id);
 const chatFor=(/** @type {string} */ id)=>{
  if(!chats.has(id)) chats.set(id,{id,watchers:new Set(),seq:0,generation:0,admission:'',running:false,run:null,ring:[]});
  return chats.get(id);
 };
 const send=(/** @type {any} */ ws,/** @type {any} */ event)=>{ if(ws.readyState===ws.OPEN) ws.send(JSON.stringify({jsonrpc:'2.0',method:'event',params:event})); };
 // `outOfTurn`: a frame published once its turn ended names no turn, as a background sub-agent's does (26.4).
 const publish=(/** @type {any} */ chat,/** @type {string} */ type,/** @type {any} */ payload={},outOfTurn=false)=>{
  const event={type,session_id:chat.id,payload,seq:++chat.seq,...(outOfTurn?{}:{execution_generation:chat.generation,admission_id:chat.admission})};
  chat.ring.push(event);
  for(const ws of chat.watchers) send(ws,event);
 };
 // The prompts a turn is waiting on, as the resume's snapshot lists them (`pending_controls`' shape on a Run).
 const promptOf=(/** @type {any} */ chat,/** @type {'clarify'|'approval'} */ kind,/** @type {any} */ asking)=>kind==='clarify'
  ?{kind,prompt_id:asking.prompt_id,execution_generation:chat.generation,question:asking.question,choices:asking.choices,multi_select:asking.multi_select,timeout_s:3600}
  :{kind,prompt_id:asking.request_id,execution_generation:chat.generation,command:asking.command,description:asking.description,choices:asking.choices,timeout_s:300};
 const openPrompts=(/** @type {any} */ chat)=>!chat.run?[]:[
  ...chat.run.asked.filter((/** @type {any} */ asked)=>asked.live&&!asked.settled).map((/** @type {any} */ asked)=>promptOf(chat,'clarify',asked)),
  ...chat.run.approvals.filter((/** @type {any} */ asking)=>asking.live&&!asking.settled).map((/** @type {any} */ asking)=>promptOf(chat,'approval',asking)),
  ...(chat.signIn?[chat.signIn.prompt]:[])];
 const usage={model:'fake-model',input:0,output:0,total:0,calls:1};
 // delegate_task on a Bot Chat (./subagents.mjs). The Engine's own Turn that answers the result is not played here: the
 // probe recorded none for a Bot Chat.
 const delegate=(/** @type {string} */ id,/** @type {any} */ args)=>{
  const chat=chatFor(id); const profile=[...settings.botChats].find(([,bot])=>bot.id===id)?.[0]??'default';
  const port={stored:id,live:id,profile,model:'fake-model',after:(chat.after??=[]),finished:()=>{},
   emit:(/** @type {string} */ type,/** @type {any} */ payload)=>publish(chat,type,payload,!chat.running)};
  const answer=ctx.subagents.delegate(port,args);
  // With no turn running, they go on at once.
  if(!chat.running) for(const job of chat.after.splice(0)) void job();
  return answer;
 };
 // What runs once a turn of the chat ended.
 const afterTurn=(/** @type {any} */ chat)=>{ for(const job of (chat.after??[]).splice(0)) void job(); };

 return {
  publish:(/** @type {string} */ id,/** @type {string} */ type,/** @type {any} */ payload)=>publish(chatFor(id),type,payload),
  delegate,
  // Who is attached to a Bot Chat now, and the numbered frames of its latest turn: a test reads what a viewer was sent.
  state:{
   watchers:(/** @type {string} */ id)=>chatFor(id).watchers.size,
   frames:(/** @type {string} */ id)=>chatFor(id).ring.map((/** @type {any} */ event)=>structuredClone(event)),
   // A test says the stream no longer holds the turn's earlier frames.
   trim:(/** @type {string} */ id,on=true)=>{ chatFor(id).trimmed=on; },
   // What a viewer of the plugin's route gives for the box that waits (#5402), by the request's id: one that no longer waits is dropped.
   signIn:(/** @type {string} */ id,/** @type {string} */ request,/** @type {string} */ value)=>{ const one=chatFor(id).signIn; if(one?.prompt.prompt_id===request) one.answer(value); },
  keep:(/** @type {string} */ id,on=true)=>{ chatFor(id).keep=on; },
   trimmed:(/** @type {string} */ id)=>chatFor(id).trimmed===true,
   // A test says the Engine restarted: its streams have a new epoch.
   restart:()=>{ epoch=hex(12); },
   // A test says the Engine's Turn moved on to another generation, so a Stop that names the old one is stale (#2082).
   moveOn:(/** @type {string} */ id)=>{ chatFor(id).generation+=1; },
  },
  // The turn a Run of the Bot Chat is, played by the fake's Run fake (tests/fake-hermes.mjs playTurn): each step of it
  // sends the frame the Engine does, to the viewers attached then. The turn's own generation and admission are new.
  turn(/** @type {any} */ run) {
   const chat=chatFor(run.sessionId);
   chat.generation+=1; chat.admission=hex(16); chat.running=true; chat.run=run;
   // The Engine numbers a session's stream on across its turns; the fake starts each turn's afresh unless asked (`keep`).
   if(!chat.keep) { chat.ring=[]; chat.seq=0; }
   chat.vaultClosed=false;
   let tools=0;
   publish(chat,'session.info',{running:true});
   publish(chat,'message.start',{});
   publish(chat,'agent.step',{step:1});
   publish(chat,'thinking.delta',{text:'reasoning...'});
   return {
    // A prompt the turn now waits on; a viewer holding `session:respond` answers it.
    prompt:(/** @type {'clarify'|'approval'} */ kind,/** @type {any} */ asking)=>publish(chat,`${kind}.request`,promptOf(chat,kind,asking)),
    // The box that connects Apps (#4561), or offers a Skill by its id in the hub (#4563) or a plugin by its name (#4564), opened and closed on the session's own
    // stream (./cards.mjs).
    box:(/** @type {string[]} */ asked)=>{
     const given={settings,profile:run.profile,timeout:settings.chat.cardTimeout,publish:(/** @type {string} */ type,/** @type {any} */ payload)=>publish(chat,type,payload)};
     // The box for a sign-in or a code (#5402), as `vault:save_login` or `vault:enter_code`.
     if(asked[0].startsWith('vault:')) return vaultBox({vault:settings.chat.vault,action:asked[0].slice(6),turn:chat,publish:given.publish});
     const box=asked[0].startsWith('plugin:')?offerPlugin({...given,name:asked[0].slice(7),chat:chat.id}):asked[0].includes('/')?offerSkill({...given,id:asked[0],chat:chat.id}):openBox({...given,apps:asked});
     settings.chat.cards.set(box.op,{chat:{live:chat.id},settle:(/** @type {any} */ answer)=>box.settle(answer.settled_by??'continue')});
     return box;
    },
    // The model's reasoning before a call or its reply (#5523), as the socket's turns stream it.
    thinking:(/** @type {string} */ text)=>publish(chat,'reasoning.delta',{text}),
    step:(/** @type {{tool:string,said?:string,args?:object}} */ step,/** @type {string} */ call)=>{
     tools++;
     publish(chat,'tool.generating',{name:step.tool});
     if(step.said) publish(chat,'message.delta',{text:step.said});
     // Hermes's own label of a call to a connected app (#1329), sent beside the call as the session stream's `tool.start` does.
     const labels=labelsOf(new Map(),step.tool,step.args??{});
     publish(chat,'tool.start',{name:step.tool,tool_call_id:call,args:step.args??{},...(labels.length?{labels}:{})});
     if(step.tool==='delegate_task') delegate(chat.id,step.args??{});
    },
    stepDone:(/** @type {{tool:string,failed?:boolean,result?:string}} */ step,/** @type {string} */ call)=>
     publish(chat,'tool.complete',{name:step.tool,tool_call_id:call,result:step.result??'{"success": true}',is_error:step.failed===true}),
    // The model has its tools' answers and writes the reply.
    writing:()=>{ if(tools) { publish(chat,'agent.step',{step:2}); publish(chat,'session.usage',{...usage}); } },
    delta:(/** @type {string} */ text)=>publish(chat,'message.delta',{text}),
    done:(/** @type {string} */ text)=>{ publish(chat,'session.info',{running:false}); publish(chat,'message.complete',{text,outcome:'completed'}); chat.running=false; chat.run=null; afterTurn(chat); },
    // The turn's model call failed: its end names no reply.
    // `more` is what a test says the end carries besides (the stream's `error_surface`, the turn's `persisted_turn`).
    failed:(/** @type {any} */ more)=>{ publish(chat,'session.info',{running:false}); publish(chat,'message.complete',{text:'',outcome:'failed',...(more??{})}); chat.running=false; chat.run=null; },
    // The turn was interrupted by a viewer.
    cut:()=>{
     publish(chat,'agent.print',{text:'⚡ Interrupted during API call.'});
     publish(chat,'session.usage',{...usage});
     publish(chat,'session.info',{running:false});
     publish(chat,'message.complete',{text:'Operation interrupted: waiting for model response (0.4s elapsed).',outcome:'cancelled'});
     chat.running=false; chat.run=null;
    },
   };
  },
  // The viewer's methods, on the socket a test opened. A call about a session that is not a Bot Chat is the chat's own.
  calls:()=>/** @type {[string[],(call:any)=>any][]} */([
   [['session.resume'],({ws,params,ok})=>{
    const chat=chatFor(params.session_id);
    chat.watchers.add(ws);
    ws.once('close',()=>chat.watchers.delete(ws));
    const messages=params.omit_messages===true?undefined:(settings.sessions.get(params.session_id)?.messages??[]).map((/** @type {any} */ row)=>({role:row.role,content:row.content}));
    return ok({session_id:params.session_id,resumed:params.session_id,running:chat.running,execution_generation:chat.generation,last_sequence:chat.seq,replay_epoch:epoch,
     subscription_id:hex(12),prompts:openPrompts(chat),pending:[],...(messages?{messages,message_count:messages.length}:{messages_omitted:true})}),true;
   }],
   // The stream read again from a sequence number (`session.events.since`, gateway/session_controls.py `events_since`): the
   // turn's frames after `last_sequence`, as the plugin's route reads a running turn's earlier ones for a viewer that joins
   // mid-turn. A test's `trimmed` says the stream no longer holds them, as the Engine's ring does after a long turn.
   [['session.events.since'],({params,ok})=>{
    const chat=chatFor(params.session_id);
    const after=Number.isInteger(params.last_sequence)?params.last_sequence:0;
    // As the Engine's stream does (gateway/session_events.py `since`): a read that does not name the stream's epoch, which
    // the resume reply carries, is answered `snapshot_required` and no frame.
    if(chat.trimmed||params.replay_epoch!==epoch) return ok({events:[],snapshot_required:true,replay_epoch:epoch,open_requests:[]}),true;
    return ok({events:chat.ring.filter((/** @type {any} */ event)=>event.seq>after).map((/** @type {any} */ event)=>structuredClone(event)),snapshot_required:false,replay_epoch:epoch,open_requests:openPrompts(chat)}),true;
   }],
   [['session.interrupt'],({params,ok,fail})=>{
    const chat=chatFor(params.session_id);
    // The probe recorded `stale_generation` for a turn that is over (question 2). A review of #2716 says the pinned Engine
    // answers the last generation with the session idle and stops nothing; a test sets `interruptIdle` to meet that (#2725).
    if(settings.interruptIdle&&!chat.running&&params.execution_generation===chat.generation&&chat.generation>0) return ok({execution_state:'idle'}),true;
    if(!chat.running||params.execution_generation!==chat.generation) return fail(4009,'stale_generation'),true;
    const run=chat.run;
    run.interrupted=true; run.stopped=true;
    if(typeof params.hold_queue==='boolean') ctx.teamShelf.interrupted(params.session_id);
    // The turn is waiting on a hold, a prompt or a word: each ends.
    run.release?.(); run.resumeWriting?.();
    return ok({execution_state:'running'}),true;
   }],
   // The viewer answers the prompt a turn waits on, by its id and the turn's generation. The first answer settles it; a
   // later one is told `expired`, as `request.answer` tells one for a request gone: the probe recorded only the answer that settles
   // (`{status: "resolved", prompt_id}`, bot-mode.md), so a refused later answer's words are the fake's own.
   [['clarify.respond'],({params,ok,fail})=>{
    const chat=chatFor(params.session_id);
    if(params.execution_generation!==chat.generation) return fail(4009,'stale_generation'),true;
    const asked=chat.run?.asked.find((/** @type {any} */ one)=>one.prompt_id===params.prompt_id&&one.live);
    if(!asked||asked.settled) return ok({status:'expired'}),true;
    asked.settled='answered'; asked.answer=String(params.answer??'');
    return ok({status:'resolved',prompt_id:asked.prompt_id}),true;
   }],
   // The sub-agents working on the chat, and one stopped (section 26b).
   [['subagent.list'],({params,ok,fail})=>(shared.refuseSubagentList?fail(5000,'the list is not read'):ok(ctx.subagents.list(params.session_id)),true)],
   [['subagent.interrupt'],({params,ok})=>(ok(ctx.subagents.interrupt(params.session_id,params.subagent_id)),true)],
   [['session.control.read'],({params,ok})=>(ok({control:ctx.teamShelf.control(params.session_id)}),true)],
   [['session.control'],({params,ok})=>{
    const [kind,verb]=String(params.action).split('.');
    ctx.teamShelf.act(params.session_id,kind,verb);
    return ok({control:ctx.teamShelf.control(params.session_id)}),true;
   }],
   // A command or a Skill on a Bot Chat (#4476), as the plugin's route runs one (./commands.mjs).
   [['command.dispatch'],call=>ctx.botChatCommand(call,chatFor(call.params.session_id).running)],
   // The box closed by a viewer (tui_gateway/methods_connectors.py connection.respond): by the card's own id, for the session
   // that opened it.
   [['connection.respond'],({params,ok,fail})=>{
    const card=settings.chat.cards.get(String(params.op_id??''));
    if(!card||params.owner?.type!=='session'||params.owner.session_id!==card.chat.live) return fail(4004,'No open connection operation for this session.'),true;
    card.settle(params.result??{});
    return ok({status:'ok',settled:true}),true;
   }],
   [['approval.respond'],({params,ok,fail})=>{
    const chat=chatFor(params.session_id);
    if(params.execution_generation!==chat.generation) return fail(4009,'stale_generation'),true;
    const asking=chat.run?.approvals.find((/** @type {any} */ one)=>one.request_id===params.prompt_id&&one.live);
    if(!asking||asking.settled) return ok({status:'expired'}),true;
    asking.settled='answered'; asking.choice=String(params.choice??'deny');
    if(asking.choice==='always') settings.keepAlways(chat.run,asking);
    return ok({status:'resolved',prompt_id:params.prompt_id}),true;
   }],
  ]),
  isBotChat,
 };
}
