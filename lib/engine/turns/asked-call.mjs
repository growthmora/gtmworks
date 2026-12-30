import { engineRequest } from '../transport.mjs';
import { boundedJson } from '../wire.mjs';

// The whole call a Permission request asks about (#5144): a rule of the Engine's `approvals.tools` holds a tool call for a
// person and shows its arguments as JSON cut at 600 characters, so what is being allowed can be past the cut. gtmworks's plugin
// holds the arguments, redacted, while the request is open (gtmworks-plugin/asked_calls.py), and they are read from it here with
// the request. Nothing of them is kept in gtmworks's database.
// Where each concern of the Conversation lives: docs/conversation-code.md.

/** How long the read holds a card back; past it the card shows the Engine's own text. */
const callRead={ms:3000};
const byRule=/^approvals\.tools rule /, invoked=/^(\S+) \{/, cutShort=/… \(\d+ chars\)$/;

/** The tool a rule of the Engine's holds for a person, or '' for any other request. @param {{description:string,command:string}} asked */
export const heldTool=({description,command})=>byRule.test(description)?invoked.exec(command)?.[1]??'':'';
/** Whether the Engine's own text of a call stops before its end. @param {string} command */
const isCut=command=>cutShort.test(command);
/** The request with the Engine's own text, marked when that stops early. @template {{command:string}} T @param {T} ask @returns {T&{cut?:true}} */
export const inEngineWords=ask=>isCut(ask.command)?{...ask,cut:/** @type {const} */(true)}:ask;

// Only an argument's name begins a line: a value's own lines are set in and an odd name is quoted, so none reads as one more argument.
/** @param {[string,string][]} args */
const written=args=>args.map(([name,value])=>`${/^[\w.-]+$/.test(name)?name:JSON.stringify(name)}: ${value.replace(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/g,'\n  ')}`).join('\n');

/** An open request's call, its arguments one to a line; null when the Engine cannot say it. A private Conversation's Turn runs in
 * the management process and a Team chat's in the gateway (`team`), and each holds its own.
 * @param {any} connection @param {string} request the Engine's id of it @param {string} tool @param {boolean} team @returns {Promise<string|null>} */
export async function readAskedCall(connection,request,tool,team) {
 try {
  const response=await engineRequest(connection,{listener:team?'api':'management',path:`${team?'/gtmworks':'/api/plugins/gtmworks'}/asked-call?${new URLSearchParams({request})}`,deadline:callRead.ms,now:true});
  const call=/** @type {any} */(await boundedJson(response))?.call;
  if(!response.ok||call?.tool!==tool) return null;
  // Its redaction left no list of arguments: the text of them all.
  if(typeof call.text==='string') return call.text;
  if(!Array.isArray(call.args)||!call.args.every((/** @type {any} */ row)=>Array.isArray(row)&&typeof row[0]==='string'&&typeof row[1]==='string')) return null;
  return written(call.args);
 } catch { return null; }
}
