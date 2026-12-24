// The fake Engine of `npm run cloud:up` (scripts/cloud-hermes.mjs) with one more door, POST http://127.0.0.110:8999/fill,
// that puts the year-old Company's sessions, Routines, Skills, files and Tasks in its memory at once. Run in place of it.
import { createServer } from 'node:http';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fill } from './fill.mjs';
// GTM_ROOT: another checkout whose fake Engine and plugin to run (a branch being tried).
const root = process.env.GTM_ROOT ? new URL(`file://${process.env.GTM_ROOT}/`) : new URL('../../', import.meta.url);
const copy = new URL('scripts/.year-hermes.mjs', root);
writeFileSync(copy, readFileSync(new URL('scripts/cloud-hermes.mjs', root), 'utf8').replace('const fake=await', 'export const fake=await'));
const { fake } = await import(copy.href); rmSync(copy);
createServer(async (request, response) => { let body = ''; for await (const part of request) body += part;
 try { const asked = JSON.parse(body); if (asked.profiles) { for (const name of asked.profiles) if (!fake.settings.profiles.has(name)) fake.settings.profiles.set(name, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} }); return response.end('{}'); } const made = fill(fake.settings, asked); response.end(JSON.stringify(made)); } catch (error) { response.statusCode = 500; response.end(String(error?.stack)); } }).listen(8999, '127.0.0.110');
