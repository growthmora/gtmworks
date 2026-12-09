import { readModels, readProfileModels } from '../models.mjs';
import { call } from './socket.mjs';

// The session's model when a provider stops serving it (#2103): a Turn's session keeps the model it was made with, even
// after an Administrator changes the Agent's model, so a provider that no longer offers it refuses every Turn. Before a
// Turn is sent, the session's model is checked against the models the Company's switched-on providers offer; when none
// serves it and the Agent's current model is one of them, the session is moved to it with the Engine's own `config.set`
// (as `/model` does), and a Turn the Engine runs is stashed until its next Turn as the Engine's own pending switch
// (tui_gateway/methods_config_set.py; docs/engine-probes/conversation-socket.md, section 3). A session whose model is
// still served is never moved. When not even the Agent's model is served, nothing is sent and the send says why.
// Where each concern of the Conversation lives: docs/conversation-code.md.

/**
 * The session ready to answer on a model a switched-on provider serves. `served`: the model it holds is still offered;
 * `switched`: it was moved to the Agent's current model before the Turn; `gone`: no provider serves it or the Agent's
 * model (`cause` noModel when the Company has no model at all, else model); `unknown`: the Engine or the model could not
 * be read, so the Turn goes as it did.
 * @param {any} chat
 * @returns {Promise<{state:'served'|'switched'|'unknown'}|{state:'gone',cause:'noModel'|'model'}>}
 */
export async function checkServedModel(chat) {
 const model=typeof chat.model==='string'?chat.model.trim():'';
 if(!model||!chat.attached||!chat.link.socket) return {state:'unknown'};
 const connection={...chat.link.connection,profile:chat.profile};
 /** @type {any} */ let models; /** @type {any} */ let profiles;
 try { [models,profiles]=await Promise.all([readModels(connection),readProfileModels(connection,[chat.profile])]); }
 catch { return {state:'unknown'}; }
 if(models.state!=='found'||profiles.state!=='found') return {state:'unknown'};
 const offered=new Set(models.models.map((/** @type {any} */ row)=>row.model.toLowerCase()));
 if(offered.has(model.toLowerCase())) return {state:'served'};
 const current=profiles.models?.[chat.profile];
 if(!current||!offered.has(current.model.toLowerCase())) return {state:'gone',cause:offered.size?'model':'noModel'};
 try {
  // The value as `/model` takes it. `confirm_expensive_model` is the person's press on Try again, not a pick they are
  // asked about: the Agent's model is already the one the Company chose.
  const answer=await call(chat.link,'config.set',{session_id:chat.live,key:'model',value:`${current.model} --provider ${current.provider}`,confirm_expensive_model:true});
  if(answer?.confirm_required===true) return {state:'gone',cause:'model'};
  chat.model=typeof answer?.value==='string'&&answer.value?answer.value:current.model;
  return {state:'switched'};
 } catch { return {state:'unknown'}; }
}
