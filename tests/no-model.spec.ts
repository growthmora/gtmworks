import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { noProviderError as noProvider, noProviderCopy, creditExhaustedError, apiKeyRefusedError, signInRefusedError, modelMissingError } from './fake-hermes.mjs';
import { signIn } from './sign-in';

// #422, on the app: a Company with no model at all (no provider key in its shared space, no subscription signed in)
// says so above the composer before anyone writes, and a reply its Engine fails for that cause (no_provider_configured)
// says so in the chat instead of offering a retry. The Owner gets the way to Settings, Subscription and models; a
// Member is told to ask the Owner. Once a key is given, the notice is gone. A Conversation's message is a Turn on the
// Engine's chat socket (#1511): the Turn's end names the cause, read from the Engine's words; nothing of it is stored in
// gtmworks.
const company='10000000-0000-0000-0000-000000000001';
const hex=company.replaceAll('-','');
const space=`cs-${hex}`; const co=`co-${hex}`;
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
const line='This company has no AI subscription or model key connected yet, so its agents can’t reply.';
const connect='Connect one in Providers';
const askOwner='Ask an Administrator of the company to connect one in Settings.';
let fake:Awaited<ReturnType<typeof laneHermes>>;
// Each Turn's model call fails with these words, as an Engine with no provider ends one (#1511); null lets it reply.
const failWith=(error:string|null)=>{ fake.settings.chat.failWith=error===null?null:()=>({code:error===noProvider?'auth':'billing',error,...(error===noProvider?{text:noProviderCopy}:{})}); };

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 // The Company's space and Lead's profile, with no key and no sign-in.
 await giveSharedSpace(fake,company,{env:{}});
 fake.settings.profiles.set(co,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},env:{}});
 failWith(noProvider);
 await laneRunAsync(`do $$ begin
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
   ('e4220000-0000-0000-0000-000000000001','${company}','e4220000-0000-0000-0000-000000000011','Lead',true,'${co}');
  insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) values ('${company}','${co}',true,true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  update public.people set language='en' where id in ('20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002');
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

const notice=(page:Page)=>page.locator('.composer-area [data-no-model]');
// The message goes from the empty chat, which moves to the Conversation; the Engine fails its Turn for want of a model.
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
 await expect(page.getByText('Send the message again.')).toHaveCount(0);
});

// First run opens the Administrator's own empty Conversation with the main Agent, not a new chat: it says the same before
// anyone writes there, never "All set", and once a message has failed the chat alone says it.
test('the empty Conversation first run opens says so too, and is not called all set',async({page})=>{
 const first='e4220000-0000-0000-0000-0000000000f1';
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values ('${first}','${company}','20000000-0000-0000-0000-000000000001','e4220000-0000-0000-0000-000000000001','Lead')`);
 // Signed in first: sign-in's way back keeps the address without its flag.
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=account');
 await page.goto(`/c/rs-learning/conversations/${first}?first=alone`);
 await expect(notice(page)).toContainText(line);
 await expect(notice(page).getByRole('link',{name:connect})).toHaveAttribute('href','/c/rs-learning/settings?section=models');
 // Its flag leaves the address, so nothing says it on a later visit either.
 await expect(page).toHaveURL(`/c/rs-learning/conversations/${first}`);
 await expect(page.getByText(/All set\./)).toHaveCount(0);
 await page.getByLabel('Message',{exact:true}).fill('Plan the first week');
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page.locator('[data-outcome=no-model]')).toContainText(line);
 await expect(notice(page)).toHaveCount(0);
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

