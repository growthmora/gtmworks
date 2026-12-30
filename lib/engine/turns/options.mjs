import { knownEffort } from '../../engine-effort.mjs';
import { readOffered } from '../models.mjs';
import { chatOf } from './chats.mjs';
import { openTurns } from './open.mjs';
import { call, NotSent, Refused } from './socket.mjs';

// A Conversation's own options and context (#3707 closing slice; design-reference-layout/app/ag-gauge and "This chat's
// options"): the session's model, how much it thinks, fast mode, whether its reasoning shows, and what the Engine counts in
// the chat's context. The Engine keeps all of them per session (`config.set` model/fast/reasoning; `session.usage` and
// `session.context_breakdown`), so nothing is written to the Agent's profile or to config.yaml. Where each concern of the Conversation lives:
// docs/conversation-code.md.

/** @typedef {import('../models.mjs').Offered} Offered */
/** @param {any} raw */
function usageOf(raw) {
 const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
 const input = count(raw?.input), output = count(raw?.output);
 const used = count(raw?.context_used), max = count(raw?.context_max) && raw.context_max > 0 ? raw.context_max : null;
 const percent = max !== null && used !== null ? Math.max(0, Math.min(100, Math.round(used / max * 100))) : (typeof raw?.context_percent === 'number' && Number.isFinite(raw.context_percent) ? Math.max(0, Math.min(100, Math.round(raw.context_percent))) : null);
 return {
  ...(input !== null ? { input } : {}), ...(output !== null ? { output } : {}),
  ...(max !== null && used !== null ? { context: { used, max, percent, ...(raw.context_estimated === true ? { estimated: true } : {}) } } : {}),
  ...(typeof raw?.model === 'string' && raw.model ? { model: raw.model.slice(0, 200) } : {}),
 };
}
// How often a session whose agent the Engine is still building is asked for its context, and how long between two asks.
export const contextBuild = { asks: 5, wait: 500 };
/**
 * What the Engine counts in the session (#5521). `session.usage` carries the context only once the session made a model
 * call since the Engine opened it; before that the Engine's own breakdown of the session says it, mostly as an estimate.
 * The Engine builds a resumed session's agent behind its answer, and until then the breakdown's window is 0. A chat with
 * no turn holds the system prompt and the tools alone: its `conversation` is 0, and it has no context to show.
 * @param {any} chat
 */
async function readUsage(chat) {
 const raw = await call(chat.link, 'session.usage', { session_id: chat.live });
 const usage = usageOf(raw);
 if (usage.context) return usage;
 try {
  for (let ask = 1; ask <= contextBuild.asks; ask++) {
   if (ask > 1) await new Promise(resolve => { setTimeout(resolve, contextBuild.wait).unref?.(); });
   const counted = await call(chat.link, 'session.context_breakdown', { session_id: chat.live });
   if (!(counted?.context_max > 0)) continue;
   const hasTurns = Array.isArray(counted.categories) && counted.categories.some(row => row?.id === 'conversation' && row.tokens > 0);
   const { context } = usageOf(counted);
   return hasTurns && context ? { ...usage, context } : usage;
  }
 } catch { /* The options are still read: only the gauge is left out. */ }
 return usage;
}
// How often a session is asked whether its agent is built, and how long between two asks: `asks` before a change that
// needs the agent, `reading` before its effort is read, which the models list waits behind and so must not wait as long
// for an agent that is never built. A resumed session's build took 4 s on an idle Engine.
export const agentBuild = { asks: 30, reading: 12, wait: 500 };
/**
 * Whether the session's agent is built. A session resumed a moment ago builds it behind the resume's answer (the Engine's
 * `context_max` is 0 until then). Until it is built, `config.get` names the Agent's effort, not the session's, and an
 * effort or fast mode chosen then is overwritten by what the session's stored row holds, which the build takes.
 * @param {any} chat @param {number} [asks]
 */
export async function built(chat, asks = agentBuild.asks) {
 for (let ask = 1; ask <= asks; ask++) {
  if (ask > 1) await new Promise(resolve => { setTimeout(resolve, agentBuild.wait).unref?.(); });
  // Refused, it counted what a built agent holds, and could not.
  const counted = await call(chat.link, 'session.context_breakdown', { session_id: chat.live }).catch(error => { if (error instanceof Refused) return { context_max: 1 }; throw error; });
  if (counted?.context_max > 0) return true;
 }
 return false;
}
/**
 * How much the session thinks before it replies (`config.get` reasoning: the session's own choice, else the Agent's). Its
 * `session.info` does not name it in every state, so it is asked.
 * @param {any} chat
 */
