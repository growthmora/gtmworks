import { agentTarget } from './agent-gate.mjs';
import { isUuid } from './uuid.mjs';

// The Engine's own tools an Agent runs with (#2514), for its page in Settings › Agents › Tools and skills: the toolsets
// the Engine lists for the Agent's own profile, On first and then Off, each in the Engine's order. A view: gtmworks keeps
// no copy, switches none (ADR 0020, ADR 0033) and reads only what the person may see (the database says which Agents).
// Whether a keyed tool can run now is not said here: the pinned Engine has no route for it (#2518, #1132).
// null when the person does not see the Agent; the Engine that cannot be read is its state with no list, so the group
// draws its own error line while every other part of the page draws.
/** @param {any} db @param {{company:string,agent:string}} request
 * @returns {Promise<{state:string,toolsets:{name:string,label:string,description:string,enabled:boolean}[]|null}|null>} */
export async function readAgentToolsets(db,{company,agent}) {
 if(!isUuid(company)||!isUuid(agent)) return null;
 const target=await agentTarget(db,company,agent);
 if(target.state==='noAgent') return null;
 if(target.state!=='found') return {state:target.state,toolsets:null};
 const read=await target.engine.toolsets.read();
 if(read.state!=='found'||!read.toolsets) return {state:read.state,toolsets:null};
 return {state:'found',toolsets:[...read.toolsets.filter(toolset=>toolset.enabled),...read.toolsets.filter(toolset=>!toolset.enabled)]};
}
