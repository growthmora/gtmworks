// What the socket holder (lib/engine/turns.mjs, #1473) keeps in this process's memory, in a module of its own with no
// import and outside the Engine's driver, so a screen's code that reads an Agent's face (lib/agent-face-states.ts) reads
// the Turns open now without bundling the holder's socket. Only the holder writes it.

/** @type {{links:Map<string,any>,chats:Map<string,any>,opening:Map<string,Promise<unknown>>,of:Map<string,{company:string,agent:string}>}} */
export const held=/** @type {any} */(globalThis)[Symbol.for('gtmworks.conversationTurns')]??=({links:new Map(),chats:new Map(),opening:new Map(),of:new Map()});
// The Company and the Agent of each Conversation an act named, kept as long as the Conversation is.
held.of??=new Map();

/** Whether the Conversation's running Turn waits on its person now: a question (clarify) or an approval the Engine asked
 * and has neither had answered nor withdrawn. @param {string} conversation */
export const turnWaits=conversation=>{ const chat=held.chats.get(conversation); return !!chat?.turn&&chat.requests.size>0; };

/** The Company's Conversations with a Turn open now (or a send the Engine has not begun), each with its Agent and whether
 * it waits on its person (#1485): what an Agent's face and the list's status read of Turns, with no Engine call.
 * @param {string} company @returns {{conversation:string,agent:string,waiting:boolean}[]} */
export const openTurnsOf=company=>[...held.chats.entries()].flatMap(([conversation,chat])=>{
 const of=held.of.get(conversation);
 return of?.company===company&&(chat.turn||chat.waiting.length)?[{conversation,agent:of.agent,waiting:turnWaits(conversation)}]:[];
});