// #1101: the words of a message whose model call failed stay the person's in the transcript, and the chat stops drawing
// the Agent as working; a later send is drawn beside them, and a reload still draws them. On the socket (#1511) the Engine
// keeps the person's row of a failed Turn, with the failed-turn boundary after it, so the reload reads it from the session.
test('a failed Turn\'s message stays in the chat, a later send is drawn beside it, and both survive a reload',async({page})=>{
 failWith(noProvider);
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 const conversation=await sendFromEmptyChat(page,'Keep this plan for later');
 // The Engine kept the person's row and the failed-turn boundary, and no reply.
 // Read without blocking: the fake Engine answers from this process while the page is told the failed Turn's end, and
 // a blocking read holds every answer it gives meanwhile; one so held lost the Run's cause (#1944, as #1229 and #1404).
 const session=(await laneRowsAsync<{hermes_session_id:string}>(`select hermes_session_id from public.conversations where id='${conversation}'`))[0].hermes_session_id;
 await expect.poll(()=>(fake.settings.sessions.get(session)?.messages??[]).filter(message=>message.role!=='system').map(message=>[message.role,message.display_kind??null]),{timeout:20000})
  .toEqual([['user',null],['assistant','failed_turn']]);
 const failed=page.locator('[data-outcome=no-model]');
 await expect(failed).toContainText(line);
 await expect(failed.getByRole('link',{name:connect})).toHaveAttribute('href','/c/rs-learning/settings?section=models');
 await expect(page.locator('[data-live]')).toHaveCount(0);
 const kept=page.locator('.turn--user').filter({hasText:'Keep this plan for later'});
 await expect(kept).toBeVisible();
 // A send after the kept message is drawn at once while its Turn works, held by its `DELAY` line until it is let go
 // (#1511), and the kept one stays beside it.
 failWith(null);
 await page.getByLabel('Message',{exact:true}).fill('And the dates?\nDELAY 60');
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page.locator('.turn--user').filter({hasText:'And the dates?'})).toBeVisible();
 await expect(kept).toBeVisible();
 await expect.poll(()=>fake.settings.chat.held.size,{timeout:20000}).toBeGreaterThan(0);
 for(const live of [...fake.settings.chat.held.keys()]) fake.settings.chat.release(live);
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: And the dates\?/,{timeout:30000});
 await page.reload();
 await expect(page.locator('.turn--user').filter({hasText:'Keep this plan for later'})).toBeVisible();
 await expect(page.locator('[data-live]')).toHaveCount(0);
 // A send after the reload is drawn after the kept message, which stays.
 await page.getByLabel('Message',{exact:true}).fill('And the owner?');
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: And the owner\?/,{timeout:30000});
 await expect(page.locator('.turn--user').filter({hasText:'Keep this plan for later'})).toBeVisible();
 // The cases after this one fail Turns again for a cause of their own.
 failWith(noProvider);
});

// #1101: a message whose Turn failed is not lost beside an older message of the same words: both stay, and a reload
// draws both from the session (#1511).
test('a kept message with the same words as an older stored one stays after a reload',async({page})=>{
 failWith(null);
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 await sendFromEmptyChat(page,'Yes');
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: Yes/,{timeout:30000});
 failWith(noProvider);
 await page.getByLabel('Message',{exact:true}).fill('Yes');
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page.locator('[data-outcome=no-model]')).toContainText(line);
 await expect(page.locator('.turn--user').filter({hasText:'Yes'})).toHaveCount(2);
 await page.reload();
 await expect(page.locator('.turn--user').filter({hasText:'Yes'})).toHaveCount(2);
});

// #1101: a first message with an image keeps its words and its image when its Turn fails. On the socket (#1511) the
// Engine keeps the person's row with the image it staged, under the Engine's own file name, so the image is drawn from
// the session as the thread draws any person's image.
test('a first message with an image keeps its words and its image after the failed Turn',async({page})=>{
 failWith(noProvider);
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 await page.locator('.composer input[type=file]').setInputFiles({name:'plan.png',mimeType:'image/png',buffer:png});
 await page.getByLabel('Message',{exact:true}).fill('Look at this plan');
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page.locator('[data-outcome=no-model]')).toContainText(line);
 const sent=page.locator('.turn--user').filter({hasText:'Look at this plan'});
 await expect(sent.locator('.msg-files .file-thumb img')).toHaveCount(1);
 await page.reload();
 await expect(sent.locator('.msg-files .file-thumb img')).toHaveCount(1);
 await expect.poll(()=>sent.locator('.msg-files .file-thumb img').evaluate(element=>(element as HTMLImageElement).naturalWidth)).toBe(1);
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
  failWith(failure);
  await page.goto('/c/rs-learning/chat');
  await sendFromEmptyChat(page,`Plan the ${outcome} week`);
  const failed=page.locator(`[data-outcome="${outcome.replace('_','-')}"]`);
  await expect(failed).toContainText(line);
  await expect(failed.getByRole('link',{name:refusedFix})).toHaveAttribute('href','/c/rs-learning/settings?section=models');
  await expect(page.getByText('Send the message again.')).toHaveCount(0);
 }
});

test('once the Company holds a key, the empty chat shows no notice',async({page})=>{
 fake.settings.profiles.get(space)!.env={OPENROUTER_API_KEY:'sk-or-v1-playwright-0123456789abcdef'};
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible();
 await expect(notice(page)).toHaveCount(0);
});
