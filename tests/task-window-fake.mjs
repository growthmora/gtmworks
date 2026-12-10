import { Server } from 'node:http';

// The Task window's fake Engine routes (#2158). They live here, not in tests/fake-hermes.mjs, so a change to them does
// not make Playwright's --only-changed repeat every spec that imports the shared fake (the `specs` job). The wrapper adds
// only what this ticket calls: GET /model-options, GET /tasks/{id}/log, DELETE /attachments/{id}, and the priority and
// model fields of update_task, each shaped from plugins/kanban/dashboard/plugin_api.py in the pinned image.
const defaultModels=[
 {slug:'openrouter',label:'OpenRouter',models:['fake-model','fake-model-pro']},
 {slug:'anthropic',label:'Anthropic',models:['claude-sonnet-4']},
];
let current=null; let installed=false;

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
