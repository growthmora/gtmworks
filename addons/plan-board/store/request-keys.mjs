// The Plan board's request keys, one helper for all of them (#3492): a copy's (#1814), a member Agent's (#3421), a
// whiteboard's Plan card's (#5053) and a comment's (#3522), each a key a person's page, or a member Agent, sends with one write it means to make once, held in the write's own transaction, so a write whose answer was lost and is sent again, or two
// sends of one key at once, make one thing and answer with it, for a day. Each kind of keyed write keeps its keys in its
// own table, under the Company, its owner (the person, or the Agent) and the key, with its time; this file is the one place
// that claims a key, keeps what its write made, sweeps a day-old key and names the tables an erasure deletes from.
/** @typedef {import('./frame.mjs').Connection} Connection */

/**
 * The key tables (no migration: each is the table its ticket made), each with its owner's column and its key's column.
 * A new keyed write adds its table here, and the sweep and both erasures reach it.
 * @type {Readonly<Record<string,{owner:'person_id'|'agent_id',key:string}>>}
 */
export const keyTables=Object.freeze({
 copy_requests:Object.freeze({owner:'person_id',key:'request_key'}),
 agent_requests:Object.freeze({owner:'agent_id',key:'key'}),
 comment_requests:Object.freeze({owner:'person_id',key:'request_key'}),
 card_requests:Object.freeze({owner:'person_id',key:'request_key'}),
});
/** The key tables keyed on a person, which go with that person when their own rows are erased (erase.mjs ownTables). */
export const personKeyTables=Object.freeze(Object.entries(keyTables).filter(([,shape])=>shape.owner==='person_id').map(([table])=>table));

/** @typedef {{table:string,company:string,owner:string,key:string}} KeyRef */
/** How long a key is answered: the day a retry may come. */
const day="interval '1 day'";

/** @param {string} table */
function shapeOf(table) {
 const shape=keyTables[table];
 if(!shape) throw new Error(`Not a request key table: ${table}`);
 return shape;
}

/**
 * A key claimed in the caller's transaction: inserted once, with what the write is about (`scope`, its columns and
 * values), so a second claim of the same key waits for the first transaction and reads its row. `fresh` is true for the
 * claim that inserted it, and for one whose row is older than a day and not swept yet (its write is made again, and
 * keptFor writes its row anew); a claim of a first that rolled back is fresh again, as nothing of it was kept.
 * @param {Connection} db @param {KeyRef&{scope?:Record<string,unknown>}} ref
 * @returns {Promise<{fresh:boolean,row:Record<string,any>}>}
 */
export async function claimKey(db,{table,company,owner,key,scope={}}) {
 const shape=shapeOf(table);
 const columns=['company_id',shape.owner,shape.key,...Object.keys(scope)];
 const [held]=await db.query(`insert into plan_board.${table}(${columns.join(',')}) values (${columns.map((_,at)=>`$${at+1}`).join(',')})
  on conflict (company_id,${shape.owner},${shape.key}) do update set ${shape.key}=excluded.${shape.key}
  returning *,(xmax=0 or made_at < now() - ${day}) as fresh`,[company,owner,key,...Object.values(scope)]);
 const {fresh,...row}=held;
 return {fresh:Boolean(fresh),row};
}

/**
 * What a claimed key's write made, kept on its row in the same transaction, so a later claim answers with it; the key's
 * day starts again from it. A write claimed fresh over a day-old row gives its scope here as well.
 * @param {Connection} db @param {KeyRef} ref @param {Record<string,unknown>} result its columns and values
 */
export async function keptFor(db,{table,company,owner,key},result) {
 const shape=shapeOf(table);
 const columns=Object.keys(result);
 await db.query(`update plan_board.${table} set ${columns.map((column,at)=>`${column}=$${at+4}`).join(',')},made_at=now()
  where company_id=$1 and ${shape.owner}=$2 and ${shape.key}=$3`,[company,owner,key,...Object.values(result)]);
}

/**
 * Every key older than a day deleted, in the Company the transaction is in (the Add-on's hourly pass, server.mjs).
 * Returns how many went. @param {Connection} db
 */
export async function sweepKeys(db) {
 let swept=0;
 for(const table of Object.keys(keyTables)) swept+=(await db.query(`delete from plan_board.${table} where made_at < now() - ${day} returning 1`)).length;
 return swept;
}

/**
 * Every key of a Company made before its erasure was asked for (#1628), deleted on the erasure's own connection.
 * @param {{query:(text:string,values:unknown[])=>Promise<unknown>}} client @param {string} erasure
 */
export async function eraseKeys(client,erasure) {
 for(const table of Object.keys(keyTables)) await client.query(`delete from plan_board.${table} r using public.addon_erasures e
  where e.id=$1 and r.company_id=e.company_id and r.made_at<=e.requested_at`,[erasure]);
}
