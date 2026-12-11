import { test as base, type TestInfo } from './offline-browser';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { dbContainerOf, seedSnapshotOf } from './lane.mjs';
import { noSlowReads } from './slow-reads';

export * from './offline-browser';

// Every functional spec file starts from the database exactly as the seed builds it (#69): before its first test, or in
// its own beforeAll when it prepares data there, the lane's data is put back from the snapshot scripts/local-db.sh took.
// A file then proves its promise on its own, whichever files ran before it in its lane. The tests inside one file still
// share what they change, in order, and each repeat of a file (--repeat-each) starts from the seed again.
//
// A beforeAll runs again in every worker that takes the file up, and Playwright starts a new worker after any failed
// test: for a retry (a serial file's from its first test), and, with no retries, for the tests after the failed one.
// So a beforeAll that prepares data always finds the seed, even on the lane its earlier worker left full: inserting the
// same rows again there failed with a duplicate key, and turned one failed attempt into a failed file (#746). Without a
// beforeAll, a test that runs again on the lane that ran the file keeps that file's data, as it did.
const snapshot = seedSnapshotOf();
const marker = join(dirname(snapshot), 'seeded-for');
// psql in the lane's own database container, as its owner: the seed's restore, and the tests' quick reads.
const psqlAs = ['-U', 'supabase_admin', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'];
const psql = (args: string[], input: string) => execFileSync('docker', ['exec', '-i', dbContainerOf(), 'psql', ...psqlAs, ...args],
  { input, stdio: ['pipe', 'pipe', 'pipe'], encoding: 'utf8' });
const execFileAsync = promisify(execFile);
const asJson = (sql: string) => `select coalesce(json_agg(row_to_json(r)), '[]') from (${sql}) r;`;

/** The rows a query reads on this lane's database, at once. The Supabase CLI (`npx supabase db query`) answers the same
 * but took up to 8 s on a loaded runner: a read inside a toast's time, such as before its Undo, uses this (#746). */
export function laneRows(sql: string): Record<string, unknown>[] {
  return JSON.parse(psql(['-q', '-At'], asJson(sql)));
}

/** The same rows, read without blocking this process. The fake Engine (`laneHermes`) answers from the worker's own
 * process: a blocking read while the page has a request open to it starves that request, and the route answers 503
 * (#1229). A spec that reads the database while the fake may be serving reads with this (#1404). */
export async function laneRowsAsync<T = Record<string, unknown>>(sql: string): Promise<T[]> {
  const { stdout } = await execFileAsync('docker', ['exec', dbContainerOf(), 'psql', ...psqlAs, '-q', '-At', '-c', asJson(sql)],
    { encoding: 'utf8', timeout: 30_000 });
  return JSON.parse(stdout);
}

/** A statement that changes the lane's database, run without blocking this process (#1907): the same reason as
 * `laneRowsAsync`. A spec whose page is open writes with this, never with the Supabase CLI through `execFileSync`, which
 * took 3 to 6 s a call on a loaded runner, all of it with the fake Engine unable to answer. */
export async function laneRunAsync(sql: string): Promise<void> {
  await execFileAsync('docker', ['exec', dbContainerOf(), 'psql', ...psqlAs, '-q', '-At', '-c', sql], { encoding: 'utf8', timeout: 30_000 });
}

// The lane's seed is restored for this run's file and repeat, and, for a beforeAll (`worker`), in this worker. `again`
// restores even when it already was.
function seed(info: TestInfo, { worker, again = false }: { worker: boolean, again?: boolean }) {
  const owner = `${process.env.GTMWORKS_TEST_RUN} ${info.file} repeat ${info.repeatEachIndex}`;
  let seeded: string[] = [];
  try { seeded = readFileSync(marker, 'utf8').split('\n'); } catch { /* no file has used this lane yet */ }
  if (!again && seeded[0] === owner && (!worker || seeded[1] === String(info.workerIndex))) return;
  // One transaction: the lane's app or worker may still be finishing a query of the previous file, and a restore that
  // meets it in a deadlock is rolled back whole and tried again; any other error fails the test at once.
  for (let attempt = 1; ; attempt++) {
    try {
      psql(['-q', '--single-transaction'], `${noSlowReads}\n${readFileSync(snapshot, 'utf8')}`);
      break;
    } catch (error) {
      const stderr = String((error as { stderr?: string }).stderr ?? '');
      if (attempt >= 5 || !stderr.includes('deadlock detected')) throw new Error(`Restoring the seed failed: ${stderr}`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200 * attempt);
    }
  }
  writeFileSync(marker, `${owner}\n${info.workerIndex}`);
}

// A file's beforeAll calls this before it prepares its data. `again` restores even in the worker that already did: a
// test that inserts its own rows and runs again in the same file.
export function freshSeed(info: TestInfo, again = false) { seed(info, { worker: true, again }); }

export const test = base.extend<{ seededFile: void }>({
  seededFile: [async ({}, use, testInfo) => {
    if (['functional', 'alone', 'measured'].includes(testInfo.project.name)) seed(testInfo, { worker: false });
    await use();
  }, { auto: true }],
});
