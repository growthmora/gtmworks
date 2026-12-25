import { test, expect, laneHeld, laneRowsAsync, laneRunAsync, laneWaits } from './fresh-seed';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { dbContainerOf } from './lane.mjs';

// A spec reads and writes the lane's database through one pool per worker, not a `docker exec` of psql per query
// (#3655): the same answers, in far less time. psql here is the way every spec read before, kept only as the measure.
const execFileAsync = promisify(execFile);
const psql = async (sql: string) => (await execFileAsync('docker', ['exec', dbContainerOf(), 'psql', '-U', 'supabase_admin', '-d', 'postgres',
  '-v', 'ON_ERROR_STOP=1', '-q', '-At', '-c', sql], { encoding: 'utf8', timeout: 30_000 })).stdout;
const asJson = (sql: string) => `select coalesce(json_agg(row_to_json(r)), '[]') from (${sql}) r;`;

test('the pooled reads answer what psql printed, each session starts new, and a failed one leaves the next unharmed', async () => {
  const read = `select p.id, '2026-01-02 03:04:05+00'::timestamptz as at, 4.50::numeric as amount, true as yes, null as nothing, array[1,2] as list, '{"a":1}'::jsonb as doc
    from public.people p order by p.id limit 3`;
  expect(await laneRowsAsync(read), 'rows as psql\'s json_agg').toEqual(JSON.parse(await psql(asJson(read))));
  expect(await laneRowsAsync('select 1 as x where false'), 'no row is an empty list').toEqual([]);

  const statements = `create temp table pooled(x int); insert into pooled values (1),(2) returning x, x*2;
    update pooled set x = x where false; select true, false, null, 'a|b', array[1,2]; select 1 where false;`;
  expect(await laneRunAsync(statements), 'every statement\'s rows, as psql -At prints them').toBe((await psql(statements)).trim());

  await laneRunAsync(`select set_config('application_name', 'set by a spec', false)`);
  expect(await laneRunAsync(`select current_setting('application_name') = 'set by a spec'`), 'nothing one call set reaches the next').toBe('f');
  expect(await laneRunAsync(`select to_regclass('pg_temp.pooled') is null`), 'nor its temporary table').toBe('t');

  await expect(laneRunAsync(`select 1/0`)).rejects.toThrow(/ERROR: {2}division by zero/);
  await expect(laneRunAsync(`begin; select 1;`), 'a transaction left open').resolves.toBe('1');
  expect(await laneRunAsync(`select now() = statement_timestamp()`), 'the next call is outside it').toBe('t');
});

test('what a session holds is held until what was asked waits for it, and is let go by a test that fails (#4772)', async () => {
  const key = `hashtext('lane-db.spec'), 4772`;
  const free = () => laneRunAsync(`select pg_try_advisory_xact_lock(${key})`);
  // Written while the ask waits, in the same transaction: the ask reads it, for it went on only after the commit.
  await laneRunAsync('create table if not exists public.lane_db_held(said text)');
  try {
    const read = laneWaits(`select pg_advisory_xact_lock(${key}); insert into public.lane_db_held values ('first')`,
      () => laneRunAsync(`select pg_advisory_lock(${key}); select string_agg(said, ',' order by said) from public.lane_db_held`),
      run => run(`insert into public.lane_db_held values ('second')`));
    expect(await read).toBe('first,second');

    await expect(laneWaits(`select pg_advisory_xact_lock(${key})`, () => laneRunAsync('select 1')), 'an ask that meets nothing held').rejects.toThrow(/without waiting for what was held/);
    expect(await laneHeld(`select pg_advisory_xact_lock(${key})`, free), 'held while the work runs').toBe('f');
    await expect(laneHeld(`select pg_advisory_xact_lock(${key}); insert into public.lane_db_held values ('third')`, async () => { throw new Error('the test failed'); })).rejects.toThrow('the test failed');
    await expect.poll(free, 'let go after a failure').toBe('t');
    expect(await laneRunAsync('select count(*) from public.lane_db_held'), 'and taken back').toBe('2');
  } finally { await laneRunAsync('drop table public.lane_db_held'); }
});

test('fifty pooled reads take a small part of fifty docker execs of psql', async () => {
  const read = 'select id from public.people order by id limit 5';
  await laneRowsAsync(read);
  const timed = async (call: () => Promise<unknown>, enough = Infinity) => {
    const start = performance.now();
    for (let i = 0; i < 50 && performance.now() - start <= enough; i++) await call();
    return performance.now() - start;
  };
  const pooled = await timed(() => laneRowsAsync(read));
  // The docker execs stop once they have taken five times as long: the rest of the fifty can only add to it, and on a busy
  // machine they alone outlast the test's minute.
  const exec = await timed(() => psql(asJson(read)), pooled * 5);
  test.info().annotations.push({ type: 'timing', description: `50 reads: pooled ${pooled.toFixed(0)} ms, docker exec ${exec.toFixed(0)} ms or more` });
  expect(pooled, `50 pooled reads (${pooled.toFixed(0)} ms) against 50 docker execs (${exec.toFixed(0)} ms)`).toBeLessThan(exec / 5);
});
