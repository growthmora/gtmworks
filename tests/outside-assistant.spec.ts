import { discoverOAuthServerInfo } from '@modelcontextprotocol/sdk/client/auth.js';
import { test, expect, freshSeed, laneRunAsync } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import {
 authorizeOutsideAssistant, connectOutsideAssistant, exchangeOutsideAssistant,
 outsideAssistantAuth, outsideAssistantOrigin, outsideAssistantRedirect, outsideAssistantTokens, pkce, registerOutsideAssistant,
} from './outside-assistant';

// #2134 (ADR 0051): a Member adds the install's /mcp address to Claude. The client finds the sign-in from the address
// alone (the protected resource metadata and the authorization server's), registers itself, and the browser signs in and
// approves or denies on gtmworks's own consent screen. The account page lists the assistant with when it was granted and
// last used, Revoke ends it, and its next /mcp call is refused. The tools themselves are the other spec's.
let fake: Awaited<ReturnType<typeof laneHermes>>;
test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({}, testInfo) => { freshSeed(testInfo); fake = await laneHermes(); });
test.afterAll(async () => { await fake?.close(); });

test('a client given only the /mcp address finds the sign-in and registers itself', async ({ request }) => {
 const challenge = await request.get(`${outsideAssistantOrigin}/mcp`);
 expect(challenge.status()).toBe(401);
 const metadataUrl = /resource_metadata="([^"]+)"/.exec(challenge.headers()['www-authenticate'] || '')?.[1];
 expect(metadataUrl).toBe(`${outsideAssistantOrigin}/.well-known/oauth-protected-resource`);
 const found = await discoverOAuthServerInfo(new URL(`${outsideAssistantOrigin}/mcp`));
 expect(found.resourceMetadata?.resource).toBe(`${outsideAssistantOrigin}/mcp`);
 expect(found.authorizationServerUrl).toBe(outsideAssistantAuth);
 expect(found.authorizationServerMetadata?.registration_endpoint).toBe(`${outsideAssistantAuth}/oauth/clients/register`);
 const registered = await request.post(found.authorizationServerMetadata!.registration_endpoint!, {
  data: { client_name: 'Claude', redirect_uris: [outsideAssistantRedirect], token_endpoint_auth_method: 'none' },
 });
 expect(registered.status()).toBe(201);
 expect((await registered.json()).client_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
});

test('sign-in, then consent names the assistant and its Role; Deny grants nothing, Approve a token, and Revoke refuses the next call', async ({ browser, request }) => {
 test.setTimeout(120000);
 const context = await browser.newContext();
 const page = await context.newPage();
 try {
  const clientId = await registerOutsideAssistant(context.request, 'Claude');
  const first = pkce();
  // Deny: the client is sent access_denied and no grant is made.
  await signIn(page, 'omar@example.com', authorizeOutsideAssistant(clientId, first.challenge));
  await expect(page).toHaveURL(/\/oauth\/consent\?authorization_id=/);
  await expect(page.getByRole('heading', { name: 'Connect Claude' })).toBeVisible();
  // The Role is said once, over its Companies, each on a line of its own.
  await expect(page.getByRole('listitem').filter({ hasText: /^Administrator/ }).getByRole('listitem').filter({ hasText: /^RS Learning$/ })).toBeVisible();
  await expect(page.getByText(new RegExp(`sends you back to ${new URL(outsideAssistantRedirect).host.replaceAll('.', '\\.')}`))).toBeVisible();
  await page.getByRole('button', { name: 'Deny' }).click();
  await page.waitForURL(new RegExp(`^${outsideAssistantRedirect.replaceAll('.', '\\.')}\\?`));
  expect(new URL(page.url()).searchParams.get('error')).toBe('access_denied');
  await page.goto('/c/rs-learning/settings?section=account');
  await expect(page.getByText('Assistants with access')).toBeVisible();
  await expect(page.getByText('No assistant has access.')).toBeVisible();

  // Already signed in: a second request goes straight to the consent screen, and Approve issues the code.
  const second = pkce();
  await page.goto(authorizeOutsideAssistant(clientId, second.challenge, 'second'));
  await expect(page).toHaveURL(/\/oauth\/consent\?authorization_id=/);
  await page.getByRole('button', { name: 'Approve' }).click();
  await page.waitForURL(new RegExp(`^${outsideAssistantRedirect.replaceAll('.', '\\.')}\\?`));
  const code = new URL(page.url()).searchParams.get('code') || '';
  expect(code).toBeTruthy();
  const tokens = await exchangeOutsideAssistant(context.request, clientId, second.verifier, code);

  // The account page names it, when it was granted, and that it has not acted yet.
  await page.goto('/c/rs-learning/settings?section=account');
  await expect(page.getByText('Claude', { exact: true })).toBeVisible();
  await expect(page.getByText(/^Granted /)).toBeVisible();
  await expect(page.getByText('Not used yet')).toBeVisible();

  // One call marks it used, and the account page says so.
  const client = await connectOutsideAssistant(tokens.access_token);
  const companies = await client.callTool({ name: 'list_companies', arguments: {} });
  expect(companies.isError).toBeFalsy();
  await client.close();
  await page.reload();
  await expect(page.getByText(/Last used /)).toBeVisible();

  // Revoke: the row leaves, and the next call is refused with the OAuth error that makes the client sign in again.
  await page.getByRole('button', { name: 'Revoke Claude' }).click();
  await expect(page.getByText('No assistant has access.')).toBeVisible();
  const refused = await request.post(`${outsideAssistantOrigin}/mcp`, {
   headers: { authorization: `Bearer ${tokens.access_token}`, 'content-type': 'application/json' },
   data: { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } },
  });
  expect(refused.status()).toBe(401);
  expect(refused.headers()['www-authenticate']).toContain('error="invalid_token"');
  await expect(connectOutsideAssistant(tokens.access_token)).rejects.toThrow();
 } finally { await context.close(); }
});

