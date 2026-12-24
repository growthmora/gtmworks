// #3504: the real authenticated probes of a privately warmed candidate (spec #3498), run inside the candidate's own
// container or against the gateway through it. They prove the app answers, a signed-in person reads their Company's page
// rendered by the expected build, and the Plan board Add-on's gate admits them and answers its API behind the gate.
//
// The person is one who is there already (#4544): the host opens a two-minute session of an Administrator's and deletes it
// after, as for the pages' switch (scripts/pages-switch.sh sw_sign, lib/pages-check.mjs), and hands its cookie in. The probe
// only reads: it makes no person, Member or sign-in, as the database lets nobody delete a Member.

async function call(fetcher, url, { headers = {}, timeoutMs = 15000 } = {}) {
  const response = await fetcher(url, { redirect: 'manual', cache: 'no-store', headers, signal: AbortSignal.timeout(timeoutMs) });
  const text = await response.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* a page or plain answer */ }
  return { status: response.status, text, json };
}

/** Whether an answer names only the expected build (the candidate alone), or is missing it. */
function namesBuild(text, expected) {
  if (!expected) return true;
  if (typeof text !== 'string' || !text.includes(expected)) return false;
  const others = [...text.matchAll(/data-dpl-id="(g[0-9a-f]+)"/g)].map(match => match[1]).filter(id => id !== expected);
  return others.length === 0;
}

/**
 * Probes one candidate privately as the signed-in person whose session it is given.
 * @param {{origin:string, expectedIdentity?:string|null, cookie?:string, slug?:string, board?:boolean, role?:string, fetcher?:typeof fetch, timeoutMs?:number}} options
 * `cookie` and `slug` the session the host opened and its person's Company; `board` whether that Company has the Plan board on
 * @returns {Promise<{ok:boolean,code:string,reason:string,checks:{name:string,ok:boolean,status:number|null,reason?:string}[],identity:string|null,role:string|null,connectionClosures:number}>}
 */
export async function probeCandidate({
  origin,
  expectedIdentity = null,
  cookie = '',
  slug = '',
  board = false,
  role = process.env.GTMWORKS_WEB_ROLE ?? 'owner',
  fetcher = fetch,
  timeoutMs = 15000,
}) {
  /** @type {{name:string,ok:boolean,status:number|null,reason?:string}[]} */
  const checks = [];
  const add = (name, ok, status, reason) => { checks.push({ name, ok, status: status ?? null, ...(reason ? { reason } : {}) }); };
  let identity = null;
  const answer = (ok, code, reason, connectionClosures = 0) => ({ ok, code, reason, checks, identity, role, connectionClosures });
  try {
    if (!origin) return answer(false, 'missing-evidence', 'the probe was not given its origin');
    const health = await call(fetcher, `${origin}/api/health`, { timeoutMs });
    const healthy = health.status === 200 && health.json?.ok === true && health.json?.db === true;
    add('app-health', healthy, health.status, healthy ? '' : `health answered ${health.status} ${health.text.slice(0, 80)}`);
    const signIn = await call(fetcher, `${origin}/sign-in`, { timeoutMs });
    add('sign-in-page', signIn.status === 200 && namesBuild(signIn.text, expectedIdentity), signIn.status, expectedIdentity && !namesBuild(signIn.text, expectedIdentity) ? 'the page did not name the expected build alone' : '');
    if (expectedIdentity && signIn.status === 200) identity = expectedIdentity;
    add('page-role', role === 'page', null, role === 'page' ? '' : `the warm candidate must run with GTMWORKS_WEB_ROLE=page (it ran ${role})`);
    if (!cookie || !slug) return answer(false, 'missing-company', 'the install has no Company to probe behind its sign-in');
    const page = await call(fetcher, `${origin}/c/${slug}/home`, { headers: { cookie }, timeoutMs });
    const pageOk = page.status === 200 && namesBuild(page.text, expectedIdentity);
    add('authenticated-app', pageOk, page.status, pageOk ? '' : page.status !== 200 ? `the Company page answered ${page.status}` : 'the Company page did not name the expected build alone');
    if (board) {
      const me = await call(fetcher, `${origin}/c/${slug}/plan/addon/api/me`, { headers: { cookie }, timeoutMs });
      const meOk = me.status === 200 && typeof me.json?.role === 'string';
      add('board-gate', meOk, me.status, meOk ? '' : `the Add-on gate answered ${me.status}`);
      const boards = await call(fetcher, `${origin}/c/${slug}/plan/addon/api/boards`, { headers: { cookie }, timeoutMs });
      const boardsOk = boards.status === 200 && Array.isArray(boards.json);
      add('board-read', boardsOk, boards.status, boardsOk ? '' : `the gated boards read answered ${boards.status}`);
    }
    const failed = checks.find(check => !check.ok);
    if (failed) return answer(false, failed.name, failed.reason || `the ${failed.name} probe failed`);
    return answer(true, 'probed', `the candidate answered the signed-in app${board ? ' and board probes behind the Add-on gate' : ' probes'}`);
  } catch (error) {
    const message = String(/** @type {Error} */ (error)?.message ?? error).slice(0, 160);
    add('probe', false, null, message);
    return answer(false, 'probe-failed', `the candidate probe failed: ${message}`, 1);
  }
}
