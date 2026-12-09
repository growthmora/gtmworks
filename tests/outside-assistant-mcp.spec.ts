import { execFileSync } from 'node:child_process';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { test, expect, freshSeed, laneRows } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { dbContainerOf } from './lane.mjs';
import { connectOutsideAssistant, outsideAssistantAuth, outsideAssistantOrigin, outsideAssistantTokens } from './outside-assistant';

// #2134 (ADR 0051): the /mcp seam, end to end. A real MCP client from the SDK, with an Outside assistant's own token,
// talks to the lane's real web server. It lists the Member's Companies and the Agents picked for them in one Company, an
// Agent not picked for them is absent, a Company they left is gone on the next call, the connection renews through its
// refresh token for 30 days, and a revoked grant refuses the next call with the OAuth error that makes a client sign in.
const company = '10000000-0000-0000-0000-000000000001';
const aleem = '10000000-0000-0000-0000-000000000003';
const person = '20000000-0000-0000-0000-000000000005';
const lead = 'a1384000-0000-4000-8000-000000000001';
const nour = 'a1384000-0000-4000-8000-000000000002';
const hidden = 'a1384000-0000-4000-8000-000000000003';
const query = (sql: string) => execFileSync('docker', ['exec', '-i', dbContainerOf(), 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qc', sql], { encoding: 'utf8' });

let fake: Awaited<ReturnType<typeof laneHermes>>;
let flow: Awaited<ReturnType<typeof outsideAssistantTokens>>;
let current = '';
test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ browser }, testInfo) => {
 test.setTimeout(120000);
 freshSeed(testInfo);
 fake = await laneHermes();
 // The main Agent every Member sees, the Agent picked for multi, and one picked for nobody.
 query(`insert into public.hermes_agents(id,company_id,name,speciality,is_default,profile) values
  ('${lead}','${company}','Lead','General',true,'co-${company.replaceAll('-','')}'),
  ('${nour}','${company}','Nour','Writes the posts.',false,'ag-mcp-nour'),
  ('${hidden}','${company}','Hidden','Kept from the Contributor.',false,'ag-mcp-hidden');
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${person}','${nour}');`);
 flow = await outsideAssistantTokens(browser, 'multi@example.com', 'Claude');
 current = flow.tokens.access_token;
});
test.afterAll(async () => { await flow?.context.close(); await fake?.close(); });

/** One tool's answer, as the JSON its text carries. */
async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
 const result = await client.callTool({ name, arguments: args });
 expect(result.isError).toBeFalsy();
 const text = (result.content as Array<{ type: string; text?: string }>).find(part => part.type === 'text')?.text || '';
 return JSON.parse(text);
}

test('the tools list the Member\'s Companies and the Agents picked for them, and one not picked is absent', async () => {
 const client = await connectOutsideAssistant(current);
 try {
  expect((await client.listTools()).tools.map(tool => tool.name).sort()).toEqual(['list_agents', 'list_companies']);
  expect(await call(client, 'list_companies')).toEqual({ companies: [{ slug: 'aleem', name: 'Aleem' }, { slug: 'rs-learning', name: 'RS Learning' }] });
  expect(await call(client, 'list_agents', { company: 'rs-learning' })).toEqual({ agents: [{ name: 'Lead', speciality: 'General' }, { name: 'Nour', speciality: 'Writes the posts.' }] });
  // The Contributor is not a Member of R&S Consultations, so that Company is refused.
  expect((await client.callTool({ name: 'list_agents', arguments: { company: 'rs-consultations' } })).isError).toBe(true);
 } finally { await client.close(); }
});

test('a Company the Member left is gone on the next call', async () => {
 query(`update public.members set removed_at=now() where company_id='${aleem}' and person_id='${person}'`);
 const client = await connectOutsideAssistant(current);
 try {
  expect(await call(client, 'list_companies')).toEqual({ companies: [{ slug: 'rs-learning', name: 'RS Learning' }] });
  expect((await client.callTool({ name: 'list_agents', arguments: { company: 'aleem' } })).isError).toBe(true);
 } finally { await client.close(); }
});

test('the connection renews itself through its refresh token and lives 30 days', async () => {
 const response = await flow.context.request.post(`${outsideAssistantAuth}/oauth/token`, {
  form: { grant_type: 'refresh_token', refresh_token: flow.tokens.refresh_token, client_id: flow.clientId },
 });
 expect(response.status()).toBe(200);
 const renewed = await response.json() as { access_token: string };
 expect(renewed.access_token).not.toBe(current);
 current = renewed.access_token;
 const client = await connectOutsideAssistant(current);
 try { expect((await call(client, 'list_companies')).companies.map((one: { slug: string }) => one.slug)).toEqual(['rs-learning']); } finally { await client.close(); }
 const [session] = laneRows(`select extract(epoch from not_after-created_at) as seconds from auth.sessions where user_id='${person}' and oauth_client_id='${flow.clientId}' order by created_at desc limit 1`);
 expect(Number(session.seconds)).toBeGreaterThan(29 * 24 * 3600);
 expect(Number(session.seconds)).toBeLessThanOrEqual(30 * 24 * 3600 + 60);
});

test('a revoked token is refused with the OAuth error that makes a client sign in again', async ({ request }) => {
 const revoked = await request.delete(`${outsideAssistantAuth}/user/oauth/grants?client_id=${flow.clientId}`, { headers: { authorization: `Bearer ${current}` } });
 expect(revoked.status()).toBe(204);
 const refused = await request.post(`${outsideAssistantOrigin}/mcp`, {
  headers: { authorization: `Bearer ${current}`, 'content-type': 'application/json' },
  data: { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } },
 });
 expect(refused.status()).toBe(401);
 expect(refused.headers()['www-authenticate']).toContain('error="invalid_token"');
 await expect(connectOutsideAssistant(current)).rejects.toThrow();
});
