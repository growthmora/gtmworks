import { chatOf } from '../../open-turns.mjs';

// Whose message the Conversation's open Turns answer (#3903): since an Administrator writes in anyone's Conversation, two
// people write on one session, and the main Agent's plugin reads a mark on that session, not on a Turn. So the Turns open at
// one time on it are one person's: another's message waits, and the mark is written or taken off for no running Turn but
// their own.
// Where each concern of the Conversation lives: docs/conversation-code.md.

/** The person whose message the Conversation's Turns answer, or undefined where this process never learned it.
 * @param {string} conversation @returns {string|undefined} */
export const turnsWriter=conversation=>chatOf(conversation)?.writer;

/**
 * Takes the Conversation's next Turn for `person`: refused (null) while a Turn of anyone else's is open, or their message is
 * on its way. The answer lets the claim go, once the message went (its Turn then holds the place) or was refused.
 * `unknown`: what is answered for open Turns whose writer this process does not know (it restarted while one ran).
 * @param {string} conversation @param {string} person @param {{unknown?:boolean}} [rule] @returns {(()=>void)|null}
 */
export function claimTurns(conversation,person,{unknown=false}={}) {
 const chat=chatOf(conversation);
 if(!chat) return ()=>{};
 const others=chat.writer===undefined?!unknown:chat.writer!==person;
 // A retry at a rate limit's reset is no open Turn here: a new message replaces it, whoever wrote it (send.mjs).
 if(others&&(chat.turn||chat.waiting.length||chat.claims.size)) return null;
 const claim={}; chat.claims.add(claim); chat.writer=person;
 return ()=>{ chat.claims.delete(claim); };
}
