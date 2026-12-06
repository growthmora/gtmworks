import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

// The Engine's own chat on the management listener's JSON-RPC socket (/api/ws, tui_gateway/ in the pinned v0.23.0), as
// docs/engine-probes/conversation-socket.md recorded it (#1313) and as Hermes Desktop's chat drives it: the wire the
// fake Engine speaks once a socket opened with the Engine key asks for a chat method (#1462). It is the fake's, for tests
// only: gtmworks's own code reaches it through lib/engine/transport.mjs's engineSocket, never through this file.
//
// A turn plays the probe's own fake model (docs/engine-probes/engine-stack/fake-model.mjs): the person's text is read
// line by line, `CALL <tool> <json>` calls that tool, `REPLY <text>` is the answer (default "fake reply"), `LIMIT <seconds>`
// refuses its model calls as a provider's rate limit until that long after the message's first turn (section 15 of the
// probe: the Engine's own waits are not played, the turn ends at once), and `DELAY` holds the turn's first model call. The probe held it for that many seconds; here it is held until the test releases it
// (`release(live id)`), is steered or stopped, so no test waits a fixed time. Its answers and its stored rows are the ones
// the probe's lines print; where a part was read in the Engine's code and not run by the probe, its comment says so.
// `HOLD` holds the model call after the turn's tools the same way (a test's own line, not the probe's model's), so a test
// reads the turn after a Step ended and before its reply.
// Each `THINK <text>` line is the model's reasoning (#1487), read in the Engine's code: streamed before that hold, or after
// it for a line after `DELAY`, as the pinned Engine streams a model's native reasoning (`reasoning.delta`,
// tui_gateway/agent_callbacks.py), and kept on the
// turn's first assistant row (`reasoning`, hermes_state.py) unless the text holds an `UNKEPT` line, as for a provider
// whose reasoning the Engine does not keep.

// The requests a client that answers them is told the Engine may send (the probe's line 1.3).
const serverRequests=['approval','clarify','display.install.sudo','preview.act','preview.read','secret','setup_beat','sudo',
 'terminal.read','theme.apply','theme.pick','tour','vault.code','vault.save_login','vault.unlock_prompt','window.read'];
// The plugin gate's refusals of an action, worded as tools/approval.py's _ACTION_GATE words them (lines 4.4 and 4.7).
const stopAction=' The user has NOT consented to this action. Do NOT retry it, do NOT rephrase it, and do NOT attempt the same outcome via a different path.';
const approvalDenied=`BLOCKED: Action denied by user.${stopAction}`;
const approvalWithdrawn=`BLOCKED: Action approval was withdrawn before the user answered (the attached client cannot answer approval requests (update the Hermes app)).${stopAction}`;
// Read in code, not run: an approval nobody answers within its time limit (approvals.timeout, 300 s by default).
const approvalTimedOut=`BLOCKED: Action timed out without user response.${stopAction} Silence is not consent.`;
// A turn stopped before any step leaves this row (line 2.6, docs/engine-probes/stopped-turn.md), and so does a turn the
// model's rate limit ended (15.3).
const failedTurnText='Your request was not processed. Send it again if you still want me to carry it out.';
const rateLimited='HTTP 429: Rate limit reached for requests';
// Read in code, not run by the probe (tui_gateway/session_auto_continue.py, session_history.py): the note a turn the
// Engine's process death cut is sent again with, when a resume finds its crash marker fresh.
const autoContinueNote=prompt=>`[System note: Your previous turn was interrupted mid-run — the app or its backend process stopped before the turn could finish. Some of the work may already be complete; check the current state before redoing anything, then finish the task. The interrupted request was:]\n\n${prompt}`;
// The seventeen fields of a session's usage (lines 1.9 and 6.1).
const usageFields=['model','input','output','reasoning','prompt','completion','total','calls','context_used','context_max','context_percent',
 'context_source','context_estimated','compressions','avg_latency_s','avg_tps','active_subagents'];
// The pinned Engine's built-in commands, their categories, words and aliases, as the probe recorded the whole catalogue
// (line 5.6, docs/engine-probes/conversation-socket/commands.json, #1490).
const recordedCatalogue=JSON.parse(readFileSync('docs/engine-probes/conversation-socket/commands.json','utf8'));
const knownCommands=recordedCatalogue.commands.map(command=>command.name.slice(1));
// The built-ins that write a message the client sends as its next turn (_SLASH_BUILTINS' `send`, lines 5.12): slash.exec
// answers them as command.dispatch does. Read in code: /queue with no prompt is refused with its usage.
const sendingCommands={plan:arg=>`Write a markdown implementation plan for: ${arg}`,queue:arg=>arg,learn:arg=>`Learn a reusable skill from: ${arg}`,moa:arg=>arg};
// The notice a built-in's `send` comes with (line 17.17: /moa's model for this one turn).
const sendingNotices={moa:'MoA one-shot queued with preset default; previous model will be restored after this turn.'};
// The slash worker's progress line before a /skills answer (lines 17.25 to 17.34), and the write-approval review's words
// (hermes_cli/write_approval_commands.py, lines 17.25 to 17.34).
const skillsProgress='⏳ Processing skills command...\n';
// A Skill's message as build_skill_invocation_message writes it (line 5.7, 5.9): the Engine's header, the Skill, the request.
const skillMessage=(name,content,arg)=>`[IMPORTANT: The user has invoked the "${name}" skill, indicating they want you to follow its instructions. The full skill content is loaded below.]\n\n${content}${arg?`\n\nThe user has provided the following instruction alongside the skill invocation: ${arg}`:''}`;

// The largest image image.attach_bytes takes (line 18.17).
const attachImageMost=25*1024*1024;
// The logs of another app the Engine finds on its own disk (hermes_cli/foreign_sessions.py _SOURCES), under the
// dashboard's home, and the largest it reads (foreign_sessions_browser.py MAX_LOG_BYTES).
const foreignLabels={claude:'Claude Code',codex:'Codex CLI'};
const foreignPlaces={claude:/^\/opt\/data\/\.claude\/projects\/[^/]+\/[^/]+\.jsonl$/,codex:/^\/opt\/data\/\.codex\/sessions\/.+\/rollout-[^/]*\.jsonl$/};
const foreignLimit=32*1024*1024;
// A log's turns as the Engine reads them (foreign_sessions.py parse_claude_session, parse_codex_session): the person's
// words and the assistant's, a tool call as "[ran tool: <name>]", the rest left out, turns of one role in a row joined.
function foreignTurns(raw) {
 const turns=[];
 for(const [role,text] of raw) {
  const said=String(text).trim(); if(!said) continue;
  if(turns.at(-1)?.role===role) turns.at(-1).content+=`\n\n${said}`; else turns.push({role,content:said});
 }
 if(turns[0]?.role==='assistant') turns.unshift({role:'user',content:'(imported conversation begins with an assistant reply)'});
 return turns;
}
const blockText=block=>typeof block==='string'?block:!block||typeof block!=='object'?''
 :['text','input_text','output_text'].includes(block.type)?(typeof block.text==='string'?block.text:'')
 :block.type==='tool_use'?`[ran tool: ${block.name||'tool'}]`:block.type==='image'?'[image]':'';
const flatten=content=>typeof content==='string'?content:Array.isArray(content)?content.map(block=>blockText(block).trim()).filter(Boolean).join('\n\n'):'';
function parseForeignText(source,text) {
 const objects=String(text).split('\n').flatMap(line=>{ try { const one=JSON.parse(line); return one&&typeof one==='object'&&!Array.isArray(one)?[one]:[]; } catch { return []; } });
 const raw=[]; let id=null, cwd=null, summary=null;
 const turnOf=message=>{ const role=message?.role; if(role!=='user'&&role!=='assistant') return; const said=flatten(message.content); if(said&&!(role==='user'&&said.trimStart().startsWith('<'))) raw.push([role,said]); };
 for(const one of objects) {
  if(source==='claude') {
   if(one.type==='summary'&&typeof one.summary==='string') summary=one.summary.trim();
   else if((one.type==='user'||one.type==='assistant')&&!one.isSidechain&&!one.isMeta) { id??=typeof one.sessionId==='string'?one.sessionId:null; cwd??=typeof one.cwd==='string'?one.cwd:null; turnOf(one.message); }
  } else if(one.payload&&typeof one.payload==='object') {
   if(one.type==='session_meta') { cwd=typeof one.payload.cwd==='string'?one.payload.cwd:cwd; id=one.payload.session_id??one.payload.id??id; }
   else if(one.type==='response_item'&&one.payload.type==='message') turnOf(one.payload);
   else if(one.type==='response_item'&&['custom_tool_call','function_call','local_shell_call'].includes(one.payload.type)) raw.push(['assistant',`[ran tool: ${one.payload.name||one.payload.tool||'tool'}]`]);
  }
 }
 const turns=foreignTurns(raw);
 return {turns,id,cwd,title:summary??turns.find(turn=>turn.role==='user')?.content.split('\n')[0].slice(0,120)??null};
}

