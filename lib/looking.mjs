// Who has which chat with an Agent open and visible now (#5081): while a person looks at a chat in any browser, its answer is
// told to none of theirs (lib/agent-answer-push.mjs). A page says so while it shows the chat, again and again, and once when
// it no longer does (app/use-looking.ts, api/looking).
//
// Kept in the memory of the process that holds (lib/holding.mjs), which every `/api/` request reaches, and given with its Turns
// to one that takes over (lib/takeover.mjs). It is about people, it is worth nothing a minute later, and a restart that loses it
// is mended by each page's next word, so no row holds it. It is in the browser's bundle too, so it imports nothing.

/** How often a page that shows a chat says so, and how long its word is good for, in ms: one word may be lost. */
export const lookEvery=20_000;
export const lookingFor=50_000;
// More tabs of one person on one chat than this are not told apart: the oldest word is let go.
const mostTabs=20;
// Nor are more chats than this kept at once in the whole install.
const mostChats=20000;

/** By person and chat, the last word of each of their tabs. @type {Map<string,Map<string,{at:number,looking:boolean,heard:number}>>} */
const words=/** @type {any} */(globalThis)[Symbol.for('gtmworks.looking')]??=new Map();
const counts=(/** @type {{heard:number}} */ said,/** @type {number} */ now)=>now<said.heard+lookingFor;
const place=(/** @type {string} */ person,/** @type {string} */ chat)=>`${person} ${chat}`.toLowerCase();

/** One word of a tab. `chat`: the Conversation, or for a Team chat its Agent. `at` grows with each word of the tab, so one that
 * was overtaken on its way changes nothing. @param {{person:string,chat:string,tab:string,at:number,looking:boolean}} word @param {number} [now] */
export function looks({person,chat,tab,at,looking},now=Date.now()) {
 // Words too old to count go, those that said a chat was hidden among them.
 for(const [key,tabs] of words) { for(const [id,said] of tabs) if(!counts(said,now)) tabs.delete(id); if(!tabs.size) words.delete(key); }
 const key=place(person,chat); const tabs=words.get(key)??new Map(); const before=tabs.get(tab);
 if(before&&before.at>=at) return;
 tabs.delete(tab); tabs.set(tab,{at,looking,heard:now});
 if(tabs.size>mostTabs) tabs.delete(tabs.keys().next().value);
 words.set(key,tabs);
 if(words.size>mostChats) words.delete(words.keys().next().value);
}
/** Whether the person has the chat open and visible in any browser. @param {string} person @param {string} chat @param {number} [now] */
export const isLooking=(person,chat,now=Date.now())=>[...words.get(place(person,chat))?.values()??[]].some(said=>said.looking&&counts(said,now));

/** What this process knows, for one that takes over; and what another knew, in the place of this one's own. */
export const giveLooking=()=>words;
/** @param {ReturnType<typeof giveLooking>|undefined} given absent from a process of a build before it */
export function takeLooking(given) { words.clear(); for(const [key,tabs] of given??[]) words.set(key,tabs); }
/** For a test. */
export const forgetLooking=()=>words.clear();
