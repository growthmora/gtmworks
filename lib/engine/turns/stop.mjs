import { chatOf, nextWrite } from './chats.mjs';
import { cancelRetry } from './retry.mjs';
import { letGo } from './send.mjs';
import { call } from './socket.mjs';

// Stop (#1753): the Conversation's running Turn stopped with the Engine's own stop.
// Where each concern of the Conversation lives: docs/conversation-code.md.

/** The Conversation's running Turn stopped with the Engine's own stop. A stop that names its Turn (`turn`) stops only
 * that one: the Engine's stop takes whichever Turn runs now, so a Turn that ended while the stop was on its way leaves the
 * one begun since running. @param {{conversation:string,turn?:string}} stop
 * @returns {Promise<'stopped'|'notRunning'|'unreachable'>} */
export async function stopTurn({conversation,turn}) {
 const chat=chatOf(conversation);
 // A retry waiting for its reset is the open Turn until it is sent: its stop is its Cancel, and nothing reaches the Engine.
 if(chat?.retry&&!chat.turn&&!chat.waiting.length&&(turn===undefined||turn===chat.retry.turn)) return cancelRetry(chat)?'stopped':'notRunning';
 if(!chat?.turn||turn!==undefined&&chat.turn!==turn) return 'notRunning';
 if(!chat.attached||!chat.link.socket) return 'unreachable';
 const stopping={turn:chat.turn,at:nextWrite()};
 chat.stopping=stopping;
 // Kept until the stopped Turn ends (`ended`), whichever of the stop's answer and the Turn's end comes first.
 try { await call(chat.link,'session.interrupt',{session_id:chat.live}); }
 catch { if(chat.stopping===stopping) chat.stopping=null; return 'unreachable'; }
 // The Engine lets go of the messages queued behind the Turn with it (`_interrupt_session_turn` clears its queue), those
 // sent before the stop.
 letGo(chat,'stopped',stopping.at);
 return 'stopped';
}
