import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { signIn } from './sign-in';

// #434, on the app with the fake Engine: Lead opens a new Company's first Conversation, in English, once
// the Company has a model; before that the #422 notice shows and nothing is opened. It happens once: a reload, a second
// visit to Lead's chat, or signing out and in again opens nothing more. The Owner's answer is met with the first Agent
// to make and the "Make it?" chips: since #1511 its message is a Turn on the Engine's chat socket, whose fake model asks
// that question with the Engine's own clarify as the message's `CALL` line says (tests/fake-hermes-socket.mjs).
const query=(sql:string)=>laneRunAsync(sql);
const omar='20000000-0000-0000-0000-000000000001';
const companies={en:{id:'10000000-0000-0000-0000-000000000001',slug:'pq-learning',lead:'e4340000-0000-0000-0000-000000000001'},
 ar:{id:'10000000-0000-0000-0000-000000000002',slug:'pq-consultations',lead:'e4340000-0000-0000-0000-000000000002'}};
const profilesOf=(company:string)=>{ const hex=company.replaceAll('-',''); return {space:`cs-${hex}`,co:`co-${hex}`}; };
const key={OPENROUTER_API_KEY:'sk-or-v1-playwright-0123456789abcdef'};
const question='Make Course Writer? It writes the course posts.';
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 // Each Company's space and Lead's profile; PQ Learning starts with no key, PQ Consultations with one.
 for(const [language,{id}] of Object.entries(companies)) {
  const env=()=>language==='ar'?{...key}:{};
  await giveSharedSpace(fake,id,{env:env()});
  fake.settings.profiles.set(profilesOf(id).co,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},env:env()});
 }
 // The answer the Owner chose is what the model's reply says.
 fake.settings.chat.replyFrom=(reply:string,answers:{responses?:{user_response?:unknown}[]}[])=>answers.some(answer=>answer?.responses?.[0]?.user_response==='Make it')?'Course Writer is on the team now.':reply;
 await query(`do $$ begin
  update public.hermes_agents set is_default=false where company_id in ('${companies.en.id}','${companies.ar.id}') and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
   ('${companies.en.lead}','${companies.en.id}','e4340000-0000-0000-0000-000000000011','Lead',true,'${profilesOf(companies.en.id).co}'),
   ('${companies.ar.lead}','${companies.ar.id}','e4340000-0000-0000-0000-000000000012','Lead',true,'${profilesOf(companies.ar.id).co}');
  insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared)
   select id,public.company_engine_profile(id),true,true from public.companies where id in ('${companies.en.id}','${companies.ar.id}')
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  update public.people set language='en' where id='${omar}';
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

// The Conversation Lead opened is marked on its row (#883: its words are the Engine session's first Run's, never stored).
const openings=async(company:string)=>(await laneRowsAsync(`select v.id,v.person_id from public.conversations v where v.company_id='${company}' and v.lead_opening`));
const conversationCount=async(company:string)=>(await laneRowsAsync(`select count(*)::int as n from public.conversations where company_id='${company}'`))[0].n;
const leadTurns=(page:Page)=>page.locator('.turns > li[data-author="agent"]');

test('without a model the notice shows and nothing opens; once a key is there, Lead has opened the first Conversation, in English, and only once',async({page,browser})=>{
 const {id,slug}=companies.en;

 await signIn(page,'omar@example.com',`/c/${slug}/chat`);
 await expect(page.locator('.composer-area [data-no-model]')).toBeVisible();
 await expect(page).toHaveURL(`/c/${slug}/chat`);
 expect(await openings(id)).toEqual([]);

 fake.settings.profiles.get(profilesOf(id).space)!.env={...key};
 await page.goto(`/c/${slug}/chat`);
 await expect(page).toHaveURL(new RegExp(`/c/${slug}/conversations/[0-9a-f-]{36}$`));
 const conversation=page.url().split('/').at(-1)!;
 await expect(leadTurns(page)).toHaveCount(1);
 await expect(leadTurns(page)).toContainText('Hi Omar, I’m Lead. I run PQ Learning’s team of agents, and do the small jobs myself.');
 await expect(leadTurns(page)).toContainText('What does PQ Learning sell?');
 await expect(leadTurns(page)).toContainText('Who buys it?');
 await expect(leadTurns(page)).toContainText('What’s the goal right now?');
 await expect(page.locator('.composer-area [data-no-model]')).toHaveCount(0);
 expect(await openings(id)).toEqual([{id:conversation,person_id:omar}]);

 // A reload, Lead's chat again and a new sign-in open nothing more: until the Owner answers, Lead's chat goes back to it.
 await page.reload();
 await expect(leadTurns(page)).toHaveCount(1);
 await page.goto(`/c/${slug}/chat`);
 await expect(page).toHaveURL(`/c/${slug}/conversations/${conversation}`);
 const other=await browser.newContext(); const again=await other.newPage();
 try {
  await signIn(again,'omar@example.com',`/c/${slug}/chat`);
  await expect(again).toHaveURL(`/c/${slug}/conversations/${conversation}`);
  await expect(leadTurns(again)).toHaveCount(1);
 } finally { await other.close(); }
 expect(await openings(id)).toEqual([{id:conversation,person_id:omar}]);
 expect(await conversationCount(id)).toBe(1);
});

test('the Owner\'s answer is met with the first Agent to make and the Make it chips, and the answered opening leaves Lead\'s chat empty',async({page})=>{
 test.setTimeout(120000);
 const {id,slug}=companies.en;
 const [{id:conversation}]=await openings(id);
 await signIn(page,'omar@example.com',`/c/${slug}/conversations/${conversation}`);
 await page.getByLabel('Message',{exact:true}).fill(`We sell Excel courses to accountants. The goal now is 100 sign-ups this month.\nCALL clarify ${JSON.stringify({question,choices:['Make it','Not now']})}`);
 await page.getByRole('button',{name:'Send',exact:true}).click();
 const asked=page.getByRole('group',{name:question});
 await expect(asked.getByRole('button',{name:'Make it'})).toBeVisible({timeout:30000});
 // The answer went to the Engine as the Conversation's Turn, on Lead's own profile (#1511).
 expect(fake.settings.chat.prompts.filter(prompt=>prompt.startsWith('We sell'))).toHaveLength(1);
 expect([...fake.settings.chat.live.values()].filter(chat=>String(chat.prompt).startsWith('We sell')).map(chat=>chat.profile)).toEqual([profilesOf(id).co]);
 await asked.getByRole('button',{name:'Make it'}).click();
 await expect(page.locator('.msg[data-author=agent]').last()).toContainText('Course Writer is on the team now.',{timeout:30000});
 // Answered, Lead's chat is an empty chat again: a second Conversation starts there, and nothing is opened again.
 await page.goto(`/c/${slug}/chat`);
 await expect(page).toHaveURL(`/c/${slug}/chat`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible();
 expect(await openings(id)).toEqual([{id:conversation,person_id:omar}]);
});

test('an Owner whose stored language was Arabic finds the opening in English, in a Company that had its key from the start',async({page})=>{
 const {id,slug}=companies.ar;
 await query(`update public.people set language='ar' where id='${omar}'`);
 await signIn(page,'omar@example.com',`/c/${slug}/chat`);
 await expect(page).toHaveURL(new RegExp(`/c/${slug}/conversations/[0-9a-f-]{36}$`));
 await expect(page.locator('html')).toHaveAttribute('lang','en');
 await expect(leadTurns(page)).toContainText('Hi Omar, I’m Lead. I run P&Q Consultations’s team of agents, and do the small jobs myself.');
 await expect(leadTurns(page)).toContainText('What does P&Q Consultations sell?');
 expect(await openings(id)).toHaveLength(1);
});

// #4942: the Conversation first run makes is opened by its own address, not from Lead's chat.
test('an Owner\'s empty Conversation with Lead, opened by its address in a Company nothing was written in, is where Lead opens, and first run says all is set',async({page})=>{
 const {id,slug,lead}=companies.ar; const empty='e4340000-0000-0000-0000-0000000000f1';
 await query(`do $$ begin
  delete from public.conversations where company_id='${id}';
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values ('${empty}','${id}','${omar}','${lead}','Lead');
 end $$;`);
 // Signed in first: sign-in's way back keeps the address without its flag.
 await signIn(page,'omar@example.com',`/c/${slug}/settings?section=account`);
 // A toast leaves by itself, so it is watched for from before the page opens.
 const said=expect(page.locator('.toast')).toHaveText('All set. Ask Lead for your first Agent.',{timeout:30000}); said.catch(()=>{});
 await page.goto(`/c/${slug}/conversations/${empty}?first=alone`);
 await said;
 await expect(leadTurns(page)).toHaveCount(1);
 await expect(leadTurns(page)).toContainText('What does P&Q Consultations sell?');
 await expect(page.locator('.composer-area [data-no-model]')).toHaveCount(0);
 expect(await openings(id)).toEqual([{id:empty,person_id:omar}]);
});