async function readEffort(chat) {
 try {
  if (!await built(chat, agentBuild.reading)) return;
  const effort = knownEffort((await call(chat.link, 'config.get', { session_id: chat.live, key: 'reasoning' }))?.value);
  if (effort) chat.reasoningEffort = effort;
 } catch { /* The other options are still read: the last one heard of is kept. */ }
}
/** @param {any} chat */
export function optionsOf(chat) {
 return { model: chat.model || null, provider: chat.provider || null, fast: chat.fast === true,
  showReasoning: chat.showReasoning === true, reasoningEffort: typeof chat.reasoningEffort === 'string' ? chat.reasoningEffort : '' };
}
/** The live session's chat, opened for reading if the Conversation has a stored session and none is held. @param {any} connection @param {string} conversation @param {string|null} session @param {any} of */
export async function attached(connection, conversation, session, of) {
 let chat = chatOf(conversation);
 if (chat?.attached && chat.link.socket) return chat;
 if (!session) return null;
 const opened = await openTurns(connection, { conversation, session, resumeOnly: true, ...(of ? { of } : {}) });
 if (opened.state !== 'open') return null;
 chat = chatOf(conversation);
 return chat?.attached && chat.link.socket ? chat : null;
}

/**
 * A Conversation's options, token use and the models its Agent may run on (#3707): read from the live session with
 * `session.usage` (and `session.context_breakdown`, readUsage), and with `models` the profile's own model list, which costs the Engine more than the rest together and
 * only the open options draw, `offered` keeping those the Company's switched-on Providers offer (#5604). `notOpen` when the Conversation has no session to read.
 * @param {{address:string,key:string,managementAddress?:string,profile:string}} connection
 * @param {{conversation:string,session:string|null,of?:{company:string,agent:string},models?:boolean,offered?:Offered}} asked
 * @returns {Promise<{state:'found',options:object,usage:object,models:import('../models.mjs').OfferedModel[]}|{state:'notOpen'|'refused'|'unreachable'}>}
 */
export async function readOptions(connection, { conversation, session, of = undefined, models: listed = false, offered = rows => rows }) {
 const chat = await attached(connection, conversation, session, of).catch(() => null);
 if (!chat) return { state: 'notOpen' };
 try {
  const [usage, models] = await Promise.all([
   // The effort is drawn only in the open options, as the models are.
   readUsage(chat).then(async counted => { if (listed) await readEffort(chat); return counted; }),
   listed ? readOffered({ ...chat.link.connection, profile: chat.profile }, offered) : null,
  ]);
  return { state: 'found', options: optionsOf(chat), usage,
   models: models ?? [] };
 } catch (error) { return { state: error instanceof Refused ? 'refused' : 'unreachable' }; }
}

/**
 * Change one option of a Conversation's own session (#3707): its fast mode, or whether its reasoning shows; its model and thinking
 * level are choice.mjs's. Nothing is written to the Agent's profile; config.set with the session id keeps the Engine's
 * setting on the session alone.
 * @param {{address:string,key:string,managementAddress?:string,profile:string}} connection
 * @param {{conversation:string,session:string|null,of?:{company:string,agent:string},key:'fast'|'reasoning',value:unknown}} asked
 * @returns {Promise<{state:'saved',options:object}|{state:'invalid'|'notOpen'|'refused'|'unreachable'}>}
 */
export async function setOption(connection, { conversation, session, of = undefined, key, value }) {
 const chat = await attached(connection, conversation, session, of).catch(() => null);
 if (!chat) return { state: 'notOpen' };
 try {
  if (key === 'fast') {
   if (typeof value !== 'boolean') return { state: 'invalid' };
   if (!await built(chat)) return { state: 'unreachable' };
   const answer = await call(chat.link, 'config.set', { session_id: chat.live, key: 'fast', value: value ? 'on' : 'off' });
   chat.fast = answer?.value === 'fast' || answer?.value === 'ultrafast' || answer?.value === 'priority' || value;
   return { state: 'saved', options: optionsOf(chat) };
  }
  if (key === 'reasoning') {
   if (typeof value !== 'boolean') return { state: 'invalid' };
   const answer = await call(chat.link, 'config.set', { session_id: chat.live, key: 'reasoning', value: value ? 'show' : 'hide' });
   chat.showReasoning = answer?.value === 'show' || value;
   return { state: 'saved', options: optionsOf(chat) };
  }
  return { state: 'invalid' };
 } catch (error) {
  if (error instanceof Refused) return { state: error.code === 4002 ? 'invalid' : 'refused' };
  if (error instanceof NotSent) return { state: 'unreachable' };
  return { state: 'unreachable' };
 }
}
