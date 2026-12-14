import { spawn } from 'node:child_process';
import { expect } from '@playwright/test';
import { dbContainerOf } from './lane.mjs';
import { laneRunAsync } from './fresh-seed';

// A Plan board erasure held open in its own psql session (#1807, #1801, #1738): the Add-on's eraser
// (addons/plan-board/store/erase.mjs) takes a pending request with `for update skip locked`, so one held here
// `for key share` is passed by while the store still reads it as pending. One copy of the rule, its wait and its
// cleanup for every case that needs it (#1882).
//
// `requestedAt` is the SQL for the request's cutoff: `now()`, or a scalar subquery reading a board's `made_at`.
// Its statements run with `laneRunAsync`, never a synchronous child process: the fake Engine answers from the
// worker's own process (#2659).
const psqlAs = ['-U', 'supabase_admin', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'];

/** Holds a Plan board erasure pending and returns the handles that let it go and clean it up. */
export async function holdErasure(company: string, requestedAt = 'now()') {
  // Done first, so the eraser cannot take it between the insert and the hold; then held, then made pending.
  const id = await laneRunAsync(`insert into public.addon_erasures(company_id,addon,requested_at,erased_at)
    select '${company}','plan-board',${requestedAt},now() returning id`);
  const holding = spawn('docker', ['exec', '-i', dbContainerOf(), 'psql', ...psqlAs, '-qAt']);
  const closed = new Promise<void>(resolve => holding.once('close', () => resolve()));
  const end = async (input: string) => {
    if (!holding.stdin.writableEnded && !holding.stdin.destroyed) holding.stdin.end(input);
    const kill = setTimeout(() => holding.kill(), 10_000);
    await closed;
    clearTimeout(kill);
  };
  let held: 'waiting'|'held'|'closed' = 'waiting';
  holding.stdout.on('data', chunk => { if (String(chunk).includes('held')) held = 'held'; });
  holding.once('close', () => { if (held === 'waiting') held = 'closed'; });
  try {
    holding.stdin.write(`begin;\nselect 1 from public.addon_erasures where id=${id} for key share;\nselect 'held';\n`);
    await expect.poll(() => held, { timeout: 10_000, message: 'holdErasure: the erasure was not held within 10 s' }).not.toBe('waiting');
    expect(held, 'holdErasure: psql ended before it held the erasure').toBe('held');
    // A column that is no key may be updated while `for key share` is held: the lock it takes does not conflict.
    await laneRunAsync(`update public.addon_erasures set erased_at=null where id=${id}`);
  } catch (error) {
    await end('rollback;\n').catch(() => {});
    await laneRunAsync(`delete from public.addon_erasures where id=${id}`);
    throw error;
  }
  return {
    /** Lets go: the eraser is free to take the request. */
    async release() { await end('rollback;\n'); },
    /** Cleans up however the case ended: one still held is made done before it is let go, so the eraser never takes it, then the row is removed. */
    async dispose() {
      // Marked done in the session that holds it, and committed: the row lock is kept until the mark is, so no pending
      // request is left for the eraser however slowly the statement runs, and no timeout can strand the session's lock.
      await end(`update public.addon_erasures set erased_at=now() where id=${id};\ncommit;\n`);
      await laneRunAsync(`delete from public.addon_erasures where id=${id}`);
    },
  };
}
