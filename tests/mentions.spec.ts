import { test, expect, freshSeed } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #154, "@" and "/" in the composer: the suggestion list a Member sees while they type. Its names are the product's own
// (an Agent by "@" and its name), and it offers only what the reader may call: a hidden Agent never appears in a
// Conversation (a channel's Members and Agents left with Channels, #922). The caret token, the entries, the
// keys and the list the note field gets without Commands are proven in tests/composer-mentions.test.mjs,
// components/message-box.test.tsx and components/card-sheet.test.tsx.
const query = (sql: string) => execFileSync('npx', ['--no-install', 'supabase', 'db', 'query', sql, '-o', 'json', '--agent', 'no'], { encoding: 'utf8' });
const company = '10000000-0000-0000-0000-000000000001';
const contributor = '20000000-0000-0000-0000-000000000003';
const id = (n: number) => `67000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const [seen, hidden] = [id(701), id(702)];
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({}, testInfo) => {
 // A retry starts from the seed again: this file's two Agents are inserted once per run of it.
 freshSeed(testInfo);
 // Two Agents exist: the Contributor may call the first, and the second stays hidden from them (#15). Each Agent names its
 // own profile on the bundled Hermes, as every Agent does (#342).
 query(`do $$ begin
  update public.people set language='en' where id in ('${contributor}','20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000004');
  insert into public.hermes_agents(id,company_id,connection_id,name,profile) values
   ('${seen}','${company}','${id(11)}','Visible Agent','mention-seen'),
   ('${hidden}','${company}','${id(12)}','Hidden Agent','mention-hidden');
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${contributor}','${seen}');
 end $$;`);
 // The Engine holds each Agent's About, which the "@" list shows under its name (#2104).
 fake=await laneHermes();
 for(const [profile,description] of [['mention-seen','Plans the work'],['mention-hidden','Stays out']] as const)
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},description,description_auto:false});
});
test.afterAll(async()=>{ await fake?.close(); });

test('a Contributor\'s "@" in a Conversation offers the Agents they see, with each line under its name, and a hidden Agent stays absent', async ({ page }) => {
 await signIn(page, 'reviewer@example.com', `/c/rs-learning/chat/${seen}`);
 const box = page.getByRole('textbox', { name: 'Message' });
 await box.fill('@');
 const list = page.locator('.composer [role="listbox"]');
 await expect(list).toBeVisible();
 await expect(page.getByRole('option').filter({ hasText: 'Visible Agent' })).toContainText('Plans the work');
 await expect(page.getByRole('option').filter({ hasText: 'Hidden Agent' })).toHaveCount(0);
 await expect(box).toHaveAttribute('aria-expanded', 'true');
 // Each letter narrows the list by the name. In an Agent's chat, an "@" that names no Agent the Contributor sees says so
 // and offers nothing (#3238): the hidden Agent's own name finds no line, and the list never shows its name.
 await box.fill('@vis');
 await expect(page.getByRole('option')).toHaveCount(1);
 await box.fill('@hidden');
 await expect(list.getByRole('status')).toHaveText('No agent named “hidden”');
 await expect(page.getByRole('option')).toHaveCount(0);
 await expect(list).not.toContainText('Hidden Agent');
 await expect(box).toHaveAttribute('aria-expanded', 'true');
 // A "/" opens nothing for a Contributor: only an Administrator adds an Agent, so "/agent" is theirs alone (#1202).
 await box.fill('/a');
 await expect(list).toHaveCount(0);
 await expect(box).toHaveAttribute('aria-expanded', 'false');
});
