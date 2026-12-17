// Whether a Server Action's answer reached the tab whole (#3619), for the pair handoff proof
// (scripts/check-install-pair-handoff.mjs): a save is acknowledged only when the person was really told it was saved, so
// a 200 whose body was cut off mid-answer acknowledges nothing (#3526, scripts/pair-handoff-verdict.mjs acknowledgedWrite).
//
// Neither Playwright's `response.finished()` nor `response.body()` can tell. A Settings save resolves its value from the
// answer's first rows and redraws the page (app/settings-redraw.ts useRedrawnSave), and Chromium then aborts the rest of
// the answer (`net::ERR_ABORTED`): for that request `finished()` never resolves and `body()` rejects, exactly as for a
// body the gateway cut off. So the tab reads each answer itself: a clone of it, taken as the page's own `fetch` returns,
// read to its end. A clone keeps the answer arriving after the page lets go of its copy, and its read ends with an error
// only when the network cut the body (a length mismatch, an incomplete chunked encoding, a reset). Nothing else of the
// page changes: its own copy is the response it asked for. tests/pair-answer-whole.spec.ts proves it on a local stub.

/** Installs the reader in the page's current document, once: every later `fetch` that carries `next-action` is read
 * whole from a clone, recorded under the gateway's own request id (`X-Pair-Request`). @param {import('playwright').Page} page */
export async function watchAnswers(page) {
  await page.evaluate(() => {
    const tab = /** @type {any} */ (window);
    if (tab.pairAnswers) return;
    tab.pairAnswers = [];
    const own = window.fetch;
    window.fetch = async function (input, init) {
      const response = await own.call(this, input, init);
      const asked = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      if (!asked.has('next-action') || !response.body) return response;
      const entry = { request: response.headers.get('x-pair-request'), whole: null, bytes: 0 };
      tab.pairAnswers.push(entry);
      const reader = /** @type {ReadableStream<Uint8Array>} */ (response.clone().body).getReader();
      (async () => {
        try { for (;;) { const { done, value } = await reader.read(); if (done) break; entry.bytes += value.length; } entry.whole = true; }
        catch { entry.whole = false; }
      })();
      return response;
    };
  });
}

/** What the tab read of each Server Action answer since `watchAnswers`: `whole` true once read to its end, false when
 * its body was cut off, null while it is still arriving. @param {import('playwright').Page} page
 * @returns {Promise<{request:string|null,whole:boolean|null,bytes:number}[]>} */
export async function answersRead(page) {
  return page.evaluate(() => /** @type {any} */ (window).pairAnswers ?? []).catch(() => []);
}

/** Marks each answer Playwright saw (`request`, the gateway's id of it) `complete` from the tab's own read of it: true
 * when read whole, false when cut off, left absent while still arriving or when the tab read no answer of that id.
 * @param {{request?:string|null,complete?:boolean}[]} answers @param {{request:string|null,whole:boolean|null}[]} read */
export function completeFrom(answers, read) {
  for (const answer of answers) {
    const mine = answer.request ? read.filter(entry => entry.request === answer.request) : [];
    if (mine.length === 1 && typeof mine[0].whole === 'boolean') answer.complete = mine[0].whole;
  }
  return answers;
}
