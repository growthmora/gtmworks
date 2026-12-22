import { randomUUID, timingSafeEqual } from 'node:crypto';
import { cappedBody } from '../request-body.mjs';
import { engineOf, serviceDb } from '../company-engine.mjs';
import { cleanContent } from './posts.mjs';
import { deskError, studioDesk } from './desk.mjs';
import { keepMedia } from './media.mjs';

// An Agent's Studio tools, answered (lab; lib/engine/gtmworks-plugin/studio.py): each call carries its Company's one Engine
// key and the profile it runs in, which together name one Agent, exactly as a Plan board member's tools do
// (lib/plan-board-member-agent.mjs), and nothing the Agent says can name another. It works the same desk as an outside
// assistant (desk.mjs). There is no path here that approves or publishes a post: a person does both.

const said = (/** @type {number} */ status, /** @type {unknown} */ body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const statuses = /** @type {Record<string,number>} */ ({ missing: 404, changed: 409, findings: 409, unavailable: 503 });
const same = (/** @type {string} */ given, /** @type {string} */ kept) => { const a = Buffer.from(given), b = Buffer.from(kept); return a.length === b.length && timingSafeEqual(a, b); };

/** Which Agent a request is, by its Company's Engine key and its profile; null for any other. @param {any} db @param {Headers} headers @param {(company:string)=>Promise<any>} engine */
export async function companyAgentOf(db, headers, engine) {
 const key = /^Bearer (\S{1,512})$/.exec(headers.get('authorization') ?? '')?.[1], profile = headers.get('x-gtmworks-profile') ?? '';
 if (!key || !/^[a-zA-Z0-9_-]{1,100}$/.test(profile)) return null;
 const found = await db.rpc('agents_of_profile', { asked: profile });
 if (found.error) return 'unavailable';
 const rows = Array.isArray(found.data) ? found.data : [], keys = await Promise.all(rows.map(row => engine(row.company_id).then(held => held?.key, () => null)));
 const matched = rows.filter((_, at) => typeof keys[at] === 'string' && keys[at] && same(key, keys[at]));
 return matched.length === 1 ? { agent: String(matched[0].agent_id), company: String(matched[0].company_id) } : null;
}
/** @param {any} db @param {string} company @param {string} agent @returns {import('./desk.mjs').Hands} */
const handsOf = (db, company, agent) => {
 const one = async (/** @type {string} */ name, /** @type {object} */ values) => { const { data, error } = await db.rpc(name, { c: company, agent, ...values }); return error ? { error: deskError(error) } : { post: data }; };
 return {
  posts: async () => { const { data, error } = await db.rpc('agent_posts', { c: company }); return error ? null : data.map((/** @type {any} */ post) => ({ ...post, content: cleanContent(post.content) })); },
  kit: async () => (await db.rpc('brand_of', { c: company })).data,
  save: (post, content, at, expected) => one('agent_post_save', { post, new_content: content, new_at: at, expected }),
  act: (post, act, note) => one('agent_post_act', { post, act, note }),
  count: (post, numbers) => one('agent_post_count', { post, new_numbers: numbers }),
  notes: async post => (await db.rpc('agent_post_notes', { c: company, post })).data ?? [],
 };
};

/**
 * One request of an Agent's Studio tool, answered.
 * @param {Request} request @param {{tool:string[],db?:any,engine?:(company:string)=>Promise<any>,keep?:typeof keepMedia}} asked
 */
export async function studioAgentAnswer(request, { tool, db = serviceDb(), engine = company => engineOf(company), keep = keepMedia }) {
 if (!db) return said(503, { error: 'unavailable' });
 const at = await companyAgentOf(db, request.headers, engine);
 if (at === 'unavailable') return said(503, { error: 'unavailable' });
 if (!at) return said(403, { error: 'notAnAgent' });
 const desk = studioDesk(handsOf(db, at.company, at.agent)), [what, post, part] = tool, url = new URL(request.url), key = `${request.method} ${what}${post ? '/:id' : ''}${part ? `/${part}` : ''}`;
 const body = async () => { const bytes = await cappedBody(request, 200000); if (!bytes) return null; try { const read = JSON.parse(new TextDecoder().decode(bytes)); return read && typeof read === 'object' && !Array.isArray(read) ? read : null; } catch { return null; } };
 const done = (/** @type {any} */ answer) => said(answer.error ? statuses[answer.error] ?? 400 : 200, answer);
 if (tool.length > 3) return said(404, { error: 'missing' });
 if (key === 'GET brand') return done(await desk.brand());
 if (key === 'GET posts') return done(await desk.list(Object.fromEntries(url.searchParams)));
 if (key === 'GET posts/:id') return done(await desk.read(post));
 if (key === 'POST posts') { const given = await body(); return done(given ? await desk.save(typeof given.key === 'string' ? given.key : randomUUID(), given, true) : { error: 'invalid' }); }
 if (key === 'PATCH posts/:id') { const given = await body(); return done(given ? await desk.save(post, given, false) : { error: 'invalid' }); }
 if (key === 'POST posts/:id/picture') {
  const kept = await keep(at.company, request.body); if (!('name' in kept)) return said(kept.refused === 'unavailable' ? 503 : 400, { error: kept.refused });
  const slide = Number(url.searchParams.get('slide')); return done(await desk.picture(post, kept.name, Number.isInteger(slide) && slide > 0 ? slide - 1 : null));
 }
 if (key === 'POST posts/:id/send') return done(await desk.send(post, (await body())?.note));
 if (key === 'POST posts/:id/notes') return done(await desk.note(post, (await body())?.text));
 if (key === 'PUT posts/:id/numbers') return done(await desk.numbers(post, await body()));
 return said(404, { error: 'missing' });
}
