import { agentName, manage, query, reachable, refusal, stepState } from './wire.mjs';

// What a profile searches the web with (#3707, the Tools and safety slice; design-reference-layout/app/settings-engine.js
// "Web search uses"): the Engine's own web search backend, read and picked through the same picker route as the image
// backend (v0.23.0 hermes_cli/web_routers/tools.py get_toolset_config, select_toolset_provider). The value is the
// backend's own key (`tavily`, `exa`, …), which gtmworks never lists: the route's rows name it (`web_backend`), the rows
// that can search (`capabilities`) and can run now (`status: ready`) are offered, and the pick writes it as the profile's
// search backend (`web.search_backend`), which `active_search_backend` reads back as a search resolves it. Several rows can
// share one backend (a free and a paid tier): a backend is offered when one of its rows is ready, named by that row. The
// Nous subscription rows are never offered: a call to its portal is refused (#1361).
// A backend's own key, as the Engine's picker names it (`tavily`, `brave-free`).
const backendKey=/^[a-z0-9][a-z0-9_-]{0,63}$/;
const none=state=>({state,active:null,options:null});
const searches=row=>Array.isArray(row?.capabilities)&&row.capabilities.includes('search');
/** One profile's web search as the Engine resolves it: the backend in use and the backends it can use now.
 * @param {any} connection @returns {Promise<{state:string,active:string|null,options:{key:string,name:string,row:string}[]|null}>} */
export async function readWebSearch(connection) {
 if(!agentName.test(connection.profile)) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 try {
  const read=await manage(connection,`/api/tools/toolsets/web/config${query(connection.profile)}`);
  if(read.response.status===404) return none('failed');
  if(!read.response.ok) return none(refusal(read.response));
  if(!Array.isArray(read.result?.providers)) return none('failed');
  /** @type {{key:string,name:string,row:string}[]} */
  const options=[];
  for(const row of read.result.providers) {
   if(row?.status!=='ready'||!searches(row)||row.requires_nous_auth||row.managed_nous_feature) continue;
   if(typeof row.name!=='string'||!row.name||typeof row.web_backend!=='string'||!row.web_backend) continue;
   if(!options.some(option=>option.key===row.web_backend)) options.push({key:row.web_backend,name:row.name,row:row.name});
  }
  const backend=read.result.active_search_backend;
  const active=typeof backend==='string'&&backend&&read.result.search_via_nous!==true?backend:null;
  return {state:'found',active,options};
 } catch { return none('unreachable'); }
}
/** The Engine's own picker writes `key` as this profile's search backend, through a row of it that is ready, and the
 * read-back must resolve to it. @param {any} connection @param {string} key @returns {Promise<{state:string}>} */
export async function writeWebSearch(connection,key) {
 if(!agentName.test(connection.profile)||typeof key!=='string'||!backendKey.test(key)) return {state:'failed'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const before=await readWebSearch(connection);
  if(before.state!=='found') return {state:before.state};
  const option=before.options?.find(found=>found.key===key);
  if(!option) return {state:'refused'};
  const written=await manage(connection,`/api/tools/toolsets/web/provider${query(connection.profile)}`,
   {method:'PUT',body:{provider:option.row,capability:'search'},timeout:15000});
  if(!written.response.ok||written.result?.ok!==true) return {state:stepState(written)};
  const back=await readWebSearch(connection);
  if(back.state!=='found') return {state:back.state};
  return back.active===key?{state:'saved'}:{state:'mismatch'};
 } catch { return {state:'unreachable'}; }
}
