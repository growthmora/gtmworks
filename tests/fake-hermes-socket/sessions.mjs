import { serverRequests, autoContinueNote, usageFields, knownCommands, requestPrefix, hex } from './words.mjs';
import { laneClock } from '../lane.mjs';
import { effortLevels } from '../../lib/engine-effort.mjs';
import { newVault } from './vault.mjs';

// Part of the fake Engine's chat socket (tests/fake-hermes-socket.mjs, #1462), a file per concern since #1753: the live
// sessions and their state, their events, rows and requests, and the methods that make, resume and read a session.

/**
 * The fake Engine's live sessions: the state a test reads and sets, each session's numbered events and stored rows,
 * and the Engine's requests to the client.
 * @param {any} ctx the fake chat socket's parts, which tests/fake-hermes-socket.mjs puts together
 */
/** Where the Engine resumes or reads a session (hermes_state resolve_resume_session_id, #3400): the deepest newest child
 * on its line holding messages, a branch, a delegated child or a tool's passed over, the newest child taken even when it
 * holds none (which stops the walk short). gtmworks's plugin walks the same but never into a child a sub-agent made
 * (`subagents:false`, #3534, gtmworks-plugin/session_reads.py).
 * @param {any} settings @param {string} from @param {{subagents?:boolean}} [options] */
export function walkTip(settings,from,{subagents=true}={}) {
 let current=from; let best=null; const seen=new Set([from]);
 for(let depth=0;depth<32;depth++) {
  if(settings.sessions.get(current)?.messages.length) best=current;
  const child=[...settings.sessions].filter(([,row])=>row.parent_session_id===current&&!row.branched_from&&!row.delegate_from&&row.source!=='tool'&&(subagents||row.source!=='subagent'))
   .sort((a,b)=>(b[1].started_at??0)-(a[1].started_at??0))[0]?.[0];
  if(!child||seen.has(child)) break;
  current=child; seen.add(child);
 }
 return best??from;
}

