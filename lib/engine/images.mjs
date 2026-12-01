import { agentName, manage, query, reachable, refusal, stepState } from './wire.mjs';

// What a profile makes images with (#1131, spec #1126; vault decision 0099): the Engine's own image backend, chosen by
// `image_gen.provider` in the profile's config (v0.23.0 tools/image_generation_tool.py _read_configured_image_provider).
// The value is the plugin's own id (`openai-codex` for a ChatGPT sign-in, `fal`, …), which gtmworks never names: the
// Engine's picker route takes the row a person sees and writes that id, and its toolset config route names the row in
// use. gtmworks writes nothing else of it, and the toolset config route's `status` is the Engine's own answer to
// whether a row can run now — a key it has, or a sign-in — so a row the Company cannot use is never offered.
const none=state=>({state,active:null,options:null});
/** One profile's image backend as the Engine holds it: the row in use (its own name, null for none) and the rows the
 * profile can use now. @param {any} connection @returns {Promise<{state:string,active:string|null,options:{name:string,chatgpt:boolean}[]|null}>} */
export async function readImageBackend(connection) {
 if(!agentName.test(connection.profile)) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 try {
  const read=await manage(connection,`/api/tools/toolsets/image_gen/config${query(connection.profile)}`);
  // A pinned release without the toolset's config route cannot list or pick a backend, and nothing is guessed.
  if(read.response.status===404) return none('failed');
  if(!read.response.ok) return none(refusal(read.response));
  if(!Array.isArray(read.result?.providers)) return none('failed');
  const options=[];
  for(const row of read.result.providers) {
   if(row?.status!=='ready'||typeof row.name!=='string'||!row.name||options.some(option=>option.name===row.name)) continue;
   // `openai_codex` is the Engine's own post-setup marker for the ChatGPT sign-in backend, not gtmworks's list of names.
   options.push({name:row.name,chatgpt:row.post_setup==='openai_codex'});
  }
  const active=typeof read.result.active_provider==='string'&&read.result.active_provider?read.result.active_provider:null;
  return {state:'found',active,options};
 } catch { return none('unreachable'); }
}
/** The Engine's own picker writes the backend named by `row` into this profile, and the read-back must say it did.
 * @param {any} connection @param {string} row @returns {Promise<{state:string}>} */
export async function writeImageBackend(connection,row) {
 if(!agentName.test(connection.profile)||typeof row!=='string'||!row||row.length>200||/[\n\r]/.test(row)) return {state:'failed'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const written=await manage(connection,`/api/tools/toolsets/image_gen/provider${query(connection.profile)}`,
   {method:'PUT',body:{provider:row},timeout:15000});
  if(!written.response.ok||written.result?.ok!==true) return {state:stepState(written)};
  const back=await readImageBackend(connection);
  if(back.state!=='found') return {state:back.state};
  return back.active===row?{state:'saved'}:{state:'mismatch'};
 } catch { return {state:'unreachable'}; }
}
