// What one session runs on, as the pinned Engine's `config.set` sets it (tui_gateway/methods_config_set.py, model_switch.py; #2103,
// #5604, docs/engine-probes/conversation-choice.md): its model, thinking level, fast mode and reasoning display.
// A model comes as /model takes it: `<model> [--provider <provider>] [--reasoning <level>] [--session]`, or `reset` alone, which
// goes back to the profile's. With no `--session` a profile that keeps its switches (`model.persist_switch_by_default`) takes the
// model too. A switch puts the level back on the profile's unless it brings one, is kept on the stored session, and writes the
// Engine's note into it, the newest alone. `chat.runs` is the level the agent runs on, `chat.reasoning` the one the live session was
// given, which `config.get` still says after a switch that brought none (#5616). One asked while a turn runs waits for the next turn; a level goes into the turn that
// runs. Until a resumed session's agent is built (`agentBuilding`) either is answered as set, and lost.
const levels=['none','minimal','low','medium','high','xhigh','max','ultra'];
/** The level a profile's settings give a session; '' where they say none. @param {any} settings @param {string} name @returns {string} */
export function profileLevel(settings,name) {
 const config=name==='default'?settings.defaultConfig:settings.profiles.get(name)?.config;
 return config?.agent?.reasoning_effort??'';
}
/** @param {any} ctx @param {any} chat @param {any} params @param {(result:object)=>void} ok @param {(code:number,message:string)=>void} fail */
export function configSet(ctx,chat,params,ok,fail) {
 const {settings,engine,state,store,infoOf,emit,push}=ctx;
 const value=typeof params.value==='string'?params.value.trim():'';
 const word=value.toLowerCase(); const lost=state.agentBuilding>0;
 const told=()=>emit(chat,'session.info',infoOf(chat));
 if(params.key==='model') {
  const words=value.split(/\s+/); const after=(/** @type {string} */ flag)=>{ const at=words.indexOf(flag); return at<0?undefined:words[at+1]; };
  const reset=word==='reset'; const given=words[0]; const flagged=words.some((/** @type {string} */ each)=>each.startsWith('--'));
  if(!given) return fail(4002,'model value required'),true;
  if(given.toLowerCase()==='reset'&&flagged) return fail(5001,'/model reset takes no flags — it clears this session\'s model override so the configured default applies again.'),true;
  if(state.refuseModelSet) return fail(5001,typeof state.refuseModelSet==='string'?state.refuseModelSet:'model switch failed'),true;
  const home=settings.profiles.get(chat.profile);
  const model=reset?engine.modelOf(chat.profile):given; const provider=reset?null:after('--provider')??chat.provider;
  const deferred=chat.running===true;
  state.modelSets.push({live:chat.live,value,model,confirmed:params.confirm_expensive_model===true,deferred});
  if(deferred) chat.pendingModel={model,provider};
  else if(!lost) {
   const changed=model!==chat.model;
   chat.model=model; chat.provider=provider; chat.served=null;
   const named=after('--reasoning'); if(named) chat.reasoning=named;
   if(changed||!reset) chat.runs=named??(profileLevel(settings,chat.profile)||'medium');
   const kept=store(chat); if(kept) { Object.assign(kept,{model,provider}); if(chat.runs) kept.effort=chat.runs; else delete kept.effort; }
   if(changed&&kept?.messages.length) {
    kept.messages=kept.messages.filter((/** @type {any} */ row)=>row.display_kind!=='model_switch');
    push(chat,{role:'user',content:`[System: The active model for this chat has changed to ${model}${provider?` via provider ${provider}`:''}. From this point forward, use this runtime metadata when answering questions about what model/provider is active.]`,display_kind:'model_switch'});
   }
   told();
  }
  const wide=!reset&&!words.includes('--session')&&home?.config?.model?.persist_switch_by_default===true;
  if(wide) Object.assign(home,{model,...provider?{provider}:{}});
  return ok({key:'model',value:model,scope:wide?'global':'session',warning:'',confirm_required:false}),true;
 }
 if(params.key==='fast') {
  if(['on','fast','true'].includes(word)) chat.fast=true;
  else if(['off','normal','false'].includes(word)) chat.fast=false;
  else if(['','toggle'].includes(word)) chat.fast=!chat.fast;
  else return fail(4002,`unknown fast mode: ${params.value}`),true;
  told();
  return ok({key:'fast',value:chat.fast?'fast':'normal'}),true;
 }
 if(params.key==='reasoning') {
  if(['show','on'].includes(word)) { chat.showReasoning=true; return ok({key:'reasoning',value:'show'}),true; }
  if(['hide','off'].includes(word)) { chat.showReasoning=false; return ok({key:'reasoning',value:'hide'}),true; }
  if(!levels.includes(word)) return fail(4002,`unknown reasoning value: ${params.value}`),true;
  state.effortSets.push({live:chat.live,value:word});
  if(!lost) { chat.reasoning=chat.runs=word; const kept=store(chat); if(kept) kept.effort=word; told(); }
  return ok({key:'reasoning',value:word}),true;
 }
 return fail(4002,`unknown config key: ${params.key}`),true;
}
/** The session's own effort, else the one its agent runs on, else the profile's, else medium (methods_config.py _cfg_get_reasoning).
 * @param {any} ctx @param {any} chat @param {any} params @param {(result:object)=>void} ok @param {(code:number,message:string)=>void} fail */
export function configGet({settings},chat,params,ok,fail) {
 if(params.key!=='reasoning') return fail(4002,`unknown config key: ${params.key}`),true;
 return ok({value:chat.reasoning||chat.runs||profileLevel(settings,chat.profile)||'medium',display:chat.showReasoning?'show':'hide'}),true;
}
