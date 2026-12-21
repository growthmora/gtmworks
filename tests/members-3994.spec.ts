import { test, expect, freshSeed, laneRowsAsync, laneRunAsync } from './fresh-seed';
import { createHash, randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn, openMore } from './sign-in';

// #3994: Members is in the main menu and the command search, every Role says what it may do, an Agent's page names
// its people, a former Member recovers their own account with a new invite, a removed person is told so and can sign
// out, a hidden Agent tells the open chat, and Your account logs out this device alone.
const company = '10000000-0000-0000-0000-000000000001';
const omar = '20000000-0000-0000-0000-000000000001';
const viewer = '20000000-0000-0000-0000-000000000004';
const hash = (secret: string) => createHash('sha256').update(secret).digest('hex');
let fake: Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({}, testInfo) => { freshSeed(testInfo); fake = await laneHermes(); });
test.afterAll(async () => { await fake?.close(); });

async function addAgent(name: string) {
 const id = randomUUID();
 const profile = `ag-${id.replaceAll('-', '')}`;
 fake.settings.profiles.set(profile, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {}, display_name: name, description: '', description_auto: false });
 await laneRunAsync(`do $$ begin
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${id}','${company}',true);
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${id}','${company}','${randomUUID()}','${name}',false,'${profile}');
 end $$;`);
 return { id, profile };
}

test('Members is in the main menu, found by people, team, members and a Member\'s name, and every Role says what it may do', async ({ page }) => {
 test.setTimeout(120000);
 await page.setViewportSize({ width: 1440, height: 900 });
 await signIn(page, 'omar@example.com', '/c/rs-learning/home');
 await openMore(page);
 const members = page.getByRole('menu', { name: 'More sections' }).getByRole('menuitem', { name: 'Members' });
 await expect(members).toHaveAttribute('href', '/c/rs-learning/settings?section=members');
 await members.click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/settings\?section=members$/);
 const settings = page.getByRole('main', { name: 'Settings' });
 const row = settings.getByRole('row').filter({ hasText: 'مشاهد' });
 const select = row.getByRole('combobox', { name: 'Member role · مشاهد' });
 await expect(select).toHaveValue('viewer');
 const hint = page.locator(`#role-hint-${viewer}`);
 await expect(hint).toHaveText('Reads only, without writing or approving.');
 await select.selectOption('manager');
 await expect(hint).toHaveText('Chooses the agents for each member, and writes and approves everywhere.');
 await select.selectOption('owner');
 await expect(hint).toHaveText('Sees every agent, approves everything, and is the only Role that approves a change to any agent’s model or tools.');
 await select.selectOption('viewer');

 for (const word of ['people', 'team', 'members', 'مراجع']) {
  await page.getByRole('button', { name: /^Search or jump to/ }).click();
  const field = page.getByRole('combobox', { name: 'Search' });
  await field.fill(word);
  await expect(page.getByRole('option').filter({ hasText: word === 'مراجع' ? 'مراجع' : 'Members' }).first(), word).toBeVisible();
  await page.keyboard.press('Escape');
 }
});

test('an Agent\'s page names the Members who see it, to those allowed to manage access', async ({ page, browser }) => {
 test.setTimeout(120000);
 const made = await addAgent('Thursday Hooks');
 await laneRunAsync(`insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${viewer}','${made.id}')`);
 try {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, 'omar@example.com', `/c/rs-learning/settings?section=agents&agent=${made.id}`);
  const who = page.getByRole('main', { name: 'Settings' }).locator('section[aria-labelledby="set-h-seen"]');
  await expect(who.getByRole('heading', { name: 'Who sees this agent' })).toBeVisible();
  await expect(who.getByText('Administrators and the Members chosen.')).toBeVisible();
  await expect(who.getByText('عمر')).toBeVisible();
  await expect(who.getByText('مشاهد')).toBeVisible();
  await expect(who.getByText('مدير')).toHaveCount(0);
  await expect(who.getByRole('link', { name: 'Change who sees it in Members.' })).toHaveAttribute('href', '/c/rs-learning/settings?section=members');

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const member = await context.newPage();
  try {
   await signIn(member, 'viewer@example.com', `/c/rs-learning/settings?section=agents&agent=${made.id}`);
   await expect(member.getByRole('main', { name: 'Settings' }).locator('section[aria-labelledby="set-h-seen"]')).toHaveCount(0);
  } finally { await context.close(); }
 } finally {
  await laneRunAsync(`do $$ begin delete from public.member_agent_access where agent_id='${made.id}'; delete from public.hermes_agents where id='${made.id}'; delete from public.agent_profiles where agent_id='${made.id}'; end $$;`);
 }
});

