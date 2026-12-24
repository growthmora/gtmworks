import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { fakeHermes, isEngineReadBatch } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { dropKept } from './drop-kept';
import { holdManaged } from './hold-managed';

// #347 (decision 0042): token use is the Engine's own, never counted by gtmworks. #32: each Agent's profile also answers
// by_model, which the Usage section keeps per model. #3369: the Engine's estimated cost is shown in total, per day and per
// model, its actual cost when it has one, and "cost" or "spend" finds Usage in the search; only the Owner and the Managers
// see and open Usage, checked on the server. RS Learning and Aleem run on their own profiles in a fake Engine whose management listener
// answers a profile's usage analytics as the pinned release does; RS Learning's Writer has a profile of its own.
const rs='10000000-0000-0000-0000-000000000001';
const aleem='10000000-0000-0000-0000-000000000003';
const omar='20000000-0000-0000-0000-000000000001';
const profileOf=(company:string)=>`co-${company.replaceAll('-','')}`;
const [rsLead,aleemLead,writer]=[randomUUID(),randomUUID(),randomUUID()];
const writerProfile=`ag-${writer.replaceAll('-','')}`;
const opus='anthropic/claude-opus-4.6', gpt='openai/gpt-5.5';
let fake:Awaited<ReturnType<typeof fakeHermes>>;

// The Company's Lead on its own profile of the bundled Engine, as chat-steps.spec.ts sets it up.
async function bundled(page:Page,company:string,lead:string) {
 const connection=randomUUID();
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${connection}','Lead',true,'${profileOf(company)}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profileOf(company)}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
}

test.describe.configure({mode:'serial'});
test.beforeAll(async({browser},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 for(const profile of [profileOf(rs),profileOf(aleem),writerProfile]) fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await laneRunAsync(`update public.people set language='en' where id='${omar}'`);
 const page=await browser.newPage();
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  await bundled(page,rs,rsLead); await bundled(page,aleem,aleemLead);
  // Writer moved to its own profile (ADR 0016), as connected-tools.spec.ts sets it up: its profile's record first.
  const own=randomUUID();
  await laneRunAsync(`do $$ begin
   insert into public.agent_profiles(agent_id,company_id,tools_confirmed) select '${writer}',id,true from public.companies where id='${rs}';
      insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${writer}','${rs}','${own}','Writer',false,'${writerProfile}');
  end $$;`);
 } finally { await page.close(); }
});
test.afterAll(async()=>{ await fake?.close(); });

