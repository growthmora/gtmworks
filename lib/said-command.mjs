// A chat opened to teach an Agent (#3707, its Learning tab): the address names one of the Engine's learning commands
// (`?say=`), and the chat's box is filled with it for the person to read and send; nothing is sent for them. Only these
// are ever written: /refine reviews the chat it is sent in and saves its lessons, /learn makes a Skill from what
// follows it (a web address, a folder, notes: `about`), and /bundles lists the Agent's Skill bundles (hermes_cli/commands.py
// 158, 269, 275). Who may send each is the Conversation's own check (lib/engine-commands.mjs: a writer).
// The Routines tab adds three (#3707): /loop and /heartbeat are started for the person to finish (what to repeat and how
// often, or what to check in on), and /suggestions asks for the Engine's suggested automations (hermes_cli/commands.py).
// /loop and /heartbeat are a Manager's to send (lib/engine-commands.mjs). The Agent's Activity Conversations adds /plan
// (#4042): "Plan first" opens the chat with it started in the box for the person to send.
const aboutLongest=500;
/** @param {unknown} say @param {unknown} [about] @returns {string|null} */
export function saidCommand(say,about) {
 if(say==='refine'||say==='bundles'||say==='suggestions') return `/${say}`;
 if(say==='loop'||say==='heartbeat'||say==='plan') return `/${say} `;
 if(say!=='learn') return null;
 const what=typeof about==='string'?about.replace(/\s+/g,' ').trim().slice(0,aboutLongest):'';
 return what?`/learn ${what}`:'/learn ';
}
// The address that opens a chat with the command, from a chat's own address.
/** @param {string} href @param {'refine'|'learn'|'bundles'|'loop'|'heartbeat'|'suggestions'|'plan'} say @param {string} [about] */
export function sayHref(href,say,about) {
 const query=new URLSearchParams({say});
 if(say==='learn'&&about?.trim()) query.set('about',about.trim().slice(0,aboutLongest));
 return `${href}${href.includes('?')?'&':'?'}${query}`;
}
