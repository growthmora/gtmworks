import { add } from './events.mjs';
import { followTurns } from './read.mjs';

// The served model (#1753): which provider and model answered a finished Turn, as its settled session says.
// Where each concern of the Conversation lives: docs/conversation-code.md.

// The provider and model a settled session's info names, as the `served` event of the Turn that just ended.
export const servedBy=(chat,turn,info)=>{
 const provider=typeof info?.provider==='string'?info.provider.trim():''; const model=typeof info?.model==='string'?info.model.trim():'';
 if(provider&&model) add(chat,{turn,kind:'served',served:{provider,model}});
};
/**
 * How a Turn ended and the model that served it, once it has: `served` is the provider and model the Engine reports as a
 * finished Turn settles, null when it reported none (a Turn that did not finish, or no report within `wait` ms after its
 * end). Null when this process lets the Conversation go first, or `signal` ends the wait.
 * @param {string} conversation @param {string} turn @param {{signal?:AbortSignal,wait?:number}} [options]
 * @returns {Promise<{outcome:'done'|'stopped'|'failed'|'unknown',served:{provider:string,model:string}|null}|null>}
 */
export async function turnSettled(conversation,turn,{signal,wait=10000}={}) {
 if(signal?.aborted) return null;
 const stop=new AbortController();
 const abort=()=>stop.abort(); signal?.addEventListener('abort',abort,{once:true});
 let outcome=/** @type {'done'|'stopped'|'failed'|'unknown'|null} */(null); let timer;
 try {
  for await(const event of followTurns(conversation,0,stop.signal)) {
   if(event.turn!==turn) continue;
   if(event.kind==='served') return {outcome:outcome??'done',served:event.served};
   if(event.kind==='end') {
    outcome=event.outcome;
    if(outcome!=='done') return {outcome,served:null};
    timer=setTimeout(abort,wait); timer.unref?.();
   }
  }
  return outcome?{outcome,served:null}:null;
 } finally { clearTimeout(timer); signal?.removeEventListener('abort',abort); }
}
