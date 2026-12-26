import { createHash } from 'node:crypto';

// The whiteboard tools of gtmworks's plugin as the fake Engine runs them (#5051): the same calls of gtmworks's own route that
// lib/engine/gtmworks-plugin/whiteboards.py makes, so a browser spec's board is drawn by the real server under the real right.
// The tools themselves are tested in plugin-whiteboards.test.mjs, and on the pinned Engine in docs/engine-probes/whiteboards.md.
const calls = { whiteboard_list: 'list', whiteboard_read: 'read', whiteboard_make: 'make', whiteboard_change: 'change' };
/** Whether a tool is one of them. @param {string} name */
export const isWhiteboardTool = name => Object.hasOwn(calls, name);
/** Whose right a Turn has, as gtmworks-plugin/askers.py says it: the author a Team chat's message was sent with, or the message
 * answered in a private Conversation. @param {{sessions:string[],author?:string|null,row?:number|null,uid?:string|null,began:number}} turn */
export const askedBy = ({ sessions, author, row, uid, began }) => {
 const writer = /^gtmworks:([0-9a-f-]{36}):/.exec(author ?? '')?.[1];
 return writer ? { how: 'writer', writer, sessions, began } : row || uid ? { how: 'person', row: row ?? null, uid: uid ?? null, sessions, began } : { how: 'nobody', sessions, began };
};
/** One use of a tool: its answer, as the plugin gives it. @param {string} name @param {Record<string,any>} args
 * @param {{address:string,key:string,profile:string,turn:string,by:{sessions?:string[]},session?:string}} run `session`: the Engine's session, the Turn's own when none is named */
export async function whiteboardTool(name, args, { address, key, profile, turn, by, session = by.sessions?.[0] }) {
 const same = `auto:${createHash('sha256').update(JSON.stringify([turn, name, args])).digest('hex').slice(0, 48)}`;
 const { id, ...asked } = args; const ask = name === 'whiteboard_read' ? { ...asked, node: id } : { ...args, key: args.key ?? same };
 const answer = await fetch(`${address}/api/agent-whiteboards`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'x-gtmworks-profile': profile, 'content-type': 'application/json' }, body: JSON.stringify({ call: calls[/** @type {keyof typeof calls} */ (name)], ask, by, turn, session }) });
 const read = await answer.json().catch(() => null);
 return answer.ok ? { success: true, ...(read.board && /make|change/.test(name) ? { whiteboard: read.board.id } : {}), ...read } : { success: false, error: read?.error ?? String(answer.status) };
}
