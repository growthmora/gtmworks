import { holderAddress } from '../../holding.mjs';
import { askHolder } from '../../open-turns-read.mjs';
import { askedRowWait, within } from './asked-row.mjs';
import { chatOf, nextWrite } from './chats.mjs';
import { cancelRetry } from './retry.mjs';
import { starting } from './events.mjs';
import { letGo } from './send.mjs';
import { call } from './socket.mjs';

// Stop (#1753): the Conversation's running Turn stopped with the Engine's own stop.
// Where each concern of the Conversation lives: docs/conversation-code.md.

/** The Conversation's running Turn stopped with the Engine's own stop. A stop that names its Turn (`turn`) stops only
 * that one: the Engine's stop takes whichever Turn runs now, so a Turn that ended while the stop was on its way leaves the
 * one begun since running. One sent and not begun yet, its Agent still starting, is stopped too (#4183): the Engine lets it go
 * with an `error` event and no end, so its end is told here. @param {{conversation:string,turn?:string}} stop
 * @returns {Promise<'stopped'|'notRunning'|'unreachable'>} */
export async function stopTurn({conversation,turn}) {
 // A page's Server Action runs in the process of its own build, which may have given the Turns to another (#4494).
 const holder=holderAddress();
 if(holder) return await askHolder(holder,{ask:'stop',conversation,turn})??'unreachable';
 const chat=chatOf(conversation);
 // A retry waiting for its reset is the open Turn until it is sent: its stop is its Cancel, and nothing reaches the Engine.
 if(chat?.retry&&!chat.turn&&!chat.waiting.length&&(turn===undefined||turn===chat.retry.turn)) return cancelRetry(chat)?'stopped':'notRunning';
 const target=chat&&(chat.turn??starting(chat));
 if(!target||turn!==undefined&&target!==turn) return 'notRunning';
 // The Turn's row, still being read as it began, is waited for a moment (#1739), as a Team chat's Stop does: its end names it, and
 // its stop is marked by it.
 if(chat.rowRead?.turn===target) {
  await within(chat.rowRead.read,askedRowWait.ms,undefined);
  if((chat.turn??starting(chat))!==target) return 'notRunning';
 }
 if(!chat.attached||!chat.link.socket) return 'unreachable';
 const stopping={turn:target,at:nextWrite()};
 chat.stopping=stopping;
 // Kept until the stopped Turn ends (`ended`), whichever of the stop's answer and the Turn's end comes first.
 try { await call(chat.link,'session.interrupt',{session_id:chat.live}); }
 catch { if(chat.stopping===stopping) chat.stopping=null; return 'unreachable'; }
 // The Engine lets go of the messages queued behind the Turn with it (`_interrupt_session_turn` clears its queue), those
 // sent before the stop.
 letGo(chat,'stopped',stopping.at);
 // One that never began has ended with them: nothing of it is left to stop.
 if(chat.stopping===stopping&&chat.turn!==target) chat.stopping=null;
 return 'stopped';
}
