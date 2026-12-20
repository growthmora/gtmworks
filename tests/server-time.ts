import { readFileSync, statSync } from 'node:fs';
import { expect } from '@playwright/test';
import { laneClock, serverLogOf, webOriginOf } from './lane.mjs';
import { testClockPath } from '../lib/test-hooks.mjs';

// The lane's server time, moved or waited on by events, never by real time going by (#2753, spec #2749). The lane's web
// server runs on a clock a test moves on (lib/test-hooks.mjs `testClock`), and its worker prints a line after each pass of
// a loop (`workerPassLine`); playwright.config.ts turns both on for the browser suite only.

/** Moves the lane's web server clock on by `ms`: a read fresh for 15 seconds is stale once the clock moved 15 seconds. */
export async function moveServerClockOn(ms: number) {
 const moved = await fetch(`${webOriginOf()}${testClockPath}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: ms }) });
 if (moved.status !== 200) throw new Error(`the lane's server clock did not move: ${moved.status} ${await moved.text()}`);
 // A fake Engine this worker runs keeps the server's time from here (tests/lane.mjs, #3153).
 laneClock.offset = (await moved.json() as { offset: number }).offset;
}

/** The worker's loops that pass every ten seconds or sooner on a lane (worker/index.mjs): what a pass "a while later" means. */
export const frequentLoops = ['Agent replies', 'Provider accounts', 'Plan board files', 'Plan board mentions', 'Plan board acts'] as const;

/** Every loop of the worker that has passed on this lane so far, those that pass once a minute too. */
export const everyLoop = () => [...new Set(readFileSync(serverLogOf(), 'utf8').split('\n').filter(line => line.startsWith('worker pass: ')).map(line => line.slice('worker pass: '.length)))];

const passesSince = (from: number, name: string) => {
 const log = readFileSync(serverLogOf()).subarray(from).toString('utf8');
 return log.split('\n').filter(line => line === `worker pass: ${name}`).length;
};

/**
 * Waits until each named loop of the worker ended `count` passes after this call (two by default, so one began after it):
 * what a test that says "a worker pass later, nothing was written" waits for. Fails naming the loop that did not pass.
 */
export async function workerPasses(names: readonly string[] = frequentLoops, count = 2, within = 60000) {
 const from = statSync(serverLogOf()).size;
 for (const name of names) await expect.poll(() => passesSince(from, name), { message: `the worker's ${name} loop passes ${count} times`, timeout: within }).toBeGreaterThanOrEqual(count);
}
