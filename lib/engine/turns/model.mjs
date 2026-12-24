import { readModels, readOwnProfile } from '../models.mjs';
import { call } from './socket.mjs';

// The session's model when a provider stops serving it (#2103): a Turn's session keeps the model it was made with, even
// after an Administrator changes the Agent's model, so a provider that no longer offers it refuses every Turn. Before a
// Turn is sent, the session's model is checked against the models the Company's switched-on providers offer; when none
// serves it and the Agent's current model is one of them, the session is moved to it with the Engine's own `config.set`
// (as `/model` does), and a Turn the Engine runs is stashed until its next Turn as the Engine's own pending switch
// (tui_gateway/methods_config_set.py; docs/engine-probes/conversation-socket.md, section 3). A session whose model is
// still served is never moved. When not even the Agent's model is served, nothing is sent and the send says why.
// A session on its Agent's current model, as nearly every one is, needs only that model's name (GET /api/profiles): what the
// Providers offer is read for the others alone (#4379). Read for each message, it held every one for as long as the
// Engine took to list the models of a provider that does not answer.
// Where each concern of the Conversation lives: docs/conversation-code.md.

const ownFor=2000;
/**
 * The session ready to answer on a model a switched-on provider serves. `served`: the model it holds is still offered;
 * `switched`: it was moved to the Agent's current model before the Turn; `gone`: no provider serves it or the Agent's
 * model (`cause` noModel when the Company has no model at all, else model); `unknown`: the Engine or the model could not
 * be read, so the Turn goes as it did; `unread`, only with `unasked`: what the switched-on Providers offer was not read,
 * so nothing was moved and the Turn waits for a person's press.
 * `chat.offered` (#2103, the send's `offered`): reads the provider and model pairs the Company's switched-on Providers
 * offer, from lib/provider-models.mjs. Null or absent: not read, and the Engine's own list is used. A pair it names is
 * matched by its provider too, so one of two Providers listing the same model cannot stand in for the other.
 * @param {any} chat
 * @param {object} [on]
 * @param {()=>boolean} [on.still] whether the Turn this check is for is still the Conversation's; a move is not written once
 * it is not, so a canceled retry leaves no model switch behind. Defaults to always.
 * @param {import('../models.mjs').OwnProfile} [on.own] the Agent's profile as this message's send read it beside opening the
 * session (#4510); read again here when that was not just now, as while a file was put on the Engine.
 * @param {boolean} [on.unasked] nobody is there to press for this Turn, as for a rate limit's retry: the Engine's own list,
 * which names a provider an Administrator switched off too, never stands in for the offer (#4494). A process that took the
 * Conversation over has no person's sign-in to read the offer with.
 * @returns {Promise<{state:'served'|'switched'|'unknown'|'unread'}|{state:'gone',cause:'noModel'|'model'}>}
 */
export async function checkServedModel(chat,{still=()=>true,own,unasked=false}={}) {
 const model=typeof chat.model==='string'?chat.model.trim():'';
 if(!model||!chat.attached||!chat.link.socket) return {state:'unknown'};
 const connection={...chat.link.connection,profile:chat.profile};
 const read=own&&performance.now()-own.at<ownFor?own:await readOwnProfile(connection).catch(()=>null);
 if(read?.state!=='found') return {state:'unknown'};
 const current=read.current;
 const lower=value=>String(value).toLowerCase();
 // A session already on the Agent's current model is the Engine's own choice: a custom endpoint or a local model may not
 // be in the Company's Provider catalog, and there is nothing to move to or refuse (#2103, the install's fake model).
 if(current&&lower(current.model)===lower(model)) return {state:'served'};
 /** @type {any} */ let models; /** @type {any} */ let offered;
 try { [models,offered]=await Promise.all([readModels(connection),chat.offered?.()??null]); }
 catch { return {state:unasked?'unread':'unknown'}; }
 if(unasked&&!Array.isArray(offered)) return {state:'unread'};
 if(models.state!=='found') return {state:'unknown'};
 const pairs=Array.isArray(offered);
 /** @type {{provider:string,model:string}[]} */ const candidates=pairs?offered:models.models;
 const has=row=>lower(row.model)===lower(model);
 const sameProvider=row=>row.provider===chat.provider;
 // The session's provider is checked when both it and the provided list name one, so a model another provider lists
 // does not keep a session on the provider that stopped serving it.
 const byProvider=pairs&&typeof chat.provider==='string'&&chat.provider&&candidates.some(sameProvider);
 if(byProvider?candidates.some(row=>sameProvider(row)&&has(row)):candidates.some(has)) return {state:'served'};
 // A move names the Agent's provider exactly: a model another provider lists is not the model the Agent's provider serves.
 const currentServed=current&&candidates.some(row=>lower(row.model)===lower(current.model)&&(!pairs||row.provider===current.provider));
 if(!current||!currentServed) return {state:'gone',cause:candidates.length?'model':'noModel'};
 if(!still()) return {state:'unknown'};
 try {
  // The value as `/model` takes it. `confirm_expensive_model` is the person's press on Try again, not a pick they are
  // asked about: the Agent's model is already the one the Company chose.
  const answer=await call(chat.link,'config.set',{session_id:chat.live,key:'model',value:`${current.model} --provider ${current.provider}`,confirm_expensive_model:true});
  if(answer?.confirm_required===true) return {state:'gone',cause:'model'};
  chat.model=typeof answer?.value==='string'&&answer.value?answer.value:current.model;
  chat.provider=current.provider;
  return {state:'switched'};
 } catch { return {state:'unknown'}; }
}
