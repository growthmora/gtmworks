import { readModels, readOwnProfile } from '../models.mjs';
import { modelWords } from './chats.mjs';
import { call } from './socket.mjs';

// The session's model when a provider stops serving it (#2103): a Turn's session keeps the model it was made with, even
// after an Administrator changes the Agent's model, so a provider that no longer offers it refuses every Turn. Before a
// Turn is sent, the session's model is checked against the models the Company's switched-on providers offer; when none
// serves it and the Agent's current model is one of them, the session is moved to it with the Engine's own `config.set`
// (as `/model` does), and a Turn the Engine runs is stashed until its next Turn as the Engine's own pending switch
// (tui_gateway/methods_config_set.py; docs/engine-probes/conversation-socket.md, section 3). A session whose model is
// still served is never moved. When not even the Agent's model is served, nothing is sent and the send says why.
// A session on its Agent's current model, as nearly every one is, needs only that model's name (GET /api/profiles) and its
// Provider's switch, one read of the database (#5014): what the Providers offer is read for the others alone (#4379), and
// where that switch is off. Read for each message, it held every one for as long as the Engine took to list the models of
// a provider that does not answer. A session on another model, as one its person picked (#5604), asks for its Provider's switch alone too
// while a list read a few minutes ago named its pair (#5633).
// Where each concern of the Conversation lives: docs/conversation-code.md.

/** @typedef {{off:(provider:string)=>Promise<boolean|null>,offered:()=>Promise<{provider:string,model:string}[]|null>}} Offer */

/** The model a session was on and the one it was moved to. @typedef {{from:string,to:string}} Moved */
/** The move not told yet, told once (#5604): by the send it was made for, or by the next read of the choice where none answered it, as
 * a rate limit's retry has nobody waiting. @param {any} chat @returns {{moved?:Moved}} */
export function takeMoved(chat) { const moved=chat.modelMoved; delete chat.modelMoved; return moved?{moved}:{}; }

const ownFor=2000;
// How long a list that named a session's pair is taken to still hold it (#5633). Kept on the Conversation in this process alone
// (`confirmed`), and dropped by a pick (choice.mjs) and by a Turn that failed (events.mjs). A test shortens it.
export const listed={for:300000};
/**
 * The session ready to answer on a model a switched-on provider serves. `served`: the model it holds is still offered;
 * `switched`: it was moved to the Agent's current model before the Turn; `gone`: no provider serves it or the Agent's
 * model (`cause` noModel when the Company has no model at all, else model); `unknown`: the Engine or the model could not
 * be read, so the Turn goes as it did; `unread`: the same for a retry, which then does not go.
 * `offer` (#2103): reads of the Company's Providers, from lib/provider-models.mjs. `offered`: the provider and model pairs the
 * switched-on ones offer; null when unread, and the Engine's own list is used. A pair it names is matched by its provider
 * too, so one of two Providers listing the same model cannot stand in for the other. `off`: whether any account of one is
 * switched off, null when unread; a send asks it for a session on its Agent's current model (#5014), and where another
 * Provider's model of the same name would answer for its session's (#4996), and goes as it did when it is unread.
 * `reset` (#4988): the check is a rate limit's retry's, which nobody is there to press again, so it goes only on a Provider
 * known to be switched on, and asks `off` first. With none off it goes as a send does. With one off, only a pair of that
 * Provider and the model says another of its accounts serves it: the Engine's own list names a switched-off account's models
 * too. A switch or those pairs unread, or a move the Engine did not take, is `unread`.
 * @param {any} chat
 * @param {object} [how]
 * @param {Offer} [how.offer]
 * @param {boolean} [how.reset]
 * @param {()=>boolean} [how.still] whether the Turn this check is for is still the Conversation's; a move is not written once
 * it is not, so a canceled retry leaves no model switch behind. Defaults to always.
 * @param {import('../models.mjs').OwnProfile} [how.own] the Agent's profile as this message's send read it beside opening the
 * session (#4510); read again here when that was not just now, as while a file was put on the Engine.
 * @returns {Promise<{state:'served'|'switched'|'unknown'|'unread'}|{state:'gone',cause:'noModel'|'model'}>}
 */
