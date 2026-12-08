// What the socket holder (lib/engine/turns.mjs, #1473) keeps in this process's memory, in a module of its own with no
// import and outside the Engine's driver, so a screen's code that reads an Agent's face (lib/agent-face-states.ts) reads
// the Turns open now without bundling the holder's socket. Only the holder writes it.

/** @type {{links:Map<string,any>,chats:Map<string,any>,opening:Map<string,Promise<unknown>>,starting:Map<string,number>,of:Map<string,{company:string,agent:string}>}} */
export const held=/** @type {any} */(globalThis)[Symbol.for('gtmworks.conversationTurns')]??=({links:new Map(),chats:new Map(),opening:new Map(),starting:new Map(),of:new Map()});
// The Company and the Agent of each Conversation an act named, kept as long as the Conversation is. A process that kept
// the holder's state from before #1485 (a dev server's reload) has no `of` yet.
held.of??=new Map();
// A process that kept the holder's state from before #1946 has no `starting` yet.
held.starting??=new Map();

/** Marks a Conversation as opening from before the Engine's session is asked for, so a read meanwhile is told no message
 * rather than asking for the id gtmworks chose, which the Engine does not hold (#1946). Counted: the mark and the open
 * overlap, and two tabs may send at once. @param {string} conversation */
export const startingTurn=conversation=>held.starting.set(conversation,(held.starting.get(conversation)??0)+1);
/** @param {string} conversation */
export const startedTurn=conversation=>{ const left=(held.starting.get(conversation)??0)-1; if(left>0) held.starting.set(conversation,left); else held.starting.delete(conversation); };

/** The Conversation as the holder keeps it, or null. @param {string} conversation */
export const chatOf=conversation=>held.chats.get(conversation)??null;

/** Whether the Conversation's running Turn waits on its person now: a question (clarify) or an approval the Engine asked
 * that has not settled (the holder keeps a request only while it waits, #1484). @param {string} conversation */
export const turnWaits=conversation=>{ const chat=held.chats.get(conversation); return !!chat?.turn&&chat.requests.size>0; };

/** The Company's Conversations with a Turn open now (or a send the Engine has not begun), each with its Agent (#1485):
 * what an Agent's face reads of Turns, with no Engine call. A face shows "working" for a Turn that asks too, as for a Run
 * that asks (agent_face_states waits only on keys); the list's status reads `turnWaits`.
 * @param {string} company @returns {{conversation:string,agent:string}[]} */
export const openTurnsOf=company=>[...held.chats.entries()].flatMap(([conversation,chat])=>{
 const of=held.of.get(conversation);
 return of?.company===company&&(chat.turn||chat.waiting.length)?[{conversation,agent:of.agent}]:[];
});