// The Engine's own requests are numbered srq-<12 hex> (server_requests.py), never like a client's integer ids.
const requestPrefix='srq-';
const hex=length=>randomUUID().replaceAll('-','').slice(0,length);
// A tool's answer as the Engine stores it: Python's json.dumps, a space after each colon and comma.
function pythonJson(value) {
 if(Array.isArray(value)) return `[${value.map(pythonJson).join(', ')}]`;
 if(value&&typeof value==='object') return `{${Object.entries(value).map(([key,item])=>`${JSON.stringify(key)}: ${pythonJson(item)}`).join(', ')}}`;
 return JSON.stringify(value??null);
}
// A file tool's diff as the Engine renders it on tool.complete and keeps it on the tool's row (line 16.6): coloured, its
// first line "┊ review diff", then the file named a/<path> → b/<path>, then the hunk. A new file's hunk is @@ -0,0.
const paint=(colour,text)=>`\u001b[${colour}m${text}\u001b[0m`;
// One hunk for the whole file: the lines both share at its start and end as context, those between removed and added.
function inlineDiff(path,before,after) {
 const lines=text=>text===''?[]:text.replace(/\n$/,'').split('\n');
 const old=before===null?[]:lines(before); const now=lines(after);
 let head=0; while(head<old.length&&head<now.length&&old[head]===now[head]) head++;
 let tail=0; while(tail<old.length-head&&tail<now.length-head&&old[old.length-1-tail]===now[now.length-1-tail]) tail++;
 const same=line=>paint('38;2;184;134;11',` ${line}`);
 return ['  ┊ review diff',paint('38;2;218;165;32',`a/${path} → b/${path}`),paint('38;2;139;134;130',`@@ -${old.length?1:0},${old.length} +1,${now.length} @@`),
  ...old.slice(0,head).map(same),...old.slice(head,old.length-tail).map(line=>paint('38;2;255;255;255;48;2;119;20;20',`-${line}`)),
  ...now.slice(head,now.length-tail).map(line=>paint('38;2;255;255;255;48;2;19;87;20',`+${line}`)),...old.slice(old.length-tail).map(same)].join('\n');
}
// The Engine's file tools write only under its safe root (line 16.6's probe was refused elsewhere).
const safeRoot='/work';
// What a tool's call is shown as while it runs (subagent.tool's tool_preview, line 16.3): the first line of its first
// argument with words.
const previewOf=args=>{ const first=Object.values(args??{}).find(value=>typeof value==='string'); return typeof first==='string'?first.split('\n')[0].slice(0,80):''; };

// Hermes's labels of a call (#1329; v0.23.0 tools/tool_labels.py labels_for_call, ToolLabel.as_payload), sent as `labels`
// on its Step events: a built-in tool called directly has none; a tool a test gives a `label` (a connected app's) its
// label; the bridge's tool_call one for each call it carries, in order, a built-in tool's its name in words as Hermes's
// app_title words a tool with no verb.
const titled=name=>name.split(/[-_\s]+/).filter(Boolean).map(word=>word[0].toUpperCase()+word.slice(1)).join(' ');
const labelPayload=({kind='tool',app,action='',name,preview=''})=>({kind,app,action,emoji:'⚡',text:action?`${app} · ${action}`:app,name,preview});
export function labelsOf(tools,name,args) {
 if(name==='tool_search') { const queries=typeof args?.queries==='string'?[args.queries]:args?.queries; return [labelPayload({app:'Searching tools',action:Array.isArray(queries)?String(queries.find(query=>String(query??'').trim())??''):'',name})]; }
 if(name==='tool_describe') { const names=typeof args?.names==='string'?[args.names]:args?.names; const count=Array.isArray(names)?names.length:0; return [labelPayload({app:'Reading tool details',action:`${count} tool${count===1?'':'s'}`,name})]; }
 if(name!=='tool_call') { const label=labelOf(tools,name,args); return label?[label]:[]; }
 return (Array.isArray(args?.calls)?args.calls:[args]).map(entry=>{
  const inner=typeof entry?.name==='string'?entry.name:'';
  return labelOf(tools,inner,entry?.arguments)??labelPayload({app:titled(inner)||'Unnamed call',name:inner,preview:typeof entry?.arguments?.preview==='string'?entry.arguments.preview:''});
 });
}
// A connected app's call (connectors__<app>__<action>) is labelled by its name; a tool a test gives a `label` by it.
function labelOf(tools,name,args) {
 const given=tools.get(name)?.label?.(args); if(given) return labelPayload({...given,name});
 const connector=/^connectors__([a-z0-9-]+)__(\w+)$/.exec(name);
 return connector?labelPayload({kind:'connector',app:titled(connector[1]),action:connector[2].replaceAll('_',' '),name,preview:typeof args?.preview==='string'?args.preview:''}):null;
}
// The fake model's reading of a turn's text (engine-stack/fake-model.mjs).
function planOf(text) {
 const lines=String(text).split('\n');
 const calls=lines.filter(line=>line.startsWith('CALL ')).map(line=>{
  const rest=line.slice(5); const space=rest.indexOf(' ');
  const name=space<0?rest:rest.slice(0,space);
  let args={}; try { args=space<0?{}:JSON.parse(rest.slice(space+1)); } catch { args={}; }
  // Hermes's tool_call runs the tool it names (the probe calls its guarded tool through it); one that carries `calls[]`
  // stays the bridge's own call, whose Step events and session row name tool_call (#1329).
  return name==='tool_call'&&!Array.isArray(args?.calls)&&typeof args?.name==='string'?{name:args.name,args:args.arguments??{}}:{name,args};
 });
 const delay=lines.findIndex(line=>line.startsWith('DELAY '));
 const thinkOf=(from,to)=>lines.slice(from,to).filter(line=>line.startsWith('THINK ')).map(line=>`${line.slice(6)}\n`);
 const think=delay<0?[thinkOf(0),[]]:[thinkOf(0,delay),thinkOf(delay)];
 return {held:delay>=0,holdAfter:lines.includes('HOLD'),calls,reply:lines.find(line=>line.startsWith('REPLY '))?.slice(6)||'fake reply',think,kept:!lines.includes('UNKEPT'),
  limit:Number(lines.find(line=>line.startsWith('LIMIT '))?.slice(6))||0};
}

/**
 * The chat half of the fake Engine's /api/ws.
 * @param {any} settings the fake's settings: `sessions` (the profiles' session store), `profiles`
 * @param {{skillsOf:(profile:string)=>string[],modelOf:(profile:string)=>string,hasProfile:(profile:string)=>boolean,readFile:(path:string)=>string|null,writeFile:(path:string,text:string)=>void,pluginTool?:(name:string,args:any,session:{profile:string,stored:string})=>any,addSkill?:(profile:string,name:string,content:string)=>void}} engine
 */
