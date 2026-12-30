import { lookAt, pluginsOf } from '../fake-hermes-plugins.mjs';
import { hex } from './words.mjs';

// Part of the fake Engine (tests/fake-hermes-socket.mjs), a file per concern since #1753: the card that connects an App
// (#4561), as docs/engine-probes/app-box.md recorded it on the pinned Engine with gtmworks's plugin. `manage_connections`
// opens one operation: `connection.request`, then `connection.update` with the whole card at each change and once it closed,
// and the turn waits until then. The plugin's own part (gtmworks-plugin/app_box.py) is played too: once the profile has the App on and
// signed in, whoever wrote it, the card closes by itself with the App connected. The card that offers a Skill of the hub
// (#4563) is played the same way, as docs/engine-probes/skill-box.md recorded it (gtmworks-plugin/skill_box.py).

/** Whether the profile has the App on, with what it signs in with. @param {any} settings @param {string} profile @param {string} app */
const has=(settings,profile,app)=>{
 const server=(profile==='default'?settings.defaultConfig:settings.profiles.get(profile)?.config)?.mcp_servers?.[app];
 if(!server||server.enabled===false) return false;
 return server.auth==='oauth'?settings.appTokens.has(`${profile}:${app}`):server.headers?settings.serverTokens.has(`${profile}:${app}`):true;
};

/**
 * The card of the Apps a call names. @param {{settings:any,profile:string,apps:string[],timeout:number,publish:(type:string,payload:any)=>void}} given
 */
export const openBox=({settings,profile,apps,...given})=>openCard({...given,rows:over=>
 apps.map(name=>({name,kind:'mcp',action:'enable',state:has(settings,profile,name)?'connected':over?'not_connected':'pending'}))});

/** The name a hub Skill is installed under for the profile, its own or the Company's shared one. @param {any} settings @param {string} profile @param {string} id */
const heldAs=(settings,profile,id)=>{
 const shared=(settings.profiles.get(profile)?.config?.skills?.external_dirs??[]).flatMap((/** @type {string} */ folder)=>folder.match(/cs-[0-9a-f]{32}/)??[]);
 return [profile,...shared].flatMap(place=>[...(settings.hubInstalled.get(place)??[])]).find(([,held])=>held.identifier===id)?.[0]??null;
};
/** The Skills passed over, by the chat they were offered in. @type {WeakMap<object,Set<string>>} */
const passed=new WeakMap();
/**
 * The card that offers one Skill of the hub (settings.hubCatalogue), or its answer with no card: one the check blocks, one
 * installed already, one whose name a shared Skill has, one passed over in this chat and one the hub lacks.
 * @param {{settings:any,profile:string,id:string,chat:string,timeout:number,publish:(type:string,payload:any)=>void}} given
 */
export function offerSkill({settings,profile,id,chat,timeout,publish}) {
 const over=passed.get(settings)??new Set(); passed.set(settings,over);
 const one=settings.hubCatalogue.get(id); const there=heldAs(settings,profile,id);
 const refused=(/** @type {string} */ error)=>({op:'',call:`call-${hex(6)}`,settle:()=>{},answer:Promise.resolve(/** @type {any} */({success:false,error}))});
 if(!there&&over.has(`${chat} ${id}`)) return refused(`${id} was offered in this chat and passed over, so it is not offered again.`);
 if(!there&&!one) return refused(`The Skills hub has no Skill with the id ${id}, or cannot be reached now.`);
 const tier={builtin:'official',trusted:'verified'}[/** @type {string} */(one?.trust_level)]??'community';
 const found=(one?.findings??[]).map((/** @type {any} */ each)=>`${each.file}:${each.line}: ${each.description}`);
 const why=there?null:/^line-|^company-knowledge$/.test(one.name)?'shared':one.policy==='block'?'blocked':null;
 const facts={name:id,kind:'skill',action:'install',display:there??one.name,...(there?{}:{description:one.description,tier,scan:{status:one.policy==='block'?'failed':found.length?'warnings':'passed',summary:found.join('\n')}})};
 const card=openCard({timeout,publish,rows:closed=>{
  const now=heldAs(settings,profile,id);
  return [{...facts,...(why?{state:'failed',hint:why}:now?{state:'connected',skill:now,...(there?{already_installed:true}:{})}:{state:closed?'not_connected':'pending'})}];
 }});
 void card.answer.then((/** @type {any} */ said)=>{ if(said.settled_by==='continue') over.add(`${chat} ${id}`); });
 return card;
}

