import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { appByKey, appConfig } from '../lib/app-catalogue.mjs';
import { appOrigin } from './lane.mjs';
import appsEn from '../lib/messages/apps.en.json';
import { readsIn } from './reads-in';

// #204, an Agent's "Connected tools" in its details. RS Learning runs on its own profile in a fake Engine whose MCP
// catalogue and sign-ins answer as the pinned release's do: Lead keeps that profile, and Writer has a profile of its
// own (`ag-<id>`, as #120 makes one). Each Agent's rows are its own profile's apps; the Owner disconnects one for Writer
// only and connects it again from its row; a Manager and a Viewer read the rows with no button, and the route refuses them;
// an Engine that does not answer gives the apps' line and no rows.
const query=(sql:string)=>laneRunAsync(sql);
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID(); const writer=randomUUID();
const conversation=randomUUID();
const own=`ag-${writer.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof fakeHermes>>;
const installed=(key:string)=>({url:`https://mcp.${key}.example/mcp`,auth:'oauth',...appConfig(appByKey(key)!,`${appOrigin}/api/apps/callback/${key}`).mcp_servers[key]});
const servers=(name:string)=>fake.settings.profiles.get(name)!.config.mcp_servers||{};

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({browser},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 for(const name of [profile,own]) fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.profiles.get(profile)!.config.mcp_servers={canva:installed('canva')};
 fake.settings.appTokens.add(`${profile}:canva`);
 fake.settings.profiles.get(own)!.config.mcp_servers={canva:installed('canva'),notion:{...installed('notion'),enabled:false}};
 fake.settings.appTokens.add(`${own}:canva`);
 await query(`update public.people set language='en' where id in ('${omar}','20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000004')`);
 const page=await browser.newPage();
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  const [connection,second]=[randomUUID(),randomUUID()];
  await query(`do $$ begin
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${connection}','Lead',true,'${profile}');
      insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
   insert into public.agent_profiles(agent_id,company_id,tools_confirmed) select '${writer}',id,true from public.companies where id='${company}';
      insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${writer}','${company}','${second}','Writer',false,'${own}');
      insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','20000000-0000-0000-0000-000000000002','${writer}'),('${company}','20000000-0000-0000-0000-000000000004','${writer}');
      insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values ('${conversation}','${company}','${omar}','${writer}','Writer');
  end $$;`);
 } finally { await page.close(); }
});
test.afterAll(async()=>{ await fake?.close(); });
// Each case starts from Writer's own apps, whatever the one before it disconnected.
test.beforeEach(()=>{
 fake.settings.profiles.get(own)!.config.mcp_servers={canva:installed('canva'),notion:{...installed('notion'),enabled:false}};
 fake.settings.appTokens.add(`${own}:canva`);
});

// An Agent's Apps are on its Tools tab in the Agents place, where the page shows their states and asks their tests (#3892).
const toolsPage=(agent:string)=>`/c/rs-learning/agents/${agent}/tools`;
// Each row's name, line and end, as the person reads them.
const rowsOf=(page:Page)=>page.locator('.dp-tools .panel-row').evaluateAll(rows=>rows.map(row=>[row.querySelector('.panel-row__t')!.textContent,
 row.querySelector('.panel-row__d')!.textContent,row.querySelector('.panel-row__meta, :scope > button')!.textContent]));
const appLog=()=>laneRowsAsync<{actor_id:string,action:string,app:string,agent:string}>(`select actor_id,action,details->>'app' as app,details->>'agent_name' as agent from public.company_log where company_id='${company}' and action in ('app_connected','app_disconnected') order by id`);
// What each app is for, as the reader sees it (lib/messages/apps.en.json).
const use=(key:string)=>(appsEn as Record<string,string>)[`use.${key}`];

test('each Agent lists its own profile\'s apps with their states',async({page})=>{
 await signIn(page,'omar@example.com',toolsPage(writer));
 await expect(page.locator('.dp-tools').getByRole('heading',{name:'Connected tools'})).toBeVisible();
 await expect.poll(()=>rowsOf(page)).toEqual([['Canva',use('canva'),'Connected'],['Notion',use('notion'),'Turned off for it']]);
 await page.goto(toolsPage(lead));
 await expect.poll(()=>rowsOf(page)).toEqual([['Canva',use('canva'),'Connected']]);
});

test('the Owner\'s Manage turns rows into Disconnect; Disconnect removes the app from this Agent only, with the toast, the focus on the heading\'s button and a log row; Done restores the states',async({page})=>{
 await signIn(page,'omar@example.com',toolsPage(writer));
 const tools=page.locator('.dp-tools');
 await tools.getByRole('button',{name:'Manage'}).click();
 const leadCanva=JSON.stringify(servers(profile).canva);
 const done=tools.getByRole('button',{name:'Done'});
 await expect(done).toBeFocused();
 expect((await rowsOf(page)).map(row=>row[2])).toEqual(['Disconnect','Disconnect']);
 await tools.locator('.panel-row').filter({hasText:'Canva'}).getByRole('button',{name:'Disconnect'}).click();
 await expect(page.locator('.toast').filter({hasText:'Canva disconnected'})).toBeVisible();
 await expect(done).toBeFocused();
 expect(servers(own).canva,'gone from Writer\'s profile').toBeUndefined();
 expect(servers(profile).canva,'Lead still has it').toBeDefined();
 expect(JSON.stringify(servers(profile).canva),'Lead\'s configuration is unchanged').toBe(leadCanva);
 await expect.poll(async()=>(await appLog()).slice(-1)).toEqual([{actor_id:omar,action:'app_disconnected',app:'canva',agent:'Writer'}]);
 await done.click();
 expect(await rowsOf(page)).toEqual([['Canva',`Not connected · ${use('canva')}`,'Connect'],['Notion',use('notion'),'Turned off for it']]);
 await page.goto(toolsPage(lead));
 await expect.poll(()=>rowsOf(page)).toEqual([['Canva',use('canva'),'Connected']]);
});

