import { createHash } from 'node:crypto';
import { isPrint, isRoutineId } from '../routine-print.mjs';
import sharp from 'sharp';
import { companyOf } from '../agent-reports.mjs';
import { appUrl } from '../app-origin.mjs';
import { searchFold } from '../arabic-search.mjs';
import { engineOf, serviceDb } from '../company-engine.mjs';
import { logActionFailure } from '../diagnostics.mjs';
import { companyKeyOf, profileNamed } from '../engine-caller.mjs';
import { cappedBody } from '../request-body.mjs';
import { isUuid } from '../uuid.mjs';
import { asked, shortIds } from './agent-acts.mjs';
import { tasksNamed } from './agent-joins.mjs';
import { askedOf, cut, firstOf, hasLevels, joinsIn, newOf, outlineOf, utcDay, workOf } from './agent-read.mjs';
import { mostAsked } from './clean-acts.mjs';
import { branches, inOrder, opened, take } from './doc.mjs';
import { agentWorks, joinedSince, teamChatOf, writtenIn } from './here.mjs';
import { largestImage } from './image-rules.mjs';
import { putImage, readImage } from './images.mjs';
import { readState } from './agreement.mjs';
import { joinRead } from './joins.mjs';
import { inTree } from './kinds.mjs';
import { levelled, levelOf } from './levels.mjs';
import { nudge } from './nudge.mjs';
import { given, seenIn } from './seen.mjs';
import { applyChange, listBoards, readBoard, refusal } from './server.mjs';
import { agentWords, worksOf } from './works.mjs';

// The tools an Agent draws whiteboards with (#5051, ADR 0092), asked by gtmworks's plugin (gtmworks-plugin/whiteboards.py) with its
// Company's one key. What the Agent may do is what the person whose message it answers may do: the plugin says which message
// that is, the database whose it is (public.whiteboard_for_agent), and the same function applies a change as for the page
// (./server.mjs). An Agent never shares, makes private or deletes a board: no call here does.
// In a Routine's own Run it is, on one board, what an Administrator allowed that Routine (#5427, ADR 0100): the plugin says which Routine
// and what it runs, the database at every call whether that is still allowed.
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
 // A Routine's own Run: its print as it began and as the Engine has it now, compared with the one that was allowed.
 if (by.how === 'routine' && isRoutineId(by.routine) && by.sessions.length) return { ...nobody, routine: by.routine, ...typeof by.now?.name === 'string' ? { name: by.now.name.slice(0, 200) } : {}, ...isPrint(by.print) ? { print: by.print } : {}, ...isPrint(by.now?.print) ? { now: by.now.print } : {} };
 return by.how === 'unknown' ? mixed : nobody;
}

/** The database as the Agent asks it: `rpc` what the page asks by the same names, `agents` what only an Agent's call has.
 * @param {any} service @param {Record<string,any>} who @returns {Db & {agents:(call:string,args?:object)=>Promise<{data:any,error:any}>}} */
const agentDb = (service, who) => {
 const agents = async (/** @type {string} */ call, args = {}) => { const { data, error } = await service.rpc('whiteboard_for_agent', { who, call, args }); return data?.refused ? { data: null, error: { code: '42501', message: data.refused } } : { data, error }; };
 return { agents, rpc: agents, from: table => service.from(table) };
};
/** A key as it is kept: one Agent's, for one person, on one board or for a new one, so the same word given for another is another key.
 * @param {{agent:string,person:string|null}} own @param {string} call @param {any} ask */
