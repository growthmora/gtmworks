import { test, expect, laneRowsAsync, laneRunAsync } from './fresh-seed';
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

test('fifty pooled reads take a small part of fifty docker execs of psql', async () => {
  const read = 'select id from public.people order by id limit 5';
  await laneRowsAsync(read);
  const timed = async (call: () => Promise<unknown>) => {
    const start = performance.now();
    for (let i = 0; i < 50; i++) await call();
    return performance.now() - start;
  };
  const pooled = await timed(() => laneRowsAsync(read));
  const exec = await timed(() => psql(asJson(read)));
  test.info().annotations.push({ type: 'timing', description: `50 reads: pooled ${pooled.toFixed(0)} ms, docker exec ${exec.toFixed(0)} ms` });
  expect(pooled, `50 pooled reads (${pooled.toFixed(0)} ms) against 50 docker execs (${exec.toFixed(0)} ms)`).toBeLessThan(exec / 5);
});