// #4487: Lead is signed in to Canva, so connecting it again for Writer takes that sign-in, and no window is ever opened for it.
test('Connect on an app another Agent is signed in to connects it at once and opens no window',async({page,context})=>{
 await signIn(page,'omar@example.com',toolsPage(writer));
 let windows=0; context.on('page',()=>{ windows++; });
 const tools=page.locator('.dp-tools'); const canva=tools.locator('.panel-row').filter({hasText:'Canva'});
 await tools.getByRole('button',{name:'Manage'}).click();
 // The Company's list, read again after the Disconnect, is what says Lead has the App on.
 const listed=page.waitForResponse(response=>{ const url=new URL(response.url()); return url.pathname==='/api/company-apps'&&response.request().method()==='GET'&&[...url.searchParams.keys()].join()==='company'; });
 await canva.getByRole('button',{name:'Disconnect'}).click();
 await (await listed).finished();
 await tools.getByRole('button',{name:'Done'}).click();
 await canva.getByRole('button',{name:'Connect',exact:true}).click();
 await expect(page.locator('.toast').filter({hasText:'Canva connected'})).toBeVisible();
 await expect(canva.locator('.panel-row__meta')).toHaveText('Connected');
 expect(servers(own).canva,'back in Writer\'s profile').toBeDefined();
 expect(windows,'no window, not even one that closes by itself').toBe(0);
 await page.screenshot({path:test.info().outputPath('connected-no-window.png')});
});

for(const [role,email] of [['Manager','manager@example.com'],['Viewer','viewer@example.com']] as const) test(`a ${role} reads the rows with no Manage and no Connect, and the route refuses them`,async({page})=>{
 await signIn(page,email,toolsPage(writer));
 const tools=page.locator('.dp-tools');
 await expect(tools.getByRole('heading',{name:'Connected tools'})).toBeVisible();
 await expect.poll(()=>rowsOf(page)).toEqual([['Canva',use('canva'),'Connected'],['Notion',use('notion'),'Turned off for it']]);
 await expect(tools.getByRole('button')).toHaveCount(0);
 for(const action of ['disconnect','connect']) expect((await page.request.post('/api/company-apps',{data:{company,agent:writer,app:'notion',action}})).status()).toBe(403);
 expect(servers(own).notion).toBeDefined();
});

// #770: the last good list read in the last minute stays when the Engine does not answer, so a slow moment never reads as
// "can't be read" (with no good read yet the line shows: tests/components/connected-tools.test.tsx).
test('an Engine that does not answer keeps the last good list, with no can\'t-be-read line',async({page})=>{
 await signIn(page,'omar@example.com',toolsPage(writer));
 await expect.poll(async()=>(await rowsOf(page)).length).toBeGreaterThan(0);
 fake.settings.managementStatus=503;
 try {
  const before=(await rowsOf(page)).map(row=>row[0]);
  await page.reload();
  await expect.poll(async()=>(await rowsOf(page)).map(row=>row[0])).toEqual(before);
  await expect(page.locator('.dp-tools').locator('.panel-empty')).toHaveCount(0);
 } finally { fake.settings.managementStatus=200; }
});

// #3892: opening a Conversation of an Agent with connected Apps asks no App's test; the Conversation's details draw the
// Agent's Apps from the untested list, so a message sent right away never waits behind a test.
test('opening a Conversation asks no App\'s test',async({page})=>{
 // An App no test has answered for this Agent (#4835): the cases above leave the state of the others kept for two minutes.
 fake.settings.profiles.get(own)!.config.mcp_servers!.klaviyo=installed('klaviyo');
 const tests:string[]=[];
 page.on('request',request=>{ const url=request.url(); if(url.includes('/api/company-apps')&&url.includes('test=')) tests.push(url); });
 const agentList=page.waitForResponse(response=>readsIn(response.url()).some(read=>read.pathname==='/api/company-apps'&&read.searchParams.has('agent')&&!read.searchParams.has('test')));
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(page.locator('.composer__input')).toBeVisible();
 await agentList;
 await expect(page.locator('.dp-tools').getByRole('heading',{name:'Connected tools'})).toBeVisible();
 await expect(page.locator('.dp-tools .panel-row').first(),'the Agent\'s Apps list is drawn').toBeVisible();
 // Let the effects of the lists' answers run, as they do before any test request would be sent.
 await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))));
 expect(tests,'opening a Conversation asks no App\'s test').toEqual([]);
 // #4835: with no test asked, an App nobody tested draws no state line, never a "Checking…" that nothing would end.
 const untested=page.locator('.dp-tools .panel-row').filter({hasText:'Klaviyo'});
 await expect(untested.locator('.panel-row__d')).toHaveText(use('klaviyo'));
 await expect(untested.locator('.panel-row__meta')).toHaveCount(0);
 await expect(page.locator('.dp-tools'),'no App says Checking… with no test running').not.toContainText('Checking…');
});
