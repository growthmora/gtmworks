// The Run behind an Agent's comment on a Plan card (#1384), as its page shows it (app/c/[slug]/plan/runs/[mention]):
// from its session's messages, oldest first, what it was asked, what it wrote, and each tool it used, by name. Nothing
// else of a message is shown: a tool's answer, the Agent's hidden thoughts and the Engine's own notes stay in the session.

/** @typedef {{kind:'asked'|'said'|'tool',text:string}} RunStep */

/** @param {unknown} content @returns {string} */
const textOf=content=>typeof content==='string'?content:Array.isArray(content)?content.map(part=>typeof part?.text==='string'?part.text:'').join(''):'';

/** The steps of a session's messages. @param {any[]} messages @returns {RunStep[]} */
export function runSteps(messages) {
 /** @type {RunStep[]} */
 const steps=[];
 for(const message of Array.isArray(messages)?messages:[]) {
  if(!message||message.display_kind==='hidden') continue;
  const text=textOf(message.content).replaceAll('\u0000','').trim();
  if(message.role==='user'&&text) steps.push({kind:'asked',text});
  if(message.role!=='assistant') continue;
  if(text) steps.push({kind:'said',text});
  for(const call of Array.isArray(message.tool_calls)?message.tool_calls:[]) {
   const name=call?.function?.name??call?.name;
   if(typeof name==='string'&&name) steps.push({kind:'tool',text:name});
  }
 }
 return steps;
}
