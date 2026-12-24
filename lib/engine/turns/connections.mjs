import { asHolder } from '../../holding.mjs';
import { appKey } from '../../app-catalogue.mjs';
import { chatOf } from './chats.mjs';
import { asked, settle } from './requests.mjs';
import { call } from './socket.mjs';

// The box a Turn's tool opens to connect an App (#4561, ADR 0083), Hermes's own connection card. Where each concern of the
// Conversation lives: docs/conversation-code.md.
//
// `manage_connections` opens one operation on the session (the pinned Engine's tui_gateway/agent_callbacks.py
// connection_callback: `connection.request`, then `connection.update` at each change, each the whole card) and holds the Turn
// until it settles, ten minutes at most (tools/connectors/run.py, operation.py). It is one more request the Turn waits on
// (requests.mjs), so the chat reads as waiting on a person and a page opened later draws the box too.
//
// Nothing here connects an App: the press runs the Apps screen's own connect (/api/company-apps), which checks the
// Administrator, and gtmworks's plugin tells the card once the profile has the App (gtmworks-plugin/app_box.py). What a page
// may do through the card is close it: "Not now", the Engine's Continue.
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
 const apps=appsOf(payload);
 if(apps.length) { asked(chat,{id:op,method:'apps',params:{apps:apps.map(one=>one.app)}}); cardMoved(chat,payload); }
 else if(chat.live) asHolder(()=>void goOn(chat,op).catch(()=>{}));
}

/** The card as it is now: once the Engine closed it, the Apps it connected. @param {any} chat @param {any} payload */
export function cardMoved(chat,payload) {
 const op=opOf(payload);
 if(op&&payload.settled_by) settle(chat,op,{connected:appsOf(payload).filter(one=>one.connected).map(one=>one.app)});
}

/** "Not now" on the box the Conversation's Turn waits on: the Turn goes on without the Apps, and the box stays in the reply.
 * @param {{conversation:string,turn:string,request:string}} which @returns {Promise<'answered'|'gone'|'taken'|'unreachable'>} */
export async function leaveApps({conversation,turn,request}) {
 const chat=chatOf(conversation); const open=chat?.requests.get(request);
 if(!chat||!open||open.turn!==turn||open.ask.kind!=='apps') return 'gone';
 if(open.claimed) return 'taken';
 if(!chat.attached||!chat.link.socket) return 'unreachable';
 open.claimed=true;
 try { await goOn(chat,request); }
 catch { open.claimed=false; return 'unreachable'; }
 // The Engine's own word that the card closed says which Apps were connected by then; this one stands if it is lost.
 settle(chat,request,{connected:[]});
 return 'answered';
}
