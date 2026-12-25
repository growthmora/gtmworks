import { randomUUID } from 'node:crypto';

// A tool call a rule of the Engine's holds (#5144): its own text of it stops at 600 characters, and the plugin holds the whole.
/** What a stand-in tool's `approval` answers, and a Team chat's `approvals`. @param {string} tool @param {Record<string,unknown>} args */
export const heldCall=(tool,args)=>{
 const text=JSON.stringify(args);
 return {command:`${tool} ${text.length>600?`${text.slice(0,600)}… (${text.length} chars)`:text}`,description:`approvals.tools rule "mcp__*" asks before this call; approving covers only these exact arguments`,
  pattern_key:`tool_policy:${tool}:${randomUUID()}`,call:{tool,args:Object.entries(args).map(([name,value])=>[name,typeof value==='string'?value:JSON.stringify(value)])}};
};