const keyFor = ({ agent, person }, call, { key, board }) => createHash('sha256').update(JSON.stringify([agent, person, call === 'change' ? board.toLowerCase() : null, key])).digest('hex');
/** The same ids for the same call, however often it is sent. @param {string} key */
const idsOf = key => { let at = 0; return () => { const hash = createHash('sha256').update(`${key}:${at += 1}`).digest('hex'); return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`; }; };

/** @typedef {{agent:string,person:string|null,slug:string,permission?:{writes:boolean}}} Own `permission`: a Routine's, on the board asked about
 *  @typedef {{db:ReturnType<typeof agentDb>,who:Record<string,any>,company:string,own:Own,ask:any,turn:string,session:string,service:any}} At `session`: the Engine's own session, whose Agent has been given what ./seen.mjs keeps
 *  @typedef {{status:number,body:object}|{error:any}} Said */
/** @type {Record<string,(at:At)=>Promise<Said>>} */
const calls = {
 async list({ db, company, own, session }) {
  const { data, error } = await listBoards(db, company); if (error) return { error }; for (const { id, title } of data) if (title) given(session, id, { name: title });
  return { status: 200, body: { boards: data.map((/** @type {any} */ board) => ({ ...listed(board), address: address(own.slug, board.id) })) } };
 },
 async read({ db, company, own, ask, session }) {
  const board = String(ask.board); const level = ask.level ? levelOf(ask.level) : null; if (ask.level && !level) return wrong('levelInvalid'); const stands = ask.state ? readState(ask.state) : null; if (ask.state && !stands) return wrong('stateInvalid'); const today = engineDay(ask.day);
  const read = await readBoard(db, board); if ('error' in read) return read; let state = opened(read.answer); const seen = seenIn(session, board);
  // A version that is not this board's asks for nothing new: it is read as for the first time.
  const since = Number.isSafeInteger(Number(ask.since)) && Number(ask.since) > 0 && Number(ask.since) <= state.board.seq ? Number(ask.since) : 0;
  if (since) { const news = await readBoard(db, board, since); if ('error' in news) return news; state = take(state, news.answer); }
  const all = (Array.isArray(ask.node) ? ask.node : String(ask.node ?? '').split(/[\s,;]+/)).map(String).filter(Boolean); const asked = all.slice(0, mostIds); const rest = all.slice(mostIds); const ids = asked.flatMap((/** @type {string} */ id) => named(state, id) ?? []); const gone = asked.filter((/** @type {string} */ id) => !named(state, id)); if (asked.length && !ids.length && !since) return wrong('gone', 409);
  const find = String(ask.find ?? '').trim(); const some = asked.length || find || level || stands;
  const joins = joinsIn(state, ids);
  const works = await worksFor(db, { company, person: own.person, joins, words: ids.length ? agentWords : 0 });
  const part = some ? askedOf(state, { ids, gone, find, level, stands, works, today }) : null; const news = since ? newOf(state, { since, works, today, titles: seen.upTo === since ? seen.titles : undefined }) : null;
  const told = news && part ? { outline: `${news.outline}\n${part.outline}`, cut: news.cut || part.cut, given: new Map([...news.given, ...part.given]) } : news ?? part ?? (ask.all !== true && hasLevels(state) ? firstOf(state, { works, today }) : outlineOf(state, { works, today }));
  // Only what is new since then tells of every change after it. Where more than that was not told, it is said, and asked for again from there.
  const version = state.board.seq; const upTo = seen.upTo === undefined || since && since <= seen.upTo ? version : seen.upTo;
  given(session, board, { things: told.given, name: state.board.title ?? '', upTo, ...upTo === version ? { titles: titlesOf(state) } : {} });
  const image = ids.length === 1 && !find && !level && !stands && state.things.get(ids[0])?.data.image;
  return { status: 200, body: { board: headOf(state, own.slug), outline: [told.outline, ...rest.length ? [`At most ${mostIds} ids are read in one call. Not read: ${rest.map((/** @type {string} */ id) => `[${id}]`).join(', ')}`] : [], ...upTo < version ? [missed(upTo)] : [], ...seen.upTo === undefined && !since && some ? [unknown] : [], `Version ${version}: ${later(upTo)}`].join('\n'), ...told.cut ? { cut: true } : {}, ...image ? { image } : {} } };
 },
 /** What an Administrator allowed the Routine whose Run begins, which its Agent is told then. */
 async permissions({ db }) {
  const { data, error } = await db.agents('whiteboard_permissions'); if (error) return { error };
  return { status: 200, body: { permissions: data.boards.map((/** @type {any} */ board) => ({ id: board.id, title: board.title ?? board.topic ?? '', write: board.permission.writes, ...board.permission.words ? { words: board.permission.words } : {} })), ...data.closed ? { changed: data.closed } : {} } };
 },
 /** A Routine's Run is over: what it did by a permission is written in the Activity log. */
 async ended({ db }) { const { error } = await db.agents('whiteboard_run_ended'); return error ? { error } : { status: 200, body: {} }; },
 /** An image's bytes, for the plugin to put in the work folder. */
 async image({ db, ask, service }) {
  const read = await readImage(db, { board: String(ask.board), image: String(ask.image), service }); if (!read) return wrong('gone', 404); if ('error' in read) return read;
  return { status: 200, body: { type: read.file.type, bytes: Buffer.from(await read.file.arrayBuffer()).toString('base64') } };
 },
 async make(at) {
  const { db, ask, turn } = at; const title = String(ask.title ?? '').trim(); if (!title) return wrong('noWords');
  const { data: board, error } = await db.agents('whiteboard_make', { key: `${ask.key}.made`, turn }); if (error) return { error };
  const made = await change({ ...at, ask: { board, key: ask.key, acts: [{ do: 'rename', title: levelled(title).title }, { do: 'edit', id: 'root', title }, ...ask.outline ? [{ do: 'outline', outline: ask.outline }] : [], ...Array.isArray(ask.acts) ? ask.acts : []] } }); if (!('body' in made)) return made;
  // The central topic is no change to tell, for it was named by this very call, and nothing came before it. Its id is told, for a level it was given waits for a yes as any other's (#5242).
  const { changed: named, missed: _, ...body } = /** @type {Record<string,any>} */ (made.body); return { ...made, body: { ...body, ...named?.[0] ? { central: named[0].id } : {} } };
 },
 change: at => change(at),
};
/** What the joined work is, as the person may read it; nobody's Run is told only that a node is joined.
 * @param {Db} db @param {{company:string,person:string|null,joins:string[],words?:number}} asked */
const worksFor = async (db, { company, person, joins, words = 0 }) => joins.length && person ? (await worksOf(db, { company, person, joins, words }).catch(() => null))?.works ?? Object.fromEntries(joins.map(join => [join, /** @type {const} */ ({ state: 'unread' })])) : undefined;
const address = (/** @type {string} */ slug, /** @type {string} */ board) => appUrl(`/c/${slug}/work/whiteboards/${board}`).href;
/** A board as the Agent is told of it beside others. @param {any} board */
const listed = board => ({ id: board.id, title: board.title ?? board.topic ?? '', shared: board.shared, ...board.archived ? { archived: true } : {}, ...board.mine ? { theirs: true } : {}, ...board.permission ? { permission: board.permission.writes ? 'read and write' : 'read', ...board.permission.words ? { words: board.permission.words } : {} } : {}, by: board.maker, nodes: board.nodes, changed: board.changed });
/** The day it is where the Agent is, as its Engine says it (#5241): never another than somewhere on earth has now. @param {unknown} said */
const engineDay = said => { const utc = utcDay(); return typeof said === 'string' && /^\d{4}-\d\d-\d\d$/.test(said) && Math.abs(Date.parse(said) - Date.parse(utc)) <= 86_400_000 ? said : utc; };
/** The most ids one reading takes. */
const mostIds = 50;
const missed = (/** @type {number} */ version) => `Others changed the board after version ${version}, the last you were told all of: read with since ${version} for what is new.`;
/** @param {import('./doc.mjs').State} state */
const titlesOf = state => new Map([...state.things.values()].map(({ id, data }) => [id, String(data.title ?? '')]));
/** Said where nothing is known of what this chat was told of the board, as after a restart: what is new since then cannot be told from here. */
const unknown = 'If this chat gave you an earlier version of this board, read with since that one: what came after it is not told here.';
/** Said with every version, where an Agent reads it last: a person changes the board between two messages, and nothing else tells it. */
const later = (/** @type {number} */ version) => `when a later message goes on with this board, read it with since ${version}, and in the same call with what you need of it: people change it too.`;
/** @param {import('./doc.mjs').State} state @param {any} name */
const named = (state, name) => { const id = String(name).trim().replace(/^\[|\]$/g, '').toLowerCase(); if (id === 'root') return state.board.root; const found = id.length < 8 ? [] : [...state.things.keys()].filter(one => one.startsWith(id)); return found.length === 1 ? found[0] : undefined; };
/** @param {import('./doc.mjs').State} state @param {string} slug */
const headOf = ({ board, things }, slug) => ({ id: board.id, title: board.title ?? things.get(board.root)?.data.title ?? '', shared: board.shared, ...board.archived ? { archived: true } : {}, mayChange: board.edits, address: address(slug, board.id) });

/** The board a tool is told of: by its id, its address, or its title, of those the person may read. @param {Db} db @param {string} company @param {unknown} name @returns {Promise<{id:string}|Said>} */
async function boardNamed(db, company, name) {
 const said = String(name ?? '').trim(); const id = isUuid(said) ? said : /\/whiteboards\/([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})(?![\da-f-])/i.exec(said)?.[1]; if (id) return { id: id.toLowerCase() };
 const title = searchFold(said); if (!title) return wrong('whiteboardNotFound', 404); const { data, error } = await listBoards(db, company); if (error) return { error };
 const found = data.filter((/** @type {any} */ board) => searchFold(board.title ?? board.topic ?? '') === title); if (!found.length) return wrong('whiteboardNotFound', 404); if (found.length === 1) return { id: found[0].id };
 return { status: 409, body: { error: 'whiteboardTwo', boards: found.map(listed) } };
}

/** The boards that changes asked by a title were made on, by the Turn, its words and their key: sent again, or sent after its images, a change
 * stays on its board, whatever goes by that title meanwhile. In memory, as the answers are. @type {Map<string,string>} */
const begun = new Map();
/** The answers of the changes made lately, by their key: a call sent twice is given the same one twice, also while the first is at
 * it; null for one that changed nothing, which is worked out again, for the Agent has been given what it lacked. In the web server's
 * memory alone: after a restart the second is told what it made as it is on the board now. @type {Map<string,Promise<{status:number,body:object}|null>>} */
const answers = new Map(); const mostAnswers = 1000;
/** How often a change is worked out again because the board changed while it was, and the most letters of a board one answer gives back with its refusals. */
const mostTries = 10; const mostBack = 40_000;

/** @param {At} at @returns {Promise<Said>} */
async function change(at) {
 const { db, own, ask, turn } = at; const board = String(ask.board); const key = ask.key; if (!Array.isArray(ask.acts) || !ask.acts.length || ask.acts.length > mostAsks) return wrong('nothingToDo');
 agentWorks(board, own.agent); const read = await readBoard(db, board); if ('error' in read) return read;
 const first = answers.get(key); const before = first && await first; if (before) return { ...before, body: { ...before.body, repeated: true } };
 // A key is spent once for the acts and once for the archiving, which comes after them.
 const archive = async () => { const { error } = await db.agents('whiteboard_archive', { b: board, key: `${key}.archived`, turn }); if (!error) nudge(board); return error; };
 const again = async (/** @type {import('./doc.mjs').State} */ state, /** @type {import('./agent-acts.mjs').Tasks} */ tasks) => {
  const archives = ask.acts.some((/** @type {any} */ act) => act?.do === 'archive'); const failed = archives && state.board.edits ? await archive() : null; if (failed) return { error: failed };
  return { status: 200, body: { board: { ...headOf(state, own.slug), ...archives ? { archived: true } : {} }, repeated: true, lost: 'The answer it had is not known any more: what it changed on things that were there, and what of it was refused, is not told here. Read them before you say it is done.', made: madeOf(state, asked(state, ask.acts, { newId: idsOf(key), tasks })), version: state.board.seq } };
 };
 const made = async () => {
  const { data: spent, error } = await db.agents('whiteboard_spent', { key }); if (error) return { said: { error } };
  const tasks = await tasksNamed(db, { company: at.company, person: own.person, slug: own.slug, asks: ask.acts });
  return spent ? { said: await again(opened(read.answer), tasks) } : changed(at, read.answer, { archive, again, tasks });
 };
 const once = made(); answers.set(key, once.then(({ said, kept }) => kept && 'body' in said ? said : null, () => null)); for (const old of answers.keys()) { if (answers.size <= mostAnswers) break; answers.delete(old); }
 return (await once).said;
}
/** The change itself, worked out on the board as it is when it is made: one a person changed meanwhile is read and worked out again, so
 * nothing of theirs is written over. `kept`: it is on the board, and its key is spent.
 * @param {At} at @param {import('./doc.mjs').Answer} answer @param {{archive:()=>Promise<any>,again:(state:import('./doc.mjs').State,tasks:import('./agent-acts.mjs').Tasks)=>Promise<Said>,tasks:import('./agent-acts.mjs').Tasks}} how @returns {Promise<{said:Said,kept?:boolean}>} */
async function changed({ db, company, own, ask, turn, session }, answer, { archive, again, tasks }) {
 const board = String(ask.board); const key = ask.key;
 for (let tries = 1; ; tries += 1) {
  const was = opened(answer); let state = was; if (!was.board.edits) return { said: wrong(was.board.archived ? 'whiteboardArchived' : own.permission ? 'whiteboardPermissionReads' : 'whiteboardReadOnly', 403) };
  const seen = seenIn(session, board); const came = asked(was, ask.acts, { newId: idsOf(key), writing: writtenIn(board), seen, tasks, permitted: Boolean(own.permission) }); if (came.acts.length > mostAsked) return { said: wrong('tooMuch', 413) };
  if (came.acts.length) {
   const applied = await applyChange({ ...db, rpc: (name, args) => db.rpc(name, name === 'whiteboard_apply' ? { ...args, key, turn, read: was.board.seq, ...own.permission ? { did: didOf(was, came) } : {} } : args) }, { board, acts: came.acts });
   if ('error' in applied) {
    if (refusal(applied.error)?.reason !== 'whiteboardMoved' || tries >= mostTries) return { said: applied };
    const read = await readBoard(db, board); if ('error' in read) return { said: read }; answer = read.answer; continue;
   }
   state = opened(applied.answer); if (/** @type {any} */(applied.answer).repeated) return { said: await again(state, tasks) };
  }
  if (came.archive) { const error = await archive(); if (error) return { said: { error } }; }
  // The archiving is a change of its own, after one a person may have made since: what the Agent has been told all of is then the version before both.
  const shut = came.archive ? await readBoard(db, board) : null; const version = shut && 'answer' in shut && opened(shut.answer).board.seq === state.board.seq + 1 ? state.board.seq + 1 : state.board.seq;
  agentWorks(board, own.agent);
  // What it is told here it has been given; more than an answer holds is left to a reading.
  const name = shortIds([...was.things.keys(), ...state.things.keys()]); let long = 0; /** @type {Map<string,import('./seen.mjs').Words>} */ const back = new Map();
  const works = await worksFor(db, { company, person: own.person, joins: came.refused.flatMap(one => one.joined ?? []) });
  const refused = came.refused.map(({ now, id, joined, ...said }) => {
   const one = { ...said, ...joined ? { joined: `${workOf(joined, works?.[joined])} [${joinRead(joined)?.id}]` } : {} };
   const known = back.get(id ?? ''); const more = now && Object.fromEntries(Object.entries(now).filter(([field]) => !(known && field in known))); const size = Object.entries(more ?? {}).flat().join('').length;
   if (!more || !size || long + size > mostBack) return { ...one, ...id ? { id: was.things.has(id) ? name(id) : id } : {} };
   long += size; back.set(id ?? '', { ...known, ...more }); return { ...one, ...id ? { id: name(id) } : {}, now: more };
  });
  const missing = seen.upTo !== undefined && seen.upTo < was.board.seq ? seen.upTo : undefined; const rename = back.get('')?.title ?? came.named; back.delete('');
  given(session, board, { things: [...came.seen, ...back], ...rename === undefined ? {} : { name: rename }, upTo: missing ?? version, ...missing === undefined ? { titles: titlesOf(state) } : {} });
  return {
   kept: Boolean(came.acts.length || came.archive),
   said: { status: 200, body: {
    board: { ...headOf(state, own.slug), ...came.archive ? { archived: true } : {} }, made: madeOf(state, came), ...came.altered.length ? { changed: came.altered.map(({ id, title, what }) => ({ id: name(id), title: brief(title), what: what.join(', ') })) } : {},
    ...refused.length ? { refused } : {}, ...missing !== undefined ? { missed: missed(missing) } : seen.upTo === undefined ? { missed: unknown } : {}, nodes: [...state.things.values()].filter(inTree).length, later: later(missing ?? version), version,
   } },
  };
 }
}
/** Which nodes a change adds, edits, moves and joins to a Task, by their ids alone: what the Activity log counts of a Routine's Run.
 * @param {import('./doc.mjs').State} was @param {{acts:import('./doc.mjs').Act[],altered:import('./agent-acts.mjs').Altered[]}} came */
function didOf(was, { acts, altered }) {
 const added = acts.flatMap(act => act.op === 'put' && !was.things.has(act.id) ? [act] : []); const of = (/** @type {(what:string)=>boolean} */ kind) => altered.filter(one => was.things.has(one.id) && one.what.some(kind)).map(one => one.id); const joins = 'joined to its Task';
 return { added: added.map(act => act.id), edited: of(what => what !== 'moved' && what !== joins), moved: of(what => what === 'moved'), joined: [...of(what => what === joins), ...added.filter(act => act.data?.join).map(act => act.id)] };
}
const brief = (/** @type {unknown} */ title) => cut(String(title ?? '').replace(/\s+/g, ' '), 80);
/** Every thing that was made, by the name it goes by now: the nodes in their order on the map, each with what it is under, then what was placed
 * anywhere. @param {import('./doc.mjs').State} state @param {{acts:import('./doc.mjs').Act[],made:import('./agent-acts.mjs').Made[]}} came */
function madeOf(state, { acts, made }) {
 const name = shortIds(state.things.keys()); const refs = new Map(made.map(one => [one.id, one.ref])); const own = new Set(acts.flatMap(act => act.op === 'put' && state.things.has(act.id) ? [act.id] : [])); const kids = branches(state);
 const over = new Map([...kids].flatMap(([parent, list]) => list.map(kid => [kid.id, parent]))); const inPlace = inOrder(kids, state.board.root);
 return [...inPlace.filter(id => own.has(id)), ...[...own].filter(id => !over.has(id))].map(id => { const { data } = /** @type {import('./doc.mjs').Thing} */(state.things.get(id)); return { id: name(id), ...refs.get(id) ? { ref: refs.get(id) } : {}, ...data.title ? { title: brief(data.title) } : {}, ...over.has(id) ? { under: name(over.get(id)) } : {} }; });
}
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
  // A sub-agent, and a chat that was made shorter, have a session of their own: they were not given what another was.
  const session = JSON.stringify([company, profile, typeof body.session === 'string' && sessionId.test(body.session) ? body.session : turn]);
  if (['read', 'change', 'image', 'put'].includes(body.call)) {
   const as = ['change', 'put'].includes(body.call) && typeof ask.key === 'string' && keyed.test(ask.key) ? JSON.stringify([session, turn, by, ask.board, ask.key]) : null; const was = as && begun.get(as);
   const on = was ? { id: was } : await boardNamed(db, company, ask.board); if (!('id' in on)) return 'error' in on ? refused(on.error) : said(on.status, on.body); ask.board = on.id; who.board = on.id;
   if (as) { begun.set(as, on.id); for (const old of begun.keys()) { if (begun.size <= mostAnswers) break; begun.delete(old); } }
  }
  if (['make', 'change'].includes(body.call) && !(typeof ask.key === 'string' && keyed.test(ask.key))) return said(400, { error: 'keyInvalid' });
  if (carried) {
   const put = await putImage(db, { board: ask.board, bytes, service }); if ('error' in put) return who.routine && refusal(put.error)?.reason === 'whiteboardReadOnly' ? said(403, { error: 'whiteboardPermissionReads' }) : refused(put.error);
   const { width = 320, height = 240 } = await sharp(bytes).metadata().catch(() => ({})); const by = Math.min(1, 420 / Math.max(width, height)); return said(201, { image: put.image, size: { w: Math.round(width * by), h: Math.round(height * by) } });
  }
  const call = Object.hasOwn(calls, body.call) ? calls[body.call] : null; if (!call) return said(400, { error: 'invalid' });
  const { data: own, error } = await db.agents('whiteboard_who'); if (error) return refused(error);
  if (ask.key !== undefined && ['make', 'change'].includes(body.call)) ask.key = keyFor(own, body.call, ask);
  const done = await call({ db, who, company, own, ask, turn, session, service }); return 'error' in done ? refused(done.error) : said(done.status, done.body);
 } catch (error) { return refused(error); }
}
/** @param {any} error */
function refused(error) { const known = refusal(error); if (known) return said(known.status, { error: known.reason }); logActionFailure('agent whiteboard', error); return said(503, { error: 'unavailable' }); }
