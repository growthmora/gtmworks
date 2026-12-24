import pg from 'pg';
import { lane, portOf } from './lane.mjs';

// The lane's database over one pool of connections per Playwright worker (#3655). Each read or write a spec made was a
// `docker exec <db> psql`, a process and a container exec of about 100 ms on a quiet machine and far more on a loaded
// shard: plan-board-notifications.spec.ts spent 9.9 s of its 25.6 s that way (#2114). A pooled query is a round trip on
// an open socket, and stays asynchronous, so the fake Engine answering from this worker's process is never starved
// (#1229, #2659). It answers exactly as psql did, so no spec changed: every value as Postgres's own text (a boolean `t`
// or `f`, an array `{1,2}`), as `psql -At` prints it.

/** @type {pg.Pool | undefined} */
let pool;

// psql in the database's container ran as `supabase_admin`, the owner; the local stack gives it the stack's password.
const connection = () => ({
  host: '127.0.0.1', port: portOf('db'), user: 'supabase_admin', password: 'postgres', database: 'postgres',
  // Postgres's text for every value, never a JavaScript Date or number: psql printed the text, and the JSON reads are
  // parsed here as psql's output was.
  types: { getTypeParser: () => (/** @type {string} */ value) => value },
  // A spec runs a few queries at once at most, a holder of a lock beside the query it blocks among them; more than
  // twenty wait for a free connection rather than fail.
  max: 20,
  // psql had 30 s before its process was stopped; a query that long fails the same way, and the server stops it too.
  query_timeout: 30_000,
  statement_timeout: 30_000,
  // An idle pool never holds the worker open: Playwright ends it when its tests are done, with or without `closeLaneDb`.
  allowExitOnIdle: true,
});

function poolOf() {
  if (pool) return pool;
  pool = new pg.Pool(connection());
  // A connection the database ends while idle (a restart, a terminated backend) is dropped by the pool; without a
  // listener its error would end the worker.
  pool.on('error', () => {});
  return pool;
}

/**
 * One SQL text on its own session, as `psql -c` ran it: a fresh session each time, so nothing one call sets (a
 * `set_config(..., false)`, a temporary table) reaches the next, and one simple query, so its statements run in one
 * implicit transaction and every statement's result comes back.
 * @param {string} sql
 * @returns {Promise<pg.QueryArrayResult[]>}
 */
async function run(sql) {
  const client = await poolOf().connect();
  let results;
  try {
    results = await client.query({ text: sql, rowMode: 'array' });
  } catch (error) {
    client.release(true);
    const e = /** @type {pg.DatabaseError} */ (error);
    throw new Error(`psql on lane ${lane}: ERROR:  ${e.message}${e.detail ? `\nDETAIL:  ${e.detail}` : ''}${e.hint ? `\nHINT:  ${e.hint}` : ''}`, { cause: error });
  }
  // The session goes back as a new one; a call that left a transaction open cannot be reset, so its connection is closed.
  let reset = true;
  try { await client.query('discard all'); } catch { reset = false; }
  client.release(!reset);
  return /** @type {pg.QueryArrayResult[]} */ (Array.isArray(results) ? results : [results]);
}

/**
 * What `psql -q -At` printed for the SQL: each row of each statement that returns rows on its own line, its values
 * joined by `|`, a null as nothing, trimmed.
 * @param {pg.QueryArrayResult[]} results
 */
export const psqlText = results => results.filter(result => result.fields.length > 0)
  .flatMap(result => result.rows.map(row => row.map(value => value ?? '').join('|'))).join('\n').trim();

/**
 * The rows a query reads on this lane's database, each as its `row_to_json`.
 * @param {string} sql
 * @returns {Promise<Record<string, unknown>[]>}
 */
export async function laneRows(sql) {
  const results = await run(`select coalesce(json_agg(row_to_json(r)), '[]') from (${sql}) r;`);
  return JSON.parse(String(results.at(-1)?.rows[0]?.[0]));
}

/**
 * A statement that changes the lane's database, answering with the text psql printed for it.
 * @param {string} sql
 */
export async function laneRun(sql) {
  return psqlText(await run(sql));
}

/**
 * Holds what `sql` locks or writes, in a transaction of its own, while `work` runs, then commits it and answers what
 * `work` answered; a `work` that fails takes it back instead, so nothing stays locked for the next test. Held until the
 * work is done, never for a number of seconds: a `pg_sleep` in the transaction let go before a slow machine had looked
 * (#4772). `work` is given the transaction, to write more in it.
 * @template T
 * @param {string} sql
 * @param {(held: { pid: string, run: (sql: string) => Promise<string> }) => Promise<T>} work
 * @returns {Promise<T>}
 */
export async function laneHeld(sql, work) {
  const client = await poolOf().connect();
  /** @param {string} text */
  const inside = async text => {
    const results = await client.query({ text, rowMode: 'array' });
    return psqlText(/** @type {pg.QueryArrayResult[]} */ (Array.isArray(results) ? results : [results]));
  };
  try {
    const pid = await inside('begin; select pg_backend_pid();');
    await inside(sql);
    const answer = await work({ pid, run: inside });
    await inside('commit');
    return answer;
  } finally {
    // The connection is closed, not given back: one that did not commit is rolled back by it.
    client.release(true);
  }
}

/**
 * Asks for something while `sql` is held (`laneHeld`), waits until Postgres says that what was asked waits for exactly
 * that transaction, runs `meanwhile`, and only then commits: answers what was asked for. One that answers without ever
 * having waited fails the test, for it met nothing mid-way.
 * @template T
 * @param {string} sql
 * @param {() => Promise<T>} ask
 * @param {(run: (sql: string) => Promise<string>) => Promise<unknown>} [meanwhile]
 * @returns {Promise<T>}
 */
export async function laneWaits(sql, ask, meanwhile) {
  /** @type {Promise<T> | undefined} */
  let asked;
  await laneHeld(sql, async held => {
    let answered = false;
    const said = asked = ask();
    const settled = said.then(() => { answered = true; }, () => { answered = true; });
    while (Number((await laneRows(`select count(*)::int as n from pg_stat_activity where ${held.pid} = any(pg_blocking_pids(pid))`))[0].n) === 0) {
      if (answered) throw new Error(`What was asked answered without waiting for what was held:\n${sql}`);
      await Promise.race([settled, new Promise(next => setTimeout(next, 20))]);
    }
    await meanwhile?.(held.run);
  });
  return /** @type {Promise<T>} */ (asked);
}

/** Ends this worker's pool: its worker's teardown calls this. */
export async function closeLaneDb() {
  const ending = pool;
  pool = undefined;
  await ending?.end();
}