test('a person removed from the Company is told so at 390 and 1440, and can sign out', async ({ page }) => {
 test.setTimeout(120000);
 await laneRunAsync(`update public.members set removed_at=now() where company_id='${company}' and person_id='${viewer}'`);
 try {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'viewer@example.com', '/c/rs-learning/home');
  await expect(page.locator('.home-role')).toContainText('Your role: Viewer — Reads only, without writing or approving.');
  await page.reload();
  await expect(page).toHaveURL(/\/no-company\?removed=RS%20Learning$/);
  await expect(page.getByRole('heading', { name: 'You were removed from RS Learning.' })).toBeVisible();
  await expect(page.getByText('You no longer have access to its agents, chats and settings. An Administrator of RS Learning can add you back.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/c/rs-learning/home');
  await expect(page).toHaveURL(/\/no-company\?removed=RS%20Learning$/);
  await expect(page.getByRole('heading', { name: 'You were removed from RS Learning.' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1440);
  await page.getByRole('button', { name: 'Log out', exact: true }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
 } finally {
  await laneRunAsync(`update public.members set removed_at=null where company_id='${company}' and person_id='${viewer}'`);
 }
});

test('an Agent hidden while its chat is open tells the person they no longer have access, and its address is not found', async ({ page }) => {
 test.setTimeout(120000);
 const made = await addAgent('Hidden While Open');
 await laneRunAsync(`insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${viewer}','${made.id}')`);
 try {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'viewer@example.com', `/c/rs-learning/chat/${made.id}`);
  await expect(page.getByRole('main')).toBeVisible();
  await laneRunAsync(`do $$ begin
   delete from public.member_agent_access where company_id='${company}' and person_id='${viewer}' and agent_id='${made.id}';
   insert into public.member_audit(company_id,actor_id,actor_name,person_id,person_name,agent_id,action,before_data)
    values ('${company}','${omar}','عمر','${viewer}','مشاهد','${made.id}','HIDE_AGENT','{"agent_name":"Hidden While Open","role":"viewer"}');
  end $$;`);
  await expect(page.getByRole('alert').filter({ hasText: 'You no longer have access to Hidden While Open. An Administrator hid it from you.' })).toBeVisible({ timeout: 20000 });
  await expect(page.getByText('Ask an Administrator if you still need it.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Page not found' })).toHaveCount(0);
  const gone = await page.goto(`/c/rs-learning/chat/${made.id}`);
  expect(gone?.status()).toBe(404);
 } finally {
  await laneRunAsync(`do $$ begin delete from public.member_audit where agent_id='${made.id}'; delete from public.member_agent_access where agent_id='${made.id}'; delete from public.hermes_agents where id='${made.id}'; delete from public.agent_profiles where agent_id='${made.id}'; end $$;`);
 }
});

test('a former Member with a new invite recovers their own account and keeps one identity', async ({ page, browser }) => {
 test.setTimeout(180000);
 const stamp = Date.now();
 const person = randomUUID();
 const name = `Hana Recover ${stamp}`;
 const email = `hana-${stamp}@example.test`;
 const oldPassword = 'old-recovery-password';
 const newPassword = 'new-recovery-password';
 await laneRunAsync(`do $$ begin
  insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data,confirmation_token,email_change,email_change_token_new,recovery_token)
   values ('00000000-0000-0000-0000-000000000000','${person}','authenticated','authenticated','${email}',extensions.crypt('${oldPassword}',extensions.gen_salt('bf')),now(),now(),now(),'{"provider":"email","providers":["email"]}','{}','','','','');
  insert into auth.identities(id,user_id,identity_data,provider,provider_id,last_sign_in_at,created_at,updated_at)
   values ('${person}','${person}',jsonb_build_object('sub','${person}','email','${email}'),'email','${email}',now(),now(),now());
  insert into public.people(id,name) values ('${person}','${name}');
  insert into public.members(company_id,person_id,role,removed_at) values ('${company}','${person}','contributor',now());
 end $$;`);
 const fresh = await browser.newContext({ viewport: { width: 390, height: 844 } });
 const joiner = await fresh.newPage();
 try {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, 'omar@example.com', '/c/rs-learning/settings?section=members');
  const settings = page.getByRole('main', { name: 'Settings' });
  await settings.getByRole('button', { name: 'Make an invite link' }).click();
  await page.locator('#lnk-label').fill(name);
  await page.locator('#lnk-role').selectOption('viewer');
  await settings.getByRole('button', { name: 'Make the link' }).click();
  const link = await settings.getByLabel(`Invite link for ${name}`).inputValue();
  await settings.locator('section[aria-labelledby="lnk-h"]').getByRole('button', { name: 'Done' }).click();
  expect((await laneRowsAsync(`select person_id from public.company_links where secret_hash='${hash(link.split('#code=')[1])}'`))).toEqual([{ person_id: person }]);

  await joiner.goto(link);
  await expect(joiner.getByLabel('Your name')).toHaveValue(name);
  await joiner.getByLabel('Email').fill(email);
  await joiner.getByLabel('Password', { exact: true }).fill(newPassword);
  await joiner.getByLabel('Confirm password').fill(newPassword);
  await joiner.getByRole('button', { name: 'Join and sign in' }).click();
  await expect(joiner).toHaveURL(/\/c\/rs-learning\/(?:chat|team\/[0-9a-f-]{36})$/);
  expect((await laneRowsAsync(`select count(*)::int n from auth.users where lower(email)='${email}'`))).toEqual([{ n: 1 }]);
  expect((await laneRowsAsync(`select m.person_id::text,m.role,m.removed_at is null active from public.members m where m.company_id='${company}' and m.person_id='${person}'`)))
   .toEqual([{ person_id: person, role: 'viewer', active: true }]);
  await joiner.goto('/c/rs-learning/home');
  await expect(joiner.locator('.home-role')).toContainText('Your role: Viewer — Reads only, without writing or approving.');
  const again = await browser.newContext();
  const returned = await again.newPage();
  try {
   await signIn(returned, email, '/c/rs-learning/home', newPassword);
   await expect(returned).toHaveURL(/\/c\/rs-learning\/home$/);
  } finally { await again.close(); }
 } finally {
  await fresh.close();
 }
});

test('Your account logs out this device alone, beside logging out of all devices', async ({ browser }) => {
 test.setTimeout(120000);
 const first = await browser.newContext({ viewport: { width: 390, height: 844 } });
 const second = await browser.newContext({ viewport: { width: 1440, height: 900 } });
 const one = await first.newPage(); const other = await second.newPage();
 try {
  await signIn(one, 'reviewer@example.com', '/c/rs-learning/settings?section=account');
  await signIn(other, 'reviewer@example.com', '/c/rs-learning/home');
  const settings = one.getByRole('main', { name: 'Settings' });
  await expect(settings.getByRole('button', { name: 'Log out', exact: true })).toBeVisible();
  await expect(settings.getByRole('button', { name: 'Log out of all', exact: true })).toBeVisible();
  await settings.getByRole('button', { name: 'Log out', exact: true }).click();
  await expect(one).toHaveURL(/\/sign-in$/);
  await other.goto('/c/rs-learning/home');
  await expect(other).toHaveURL(/\/c\/rs-learning\/home$/);
  await expect(other.locator('.home-dashboard')).toBeVisible();
 } finally { await first.close(); await second.close(); }
});
