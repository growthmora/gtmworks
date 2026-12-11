import { agentName, manage, query, reachable, refusal } from './wire.mjs';

// The Engine's own tools of a profile (#2514): the toolsets the pinned release lists for it, each On or Off, as Hermes
// Desktop's Toolsets view of one Agent draws them (apps/desktop/src/app/capabilities/toolsets/agent-toolsets.tsx). The
// read is `GET /api/tools/toolsets?profile=` (hermes_cli/web_routers/tools.py): the name, the label and description the
// Engine words it with, whether the profile has it on, and the tools it holds. gtmworks keeps none of it and changes none
// of it (ADR 0020): a view, read when the page asks. A profile's Apps are the Engine's `mcp-<server>` toolsets when a
// release lists them; the Apps group draws those, from the App states Connect apps computes (lib/company-apps.mjs), so
// they are left out here and never classified twice.
/** One toolset as the page draws it. @typedef {{name:string,label:string,description:string,enabled:boolean}} Toolset */
const none=state=>({state,toolsets:null});
/** One profile's toolsets in the Engine's order: its name, its label and description as the Engine words them, and
 * whether the profile has it on. @param {any} connection @returns {Promise<{state:string,toolsets:Toolset[]|null}>} */
export async function readProfileToolsets(connection) {
 if(!agentName.test(connection.profile)) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 try {
  const read=await manage(connection,`/api/tools/toolsets${query(connection.profile)}`);
  if(!read.response.ok) return none(read.response.status===404?'failed':refusal(read.response));
  const listed=Array.isArray(read.result)?read.result:null;
  if(!listed) return none('failed');
  const seen=new Set(); const toolsets=[];
  for(const row of listed) {
   if(!row||typeof row.name!=='string'||!row.name||row.name.startsWith('mcp-')||seen.has(row.name)) continue;
   seen.add(row.name);
   toolsets.push({name:row.name,label:typeof row.label==='string'&&row.label.trim()?row.label.trim():row.name,
    description:typeof row.description==='string'?row.description.trim():'',enabled:row.enabled===true});
  }
  return {state:'found',toolsets};
 } catch { return none('unreachable'); }
}
