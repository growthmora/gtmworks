// The probe of #5940 (run.sh beside it, docs/engine-probes/saved-figure.md): gtmworks's plugin calls a Company's own App by its name, with
// no model, in the profile of an Agent that holds it. Every line says what was asked and what the Engine answered.
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { api, engine, main, manage, makeProfile, must, restartEngine, sleep } from '../engine-stack/engine.mjs';
import { add, conn, consent, start, vendor } from '../app-life/lib.mjs';
import { shareSignIn, joinSignIn } from '../../../lib/engine/app-sign-ins.mjs';

const A = `ag-${'a'.repeat(32)}`, B = `ag-${'b'.repeat(32)}`, SHOP = 'shop-books';
let bad = 0;
const answer = (what, got, want) => {
 const said = JSON.stringify(got), same = said === JSON.stringify(want); if (!same) bad++;
 console.log(`${same ? 'ok ' : 'ANSWER CHANGED '}${what}: ${said}${same ? '' : ` (recorded: ${JSON.stringify(want)})`}`);
};
const call = async (profile, server, tool, args) => must(`${server} ${tool}`, api('/savedfigure', { method: 'POST', timeout: 90000, body: { profile, server, tool, arguments: args } }));
const day = back => new Date(Date.now() - back * 86400000).toISOString().slice(0, 10);
const question = { model: 'crm.lead', domain: [['create_date', '>=', `${day(7)}T00:00:00`], ['create_date', '<', `${day(0)}T00:00:00`]], limit: 1, fields: ['id'] };
// The handler answers a text: an object with `result`, which is the App's own JSON as text, or with `error`.
const body = said => { const made = JSON.parse(said.raw); return made.error ?? JSON.parse(made.result); };
const odoo = lines => execSync(process.env.ODOO_SHELL, { input: `${lines}\nenv.cr.commit()\n`, stdio: ['pipe', 'pipe', 'pipe'] });
const until = async (what, ready, seconds = 180) => { const from = Date.now(); for (;;) { const got = await ready(); if (got) return got; if (Date.now() - from > seconds * 1000) throw new Error(`never: ${what}`); await sleep(2000); } };

await main(async () => {
 console.log(`Engine ${engine.image}`);
 for (const profile of [A, B]) await makeProfile(profile);
 await must('the Company\'s own App', manage(`/api/mcp/servers?profile=${A}`, { method: 'POST', body: { name: SHOP, url: process.env.SHOP_ADDRESS, auth: 'none', profile: A } }));
 await must('on', manage(`/api/config?profile=${A}`, { method: 'PUT', body: { config: { mcp_servers: { [SHOP]: { enabled: true } } } } }));
 const before = await call(A, SHOP, 'search_records', question);
 answer('an App the gateway has not connected yet', { known: before.known, handler: before.handler }, { known: false, handler: false });
 const from = Date.now();
 const first = await until('the App connects', async () => { const said = await call(A, SHOP, 'search_records', question); return said.handler && said; });
 console.log(`ok  it is there ${Math.round((Date.now() - from) / 1000)} s after it was added, with no Run made`);
 answer('called by its name, on no allowlist', body(first).total, 7);
 answer('the same call through ctx.call_mcp', first.call_mcp, "Plugin 'savedfigure' is not allowed to call MCP server 'shop");
 const aggregated = await call(A, SHOP, 'aggregate_records', { model: 'crm.lead', domain: question.domain, groupby: [], aggregates: ['__count'] });
 answer('a total the source itself works out', [body(aggregated).groups.map(one => one.__count), body(aggregated).has_more], [[7], false]);
 const marks = {}; for (const tool of ['search_records', 'aggregate_records', 'create_record']) marks[tool] = (await call(B, SHOP, tool, {})).reads;
 answer('the marks asked in the profile that does not hold it', marks, { search_records: null, aggregate_records: null, create_record: null });
 for (const tool of Object.keys(marks)) marks[tool] = (await must('marks', api('/savedfigure', { method: 'POST', body: { profile: A, server: SHOP, tool } }))).reads;
 answer('its maker\'s read-only marks', marks, { search_records: true, aggregate_records: true, create_record: false });
 answer('an Agent that does not hold it', await call(B, SHOP, 'search_records', question).then(said => [said.known, said.handler]), [false, false]);
 odoo(`env['crm.lead'].create({'name': 'Planted', 'type': 'opportunity'})\nenv.flush_all()\nenv.cr.execute("UPDATE crm_lead SET create_date = now() at time zone 'utc' - interval '2 days' WHERE name = 'Planted'")`);
 answer('one planted row moves it by one', body(await call(A, SHOP, 'search_records', question)).total, 8);
 // An App signed in to with OAuth.
 await add(A, 'shop-desk', 'keep.desk'); await joinSignIn(conn(A), { app: 'shop-desk', profiles: [A] });
 answer('an OAuth App nobody signed in to', await call(A, 'shop-desk', 'echo', { text: '1' }).then(said => [said.known, said.handler]), [false, false]);
 answer('signed in to', (await consent(A, 'shop-desk', await start(A, 'shop-desk', 'keep.desk'))).state, 'approved'); await shareSignIn(conn(A), 'shop-desk');
 const desk = await until('the OAuth App connects', async () => { const said = await call(A, 'shop-desk', 'echo', { text: '1' }); return said.handler && said; });
 answer('a tool whose maker said nothing of reading', [desk.reads, JSON.parse(desk.raw)], [false, { result: 'echo 1' }]);
 await vendor('keep.desk', { kill: 'all' });
 const out = JSON.parse((await call(A, 'shop-desk', 'echo', { text: '1' })).raw);
 answer('signed out at the vendor, the first call', [out.needs_reauth, out.error.split('.')[0]], [true, "MCP server 'shop-desk' requires re-authentication"]);
 answer('and the next', await call(A, 'shop-desk', 'echo', { text: '1' }).then(said => [said.known, said.handler]), [true, false]);
 // The App's own word that Odoo took the key back, and what its third error in a row does to everybody who calls the App.
 odoo('env["res.users.apikeys"].sudo().search([]).unlink()');
 const refused = []; for (let turn = 1; turn <= 4; turn++) refused.push(body(await call(A, SHOP, 'search_records', question)).slice(0, 86));
 const key = 'Error executing tool search_records: Connection error: Authentication failed: Odoo refu', paused = "MCP server 'shop-books' rejected the last 3 calls (it is reachable; see the error text t";
 answer('Odoo took the key back, four calls', refused, [key, key, key, paused].map(one => one.slice(0, 86)));
 process.kill(Number(readFileSync(process.env.SERVER_PID_FILE, 'utf8')));
 await restartEngine();
 const gone = []; for (const app of [SHOP, 'shop-desk']) gone.push(await call(A, app, app === SHOP ? 'search_records' : 'echo', {}).then(said => [said.known, said.reads, said.handler]));
 answer('the Engine started again with the one server gone and the other signed out', gone, [[false, null, false], [false, null, false]]);
 const sessions = []; for (const profile of [A, B]) { const runs = await must('sessions', manage(`/api/sessions?profile=${profile}&limit=5`)); sessions.push((runs.sessions ?? runs).length); }
 answer('sessions made', sessions, [0, 0]);
 if (bad) throw new Error(`${bad} answers changed`);
});
