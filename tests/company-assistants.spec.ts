import { execFileSync } from 'node:child_process';
import { test, expect, freshSeed } from './fresh-seed';
import { signIn } from './sign-in';
import { dbContainerOf } from './lane.mjs';
import { connectOutsideAssistant, outsideAssistantOrigin, outsideAssistantTokens } from './outside-assistant';

// #2140 (ADR 0051): an Administrator sees the Outside assistants of their Company's Members in Settings › Members, with
// when each was granted and last used, and Revoke ends one. The next /mcp call with that assistant's token is refused.
// An Administrator of another Company sees nothing of these Members' assistants; the browser is not the gate (the
// database functions in supabase/tests/company_outside_assistants.sql are), so the panel is absent for them.
const query = (sql: string) => execFileSync('docker', ['exec', '-i', dbContainerOf(), 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qc', sql], { encoding: 'utf8' });
const review = 'مراجع';

test.describe.configure({ mode: 'serial' });
test.beforeAll(({}, testInfo) => {
 freshSeed(testInfo);
 // A second Company whose Administrator is Manager of RS Learning: their own panel is empty, and none of RS Learning's
 // Members' assistants show there or here.
 query(`insert into public.company_engines(id,address,key_encrypted) values ('e2140000-0000-4000-8000-000000000001','http://127.0.0.1:8642','seed');
  insert into public.companies(id,slug,name,engine_id) values ('19000000-0000-4000-8000-000000000214','elsewhere-2140','Elsewhere','e2140000-0000-4000-8000-000000000001');
  insert into public.members(company_id,person_id,role) values ('19000000-0000-4000-8000-000000000214','20000000-0000-0000-0000-000000000002','owner');`);
});

test('an Administrator sees and revokes a Member\'s assistant, and its next call is refused', async ({ browser, request }) => {
 test.setTimeout(120000);
 const flow = await outsideAssistantTokens(browser, 'reviewer@example.com', 'Claude');
 // One call, so the panel has a "last used" to show.
 const client = await connectOutsideAssistant(flow.tokens.access_token);
 await client.callTool({ name: 'list_companies', arguments: {} });
 await client.close();
 const context = await browser.newContext();
 const page = await context.newPage();
 try {
  await signIn(page, 'omar@example.com', '/c/rs-learning/settings?section=members');
  await expect(page.getByRole('heading', { name: /Members. assistants/ })).toBeVisible();
  const row = page.locator('.panel-row').filter({ hasText: 'Claude' }).filter({ hasText: review });
  await expect(row.getByText(`For ${review}`, { exact: false })).toBeVisible();
  await expect(row.getByText(/^For .* · Granted .* · Last used /)).toBeVisible();
  await page.getByRole('button', { name: `Revoke Claude for ${review}` }).click();
  await expect(page.getByText('No member has an assistant with access.')).toBeVisible();
  const refused = await request.post(`${outsideAssistantOrigin}/mcp`, {
   headers: { authorization: `Bearer ${flow.tokens.access_token}`, 'content-type': 'application/json' },
   data: { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } },
  });
  expect(refused.status()).toBe(401);
  expect(refused.headers()['www-authenticate']).toContain('error="invalid_token"');
  await expect(connectOutsideAssistant(flow.tokens.access_token)).rejects.toThrow();
 } finally {
  await context.close();
  await flow.context.close();
 }
});

test('an Administrator of another Company sees none of these Members\' assistants', async ({ browser }) => {
 test.setTimeout(120000);
 const flow = await outsideAssistantTokens(browser, 'multi@example.com', 'Hermes');
 const context = await browser.newContext();
 const page = await context.newPage();
 try {
  // The Manager of RS Learning is an Administrator of Elsewhere alone: Elsewhere's panel is there and empty, and RS
  // Learning's Members section has no panel at all.
  await signIn(page, 'manager@example.com', '/c/elsewhere-2140/settings?section=members');
  await expect(page.getByRole('heading', { name: /Members. assistants/ })).toBeVisible();
  await expect(page.getByText('No member has an assistant with access.')).toBeVisible();
  await page.goto('/c/rs-learning/settings?section=members');
  await expect(page.locator('.ta-table')).toBeVisible();
  await expect(page.getByRole('heading', { name: /Members. assistants/ })).toHaveCount(0);
 } finally {
  await context.close();
  await flow.context.close();
 }
});
