import assert from 'node:assert/strict';

/**
 * The one wait of a node test (#4772): it waits until `check` answers something, and gives that back. A test waits for the state
 * it needs, never for a count of pauses (`for (let n = 0; n < 200 && !ready; n++) await …`): that is a time nobody chose,
 * which a busy machine outlasts, and then the test goes on without what it waited for (#4857). One that never comes fails here, by its name.
 * @template T @param {() => T | Promise<T>} check @param {string} what @returns {Promise<Awaited<T>>}
 */
export async function until(check, what) {
  const ends = Date.now() + 5000;
  for (;;) {
    const got = await check();
    if (got) return got;
    if (Date.now() > ends) assert.fail(`waited for ${what}`);
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}
