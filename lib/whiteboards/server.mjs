import { isUuid } from '../uuid.mjs';
import { cleanActs } from './clean-acts.mjs';
import { nudge } from './nudge.mjs';

// The one place on the server a whiteboard is read and changed (#5050, ADR 0091): the page's routes come here, and so do the
// tools of an Agent (./agent.mjs), each with the database session of the person it is done for. What a kind may hold is said by the
// kind (./kinds.mjs); who may do what is said by the database's functions (public.whiteboard_…), which every call ends in.
/** @typedef {import('./doc.mjs').Act} Act @typedef {import('./doc.mjs').Answer} Answer */
/** @typedef {{rpc:(name:string,args?:object)=>PromiseLike<{data:any,error:any}>,from:(table:string)=>any}} Db */

/** What a refusal of the database's is to the page: its word and the answer's status; null for a fault. @param {any} error @returns {{reason:string,status:number}|null} */
export function refusal(error) {
 const reason = /\bwhiteboard[A-Z][A-Za-z]+/.exec(String(error?.message ?? ''))?.[0]; const code = String(error?.code ?? '');
 if (code === 'P0002') return { reason: 'whiteboardNotFound', status: 404 };
 if (code === '42501') return { reason: reason ?? 'whiteboardReadOnly', status: 403 };
 if (code === '55000' || code === '54000') return { reason: reason ?? 'whiteboardInvalid', status: 409 };
 // A value the tables refuse: not of its type, or against a check.
 return /^2[23]/.test(code) ? { reason: 'whiteboardInvalid', status: 400 } : null;
}

/** @param {Db} db @param {string} board @param {number} [since] @returns {Promise<{answer:Answer}|{error:any}>} */
export async function readBoard(db, board, since = 0) {
 const { data, error } = await db.rpc('whiteboard_changes', { b: board, since });
 return error ? { error } : { answer: data };
}

/** Changes a board for the person `db` belongs to, and tells every page that has it open. The answer holds what changed on it
 * after `since`, theirs and anybody's. @param {Db} db @param {{board:string,acts:unknown,since?:number}} change @returns {Promise<{answer:Answer}|{error:any}>} */
export async function applyChange(db, { board, acts, since = 0 }) {
 const invalid = { error: { code: '22023', message: 'whiteboardInvalid' } };
 // The kinds of the things whose words or parent change, for a patch names none.
 const asked = Array.isArray(acts) ? acts.slice(0, 500).flatMap(act => act?.op === 'patch' && (act.set?.data || act.set?.parent) && isUuid(act.id) ? [String(act.id).toLowerCase()] : []) : [];
 /** @type {Map<string,string>} */ const kinds = new Map();
 if (asked.length) {
  const { data, error } = await db.rpc('whiteboard_kinds', { b: board, ids: asked });
  if (error) return { error };
  for (const [id, kind] of Object.entries(data ?? {})) kinds.set(id, String(kind));
 }
 const kept = cleanActs(acts, id => kinds.get(id.toLowerCase()));
 if (!kept) return invalid;
 if (!kept.length) return readBoard(db, board, since);
 const { data, error } = await db.rpc('whiteboard_apply', { b: board, acts: kept, since });
 if (error) return { error };
 nudge(board); return { answer: data };
}

/** The boards of a Company a person may see. @param {Db} db @param {string} company */
export const listBoards = (db, company) => db.rpc('whiteboard_list', { c: company });
/** A new board, private to who makes it: its id. @param {Db} db @param {string} company */
export const makeBoard = (db, company) => db.rpc('whiteboard_make', { c: company });
/** A copy of a board, private to who makes it: its id. @param {Db} db @param {string} board @param {string} name */
export const copyBoard = (db, board, name) => db.rpc('whiteboard_copy', { b: board, name });

/** What is done to a whole board, told to every page that has it open. @type {Record<string,(db:Db,board:string)=>PromiseLike<{error:any}>>} */
const wholes = {
 share: (db, board) => db.rpc('whiteboard_share', { b: board, on_company: true }), private: (db, board) => db.rpc('whiteboard_share', { b: board, on_company: false }),
 archive: (db, board) => db.rpc('whiteboard_archive', { b: board, away: true }), restore: (db, board) => db.rpc('whiteboard_archive', { b: board, away: false }),
 delete: (db, board) => db.rpc('whiteboard_delete', { b: board }),
};
/** @param {Db} db @param {string} board @param {unknown} what @returns {Promise<{error:any}>} */
export async function changeWhole(db, board, what) {
 if (typeof what !== 'string' || !Object.hasOwn(wholes, what)) return { error: { code: '22023', message: 'whiteboardInvalid' } };
 const { error } = await wholes[what](db, board);
 if (!error) nudge(board);
 return { error };
}

/** What an Agent did to a board in one turn, change by change (./undo.mjs, Deed). @param {Db} db @param {string} board @param {string} turn */
export const turnOf = (db, board, turn) => db.rpc('whiteboard_turn', { b: board, of_turn: turn });
/** That turn has been taken back, and is offered to nobody again. @param {Db} db @param {string} board @param {string} turn */
export async function turnDone(db, board, turn) { const { error } = await db.rpc('whiteboard_turn_undone', { b: board, of_turn: turn }); if (!error) nudge(board); return { error }; }

/** Whether a request's `since` is a change's number. @param {unknown} value */
export const sinceOf = value => { const since = Number(value ?? 0); return Number.isSafeInteger(since) && since >= 0 ? since : 0; };
