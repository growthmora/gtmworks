import { Server } from 'node:http';

// The Task window's fake Engine routes (#2158, #2159). They live here, not in tests/fake-hermes.mjs, so a change to them
// does not make Playwright's --only-changed repeat every spec that imports the shared fake (the `specs` job). The wrapper
// adds only what these tickets call: GET /model-options, GET /tasks/{id}/log, DELETE /attachments/{id}, the priority and
// model fields of update_task (#2158), and the warning flags of GET /tasks/{id}, POST /tasks/{id}/specify, /decompose and
// /reassign, POST /runs/{id}/terminate, GET /home-channels and POST and DELETE /tasks/{id}/home-subscribe/{platform}
// (#2159), each shaped from plugins/kanban/dashboard/plugin_api.py and hermes_cli/kanban_db.py in the pinned image.
const defaultModels=[
 {slug:'openrouter',label:'OpenRouter',models:['fake-model','fake-model-pro']},
 {slug:'anthropic',label:'Anthropic',models:['claude-sonnet-4']},
];
let current=null; let installed=false;
// The Engine's refusal text for a reassign of a Task still running (plugin_api.py reassign_task_endpoint), and for a
// platform with no home channel (_home_for_platform).
const stillRunning=id=>`cannot reassign ${id}: unknown id, or still running (pass reclaim_first=true to release the claim first)`;
const noHome=platform=>`No home channel configured for platform '${platform}'. Set one from the messenger via /sethome, or configure gateway.platforms.${platform}.home_channel in config.yaml.`;

