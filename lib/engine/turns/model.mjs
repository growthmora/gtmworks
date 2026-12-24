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
 * be read, so the Turn goes as it did; `unread`: the same for a retry, which then does not go.
 * `offered` (#2103): reads the provider and model pairs the Company's switched-on Providers
 * offer, from lib/provider-models.mjs. Null or absent: not read, and the Engine's own list is used. A pair it names is
 * matched by its provider too, so one of two Providers listing the same model cannot stand in for the other.
 * `reset` (#4988): the check is a rate limit's retry's, which nobody is there to press again, so it goes only on a Provider
 * known not to be switched off. `off` says whether one is, null when that cannot be read; `offered` reads the pairs, as a
 * send's does. A switch that cannot be read, or a move the Engine did not take, is `unread`. A session whose Provider is
 * switched off is never served, whatever lists its model: the Engine's own list names a switched-off Provider's models too.
 * @param {any} chat
 * @param {object} [how]
 * @param {()=>Promise<{provider:string,model:string}[]|null>} [how.offered]
 * @param {{off:(provider:string)=>Promise<boolean|null>,offered:()=>Promise<{provider:string,model:string}[]|null>}} [how.reset]
 * @param {()=>boolean} [how.still] whether the Turn this check is for is still the Conversation's; a move is not written once
 * it is not, so a canceled retry leaves no model switch behind. Defaults to always.
 * @param {import('../models.mjs').OwnProfile} [how.own] the Agent's profile as this message's send read it beside opening the
 * session (#4510); read again here when that was not just now, as while a file was put on the Engine.
 * @returns {Promise<{state:'served'|'switched'|'unknown'|'unread'}|{state:'gone',cause:'noModel'|'model'}>}
 */
export async function checkServedModel(chat,{offered:readOffered,reset,still=()=>true,own}={}) {
 const model=typeof chat.model==='string'?chat.model.trim():'';
 const unread=/** @type {const} */({state:reset?'unread':'unknown'});
 const known=typeof chat.provider==='string'&&chat.provider;
 // Whether a retry's Provider is switched off now; a send does not ask.
 const offNow=async provider=>reset?reset.off(provider).catch(()=>null):false;
 if(!chat.attached||!chat.link.socket) return unread;
 // A session that names no model has none to check; a retry's still says whose it is.
 if(!model) return known&&await offNow(known)===false?{state:'unknown'}:unread;
 const connection={...chat.link.connection,profile:chat.profile};
 const read=own&&performance.now()-own.at<ownFor?own:await readOwnProfile(connection).catch(()=>null);
 if(read?.state!=='found') return unread;
 const current=read.current;
 const lower=value=>String(value).toLowerCase();
 // A session already on the Agent's current model is the Engine's own choice: a custom endpoint or a local model may not
 // be in the Company's Provider catalog, and there is nothing to move to or refuse (#2103, the install's fake model).
 // A retry's is asked whether its Provider was switched off since, and one whose Agent moved to another Provider's model of
 // the same name is not on the Agent's model.
 if(current&&lower(current.model)===lower(model)&&!(reset&&known&&current.provider!==known)) {
  const off=await offNow(current.provider);
  if(off!==true) return off===false?{state:'served'}:unread;
 }
 /** @type {any} */ let models; /** @type {any} */ let offered;
 try { [models,offered]=await Promise.all([readModels(connection),(reset?.offered??readOffered)?.()??null]); }
 catch { return unread; }
 const pairs=Array.isArray(offered);
 if(models.state!=='found') return unread;
 // Whether a retry's session is on a switched-off Provider. One whose Provider is not known is not taken to be on any.
 const off=reset&&!known?true:await offNow(chat.provider);
 if(off===null) return unread;
 /** @type {{provider:string,model:string}[]} */ const candidates=pairs?offered:models.models;
 const has=row=>lower(row.model)===lower(model);
 const sameProvider=row=>row.provider===chat.provider;
 // The session's provider is checked when both it and the provided list name one, so a model another provider lists
 // does not keep a session on the provider that stopped serving it.
 const byProvider=pairs&&known&&candidates.some(sameProvider);
 if(!off&&(byProvider?candidates.some(row=>sameProvider(row)&&has(row)):candidates.some(has))) return {state:'served'};
 // A move names the Agent's provider exactly: a model another provider lists is not the model the Agent's provider serves.
 const currentServed=current&&candidates.some(row=>lower(row.model)===lower(current.model)&&(!pairs||row.provider===current.provider));
 if(!current||!currentServed) return {state:'gone',cause:candidates.length?'model':'noModel'};
 // The pairs name switched-on Providers alone; the Engine's own list does not, so a retry's move by it asks first.
 if(!pairs&&await offNow(current.provider)!==false) return unread;
 if(!still()) return {state:'unknown'};
 try {
  // The value as `/model` takes it. `confirm_expensive_model` is the person's press on Try again, not a pick they are
  // asked about: the Agent's model is already the one the Company chose.
  const answer=await call(chat.link,'config.set',{session_id:chat.live,key:'model',value:`${current.model} --provider ${current.provider}`,confirm_expensive_model:true});
  if(answer?.confirm_required===true) return {state:'gone',cause:'model'};
  chat.model=typeof answer?.value==='string'&&answer.value?answer.value:current.model;
  chat.provider=current.provider;
  return {state:'switched'};
 } catch { return unread; }
}