test('an assistant\'s sign-in is held to /mcp: the account, storage, the database\'s API and the app\'s own pages refuse it, and the person\'s own still reads (ADR 0051, item 1)', async ({ browser, request }) => {
 test.setTimeout(120000);
 const flow = await outsideAssistantTokens(browser, 'manager@example.com', 'Claude');
 try {
  const { apikey } = await request.get('/api/config').then(async answer => ({ apikey: (await answer.json()).anonKey as string }));
  const headers = { apikey, authorization: `Bearer ${flow.tokens.access_token}` };
  expect((await request.put(`${outsideAssistantAuth}/user`, { headers, data: { user_metadata: { tried: true } } })).status()).toBe(403);
  expect((await request.get(`${outsideAssistantOrigin}/storage/v1/object/list/creatives`, { headers })).status()).toBe(403);
  const row = `${outsideAssistantOrigin}/rest/v1/members?select=role&person_id=eq.20000000-0000-0000-0000-000000000002`;
  const refused = await request.get(row, { headers });
  expect(refused.status()).toBe(403);
  expect((await refused.json()).message).toBe('outsideAssistantDoor');
  // Its own session's start is the one read with no key, so an update never makes it sign in again.
  expect((await request.post(`${outsideAssistantOrigin}/rest/v1/rpc/outside_assistant_started`, { headers, data: {} })).status()).toBe(200);
  // The same token as the browser's session cookie signs no page in.
  const session = Buffer.from(JSON.stringify({ ...flow.tokens, expires_at: Math.floor(Date.now() / 1000) + 3000, token_type: 'bearer', user: null })).toString('base64url');
  const asBrowser = await browser.newContext();
  try {
   const own = await flow.context.cookies();
   const name = own.map(cookie => cookie.name.replace(/\.\d+$/, '')).find(found => found.endsWith('-auth-token'))!;
   await asBrowser.addCookies([{ name, value: `base64-${session}`, url: outsideAssistantOrigin }]);
   const page = await asBrowser.newPage();
   await page.goto('/c/rs-learning/home');
   await expect(page).toHaveURL(/\/sign-in/);
  } finally { await asBrowser.close(); }
  // Its own tools go on, and the person's own sign-in reads what it did.
  const client = await connectOutsideAssistant(flow.tokens.access_token);
  expect((await client.callTool({ name: 'list_agents', arguments: { company: 'rs-learning' } })).isError).toBeFalsy();
  await client.close();
  await flow.page.goto('/c/rs-learning/settings?section=account');
  await expect(flow.page.getByText('Claude', { exact: true })).toBeVisible();
 } finally { await flow.context.close(); }
});

test('a person with no Company keeps Revoke on the no-company page', async ({ browser, request }) => {
 test.setTimeout(120000);
 const flow = await outsideAssistantTokens(browser, 'multi@example.com', 'Claude');
 try {
  // multi is a Contributor in RS Learning and Aleem; with neither, the account page has no Company, but the grant stands.
  await laneRunAsync(`update public.members set removed_at=now() where person_id='20000000-0000-0000-0000-000000000005'`);
  const client = await connectOutsideAssistant(flow.tokens.access_token);
  await client.callTool({ name: 'list_companies', arguments: {} });
  await client.close();
  await flow.page.goto('/no-company');
  await expect(flow.page.getByText('Assistants with access')).toBeVisible();
  await expect(flow.page.getByText('Claude', { exact: true })).toBeVisible();
  await expect(flow.page.getByText(/Last used /)).toBeVisible();
  await flow.page.getByRole('button', { name: 'Revoke Claude' }).click();
  // Nothing left to end, so the section goes.
  await expect(flow.page.getByText('Assistants with access')).toHaveCount(0);
  const refused = await request.post(`${outsideAssistantOrigin}/mcp`, {
   headers: { authorization: `Bearer ${flow.tokens.access_token}`, 'content-type': 'application/json' },
   data: { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } },
  });
  expect(refused.status()).toBe(401);
 } finally { await flow.context.close(); }
});
