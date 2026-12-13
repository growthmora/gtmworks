// What the browser suite waits on in place of real time (#2753, spec #2749): a rule of the server timed by `Date.now()` (a
// read fresh for 15 seconds, a membership asked again every two) is passed by moving the web server's clock on, and the
// worker's passes are waited for by the line each prints, never by a fixed time. Both are off unless the browser suite's
// own settings turn them on (playwright.config.ts): an install never sets GTMWORKS_TEST_CLOCK or GTMWORKS_WORKER_PASSES
// (tests/test-hooks.test.mjs holds it), so its clock is the machine's and its worker prints nothing per pass.

/** The path a test posts `{ by }` (milliseconds) to, to move the web server's clock on. */
export const testClockPath = '/__test/clock';
/** The furthest the clock may run ahead in one server's life, all moves together: 50 minutes. Supabase Auth issues an
 * hour's session on the real clock, and on this clock the socket admits one only with a minute left (sessionOf) and the
 * auth client refreshes one 90 seconds before its end: a session signed in at 50 minutes still has ten. A move past it is
 * refused, so a run that goes that far fails naming it instead of finding its sockets refused (restart the lane). */
const FURTHEST_AHEAD = 3000000;
const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/**
 * The web server's movable clock: with GTMWORKS_TEST_CLOCK=true, `Date.now()` runs `offset` ahead of the machine's, and
 * the returned handler answers a loopback POST on `testClockPath` that moves it on (never back, so a time read before
 * stays in the past), and a loopback GET there with how far ahead it runs, so a fake Engine a spec starts on the lane
 * keeps the same time (tests/lane.mjs `readLaneClock`, #3153); the web server hands it each request's path. Returns
 * null, and changes nothing, otherwise.
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {((path:string,request:import('node:http').IncomingMessage,response:import('node:http').ServerResponse)=>boolean)|null}
 */
export function testClock(env = process.env) {
  if (env.GTMWORKS_TEST_CLOCK !== 'true') return null;
  const real = Date.now.bind(Date);
  let offset = 0;
  Date.now = () => real() + offset;
  return (path, request, response) => {
    if (path !== testClockPath) return false;
    const answer = (status, body) => { response.writeHead(status, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(body)); };
    if (!['GET', 'POST'].includes(request.method ?? '') || !loopback.has(request.socket.remoteAddress ?? '')) { answer(404, { error: 'notFound' }); return true; }
    if (request.method === 'GET') { answer(200, { offset }); return true; }
    let raw = '';
    request.on('data', chunk => { raw += chunk; });
    request.on('end', () => {
      let by;
      try { by = JSON.parse(raw).by; } catch { by = undefined; }
      if (typeof by !== 'number' || !Number.isFinite(by) || by <= 0) return answer(400, { error: 'by' });
      if (offset + by > FURTHEST_AHEAD) return answer(409, { error: 'offset', offset, furthest: FURTHEST_AHEAD });
      offset += by;
      answer(200, { offset });
    });
    return true;
  };
}

/**
 * What the worker says after each pass of a loop: with GTMWORKS_WORKER_PASSES=true, one line `worker pass: <name>`, which
 * a test reads from the lane's log to know a pass ran (tests/server-time.ts, `workerPasses`); nothing otherwise.
 * @param {NodeJS.ProcessEnv} [env] @returns {(name:string)=>void}
 */
export function workerPassLine(env = process.env) {
  return env.GTMWORKS_WORKER_PASSES === 'true' ? name => console.log(`worker pass: ${name}`) : () => {};
}