test('a chat shows its Engine session\'s token use, cached input included, and none while the Engine does not know the session',async({page})=>{
 const [known,unknown]=[randomUUID(),randomUUID()]; const session=`session-${known.slice(0,8)}`;
 for(const [conversation,id] of [[known,session],[unknown,`gone-${unknown.slice(0,8)}`]]) await laneRunAsync(`do $$ begin
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${rs}','${omar}','${rsLead}','Lead','${id}');
 end $$;`);
 // Started long ago, so the usage screens' periods below do not count it. #2143: the Engine counts almost all input as
 // cache reads and writes, as the RS Academy content Agent's session on 2026-12-08 did; all of it is what the Agent read.
 fake.settings.sessions.set(session,{profile:profileOf(rs),messages:[{role:'user',content:'Plan the launch week',timestamp:Date.now()/1000-100*86400},{role:'assistant',content:'Here is the week.',timestamp:Date.now()/1000-100*86400+1}],input_tokens:286,cache_read_tokens:30514502,cache_write_tokens:3364187,output_tokens:626363,started_at:Date.now()/1000-100*86400});
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 await page.goto(`/c/rs-learning/conversations/${known}`);
 await expect(page.getByText('Here is the week.')).toBeVisible();
 const usage=page.locator('[data-usage]');
 await expect(usage).toHaveText('34,505,338 tokens used (33,878,975 in, 626,363 out)');
 await expect(usage).toHaveAttribute('title','Read from cache: 30,514,502 input tokens');
 await mkdir('test-results/screenshots',{recursive:true});
 await page.screenshot({path:'test-results/screenshots/conversation-usage-cached.png'});
 expect(fake.settings.managementRequests.some(request=>request.path===`/api/sessions/${session}?profile=${profileOf(rs)}`),'read from the Agent\'s own profile').toBe(true);
 // A session the Engine does not know holds no message to read, and no usage line either.
 await page.goto(`/c/rs-learning/conversations/${unknown}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible();
 await expect(page.locator('[data-usage]'),'usage the Engine cannot read is never shown as zero').toHaveCount(0);
});

test('the Owner reads each Agent\'s tokens and cost and each model\'s own count and estimate from the Engine, and changes the period',async({page})=>{
 const now=Date.now()/1000;
 fake.settings.sessions.set(`u-${randomUUID()}`,{profile:profileOf(rs),messages:[],input_tokens:1200,output_tokens:34,model:opus,started_at:now-3600,actual_cost:0.6});
 fake.settings.sessions.set(`u-${randomUUID()}`,{profile:profileOf(rs),messages:[],input_tokens:800,output_tokens:6,model:opus,started_at:now-2*86400});
 fake.settings.sessions.set(`u-${randomUUID()}`,{profile:writerProfile,messages:[],input_tokens:5000,output_tokens:60,model:gpt,started_at:now-3600});
 fake.settings.sessions.set(`u-${randomUUID()}`,{profile:writerProfile,messages:[],input_tokens:9000,output_tokens:90,model:gpt,started_at:now-20*86400});
 fake.settings.sessions.set(`u-${randomUUID()}`,{profile:profileOf(aleem),messages:[],input_tokens:700,output_tokens:7,model:gpt,started_at:now-3600});
 const row=(viewer:Page,company:string,agent:string)=>viewer.getByRole('row').filter({hasText:company}).filter({has:viewer.getByRole('cell',{name:agent,exact:true})});
 const model=(viewer:Page,model:string)=>viewer.locator('.usage-models tbody tr').filter({hasText:model});
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 await page.goto('/c/rs-learning/settings');
 // #3369: a search for what the work cost finds Usage, in plain words.
 const find=page.locator('#sov-find');
 await find.fill('cost');
 await expect(page.getByRole('link',{name:'Usage',exact:true})).toBeVisible();
 await find.fill('spend');
 await expect(page.getByRole('link',{name:'Usage',exact:true})).toBeVisible();
 await find.fill('');
 await page.getByRole('link',{name:'Usage',exact:true}).click();
 // Usage is a section of the settings overlay (#26): the last 7 days by default, each Agent's profile's own count.
 await expect(page).toHaveURL(/\/c\/rs-learning\/settings\?section=usage$/);
 await expect(row(page,'RS Learning','Lead').getByRole('cell')).toHaveText(['RS Learning','Lead','2,000','40','2']);
 await expect(row(page,'RS Learning','Writer').getByRole('cell')).toHaveText(['RS Learning','Writer','5,000','60','1']);
 await expect(row(page,'Aleem','Lead').getByRole('cell')).toHaveText(['Aleem','Lead','700','7','1']);
 // #3369: the total is the Engine's estimate in dollars, with the actual cost beside it when it reports one.
 await expect(page.locator('.use-kpis .kpi__val')).toHaveText(['7,100','0','$4.41','3','Writer']);
 await expect(page.getByText('The Engine’s estimate, from known model prices',{exact:true})).toBeVisible();
 await expect(page.getByText('Actual cost: $0.60',{exact:true})).toBeVisible();
 // Each Per agent row opens that Agent's conversations (#3369).
 await expect(row(page,'RS Learning','Lead').getByRole('link',{name:'Lead',exact:true})).toHaveAttribute('href',`/c/rs-learning/chat/${rsLead}`);
 await expect(row(page,'RS Learning','Writer').getByRole('link',{name:'Writer',exact:true})).toHaveAttribute('href',`/c/rs-learning/chat/${writer}`);
 // One read holds every Company the reader manages: each Agent's link carries its own Company slug (#3369).
 await expect(row(page,'Aleem','Lead').getByRole('link',{name:'Lead',exact:true})).toHaveAttribute('href',`/c/aleem/chat/${aleemLead}`);
 // The per-model table is the chosen Company's own, each model once, its own count and estimate from the Engine's by_model rows.
 await expect(model(page,opus).getByRole('cell')).toHaveText(['2,000','40','$1.27']);
 await expect(model(page,gpt).getByRole('cell')).toHaveText(['5,000','60','$3.14']);
 await expect(page.getByText('Includes auxiliary work the total leaves out.',{exact:true})).toBeVisible();
 await expect(page.locator('.usage-models tbody tr'),'another Company\'s model is not in this Company\'s table').toHaveCount(2);
 expect(fake.settings.managementRequests.some(request=>request.path===`/api/analytics/usage?profile=${writerProfile}&days=7`),'read from the Agent\'s own profile').toBe(true);
 // The Engine's own days, newest first: the Lead's two sessions today and its one two days ago.
 await expect(page.getByRole('heading',{name:'Per day',exact:true})).toBeVisible();
 await expect(page.locator('.usage-days tbody tr')).toHaveCount(2);
 await expect(page.locator('.usage-days tbody tr').first()).toContainText('$3.91');
 await expect(page.locator('.usage-days tbody tr').last()).toContainText('$0.50');
 await page.getByRole('link',{name:'Last 30 days'}).click();
 await expect(row(page,'RS Learning','Writer').getByRole('cell')).toHaveText(['RS Learning','Writer','14,000','150','2']);
 await expect(page.locator('.use-kpis .kpi__val')).toHaveText(['16,190','0','$10.05','4','Writer']);
 await expect(model(page,gpt).getByRole('cell')).toHaveText(['14,000','150','$8.78']);
 await expect(page.locator('.usage-models tbody tr')).toHaveCount(2);
 await expect(page.locator('.usage-days tbody tr')).toHaveCount(3);
 // #3996: the period switch reaches the last 90 days too, asked of the Engine as 90 days.
 await page.getByRole('link',{name:'Last 90 days'}).click();
 await expect(page).toHaveURL(/period=90$/);
 await expect(page.getByRole('link',{name:'Last 90 days'})).toHaveAttribute('aria-pressed','true');
 await expect.poll(()=>fake.settings.managementRequests.some(request=>request.path===`/api/analytics/usage?profile=${writerProfile}&days=90`),'read from the Agent\'s own profile').toBe(true);
});

test('the Manager opens Usage, the Contributor and the Viewer cannot, and the server reads usage for neither',async({browser})=>{
 // A Manager reads the Companies they manage: RS Learning, and Aleem they do not manage stays absent. An Agent the
 // Manager is not shown is not in its own row either (#15: the seed shows the Manager the main Agent only).
 const managerContext=await browser.newContext(); const manager=await managerContext.newPage();
 try {
  await signIn(manager,'manager@example.com','/c/rs-learning/home');
  await manager.goto('/c/rs-learning/settings?section=usage');
  await expect(manager.getByRole('heading',{name:'Usage',exact:true})).toBeVisible();
  // One Company's rows name no Company (#3284): the column would repeat it on every row.
  const lead=manager.getByRole('row').filter({has:manager.getByRole('cell',{name:'Lead',exact:true})});
  await expect(lead.getByRole('cell')).toHaveText(['Lead','2,000','40','2']);
  await expect(manager.locator('.usage-table').first().getByRole('columnheader')).toHaveText(['Agent','Input tokens','Output tokens','Runs and chats']);
  await expect(manager.getByRole('row').filter({has:manager.getByRole('cell',{name:'Writer',exact:true})})).toHaveCount(0);
  await expect(manager.getByRole('row').filter({hasText:'Aleem'})).toHaveCount(0);
  // The standalone address the account menu links to opens Settings › Usage for them too, on its last 30 days (#900).
  expect((await manager.goto('/c/rs-learning/usage'))!.status()).toBe(200);
  await expect(manager).toHaveURL(/\/c\/rs-learning\/settings\?section=usage&period=30$/);
  await expect(manager.getByRole('main',{name:'Settings'}).getByRole('heading',{name:'Usage',exact:true})).toBeVisible();
 } finally { await managerContext.close(); }
 // A Contributor and a Viewer see no Usage section, and asking for it falls back to their first section; the page refuses.
 for(const [email,heading] of [['reviewer@example.com','Company'],['viewer@example.com','Agents']] as const) {
  const context=await browser.newContext(); const viewer=await context.newPage();
  try {
   await signIn(viewer,email,'/c/rs-learning/home');
   await viewer.goto('/c/rs-learning/settings?section=usage');
   await expect(viewer.getByRole('main',{name:'Settings'}).getByRole('heading',{name:heading,exact:true})).toBeVisible();
   await expect(viewer.getByRole('link',{name:'Usage',exact:true})).toHaveCount(0);
   expect((await viewer.goto('/c/rs-learning/usage'))!.status()).toBe(404);
  } finally { await context.close(); }
 }
});

// Class B (#3284): at 390 every figure of Per agent lies inside the viewport with no sideways scroll, one Company's rows
// with no Company column, and several Companies' with each Company under its Agent's name, each row its own and shown (#3300).
test('at 390 Per agent shows every figure beside its Agent with no sideways scroll',async({browser})=>{
 for(const email of ['manager@example.com','omar@example.com']) {
  const context=await browser.newContext({viewport:{width:390,height:844}}); const viewer=await context.newPage();
  try {
   await signIn(viewer,email,'/c/rs-learning/home');
   await viewer.goto('/c/rs-learning/settings?section=usage');
   const table=viewer.locator('.usage-table').first();
   // On a narrow panel several Companies' rows name each Company under its Agent, which the cell's name then reads too.
   await expect(table.locator('td.usage-agent').filter({hasText:/^Lead$/}).first()).toBeVisible();
   await expect(table.getByRole('columnheader',{name:'Company',exact:true})).toHaveCount(0);
   // Each Agent row, found by its own Company and name, draws that Company under the name and shows it (#3300); one
   // Company's rows draw none. The hidden Company cell still holds the row's Company, so the row is found by it.
   const companyLabel=(company:string,agent:string)=>table.locator('tbody tr').filter({hasText:company})
    .locator('td.usage-agent').filter({hasText:new RegExp(`^${agent.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}$`)})
    .evaluate(cell=>{ const after=getComputedStyle(cell,'::after'); return {content:after.content,display:after.display}; });
   if(email==='omar@example.com') {
    for(const [company,agent] of [['RS Learning','Lead'],['RS Learning','Writer'],['Aleem','Lead']]) {
     const label=await companyLabel(company,agent);
     expect(label.content,`${company}'s ${agent} names its own Company`).toBe(`"${company}"`);
     expect(label.display,`${company}'s ${agent} shows its Company`).not.toBe('none');
    }
   } else {
    const drawn=await table.locator('td.usage-agent').evaluateAll(cells=>cells.map(cell=>getComputedStyle(cell,'::after').content));
    expect(drawn.length,'one Company\'s rows are read').toBeGreaterThan(0);
    for(const content of drawn) expect(['none','normal'],'one Company\'s rows draw no Company').toContain(content);
   }
   const wrap=table.locator('xpath=..');
   expect(await wrap.evaluate(element=>element.scrollWidth-element.clientWidth),`${email}: Per agent does not scroll sideways`).toBeLessThanOrEqual(1);
   for(const cell of await table.locator('tbody td:visible').all()) {
    const box=(await cell.boundingBox())!;
    expect(box.x,`${email}: ${await cell.innerText()} starts on screen`).toBeGreaterThanOrEqual(0);
    expect(box.x+box.width,`${email}: ${await cell.innerText()} ends on screen`).toBeLessThanOrEqual(390);
   }
  } finally { await context.close(); }
 }
});

