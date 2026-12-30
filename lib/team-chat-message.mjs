import { createHash } from 'node:crypto';

// What names one stored message of an Agent's Team chat (lib/team-chat.ts): its words, its own number, when it was written and the
// send that delivered it. Read from the Engine's row alone, so what gtmworks keeps of a message (a reaction, a mention) names it by
// the number the page draws it by, and never by its words.

/** A stored message's words, as the Engine keeps them. @param {unknown} content @returns {string} */
export const textOf=content=>{
 if(typeof content==='string') return content.toWellFormed();
 if(Array.isArray(content)) return content.flatMap(part=>part&&typeof part==='object'&&typeof part.text==='string'?[part.text]:[]).join('');
 return '';
};
const deliveryLike=/^[a-z0-9]{16,80}$/;
/** The Engine's own marker on a stored user message, from the Run that submitted it (api_server.py): the message a person sent names
 * its delivery there as `bot:<delivery_id>`. @param {object} message @returns {string|null} */
export const deliveryOf=message=>{
 const id=/** @type {{platform_message_id?:unknown}|undefined} */(message)?.platform_message_id;
 const value=typeof id==='string'?/^bot:(.+)$/.exec(id):null;
 return value&&deliveryLike.test(value[1])?value[1]:null;
};
/** @param {{timestamp?:unknown}} message @returns {string} */
export const atOf=message=>{
 const seconds=Number(message?.timestamp);
 return Number.isFinite(seconds)?new Date(seconds*1000).toISOString():new Date(0).toISOString();
};
/** One stored message's own number, stable across reads and pages as the Conversation's is (lib/conversation-messages.ts).
 * @param {{message_uid?:unknown,id?:unknown,role?:unknown,timestamp?:unknown,content?:unknown}} message @returns {number} */
export const idOf=message=>{
 const key=message?.message_uid??message?.id??`${message?.role}:${Number(message?.timestamp)||0}:${textOf(message?.content)}`;
 return Number.parseInt(createHash('sha1').update(String(key)).digest('hex').slice(0,10),16);
};