export function chatSocket(settings,engine) {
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
  subagents:/** @type {Map<string,{goal:string,delegation:string,live:string}>} */(new Map()),
  commands:[...knownCommands],
  // What each command run on the socket was (slash.exec or command.dispatch), in order; a built-in's words a test sets,
  // by its name; and the Engine's own count of a Skill's use (commands.catalog's `skills`).
  ran:/** @type {{method:string,name:string,arg:string}[]} */([]),outputs:/** @type {Map<string,string>} */(new Map()),skillUsage:/** @type {Map<string,number>} */(new Map()),
  // The profile's own quick commands (config.yaml quick_commands), listed in the category "User commands".
  quick:/** @type {Map<string,string>} */(new Map()),
  // The model's answer drawn from the tools' answers of its turn, as a model that says what its tools said (the Run fake's
  // `reply`): (the REPLY line's text, the answers in order) → the reply. Null: the REPLY line's text.
  replyFrom:/** @type {((reply:string,answers:any[])=>string)|null} */(null),
  // The provider and model the Engine moves a profile's turns to, as its fallback chain does once the chosen model's
  // accounts ran out: the turn runs on them, the session.info after message.complete names them, and the session's next
  // turns stay on them while the chosen model cools down (conversation-socket.md, 10.2 to 10.5). Null: the chosen model.
  fallbackFor:/** @type {((profile:string)=>{provider:string,model:string}|null)|null} */(null),
  // How long an approval waits (approvals.timeout), and a question (clarify's timeout); a test shortens them.
  approvalTimeout:300000,clarifyTimeout:300000,
  // The next prompt.submit is taken, and its socket dropped before it is answered (a lost answer).
  dropOnSubmit:false,
  // The next approval.respond or clarify.lock is taken, and its socket dropped before it is answered: the request settles
  // after the drop, so its request.cancel is read only with the missed events (a lost answer).
  dropOnAnswer:false,
  // The next slash.exec runs, and its socket is dropped before it is answered (a command's answer lost).
  dropOnCommand:false,
  // The Engine process's replay epoch (tui_gateway/event_replay.py): told on gateway.ready and by session.events.since,
  // and new after a restart, when every live session's numbering starts again.
  epoch:hex(12),rows:0,
  // What each prompt.submit sent, as its row keeps it, and each file and image the socket was given (#1494, #1501): a test reads them.
  submitted:/** @type {{live:string,text:string}[]} */([]),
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
  // Run once before the next session.events.since is answered, with the live session it asks for: a test begins a turn
  // there, as a turn the Engine began while a socket that came back was still asking what it missed.
  beforeReplay:/** @type {((chat:any)=>void)|null} */(null),
  // The next this many session.events.since are refused, after beforeReplay runs: a test fails a catch-up.
  failReplay:0,
  // The next turn's settled session.info is lost with its socket: the socket drops right after message.complete.
  dropSettled:false,
  // Awaited before the next session.create is answered: a test holds the Engine making a session while a page reads.
  beforeCreate:/** @type {Promise<unknown>|null} */(null),
  // Called with the socket, and awaited, before the next session.history is answered: a test holds a read the holder is
  // waiting on, or drops the socket under it.
  beforeHistory:/** @type {((ws:any)=>Promise<unknown>|void)|null} */(null),
  // Called with the live session right after the next session.history is answered: a test has the Engine end the held
  // turn stopped in the same tick, so the read's answer and the turn's end reach the holder together (#1739).
  afterHistory:/** @type {((chat:any)=>void)|null} */(null),
  // How many session.history reads were answered: a test knows a held read's answer is on its way.
  historiesAnswered:0,
  // Awaited before the next session.resume is answered: a test holds the Engine resuming a session while a page reads.
  beforeResume:/** @type {Promise<unknown>|null} */(null),
  // The Engine's projects, by profile (#1497, section 7 of the probe): each profile's own list and active pointer.
  projects:/** @type {Map<string,{list:any[],active:string|null}>} */(new Map()),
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
  turnImages:/** @type {string[][]} */([]),attachLate:0,onImageAttach:/** @type {null|(()=>void)} */(null),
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
  pendingSkills:/** @type {Map<string,{profile:string,name:string,content:string,summary:string}>} */(new Map()),
  sides:/** @type {{method:string,text:string,task:string}[]} */([]),
  // A turn begun on a live session from outside the socket, as the Engine's own queue or another client would.
  begin:(/** @type {any} */ chat,/** @type {string} */ text)=>{ chat.userRow=push(chat,{role:'user',content:text}); void play(chat,text); },
  // A request of the Engine raised on the session now, and one withdrawn now with its reason (its request.cancel): a test
  // makes both happen while a socket that came back asks what it missed.
  raise:(/** @type {any} */ chat,/** @type {string} */ method,/** @type {object} */ params)=>{ void ask(chat,method,params); return [...chat.pending.keys()].at(-1); },
  withdraw:(/** @type {any} */ chat,/** @type {string} */ id,/** @type {string} */ reason)=>chat.pending.get(id)?.settle({timedOut:true},reason),
 };
 const at=()=>Date.now()/1000;
 const open=ws=>ws&&ws.readyState===1;
 const store=chat=>settings.sessions.get(chat.stored);
 // The session's usage in its seventeen fields, counted from the model calls its turns made.
 const usageOf=chat=>{
  const used=chat.calls*1200;
  const counted={model:chat.served?.model??chat.model,input:used,output:chat.calls*12,reasoning:0,prompt:used,completion:chat.calls*12,total:used+chat.calls*12,calls:chat.calls,
   context_used:used,context_max:200000,context_percent:Math.round(used/2000),context_source:'estimate',context_estimated:true,compressions:0,
   avg_latency_s:0,avg_tps:0,active_subagents:0};
  return Object.fromEntries(usageFields.map(field=>[field,counted[field]]));
 };
 const infoOf=chat=>({model:chat.served?.model??chat.model,provider:chat.served?.provider??'custom',tools:{},skills:{},lazy:true,desktop_contract:8,profile_name:chat.profile,running:chat.running});
 // An event of a live session: numbered, kept for session.events.since, and written to the socket it is bound to, if any.
 const emit=(chat,type,payload)=>{
  if(chat.gone) return;
  const params={type,session_id:chat.live,...(payload!==undefined?{payload}:{}),seq:++chat.seq};
  chat.ring.push(params);
  if(open(chat.socket)) chat.socket.send(JSON.stringify({jsonrpc:'2.0',method:'event',params}));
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
 const push=(chat,row)=>{ if(chat.gone) return 0; const rowId=++state.rows; store(chat)?.messages.push({...row,id:rowId,row_id:rowId,timestamp:at()}); return rowId; };
  // The logs of another app under the dashboard's home, each by its handle.
  const foreignLogs=()=>[...settings.fileBytes].flatMap(([path,file])=>Object.entries(foreignPlaces).filter(([,place])=>place.test(path)).map(([source])=>{
   const bytes=typeof file.body==='string'?Buffer.from(file.body):Buffer.from(file.body);
   return {source,path,bytes,handle:createHash('sha256').update(`${source}:${path}`).digest('hex')};
  }));
  const parseForeign=log=>parseForeignText(log.source,log.bytes.toString('utf8'));
  const liveChat=(stored,profile)=>{
  const chat={live:hex(8),stored,profile,model:store({stored})?.model??engine.modelOf(profile),seq:0,ring:[],running:false,socket:null,
   steers:[],queue:[],after:[],calls:0,titled:false,pending:new Map(),allowed:new Set(),interrupted:false,gone:false,prompt:'',images:[]};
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
  if(open(chat.socket)&&!state.answering.has(chat.socket)) return Promise.resolve({withdrawn:true});
  return new Promise(resolve=>{
   // Unreferenced: a request left open when a test ends never keeps the test's process alive.
   const locked={};
   const timer=timeout?setTimeout(()=>settle(qids?{answers:{...locked},outcome:'timed_out'}:{timedOut:true},'timeout'),timeout).unref():null;
   const settle=(outcome,reason)=>{
    if(!chat.pending.has(id)) return;
    chat.pending.delete(id); if(timer) clearTimeout(timer);
    // Withdrawn by any way but the reply to its own frame, the request is cancelled on the wire (server_requests.py).
    if(reason) emit(chat,'request.cancel',{id,method,reason});
    resolve(outcome);
   };
   chat.pending.set(id,{frame,settle,qids:qids??null,locked});
   if(open(chat.socket)) chat.socket.send(JSON.stringify(frame));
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

 // delegate_task on the socket always runs in the background (line 16.1): it answers at once, its sub-agents' spawn and
 // start come while the Turn runs, and the rest of their events after it ended (16.2).
 function delegate(chat,args) {
  // Each task's goal is the words the card shows; what the fake plays (CALL, DELAY, FAIL, REPLY lines) is its context,
  // or its goal when it has none.
  const tasks=Array.isArray(args?.tasks)?args.tasks:[args];
  const goals=tasks.map(task=>String(task?.goal??''));
  const delegation=`deleg_${hex(8)}`;
  const subs=tasks.map((task,index)=>({id:`sa-${index}-${hex(8)}`,goal:goals[index],script:String(task?.context||task?.goal||''),index}));
  for(const sub of subs) {
   state.subagents.set(sub.id,{goal:sub.goal,delegation,live:chat.live});
   const base={goal:sub.goal,task_count:subs.length,task_index:sub.index,subagent_id:sub.id,depth:0,model:chat.model,text:sub.goal};
   emit(chat,'subagent.spawn_requested',base);
   emit(chat,'subagent.start',{...base,delegation_id:delegation});
  }
  chat.after.push(()=>children(chat,delegation,subs));
  return {status:'dispatched',mode:'background',count:subs.length,delegation_id:delegation,goals,
   note:'Subagent is running in the background; its full result re-enters the conversation as a new message when it finishes.',
   subagent_ids:subs.map(sub=>sub.id),control_hint:'',live_transcripts:[],live_transcripts_hint:''};
 }
 // The sub-agents of one delegate_task, run: each sends its Steps (subagent.tool), its progress and its end on the
 // parent's session, then the result is stored as a row of its own (async_delegation_complete, 16.5) and the Engine
 // begins a Turn of its own that answers it (16.4).
 async function children(chat,delegation,subs) {
  const started=Date.now(); let failed=0;
  await Promise.all(subs.map(async sub=>{
   const plan=planOf(sub.script);
   const base={goal:sub.goal,task_count:subs.length,task_index:sub.index,subagent_id:sub.id,delegation_id:delegation,depth:0,model:chat.model};
   emit(chat,'subagent.thinking',{...base,text:'reasoning...'});
   // Its lines in order: each CALL its Step, and a DELAY holds it there until the test releases it.
   for(const line of sub.script.split('\n')) {
    if(line.startsWith('DELAY ')) await new Promise(resolve=>state.held.set(sub.id,resolve));
    for(const call of planOf(line).calls) emit(chat,'subagent.tool',{...base,tool_name:call.name,tool_preview:previewOf(call.args),text:previewOf(call.args)});
   }
   if(plan.calls.length) emit(chat,'subagent.progress',{...base,text:`🔀 [set 1] ${plan.calls.map(call=>call.name).join(', ')}`});
   const status=/^FAIL\b/m.test(sub.script)?'failed':'completed';
   if(status==='failed') failed++;
   emit(chat,'subagent.complete',{...base,status,summary:plan.reply,duration_seconds:(Date.now()-started)/1000,api_calls:plan.calls.length+1,
    output_tail:plan.calls.map(call=>({tool:call.name,preview:'{"success": true}',is_error:false}))});
  }));
  const seconds=(Date.now()-started)/1000;
  const summaries=subs.map(sub=>planOf(sub.script).reply);
  const text=`[ASYNC DELEGATION BATCH COMPLETE — ${delegation}]\nA background fan-out unit you dispatched earlier — ${subs.length} subagent(s) — has finished; its consolidated results are below.\n${summaries.join('\n')}`;
  const answer=`${summaries.join('; ')} (status=${failed?'failed':'completed'}) ---`;
  const row={role:'user',content:text,display_kind:'async_delegation_complete',display_metadata:{completed_count:subs.length-failed,delegation_id:delegation,
   display_text:`Subagent Task Completed: ${subs[0]?.goal.replace(/\s+/g,' ').slice(0,80)??''}`,duration_seconds:seconds,failed_count:failed,task_count:subs.length}};
  if(chat.running) { chat.queue.push({row,answer}); return; }
  push(chat,row);
  return play(chat,text,answer);
 }
 // write_file, patch and edit_file write the work folder's file and answer as the Engine's do (16.6): the stored row keeps
 // the diff in display_metadata.tool_result_metadata (16.7) and the answer names the file it wrote (resolved_path).
 function fileTool(name,args) {
  const path=String(args?.path??'');
  if(!path.startsWith(`${safeRoot}/`)||path.includes('..')) return {answer:{success:false,error:`Refusing to write ${path}: outside HERMES_WRITE_SAFE_ROOT (${safeRoot})`}};
  const before=engine.readFile(path);
  if(name==='write_file') {
   const text=String(args?.content??'');
   engine.writeFile(path,text);
   return {answer:{bytes_written:Buffer.byteLength(text),dirs_created:before===null,verified:true,lint:{status:'skipped'},files_modified:[path],resolved_path:path},diff:inlineDiff(path,before,text)};
  }
  const old=String(args?.old_string??''); const now=String(args?.new_string??'');
  if(before===null||!before.includes(old)) return {answer:{success:false,error:`Failed to read file: ${path}`}};
  const after=before.replace(old,()=>now);
  engine.writeFile(path,after);
  return {answer:{success:true,diff:`--- a/${path}\n+++ b/${path}\n`,files_modified:[path],lint:{status:'skipped'},resolved_path:path},diff:inlineDiff(path,before,after)};
 }

 // One tool call of a turn, with the approval its gate asks first. Answers {answer} or {stopped}.
 async function runTool(chat,name,args) {
  if(name==='delegate_task') return {answer:delegate(chat,args)};
  if(['write_file','patch','edit_file'].includes(name)) return fileTool(name,args);
  // The bridge runs each call it carries; one answers with that call's own answer, several connector calls with each in
  // order. It refuses, running nothing, a batch with a local call in it (tools/tool_search_validation.py
  // local_batch_error) and a directly-listed tool such as terminal (docs/engine-probes/bridge-call.md).
  if(name==='tool_call'&&Array.isArray(args?.calls)) {
   const names=args.calls.map(entry=>String(entry?.name??''));
   if(names.includes('terminal')) return {answer:{error:"'terminal' is a directly-listed tool, not a deferred one. Call it directly."}};
   if(names.length>1&&names.some(one=>!/^connectors__/.test(one))) return {answer:{error:'A batch of local tools is not allowed: call each one in its own tool_call.'}};
   const answers=[];
   for(const entry of args.calls) { const ran=await runTool(chat,String(entry?.name??''),entry?.arguments??{}); if(ran.stopped) return ran; answers.push(ran.answer); }
   return {answer:answers.length===1?answers[0]:{results:answers.map((response,index)=>response?.error?{index,error:response.error}:{index,response})}};
  }
  if(name==='skills_list') { const skills=engine.skillsOf(chat.profile); return {answer:{success:true,skills:skills.map(skill=>({name:skill})),count:skills.length}}; }
  // One call asks one to five questions, each with its qid (q0, q1 …, tools/clarify_tool.py), in one `clarify` request.
  // Each is answered by its own clarify.lock (null skips it) and the last lock settles the request; a client that closes it
  // with its reply's `answers` settles it too. Its time limit settles it with the answers locked so far (#1484, read in
  // the pinned Engine's tui_gateway/server_requests.py and tools/clarify_batch.py, not run by the probe).
  if(name==='clarify') {
   const asked=(Array.isArray(args.questions)?args.questions:[args]).slice(0,5).map((each,at)=>({qid:`q${at}`,question:String(each?.question??''),
    choices:Array.isArray(each?.choices)?each.choices.map(String):[],multi_select:each?.multi_select===true}));
   const got=await ask(chat,'clarify',{questions:asked},{timeout:state.clarifyTimeout,qids:asked.map(each=>each.qid)});
   if(chat.interrupted) return {stopped:true};
   const answers=got?.answers&&typeof got.answers==='object'?got.answers:{};
   const responses=asked.map(each=>{
    const raw=answers[each.qid];
    let said=typeof raw==='string'&&raw.trim()?raw:null;
    if(said!==null&&each.multi_select&&said.trim().startsWith('[')) { try { said=JSON.parse(said); } catch { /* the words as typed */ } }
    return {question:each.question,choices_offered:each.choices,status:said!==null?'answered':each.qid in answers?'skipped':'unanswered',user_response:said};
   });
   return {answer:{responses,outcome:got?.withdrawn?'undelivered':got?.outcome??'submitted'}};
  }
  const tool=state.tools.get(name);
  // gtmworks's plugin's own tools, gated by the Owner mark on the session's stored id as on a Run (#1485).
  if(!tool) { const answer=engine.pluginTool?.(name,args,{profile:chat.profile,stored:chat.stored}); return {answer:answer??{success:true}}; }
  const gate=tool.approval?.(args);
  // A key allowed for the session (`session`) is not asked again on it; one allowed always is kept in the profile's
  // command_allowlist (tools/approval.py _persist_choice) and is asked in no session of that profile.
  const standing=()=>{ const list=settings.profiles.get(chat.profile)?.config?.command_allowlist; return Array.isArray(list)?list:[]; };
  if(gate&&!chat.allowed.has(gate.pattern_key)&&!standing().includes(gate.pattern_key)) {
   const got=await ask(chat,'approval',{request_id:hex(16),command:gate.command,description:gate.description,pattern_key:gate.pattern_key,
    pattern_keys:[gate.pattern_key],allow_session:true,allow_permanent:true,choices:['once','session','always','deny'],timeout_s:Math.round(state.approvalTimeout/1000)},{timeout:state.approvalTimeout});
   if(chat.interrupted) return {stopped:true};
   if(got.withdrawn) return {answer:{error:approvalWithdrawn}};
   if(got.timedOut) return {answer:{error:approvalTimedOut}};
   const choice=String(got.choice??'deny');
   if(!['once','session','always'].includes(choice)) return {answer:{error:approvalDenied}};
   if(choice==='session') chat.allowed.add(gate.pattern_key);
   if(choice==='always') { const home=settings.profiles.get(chat.profile); if(home) home.config={...home.config,command_allowlist:[...new Set([...standing(),gate.pattern_key])]}; }
  }
  return {answer:tool.run(args,{stored:chat.stored,live:chat.live})};
 }

 // A turn, as the pinned Engine plays one (line 1.6): session.info, message.start, the held model call, a status line,
 // each tool's events and rows, the session's usage after a model call that called a tool, the reply in deltas and
 // message.complete, then the title of a new session and its info. A steer waiting when a tool ends is put after the tool's
 // answer as a row of its own and the turn ends answering it (2.1–2.3); one with no tool left to follow is the next turn
 // (2.4); a send while the turn runs waits for it (read in code: the busy queue). A stop ends it with an empty
 // message.complete (2.5) and the row a stopped turn leaves (2.6).
 // The Engine's own expansion of a turn's references before the model reads it (agent/context_references.py
 // preprocess_context_references, run from tui_gateway/prompt_turn.py with the session's working folder as its root): a
 // `@file:` it staged is inlined under "--- Attached Context ---" (`_agent_staged_path` lets it through outside that
 // folder); a `@url:` page is fetched (web_extract); anything else of the session's own folder is on the Engine's disk,
 // which in an install holds no /work, so it is not found. The tokens stay where they were typed.
 function expanded(text) {
  const pattern=/(?<![\w/])@(file|folder|url):(`[^`\n]+`|"[^"\n]+"|'[^'\n]+'|\S+)/g;
  const blocks=[]; const warnings=[];
  for(const [raw,kind,value] of String(text).matchAll(pattern)) {
   const target=/^[`"']/.test(value)?value.slice(1,-1):value.replace(/[,.;!?]+$/,'');
   if(kind==='url') { state.fetched.push(target); const page=state.pages.get(target); if(page) blocks.push(`🌐 ${raw} (${Math.ceil(page.length/4)} tokens)\n${page}`); else warnings.push(`${raw}: no content extracted`); continue; }
   const held=kind==='file'?state.staged.get(target):undefined;
   if(held===undefined) { warnings.push(`${raw}: ${kind} not found`); continue; }
   // A file that is not text is not inlined: the model is told where it is on disk, for its tools (lines 18.6, 18.10).
   if(/\.(pdf|xlsx|docx)$/i.test(target)||held.includes('\u0000')) { blocks.push(`📎 ${raw} — binary file, not inlined as text. It is at ${target}.`); continue; }
   blocks.push(`📄 ${raw} (${Math.ceil(held.length/4)} tokens)\n\`\`\`\n${held}\n\`\`\``);
  }
  let final=text;
  if(warnings.length) final=`${final}\n\n--- Context Warnings ---\n${warnings.map(each=>`- ${each}`).join('\n')}`;
  if(blocks.length) final=`${final}\n\n--- Attached Context ---\n\n${blocks.join('\n\n')}`;
  return final;
 }

 // `answer`: the Engine's own Turn (one answering a sub-agent's result), whose reply is that, with no Step.
 async function play(chat,text,answer,images=undefined) {
  chat.running=true; chat.interrupted=false; chat.prompt=text;
  const prompt=answer!==undefined?text:expanded(text);
  if(answer===undefined) {
   state.prompts.push(prompt);
   // The images its message claimed as it was sent go with this turn (line 18.1); a turn begun otherwise takes those
   // staged for the session now.
   const taken=images??chat.images??[]; if(images===undefined) chat.images=[];
   state.turnImages.push([...taken]);
  }
  const plan=answer!==undefined?{held:false,calls:[],reply:answer,think:[[],[]],kept:true}:planOf(prompt);
  emit(chat,'session.info',infoOf(chat));
  // The chosen model put back as the turn begins, then the fallback taken if the chosen one has run out.
  chat.served=state.fallbackFor?.(chat.profile)??null;
  emit(chat,'message.start',{turn_id:hex(12)});
  if(plan.limit) {
   if(!state.limits.has(text)) state.limits.set(text,Math.ceil(at()+plan.limit));
   const resetsAt=state.limits.get(text);
   if(at()<resetsAt) return limitedTurn(chat,text,resetsAt);
  }
  const thinks=lines=>{ for(const piece of lines.join('').match(/\S+\s*/g)??[]) emit(chat,'reasoning.delta',{text:piece}); };
  thinks(plan.think[0]);
  // The reasoning rides on the first assistant row the turn writes.
  const said=plan.think.flat().join('').trimEnd();
  let reasoning=plan.kept&&said?said:null;
  const thought=row=>{ if(reasoning===null||row.role!=='assistant') return row; const kept={...row,reasoning}; reasoning=null; return kept; };
  if(plan.held) await new Promise(resolve=>{ state.held.set(chat.live,resolve); chat.unhold=resolve; });
  chat.unhold=null;
  // A turn the Engine's restart cut goes no further: nothing of it is written after the cut.
  if(chat.gone) return;
  if(!chat.interrupted) thinks(plan.think[1]);
  let reply=plan.reply; let stepped=0; const answers=[]; const callsBefore=chat.calls;
  if(!chat.interrupted) {
   emit(chat,'thinking.delta',{text:'thinking…'});
   for(const call of plan.calls) {
    const id=`call_${hex(12)}`; const started=Date.now();
    emit(chat,'tool.generating',{name:call.name});
    const labels=labelsOf(state.tools,call.name,call.args);
    emit(chat,'tool.start',{tool_id:id,name:call.name,context:call.args?.context??'',...(labels.length?{labels}:{}),args:call.args});
    push(chat,thought({role:'assistant',content:'',tool_calls:[{id,type:'function',function:{name:call.name,arguments:JSON.stringify(call.args)}}],finish_reason:'tool_calls'}));
    const ran=await runTool(chat,call.name,call.args);
    if(chat.gone) return;
    if(ran.stopped) break;
    stepped++; chat.calls++; answers.push(ran.answer);
    push(chat,{role:'tool',tool_call_id:id,tool_name:call.name,content:pythonJson(ran.answer),...(ran.diff?{display_metadata:{tool_result_metadata:{inline_diff:ran.diff}}}:{})});
    emit(chat,'tool.complete',{tool_id:id,name:call.name,args:call.args,...(labels.length?{labels}:{}),duration_s:(Date.now()-started)/1000,result:ran.answer,...(ran.diff?{inline_diff:ran.diff}:{})});
    emit(chat,'session.usage',{usage:usageOf(chat)});
    const steer=chat.steers.shift();
    if(steer!==undefined) { push(chat,{role:'user',content:steer,display_kind:'steer'}); reply=planOf(steer).reply; break; }
   }
  }
  if(plan.holdAfter&&!chat.interrupted) await new Promise(resolve=>{ state.held.set(chat.live,resolve); chat.unhold=resolve; });
  chat.unhold=null;
  state.held.delete(chat.live);
  if(state.replyFrom&&reply===plan.reply) reply=state.replyFrom(reply,answers);
  if(chat.interrupted) {
   push(chat,stepped?{role:'assistant',content:'Operation interrupted: waiting for model response (0.4s elapsed).',display_metadata:{interrupted:true}}:{role:'assistant',content:failedTurnText,display_kind:'failed_turn'});
   emit(chat,'message.complete',{text:'',usage:usageOf(chat),status:'interrupted'});
  } else {
   for(const word of reply.match(/\S+\s*/g)??[reply]) emit(chat,'message.delta',{text:word});
   push(chat,thought({role:'assistant',content:reply,finish_reason:'stop'}));
   emit(chat,'message.complete',{text:reply,usage:usageOf(chat),status:'complete'});
   if(!chat.titled) { chat.titled=true; emit(chat,'session.title',{session_id:chat.stored,title:reply.slice(0,40)}); }
  }
  chat.running=false; chat.interrupted=false;
  // The session's stored row counts its tokens as the turn's model calls did (the row a Run's session also keeps; conversation-socket.md, 10.8 to 10.10).
  // A session a Run began keeps what its Runs counted: this turn's calls are added to it.
  const kept=store(chat); const turnCalls=chat.calls-callsBefore;
  if(kept&&turnCalls) { kept.input_tokens=(Number(kept.input_tokens)||0)+turnCalls*1200; kept.output_tokens=(Number(kept.output_tokens)||0)+turnCalls*12; }
  if(state.dropSettled) { state.dropSettled=false; chat.socket?.terminate(); }
  else emit(chat,'session.info',infoOf(chat));
  for(const job of chat.after.splice(0)) void job();
  const steer=chat.steers.shift();
  if(steer!==undefined) { chat.userRow=push(chat,{role:'user',content:steer}); return play(chat,steer,undefined,[]); }
  const next=chat.queue.shift();
  // A sub-agent's result that came while a Turn ran waits in the queue as its row and the Engine's answer to it; a
  // person's message as its row's words and the words its Turn reads.
  if(next?.row) { push(chat,next.row); return play(chat,next.row.content,next.answer); }
  if(next!==undefined) { chat.userRow=push(chat,{role:'user',content:next.text}); return play(chat,next.read,undefined,next.images); }
 }

 // A turn whose model calls the provider refused for its rate limit, every try (15.1–15.3): the Engine's waits and status
 // lines are left out, and it ends at once with the failed_turn row, which keeps the error's surface, and the reset.
 async function limitedTurn(chat,text,resetsAt) {
  state.held.delete(chat.live);
  const userRow=chat.userRow;
  const surface={layer:'provider',code:'rate_limit',retryable:true,provider:'custom',model:chat.model,provider_label:'custom',resets_at:resetsAt};
  const failedRow=push(chat,{role:'assistant',content:failedTurnText,display_kind:'failed_turn',display_metadata:{error:rateLimited,error_surface:surface}});
  emit(chat,'status.update',{kind:'lifecycle',text:`❌ Rate limited after 3 retries — ${rateLimited} (resets in ~1m)`});
  emit(chat,'message.complete',{text:`custom rate-limited every one of 3 attempts — it looks temporarily unavailable. Wait a minute and send /retry, or switch models with /model.\n\nProvider said: ${rateLimited}`,
   usage:usageOf(chat),status:'error',persisted_turn:{row_ids:[userRow,failedRow].filter(Boolean),complete:false,user_row_id:userRow,user_row_ids:[userRow].filter(Boolean)},
   error:rateLimited,recoverable:true,error_surface:surface});
  chat.running=false; chat.interrupted=false;
  emit(chat,'session.info',infoOf(chat));
  const steer=chat.steers.shift();
  if(steer!==undefined) { chat.userRow=push(chat,{role:'user',content:steer}); return play(chat,steer,undefined,[]); }
  const next=chat.queue.shift();
  // A sub-agent's result that came while a Turn ran waits in the queue as its row and the Engine's answer to it; a
  // person's message as its row's words and the words its Turn reads.
  if(next?.row) { push(chat,next.row); return play(chat,next.row.content,next.answer); }
  if(next!==undefined) { chat.userRow=push(chat,{role:'user',content:next.text}); return play(chat,next.read,undefined,next.images); }
 }


 // The write approvals' review in a chat (/skills pending|approve|reject|diff, /memory pending; lines 17.25 to 17.34), as
 // hermes_cli/write_approval_commands.py answers it for the session's profile. A Skill approved is the profile's from
 // then on (17.29); one rejected is gone (17.31). Any other /skills word is the slash worker's: null.
 function pendingReview(chat,name,words) {
  const [sub='',target='']=words.map(word=>word.toLowerCase());
  if(name==='memory') return ['','pending'].includes(sub)?'No pending memory writes.':null;
  if(!['pending','approve','reject','diff'].includes(sub)) return null;
  const held=[...state.pendingSkills].filter(([,write])=>write.profile===chat.profile);
  const listed=()=>held.length?[`Pending skills writes (${held.length}):`,...held.map(([id,write])=>`  ${id}  ${write.summary}`),'',
   'Apply: /skills approve <id>   Reject: /skills reject <id>','Review full diff: /skills diff <id>'].join('\n'):'No pending skills writes.';
  const found=held.find(([id])=>id===target)?.[1];
  if(sub==='pending') return skillsProgress+listed();
  if(sub==='diff') return skillsProgress+(found?`# Pending skill write ${target}: ${found.summary}\n\n${found.content}`:`No pending skill write with id '${target}'.`);
  if(!target) return `${skillsProgress}Usage: /skills ${sub}|reject <id>  (or 'all')`;
  if(sub==='reject') return skillsProgress+(found&&state.pendingSkills.delete(target)?`Rejected pending skills write '${target}'.`:`No pending skills write with id '${target}'.`);
  if(!held.length) return `${skillsProgress}No pending skills writes.`;
  if(!found) return `${skillsProgress}No pending skills write with id '${target}'.`;
  engine.addSkill?.(chat.profile,found.name,found.content);
  state.pendingSkills.delete(target);
  return `${skillsProgress}Approved 1 skills write(s).`;
 }

 // The Engine's projects of one profile, as hermes_cli/projects_db.py keeps them (section 7 of the probe).
 function projectCall(method,params,ok,fail) {
  const profile=typeof params.profile==='string'&&params.profile?params.profile:'default';
  if(!state.projects.has(profile)) state.projects.set(profile,{list:[],active:null});
  const store=/** @type {{list:any[],active:string|null}} */(state.projects.get(profile));
  const payload=()=>({projects:store.list.map(project=>({...project})),active_id:store.active});
  const found=store.list.find(project=>project.id===String(params.id??''));
  const norm=path=>String(path??'').replace(/\/+$/,'');
  switch(method) {
  case 'projects.list': return ok(payload());
  case 'projects.get': return found?ok({project:{...found}}):fail(5062,'no such project');
  case 'projects.create': {
   const name=String(params.name??'').trim();
   if(!name) return fail(5063,'project name must not be empty');
   const folders=[...new Set([params.primary_path,...(params.folders??[])].filter(Boolean).map(norm))];
   const primary=folders[0]??null;
   const taken=primary&&store.list.find(project=>project.primary_path===primary);
   if(taken) return fail(5063,`folder already belongs to project '${taken.slug}' (${taken.id}); switch to it instead of creating a duplicate`);
   const project={id:`p_${hex(8)}`,slug:name.toLowerCase().replace(/[^a-z0-9]+/g,'-'),name,description:params.description??null,icon:null,
    color:params.color??null,board_slug:null,primary_path:primary,created_at:at(),archived:false,folders:folders.map(path=>({path,label:null,is_primary:path===primary}))};
   store.list.push(project);
   if(params.use) store.active=project.id;
   return ok({project:{...project}});
  }
  case 'projects.update': {
   if(!found) return fail(5062,'no such project');
   if(typeof params.name==='string'&&params.name.trim()) found.name=params.name.trim();
   if(typeof params.color==='string') found.color=params.color||null;
   return ok({project:{...found}});
  }
  case 'projects.archive':
   if(!found) return fail(5062,'no such project');
   found.archived=params.restore!==true;
   return ok(payload());
  case 'projects.delete':
   if(!found) return fail(5062,'no such project');
   store.list=store.list.filter(project=>project!==found);
   if(store.active===found.id) store.active=null;
   return ok(payload());
  case 'projects.set_active':
   if(params.id&&!found) return fail(5062,'no such project');
   store.active=params.id?found.id:null;
   return ok({active_id:store.active});
  case 'projects.tree': {
   // Each project not hidden, with the stored ids of the sessions (holding a message) whose working folder is in it.
   const inside=(cwd,folder)=>cwd===folder||cwd.startsWith(`${folder}/`);
   const claimed=[];
   const projects=store.list.filter(project=>!project.archived).map(project=>{
    const ids=[...settings.sessions].filter(([,row])=>row.profile===profile&&row.messages.length>0&&typeof row.cwd==='string'&&inside(row.cwd,project.primary_path)).map(([id])=>id);
    claimed.push(...ids);
    return {id:project.id,label:project.name,path:project.primary_path,color:project.color,icon:null,isAuto:false,isNoProject:false,sessionCount:ids.length,sessionIds:ids,previewSessions:[],repos:[]};
   });
   return ok({projects,active_id:store.active,scoped_session_ids:claimed});
  }
  default: return fail(-32601,`unknown method: ${method}`);
  }
 }

 // One call on a socket opened with the Engine key. Answers false when the method is not the chat's, for the Screen's
 // and the Bots editor's methods beside it.
 async function call(ws,method,params,ok,fail) {
  const chatOf=()=>{ const chat=state.live.get(String(params.session_id??'')); if(!chat) fail(4001,'session not found'); return chat; };
  switch(method) {
  case 'client.capabilities':
   if(params.server_requests===true) state.answering.add(ws); else state.answering.delete(ws);
   return ok({server_requests:params.server_requests===true?serverRequests:[]}),true;
  case 'session.create': {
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
   const chat=liveChat(stored,profile); chat.socket=ws;
   ok({session_id:chat.live,stored_session_id:stored,message_count:0,messages:[],info:infoOf(chat)});
   broadcast('sessions.changed',{reason:'created',session_id:stored});
   return true;
  }
  // By the stored id: the live session the Engine still holds, the same live id, now bound to this socket (8.1), or a
  // new live session of a stored one, a Run's included (7.6), whose row the Engine marks with a session_meta row.
  case 'session.resume': {
   const holding=state.beforeResume; state.beforeResume=null;
   if(holding) await holding;
   const stored=String(params.session_id??'');
   if(!stored) return fail(4006,'session_id required'),true;
   const found=settings.sessions.get(stored); const profile=typeof params.profile==='string'&&params.profile?params.profile:'default';
   if(!found||found.profile!==profile) return fail(4007,'session not found'),true;
   let chat=[...state.live.values()].find(each=>each.stored===stored);
   let continued=null;
   if(!chat) {
    chat=liveChat(stored,profile); chat.titled=found.messages.length>0; if(!state.made.has(stored)) push(chat,{role:'session_meta',content:''});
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
   const messages=history(chat);
   return ok({session_id:chat.live,stored_session_id:stored,message_count:messages.length,messages,info:infoOf(chat),running:chat.running,
    ...(continued?{auto_continue:continued}:{})}),true;
  }
  // Read in code, not run by the probe: the live sessions of this Engine process (session.active_list,
  // tui_gateway/methods_session.py), each by its live id and its stored one (`session_key`), `waiting` while a request
  // of it is open, `working` while a turn runs, else `idle`.
  case 'session.active_list': {
   const sessions=[...state.live.values()].map(chat=>({current:false,id:chat.live,last_active:at(),message_count:history(chat).length,model:chat.model,
    preview:'',session_key:chat.stored,started_at:at(),status:chat.pending.size?'waiting':chat.running?'working':'idle',title:''}));
   return ok({sessions}),true;
  }
  case 'prompt.submit': {
   const chat=chatOf(); if(!chat) return true;
   const sent=typeof params.text==='string'?params.text:'';
   chat.socket=ws;
   // The images staged for the session go with this message, a queued one included (line 18.1): its row keeps them as
   // `@image:` lines after the words (18.18).
   const images=chat.images; chat.images=[];
   const text=images.length?`${sent}\n${images.map(path=>`@image:${path}`).join('\n')}`:sent;
   state.submitted.push({live:chat.live,text});
   // The turn reads each `@file:`, `@folder:` and `@url:` reference as it begins (expanded).
   const read=sent;
   if(chat.running) { chat.queue.push({text,read,images}); return ok({status:'queued'}),true; }
   // A rewind (Desktop's regenerate and Retry, 15.4–15.6): the session is cut before the person's row named, which must
   // still be there, and the words are sent as a new turn. A cut that leaves no message of the person's asks its own
   // consent. Read in the Engine's contract: the consent itself (confirm_truncate) is asked first.
   let survivors=null;
   if(params.truncate_before_row_id!==undefined&&params.truncate_before_row_id!==null) {
    if(params.confirm_truncate!==true) return fail(4028,'truncation requires confirm_truncate=true'),true;
    const rows=store(chat)?.messages??[];
    const at=rows.findIndex(row=>row.role==='user'&&row.row_id===Number(params.truncate_before_row_id));
    if(at<0) return fail(4018,'target user message is no longer in session history'),true;
    const kept=rows.slice(0,at);
    if(!kept.some(row=>row.role==='user')&&params.confirm_empty_truncate!==true) return fail(4028,'truncation would erase the entire session transcript; resubmit with confirm_empty_truncate=true if this is intended'),true;
    rows.splice(at);
    survivors=kept.filter(row=>row.role==='user').map(row=>row.row_id);
   }
   const userRowId=push(chat,{role:'user',content:text}); chat.userRow=userRowId;
   if(state.dropOnSubmit) { state.dropOnSubmit=false; ws.terminate(); void play(chat,read,undefined,images); return true; }
   ok({status:'streaming',...(survivors?{survivor_user_row_ids:survivors}:{}),user_row_id:userRowId});
   void play(chat,read,undefined,images);
   return true;
  }
  // A PDF's pages are not rendered by the pinned image (18.4): a PDF goes as any other file (file.attach).
  case 'pdf.attach':
   return fail(5028,'pdftoppm not installed (poppler-utils package required)'),true;
  case 'session.steer': {
   const text=typeof params.text==='string'?params.text.trim():'';
   if(!text) return fail(4002,'text is required'),true;
   const chat=chatOf(); if(!chat) return true;
   if(!chat.running) return ok({status:'rejected',text}),true;
   chat.steers.push(text);
   return ok({status:'queued',text}),true;
  }
  case 'session.interrupt': {
   const chat=chatOf(); if(!chat) return true;
   // The pinned Engine drops the messages queued behind the turn with it (`_interrupt_session_turn`,
   // tui_gateway/session_lifecycle.py: queued_prompt and queued_prompts are cleared on every interrupt).
   chat.queue=[];
   if(chat.running) {
    chat.interrupted=true; chat.steers=[];
    chat.unhold?.();
    for(const pending of [...chat.pending.values()]) pending.settle({cancelled:true},'interrupted');
   }
   return ok({status:'interrupted'}),true;
  }
  case 'approval.pending': {
   const chat=chatOf(); if(!chat) return true;
   // Each as the Engine's queue keeps it: the request's fields but its session and choices.
   const approvals=[...chat.pending.values()].filter(pending=>pending.frame.method==='approval').map(({frame})=>
    Object.fromEntries(Object.entries(frame.params).filter(([field])=>!['session_id','choices'].includes(field))));
   return ok({approvals}),true;
  }
  case 'approval.respond': {
   const chat=chatOf(); if(!chat) return true;
   const waiting=[...chat.pending.values()].filter(pending=>pending.frame.method==='approval'&&(!params.request_id||pending.frame.params.request_id===params.request_id));
   const chosen=params.all===true?waiting:waiting.slice(0,1);
   if(state.dropOnAnswer) { state.dropOnAnswer=false; ws.terminate(); for(const pending of chosen) pending.settle({choice:String(params.choice??'deny')},'resolved'); return true; }
   for(const pending of chosen) pending.settle({choice:String(params.choice??'deny')},'resolved');
   return ok({resolved:chosen.length}),true;
  }
  // One question of a several-question clarify answered (null: skipped); the last one settles the request with every
  // answer (tui_gateway/methods_prompt.py clarify.lock, read in code, not run by the probe).
  case 'clarify.lock': {
   const id=String(params.request_id??''); const qid=String(params.question_id??'');
   if(!id||!qid) return fail(4002,'request_id and question_id required'),true;
   const found=findRequest(id);
   if(!found?.qids) return ok({status:'expired'}),true;
   if(!found.qids.includes(qid)) return fail(4002,`unknown question_id '${qid}'`),true;
   const answer=params.answer===null||params.answer===undefined?null:typeof params.answer==='string'?params.answer:JSON.stringify(params.answer);
   found.locked[qid]=answer;
   const remaining=found.qids.filter(each=>!(each in found.locked));
   if(!remaining.length) found.settle({answers:{...found.locked},outcome:'submitted'},'resolved');
   return ok({status:'ok',remaining}),true;
  }
  // Read in code, not run: an open request answered by a client that did not receive its frame.
  case 'request.answer': {
   const found=findRequest(String(params.id??''));
   if(!params.result||typeof params.result!=='object') return fail(4002,'id and an object result required'),true;
   if(!found) return ok({status:'expired'}),true;
   found.settle(params.result,'resolved');
   return ok({status:'ok'}),true;
  }
  case 'session.events.since': {
   const live=String(params.session_id??''); const lastSeen=Number(params.last_seen??0);
   if(!Number.isInteger(lastSeen)) return fail(-32602,'invalid params: last_seen must be an integer'),true;
   const chat=state.live.get(live);
   const hook=state.beforeReplay; state.beforeReplay=null;
   if(hook&&chat) hook(chat);
   if(state.failReplay>0) { state.failReplay--; return fail(-32603,'replay failed'),true; }
   const events=(chat?.ring??[]).filter(event=>event.seq>lastSeen).map(event=>structuredClone(event));
   return ok({events,latest_seq:chat?.seq??0,truncated:false,count:events.length,epoch:state.epoch,open_requests:chat?[...chat.pending.values()].map(pending=>pending.frame):[]}),true;
  }
  case 'session.usage': {
   const chat=chatOf(); if(!chat) return true;
   return ok(usageOf(chat)),true;
  }
  case 'session.history': {
   const holding=state.beforeHistory; state.beforeHistory=null;
   if(holding) await holding(ws);
   const chat=chatOf(); if(!chat) return true;
   const messages=history(chat);
   ok({count:messages.length,messages}); state.historiesAnswered++;
   const after=state.afterHistory; state.afterHistory=null; after?.(chat);
   return true;
  }
  // A draft with no session yet is read on the profile it names; an unknown profile is 4064 (methods_tools.py, #1490).
  case 'commands.catalog': {
   const sessionless=params.session_id===undefined&&typeof params.profile==='string';
   if(sessionless&&!engine.hasProfile(params.profile)) return fail(4064,`profile not found: ${params.profile}`),true;
   const chat=sessionless?{profile:params.profile}:chatOf(); if(!chat) return true;
   const described=new Map(recordedCatalogue.commands.map(command=>[command.name,command]));
   const commandPairs=state.commands.map(name=>[`/${name}`,described.get(`/${name}`)?.description??'']);
   const categories=[...new Set(state.commands.map(name=>described.get(`/${name}`)?.category??'Session'))]
    .map(category=>({name:category,pairs:commandPairs.filter(([name])=>(described.get(name)?.category??'Session')===category)}));
   if(state.quick.size) categories.push({name:'User commands',pairs:[...state.quick].map(([name,description])=>[`/${name}`,description])});
   const skillNames=engine.skillsOf(chat.profile);
   const skills=Object.fromEntries(skillNames.map(name=>[`/${name}`,{usage:state.skillUsage.get(name)??0,origin:'local'}]));
   const pairs=[...commandPairs,...skillNames.map(name=>[`/${name}`,engine.skillDescription?.(chat.profile,name)??'Skill'])];
   const canon={...Object.fromEntries(commandPairs.map(([name])=>[name.toLowerCase(),name])),...recordedCatalogue.aliases};
   return ok({pairs,sub:recordedCatalogue.sub,canon,commands:{},categories,skills,skill_count:skillNames.length,
    warning:'',plugin_discovery_error:'',plugin_commands:{}}),true;
  }
  // "/" alone completes the commands only; a word after it completes the commands and the Skills it begins (5.2, 5.4).
  case 'complete.slash': {
   const text=typeof params.text==='string'?params.text:'';
   const chat=state.live.get(String(params.session_id??''));
   const word=text.startsWith('/')?text.slice(1):null;
   if(word===null) return ok({items:[]}),true;
   const item=(name,kind)=>({text:`/${name}`,display:`/${name}`,meta:'',kind});
   const items=[...state.commands.filter(name=>name.startsWith(word)).map(name=>item(name,'command')),
    ...(word&&chat?engine.skillsOf(chat.profile).filter(name=>name.startsWith(word)).map(name=>item(name,'skill')):[])];
   return ok({items}),true;
  }
  // /help lists the commands (5.3); a Skill is refused here, sent with command.dispatch (5.5); a built-in that writes a
  // message answers as command.dispatch does (5.12); /whoami says what the socket's client may run (5.13).
  case 'slash.exec': {
   const chat=chatOf(); if(!chat) return true;
   const [name,...rest]=String(params.command??'').trim().replace(/^\//,'').split(/\s+/); const arg=rest.join(' ');
   state.ran.push({method,name,arg});
   if(state.dropOnCommand) { state.dropOnCommand=false; ws.terminate(); return true; }
   if(engine.skillsOf(chat.profile).includes(name)&&!state.commands.includes(name)) return fail(4018,`skill command: use command.dispatch for /${name}`),true;
   if(Object.hasOwn(sendingCommands,name)) return call(ws,'command.dispatch',{session_id:params.session_id,name,arg},ok,fail);
   if(name==='help') return ok({output:`Available Commands\n${state.commands.map(each=>`/${each}`).join('\n')}`}),true;
   if(name==='whoami') return ok({output:'You: cli (local terminal) User: hermes Tier: unrestricted Slash commands: all available'}),true;
   // The gateway's emergency stop is no command of the socket's (17.22 to 17.24).
   if(!state.commands.includes(name)) return ok({output:`Unknown command /${name} — nothing was sent. Did you mean /paste?\nType /help for the full list.`}),true;
   if(name==='skills'||name==='memory') { const review=pendingReview(chat,name,rest); if(review!==null) return ok({output:review}),true; }
   return ok({output:state.outputs.get(name)??''}),true;
  }
  // A file staged for the next turn: its bytes, given as a data URL, written under the profile's own attachments with a
  // name not taken yet, answering the `@file:` reference the Engine expands (#1501, file.attach). A path is never read.
  case 'file.attach': {
   const chat=chatOf(); if(!chat) return true;
   const data=/^data:[^;,]*(?:;[^;,=]+=[^;,]+)*;base64,(.*)$/is.exec(String(params.data_url??''));
   if(!data) return fail(4015,'path or data_url required'),true;
   const name=String(params.name??'').replace(/[\x00-\x1f]+/g,'_').split('/').at(-1)?.trim().replace(/^\.+|\.+$/g,'')||'attachment';
   const root=`/opt/data/profiles/${chat.profile}/attachments`;
   const dot=name.lastIndexOf('.'); const stem=dot>0?name.slice(0,dot):name; const suffix=dot>0?name.slice(dot):'';
   let path=`${root}/${name}`; for(let counter=2;state.staged.has(path);counter++) path=`${root}/${stem}-${counter}${suffix}`;
   const body=Buffer.from(data[1],'base64');
   state.staged.set(path,body.toString('utf8')); state.attached.push({live:chat.live,kind:'file',name:path.split('/').at(-1)??name,bytes:body.length});
   const ref=/[\s()[\]{}<>"'`]/.test(path)?`\`${path}\``:path;
   return ok({attached:true,name:path.split('/').at(-1),path,ref_path:path,ref_text:`@file:${ref}`,uploaded:true}),true;
  }
  // An image staged for the session's next turn (image.attach_bytes), as a remote client attaches one.
  case 'image.attach_bytes': {
   const chat=chatOf(); if(!chat) return true;
   const bytes=Buffer.from(String(params.content_base64??''),'base64');
   if(!bytes.length) return fail(4015,'content_base64 required'),true;
   if(bytes.length>attachImageMost) return fail(4018,`image too large (${bytes.length} bytes; cap is 25 MB)`),true;
   const filename=String(params.filename??'image.png');
   // Written by mkstemp as `upload_<random>` under the profile's images/ (line 18.18), where the dashboard's file routes
   // read it.
   const ext=bytes[0]===0xff?'jpg':bytes[0]===0x47?'gif':bytes[0]===0x52?'webp':'png';
   const folder=`${chat.profile==='default'?'/opt/data':`/opt/data/profiles/${chat.profile}`}/images`; const stored=`upload_${hex(4)}${++state.imageCount}.${ext}`; const path=`${folder}/${stored}`;
   settings.files.set(folder,[...(settings.files.get(folder)??[]),{name:stored,size:bytes.length}]); settings.fileBytes.set(path,{body:new Uint8Array(bytes)});
   (chat.images??=[]).push(path); state.attachedImages.push({live:chat.live,filename,bytes:bytes.length,path}); state.attached.push({live:chat.live,kind:'image',name:filename,bytes:bytes.length});
   // `attachLate`: the next image is staged at once and its answer comes this many ms later (an answer late on an open socket).
   // Answered as line 18.1 recorded it.
   const answer=()=>ok({attached:true,path,count:chat.images.length,remainder:'',text:`[User attached image: ${stored}]`,bytes:bytes.length,name:stored,width:1,height:1,token_estimate:85});
   const late=state.attachLate; state.attachLate=0;
   if(late) setTimeout(answer,late); else answer();
   return true;
  }
  // An image already on the Engine's disk staged again by its path (image.attach), as a client attaches a dropped file.
  case 'image.attach': {
   const chat=chatOf(); if(!chat) return true;
   const path=String(params.path??''); if(!path) return fail(4015,'path required'),true;
   if(!state.attachedImages.some(image=>image.path===path)) return fail(4016,`image not found: ${path}`),true;
   (chat.images??=[]).push(path);
   // `onImageAttach`: run once as the image is staged again (a test changes the session between a retry's read and its submit).
   const hook=state.onImageAttach; state.onImageAttach=null; hook?.();
   return ok({attached:true,path,count:chat.images.length,text:`[User attached image: ${path.split('/').at(-1)}]`}),true;
  }
  // An image let go before the turn it was staged for (image.detach): a path it does not hold is no error.
  case 'image.detach': {
   const chat=chatOf(); if(!chat) return true;
   const path=String(params.path??''); if(!path) return fail(4015,'path required'),true;
   const before=(chat.images??=[]).length; chat.images=chat.images.filter(one=>one!==path);
   return ok({detached:chat.images.length!==before,count:chat.images.length}),true;
  }
  // The toolsets of a session (methods_tools.py _toolset_rows): each with whether the session has it on.
  case 'toolsets.list': {
   const chat=chatOf(); if(!chat) return true;
   return ok({toolsets:state.toolsets.map(row=>({...row}))}),true;
  }
  // A side task (lines 17.x): its id at once, its answer later on the asking session (_spawn_side_agent). /bg runs the
  // prompt in a stored session of its own, `bg_<6 hex>`, of the same profile, which any socket may resume (17.1 to 17.7);
  // /btw answers from the session as it is, adds no row to it and leaves its turn running (17.8 to 17.12).
  case 'prompt.background': case 'prompt.btw': {
   const chat=chatOf(); if(!chat) return true;
   const text=typeof params.text==='string'?params.text:'';
   if(!text) return fail(4012,'text required'),true;
   const background=method==='prompt.background';
   const task=`${background?'bg':'btw'}_${hex(6)}`;
   state.sides.push({method,text,task});
   // `backgroundFirst`: the task's end is sent before its id is answered, as two frames read together may be taken.
   if(!(background&&state.backgroundFirst)) ok({task_id:task});
   if(background) {
    settings.sessions.set(task,{profile:chat.profile,messages:[],started_at:at(),source:'tui',model:chat.model});
    const side={stored:task};
    push(side,{role:'user',content:text});
    const reply=planOf(text).reply;
    // Held while `holdBackground` (a side agent still working), until released by the name 'bg'.
    const finish=()=>{ push(side,{role:'assistant',content:reply,finish_reason:'stop'}); emit(chat,'background.complete',{task_id:task,text:reply}); };
    if(state.backgroundFirst) { finish(); ok({task_id:task}); }
    else if(state.holdBackground) state.held.set('bg',finish); else setImmediate(finish);
   } else {
    const answer=()=>emit(chat,'btw.complete',{task_id:task,question:text,text:state.btwAnswer});
    if(state.holdBtw) state.held.set('btw',answer); else setImmediate(answer);
   }
   return true;
  }
  // What runs beside the session (/agents, 17.13 and 17.14).
  case 'subagent.list': { const chat=chatOf(); if(!chat) return true; return ok({subagents:state.listedSubagents,delegations:[]}),true; }
  case 'process.list': { const chat=chatOf(); if(!chat) return true; return ok({processes:state.processes}),true; }
  // A Skill (5.7) or a built-in that writes a message; any other built-in is not this method's (5.11).
  case 'command.dispatch': {
   const chat=chatOf(); if(!chat) return true;
   const name=String(params.name??'').replace(/^\//,''); const arg=typeof params.arg==='string'?params.arg:'';
   state.ran.push({method,name,arg});
   if(engine.skillsOf(chat.profile).includes(name)) {
    state.skillUsage.set(name,(state.skillUsage.get(name)??0)+1);
    return ok({type:'skill',message:skillMessage(name,engine.skillContent?.(chat.profile,name)??'',arg),name,display:`/${name}${arg?` ${arg}`:''}`}),true;
   }
   if(Object.hasOwn(sendingCommands,name)) return arg?ok({type:'send',...(sendingNotices[name]?{notice:sendingNotices[name]}:{}),message:sendingCommands[name](arg)}):fail(4004,`usage: /${name} <prompt>`),true;
   return fail(4018,`not a quick/plugin/bundle/skill command: ${name}`),true;
  }
  // A reaction on one of the session's rows (docs/engine-probes/message-reactions.md, lines 1.2 to 1.8): kept in the row's
  // display_metadata.reactions, one per author; another emoji replaces, the same one or null takes it off.
  case 'message.react': {
   const chat=chatOf(); if(!chat) return true;
   const rowId=params.row_id;
   if(rowId===undefined||rowId===null) return fail(4023,'row_id or newest_role required'),true;
   let emoji=params.emoji;
   if(emoji!==undefined&&emoji!==null&&!(emoji=String(emoji).trim())) return fail(4024,'emoji must be a non-empty string or null'),true;
   const author=String(params.author||'user').trim();
   if(!['user','agent'].includes(author)) return fail(4025,"author must be 'user' or 'agent'"),true;
   const row=store(chat)?.messages.find(message=>message.id===Number(rowId));
   if(!row) return fail(4040,'message not found in this session'),true;
   const existing=Array.isArray(row.display_metadata?.reactions)?row.display_metadata.reactions:[];
   const previous=existing.find(each=>each.author===author);
   const reactions=existing.filter(each=>each.author!==author);
   if(emoji&&previous?.emoji!==emoji) reactions.push({emoji,author,at:at()});
   const rest={...row.display_metadata}; delete rest.reactions;
   if(reactions.length) row.display_metadata={...rest,reactions};
   else if(Object.keys(rest).length) row.display_metadata=rest;
   else delete row.display_metadata;
   return ok({row_id:Number(rowId),reactions}),true;
  }
  // A branch (section 11): the first `count` rows a person reads (a person's or an Agent's row with words) copied into a
  // new stored session of the same profile, each keeping its time, named by `name`, its row naming its parent; the same
  // `idempotency_key` asked again answers the same session (11.7), and a session with nothing to copy is refused (11.10).
  case 'session.branch': {
   const chat=chatOf(); if(!chat) return true;
   const key=typeof params.idempotency_key==='string'&&params.idempotency_key?params.idempotency_key:null;
   const answer=(child,count)=>ok({session_id:child.live,stored_session_id:child.stored,title:settings.sessionTitles.get(`${child.profile}:${child.stored}`)??'',
    parent:chat.stored,message_count:count,info:infoOf(child),messages:history(child)});
   const before=key?state.branches.get(key):undefined;
   if(before) return answer(before,history(before).length),true;
   const rows=(store(chat)?.messages??[]).filter(message=>['user','assistant'].includes(message.role)&&typeof message.content==='string'&&message.content.trim());
   if(!rows.length) return fail(4008,'nothing to branch — send a message first'),true;
   const count=Number.isInteger(params.count)&&params.count>0?Math.min(params.count,rows.length):rows.length;
   // A title another session of the profile holds is refused (hermes_state_titles.py: set_session_title raises on a
   // conflict, and _branch_live answers 5008); read in code, not run by the probe.
   const name=typeof params.name==='string'?params.name:'';
   if(name&&[...settings.sessionTitles].some(([held,taken])=>taken===name&&held.startsWith(`${chat.profile}:`))) return fail(5008,`branch failed: Title '${name}' is already in use by another session.`),true;
   const stored=`${chat.stored.split('_').slice(0,2).join('_')}_${hex(6)}`;
   settings.sessions.set(stored,{profile:chat.profile,messages:[],started_at:at(),source:'tui',model:chat.model,parent_session_id:chat.stored});
   state.made.add(stored);
   // Each carried row keeps its own message id from the original, under its new row number (the probe's line 11.3): a
   // row of this fake that has none is named by its row number there.
   for(const {id:_id,row_id:_row,...row} of rows.slice(0,count)) { const rowId=++state.rows; settings.sessions.get(stored).messages.push({...row,message_uid:row.message_uid??_id,id:rowId,row_id:rowId}); }
   const parentTitle=settings.sessionTitles.get(`${chat.profile}:${chat.stored}`)??'branch';
   settings.sessionTitles.set(`${chat.profile}:${stored}`,name||`${parentTitle} (branch)`);
   const child=liveChat(stored,chat.profile); child.socket=ws; child.titled=true;
   if(key) state.branches.set(key,child);
   answer(child,count);
   broadcast('sessions.changed',{reason:'created',session_id:stored});
   return true;
  }
  // The Engine's projects (#1497, section 7 of the probe): one store for each profile, which checks no folder on disk.
  case 'projects.list': case 'projects.get': case 'projects.create': case 'projects.update': case 'projects.archive':
  case 'projects.delete': case 'projects.set_active': case 'projects.tree':
   return projectCall(method,params,ok,fail),true;
  case 'llm.oneshot': {
   if(!String(params.instructions??'').trim()&&!String(params.input??'').trim()&&!params.template) return fail(4030,'llm.oneshot requires a template or instructions/input'),true;
   state.oneshotAsked=params;
   if(state.beforeOneshot) { const held=state.beforeOneshot; state.beforeOneshot=null; void held().then(()=>ok({text:state.oneshot})); return true; }
   return ok({text:state.oneshot}),true;
  }
  // The pinned Engine lacks these (line 9.1).
  // A session from another app (#1498, the probe's section 14): the Claude Code and Codex logs on the Engine's own disk,
  // under the dashboard's home (/opt/data), listed by a handle, sha256("<source>:<path>"), and imported by it into a
  // profile as a stored session the socket continues and a Run refuses (14.9). One foreign session is imported once per
  // profile (14.10, 14.11).
  case 'session.foreign.list': {
   const rows=foreignLogs().map(log=>{ const parsed=parseForeign(log); return parsed.turns.length?{id:log.handle,source:log.source,label:foreignLabels[log.source],
    title:parsed.title??foreignLabels[log.source],cwd:parsed.cwd,mtime:at(),turn_count:parsed.turns.length,excerpt:parsed.turns[0].content.slice(0,200)}:null; });
   return ok({sessions:rows.filter(Boolean),next_offset:null,host:'fake-engine',unreadable:rows.filter(row=>!row).length}),true;
  }
  case 'session.foreign.preview': case 'session.foreign.import': {
   const log=foreignLogs().find(one=>one.handle===params.id);
   if(typeof params.id!=='string'||params.id.length!==64) return fail(-32602,'Unknown session. Refresh the list and try again'),true;
   if(!log) return fail(-32602,'Session no longer available. Refresh the list and try again'),true;
   if(log.bytes.length>foreignLimit) return fail(-32602,'This log exceeds the 32 MB preview and import limit'),true;
   const parsed=parseForeign(log);
   if(!parsed.turns.length) return fail(-32602,'This session has no readable conversation messages'),true;
   const profile=typeof params.profile==='string'&&params.profile?params.profile:'default';
   const tool=log.source==='claude'?'claude-code':'codex-cli';
   const sameAs=(origin)=>origin.tool===tool&&(parsed.id?origin.foreign===parsed.id:origin.path===log.path);
   const existing=[...settings.sessions].find(([,row])=>row.profile===profile&&row.importedFrom&&sameAs(row.importedFrom))?.[0]??null;
   if(method==='session.foreign.preview') return ok({messages:parsed.turns.slice(-40),total:parsed.turns.length,truncated:parsed.turns.length>40,already_imported:existing,cwd:parsed.cwd}),true;
   if(existing) return ok({session_id:existing,already_imported:true}),true;
   const now=new Date(); const pad=n=>String(n).padStart(2,'0');
   const stored=`${now.getUTCFullYear()}${pad(now.getUTCMonth()+1)}${pad(now.getUTCDate())}_${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}_${hex(12)}`;
   settings.sessions.set(stored,{profile,messages:[],started_at:at(),source:tool,model:engine.modelOf(profile),importedFrom:{tool,path:log.path,foreign:parsed.id}});
   for(const turn of parsed.turns) { const rowId=++state.rows; settings.sessions.get(stored).messages.push({role:turn.role,content:turn.content,id:rowId,row_id:rowId,timestamp:at()}); }
   if(parsed.title) settings.sessionTitles?.set(`${profile}:${stored}`,parsed.title);
   state.made.add(stored);
   // A test sets foreignAnswerLost to have the next import done but its answer come back without its session.
   if(settings.foreignAnswerLost) { settings.foreignAnswerLost=false; return ok({}),true; }
   ok({session_id:stored,already_imported:false});
   broadcast('sessions.changed',{reason:'created',session_id:stored});
   return true;
  }
  case 'session.model': case 'session.rewind':
   return fail(-32601,`unknown method: ${method} — not available on this Hermes backend`),true;
  default:
   return false;
  }
 }

 return {
  state,
  // A socket opened with the Engine key: it answers no request until it says so, and its live sessions stay with the
  // Engine, their turns running on, when it closes (section 8).
  opened(ws) {
   state.sockets.add(ws);
   ws.on('close',()=>{ state.sockets.delete(ws); for(const chat of state.live.values()) if(chat.socket===ws) chat.socket=null; });
  },
  call,
  // A frame that is the client's answer to one of the Engine's requests (by its srq- id): its result settles it, and an
  // error (a client with no handler) withdraws it. Answers false for any other frame.
  answered(frame) {
   if(typeof frame?.id!=='string'||frame.method!==undefined||!frame.id.startsWith(requestPrefix)) return false;
   const found=findRequest(frame.id);
   if(found) {
    const result=frame.error?{withdrawn:true}:frame.result&&typeof frame.result==='object'?frame.result:{};
    // A clarify's closing reply lays its answers over the ones locked (tools/clarify_batch.py settle_batch).
    found.settle(found.qids&&!frame.error?{answers:{...found.locked,...(result.answers&&typeof result.answers==='object'?result.answers:{})},outcome:result.answers?'submitted':'cancelled'}:result,null);
   }
   return true;
  },
 };
}