test('an empty period shows the empty state, with no model table',async({page})=>{
 const saved=[...fake.settings.sessions]; fake.settings.sessions.clear();
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  await page.goto('/c/rs-learning/settings?section=usage');
  await expect(page.getByText('No usage to show in this period.')).toBeVisible();
  await expect(page.locator('.use-kpis')).toHaveCount(0);
  await expect(page.locator('.usage-table')).toHaveCount(0);
 } finally { fake.settings.sessions.clear(); for(const [id,session] of saved) fake.settings.sessions.set(id,session); }
});

// #900 (ADR 0030): the standalone usage address waits on no Engine read. With every usage read held five seconds, its
// first byte is not held, Settings › Usage draws its frame at once, and the rows arrive from the browser once the Engine
// answers.
test('the usage address answers at once with every usage read held, and the rows fill in once the Engine answers',async({page})=>{
 fake.settings.sessions.set(`u-${randomUUID()}`,{profile:writerProfile,messages:[],input_tokens:4100,output_tokens:41,model:gpt,started_at:Date.now()/1000-3600});
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 await dropKept(page,rs,writer);
 fake.settings.managedDelay=(method,path)=>isEngineReadBatch({method,path})?5000:null;
 try {
  const opened=Date.now();
  await page.goto('/c/rs-learning/usage',{waitUntil:'commit'});
  const dialog=page.getByRole('main',{name:'Settings'});
  await expect(dialog.getByRole('heading',{name:'Usage',exact:true})).toBeVisible();
  const took=Date.now()-opened;
  const firstByte=await page.evaluate(()=>Math.round((performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming).responseStart));
  console.log(`usage open with slow usage reads, heading visible: ${took} ms, first byte ${firstByte} ms`);
  expect(firstByte,'the first byte is not held by the Engine').toBeLessThan(2000);
  expect(took,'the frame is not held by the Engine').toBeLessThan(4000);
  await expect(page).toHaveURL(/\/c\/rs-learning\/settings\?section=usage&period=30$/);
  await expect(page.locator('.usage-table'),'the rows are their own request').toHaveCount(0);
  await expect(page.getByRole('row').filter({hasText:'RS Learning'}).filter({has:page.getByRole('cell',{name:'Writer',exact:true})})).toBeVisible({timeout:15000});
  // Opened again with the reads still held, it shows what was read last at once, and reads again behind it: nothing here
  // waits for the held read, which has not answered while the rows are on the page. Only the usage reads are counted: the
  // lane's worker asks the Engine in batches too (the Company alerts, once a minute), and one of its own, held five seconds
  // from before the reload, is answered after it (#4668).
  const usageAnswered=()=>fake.settings.batches.filter(batch=>batch.some(path=>path.startsWith('/api/analytics/usage?'))).length;
  const reading=holdManaged(fake,(method,path)=>isEngineReadBatch({method,path}));
  try {
   const answered=usageAnswered();
   await page.reload();
   await expect(page.locator('.usage-table').first()).toBeVisible();
   await expect.poll(()=>reading.held()).toBeGreaterThan(0);
   expect(usageAnswered(),'no held read was answered').toBe(answered);
   reading.release();
   await expect.poll(usageAnswered,'the usage is read again behind the rows').toBeGreaterThan(answered);
  } finally { reading.release(); }
 } finally { fake.settings.managedDelay=null; }
});