export async function checkServedModel(chat,{offer,reset=false,still=()=>true,own}={}) {
 const model=typeof chat.model==='string'?chat.model.trim():'';
 if(!chat.attached||!chat.link.socket) return {state:reset?'unread':'unknown'};
 const known=typeof chat.provider==='string'&&chat.provider;
 const askedOff=async provider=>await offer?.off(provider).catch(()=>null)??null;
 // Whether a switch of a retry's Provider is off now; a send asks only below. A session that names no Provider may be on any.
 const offNow=async provider=>reset?askedOff(provider):false;
 let off=known||!reset?await offNow(chat.provider):true;
 if(off===null) return {state:'unread'};
 const unread=/** @type {const} */({state:off?'unread':'unknown'});
 // A session that names no model has none to check.
 if(!model) return unread;
 const connection={...chat.link.connection,profile:chat.profile};
 const read=own&&performance.now()-own.at<ownFor?own:await readOwnProfile(connection).catch(()=>null);
 if(read?.state!=='found') return unread;
 const current=read.current;
 const lower=value=>String(value).toLowerCase();
 // A session already on the Agent's current model is the Engine's own choice: a custom endpoint or a local model may not
 // be in the Company's Provider catalog, and there is nothing to move to or refuse (#2103, the install's fake model).
 // A retry's is so only while no switch of its Provider is off, and one whose Agent moved to another Provider's model of the
 // same name is not on the Agent's model. A send asks the switch too (#4996), also when its Agent is still on
 // that Provider (#5014): a key's is in the database alone, so the Engine would run the Turn.
 if(current&&lower(current.model)===lower(model)) {
  if(!reset) off=await askedOff(known||current.provider)===true;
  const switchedOff=reset&&!known?await offNow(current.provider):off;
  const retryElsewhere=reset&&known&&current.provider!==known;
  if(switchedOff===false&&!retryElsewhere) return {state:'served'};
 }
 const pair=known?`${lower(known)}/${lower(model)}`:'';
 if(!reset&&!off&&pair&&chat.confirmed?.pair===pair&&performance.now()-chat.confirmed.at<listed.for) {
  off=await askedOff(known)===true;
  if(!off) return {state:'served'};
 }
 /** @type {any} */ let models; /** @type {any} */ let offered;
 try { [models,offered]=await Promise.all([readModels(connection),offer?.offered()??null]); }
 catch { return unread; }
 const pairs=Array.isArray(offered);
 if(models.state!=='found'||off&&!pairs) return unread;
 /** @type {{provider:string,model:string}[]} */ const candidates=pairs?offered:models.models;
 const has=row=>lower(row.model)===lower(model);
 const sameProvider=row=>row.provider===chat.provider;
 // The session's provider is checked when both it and the provided list name one, so a model another provider lists
 // does not keep a session on the provider that stopped serving it. A Provider switched off whole is not in the pairs, and
 // neither is a custom endpoint: only the switch tells them apart (#4996), asked where the name alone would answer.
 if(!reset&&!off&&known&&pairs&&!candidates.some(sameProvider)&&candidates.some(has)) off=await askedOff(known)===true;
 const byProvider=pairs&&(off||known&&candidates.some(sameProvider));
 if(byProvider?candidates.some(row=>sameProvider(row)&&has(row)):candidates.some(has)) { if(pair) chat.confirmed={pair,at:performance.now()}; return {state:'served'}; }
 // A move names the Agent's provider exactly: a model another provider lists is not the model the Agent's provider serves.
 const currentServed=current&&candidates.some(row=>lower(row.model)===lower(current.model)&&(!pairs||row.provider===current.provider));
 if(!current||!currentServed) return {state:'gone',cause:candidates.length?'model':'noModel'};
 // The pairs name switched-on Providers alone; the Engine's own list does not, so a retry's move by it asks first.
 if(!pairs&&await offNow(current.provider)!==false) return {state:'unread'};
 if(!still()) return {state:'unknown'};
 try {
  // The value as `/model` takes it. `confirm_expensive_model` is the person's press on Try again, not a pick they are
  // asked about: the Agent's model is already the one the Company chose.
  const answer=await call(chat.link,'config.set',{session_id:chat.live,key:'model',value:modelWords(current.model,current.provider,chat.effortChosen),confirm_expensive_model:true});
  if(answer?.confirm_required===true) return {state:'gone',cause:'model'};
  chat.model=typeof answer?.value==='string'&&answer.value?answer.value:current.model;
  chat.provider=current.provider;
  chat.modelMoved={from:chat.modelMoved?.from??model,to:chat.model};
  return {state:'switched'};
 } catch { return {state:reset?'unread':'unknown'}; }
}