export function sessionsOf(ctx) {
 const {settings,engine}=ctx;
 const state={
  // Every live session the socket made or resumed, by its live id, and the stored ids the socket made (a Run on one is
  // refused 409, line 7.4).
  live:/** @type {Map<string,any>} */(new Map()),made:/** @type {Set<string>} */(new Set()),
  // The open sockets opened with the Engine key, and those that said they answer the Engine's requests.
  sockets:/** @type {Set<import('ws').WebSocket>} */(new Set()),answering:/** @type {WeakSet<object>} */(new WeakSet()),
  // A turn's first model call held by `DELAY`, by live id, until `release`.
  held:/** @type {Map<string,()=>void>} */(new Map()),
  // Tools a test gives the Engine (`skills_list` is its own): name → {approval?: (args)=>{command,description,pattern_key},
  // run:(args,{stored,live})=>answer}. An approval-asking tool stands for a plugin's pre_tool_call hook (line 4.1).
  // `label`: Hermes's label of a call to it, as a connected app's is (#1329): {kind, app, action, preview}.
  tools:/** @type {Map<string,{approval?:(args:any)=>{command:string,description:string,pattern_key:string},label?:(args:any)=>any,run:(args:any,session:{stored:string,live:string})=>any}>} */(new Map()),
  // The sub-agents a delegate_task call runs (the probe's section 8, lines 16.1 to 16.5), by their id: each plays its goal as a turn's text
  // is played, after the Turn that dispatched it ended; a `DELAY` line of its goal holds it there until
  // `release(<its id>)`, and a `FAIL` line ends it failed.
  subagents:/** @type {Map<string,any>} */(new Map()),
  // What `subagent.list` says of those that did not finish, and a test's refusal of the list (#5412).
  failedDelegations:/** @type {{stored:string,row:any}[]} */([]),refuseSubagentList:false,
  // A sub-agent's session row written without the Engine's _delegate_from mark (#3400), as one was seen live.
  markless:false,
  // session.resume walks to where the Engine would resume (walkTip), not only the id it is asked for (#3534 review).
  resumeWalks:false,
  commands:[...knownCommands],
  // What each command run on the socket was (slash.exec or command.dispatch), in order; a built-in's words a test sets,
  // by its name; and the Engine's own count of a Skill's use (commands.catalog's `skills`).
  ran:/** @type {{method:string,name:string,arg:string}[]} */([]),completed:/** @type {string[]} */([]),outputs:/** @type {Map<string,string>} */(new Map()),skillUsage:/** @type {Map<string,number>} */(new Map()),
  // The profile's own quick commands (config.yaml quick_commands), listed in the category "User commands".
  quick:/** @type {Map<string,string>} */(new Map()),
  // The model's answer drawn from the tools' answers of its turn, as a model that says what its tools said (the Run fake's
  // `reply`): (the REPLY line's text, the answers in order) → the reply. Null: the REPLY line's text.
  replyFrom:/** @type {((reply:string,answers:any[])=>string)|null} */(null),
  // The provider and model the Engine moves a profile's turns to, as its fallback chain does once the chosen model's
  // accounts ran out: the turn runs on them, the session.info after message.complete names them, and the session's next
  // turns stay on them while the chosen model cools down (conversation-socket.md, 10.2 to 10.5). Null: the chosen model.
  fallbackFor:/** @type {((profile:string)=>{provider:string,model:string}|null)|null} */(null),
  // A person's Turn whose model call fails in a way the Engine does not retry (#1511), as an `ERROR <code> <words>` line of
  // its text does, without the words in the message: (the turn's text, the live session) → the error surface's code, the
  // Engine's error words and the text its message.complete says (the error's words when none), or null to run it.
  failWith:/** @type {((text:string,chat:any)=>{code:string,error:string,text?:string}|null)|null} */(null),
  // How long an approval waits (approvals.timeout), and a question (clarify's timeout); a test shortens them.
  approvalTimeout:300000,clarifyTimeout:300000,
  // Every frame a client sent, in order: the socket's number (the first opened is 1), and its method or, for the answer to
  // one of the Engine's requests, `answer`.
  heard:/** @type {{socket:number,method:string,params:any}[]} */([]),
  // The next prompt.submit is taken, and its socket dropped before it is answered (a lost answer).
  dropOnSubmit:false,
  // The next prompt.submit is lost on its way: its socket is dropped before the Engine takes it, so the session never
  // holds the message and no turn begins (#1940).
  loseOnSubmit:false,
  // The next this many prompt.submit are never taken and never answered, on a socket that stays open: the session holds
  // no message and no turn begins, and the holder's call times out as a lost answer (#1940).
  holdOnSubmit:0,
  // A tool's connection card waits this long for its connection.respond (tools/connectors/operation.py: 600 s); a test
  // shortens it. Each open card by its op_id, answered by connection.respond (tests/fake-hermes-socket/requests.mjs).
  cardTimeout:600000,vault:newVault(),cards:/** @type {Map<string,{chat:any,settle:(answer:any)=>void}>} */(new Map()),
  // The next approval.respond or clarify.lock is taken, and its socket dropped before it is answered: the request settles
  // after the drop, so its request.cancel is read only with the missed events (a lost answer), unless `dropAnswerSettles`
  // is false: then it stays open for the test to settle as another answer would (#1693).
  dropOnAnswer:false,dropAnswerSettles:true,
  // The next slash.exec runs, and its socket is dropped before it is answered (a command's answer lost).
  dropOnCommand:false,
  // The next this many commands.catalog are refused, as an Engine that cannot list its commands (#1918).
  failCatalog:0,
  // The next commands.catalog answers the catalogue the Engine had, its Skills these names, and rebuilds it behind that
  // answer: every socket is told `skills.changed` once it has (line 5.4, #5068).
  oldCatalog:/** @type {string[]|null} */(null),
  // The Engine process's replay epoch (tui_gateway/event_replay.py): told on gateway.ready and by session.events.since,
  // and new after a restart, when every live session's numbering starts again.
  epoch:hex(12),rows:0,
  // What each prompt.submit sent, as its row keeps it, and each file and image the socket was given (#1494, #1501): a test reads them.
  submitted:/** @type {{live:string,text:string,params:Record<string,unknown>}[]} */([]),
  // Each model switch a session was given (#2103): config.set {session_id, key: model}, as /model takes it, and whether it
  // waits for the next Turn because one ran when it came.
  /** Whether the Engine refuses to move a session to another model (#4988). */ refuseModelSet:false,
  modelSets:/** @type {{live:string,value:string,model:string,confirmed:boolean,deferred:boolean}[]} */([]),
  // The next truncating prompt.submit is refused busy once, after this ran (tests/fake-hermes-socket/turns.mjs).
  busyCut:/** @type {((chat:any)=>void)|null} */(null),
  // How many session.interrupt calls the Engine answered: a test knows a rerun sent no stop.
  interrupts:0,
  // The Bot Chat's watch (#2079, tests/fake-hermes-socket/watch.mjs): who is attached to a chat, the frames of its latest turn,
  // and the turn a Run of it plays. Set by the socket's parts.
  watch:/** @type {any} */(null),
  // The gateway's own Turn in a session (#2882, tests/fake-hermes-socket/owner.mjs): a test's Kanban wake, with its notice's
  // words, and its end, with the Agent's answer. Set by the socket's parts.
  wake:/** @type {(stored:string,notice:string)=>void} */(()=>{}),
  wakeEnd:/** @type {(stored:string,answer:string)=>void} */(()=>{}),
  // The dashboard's own wake of a session live here (#3028, owner.mjs): its notice, then a Turn playing `script`.
  notify:/** @type {(stored:string,notice:string,script?:string)=>boolean} */(()=>false),
  // The next truncating prompt.submit is refused with this code, nothing cut or sent (an Engine that refuses a cut).
  refuseCut:/** @type {number|null} */(null),
  attached:/** @type {{live:string,kind:'image'|'file',name:string,bytes:number}[]} */([]),
  // The reset of each LIMIT message, by its text, in epoch seconds: set by its first turn, as the fake model sets it.
  limits:/** @type {Map<string,number>} */(new Map()),
  // Read in code, not run: a session resumed after the Engine's process died mid-turn runs that turn again with its
  // note (desktop.auto_continue, on by default, within 15 minutes, session_auto_continue.py). A test turns it off.
  autoContinue:true,
  // The Engine's dashboard process restarts (#1486): every socket is cut, every live session and its numbering is
  // gone, and a turn it was running stops where it was. The session store keeps the rows written so far, and the
  // turn's crash marker (turn_marker.py), which the next resume of that session reads. Set below.
  restart:()=>{},
  // The sessions session.branch made, by the idempotency key that asked for each.
  branches:/** @type {Map<string,any>} */(new Map()),
  release:(/** @type {string} */ live)=>{ const go=state.held.get(live); state.held.delete(live); go?.(); return !!go; },
  // The Engine writes a stored session's rows again, each message on a new row under its own uid (#4477). Set below.
  rewriteRows:/** @type {(stored:string)=>void} */(()=>{}),
  // The Engine stops waiting on every request the live session has open now, as each one's timeout does, so a test ends
  // the wait once it read the card open instead of racing a short timeout (#1947). False when none was open.
  expire:(/** @type {string} */ live)=>{ const open=[...(state.live.get(live)?.pending.values()??[])]; for(const each of open) each.timedOut(); return open.length>0; },
  // Run once before the next session.events.since is answered, with the live session it asks for: a test begins a turn
  // there, as a turn the Engine began while a socket that came back was still asking what it missed.
  beforeReplay:/** @type {((chat:any)=>void)|null} */(null),
  // The next this many session.events.since are refused, after beforeReplay runs: a test fails a catch-up.
  failReplay:0,
  // session.events.since answers as the Engine's ring does when it no longer holds the events asked for: truncated, none.
  truncatedReplay:false,
  // The next turn's settled session.info is lost with its socket: the socket drops right after message.complete.
  dropSettled:false,
  // Awaited before the next session.create is answered: a test holds the Engine making a session while a page reads.
  beforeCreate:/** @type {Promise<unknown>|null} */(null),
  // The session the next session.create makes is answered, but the Engine's routes do not read it until the test takes it
  // out of `unstored` (#1921): an Engine that has made a session and not stored it yet.
  storeLater:false,unstored:/** @type {Set<string>} */(new Set()),
  // Called with the socket, and awaited, before the holder's next read of a session's rows as they are now (the plugin's
  // page with no archived rows, #5444) is answered: a test holds it, or drops the socket under it. It may refuse the read
  // itself with the `fail` it is given, at once (#1931): it then resolves to 'answered'.
  beforeRows:/** @type {((ws:any,fail:()=>void)=>Promise<unknown>|void)|null} */(null),
  // How many of those reads were answered: a test knows a held read's answer is on its way.
  rowsAnswered:0,
  // Each session.context_breakdown asked, by its live id, and how many of the next ones find the session's agent not built yet.
  breakdowns:/** @type {string[]} */([]),agentBuilding:0,
  // Awaited before the next session.resume is answered: a test holds the Engine resuming a session while a page reads.
  beforeResume:/** @type {Promise<unknown>|null} */(null),
  // Awaited before the next prompt.submit is read: a test holds an Engine slow to take a message, while the page draws it
  // as sent (#756, #1945). A function is called first, so a test can act as the cut reaches the Engine (#1931).
  beforeSubmit:/** @type {Promise<unknown>|(()=>Promise<unknown>|void)|null} */(null),
  error:/** @type {any} */(null),
  // Awaited after the next prompt.submit is answered and before its turn begins, as an Agent still starting (#4183).
  startLater:/** @type {(()=>Promise<unknown>)|null} */(null),
  // Why the Engine cannot start an Agent now, while set: each message ends with an error and no start (#4183).
  cannotStart:/** @type {string|null} */(null),
  // The Engine's projects, by profile (#1497, section 7 of the probe): each profile's own list and active pointer.
  projects:/** @type {Map<string,{list:any[],active:string|null}>} */(new Map()),
  // Every projects.* call the socket answered, in order (#1692).
  projectsAsked:/** @type {{method:string,profile:string}[]} */([]),
  // What llm.oneshot answers, and what it was last asked (a test reads both).
  oneshot:'A spring plan for the cold brew.\n\n- One launch post a week',oneshotAsked:/** @type {any} */(null),
  // Awaited before llm.oneshot answers: a test writes IDEA.md while the model is still writing.
  beforeOneshot:/** @type {(()=>Promise<unknown>)|null} */(null),
  // "@" (#1501). The files staged with file.attach, by the path the Engine answered (the profile's own `attachments`);
  // the images staged with image.attach_bytes for each live session's next turn (`images`, by live id) and every one ever
  // staged (`attachedImages`); the pages the Engine's web_extract finds, by address, and every address it was asked to
  // fetch; and the toolsets toolsets.list reports for a profile. Read in the pinned Engine's code, not run by the probe
  // (tui_gateway/methods_prompt.py file.attach and image.attach_bytes, agent/context_references.py, methods_tools.py).
  staged:/** @type {Map<string,string>} */(new Map()),attachedImages:/** @type {{live:string,filename:string,bytes:number,path:string}[]} */([]),imageCount:0,
  // The images each turn was handed, in the order the turns began.
  turnImages:/** @type {string[][]} */([]),attachLate:0,onImageAttach:/** @type {null|(()=>void)} */(null),detachFails:0,
  pages:/** @type {Map<string,string>} */(new Map()),fetched:/** @type {string[]} */([]),
  toolsets:[{name:'web',description:'Web search and page extraction',tool_count:2,enabled:true},{name:'memory',description:'Persistent memory',tool_count:1,enabled:true},
   {name:'image_gen',description:'Image generation',tool_count:1,enabled:true},{name:'browser',description:'Browser automation',tool_count:9,enabled:true},{name:'tts',description:'Text to speech',tool_count:1,enabled:false}],
  // What the model of each turn read, after the Engine expanded its references (the prompt preprocess_context_references
  // returns), in order.
  prompts:/** @type {string[]} */([]),
  // Hermes's own commands (#1502, the probe's lines 17.x): what a /btw's side question answers (the fake model's
  // default, line 17.9) and, while a test holds it, nothing yet (`release('btw')`); the sub-agents and background
  // processes /agents reads (17.13, 17.14); the Skill writes held for approval in a profile's pending/ folder, by their id,
  // as tools/write_approval.py stage_write keeps them; and each side task asked (prompt.background, prompt.btw).
  btwAnswer:'fake reply',holdBtw:false,holdBackground:false,backgroundFirst:false,
  listedSubagents:/** @type {any[]} */([]),processes:/** @type {any[]} */([]),
  // The shelf (#1508, tests/fake-hermes-socket/shelf.mjs): each stored session's goal and to-do list, and the process a test
  // ends (`endProcess`).
  goals:/** @type {Map<string,any>} */(new Map()),loops:/** @type {Map<string,any>} */(new Map()),todos:/** @type {Map<string,{todos:any[],revision:number}>} */(new Map()),
  endProcess:/** @type {(command:string,code:number,reason?:string)=>boolean} */(()=>false),
  pendingSkills:/** @type {Map<string,{profile:string,name:string,content:string,summary:string}>} */(new Map()),
  sides:/** @type {{method:string,text:string,task:string}[]} */([]),
  // A steer's answer a test holds (#1837, #1847): decided when the test lets it go, or taken at once and only answered late.
  steerLater:/** @type {null|((answer:()=>void)=>void)} */(null),steerTakenLate:/** @type {null|((answer:()=>void)=>void)} */(null),
  // Each steer asked, with every field it was sent with; and a session being compacted, from `compact(live id)` until
  // `compact(live id,false)`, as its status lines say it (kind `compacting`, then `compacted`).
  steered:/** @type {{live:string,text:string,params:any}[]} */([]),
  compact:(/** @type {string} */ live,on=true)=>{ const chat=state.live.get(live); if(!chat) return; chat.compacting=on; emit(chat,'status.update',on?{kind:'compacting',text:'🗜️ Compacting context — summarizing earlier conversation so I can continue...'}:{kind:'compacted',text:'✓ Context compaction complete — continuing turn...'}); },
  // A turn begun on a live session from outside the socket, as the Engine's own queue or another client would.
  begin:(/** @type {any} */ chat,/** @type {string} */ text)=>{ chat.userRow=push(chat,{role:'user',content:text}); void ctx.play(chat,text); },
  // A request of the Engine raised on the session now, and one withdrawn now with its reason (its request.cancel): a test
  // makes both happen while a socket that came back asks what it missed.
  raise:(/** @type {any} */ chat,/** @type {string} */ method,/** @type {object} */ params)=>{ void ask(chat,method,params); return [...chat.pending.keys()].at(-1); },
  withdraw:(/** @type {any} */ chat,/** @type {string} */ id,/** @type {string} */ reason)=>chat.pending.get(id)?.settle({timedOut:true},reason),
 };
 const at=()=>Date.now()/1000;
 // A rate limit's reset is the one time the server weighs against its own now, so it is told on the lane's clock (tests/lane.mjs
 // `laneClock`, #3153): a spec may have moved that server's clock on, and the reset must lie as far ahead of its now as of
 // the Engine's. Every other time the fake tells (a session's start, a row's) stays on the machine's clock, the one its
 // files are stamped with, which the server weighs them against.
 const limitAt=()=>(Date.now()+laneClock.offset)/1000;
 const open=ws=>ws&&ws.readyState===1;
 const store=chat=>settings.sessions.get(chat.stored);
 // The session's usage in its seventeen fields, counted from the model calls its turns made. The context's five are left
 // out until the live session made a call, a resumed one's too (agent/context_breakdown.py context_usage_fields, #5521).
 const contextOf=chat=>chat.measured?Math.max(chat.calls,1)*1200:0;
 const usageOf=chat=>{
  const used=chat.calls*1200; const context=contextOf(chat);
  const counted={model:chat.served?.model??chat.model,input:used,output:chat.calls*12,reasoning:0,prompt:used,completion:chat.calls*12,total:used+chat.calls*12,calls:chat.calls,
   context_used:context,context_max:200000,context_percent:Math.round(context/2000),context_source:'provider_usage',context_estimated:false,compressions:0,
   avg_latency_s:0,avg_tps:0,active_subagents:0};
  return Object.fromEntries(usageFields.filter(field=>context||!field.startsWith('context_')).map(field=>[field,counted[field]]));
 };
 // A saved session's model and provider follow its Engine profile unless the session was moved to another one.
 const profileProvider=name=>{ const held=settings.profiles.get(name); return held&&typeof held.provider==='string'&&held.provider&&held.provider!=='auto'?held.provider:'custom'; };
 const infoOf=chat=>({model:chat.served?.model??chat.model,provider:chat.served?.provider??profileProvider(chat.profile),tools:{},skills:{},lazy:true,desktop_contract:8,profile_name:chat.profile,running:chat.running,fast:chat.fast===true,reasoning_effort:chat.runs??chat.reasoning??'',show_reasoning:chat.showReasoning===true});
 // An event of a live session: numbered, kept for session.events.since, and written to the socket it is bound to, if any.
 const emit=(chat,type,payload)=>{
  if(chat.gone) return;
  const params={type,session_id:chat.live,...(payload!==undefined?{payload}:{}),seq:++chat.seq};
  chat.ring.push(params);
  for(const ws of chat.sockets) if(open(ws)) ws.send(JSON.stringify({jsonrpc:'2.0',method:'event',params}));
 };
 // An event of no session (sessions.changed and the like) reaches every open socket (line 1.7).
 const broadcast=(type,payload)=>{
  for(const ws of state.sockets) if(open(ws)) ws.send(JSON.stringify({jsonrpc:'2.0',method:'event',params:{type,session_id:'',payload}}));
 };
 // A row's display_kind and display_metadata ride along where it has them (a failed_turn row keeps its error, 15.3).
 const wire=message=>({role:message.role,text:typeof message.content==='string'?message.content:'',timestamp:message.timestamp,row_id:message.row_id??null,
  ...(message.display_kind?{display_kind:message.display_kind}:{}),...(message.display_metadata?{display_metadata:message.display_metadata}:{})});
 const history=chat=>(store(chat)?.messages??[]).filter(message=>['user','assistant'].includes(message.role)&&message.content).map(wire);
 // The stored row carries its number as the Engine's session messages do (`id`), and the socket's history (`row_id`).
 const push=(chat,row)=>{ if(chat.gone) return 0; const rowId=++state.rows; store(chat)?.messages.push({...row,id:rowId,row_id:rowId,message_uid:hex(32),timestamp:at()}); return rowId; };
 // The Engine writes a session's rows again in the middle of a Turn (#4477, hermes_state_messages.py replace_messages with
 // `archive_dropped`): the old rows are kept, not active, and each message is on a new row with its own uid and time.
 state.rewriteRows=stored=>{
  const found=settings.sessions.get(stored);
  found.dropped=[...found.dropped??[],...found.messages.map(({id,message_uid})=>({id,message_uid}))];
  found.messages=found.messages.map(row=>{ const rowId=++state.rows; return {...row,id:rowId,row_id:rowId}; });
 };

 const liveChat=(stored,profile)=>{
  const chat={live:hex(8),stored,profile,model:store({stored})?.model??engine.modelOf(profile),seq:0,ring:[],running:false,socket:null,
   steers:[],queue:[],after:[],calls:0,titled:false,pending:new Map(),allowed:new Set(),interrupted:false,gone:false,prompt:'',images:[],fast:false,reasoning:'',showReasoning:false};
  // Every socket that made or resumed the session is attached to it, and each event goes to all of them with one number
  // (23.1, 23.2). `socket` is the last one attached: set, it attaches one more; null detaches them all.
  chat.sockets=new Set();
  Object.defineProperty(chat,'socket',{get:()=>[...chat.sockets].at(-1)??null,set:ws=>{ if(ws) { chat.sockets.delete(ws); chat.sockets.add(ws); } else chat.sockets.clear(); }});
  state.live.set(chat.live,chat);
  return chat;
 };

 // The Engine's request to the client (an approval, a clarify): sent to the session's socket when it answers requests,
 // kept open (open_requests) while no socket is attached, and settled by the client's reply, by the method that answers
 // it, by its time limit or by a stop. A socket attached that never said it answers is not asked: the request is
 // withdrawn at once (line 4.7).
 function ask(chat,method,params,{timeout,qids}={}) {
  const id=`${requestPrefix}${hex(12)}`;
  const frame={jsonrpc:'2.0',id,method,params:{session_id:chat.live,...params}};
  const attached=[...chat.sockets].filter(open); const asked=attached.filter(ws=>state.answering.has(ws));
  if(attached.length&&!asked.length) return Promise.resolve({withdrawn:true});
  return new Promise(resolve=>{
   // Unreferenced: a request left open when a test ends never keeps the test's process alive.
   const locked={};
   const timedOut=()=>settle(qids?{answers:{...locked},outcome:'timed_out'}:{timedOut:true},'timeout');
   const timer=timeout?setTimeout(timedOut,timeout).unref():null;
   const settle=(outcome,reason)=>{
    if(!chat.pending.has(id)) return;
    chat.pending.delete(id); if(timer) clearTimeout(timer);
    // Withdrawn by any way but the reply to its own frame, the request is cancelled on the wire (server_requests.py).
    if(reason) emit(chat,'request.cancel',{id,method,reason});
    resolve(outcome);
   };
   chat.pending.set(id,{frame,settle,timedOut,qids:qids??null,locked});
   // Asked of the sockets attached now; one attached later reads it in open_requests alone (23.4).
   for(const ws of asked) ws.send(JSON.stringify(frame));
  });
 }
 state.restart=()=>{
  state.epoch=hex(12);
  for(const chat of state.live.values()) {
   if(chat.running) { const found=store(chat); if(found) found.marker={prompt:chat.prompt,at:at()}; }
   chat.gone=true; chat.running=false; chat.socket=null;
   for(const pending of chat.pending.values()) pending.settle({withdrawn:true},null);
   chat.unhold?.();
  }
  state.live.clear(); state.held.clear();
  for(const ws of state.sockets) ws.terminate();
 };
 const findRequest=id=>{ for(const chat of state.live.values()) { const found=chat.pending.get(id); if(found) return found; } return null; };
 return {state,at,limitAt,open,store,usageOf,contextOf,infoOf,emit,broadcast,wire,history,push,liveChat,ask,findRequest};
}

