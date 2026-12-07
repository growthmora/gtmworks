import { test, expect, freshSeed, laneRowsAsync, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { laneHermes } from './lane-hermes';
import { noProviderError as noProvider, creditExhaustedError, apiKeyRefusedError, signInRefusedError, modelMissingError } from './fake-hermes.mjs';
import { signIn } from './sign-in';

// #422, on the app: a Company with no model at all (no provider key in its shared space, no subscription signed in)
// says so above the composer before anyone writes, and a reply its Engine fails for that cause (no_provider_configured)
// says so in the chat instead of offering a retry. The Owner gets the way to Settings, Subscription and models; a
// Member is told to ask the Owner. Once a key is given, the notice is gone. A Conversation's failed Run is read from its
// Engine Run, which names the cause (#879, #883); nothing of it is stored in gtmworks.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const hex=company.replaceAll('-','');
const space=`cs-${hex}`; const co=`co-${hex}`;
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
const line='This company has no AI subscription or model key connected yet, so its agents can’t reply.';
const connect='Connect one in Providers';
const askOwner='Ask an Administrator of the company to connect one in Settings.';
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 // The Company's space and Lead's profile, with no key and no sign-in.
 for(const name of [space,co]) fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},env:{}});
 fake.settings.ending='failed'; fake.settings.failure=noProvider;
 query(`do $$ begin
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
   ('e4220000-0000-0000-0000-000000000001','${company}','e4220000-0000-0000-0000-000000000011','Lead','General',true,'${co}');
  insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) values ('${company}','${co}',true,true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.company_shared_spaces(company_id,folder) values ('${company}','/opt/data/profiles/${space}/skills') on conflict do nothing;
  update public.people set language='en' where id in ('20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002');
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

const notice=(page:Page)=>page.locator('.composer-area [data-no-model]');
// The message goes from the empty chat, which moves to the Conversation; the Engine fails its Run for want of a model.
async function sendFromEmptyChat(page:Page,text:string) {
 await page.getByLabel('Message',{exact:true}).fill(text);
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/);
 return page.url().split('/').at(-1)!;
}

test('the Owner sees the notice before writing, and the failed reply links to Subscription and models',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 await expect(notice(page)).toContainText(line);
 await expect(notice(page).getByRole('link',{name:connect})).toHaveAttribute('href','/c/rs-learning/settings?section=models');
 await expect(notice(page)).not.toContainText(askOwner);
 await sendFromEmptyChat(page,'Plan the launch week');
 const failed=page.locator('[data-outcome=no-model]');
 await expect(failed).toContainText(line);
 await expect(failed.getByRole('link',{name:connect})).toHaveAttribute('href','/c/rs-learning/settings?section=models');
 await expect(page.getByText('Send the message again to retry.')).toHaveCount(0);
});

test('a Member sees the same notice and line, telling them to ask the Owner, with no link',async({page})=>{
 await signIn(page,'manager@example.com','/c/rs-learning/chat');
 await expect(notice(page)).toContainText(`${line} ${askOwner}`);
 await expect(notice(page).getByRole('link')).toHaveCount(0);
 await sendFromEmptyChat(page,'Draft the welcome post');
 const failed=page.locator('[data-outcome=no-model]');
 await expect(failed).toContainText(`${line} ${askOwner}`);
 await expect(failed.getByRole('link')).toHaveCount(0);
});

// #1101: a Run that failed before its model call never stored the person's message in the Engine's session, and the chat
// stopped drawing the Agent as working only once the page let go of it. The words stay the person's in the transcript,
// this tab keeps them, and a later send is drawn beside them; a reload still draws the kept message.
test('a failed Run\'s message stays in the chat, a later send is drawn beside it, and both survive a reload',async({page})=>{
 fake.settings.failure=noProvider;
 // The session read cannot answer while the Run fails: the cause is known from the Run's end, and must show anyway.
 fake.settings.managedFail=(method:string,path:string)=>path.includes('/messages')?503:null;
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 const conversation=await sendFromEmptyChat(page,'Keep this plan for later');
 // The Engine kept no user row for the failed Run: what the reload draws is the browser's copy.
 // Read without blocking: the fake Engine answers from this process, and the page is reading the failed Run's cause from
 // it now; a blocking read held that answer past the route's 5 s and the cause was lost (#1944, as #1229).
 const session=(await laneRowsAsync<{hermes_session_id:string}>(`select hermes_session_id from public.conversations where id='${conversation}'`))[0].hermes_session_id;
 expect(fake.settings.sessions.get(session)?.messages??[],'the Engine stored no row for the failed Run').toEqual([]);
 const failed=page.locator('[data-outcome=no-model]');
 await expect(failed).toContainText(line);
 await expect(failed.getByRole('link',{name:connect})).toHaveAttribute('href','/c/rs-learning/settings?section=models');
 await expect(page.locator('[data-live]')).toHaveCount(0);
 const kept=page.locator('.turn--user').filter({hasText:'Keep this plan for later'});
 await expect(kept).toBeVisible();
 fake.settings.managedFail=null;
 // A send after the kept message is drawn at once while its Run works, and the kept one stays beside it.
 fake.settings.ending='completed'; fake.settings.failure=undefined; fake.settings.liveHold=true;
 const before=fake.settings.runs.length;
 await page.getByLabel('Message',{exact:true}).fill('And the dates?');
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page.locator('.turn--user').filter({hasText:'And the dates?'})).toBeVisible();
 await expect(kept).toBeVisible();
 await expect.poll(()=>fake.settings.runs.length).toBe(before+1);
 fake.settings.release(fake.settings.runs.at(-1)!.id);
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: And the dates\?/,{timeout:30000});
 await page.reload();
 await expect(page.locator('.turn--user').filter({hasText:'Keep this plan for later'})).toBeVisible();
 await expect(page.locator('[data-live]')).toHaveCount(0);
 // A send after the reload gets an id above the kept one, so letting its stored row go keeps the kept message.
 fake.settings.liveHold=false; fake.settings.ending='completed'; fake.settings.failure=undefined;
 await page.getByLabel('Message',{exact:true}).fill('And the owner?');
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: And the owner\?/,{timeout:30000});
 await expect(page.locator('.turn--user').filter({hasText:'Keep this plan for later'})).toBeVisible();
 // The cases after this one fail Runs again for a cause of their own.
 fake.settings.liveHold=false; fake.settings.ending='failed';
});

// #1101: a kept message is not released by an older message of the same words: only the Run the Engine stamped on a row
// stands for that send.
test('a kept message with the same words as an older stored one stays after a reload',async({page})=>{
 fake.settings.ending='completed'; fake.settings.failure=undefined;
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 await sendFromEmptyChat(page,'Yes');
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: Yes/,{timeout:30000});
 fake.settings.ending='failed'; fake.settings.failure=noProvider;
 await page.getByLabel('Message',{exact:true}).fill('Yes');
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page.locator('[data-outcome=no-model]')).toContainText(line);
 await expect(page.locator('.turn--user').filter({hasText:'Yes'})).toHaveCount(2);
 await page.reload();
 await expect(page.locator('.turn--user').filter({hasText:'Yes'})).toHaveCount(2);
});

// #1101: a first message with an image keeps its words and the image's file name when the Run fails before storing it.
test('a first message with an image keeps its words and file name after the failed Run',async({page})=>{
 fake.settings.ending='failed'; fake.settings.failure=noProvider;
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 await page.locator('.composer input[type=file]').setInputFiles({name:'plan.png',mimeType:'image/png',buffer:png});
 await page.getByLabel('Message',{exact:true}).fill('Look at this plan');
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page.locator('[data-outcome=no-model]')).toContainText(line);
 await expect(page.locator('.turn--user').filter({hasText:'Look at this plan'})).toContainText('plan.png');
 await page.reload();
 await expect(page.locator('.turn--user').filter({hasText:'Look at this plan'})).toContainText('plan.png');
});

// #457: a model error a retry cannot fix is read with its own outcome and says so, and the Owner gets the way to the
// Agent's model in Providers.
const refusedFix='Check the agent’s model in Providers';
test('a reply the Engine fails for no credit, a refused key or sign-in, or a missing model says why',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 for(const [failure,outcome,line] of [
  [creditExhaustedError,'no_credit','Lead could not reply: the company’s model key has no credit left.'],
  [apiKeyRefusedError,'key_refused','Lead could not reply: the model provider refused the company’s key or sign-in.'],
  [signInRefusedError,'key_refused','Lead could not reply: the model provider refused the company’s key or sign-in.'],
  [modelMissingError,'model_missing','Lead could not reply: its model is not available from the provider.'],
 ] as const) {
  fake.settings.failure=failure;
  await page.goto('/c/rs-learning/chat');
  await sendFromEmptyChat(page,`Plan the ${outcome} week`);
  const failed=page.locator(`[data-outcome="${outcome.replace('_','-')}"]`);
  await expect(failed).toContainText(line);
  await expect(failed.getByRole('link',{name:refusedFix})).toHaveAttribute('href','/c/rs-learning/settings?section=models');
  await expect(page.getByText('Send the message again to retry.')).toHaveCount(0);
 }
});

test('once the Company holds a key, the empty chat shows no notice',async({page})=>{
 fake.settings.profiles.get(space)!.env={OPENROUTER_API_KEY:'sk-or-v1-playwright-0123456789abcdef'};
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible();
 await expect(notice(page)).toHaveCount(0);
});
