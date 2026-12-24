import { asHolder } from '../../holding.mjs';
import { appKey } from '../../app-catalogue.mjs';
import { chatOf } from './chats.mjs';
import { asked, boxMoved, settle } from './requests.mjs';
import { call } from './socket.mjs';
import { pluginOffer, pluginsOffered } from '../agent-plugin-offers.mjs';
import { skillsOffered } from '../skill-offers.mjs';

// The box a Turn's tool opens for a person's press (ADR 0083), Hermes's own connection card: to connect an App (#4561) or to
// install a Skill (#4563) or a plugin (#4564). Where each concern of the Conversation lives: docs/conversation-code.md.
//
// `manage_connections` opens one operation on the session (the pinned Engine's tui_gateway/agent_callbacks.py
// connection_callback: `connection.request`, then `connection.update` at each change, each the whole card) and holds the Turn
// until it settles, ten minutes at most (tools/connectors/run.py, operation.py). It is one more request the Turn waits on
// (requests.mjs), so the chat reads as waiting on a person and a page opened later draws the box too.
//
// Nothing here connects an App or installs a Skill or a plugin: the press runs the Apps screen's own connect
// (/api/company-apps), the Skills screen's own install (/api/skill-hub) or the Agent's own (/api/agent-plugins), each of which
// checks the Administrator, and gtmworks's plugin tells the card once the profile has it (gtmworks-plugin/app_box.py,
// skill_box.py, plugin_box.py). What a page may do through the card is close it: "Not
// now", the Engine's Continue.
//
// A card for anything else is answered with Continue at once, as before the box (#1511): an earlier plugin's `authorize`,
// whose link the Agent writes in its reply.

const appsOf=payload=>(Array.isArray(payload?.targets)?payload.targets:[]).flatMap(target=>target?.kind==='mcp'&&target.action==='enable'&&appKey.test(String(target.name))
 ?[{app:String(target.name),connected:target.state==='connected'}]:[]);
const opOf=payload=>typeof payload?.op_id==='string'?payload.op_id:'';
const goOn=(chat,op)=>call(chat.link,'connection.respond',{owner:{type:'session',session_id:chat.live},op_id:op,result:{settled_by:'continue'}});

/** The card as the Engine opened it. @param {any} chat @param {any} payload */
export function cardOpened(chat,payload) {
 const op=opOf(payload); if(!op) return;
 const apps=appsOf(payload).map(one=>one.app); const skills=skillsOffered(payload).map(({id,name,description,source,check})=>({id,name,description,source,check}));
 const plugins=pluginsOffered(payload).map(pluginOffer);
 if(apps.length||skills.length||plugins.length) { asked(chat,{id:op,method:'box',params:{apps,skills,plugins}}); cardMoved(chat,payload); }
 else if(chat.live) asHolder(()=>void goOn(chat,op).catch(()=>{}));
}

/** The card as it is now: the Apps it connected, and the Skills and plugins it installed. Told at each change while the rest of
 * the card waits (#4832), however each was connected, and as its last word once the Engine closed it. @param {any} chat @param {any} payload */
export function cardMoved(chat,payload) {
 const op=opOf(payload); if(!op) return;
 const connected=[...appsOf(payload).filter(one=>one.connected).map(one=>one.app),...[...skillsOffered(payload),...pluginsOffered(payload)].filter(one=>one.installed).map(one=>one.id)];
 if(payload.settled_by) settle(chat,op,{connected}); else boxMoved(chat,op,connected);
}

/** "Not now" on the box the Conversation's Turn waits on: the Turn goes on without what it asked for, and the box stays in the reply.
 * @param {{conversation:string,turn:string,request:string}} which @returns {Promise<'answered'|'gone'|'taken'|'unreachable'>} */
export async function leaveBox({conversation,turn,request}) {
 const chat=chatOf(conversation); const open=chat?.requests.get(request);
 if(!chat||!open||open.turn!==turn||open.ask.kind!=='box') return 'gone';
 if(open.claimed) return 'taken';
 if(!chat.attached||!chat.link.socket) return 'unreachable';
 open.claimed=true;
 try { await goOn(chat,request); }
 catch { open.claimed=false; return 'unreachable'; }
 // The Engine's own word that the card closed says what was connected by then; this one stands if it is lost.
 settle(chat,request,{connected:open.ask.connected??[]});
 return 'answered';
}