const reply=(response,status,body)=>{ response.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'}); response.end(JSON.stringify(body)); };
const taskOf=(settings,id)=>settings.kanban.tasks.find(task=>task.id===id);

// The Engine's update_task order, as far as this ticket writes: the base fake records the body and then handles its own
// fields, so the priority and model are written before it reads the task back.
function applyPatch(fake,row) {
 const at=row.method==='PATCH'?/^\/api\/plugins\/kanban\/tasks\/([^/]+)$/.exec(new URL(row.path??'/','http://management').pathname):null;
 if(!at||!row.body) return;
 const task=taskOf(fake.settings,decodeURIComponent(at[1])); if(!task) return;
 const body=row.body;
 if(Number.isSafeInteger(body.priority)) { task.priority=body.priority; fake.settings.kanban.event(task.id,'reprioritized',{priority:task.priority}); }
 if(body.clear_model_override===true||typeof body.model_override==='string') {
  const clear=body.clear_model_override===true;
  task.model_override=clear?null:(String(body.model_override).trim()||null);
  task.provider_override=clear?null:(typeof body.provider_override==='string'&&body.provider_override.trim()?body.provider_override.trim():null);
  fake.settings.kanban.event(task.id,'model_override_set',{model:task.model_override,provider:task.provider_override});
 }
 if(body.clear_reasoning_effort===true||typeof body.reasoning_effort==='string') {
  task.reasoning_effort=body.clear_reasoning_effort===true?null:body.reasoning_effort;
  fake.settings.kanban.event(task.id,'reasoning_effort_set',{reasoning_effort:task.reasoning_effort});
 }
}

const bodyOf=request=>new Promise(done=>{ const chunks=[]; request.on('data',chunk=>chunks.push(chunk)); request.on('end',()=>{ try { done(JSON.parse(Buffer.concat(chunks).toString()||'{}')); } catch { done({}); } }); });
const record=(fake,request,body)=>{ fake.settings.managed.push({method:request.method,path:request.url}); fake.settings.managementRequests.push({method:request.method,path:request.url,authorization:request.headers.authorization,body}); };

// The recovery routes (#2159). `kanban.aux` says what the Engine's auxiliary model answers for Specify and Decompose
// (`{specify:{ok:false,reason}}` makes it decline, as a reply that is not a plan does); `kanban.diagnostics` maps a Task to
// its warning flags; `kanban.homeChannels` is each connected platform's home channel; `kanban.subscribed` the Tasks each
// platform tells.
function recovery(fake,request,response,url) {
 const config=fake.settings.kanban; const path=url.pathname.replace('/api/plugins/kanban','');
 // Every route names its board (#2162): the Tasks and Runs are that board's own, the flags and channels the test's.
 const kanban=config.on(url.searchParams.get('board')||'default')??config;
 let found;
 if(request.method==='GET'&&(found=/^\/tasks\/([^/]+)$/.exec(path))) {
  // Only a Task with flags is answered here; every other read is the base fake's, with its own failures and hidden Cards.
  const id=decodeURIComponent(found[1]); const flags=config.diagnostics?.get(id); const detail=flags?.length?kanban.detail(id):null;
  if(!detail||fake.settings.managedFail?.(request.method||'GET',request.url||'',request.headers)) return false;
  fake.settings.managed.push({method:request.method,path:request.url});
  detail.task.diagnostics=flags; detail.task.warnings={count:flags.length,kinds:Object.fromEntries(flags.map(flag=>[flag.kind,1])),latest_at:0,highest_severity:flags[0].severity};
  reply(response,200,detail); return true;
 }
 if(request.method==='GET'&&path==='/home-channels') {
  const id=url.searchParams.get('task_id');
  reply(response,200,{home_channels:(config.homeChannels??[]).map(home=>({...home,subscribed:!!id&&!!config.subscribed?.get(home.platform)?.has(id)}))}); return true;
 }
 // An estimate (#4908): `kanban.aux.estimate` is what the auxiliary model answers, for a title not yet a Task and for a Task.
 const estimate=/^\/(?:tasks\/([^/]+)\/)?estimate$/.exec(path);
 if(estimate&&request.method==='POST') {
  void bodyOf(request).then(body=>{ record(fake,request,body);
   if(estimate[1]&&!kanban.tasks.some(task=>task.id===decodeURIComponent(estimate[1]))) return reply(response,404,{detail:'task not found'});
   reply(response,200,config.aux?.estimate??{ok:true,est_tokens:42000,complexity:'M',rationale:'Three ads, one image each.',model:'fake-model'}); });
  return true;
 }
 const route=/^\/(tasks\/([^/]+)\/(specify|decompose|reassign|home-subscribe\/([^/]+))|runs\/(\d+)\/terminate)$/.exec(path);
 if(!route||!['POST','DELETE'].includes(request.method)) return false;
 void bodyOf(request).then(body=>{
  record(fake,request,body);
  if(route[5]) {
   const run=kanban.runs.find(row=>row.id===Number(route[5]));
   if(!run) return reply(response,404,{detail:`run ${route[5]} not found`});
   if(run.ended_at!=null) return reply(response,409,{detail:`run ${run.id} already ended`});
   if(!kanban.reclaim(run.task_id,typeof body.reason==='string'?body.reason:null)) return reply(response,409,{detail:`cannot terminate run ${run.id}: task ${run.task_id} is no longer in a reclaimable state`});
   return reply(response,200,{ok:true,run_id:run.id,task_id:run.task_id});
  }
  const id=decodeURIComponent(route[2]); const act=route[3].split('/')[0]; const task=kanban.tasks.find(row=>row.id===id);
  if(act==='home-subscribe') {
   const platform=decodeURIComponent(route[4]); const home=(config.homeChannels??[]).find(row=>row.platform===platform);
   if(!home) return reply(response,404,{detail:noHome(platform)});
   if(request.method==='POST'&&!task) return reply(response,404,{detail:`task ${id} not found`});
   config.subscribed??=new Map(); const set=config.subscribed.get(platform)??new Set(); config.subscribed.set(platform,set);
   if(request.method==='POST') set.add(id); else set.delete(id);
   return reply(response,200,{ok:true,task_id:id,home_channel:home});
  }
  if(!task) return reply(response,404,{detail:`task ${id} not found`});
  if(act==='reassign') {
   if(body.reclaim_first===true) kanban.reclaim(id,body.reason||'reassign');
   if(task.status==='running'&&task.claim_lock) return reply(response,409,{detail:stillRunning(id)});
   const profile=typeof body.profile==='string'&&body.profile?body.profile:null;
   if(task.assignee!==profile) Object.assign(task,{consecutive_failures:0,last_failure_error:null});
   task.assignee=profile; kanban.event(id,'assigned',{assignee:profile});
   return reply(response,200,{ok:true,task_id:id,assignee:profile});
  }
  // Specify and Decompose are not HTTP errors when the model declines: `ok: false` with the reason.
  const outcome=config.aux?.[act];
  if(task.status!=='triage') return reply(response,200,{ok:false,task_id:id,reason:'task is not in triage',new_title:null,...act==='decompose'?{fanout:false,child_ids:[]}:{}});
  if(outcome?.ok===false) return reply(response,200,{ok:false,task_id:id,reason:outcome.reason??'the model gave no plan',new_title:null,...act==='decompose'?{fanout:false,child_ids:[]}:{}});
  const author=typeof body.author==='string'&&body.author?body.author:'specifier';
  const title=outcome?.title??null;
  if(title) task.title=title;
  const children=act==='decompose'?(outcome?.children??[]).map(child=>{ const made=kanban.task({title:child,status:'todo',assignee:task.assignee,created_by:'decomposer'}); kanban.addLink(id,made.id); return made.id; }):[];
  task.status='todo'; kanban.event(id,act==='specify'?'status':'decomposed',{status:'todo',author});
  kanban.comment(id,author,act==='specify'?'Specified the task.':`Decomposed into ${children.length} children.`);
  return reply(response,200,{ok:true,task_id:id,reason:null,new_title:title,...act==='decompose'?{fanout:children.length>0,child_ids:children}:{}});
 });
 return true;
}

/** Installs the wrapper before a fake Engine makes its listeners. Idempotent. */
export function installTaskWindowFake() {
 if(installed) return;
 const on=Server.prototype.on;
 Server.prototype.on=function(event,listener) {
  if(event!=='request'||typeof listener!=='function') return on.call(this,event,listener);
  const wrapped=function(request,response) {
   const fake=current;
   if(!fake) return listener.call(this,request,response);
   const url=new URL(request.url??'/','http://management');
   if(url.pathname==='/api/plugins/kanban/model-options'&&request.method==='GET')
    return reply(response,200,{providers:fake.settings.kanban.modelOptions??defaultModels});
   if(url.pathname.startsWith('/api/plugins/kanban/')&&recovery(fake,request,response,url)) return;
   const log=url.pathname.match(/^\/api\/plugins\/kanban\/tasks\/([^/]+)\/log$/);
   if(log&&request.method==='GET') {
    const id=decodeURIComponent(log[1]); if(!taskOf(fake.settings,id)) return reply(response,404,{detail:`task ${id} not found`});
    const text=fake.settings.kanban.logs.get(id)??''; const bytes=Buffer.from(text);
    const tail=Number(url.searchParams.get('tail')??0); const shown=tail>0?bytes.subarray(-tail).toString('utf8'):text;
    return reply(response,200,{task_id:id,path:`/opt/data/kanban/logs/${id}.log`,exists:!!text,size_bytes:bytes.length,content:shown,truncated:!!tail&&bytes.length>tail});
   }
   const file=url.pathname.match(/^\/api\/plugins\/kanban\/attachments\/(\d+)$/);
   if(file&&request.method==='DELETE') {
    const id=Number(file[1]); const at=fake.settings.kanban.attachments.findIndex(row=>row.id===id);
    if(at<0) return reply(response,404,{detail:'attachment not found'});
    const [gone]=fake.settings.kanban.attachments.splice(at,1);
    fake.settings.kanban.event(gone.task_id,'attachment_removed',{filename:gone.filename});
    return reply(response,200,{ok:true,id});
   }
   return listener.call(this,request,response);
  };
  return on.call(this,event,wrapped);
 };
 installed=true;
}

/** Gives a started fake the Task window's routes and current state, and answers its close. @param {any} fake */
export function withTaskWindow(fake) {
 const kanban=fake.settings.kanban;
 kanban.modelOptions??=defaultModels;
 kanban.logs??=new Map();
 kanban.diagnostics??=new Map(); kanban.homeChannels??=[]; kanban.subscribed??=new Map(); kanban.aux??={};
 kanban.setLog=(id,text)=>kanban.logs.set(id,text);
 const queue=fake.settings.managementRequests;
 if(!queue.taskWindow) {
  const push=queue.push.bind(queue);
  const wrapped=row=>{ applyPatch(fake,row); return push(row); };
  wrapped.taskWindow=true; queue.push=wrapped;
 }
 const close=fake.close;
 fake.close=async()=>{ if(current===fake) current=null; await close(); };
 current=fake;
 return fake;
}

/**
 * The model provider did not take a Task's try (#5382), as the pinned Engine was measured to end it (docs/engine-probes/stopped-work.md):
 * a key refused or no such model (`forGood`) stops the Task at its first try, anything else puts it back to be tried again, in the
 * Engine's one sentence for all of them. The provider's `words` are in the worker's log, under the line of its exit code.
 * @param {any} kanban @param {string} id @param {string} words @param {{forGood?:boolean}} [how]
 */
export function providerRefuses(kanban,id,words,{forGood=false}={}) {
 const task=kanban.tasks.find(found=>found.id===id); const from=task.status==='review'?'review':'ready';
 const run=kanban.runs.find(found=>found.task_id===id&&found.ended_at==null)??kanban.run(id,{profile:task.assignee});
 const pid=26000+run.id; const code=forGood?78:75; const outcome=forGood?'crashed':'rate_limited';
 kanban.logs??=new Map();
 kanban.logs.set(id,`${kanban.logs.get(id)??''}Session: local-${run.id}\n\n[kanban-worker-exit] rc=${code}\n${words}\n`);
 const error=forGood?`pid ${pid} exited on a terminal provider error (exit 78): the provider rejected this profile's credential or model — fix the configuration, then unblock. [owner admission settled failed] Worker's last output: "Session: local-${run.id} ${words.replace(/\s+/g,' ')}"`
  :`pid ${pid} exited rate-limited (quota wall) — requeued without counting a failure [owner admission settled failed]`;
 Object.assign(run,{status:outcome,outcome,error,ended_at:run.started_at+1});
 Object.assign(task,{status:forGood?'blocked':from,last_failure_error:error,consecutive_failures:(task.consecutive_failures??0)+(forGood?1:0),claim_lock:null,claim_expires:null,worker_pid:null,current_run_id:null});
 kanban.event(id,outcome,{pid,exit_code:code,...forGood?{terminal_provider:true}:{retry_status:from}},run.id);
 if(forGood) kanban.event(id,'gave_up',{failures:task.consecutive_failures,effective_limit:2,limit_source:'dispatcher',error,trigger_outcome:'crashed',retry_status:from},run.id);
 else kanban.event(id,'respawn_guarded',{reason:'rate_limit_cooldown'});
}
