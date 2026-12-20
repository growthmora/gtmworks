import { agentName, manage, query, reachable, refusal, stepState } from './wire.mjs';

// What a profile makes images with (#1131, spec #1126; vault decision 0099), and videos with (#3707, the Models slice;
// docs/engine-probes/models.md M3): the Engine's own backend of each toolset, chosen by `image_gen.provider` and
// `video_gen.provider` in the profile's config (v0.23.0 tools/image_generation_tool.py _read_configured_image_provider,
// tools/video_generation_tool.py), read and picked through the same toolset picker routes.
// The value is the plugin's own id (`openai-codex` for a ChatGPT sign-in, `fal`, …), which gtmworks never names: the
// Engine's picker route takes the row a person sees and writes that id, and its toolset config route names the row in
// use. gtmworks writes nothing else of it, and the toolset config route's `status` is the Engine's own answer to
// whether a row can run now — a key it has, or a sign-in — so a row the Company cannot use is never offered.
// The video toolset's Nous subscription row is never offered: a call to its portal is refused (#1361).
const none=state=>({state,active:null,options:null});
/** @typedef {'image_gen'|'video_gen'} MediaToolset */
/** One profile's backend of a toolset as the Engine holds it: the row in use (its own name, null for none) and the rows
 * the profile can use now. @param {any} connection @param {MediaToolset} toolset
 * @returns {Promise<{state:string,active:string|null,options:{name:string,chatgpt:boolean}[]|null}>} */
async function readBackend(connection,toolset) {
 if(!agentName.test(connection.profile)) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 try {
  const read=await manage(connection,`/api/tools/toolsets/${toolset}/config${query(connection.profile)}`);
  // A pinned release without the toolset's config route cannot list or pick a backend, and nothing is guessed.
  if(read.response.status===404) return none('failed');
  if(!read.response.ok) return none(refusal(read.response));
  if(!Array.isArray(read.result?.providers)) return none('failed');
  const options=[];
  for(const row of read.result.providers) {
   if(row?.status!=='ready'||typeof row.name!=='string'||!row.name||options.some(option=>option.name===row.name)) continue;
   if(toolset==='video_gen'&&(row.requires_nous_auth||row.managed_nous_feature)) continue;
   // `openai_codex` is the Engine's own post-setup marker for the ChatGPT sign-in backend, not gtmworks's list of names.
   options.push({name:row.name,chatgpt:row.post_setup==='openai_codex'});
  }
  const active=typeof read.result.active_provider==='string'&&read.result.active_provider?read.result.active_provider:null;
  return {state:'found',active,options};
 } catch { return none('unreachable'); }
}
/** The Engine's own picker writes the backend named by `row` into this profile, and the read-back must say it did.
 * @param {any} connection @param {MediaToolset} toolset @param {string} row @returns {Promise<{state:string}>} */
async function writeBackend(connection,toolset,row) {
 if(!agentName.test(connection.profile)||typeof row!=='string'||!row||row.length>200||/[\n\r]/.test(row)) return {state:'failed'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const written=await manage(connection,`/api/tools/toolsets/${toolset}/provider${query(connection.profile)}`,
   {method:'PUT',body:{provider:row},timeout:15000});
  if(!written.response.ok||written.result?.ok!==true) return {state:stepState(written)};
  const back=await readBackend(connection,toolset);
  if(back.state!=='found') return {state:back.state};
  return back.active===row?{state:'saved'}:{state:'mismatch'};
 } catch { return {state:'unreachable'}; }
}

/** @param {any} connection */
export const readImageBackend=connection=>readBackend(connection,'image_gen');
/** @param {any} connection @param {string} row */
export const writeImageBackend=(connection,row)=>writeBackend(connection,'image_gen',row);
/** @param {any} connection */
export const readVideoBackend=connection=>readBackend(connection,'video_gen');
/** @param {any} connection @param {string} row */
export const writeVideoBackend=(connection,row)=>writeBackend(connection,'video_gen',row);
