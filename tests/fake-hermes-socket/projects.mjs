import { hex } from './words.mjs';

// Part of the fake Engine's chat socket (tests/fake-hermes-socket.mjs, #1462), a file per concern since #1753: the
// Engine's projects of a profile (#1497, the probe's section 7) and its one-shot model call.

/**
 * The Engine's projects of each profile.
 * @param {any} ctx the fake chat socket's parts, which tests/fake-hermes-socket.mjs puts together
 */
export function projectsOf(ctx) {
 const {settings,state,at}=ctx;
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
 return {projectCall};
}

/**
 * The Engine's projects (#1497) and its one-shot model call.
 * @param {any} ctx the fake chat socket's parts, which tests/fake-hermes-socket.mjs puts together
 * @returns {[string[],(call:any)=>any][]} each method this part answers, by its names
 */
export function projectCalls(ctx) {
 const {state,projectCall}=ctx;
 return [
  // The Engine's projects (#1497, section 7 of the probe): one store for each profile, which checks no folder on disk.
  // Each call is kept in `projectsAsked` ({method, profile}), so a test counts what the Engine was asked (#1692).
  [['projects.list','projects.get','projects.create','projects.update','projects.archive','projects.delete','projects.set_active','projects.tree'],({method,params,ok,fail})=>{
   state.projectsAsked.push({method,profile:typeof params.profile==='string'&&params.profile?params.profile:'default'});
   return projectCall(method,params,ok,fail),true;
  }],
  [['llm.oneshot'],({params,ok,fail})=>{
   if(!String(params.instructions??'').trim()&&!String(params.input??'').trim()&&!params.template) return fail(4030,'llm.oneshot requires a template or instructions/input'),true;
   state.oneshotAsked=params;
   if(state.beforeOneshot) { const held=state.beforeOneshot; state.beforeOneshot=null; void held().then(()=>ok({text:state.oneshot})); return true; }
   return ok({text:state.oneshot}),true;
  }],
 ];
}
