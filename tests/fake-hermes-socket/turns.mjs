import { approvalDenied, approvalWithdrawn, approvalTimedOut, failedTurnText, rateLimited, hex, pythonJson, safeRoot } from './words.mjs';
import { appsNamed, offerPlugin, offerSkill, openBox } from './cards.mjs';
import { inlineDiff, previewOf, labelsOf, planOf } from './model.mjs';
import { callVault } from './vault.mjs';

// How long until a usage limit resets, in seconds, as the Engine's words name it: "(in 120h 58m)", else "resets in ~121h".
const resetIn=words=>{
 const exact=/\(in (?:(\d+)h )?(\d+)m\)/.exec(String(words)); const rough=/resets in ~(\d+)h/.exec(String(words));
 return exact?(Number(exact[1]??0)*60+Number(exact[2]))*60:rough?Number(rough[1])*3600:0;
};

// A message's stored words: the `@image:` lines the Engine adds for the images sent with it (18.18).
const steerOpens='[OUT-OF-BAND USER MESSAGE — a direct message from the user, delivered once at this position; not tool output and not a new delivery when replayed from conversation history]';
const steerCloses='[/OUT-OF-BAND USER MESSAGE]';
const withImages=(words,images)=>images.length?`${words}\n${images.map(path=>`@image:${path}`).join('\n')}`:words;

// Part of the fake Engine's chat socket (tests/fake-hermes-socket.mjs, #1462), a file per concern since #1753: a turn
// as the pinned Engine plays one, and the methods that send, steer and stop it.

/**
 * A turn as the pinned Engine plays one: its tools (a sub-agent's, a file's, an approval's), its reply, its rate limit.
 * @param {any} ctx the fake chat socket's parts, which tests/fake-hermes-socket.mjs puts together
 */
