import { randomBytes } from 'node:crypto';

// #3504: the real authenticated probes of a privately warmed candidate (spec #3498), run inside the candidate's own
// container or against the gateway through it. They prove the app answers, a synthetic Member signs in and reads the
// Company's page rendered by the expected build, and the Plan board Add-on's gate admits that Member and answers its
// API behind the gate. The probe creates only disposable rows in the isolated fixture's own tables and removes them
// before it answers: it changes no database role, grant, schema or setting, and it never calls a public port.
const cookieName = 'sb-gtmworks-auth-token';
const probeEmail = () => `warm-probe-${randomBytes(6).toString('hex')}@example.test`;

async function call(fetcher, url, { method = 'GET', headers = {}, body, timeoutMs = 15000 } = {}) {
  const response = await fetcher(url, {
    method,
    redirect: 'manual',
    cache: 'no-store',
    headers: { ...headers, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* a page or plain answer */ }
  return { status: response.status, text, json, headers: response.headers };
}

/** Whether an answer names only the expected build (the candidate alone), or is missing it. */
function namesBuild(text, expected) {
  if (!expected) return true;
  if (typeof text !== 'string' || !text.includes(expected)) return false;
  const others = [...text.matchAll(/data-dpl-id="(g[0-9a-f]+)"/g)].map(match => match[1]).filter(id => id !== expected);
  return others.length === 0;
}

/**
 * Probes one candidate privately as a real signed-in Member and cleans its fixture rows up.
 * @param {{origin:string, expectedIdentity?:string|null, supabaseUrl?:string, anonKey?:string, serviceKey?:string, role?:string, checkBoard?:boolean, company?:string|null, fetcher?:typeof fetch, timeoutMs?:number}} options
 * @returns {Promise<{ok:boolean,code:string,reason:string,checks:{name:string,ok:boolean,status:number|null,reason?:string}[],identity:string|null,cleanup:{ok:boolean,errors:string[]},role:string|null,connectionClosures:number}>}
 */
export async function probeCandidate({
  origin,
  expectedIdentity = null,
  supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || origin,
  anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY,
  role = process.env.GTMWORKS_WEB_ROLE ?? 'owner',
  checkBoard = true,
  company: asked = null,
  fetcher = fetch,
  timeoutMs = 15000,
} = {}) {
  const checks = [];
  const cleanupErrors = [];
  const cleanupTasks = [];
  const add = (name, ok, status, reason) => { checks.push({ name, ok, status: status ?? null, ...(reason ? { reason } : {}) }); };
  let reason = 'the candidate did not answer every probe';
  let identity = null;
  try {
    if (!origin || !anonKey || !serviceKey) {
      return { ok: false, code: 'missing-evidence', reason: 'the probe was not given its origin and install keys', checks, identity, cleanup: { ok: true, errors: [] }, role, connectionClosures: 0 };
    }
    const health = await call(fetcher, `${origin}/api/health`, { timeoutMs });
    add('app-health', health.status === 200 && health.json?.ok === true && health.json?.db === true, health.status, health.status === 200 && health.json?.ok === true && health.json?.db === true ? '' : `health answered ${health.status} ${health.text.slice(0, 80)}`);
    const signIn = await call(fetcher, `${origin}/sign-in`, { timeoutMs });
    add('sign-in-page', signIn.status === 200 && namesBuild(signIn.text, expectedIdentity), signIn.status, expectedIdentity && !namesBuild(signIn.text, expectedIdentity) ? 'the page did not name the expected build alone' : '');
    if (expectedIdentity && signIn.status === 200) identity = expectedIdentity;
    add('page-role', role === 'page', null, role === 'page' ? '' : `the warm candidate must run with GTMWORKS_WEB_ROLE=page (it ran ${role})`);

    const serviceHeaders = { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, Prefer: 'resolution=ignore-duplicates' };
    const companies = await call(fetcher, `${supabaseUrl}/rest/v1/companies?select=id,slug${asked ? `&id=eq.${encodeURIComponent(asked)}` : ''}&limit=1`, { headers: serviceHeaders, timeoutMs });
    const company = Array.isArray(companies.json) ? companies.json[0] : null;
    add('company-read', companies.status === 200 && Boolean(company?.id && company?.slug), companies.status, companies.status === 200 && company?.id ? '' : 'no Company could be read for the signed-in probe');
    if (!company?.id) {
      return { ok: false, code: 'missing-company', reason: 'the install has no Company to probe behind its sign-in', checks, identity, cleanup: { ok: true, errors: [] }, role, connectionClosures: 0 };
    }
    const password = `probe-${randomBytes(12).toString('hex')}`;
    const email = probeEmail();
    const madeUser = await call(fetcher, `${supabaseUrl}/auth/v1/admin/users`, { method: 'POST', headers: serviceHeaders, body: { email, password, email_confirm: true }, timeoutMs });
    const userId = madeUser.json?.id ?? madeUser.json?.user?.id ?? null;
    add('probe-session-created', (madeUser.status === 200 || madeUser.status === 201) && Boolean(userId), madeUser.status, madeUser.status === 200 || madeUser.status === 201 ? '' : `the probe user was refused: ${madeUser.status}`);
    if (!userId) return { ok: false, code: 'probe-failed', reason: 'the probe user could not be made', checks, identity, cleanup: { ok: cleanupErrors.length === 0, errors: cleanupErrors }, role, connectionClosures: 0 };
    cleanupTasks.push(async () => {
      const removed = await call(fetcher, `${supabaseUrl}/auth/v1/admin/users/${userId}`, { method: 'DELETE', headers: serviceHeaders, timeoutMs });
      if (![200, 204, 404].includes(removed.status)) cleanupErrors.push(`auth user ${removed.status}`);
    });
    const madePerson = await call(fetcher, `${supabaseUrl}/rest/v1/people`, { method: 'POST', headers: serviceHeaders, body: { id: userId, name: 'Warm-up probe' }, timeoutMs });
    add('probe-person', madePerson.status === 200 || madePerson.status === 201, madePerson.status);
    if (madePerson.status === 200 || madePerson.status === 201) {
      cleanupTasks.push(async () => {
        const removed = await call(fetcher, `${supabaseUrl}/rest/v1/people?id=eq.${encodeURIComponent(userId)}`, { method: 'DELETE', headers: serviceHeaders, timeoutMs });
        if (![200, 204, 404].includes(removed.status)) cleanupErrors.push(`person ${removed.status}`);
      });
    }
    const madeMember = await call(fetcher, `${supabaseUrl}/rest/v1/members`, { method: 'POST', headers: serviceHeaders, body: { company_id: company.id, person_id: userId, role: 'contributor' }, timeoutMs });
    add('probe-member', madeMember.status === 200 || madeMember.status === 201, madeMember.status);
    if (madeMember.status === 200 || madeMember.status === 201) {
      cleanupTasks.push(async () => {
        const removed = await call(fetcher, `${supabaseUrl}/rest/v1/members?person_id=eq.${encodeURIComponent(userId)}&company_id=eq.${encodeURIComponent(company.id)}`, { method: 'DELETE', headers: serviceHeaders, timeoutMs });
        if (![200, 204, 404].includes(removed.status)) cleanupErrors.push(`member ${removed.status}`);
      });
    }
    const signed = await call(fetcher, `${supabaseUrl}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: anonKey }, body: { email, password }, timeoutMs });
    add('authenticated-sign-in', signed.status === 200 && typeof signed.json?.access_token === 'string', signed.status, signed.status === 200 ? '' : `sign-in answered ${signed.status}`);
    if (signed.status !== 200 || typeof signed.json?.access_token !== 'string') {
      reason = 'the synthetic Member could not sign in';
      return { ok: false, code: 'sign-in-failed', reason, checks, identity, cleanup: await finish(cleanupTasks, cleanupErrors), role, connectionClosures: 0 };
    }
    const cookie = `${cookieName}=base64-${Buffer.from(JSON.stringify(signed.json)).toString('base64url')}`;
    const page = await call(fetcher, `${origin}/c/${company.slug}/home`, { headers: { cookie, origin }, timeoutMs });
    const pageOk = page.status === 200 && namesBuild(page.text, expectedIdentity);
    add('authenticated-app', pageOk, page.status, pageOk ? '' : page.status !== 200 ? `the Company page answered ${page.status}` : 'the Company page did not name the expected build alone');
    if (checkBoard) {
      const me = await call(fetcher, `${origin}/c/${company.slug}/plan/addon/api/me`, { headers: { cookie, origin }, timeoutMs });
      const meOk = me.status === 200 && typeof me.json?.role === 'string';
      add('board-gate', meOk, me.status, meOk ? '' : `the Add-on gate answered ${me.status}`);
      const boards = await call(fetcher, `${origin}/c/${company.slug}/plan/addon/api/boards`, { headers: { cookie, origin }, timeoutMs });
      const boardsOk = boards.status === 200 && Array.isArray(boards.json);
      add('board-read', boardsOk, boards.status, boardsOk ? '' : `the gated boards read answered ${boards.status}`);
    }
    const failed = checks.find(check => !check.ok);
    if (failed) {
      return { ok: false, code: failed.name, reason: failed.reason || `the ${failed.name} probe failed`, checks, identity, cleanup: await finish(cleanupTasks, cleanupErrors), role, connectionClosures: 0 };
    }
    return { ok: true, code: 'probed', reason: 'the candidate answered real authenticated app and board probes behind the Add-on gate', checks, identity, cleanup: await finish(cleanupTasks, cleanupErrors), role, connectionClosures: 0 };
  } catch (error) {
    const message = String(/** @type {Error} */ (error)?.message ?? error).slice(0, 160);
    add('probe', false, null, message);
    return { ok: false, code: 'probe-failed', reason: `the candidate probe failed: ${message}`, checks, identity, cleanup: await finish(cleanupTasks, cleanupErrors), role, connectionClosures: 1 };
  }
}

async function finish(tasks, errors) {
  for (const task of tasks.reverse()) {
    try { await task(); } catch (error) { errors.push(String(/** @type {Error} */ (error)?.message ?? error).slice(0, 80)); }
  }
  return { ok: errors.length === 0, errors };
}
