// What the socket holder (lib/engine/turns.mjs, #1473) keeps in this process's memory, in a module of its own with no
// import and outside the Engine's driver, so a screen's code that reads an Agent's face (lib/agent-face-states.ts) reads
// the Turns open now without bundling the holder's socket. Only the holder writes it.

/** @type {{links:Map<string,any>,chats:Map<string,any>,opening:Map<string,Promise<unknown>>,sending:Map<string,number>,of:Map<string,{company:string,agent:string,team?:boolean}>,teamWaits:Map<string,string>,teamRuns:Map<string,string>,watches?:Map<string,any>}} */
export const held=/** @type {any} */(globalThis)[Symbol.for('gtmworks.conversationTurns')]??=({links:new Map(),chats:new Map(),opening:new Map(),sending:new Map(),of:new Map()});
// The Company and the Agent of each Conversation an act named, kept as long as the Conversation is. A process that kept
// the holder's state from before #1485 (a dev server's reload) has no `of` yet.
held.of??=new Map();
// The sends still opening their Conversation's session (#1921): a process from before it has none yet.
held.sending??=new Map();
// The Agents whose Team chat has a message sent from here waiting for a person now, each with its Company, as
// lib/team-chat-told.mjs last read them from the Engine (#5081): such a wait needs no page on the chat.
held.teamWaits??=new Map();
// The same read says which of those messages the Engine is running now: a Turn no page is on is work all the same.
held.teamRuns??=new Map();
/** @param {string} agent @param {string} company @param {boolean} waits */
export const teamWait=(agent,company,waits)=>{ if(waits) held.teamWaits.set(agent,company); else held.teamWaits.delete(agent); };
/** @param {string} agent @param {string} company @param {boolean} runs */
export const teamRun=(agent,company,runs)=>{ if(runs) held.teamRuns.set(agent,company); else held.teamRuns.delete(agent); };
/** What this process read of the messages it follows, dropped as another process follows them. */
export const forgetTeamWaits=()=>{ held.teamWaits.clear(); held.teamRuns.clear(); };
/** The Company's Agents whose Team chat runs a message sent from here, for their faces and their Stop. Not Turns, as
 * above. @param {string} company @returns {string[]} */
export const teamRunsOf=company=>[...held.teamRuns].flatMap(([agent,of])=>of===company?[agent]:[]);
/** The Company's Agents whose Team chat asks a person now, for their faces: those above, and those of a chat a page is on
 * that asks. Not Turns: what stops, counts or names a Turn reads `openTurnsOf` alone. @param {string} company @returns {string[]} */
export const teamWaitsOf=company=>[...new Set([
 ...[...held.teamWaits].flatMap(([agent,of])=>of===company?[agent]:[]),
 ...[...held.chats].flatMap(([key,chat])=>{ const of=held.of.get(key); return of?.team&&of.company===company&&chat.turn&&chat.requests.size?[of.agent]:[]; }),
])];

/** The Conversation as the holder keeps it, or null. @param {string} conversation */
export const chatOf=conversation=>held.chats.get(conversation)??null;

/** Whether the Conversation's running Turn waits on its person now: a question (clarify) or an approval the Engine asked
 * that has not settled (the holder keeps a request only while it waits, #1484). @param {string} conversation */
export const turnWaits=conversation=>{ const chat=held.chats.get(conversation); return !!chat?.turn&&chat.requests.size>0; };

/** The Company's Conversations with a Turn open now (or a send the Engine has not begun), each with its Agent (#1485):
 * what an Agent's face reads of Turns, with no Engine call. A face shows "working" for a Turn that asks too, as for a Run
 * that asks (agent_face_states waits only on keys); the list's status reads `turnWaits`.
 * `since` is when the open Turn began (ms), null for a send the Engine has not begun. `team` marks a Turn of an Agent's Team
 * chat (#2081), whose key is no Conversation's id: the Agent is working all the same, and the Turn is no one's private one.
 * @param {string} company @returns {{conversation:string,agent:string,since:number|null,team:boolean}[]} */
export const openTurnsOf=company=>[...held.chats.entries()].flatMap(([conversation,chat])=>{
 const of=held.of.get(conversation);
 return of?.company===company&&(chat.turn||chat.waiting.length)?[{conversation,agent:of.agent,since:chat.turn?chat.turnSince??null:null,team:of.team===true}]:[];
});