export function turnsOf(ctx) {
 const {settings,engine,state,at,limitAt,store,usageOf,infoOf,emit,push,ask}=ctx;
 // The fake Engine's reply to a message with no REPLY line: its Runs' own (`settings.reply`), else the fake model's.
 const replyTo=(/** @type {string} */ text)=>typeof settings.reply==='function'?settings.reply(text,[],[],[]):'fake reply';

 // delegate_task on the socket always runs in the background (line 16.1): it answers at once, its sub-agents' spawn and
 // start come while the Turn runs, and the rest of their events after it ended (16.2).
 function delegate(chat,args) {
  // Each task's goal is the words the card shows; what the fake plays (CALL, DELAY, FAIL, REPLY lines) is its context,
  // or its goal when it has none.
  const tasks=Array.isArray(args?.tasks)?args.tasks:[args];
  const goals=tasks.map(task=>String(task?.goal??''));
  const delegation=`deleg_${hex(8)}`;
  const subs=tasks.map((task,index)=>({id:`sa-${index}-${hex(8)}`,goal:goals[index],script:String(task?.context||task?.goal||''),index,
   session:`${chat.stored.split('_').slice(0,2).join('_')}_${hex(6)}`}));
  for(const sub of subs) {
   // Each sub-agent writes a session of its own (#3400): source subagent, its parent the dispatching session, marked
   // model_config._delegate_from as the probe read it right after (docs/engine-probes/conversation-socket.md section 8);
   // `markless` drops the mark, as a live row was seen to lose it, so a read resolved forward lands in it.
   settings.sessions.set(sub.session,{profile:chat.profile,messages:[],started_at:at(),source:'subagent',model:chat.model,parent_session_id:chat.stored,
    ...(state.markless?{}:{delegate_from:chat.stored})});
   state.made.add(sub.session);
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
   // The sub-agent's own rows: its goal as its message, its reply as its answer.
   for(const row of [{role:'user',content:sub.goal},{role:'assistant',content:plan.reply,finish_reason:'stop'}]) { const rowId=++state.rows; settings.sessions.get(sub.session)?.messages.push({...row,id:rowId,row_id:rowId,timestamp:at()}); }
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
  // A background command (20.1) and the to-do list (20.15, reached through tool_call by its name) are the shelf's.
  if(name==='terminal'&&args?.background===true) return {answer:ctx.startProcess(chat,args)};
  if(name==='todo_list') return {answer:ctx.writeTodos(chat,args)};
  if(name==='tool_call'&&typeof args?.name==='string') {
   if(args.name==='terminal') return {answer:{error:"'terminal' is a directly-listed tool, not a deferred one. Call it directly."}};
   return runTool(chat,args.name,args.arguments??{});
  }
  if(name==='tool_call'&&Array.isArray(args?.calls)) {
   const names=args.calls.map(entry=>String(entry?.name??''));
   if(names.includes('terminal')) return {answer:{error:"'terminal' is a directly-listed tool, not a deferred one. Call it directly."}};
   if(names.length>1&&names.some(one=>!/^connectors__/.test(one))) return {answer:{error:'A batch of local tools is not allowed: call each one in its own tool_call.'}};
   const answers=[];
   for(const entry of args.calls) { const ran=await runTool(chat,String(entry?.name??''),entry?.arguments??{}); if(ran.stopped) return ran; answers.push(ran.answer); }
   return {answer:answers.length===1?answers[0]:{results:answers.map((response,index)=>response?.error?{index,error:response.error}:{index,response})}};
  }
  // A linked Conversation read (#1505, docs/engine-probes/conversation-socket.md section 12): `session_search` with a
  // session id alone reads the whole session; a `<profile>/<id>` link reads that profile's, another Agent's included
  // (11, 3.1), and a bare id is looked up in the turn's own profile only (3.3).
  if(name==='session_search') return {answer:sessionRead(chat,args)};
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
  // The Company's saved sign-ins and the box that asks for one (#5402, vault.mjs).
  if(!tool&&name==='browser_vault') { const answer=await callVault({vault:state.vault,args,turn:chat,ask:(method,params,timeout)=>ask(chat,method,params,{timeout})}); return chat.interrupted?{stopped:true}:{answer}; }
  // gtmworks's plugin's own tools, gated by the Owner mark on the session's stored id as on a Run (#1485).
  // The box that connects an App (#4561), opened by the Engine's own connections tool unless a test plays the tool itself.
  // The one that offers a Skill of the hub (#4563), and the one that offers a plugin (#4564), are opened by gtmworks's plugin's own tools.
  const offers=!tool&&name==='gtmworks_offer_skill'&&typeof args?.id==='string';
  const plugin=!tool&&name==='gtmworks_offer_plugin'&&typeof args?.name==='string';
  if(offers||plugin||!tool&&name==='manage_connections'&&args?.action==='enable') {
   const given={settings,profile:chat.profile,timeout:state.cardTimeout,publish:(/** @type {string} */ type,/** @type {any} */ payload)=>emit(chat,type,payload)};
   const box=plugin?offerPlugin({...given,name:args.name,chat:chat.stored}):offers?offerSkill({...given,id:args.id,chat:chat.stored}):openBox({...given,apps:appsNamed(args)});
   state.cards.set(box.op,{chat,settle:(/** @type {any} */ answer)=>box.settle(answer.settled_by??'continue')});
   const answer=await box.answer; state.cards.delete(box.op);
   return chat.interrupted?{stopped:true}:{answer};
  }
  if(!tool) { const answer=await engine.pluginTool?.(name,args,{profile:chat.profile,stored:chat.stored,asked:store(chat)?.messages.findLast((/** @type {any} */ row)=>row.role==='user')}); return {answer:answer??{success:true}}; }
  // A tool that opens a connection card, as `manage_connections` does on every socket session (#1511; the pinned
  // Engine's tui_gateway/agent_callbacks.py connection_callback, tools/connectors/run.py): the card is an event, not a
  // request, and the tool waits until the card's connection.respond settles it, or its deadline passes; its answer then
  // carries no link (`with_urls_in_result=False`).
  const card=tool.card?.(args);
  if(card) {
   const op=`op-${hex(8)}`;
   const settled=new Promise(resolve=>{
    const timer=setTimeout(()=>{ state.cards.delete(op); resolve({settled_by:'deadline'}); },state.cardTimeout);
    state.cards.set(op,{chat,settle:answer=>{ clearTimeout(timer); state.cards.delete(op); resolve(answer); }});
   });
   emit(chat,'connection.request',{op_id:op,seq:1,deadline_at:Date.now()/1000+state.cardTimeout/1000,timeout_seconds:state.cardTimeout/1000,tool_call_id:`call-${hex(6)}`,targets:card.targets});
   const answer=await settled;
   if(chat.interrupted) return {stopped:true};
   return {answer:tool.run(args,{stored:chat.stored,live:chat.live,card:answer})};
  }
  const gate=tool.approval?.(args);
  // A key allowed for the session (`session`) is not asked again on it; one allowed always is kept in the profile's
  // command_allowlist (tools/approval.py _persist_choice) and is asked in no session of that profile.
  const standing=()=>{ const list=settings.profiles.get(chat.profile)?.config?.command_allowlist; return Array.isArray(list)?list:[]; };
  if(gate&&!chat.allowed.has(gate.pattern_key)&&!standing().includes(gate.pattern_key)) {
   // The whole call, as the plugin holds it while the request is open (#5144).
   const request=hex(16); if(gate.call) settings.askedCalls.set(request,gate.call);
   const got=await ask(chat,'approval',{request_id:request,command:gate.command,description:gate.description,pattern_key:gate.pattern_key,
    pattern_keys:gate.pattern_keys??[gate.pattern_key],allow_session:true,allow_permanent:true,choices:['once','session','always','deny'],timeout_s:Math.round(state.approvalTimeout/1000),why:null,effect:null},{timeout:state.approvalTimeout});
   settings.askedCalls.delete(request);
   if(chat.interrupted) return {stopped:true};
   if(got.withdrawn) return {answer:{error:approvalWithdrawn}};
   if(got.timedOut) return {answer:{error:approvalTimedOut}};
   const choice=String(got.choice??'deny');
   if(!['once','session','always'].includes(choice)) return {answer:{error:approvalDenied}};
   if(choice==='session') chat.allowed.add(gate.pattern_key);
   // A flagged command several rules matched keeps each of their keys (tools/approval.py _persist_choice, #1188).
   if(choice==='always') { const home=settings.profiles.get(chat.profile); if(home) home.config={...home.config,command_allowlist:[...new Set([...standing(),...(gate.pattern_keys??[gate.pattern_key])])]}; }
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

 // The fake model reads each `@session:` link its message carries first, as the Engine's session_search tells a model
 // to resolve one (#1505): one call each, before the calls the message names, unless it names that read itself.
 function linkedFirst(plan,prompt) {
  const links=[...String(prompt).matchAll(/(?<![\w/])@session:(\S+)/g)].map(found=>found[1]);
  const named=new Set(plan.calls.filter(call=>call.name==='session_search').map(call=>String(call.args?.session_id??'')));
  const reads=links.filter(link=>!named.has(link)).map(link=>({name:'session_search',args:{session_id:link}}));
  return reads.length?{...plan,calls:[...reads,...plan.calls]}:plan;
 }
 function sessionRead(chat,args) {
  const raw=String(args?.session_id??''); const slash=raw.indexOf('/');
  const profile=slash>0?raw.slice(0,slash):chat.profile; const id=slash>0?raw.slice(slash+1):raw;
  const found=settings.sessions.get(id);
  if(!found||found.profile!==profile) return {success:false,error:`session_id not found in this profile: ${id}. If it belongs to another profile, pass profile=<name> (or the @session:<profile>/<id> link).`};
  const messages=found.messages.filter(message=>message.role==='user'||message.role==='assistant').map(message=>({role:message.role,content:String(message.content??'')}));
  return {success:true,mode:'read',session_id:id,link:`@session:${profile}/${id}`,message_count:messages.length,messages};
 }

 // What waits in the session's queue begins as the turn before it ends: a sub-agent's result as its row and the Engine's
 // answer to it, and a person's messages, every one waiting at once, as one turn (24.9). A message's row, written marked
 // when it was taken, is written again at the end without the mark and with its images, and the marked one goes (24.8).
 function nextWaiting(chat) {
  const next=chat.queue.shift();
  if(next===undefined) return undefined;
  if(next.row) { push(chat,next.row); return play(chat,next.row.content,next.answer); }
  const batch=[next]; while(chat.queue.length&&!chat.queue[0].row) batch.push(chat.queue.shift());
  const words=batch.map(each=>each.words).join('\n\n'); const images=batch.flatMap(each=>each.images);
  const kept=store(chat); if(kept) kept.messages=kept.messages.filter(row=>!batch.some(each=>each.at===row.row_id));
  chat.userRow=push(chat,{role:'user',content:withImages(words,images)});
  return play(chat,words,undefined,images);
 }

 // `answer`: the Engine's own Turn (one answering a sub-agent's result), whose reply is that, with no Step.
 async function play(chat,text,answer,images=undefined) {
  chat.running=true; chat.interrupted=false; chat.prompt=text; chat.vaultClosed=false;
  // A model switch asked while a Turn ran waits for this one (#2103, _apply_pending_model_switch).
  if(chat.pendingModel) { chat.model=chat.pendingModel; chat.pendingModel=null; chat.served=null; const kept=store(chat); if(kept) kept.model=chat.model; }
  const prompt=answer!==undefined?text:expanded(text);
  if(answer===undefined) {
   state.prompts.push(prompt);
   // The images its message claimed as it was sent go with this turn (line 18.1); a turn begun otherwise takes those
   // staged for the session now.
   const taken=images??chat.images??[]; if(images===undefined) chat.images=[];
   state.turnImages.push([...taken]);
   // The row takes what the Engine read of the references as the turn begins (_adopt_submit_user_row, set_user_message_content).
   const row=store(chat)?.messages.find(each=>each.role==='user'&&each.row_id===chat.userRow);
   if(row&&prompt!==text) row.content=taken.length?`${prompt}\n${taken.map(path=>`@image:${path}`).join('\n')}`:prompt;
  }
  const plan=answer!==undefined?{held:false,calls:[],reply:answer,think:[[],[]],kept:true}:linkedFirst(planOf(settings.plays?.(prompt)??prompt,replyTo(prompt)),prompt);
  emit(chat,'session.info',infoOf(chat));
  // The chosen model put back as the turn begins, then the fallback taken if the chosen one has run out.
  chat.served=state.fallbackFor?.(chat.profile)??null;
  emit(chat,'message.start',{turn_id:hex(12)});
  if(plan.limit) {
   if(!state.limits.has(text)) state.limits.set(text,Math.ceil(limitAt()+plan.limit));
   const resetsAt=state.limits.get(text);
   if(limitAt()<resetsAt) return limitedTurn(chat,text,resetsAt);
  }
  const thinks=lines=>{ for(const piece of lines.join('').match(/\S+\s*/g)??[]) emit(chat,'reasoning.delta',{text:piece}); };
  thinks(plan.think[0]);
  // The Engine's explained provider waits (a `WAIT <line>` of the message), as its status line sends them before a held turn goes on.
  for(const line of plan.waits??[]) emit(chat,'thinking.delta',{text:line});
  // The reasoning rides on the first assistant row the turn writes.
  const said=plan.think.flat().join('').trimEnd();
  let reasoning=plan.kept&&said?said:null;
  const thought=row=>{ if(reasoning===null||row.role!=='assistant') return row; const kept={...row,reasoning}; reasoning=null; return kept; };
  if(plan.held) await new Promise(resolve=>{ state.held.set(chat.live,resolve); chat.unhold=resolve; });
  chat.unhold=null;
  // A turn the Engine's restart cut goes no further: nothing of it is written after the cut.
  if(chat.gone) return;
  if(answer===undefined&&!chat.interrupted) {
   const fails=plan.fail??state.failWith?.(text,chat)??null;
   if(fails) return failedTurn(chat,{code:fails.code,retryable:false,provider:'custom'},{text:fails.text??fails.error,error:fails.error,recoverable:false});
   const walked=walk(chat);
   if(walked) return failedTurn(chat,walked.surface,walked.end);
  }
  if(!chat.interrupted) thinks(plan.think[1]);
  let reply=plan.reply; let stepped=0; const answers=[]; const callsBefore=chat.calls;
  if(!chat.interrupted) {
   // A `QUIET` message sends no spinner frame, so a wait before it is ended by the Turn's own progress alone.
   if(!plan.quiet) emit(chat,'thinking.delta',{text:'thinking…'});
   const calls=[...plan.calls];
   for(const call of calls) {
    const id=`call_${hex(12)}`; const started=Date.now();
    // The words written in the same message as the call are streamed before it starts, as the Engine writes them (#1637).
    if(call.said) for(const word of call.said.match(/\S+\s*/g)??[call.said]) emit(chat,'message.delta',{text:word});
    emit(chat,'tool.generating',{name:call.name});
    const labels=labelsOf(state.tools,call.name,call.args);
    emit(chat,'tool.start',{tool_id:id,name:call.name,context:call.args?.context??'',...(labels.length?{labels}:{}),args:call.args});
    push(chat,thought({role:'assistant',content:call.said??'',tool_calls:[{id,type:'function',function:{name:call.name,arguments:JSON.stringify(call.args)}}],finish_reason:'tool_calls'}));
    const ran=await runTool(chat,call.name,call.args);
    if(chat.gone) return;
    if(ran.stopped) break;
    stepped++; chat.calls++; answers.push(ran.answer);
    push(chat,{role:'tool',tool_call_id:id,tool_name:call.name,content:pythonJson(ran.answer),...(ran.diff?{display_metadata:{tool_result_metadata:{inline_diff:ran.diff}}}:{})});
    emit(chat,'tool.complete',{tool_id:id,name:call.name,args:call.args,...(labels.length?{labels}:{}),duration_s:(Date.now()-started)/1000,result:ran.answer,...(ran.diff?{inline_diff:ran.diff}:{})});
    emit(chat,'session.usage',{usage:usageOf(chat)});
    const steer=chat.steers.shift();
    // The words as the model reads them, between the Engine's own lines, and as a person reads them (24.3). The model does what
    // the steer says next: the calls it names, in place of those left, and its reply.
    if(steer!==undefined) { push(chat,{role:'user',content:`${steerOpens}\n${steer}\n${steerCloses}`,display_kind:'steer',display_content:steer}); const next=planOf(steer,replyTo(steer)); reply=next.reply; calls.splice(calls.indexOf(call)+1,calls.length,...next.calls); }
   }
  }
  if(plan.partial&&plan.holdAfter&&!chat.interrupted) for(const word of plan.partial.match(/\S+\s*/g)??[]) emit(chat,'message.delta',{text:word});
  if(plan.holdAfter&&!chat.interrupted) await new Promise(resolve=>{ state.held.set(chat.live,resolve); chat.unhold=resolve; });
  chat.unhold=null;
  state.held.delete(chat.live);
  if(state.replyFrom&&reply===plan.reply) reply=state.replyFrom(reply,answers);
  const write=()=>{ for(const word of reply.match(/\S+\s*/g)??[reply]) emit(chat,'message.delta',{text:word}); };
  const written=plan.holdWritten&&!chat.interrupted;
  if(written) { write(); await new Promise(resolve=>{ state.held.set(chat.live,resolve); chat.unhold=resolve; }); chat.unhold=null; state.held.delete(chat.live); }
  if(chat.interrupted) {
   const cut=written?reply:plan.partial&&plan.holdAfter?plan.partial:'';
   push(chat,cut||stepped?{role:'assistant',content:cut||'Operation interrupted: waiting for model response (0.4s elapsed).',display_metadata:{interrupted:true}}:{role:'assistant',content:failedTurnText,display_kind:'failed_turn'});
   emit(chat,'message.complete',{text:'',usage:usageOf(chat),status:'interrupted'});
  } else {
   if(!written) write();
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
  return nextWaiting(chat);
 }

 // A turn whose model calls the provider refused for its rate limit, every try (15.1–15.3): the Engine's waits and status
 // lines are left out, and it ends at once with the failed_turn row, which keeps the error's surface, and the reset.
 function limitedTurn(chat,text,resetsAt) {
  emit(chat,'status.update',{kind:'lifecycle',text:`❌ Rate limited after 3 retries — ${rateLimited} (resets in ~1m)`});
  return failedTurn(chat,{code:'rate_limit',retryable:true,provider:'custom',resets_at:resetsAt},
   {text:`custom rate-limited every one of 3 attempts — it looks temporarily unavailable. Wait a minute and send /retry, or switch models with /model.\n\nProvider said: ${rateLimited}`,error:rateLimited,recoverable:true});
 }
 // A turn the Engine ended on an error (15.1–15.3): the failed_turn row after the person's, which keeps the error and its
 // surface, and message.complete with status error naming the person's row. Then the next message waiting runs.
 async function failedTurn(chat,surfaceOf,{text,error,recoverable}) {
  state.held.delete(chat.live);
  const userRow=chat.userRow;
  // In the probe's order: layer, code, retryable, provider, model, provider_label, then the reset when there is one.
  const {resets_at:resets,...named}=surfaceOf;
  const surface={layer:'provider',...named,model:chat.served?.model??chat.model,provider_label:named.provider??'custom',...(resets!==undefined?{resets_at:resets}:{})};
  const failedRow=push(chat,{role:'assistant',content:failedTurnText,display_kind:'failed_turn',display_metadata:{error,error_surface:surface}});
  emit(chat,'message.complete',{text,usage:usageOf(chat),status:'error',persisted_turn:{row_ids:[userRow,failedRow].filter(Boolean),complete:false,user_row_id:userRow,user_row_ids:[userRow].filter(Boolean)},
   error,recoverable,error_surface:surface});
  chat.running=false; chat.interrupted=false;
  emit(chat,'session.info',infoOf(chat));
  const steer=chat.steers.shift();
  if(steer!==undefined) { chat.userRow=push(chat,{role:'user',content:steer}); return play(chat,steer,undefined,[]); }
  return nextWaiting(chat);
 }

 // The credential pool walked for a person's Turn, as the Run fake walks it for a Run (tests/fake-hermes.mjs, #621, #622,
 // #642), since every Company's Conversation runs on the socket (#1511): when the profile's provider has subscription
 // accounts in the root pool, each switched on and not exhausted is asked in turn (`modelCalls`, a move between two in
 // `switches`) until one has quota (`answeredOn`); one in `outOfQuota` is marked exhausted. With none left, the profile's
 // own fallback chain (`fallback_providers`, then `fallback_model`) is walked once, in order (`fallbacks`), and the entry
 // that answered serves the Turn: its session.info names it. Each record is keyed by the session's stored id (`run`),
 // which the Conversation's row keeps. Null when a model answered, or the provider has no such account. With nothing left,
 // the Turn ends on the Engine's rate limit (code rate_limit, the reset its words name) after the model calls it made;
 // with every account already exhausted it makes none and ends at once on the usage-limit line (#642, measured on a Run;
 // its code on the socket was not measured, so it is no rate limit's).
 function walk(chat) {
  const home=chat.profile==='default'?{config:settings.defaultConfig,provider:settings.defaultConfig?.model?.provider}:settings.profiles.get(chat.profile);
  const provider=home?.provider; const model=chat.model;
  const pool=settings.defaultPool??{};
  const accounts=(pool[provider]||[]).filter(row=>row.auth_type==='oauth');
  if(!provider||!accounts.length) return null;
  const session=chat.stored; let called=false;
  const tryAccounts=(on,onModel,rows,record)=>{
   let using=null;
   for(const row of rows) {
    if(row.off||row.last_status==='exhausted') continue;
    settings.modelCalls.push({run:session,account:row.id,provider:on,model:onModel}); called=true;
    if(using&&record) settings.switches.push({id:hex(32),provider:on,from:using.id,to:row.id,at:Date.now()/1000});
    using=row;
    if(!settings.outOfQuota.has(row.id)) { settings.answeredOn.set(session,row.id); return true; }
    row.last_status='exhausted';
   }
   return false;
  };
  if(tryAccounts(provider,model,accounts,true)) return null;
  const saved=home?.config||{};
  const entries=raw=>(Array.isArray(raw)?raw:raw&&typeof raw==='object'?[raw]:[]).filter(entry=>entry?.provider&&entry?.model);
  for(const entry of [...entries(saved.fallback_providers),...entries(saved.fallback_model)]) {
   settings.fallbacks.push({run:session,provider:entry.provider,model:entry.model});
   if(tryAccounts(entry.provider,entry.model,pool[entry.provider]||[],false)) { chat.served={provider:entry.provider,model:entry.model}; return null; }
  }
  const words=called?settings.noAccountText:settings.usageLimitText;
  const resets=resetIn(words);
  return called
   ?{surface:{code:'rate_limit',retryable:true,provider,...(resets?{resets_at:Math.ceil(limitAt()+resets)}:{})},end:{text:words,error:'HTTP 429: The usage limit has been reached',recoverable:true}}
   :{surface:{code:'unknown',retryable:false,provider},end:{text:words,error:words,recoverable:false}};
 }
 // `expanded` is also a Bot Chat Run's (#2084): a gateway turn expands the same references (docs/engine-probes/team-chat-file.md).
 return {play,expanded};
}

/**
 * A message sent, steered and stopped.
 * @param {any} ctx the fake chat socket's parts, which tests/fake-hermes-socket.mjs puts together
 * @returns {[string[],(call:any)=>any][]} each method this part answers, by its names
 */
export function turnCalls(ctx) {
 const {state,store,push,play,forward,emit,infoOf}=ctx;
 // A message taken while a turn runs is written at once, in front of that turn's later rows, marked and with its words
 // alone (24.7); one of words after another of words goes in the same row (24.9).
 const queued=(chat,words,images)=>{
  const last=chat.queue.at(-1);
  if(last&&!last.row&&!last.images.length&&!images.length) {
   last.words=`${last.words}\n\n${words}`;
   const row=store(chat)?.messages.find(each=>each.row_id===last.at); if(row) row.content=last.words;
   return;
  }
  chat.queue.push({words,images,at:push(chat,{role:'user',content:words,display_metadata:{_queued_prompt:true,presentation:'user'}})});
 };
 return [
  [['prompt.submit'],async({ws,params,ok,fail,chatOf})=>{
   const holding=state.beforeSubmit; state.beforeSubmit=null;
   if(typeof holding==='function') await holding(); else if(holding) await holding;
   const chat=chatOf(); if(!chat) return true;
   if(state.loseOnSubmit) { state.loseOnSubmit=false; ws.terminate(); return true; }
   if(state.holdOnSubmit>0) { state.holdOnSubmit--; return true; }
   const sent=typeof params.text==='string'?params.text:'';
   chat.socket=ws;
   // A rewind (Desktop's regenerate, edit and Retry, 15.4–15.6, 19.1–19.10): the session is cut before the person's row
   // named, which must still be there, and the words are sent as a new turn. Its consent (confirm_truncate) is asked
   // first (19.7), and a cut is never queued: while a turn runs it is refused busy, queued: true or not, until the turn's
   // end, a stopped one's included (19.8–19.10). A cut that leaves no message of the person's asks its own consent; one
   // that drops later messages of the person's is taken with or without confirm_deep_truncate (19.4, 19.6).
   const cut=params.truncate_before_row_id!==undefined&&params.truncate_before_row_id!==null;
   if(cut&&params.confirm_truncate!==true) return fail(4029,'truncation parameters require confirm_truncate=true; an ordinary prompt.submit must not drop session history (update your Hermes client if a rewind was intended)'),true;
   if(cut&&chat.running) return fail(4009,'session busy'),true;
   // A test's Engine that refuses the next cut with `refuseCut`'s code (#1931): nothing is cut or sent.
   if(cut&&state.refuseCut!==null) { const code=state.refuseCut; state.refuseCut=null; return fail(code,'refused'),true; }
   // A test's turn the Engine began between a rerun's wait and its cut (#1504): the next cut is refused busy once, after
   // `busyCut` ran (it may write a row, as another client of the Engine's would).
   if(cut&&state.busyCut) { const ran=state.busyCut; state.busyCut=null; ran(chat); return fail(4009,'session busy'),true; }
   // The images staged for the session go with this message, a queued one included (line 18.1): its row keeps them as
   // `@image:` lines after the words (18.18).
   const images=chat.images; chat.images=[];
   const text=withImages(sent,images);
   state.submitted.push({live:chat.live,text,params});
   // The turn reads each `@file:`, `@folder:` and `@url:` reference as it begins (expanded).
   const read=sent;
   // The gateway runs a Turn of its own in the session (a Kanban wake, owner.mjs): the message goes to its queue (#2882).
   if(!cut&&forward(chat,text,ok)) return true;
   if(chat.running) { queued(chat,sent,images); return ok({status:'queued'}),true; }
   let survivors=null;
   if(cut) {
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
   const answer=()=>ok({status:'streaming',...(survivors?{survivor_user_row_ids:survivors}:{}),user_row_id:userRowId});
   // A test may have the answer come once the turn has ended (#1511), as a busy Engine's can after a turn that fails at once.
   if(state.answerAfterTurn) { state.answerAfterTurn=false; void play(chat,read,undefined,images).then(answer); return true; }
   answer();
   // An Agent the Engine cannot start (#4183, 22.3): it says so with an error event and the turn's end, and no start.
   if(state.cannotStart) {
    const text=`The request failed. Your message was not answered. Details: ${state.cannotStart}`;
    emit(chat,'error',{message:`Hermes could not start the assistant for this session. Details: ${state.cannotStart}`});
    emit(chat,'message.complete',{text,usage:{},status:'error',error:state.cannotStart,recoverable:true,error_surface:{layer:'runtime',code:'agent_init_failed',retryable:true}});
    emit(chat,'session.info',infoOf(chat));
    return true;
   }
   // A turn whose Agent is still starting (#4183): `startLater` is awaited before it begins. Stopped meanwhile, it never
   // does, and the session sends one error event and no end (22.1).
   if(state.startLater) {
    const later=state.startLater; state.startLater=null; const mark=chat.starting={}; chat.running=true; chat.interrupted=false;
    void later().then(()=>{ if(chat.starting!==mark) return; chat.starting=null; return play(chat,read,undefined,images); });
    return true;
   }
   void play(chat,read,undefined,images);
   return true;
  }],
  // A PDF's pages are not rendered by the pinned image (18.4): a PDF goes as any other file (file.attach).
  [['pdf.attach'],({fail})=>{
   return fail(5028,'pdftoppm not installed (poppler-utils package required)'),true;
  }],
  [['session.steer'],({params,ok,fail,chatOf})=>{
   const text=typeof params.text==='string'?params.text.trim():'';
   if(!text) return fail(4002,'text is required'),true;
   const chat=chatOf(); if(!chat) return true;
   state.steered.push({live:chat.live,text,params});
   // Taken while the session is being compacted (`compact`): the same answer, the words kept as a message that waits.
   if(chat.running&&chat.compacting) { queued(chat,text,[]); return ok({status:'queued',text}),true; }
   // Files beside the words are the shared image cache's alone: one of a named profile's is refused (24.1, 24.2).
   if(params.attachments!==undefined) return fail(4002,'invalid attachments'),true;
   // A test may hold the answer (#1837): it is decided once the test lets it go, as an Engine busy elsewhere answers late.
   const answer=()=>{ if(!chat.running) return ok({status:'rejected',text}); chat.steers.push(text); ok({status:'queued',text}); };
   if(state.steerLater) { const later=state.steerLater; state.steerLater=null; later(answer); return true; }
   // Or the Engine takes it at once and only its answer is late (#1847), as an answer slow on the wire comes.
   if(state.steerTakenLate) { const later=state.steerTakenLate; state.steerTakenLate=null; const taken=chat.running; if(taken) chat.steers.push(text); later(()=>ok({status:taken?'queued':'rejected',text})); return true; }
   answer(); return true;
  }],
  [['session.interrupt'],({ok,chatOf})=>{
   const chat=chatOf(); if(!chat) return true;
   state.interrupts++;
   // The pinned Engine drops the messages queued behind the turn with it (`_interrupt_session_turn`,
   // tui_gateway/session_lifecycle.py: queued_prompt and queued_prompts are cleared on every interrupt). Their rows stay
   // in the session, marked, for good (24.10).
   chat.queue=[];
   if(chat.starting) { chat.starting=null; chat.running=false; emit(chat,'error',{message:'Turn cancelled before the agent was ready'}); return ok({status:'interrupted'}),true; }
   if(chat.running) {
    chat.interrupted=true; chat.steers=[];
    chat.unhold?.();
    for(const pending of [...chat.pending.values()]) pending.settle({cancelled:true},'interrupted');
   }
   return ok({status:'interrupted'}),true;
  }],
 ];
}
