import { test as base, type TestInfo } from './offline-browser';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { seedSnapshotOf } from './lane.mjs';
import { laneRows, laneRun, closeLaneDb } from './lane-db.mjs';
import { noSlowReads } from './slow-reads';
import { restoreSeed } from './seed-restore';
import { writesAnswered } from './writes';

export * from './offline-browser';
// A lock or a row one session holds while the test does something else: held until that is done, or until what was asked
// waits for it, never for a time (tests/lane-db.mjs, #4772).
export { laneHeld, laneWaits } from './lane-db.mjs';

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
// The lane's database through one pool of connections per worker (tests/lane-db.mjs, #3655), never a synchronous call:
// the fake Engine (`laneHermes`) answers from the worker's own process, so a blocking read or write starves it: the
// page's request meets a silent Engine and its route answers 503 (#1229, #1404). Every spec reads and writes with these
// two, and never with a synchronous child process (#2659).

/** The rows a query reads on this lane's database. A `docker exec` of psql per call cost about 100 ms on a quiet machine
 * (#2114), and the Supabase CLI (`npx supabase db query`) 3 to 6 s on a loaded runner (#1907). Read once the writes the
 * test's pages sent are answered (tests/writes.ts, #4772). */
export async function laneRowsAsync<T = Record<string, unknown>>(sql: string): Promise<T[]> {
  await writesAnswered();
  return await laneRows(sql) as T[];
}

/** A statement that changes the lane's database, run without blocking this process (#1907): the same reason as
 * `laneRowsAsync`. It answers with the text psql prints (`psql -At`), so a spec's scalar read keeps its assertion as
 * written. */
export async function laneRunAsync(sql: string): Promise<string> {
  await writesAnswered();
  return await laneRun(sql);
}

// The lane's seed is restored for this run's file and repeat, and, for a beforeAll (`worker`), in this worker. `again`
// restores even when it already was.
function seed(info: TestInfo, { worker, again = false }: { worker: boolean, again?: boolean }) {
  const owner = `${process.env.GTMWORKS_TEST_RUN} ${info.project.name} ${info.file} repeat ${info.repeatEachIndex}`;
  let seeded: string[] = [];
  try { seeded = readFileSync(marker, 'utf8').split('\n'); } catch { /* no file has used this lane yet */ }
  if (!again && seeded[0] === owner && (!worker || seeded[1] === String(info.workerIndex))) return;
  // One transaction: the lane's app or worker may still be finishing a query of the previous file, and a restore that
  // meets it in a deadlock is rolled back whole and tried again; any other error fails the test at once.
  for (let attempt = 1; ; attempt++) {
    try {
      restoreSeed(`${noSlowReads}\n${readFileSync(snapshot, 'utf8')}`);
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
// test that inserts its own rows and runs again in the same file, or the beforeAll of a parallel file, which Playwright
// runs once for each group of its tests a worker takes (#3771).
export function freshSeed(info: TestInfo, again = false) { seed(info, { worker: true, again }); }

export const test = base.extend<{ seededFile: void, noTabsKept: void }, { laneDb: void }>({
  // The worker's pool of the lane's database ends with the worker (#3655).
  laneDb: [async ({}, use) => {
    await use();
    await closeLaneDb();
  }, { scope: 'worker', auto: true }],
  seededFile: [async ({}, use, testInfo) => {
    if (['functional', 'device', 'alone', 'measured'].includes(testInfo.project.name)) seed(testInfo, { worker: false });
    await use();
  }, { auto: true }],
  // Each test's browser is new, and so is what the install keeps of a person's open tabs (#5795): the tabs an earlier test of
  // the file opened are not on this one's screen.
  noTabsKept: [async ({ seededFile }, use) => {
    void seededFile;
    await laneRun('delete from public.open_tabs');
    await use();
  }, { auto: true }],
});