/**
 * The card that offers one plugin of the catalogue (#4564, settings.pluginCatalogue), as docs/engine-probes/agent-plugins.md
 * recorded it (gtmworks-plugin/plugin_box.py): it closes once the plugin was proved, and as `broken` once it was switched off again.
 * @param {{settings:any,profile:string,name:string,chat:string,timeout:number,publish:(type:string,payload:any)=>void}} given
 */
export function offerPlugin({settings,profile,name,chat,timeout,publish}) {
 const over=passed.get(settings)??new Set(); passed.set(settings,over);
 const one=settings.pluginCatalogue.get(name); const there=pluginsOf(settings,profile).get(name);
 const refused=(/** @type {string} */ error)=>({op:'',call:`call-${hex(6)}`,settle:()=>{},answer:Promise.resolve(/** @type {any} */({success:false,error}))});
 if(!there&&over.has(`${chat} plugin:${name}`)) return refused(`${name} was offered in this chat and passed over, so it is not offered again.`);
 if(!one||one.kept) return refused(`${name} is not offered here.`);
 if(there&&!there.on) return refused(`${one.title} is installed for you and does not run now.`);
 const {title,sha,name:_name,version:_version,...facts}=lookAt(settings,profile,name);
 const row={name,kind:'plugin',action:'install',display:title,...(there?{}:{...facts,sha})};
 const blocked=!there&&one.scan?.status==='failed';
 const card=openCard({timeout,publish,rows:closed=>{
  const now=pluginsOf(settings,profile).get(name);
  return [{...row,...(blocked?{state:'failed',hint:'blocked'}:now?.on&&!now.trying&&!one.breaks&&!one.silent?{state:'connected',...(there?{already_installed:true}:{})}:now&&!now.on?{state:'failed',hint:'broken'}:{state:closed?'not_connected':'pending'})}];
 }});
 void card.answer.then((/** @type {any} */ said)=>{ if(said.settled_by==='continue') over.add(`${chat} plugin:${name}`); });
 return card;
}

/**
 * One open card: its id, what closes it, and what the tool answers once it closed. One whose every row is settled from the
 * start asks nobody: only its last word is told, as the Engine's own run of an operation does.
 * @param {{timeout:number,publish:(type:string,payload:any)=>void,rows:(over:boolean)=>any[]}} given
 */
function openCard({timeout,publish,rows}) {
 const op=`op-${hex(8)}`; const call=`call-${hex(6)}`; let seq=0; let over=false;
 const targets=()=>rows(over); const settled=()=>targets().every(one=>['connected','failed'].includes(one.state));
 const card=(/** @type {string|null} */ by)=>({op_id:op,seq:++seq,deadline_at:Date.now()/1000+timeout/1000,timeout_seconds:timeout/1000,tool_call_id:call,settled_at:by?Date.now()/1000:null,settled_by:by,targets:targets()});
 let done=(/** @type {any} */ _)=>{};
 const answer=new Promise(resolve=>{ done=resolve; });
 // Each change of a row is told as it comes, with the whole card, while the other rows go on waiting (#4832).
 let told=JSON.stringify(targets());
 const look=setInterval(()=>{
  if(settled()) { settle('all_resolved'); return; }
  const now=JSON.stringify(targets()); if(now!==told) { told=now; publish('connection.update',card(null)); }
 },30);
 const end=setTimeout(()=>settle('deadline'),timeout);
 // A card left open by a case that failed keeps no process alive.
 look.unref(); end.unref();
 function settle(/** @type {string} */ by) {
  if(over) return;
  over=true; clearInterval(look); clearTimeout(end);
  const last=card(by); publish('connection.update',last);
  done({status:'settled',op_id:op,settled_by:by,targets:last.targets});
 }
 if(settled()) settle('all_resolved'); else publish('connection.request',card(null));
 return {op,call,settle,answer};
}

/** The Apps a call of the connections tool names. @param {any} args @returns {string[]} */
export const appsNamed=args=>(Array.isArray(args?.connectors)?args.connectors:[]).map((/** @type {any} */ one)=>String(one?.name??one));
