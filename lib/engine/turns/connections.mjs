import { asHolder } from '../../holding.mjs';
import { call } from './socket.mjs';

// A connection card a Turn's tool opens (#1511). Where each concern of the Conversation lives: docs/conversation-code.md.

// On the Engine's socket, `manage_connections` opens a card for an App's sign-in on every session (the pinned Engine's
// tui_gateway/agent_callbacks.py connection_callback: a `connection.request` event) and its tool waits for the card's
// answer up to ten minutes (tools/connectors/run.py, operation.py). gtmworks draws no such card: the sign-in's link goes
// to the person in the Agent's reply, as on the Run API, where the tool has no card. So each card is answered at once
// with Continue: the tool returns, the sign-in itself goes on ("the card closed, not the authorization",
// tools/connectors/mcp.py), and gtmworks's plugin puts each waiting sign-in's link back in the tool's answer
// (lib/engine/gtmworks-plugin/connections.py `with_links`). A card read again after a reconnect is answered again; one
// already settled is refused by the Engine, and that is let be.
export function cardOpened(chat,payload) {
 const op=typeof payload?.op_id==='string'?payload.op_id:'';
 if(!op||!chat.live) return;
 asHolder(()=>void call(chat.link,'connection.respond',{owner:{type:'session',session_id:chat.live},op_id:op,result:{settled_by:'continue'}}).catch(()=>{}));
}