// #900 (ADR 0030): the Engine not answering a usage read keeps the last good read on the page and says it is read
// again; with no good read kept, the rows say their usage is unknown, never zero.
test('with the Engine down, Usage keeps the last good read and says so, and with none kept shows unknown',async({page})=>{
 fake.settings.sessions.set(`u-${randomUUID()}`,{profile:writerProfile,messages:[],input_tokens:3300,output_tokens:33,model:gpt,started_at:Date.now()/1000-3600});
 const writerRow=page.getByRole('row').filter({hasText:'RS Learning'}).filter({has:page.getByRole('cell',{name:'Writer',exact:true})});
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 // Nothing kept from the tests before: the first rows shown are the Engine's own, this test's session among them.
 await dropKept(page,rs,writer);
 await page.goto('/c/rs-learning/settings?section=usage');
 await expect(writerRow.getByRole('cell').nth(2)).not.toHaveText('Usage unknown');
 const good=await writerRow.getByRole('cell').allInnerTexts();
 await page.getByRole('link',{name:'Last 30 days'}).click();
 await expect(page).toHaveURL(/period=30$/);
 await expect(writerRow.getByRole('cell').nth(2)).not.toHaveText('Usage unknown');
 fake.settings.managedFail=(method,path)=>method==='GET'&&path.startsWith('/api/analytics/usage')?500:null;
 try {
  await page.getByRole('link',{name:'Last 7 days'}).click();
  await expect(writerRow.getByRole('cell'),'the last good read stays').toHaveText(good);
  // A new page asks the Engine itself: it shows the last good read, which the web process keeps, and says the Engine did not answer.
  await page.reload();
  await expect(page.getByRole('status').filter({hasText:'Couldn’t read this just now. Reading it again…'})).toBeVisible();
  await expect(writerRow.getByRole('cell')).toHaveText(good);
  // With nothing kept, the Engine's silence reads as unknown usage, never as zero.
  await dropKept(page,rs,writer);
  await page.reload();
  // No Agent's usage is known then, so it is said once for them all (#4463).
  await expect(page.getByRole('cell',{name:'Usage unknown'})).toHaveCount(1);
  await expect(writerRow).not.toContainText(/\d/);
 } finally { fake.settings.managedFail=null; }
});
