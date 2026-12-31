// Who stopped a Turn (#2082) or answered its prompt (#2083), written by the server alone (the service role, as the browser's
// routes hold it) once the route checked the Member: the one record of it, so the write is tried again a few times, and one that
// could not be kept is logged by name, as a message's writer is (lib/conversation-writers.mjs): the page draws the Engine's line
// with no name beside it, and nothing else would say why (#4455).
import { logActionFailure } from './diagnostics.mjs';

/** How long before each next try (ms), once more each time: a test shortens it. */
export const keptAgain={ms:200};

/** @param {{rpc:(name:string,args:Record<string,unknown>)=>PromiseLike<{error:any}>}} server
 * @param {'write_team_chat_stop'|'write_team_chat_answer'} write @param {()=>Record<string,unknown>} argsNow asked at each try, so a length of time in them is the one of that try (#5828) */
export async function keptByServer(server,write,argsNow) {
 let refused='';
 for(let attempt=0;attempt<3;attempt++) {
  const {error}=await server.rpc(write,argsNow());
  if(!error) return;
  refused=error.code||error.message||'unknown error';
  await new Promise(resolve=>setTimeout(resolve,keptAgain.ms*(attempt+1)));
 }
 logActionFailure('conversation',new Error(`${write} not recorded: ${refused}`));
}