/**
 * A session's own methods: made, resumed, listed, its events played back, its usage and history, and those the pinned Engine lacks.
 * @param {any} ctx the fake chat socket's parts, which tests/fake-hermes-socket.mjs puts together
 * @returns {[string[],(call:any)=>any][]} each method this part answers, by its names
 */
export function sessionCalls(ctx) {
 const {settings,engine,state,at,store,usageOf,contextOf,infoOf,emit,broadcast,history,push,liveChat,play}=ctx;
 return [
  [['client.capabilities'],({ws,params,ok})=>{
   if(params.server_requests===true) state.answering.add(ws); else state.answering.delete(ws);
   return ok({server_requests:params.server_requests===true?serverRequests:[]}),true;
  }],
  [['session.create'],async({ws,params,ok,fail})=>{
   const holding=state.beforeCreate; state.beforeCreate=null;
   if(holding) await holding;
   const profile=typeof params.profile==='string'&&params.profile?params.profile:'default';
   if(!engine.hasProfile(profile)) return fail(4064,`Profile '${profile}' does not exist.`),true;
   const now=new Date(); const pad=n=>String(n).padStart(2,'0');
   const stored=`${now.getUTCFullYear()}${pad(now.getUTCMonth()+1)}${pad(now.getUTCDate())}_${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}_${hex(6)}`;
   // A session made in a folder keeps it as its working folder (line 5.1); one made with none starts at the ssh home.
   const cwd=typeof params.cwd==='string'&&params.cwd&&params.cwd_explicit===true?params.cwd:'~';
   settings.sessions.set(stored,{profile,messages:[],started_at:at(),source:'tui',model:engine.modelOf(profile),cwd});
   state.made.add(stored);
   if(state.storeLater) { state.storeLater=false; state.unstored.add(stored); }
   const chat=liveChat(stored,profile); chat.socket=ws;
   ok({session_id:chat.live,stored_session_id:stored,message_count:0,messages:[],info:infoOf(chat)});
   broadcast('sessions.changed',{reason:'created',session_id:stored});
   return true;
  }],
  // By the stored id: the live session the Engine still holds, the same live id, now bound to this socket (8.1), or a
  // new live session of a stored one, a Run's included (7.6), whose row the Engine marks with a session_meta row.
  [['session.resume'],async({ws,params,ok,fail})=>{
   const holding=state.beforeResume; state.beforeResume=null;
   if(holding) await holding;
   const asked=String(params.session_id??'');
   if(!asked) return fail(4006,'session_id required'),true;
   const profile=typeof params.profile==='string'&&params.profile?params.profile:'default';
   if(settings.sessions.get(asked)?.profile!==profile) return fail(4007,'session not found'),true;
   const stored=state.resumeWalks?walkTip(settings,asked):asked;
   const found=settings.sessions.get(stored);
   if(!found||found.profile!==profile) return fail(4007,'session not found'),true;
   let chat=[...state.live.values()].find(each=>each.stored===stored);
   let continued=null;
   if(!chat) {
    chat=liveChat(stored,profile); chat.titled=found.messages.length>0;
    // Only a session a Run made gets the Engine's own row on its first resume, dated now, and every list then draws its
    // Conversation as active now, so unread. One a test put here is a Conversation's, which the socket made (#1511), unless
    // the test says a Run did (`byRun`): opening it, or a list that counts it, leaves it as it was (#4182).
    if(!state.made.has(stored)&&(found.byRun===true||settings.runs.some(run=>run.session===stored))) push(chat,{role:'session_meta',content:''});
    // A cold resume of a session whose turn a restart cut runs that turn again, after the answer, with the Engine's
    // note as its message (display_kind auto_continue); a person's prompt sent first takes its place.
    const marker=found.marker; delete found.marker;
    if(marker&&state.autoContinue) {
     continued={attempt:1,interrupted_at:marker.at};
     const resumed=chat;
     setImmediate(()=>{
      if(resumed.running||resumed.gone) return;
      const note=autoContinueNote(marker.prompt);
      push(resumed,{role:'user',content:note,display_kind:'auto_continue'});
      void play(resumed,note);
     });
    }
   }
   chat.socket=ws;
   // `omit_messages` leaves the transcript out and still says its size (methods_session.py _resume_response, #5442).
   const messages=history(chat); const omitted=params.omit_messages===true;
   const todos=state.todos.get(stored);
   return ok({session_id:chat.live,stored_session_id:stored,message_count:messages.length,messages:omitted?[]:messages,messages_omitted:omitted,info:infoOf(chat),running:chat.running,
    ...(todos?{todo_state:todos}:{}),
    ...(continued?{auto_continue:continued}:{})}),true;
  }],
  // Read in code, not run by the probe: the live sessions of this Engine process (session.active_list,
  // tui_gateway/methods_session.py), each by its live id and its stored one (`session_key`), `waiting` while a request
  // of it is open, `working` while a turn runs, else `idle`.
  [['session.active_list'],({ok})=>{
   const sessions=[...state.live.values()].map(chat=>({current:false,id:chat.live,last_active:at(),message_count:history(chat).length,model:chat.model,
    preview:'',session_key:chat.stored,started_at:at(),status:chat.pending.size?'waiting':chat.running?'working':'idle',title:''}));
   return ok({sessions}),true;
  }],
  [['session.events.since'],({params,ok,fail})=>{
   const live=String(params.session_id??''); const lastSeen=Number(params.last_seen??0);
   if(!Number.isInteger(lastSeen)) return fail(-32602,'invalid params: last_seen must be an integer'),true;
   const chat=state.live.get(live);
   const hook=state.beforeReplay; state.beforeReplay=null;
   if(hook&&chat) hook(chat);
   if(state.failReplay>0) { state.failReplay--; return fail(-32603,'replay failed'),true; }
   const events=state.truncatedReplay?[]:(chat?.ring??[]).filter(event=>event.seq>lastSeen).map(event=>structuredClone(event));
   return ok({events,latest_seq:chat?.seq??0,truncated:state.truncatedReplay,count:events.length,epoch:state.epoch,open_requests:chat?[...chat.pending.values()].map(pending=>pending.frame):[]}),true;
  }],
  [['session.usage'],({ok,chatOf})=>{
   const chat=chatOf(); if(!chat) return true;
   return ok({...usageOf(chat),nous_route:null}),true;
  }],
  // The Engine's own count of what the session holds (methods_session.py, agent/context_breakdown.py live_context_breakdown):
  // measured once the live session made a call, else estimated from its prompt, tools and rows; all zero while its agent is built.
  [['session.context_breakdown'],({ok,chatOf})=>{
   const chat=chatOf(); if(!chat) return true;
   state.breakdowns.push(chat.live);
   if(state.agentBuilding>0) { state.agentBuilding--; return ok({categories:[],context_max:0,context_percent:0,context_used:0,estimated_total:0,context_estimated:false,context_source:'provider_usage',model:chat.model}),true; }
   const conversation=history(chat).reduce((sum,row)=>sum+Math.ceil(row.text.length/4)+4,0); const estimated=36000+conversation; const used=contextOf(chat)||estimated;
   return ok({categories:[{id:'system_prompt',tokens:20000},{id:'tool_definitions',tokens:16000},{id:'conversation',tokens:conversation}],estimated_total:estimated,
    context_max:200000,context_percent:Math.round(used/2000),context_used:used,context_source:chat.measured?'provider_usage':'local_estimate',context_estimated:!chat.measured,model:chat.model,context_files:[]}),true;
  }],
  [['session.history'],({ok,chatOf})=>{
   const chat=chatOf(); if(!chat) return true;
   const messages=history(chat);
   return ok({count:messages.length,messages}),true;
  }],
  // A model of one session's own (#2103, the probe's section 3): config.set {session_id, key: model, value}, the value as
  // /model takes it (`<model> --provider <provider>`). The fake keeps the first word as the model, as the Engine's parser
  // does, and answers as the pinned release does: a session a Turn runs on keeps its model and the switch waits for its
  // next Turn (methods_config_set.py _stash_pending_model_switch).
  [['config.set'],({params,ok,fail,chatOf})=>{
   const chat=chatOf(); if(!chat) return true;
   const value=typeof params.value==='string'?params.value.trim():'';
   const word=value.toLowerCase();
   if(params.key==='model') {
    const model=value.split(/\s+/)[0];
    if(!model) return fail(4002,'model value required'),true;
    if(state.refuseModelSet) return fail(5001,'model switch failed'),true;
    const deferred=chat.running===true;
    state.modelSets.push({live:chat.live,value,model,confirmed:params.confirm_expensive_model===true,deferred});
    // A new model's agent runs on the Agent's effort unless the value names one; a level the session was given before stays
    // held, which config.get still says (model_switch.py _apply_switch_reasoning).
    const named=/--reasoning (\S+)/.exec(value)?.[1];
    if(named) chat.reasoning=named;
    chat.runs=named??settings.profiles.get(chat.profile)?.config?.agent?.reasoning_effort??'medium';
    if(deferred) chat.pendingModel=model;
    else { chat.model=model; chat.served=null; const kept=store(chat); if(kept) kept.model=model; emit(chat,'session.info',infoOf(chat)); }
    return ok({key:'model',value:model,scope:'session',warning:'',confirm_required:false}),true;
   }
   if(params.key==='fast') {
    if(['on','fast','true'].includes(word)) chat.fast=true;
    else if(['off','normal','false'].includes(word)) chat.fast=false;
    else if(['','toggle'].includes(word)) chat.fast=!chat.fast;
    else return fail(4002,`unknown fast mode: ${params.value}`),true;
    emit(chat,'session.info',infoOf(chat));
    return ok({key:'fast',value:chat.fast?'fast':'normal'}),true;
   }
   if(params.key==='reasoning') {
    if(['show','on'].includes(word)) chat.showReasoning=true;
    else if(['hide','off'].includes(word)) chat.showReasoning=false;
    else if(effortLevels.includes(word)) { chat.reasoning=chat.runs=word; emit(chat,'session.info',infoOf(chat)); return ok({key:'reasoning',value:word}),true; }
    else return fail(4002,`unknown reasoning value: ${params.value}`),true;
    return ok({key:'reasoning',value:chat.showReasoning?'show':'hide'}),true;
   }
   return fail(4002,`unknown config key: ${params.key}`),true;
  }],
  // The session's own effort, else the profile's, else medium (methods_config.py _cfg_get_reasoning).
  [['config.get'],({params,ok,fail,chatOf})=>{
   const chat=chatOf(); if(!chat) return true;
   if(params.key!=='reasoning') return fail(4002,`unknown config key: ${params.key}`),true;
   return ok({value:chat.reasoning||chat.runs||settings.profiles.get(chat.profile)?.config?.agent?.reasoning_effort||'medium',display:chat.showReasoning?'show':'hide'}),true;
  }],
  // The pinned Engine lacks these (line 9.1).
  [['session.model','session.rewind'],({method,fail})=>{
   return fail(-32601,`unknown method: ${method} — not available on this Hermes backend`),true;
  }],
 ];
}
