import { i18n } from './i18n.mjs';
import { isolated } from '../addons/plan-board/public/page/note-words.js';
import { serviceDb } from './company-engine.mjs';
import { isLooking } from './looking.mjs';
import { pushInstall, pushToBrowsers } from './push-devices.mjs';
import { sameName } from './business-lines-skill.mjs';
import { citesOf } from './cites.mjs';
import { mentionName, mentionPieces } from './team-chat-marks.mjs';
import { atOf, deliveryOf, idOf } from './team-chat-message.mjs';

// The Members a message of an Agent's Team chat mentions (#5084): whom it may mention, checked as it is sent (lib/team-chat.ts), and
// who is told once the message is in the chat. gtmworks keeps one row for a message and a person, who by whom and whether they saw it
// (public.team_chat_mentions), and no word of the chat: the bell draws a person's lines from the rows (app/shell-mentions.tsx).
//
// A person is told by a push to every browser they turned on, which can be read on a locked phone: it holds who mentioned them and in
// which Agent's Team chat, and nothing of the message. Each browser's one switch covers it; there is no other.

/** The most Members one message mentions. */
export const mentionsMost=20;
/** A Member a message of the chat may mention. @typedef {{person:string,name:string,username:string|null}} Reader */

/** The Members who may read the Agent's Team chat, asked in the session of one who may write in it; null when they could not be read.
 * One with no name yet can be mentioned by none. @param {any} db @param {{company:string,agent:string}} chat @returns {Promise<Reader[]|null>} */
export async function teamChatReaders(db,{company,agent}) {
 const {data,error}=await db.rpc('team_chat_readers',{c:company,agent});
 return error||!Array.isArray(data)?null:data.filter((/** @type {Reader} */ one)=>mentionName(one.name));
}

/** The people a send names, as the message carries them to the Agent, each with their username where another Member has the same
 * name. Null when one of them is no Member who may read the chat now, or the message's own words do not hold their "@name".
 * @param {Reader[]} readers @param {{message:string,people:readonly string[]}} send @returns {import('./team-chat-marks.mjs').Mentioned[]|null} */
export function mentionedIn(readers,{message,people}) {
 const found=people.map(person=>readers.find(one=>one.person===person));
 const mentions=found.flatMap(one=>one?[{name:mentionName(one.name),
  ...(one.username&&readers.filter(each=>sameName(each.name)===sameName(one.name)).length>1?{ref:one.username}:{})}]:[]);
 const said=new Set(mentionPieces(citesOf(message).words,mentions).map(piece=>typeof piece==='string'?-1:piece.at));
 return mentions.length===people.length&&mentions.every((_,at)=>said.has(at))?mentions:null;
}

/** Which of the page's messages mention the reader, and which of each one's mentions is theirs.
 * @param {any} db @param {{company:string,agent:string,messages:number[]}} page @returns {Promise<Map<number,number>>} */
export async function ownMentions(db,{company,agent,messages}) {
 if(!messages.length) return new Map();
 const {data,error}=await db.rpc('team_chat_mentions_of',{c:company,agent,messages});
 return new Map(error||!Array.isArray(data)?[]:data.map((/** @type {{message:unknown,place:unknown}} */ row)=>[Number(row.message),Number(row.place)]));
}

/**
 * Keeps the mentions of a message now in the chat, and tells each person it is new to. False when the chat does not hold the message
 * yet, or could not be read: it is asked again. Who may still be told is the database's to say, as the row is written.
 * @param {any} engine the Agent's own @param {{company:string,agent:string,person:string,delivery:string,mentions:readonly string[]}} sent
 * `person`: who wrote it; `delivery`: the Engine's id of the send, which the stored message carries
 * @param {{db?:any,tell?:typeof pushMention,now?:()=>number}} [options] @returns {Promise<boolean>}
 */
export async function keepMentions(engine,{company,agent,person,delivery,mentions},{db=serviceDb(),tell=pushMention,now=Date.now}={}) {
 const chat=await engine.botChat.held();
 if(chat.state!=='found'||!chat.session) return false;
 const at=await engine.sessions.find(chat.session,(/** @type {any} */ message)=>message?.role==='user'&&deliveryOf(message)===delivery);
 if(at.state!=='found') return false;
 const message=idOf(at.message);
 const {data,error}=await db.rpc('write_team_chat_mentions',{c:company,agent,message,at:atOf(at.message),writer:person,people:mentions,looking:mentions.filter(one=>isLooking(one,agent,now()))});
 if(error) throw new Error(`write_team_chat_mentions: ${error.message||'unknown error'}`);
 // The rows are kept: a push that fails is not sent again, as the bell says it (lib/agent-answer-push.mjs).
 await Promise.all((/** @type {string[]} */(data??[])).map(one=>tell({company,person:one,agent,message,by:person},{db})
  .catch(failure=>console.error('A mention was not told to its person:',failure?.message||'unknown error'))));
 return true;
}

/** One mention told on its person's browsers, opening the chat at the message. Answers how many push services took it.
 * @param {{company:string,person:string,agent:string,message:number,by:string}} mention
 * @param {{db?:any,install?:ReturnType<typeof pushInstall>,send?:import('./push-devices.mjs').Send,pause?:number}} [options] */
export async function pushMention({company,person,agent,message,by},{db=serviceDb(),install=pushInstall(),send,pause}={}) {
 if(!install||!db) return 0;
 const {data,error}=await db.rpc('team_chat_mention_browsers',{c:company,p:person,agent,writer:by});
 if(error) throw new Error(`team_chat_mention_browsers: ${error.message||'unknown error'}`);
 const to=/** @type {{slug:string,agent:string,by:string,browsers:import('./push-devices.mjs').Browser[]}|null} */(data);
 if(!to) return 0;
 const {t}=i18n();
 return pushToBrowsers(db,{company,person,browsers:to.browsers,install,send,pause},{what:'A mention',title:isolated(to.by),body:t('agentToldMention',isolated(to.agent)),
  open:`/c/${to.slug}/team/${agent}?message=${message}`,tag:`mention-${agent}-${message}`,neutral:t('agentToldMentionNeutral')});
}
