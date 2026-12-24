import { hex } from './words.mjs';

// Part of the fake Engine (tests/fake-hermes-socket.mjs), a file per concern since #1753: the card that connects an App
// (#4561), as docs/engine-probes/app-box.md recorded it on the pinned Engine with gtmworks's plugin. `manage_connections`
// opens one operation: `connection.request`, then `connection.update` with the whole card once it closed, and the turn waits
// between the two. The plugin's own part (gtmworks-plugin/app_box.py) is played too: once the profile has the App on and
// signed in, whoever wrote it, the card closes by itself with the App connected.

/** Whether the profile has the App on, with what it signs in with. @param {any} settings @param {string} profile @param {string} app */
const has=(settings,profile,app)=>{
 const server=(profile==='default'?settings.defaultConfig:settings.profiles.get(profile)?.config)?.mcp_servers?.[app];
 if(!server||server.enabled===false) return false;
 return server.auth==='oauth'?settings.appTokens.has(`${profile}:${app}`):server.headers?settings.serverTokens.has(`${profile}:${app}`):true;
};

/**
 * One open card: its id, what closes it, and what the tool answers once it closed.
 * @param {{settings:any,profile:string,apps:string[],timeout:number,publish:(type:string,payload:any)=>void}} given
 */
export function openBox({settings,profile,apps,timeout,publish}) {
 const op=`op-${hex(8)}`; const call=`call-${hex(6)}`; let seq=0; let over=false;
 const targets=()=>apps.map(name=>({name,kind:'mcp',action:'enable',state:has(settings,profile,name)?'connected':over?'not_connected':'pending'}));
 const card=(/** @type {string|null} */ by)=>({op_id:op,seq:++seq,deadline_at:Date.now()/1000+timeout/1000,timeout_seconds:timeout/1000,tool_call_id:call,settled_at:by?Date.now()/1000:null,settled_by:by,targets:targets()});
 let done=(/** @type {any} */ _)=>{};
 const answer=new Promise(resolve=>{ done=resolve; });
 const look=setInterval(()=>{ if(targets().every(one=>one.state==='connected')) settle('all_resolved'); },30);
 const end=setTimeout(()=>settle('deadline'),timeout);
 // A card left open by a case that failed keeps no process alive.
 look.unref(); end.unref();
 function settle(/** @type {string} */ by) {
  if(over) return;
  over=true; clearInterval(look); clearTimeout(end);
  const last=card(by); publish('connection.update',last);
  done({status:'settled',settled_by:by,targets:last.targets});
 }
 publish('connection.request',card(null));
 return {op,call,settle,answer};
}

/** The Apps a call of the connections tool names. @param {any} args @returns {string[]} */
export const appsNamed=args=>(Array.isArray(args?.connectors)?args.connectors:[]).map((/** @type {any} */ one)=>String(one?.name??one));
