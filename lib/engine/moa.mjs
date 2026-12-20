import { agentName, manage, query, reachable, refusal, stepState } from './wire.mjs';
import { moaText } from '../moa-line.mjs';

// Mixture of Agents of one profile (#3707, the Models slice; docs/engine-probes/models.md M4): the Engine asks its default
// preset's advisers (`reference_models`) and one more model combines their answers (`aggregator`), on `/moa` in a chat or
// when the `moa` model is picked (v0.23.0 hermes_cli/web_routers/models.py 272-343, hermes_cli/moa_config.py). gtmworks
// reads and writes only the default preset's advisers switched on and its combiner, each a provider and a model, as one
// line (lib/moa-line.mjs). A write sends the Engine's whole answer back with those two changed, so every other field it
// holds (temperatures, timeouts, fan-out, other presets) stays: an adviser kept keeps its own fields, and one the Engine
// holds switched off stays, off. The Engine keeps its privacy filter itself. A preset's
// traces (`moa.save_traces`, `trace_dir`) are never written: they are files on the Engine's own disk.
const pair=/^([a-z0-9][a-z0-9._-]{0,63})\/([^\s/][^\s]{0,199})$/;
const slotOf=one=>one&&typeof one.provider==='string'&&typeof one.model==='string'&&pair.test(`${one.provider}/${one.model}`)?{provider:one.provider,model:one.model}:null;
const lineOf=(advisers,aggregator)=>moaText({advisers,aggregator});
const same=(one,other)=>one?.provider===other.provider&&one?.model===other.model;
const none=state=>({state,value:null});
/** @param {any} preset @returns {any[]} */
const heldModels=preset=>Array.isArray(preset?.reference_models)?preset.reference_models:[];
/** The default preset as one line, or null when the Engine holds none gtmworks can read.
 * @param {any} held the Engine's answer @returns {string|null} */
function presetLine(held) {
 const preset=held?.presets?.[held?.default_preset||'default'];
 if(!preset||typeof preset!=='object') return null;
 const aggregator=slotOf(preset.aggregator);
 const advisers=Array.isArray(preset.reference_models)?preset.reference_models.filter(one=>one?.enabled!==false).map(slotOf):[];
 return aggregator&&advisers.length&&advisers.every(Boolean)?lineOf(/** @type {{provider:string,model:string}[]} */(advisers),aggregator):null;
}
/** @param {any} connection */
async function readHeld(connection) {
 const read=await manage(connection,`/api/model/moa${query(connection.profile)}`);
 if(read.response.status===404) return {state:'failed'};
 if(!read.response.ok) return {state:refusal(read.response)};
 return read.result&&typeof read.result==='object'?{state:'found',held:read.result}:{state:'failed'};
}
/** One profile's Mixture of Agents preset as one line. @param {any} connection @returns {Promise<{state:string,value:string|null}>} */
export async function readMoa(connection) {
 if(!agentName.test(connection.profile)) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 try {
  const read=await readHeld(connection);
  return read.state==='found'?{state:'found',value:presetLine(read.held)}:none(read.state);
 } catch { return none('unreachable'); }
}
/** The default preset's advisers and combiner written, and the read-back must hold them.
 * @param {any} connection @param {{advisers:{provider:string,model:string}[],aggregator:{provider:string,model:string}}} preset
 * @returns {Promise<{state:string}>} */
export async function writeMoa(connection,preset) {
 const aggregator=slotOf(preset?.aggregator);
 const advisers=Array.isArray(preset?.advisers)?preset.advisers.map(slotOf):[];
 if(!agentName.test(connection.profile)||!aggregator||!advisers.length||!advisers.every(Boolean)) return {state:'failed'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const read=await readHeld(connection);
  if(read.state!=='found') return {state:read.state};
  const name=read.held.default_preset||'default';
  const presets=read.held.presets&&typeof read.held.presets==='object'?read.held.presets:{};
  const body={default_preset:name,active_preset:read.held.active_preset??'',presets:{...presets,
   [name]:{...(presets[name]??{enabled:true}),reference_models:[
    ...advisers.map(one=>({...(heldModels(presets[name]).find(found=>same(found,one))??{}),...one,enabled:true})),
    ...heldModels(presets[name]).filter(found=>found?.enabled===false&&!advisers.some(one=>same(found,one)))],
   aggregator:{...(presets[name]?.aggregator??{}),...aggregator}}}};
  const written=await manage(connection,`/api/model/moa${query(connection.profile)}`,{method:'PUT',body,timeout:15000});
  if(!written.response.ok||written.result?.ok!==true) return {state:stepState(written)};
  const back=await readMoa(connection);
  if(back.state!=='found') return {state:back.state};
  return back.value===lineOf(/** @type {{provider:string,model:string}[]} */(advisers),aggregator)?{state:'saved'}:{state:'mismatch'};
 } catch { return {state:'unreachable'}; }
}
