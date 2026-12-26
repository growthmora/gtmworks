import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { companyOf } from '../agent-reports.mjs';
import { appUrl } from '../app-origin.mjs';
import { engineOf, serviceDb } from '../company-engine.mjs';
import { logActionFailure } from '../diagnostics.mjs';
import { companyKeyOf, profileNamed } from '../engine-caller.mjs';
import { cappedBody } from '../request-body.mjs';
import { isUuid } from '../uuid.mjs';
import { asked, shortIds } from './agent-acts.mjs';
import { joinsIn, outlineOf } from './agent-read.mjs';
import { mostAsked } from './clean-acts.mjs';
import { opened } from './doc.mjs';
import { agentWorks, joinedSince, teamChatOf, writtenIn } from './here.mjs';
import { largestImage } from './image-rules.mjs';
import { putImage, readImage } from './images.mjs';
import { inTree } from './kinds.mjs';
import { levelled } from './levels.mjs';
import { nudge } from './nudge.mjs';
import { applyChange, listBoards, readBoard, refusal } from './server.mjs';
import { worksOf } from './works.mjs';

// The tools an Agent draws whiteboards with (#5051, ADR 0092), asked by gtmworks's plugin (gtmworks-plugin/whiteboards.py) with its
// Company's one key. What the Agent may do is what the person whose message it answers may do: the plugin says which message
// that is, the database whose it is (public.whiteboard_for_agent), and the same function applies a change as for the page
// (./server.mjs). An Agent never shares, makes private or deletes a board: no call here does.
/** @typedef {import('./server.mjs').Db} Db */
const sessionId = /^[\w.:-]{1,200}$/; const keyed = /^[\w.:-]{8,128}$/; const messageUid = /^[\w.:-]{1,200}$/; const largestAsk = 1024 * 1024; const mostAsks = 200;
const said = (/** @type {number} */ status, /** @type {object} */ body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const wrong = (/** @type {string} */ reason, status = 400) => ({ status, body: { error: reason } });

/** Who the tool is used for, as the plugin tells it: the chat's session and the ones it goes on from, and the message this Turn answers.
 * @param {any} by @param {string} profile @returns {Record<string,any>|null} */
export function whoOf(by, profile) {
 if (!by || typeof by !== 'object' || !Array.isArray(by.sessions) || by.sessions.length > 200 || !by.sessions.every((/** @type {any} */ one) => typeof one === 'string' && sessionId.test(one))) return null;
 const nobody = { sessions: by.sessions, asked: false }; const began = Number(by.began) || 0;
 // Words another person put into the Turn since it began take its writer's right off it, for the Agent answers both. Whose a board
 // made there would be cannot be told, so none is (`mixed`), nor for a Team chat's message that names nobody.
 const mixed = { ...nobody, mixed: true };
 // A private Conversation: its message by its row and its uid, whose writer the database knows.
 if (by.how === 'person') return joinedSince(by.sessions, null, began) ? mixed : { sessions: by.sessions, asked: true, ...Number.isSafeInteger(by.row) ? { row: by.row } : {}, ...typeof by.uid === 'string' && messageUid.test(by.uid) ? { uid: by.uid } : {} };
 // A Team chat: the author gtmworks gave the message when it sent it (lib/team-chat-writer.mjs).
 if (by.how === 'writer' && isUuid(by.writer)) return joinedSince([teamChatOf(profile)], by.writer, began) ? mixed : { person: by.writer.toLowerCase() };
 return by.how === 'unknown' ? mixed : nobody;
}

/** The database as the Agent asks it: `rpc` what the page asks by the same names, `agents` what only an Agent's call has.
 * @param {any} service @param {Record<string,any>} who @returns {Db & {agents:(call:string,args?:object)=>Promise<{data:any,error:any}>}} */
const agentDb = (service, who) => {
 const agents = async (/** @type {string} */ call, args = {}) => { const { data, error } = await service.rpc('whiteboard_for_agent', { who, call, args }); return { data, error }; };
 return { agents, rpc: agents, from: table => service.from(table) };
};
/** A key as it is kept: one Agent's, for one person, on one board or for a new one, so the same word given for another is another key.
 * @param {{agent:string,person:string|null}} own @param {string} call @param {any} ask */
const keyFor = ({ agent, person }, call, { key, board }) => createHash('sha256').update(JSON.stringify([agent, person, call === 'change' ? board.toLowerCase() : null, key])).digest('hex');
/** The same ids for the same call, however often it is sent. @param {string} key */
const idsOf = key => { let at = 0; return () => { const hash = createHash('sha256').update(`${key}:${at += 1}`).digest('hex'); return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`; }; };

/** @typedef {{db:ReturnType<typeof agentDb>,who:Record<string,any>,company:string,own:{agent:string,person:string|null,slug:string},ask:any,turn:string,service:any}} At @typedef {{status:number,body:object}|{error:any}} Said */
/** @type {Record<string,(at:At)=>Promise<Said>>} */
const calls = {
 async list({ db, company, own }) {
  const { data, error } = await listBoards(db, company); if (error) return { error };
  return { status: 200, body: { boards: data.map((/** @type {any} */ board) => ({ id: board.id, title: board.title ?? board.topic ?? '', shared: board.shared, ...board.archived ? { archived: true } : {}, ...board.mine ? { theirs: true } : {}, by: board.maker, nodes: board.nodes, changed: board.changed, address: address(own.slug, board.id) })) } };
 },
 async read({ db, company, own, ask }) {
  const read = await readBoard(db, String(ask.board)); if ('error' in read) return read; const state = opened(read.answer); const node = ask.node ? named(state, ask.node) : undefined; if (ask.node && !node) return wrong('gone', 409);
  const joins = joinsIn(state, node);
  // Nobody's Run is told only that a node is joined.
  const works = joins.length && own.person ? (await worksOf(db, { company, person: own.person, joins }).catch(() => null))?.works : undefined;
  const { outline, cut } = outlineOf(state, { node, works }); const image = node && state.things.get(node)?.data.image;
  return { status: 200, body: { board: headOf(state, own.slug), outline, ...cut ? { cut: true } : {}, ...image ? { image } : {} } };
 },
 /** An image's bytes, for the plugin to put in the work folder. */
 async image({ db, ask, service }) {
  const read = await readImage(db, { board: String(ask.board), image: String(ask.image), service }); if (!read) return wrong('gone', 404); if ('error' in read) return read;
  return { status: 200, body: { type: read.file.type, bytes: Buffer.from(await read.file.arrayBuffer()).toString('base64') } };
 },
 async make(at) {
  const { db, ask, turn } = at; const title = String(ask.title ?? '').trim(); if (!title) return wrong('noWords');
  const { data: board, error } = await db.agents('whiteboard_make', { key: `${ask.key}.made`, turn }); if (error) return { error };
  return change({ ...at, ask: { board, key: ask.key, acts: [{ do: 'rename', title: levelled(title).title }, { do: 'edit', id: 'root', title }, ...ask.outline ? [{ do: 'outline', outline: ask.outline }] : [], ...Array.isArray(ask.acts) ? ask.acts : []] } });
 },
 change: at => change(at),
};
const address = (/** @type {string} */ slug, /** @type {string} */ board) => appUrl(`/c/${slug}/work/whiteboards/${board}`).href;
/** @param {import('./doc.mjs').State} state @param {any} name */
const named = (state, name) => { const id = String(name).trim().replace(/^\[|\]$/g, '').toLowerCase(); if (id === 'root') return state.board.root; const found = id.length < 8 ? [] : [...state.things.keys()].filter(one => one.startsWith(id)); return found.length === 1 ? found[0] : undefined; };
/** @param {import('./doc.mjs').State} state @param {string} slug */
const headOf = ({ board, things }, slug) => ({ id: board.id, title: board.title ?? things.get(board.root)?.data.title ?? '', shared: board.shared, ...board.archived ? { archived: true } : {}, mayChange: board.edits, address: address(slug, board.id) });

/** @param {At} at @returns {Promise<Said>} */
async function change({ db, own, ask, turn }) {
 const board = String(ask.board); const key = ask.key; if (!Array.isArray(ask.acts) || !ask.acts.length || ask.acts.length > mostAsks) return wrong('nothingToDo');
 agentWorks(board, own.agent); const read = await readBoard(db, board); if ('error' in read) return read; let state = opened(read.answer);
 const { data: spent, error: unread } = await db.agents('whiteboard_spent', { key }); if (unread) return { error: unread };
 // A key is spent once for the acts and once for the archiving, which comes after them.
 const archive = async () => { const { error } = await db.agents('whiteboard_archive', { b: board, key: `${key}.archived`, turn }); if (!error) nudge(board); return error; };
 if (spent) {
  const archives = ask.acts.some((/** @type {any} */ act) => act?.do === 'archive'); const failed = archives && state.board.edits ? await archive() : null; if (failed) return { error: failed };
  return { status: 200, body: { board: { ...headOf(state, own.slug), ...archives ? { archived: true } : {} }, repeated: true, made: madeOf(state, asked(opened(read.answer), ask.acts, { newId: idsOf(key) }).made) } };
 }
 if (!state.board.edits) return wrong(state.board.archived ? 'whiteboardArchived' : 'whiteboardReadOnly', 403);
 const came = asked(state, ask.acts, { newId: idsOf(key), writing: writtenIn(board) }); if (came.acts.length > mostAsked) return wrong('tooMuch', 413);
 let { refused } = came;
 if (came.acts.length) {
  const applied = await applyChange({ ...db, rpc: (name, args) => db.rpc(name, name === 'whiteboard_apply' ? { ...args, key, turn } : args) }, { board, acts: came.acts }); if ('error' in applied) return applied;
  // What somebody deleted between the read and the change is not there to be changed.
  state = opened(applied.answer); const gone = came.acts.flatMap(act => act.op === 'patch' && !state.things.has(act.id) && read.answer.items.some(item => item.id === act.id) ? [act.id] : []); const names = shortIds(read.answer.items.map(item => item.id));
  refused = [...refused, ...[...new Set(gone)].map(id => ({ ask: 0, reason: 'gone', id: names(id) }))];
 }
 if (came.archive) { const error = await archive(); if (error) return { error }; }
 agentWorks(board, own.agent);
 return { status: 200, body: { board: { ...headOf(state, own.slug), ...came.archive ? { archived: true } : {} }, made: madeOf(state, came.made), ...refused.length ? { refused } : {}, nodes: [...state.things.values()].filter(inTree).length } };
}
/** What was made, by the names it goes by now. @param {import('./doc.mjs').State} state @param {import('./agent-acts.mjs').Made[]} made */
const madeOf = (state, made) => { const name = shortIds(state.things.keys()); return made.filter(one => state.things.has(one.id)).map(one => ({ ...one, id: name(one.id) })); };

/** One call of the plugin's: `{call,by,turn,ask}` as JSON, or an image's bytes with the same in a header.
 * @param {Request} request @param {{service?:any,engine?:(company:string)=>Promise<any>}} [given] */
export async function agentWhiteboardAnswer(request, { service = serviceDb(), engine = company => engineOf(company) } = {}) {
 if (!companyKeyOf(request.headers)) return said(401, { error: 'noKey' });
 if (!service) return said(503, { error: 'unavailable' });
 try {
  const company = await companyOf(service, request.headers, engine); if (!company) return said(403, { error: 'whiteboardNotAnAgent' });
  const carried = request.headers.get('x-gtmworks-whiteboard'); const bytes = await cappedBody(request, carried ? largestImage : largestAsk); if (!bytes) return said(413, { error: 'tooMuch' });
  let body; try { body = JSON.parse(carried ? Buffer.from(carried, 'base64url').toString('utf8') : new TextDecoder().decode(bytes)); } catch { return said(400, { error: 'invalid' }); }
  const profile = profileNamed(request.headers) ?? ''; const by = whoOf(body?.by, profile); const ask = body?.ask && typeof body.ask === 'object' ? body.ask : {}; const turn = String(body?.turn ?? '');
  if (!by || !sessionId.test(turn)) return said(400, { error: 'invalid' });
  const who = { company, profile, ...by }; const db = agentDb(service, who);
  if (['read', 'change', 'image', 'put'].includes(body.call) && !isUuid(ask.board)) return said(404, { error: 'whiteboardNotFound' });
  if (['make', 'change'].includes(body.call) && !(typeof ask.key === 'string' && keyed.test(ask.key))) return said(400, { error: 'keyInvalid' });
  if (carried) {
   const put = await putImage(db, { board: ask.board, bytes, service }); if ('error' in put) return refused(put.error);
   const { width = 320, height = 240 } = await sharp(bytes).metadata().catch(() => ({})); const by = Math.min(1, 420 / Math.max(width, height)); return said(201, { image: put.image, size: { w: Math.round(width * by), h: Math.round(height * by) } });
  }
  const call = Object.hasOwn(calls, body.call) ? calls[body.call] : null; if (!call) return said(400, { error: 'invalid' });
  const { data: own, error } = await db.agents('whiteboard_who'); if (error) return refused(error);
  if (ask.key !== undefined && ['make', 'change'].includes(body.call)) ask.key = keyFor(own, body.call, ask);
  const done = await call({ db, who, company, own, ask, turn, service }); return 'error' in done ? refused(done.error) : said(done.status, done.body);
 } catch (error) { return refused(error); }
}
/** @param {any} error */
function refused(error) { const known = refusal(error); if (known) return said(known.status, { error: known.reason }); logActionFailure('agent whiteboard', error); return said(503, { error: 'unavailable' }); }
