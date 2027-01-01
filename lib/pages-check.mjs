import { createHmac, randomUUID } from 'node:crypto';
import { ownerKey, privateHeader } from './open-turns-read.mjs';

// The private check of a new version before a visitor reaches it (#4495, ADR 0088), run in the new app's own container by
// scripts/pages-switch.sh: the app and its database answer, and a signed-in person's page and Plan board are drawn, the
// pages by the new build alone.
//
// It is signed in as one Administrator who is there already, and changes nothing anyone could see: a person made for it
// would be a Member of a real Company, whom everyone there sees come and go, whose joining makes a one-person Company a team,
// and whom the database lets nobody delete. The host, which holds the install's own keys, opens a session of ten minutes
// for it (one row of auth.sessions, no sign-in, no email, no token of the person's touched) and deletes it once the check
// is done; the check reads whether each page came and whose build drew it, and keeps none of it.

const cookieName = 'sb-gtmworks-auth-token';
// As long as the row the host opens (scripts/pages-switch.sh sw_lasts). The app's auth client takes a session for spent 90
// seconds before its end and asks for a refresh, which this one has none of (#5896).
const sessionSeconds = 600;
/** @param {unknown} value */
const part = value => Buffer.from(JSON.stringify(value)).toString('base64url');

/** The cookie of a session the host opened, signed with the install's own secret, which Auth and the database's API verify
 * with (docker-compose.install.yml GOTRUE_JWT_SECRET, PGRST_JWT_SECRET).
 * @param {{secret:string,issuer:string,session:string,person:string,now?:number}} opened `issuer` as this install's Auth names itself, which
 * a page holds a token to (lib/session-token.mjs) */
export function checkCookie({ secret, issuer, session, person, now = Date.now() }) {
  const at = Math.floor(now / 1000), expires = at + sessionSeconds;
  // The second step counts as taken, so a person who has one is no other case.
  const claims = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ iss: issuer, sub: person, aud: 'authenticated', role: 'authenticated', session_id: session, aal: 'aal2', iat: at, exp: expires })}`;
  const token = `${claims}.${createHmac('sha256', secret).update(claims).digest('base64url')}`;
  return `${cookieName}=base64-${part({ access_token: token, token_type: 'bearer', expires_in: sessionSeconds, expires_at: expires, refresh_token: '', user: { id: person } })}`;
}

/** Whether an answer was drawn by this build and no other. @param {string} text @param {string} build */
const drawnBy = (text, build) => { const named = [...text.matchAll(/data-dpl-id="([^"]*)"/g)].map(match => match[1]); return named.length > 0 && named.every(one => one === build); };

/**
 * @param {{origin:string,build:string,cookie?:string,slug?:string,board?:boolean,company?:string,rounds?:number,fetcher?:typeof fetch}} asked `cookie` and
 * `slug` an Administrator's session and Company, none on an install that has no Company yet; `board` whether that Company has the Plan board on;
 * `company` that Company's id, for a version that does not hold yet: its way of taking a message is asked too, with one the database
 * refuses, as nobody has such an Agent. Nothing is written, and the first person's message is not the first it ever handles;
 * `rounds` how many times it is all asked: a process answers its first requests several times slower than the ones after, and
 * those are better this check's than a person's
 * @returns {Promise<{ok:true}|{ok:false,code:string,reason:string}>} the first thing that is not as it should be
 */
export async function checkPages({ origin, build, cookie = '', slug = '', board = false, company = '', rounds = 1, fetcher = fetch }) {
  /** @type {[string, string, (text:string)=>boolean][]} */
  const asks = [
    ['app', '/api/health', text => JSON.parse(text).db === true],
    ['sign-in', '/sign-in', text => drawnBy(text, build)],
    ...slug ? /** @type {[string, string, (text:string)=>boolean][]} */ ([['company-page', `/c/${slug}/home`, text => drawnBy(text, build)]]) : [],
    ...slug && board ? /** @type {[string, string, (text:string)=>boolean][]} */ ([
      ['plan-board', `/c/${slug}/plan/addon/api/me`, text => typeof JSON.parse(text).role === 'string'],
      ['plan-boards', `/c/${slug}/plan/addon/api/boards`, text => Array.isArray(JSON.parse(text))]]) : [],
  ];
  const key = company ? await ownerKey() ?? '' : '';
  const message = async () => {
    const answer = await fetcher(`${origin}/api/conversations`, { method: 'POST', redirect: 'manual', cache: 'no-store', headers: { cookie, 'content-type': 'application/json', [privateHeader]: key },
      body: JSON.stringify({ company, conversation: randomUUID(), sendKey: randomUUID(), agent: randomUUID(), message: '.' }), signal: AbortSignal.timeout(15000) });
    await answer.arrayBuffer();
    return answer.status;
  };
  for (const [code, path, good] of Array.from({ length: rounds }, () => company ? [...asks, /** @type {[string, string, (text:string)=>boolean]} */ (['message', '', () => true])] : asks).flat()) {
    try {
      if (code === 'message') { const status = await message(); if (status >= 400 && status < 500) continue; return { ok: false, code, reason: `answered ${status}` }; }
      const answer = await fetcher(`${origin}${path}`, { redirect: 'manual', cache: 'no-store', headers: cookie && path.startsWith('/c/') ? { cookie } : {}, signal: AbortSignal.timeout(15000) });
      const text = await answer.text();
      if (answer.status !== 200) return { ok: false, code, reason: `answered ${answer.status}` };
      if (!good(text)) return { ok: false, code, reason: 'answered, and not as this version should' };
    } catch (error) { return { ok: false, code, reason: `did not answer: ${error instanceof Error ? error.name : 'unknown'}` }; }
  }
  return { ok: true };
}
