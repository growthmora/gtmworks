import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { appOrigin } from './lane.mjs';
import { appByKey, appConfig } from '../lib/app-catalogue.mjs';

// #158, the "+" menu's Connect apps, and #1095: no Role is offered a model for a Conversation any more, and a Conversation
// that held one of its own runs on its Agent's model. RS Learning, worked as a team, runs on its own profile in a fake
// Engine whose Turns answer as the pinned release's do (#1511); Lead, its main Agent, keeps that profile, signed in to Anthropic with
// an OpenRouter key, and one app (Klaviyo) connected. No Role has New channel since Channels were switched off (#922);
// Connect apps counts the connected apps and opens the apps sheet over the page (#202).
// TEMPORARY DIAGNOSTICS (#1907): how long this worker's event loop (which also serves the fake Engine) is blocked, and by what.
const diag={lag:0,blocks:[] as string[],requests:[] as string[]};
let last=Date.now();
setInterval(()=>{ const now=Date.now(); const gap=now-last-50; last=now; if(gap>diag.lag) diag.lag=gap; },50).unref();
const query=(sql:string)=>{ const began=Date.now(); try { return execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'}); } finally { diag.blocks.push(`${Date.now()-began}ms@${began%1e6}`); } };
const rows=(sql:string)=>{ const out=JSON.parse(query(sql)); return (Array.isArray(out)?out:out.rows) as Record<string,unknown>[]; };
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002';
const contributor='20000000-0000-0000-0000-000000000003';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
const inUse=randomUUID();
// The management listener is on port 9119 beside the Engine's address, as in the install, on a loopback address of
// this file's own on each lane.
let fake:Awaited<ReturnType<typeof fakeHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({browser},testInfo)=>{
 // A retry starts from the seed again: Lead and its Connection below are inserted once per run of this file.
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.managedDelay=(method:string,path:string)=>{ if(/mcp|config/.test(path)) diag.requests.push(`${Date.now()%1e6} ${method} ${path.slice(0,70)}`); return null; };
 const klaviyo={url:'https://mcp.klaviyo.example/mcp',auth:'oauth',...appConfig(appByKey('klaviyo')!,`${appOrigin}/api/apps/callback/klaviyo`).mcp_servers.klaviyo};
 fake.settings.profiles.set(profile,{soul:'',provider:'anthropic',model:'claude-opus-4-6',key:fake.settings.key,config:{mcp_servers:{klaviyo}},credentials:{anthropic:'signed-in'},env:{OPENROUTER_API_KEY:'set'}} as never);
 // The Company holds the OpenRouter key in its shared space too, as a key set writes it, so it is one of the Company's
 // Providers and its models are offered (#620).
 fake.settings.profiles.set(`cs-${company.replaceAll('-','')}`,{soul:'',provider:'openrouter',model:'openai/gpt-5.5',key:fake.settings.key,config:{},credentials:{},env:{OPENROUTER_API_KEY:'set'}} as never);
 fake.settings.appTokens.add(`${profile}:klaviyo`);
 fake.settings.sessions.set(`gtmworks-${inUse}`,{profile,messages:[{role:'user',content:'Plan the week',timestamp:1},{role:'assistant',content:'Reply to: Plan the week',timestamp:2}]});
 query(`update public.people set language='en' where id in ('${omar}','${manager}','${contributor}')`);
 query(`update public.companies set work_mode='team' where id='${company}'`);
 const page=await browser.newPage();
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  const connection=randomUUID();
  query(`do $$ begin
   insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${lead}','${company}','${connection}','Lead','General',true,'${profile}');
   -- Its profile already shares the Company's Skills folder, so a Run does not wait for that (the shared space below).
   insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) select id,'${profile}',true,true from public.companies where id='${company}'
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false,skills_shared=true;
   -- The Company's shared space, where its keys are written, so the OpenRouter key is one of its Providers (#620).
   insert into public.company_shared_spaces(company_id,folder) values ('${company}','/opt/data/profiles/cs-${company.replaceAll('-','')}/skills') on conflict do nothing;
   insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${manager}','${lead}'),('${company}','${contributor}','${lead}');
   -- The Company is in use (a Manager wrote to Lead), so Lead's chat is the empty chat these tests open, not the
   -- first Conversation Lead opens on a new Company (#434).
   insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${inUse}','${company}','${manager}','${lead}','Lead','gtmworks-${inUse}');
  end $$;`);
 } finally { await page.close(); }
});
test.afterAll(async()=>{ await fake?.close(); });

test.beforeEach(()=>{ diag.lag=0; diag.blocks=[]; diag.requests=[]; });
test.afterEach(async({},info)=>{ console.log(`DIAG ${info.status} ${info.title.slice(0,40)} lag=${diag.lag}ms blocks=[${diag.blocks.join(' ')}] ${info.status!=='passed'?`requests:\n${diag.requests.join('\n')}`:''}`); });
const plus=(page:Page)=>page.locator('.composer .composer__btn[aria-haspopup="menu"]');
const menu=(page:Page)=>page.getByRole('menu');
const field=(page:Page)=>page.locator('.composer__input');
// A Conversation with Lead, begun from Lead's empty chat; its page is open when this returns.
async function conversationWith(page:Page,first:string) {
 await page.goto(`/c/rs-learning/chat/${lead}`);
 await field(page).fill(first);
 await field(page).press('Enter');
 await page.waitForURL(/\/conversations\/[0-9a-f-]{36}$/);
 return page.url().split('/').pop()!;
}
// What the Engine holds of a Conversation's session (#883): every private Conversation's message is a Turn on the Engine's
// chat socket (#1511), which names no provider and no model of its own (#1095), so it runs on the session's profile. The
// person's messages on the session, in order, and the live session the Engine runs them on (its profile and model).
const storedOf=(conversation:string)=>String(rows(`select hermes_session_id from public.conversations where id='${conversation}'`)[0]?.hermes_session_id);
const sentIn=(conversation:string)=>(fake.settings.sessions.get(storedOf(conversation))?.messages??[]).filter(message=>message.role==='user').map(message=>message.content);
const liveOf=(conversation:string)=>([...fake.settings.chat.live.values()] as {stored:string,profile:string,model:string}[]).find(chat=>chat.stored===storedOf(conversation));

test('the Owner\'s menu of a team Company has no New channel or Model, and Connect apps counts the connected app and opens the apps sheet',async({page})=>{
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${lead}`);
 await expect(plus(page)).toHaveAttribute('aria-label','More: attach, call someone, commands');
 await plus(page).click();
 const apps=menu(page).getByRole('menuitem',{name:/^Connect apps/});
 await expect(apps.locator('.menu__d')).toHaveText('Connect a new tool to an agent · 1 connected');
 await expect(menu(page).getByRole('menuitem',{name:/New channel/})).toHaveCount(0);
 await expect(menu(page).getByText('Model',{exact:true})).toHaveCount(0);
 await expect(menu(page).getByRole('menuitemradio')).toHaveCount(0);
 await apps.click();
 await expect(page.locator('dialog.apps-sheet')).toBeVisible();
 await expect(page).toHaveURL(new RegExp(`/c/rs-learning/chat/${lead}$`));
});

test('a Manager has no New channel, only the count, and no Model; a Contributor has no New channel, only the count',async({page})=>{
 await signIn(page,'manager@example.com',`/c/rs-learning/chat/${lead}`);
 await plus(page).click();
 await expect(menu(page).getByRole('menuitem',{name:/^Connect apps/})).toBeVisible();
 await expect(menu(page).getByRole('menuitem',{name:/New channel/})).toHaveCount(0);
 await expect(menu(page).getByRole('menuitem',{name:/^Connect apps/}).locator('.menu__d')).toHaveText('1 connected');
 await expect(menu(page).getByText('Model',{exact:true})).toHaveCount(0);
 await expect(menu(page).getByRole('menuitemradio')).toHaveCount(0);
 await page.keyboard.press('Escape');
 await conversationWith(page,'Plan the week');
 await plus(page).click();
 await expect(menu(page).getByRole('menuitem',{name:/^Connect apps/})).toBeVisible();
 await expect(menu(page).getByText('Model',{exact:true})).toHaveCount(0);
 await expect(menu(page).getByRole('menuitemradio')).toHaveCount(0);

 await page.context().clearCookies();
 await signIn(page,'reviewer@example.com',`/c/rs-learning/chat/${lead}`);
 // Only an Administrator has Commands (#1202).
 await expect(plus(page)).toHaveAttribute('aria-label','More: attach, call someone');
 await plus(page).click();
 await expect(menu(page).getByRole('menuitem',{name:/^New channel/})).toHaveCount(0);
 await expect(menu(page).getByRole('menuitem',{name:/^Connect apps/}).locator('.menu__d')).toHaveText('1 connected');
});

// #202 (design-reference: the open-apps case and the apps sheet's close): the sheet opens over the page with the
// keyboard in its search; the address and the message being written stay, and closing it gives the focus back to the
// "+" it was opened from.
test('Connect apps opens the sheet over a Conversation, keeps the message, and closing it gives the focus back to that "+"',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 const conversation=await conversationWith(page,'Plan the launch');
 const sheet=page.locator('dialog.apps-sheet');
 const places=[{url:`/c/rs-learning/conversations/${conversation}`,box:field(page)}];
 for(const {url,box} of places) {
  await page.goto(url);
  await box.fill('Half a thought');
  await expect(page.locator('#btn-apps .sb-apps__n')).toHaveText('1 connected');
  await plus(page).click();
  await expect(menu(page).getByRole('menuitem',{name:/^Connect apps/}).locator('.menu__d')).toHaveText('Connect a new tool to an agent · 1 connected');
  await menu(page).getByRole('menuitem',{name:/^Connect apps/}).click();
  await expect(menu(page)).toHaveCount(0);
  await expect(sheet).toBeVisible();
  // Docked at the inline end, as drawn from the sidebar: the sheet's own styles reach it beside the frame. Measured once
  // it has slid in, since a box read while it moves can be a fraction of a pixel off.
  await sheet.evaluate(dialog=>Promise.all(dialog.getAnimations().map(animation=>animation.finished)));
  expect((await sheet.boundingBox())?.width).toBe(580);
  await expect(page.locator('#apps-q')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(plus(page)).toBeFocused();
  await expect(box).toHaveValue('Half a thought');
  expect(page.url()).toMatch(new RegExp(`${url}$`));
 }
});

test('in a Company worked alone the Owner has no New channel',async({page})=>{
 // R&S Consultations has Omar as its only Member, so it may be worked alone; Sage is its Agent.
 const alone='10000000-0000-0000-0000-000000000002'; const [connection,sage]=[randomUUID(),randomUUID()];
 query(`do $$ begin
  update public.companies set work_mode='alone' where id='${alone}';
    insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${sage}','${alone}','${connection}','Sage','General',true,'co-${alone.replaceAll('-','')}');
 end $$;`);
 await signIn(page,'omar@example.com',`/c/rs-consultations/chat/${sage}`);
 await expect(plus(page)).toHaveAttribute('aria-label','More: attach, call someone, commands');
 await plus(page).click();
 await expect(menu(page).getByRole('menuitem',{name:/^Connect apps/})).toBeVisible();
 await expect(menu(page).getByRole('menuitem',{name:/^New channel/})).toHaveCount(0);
});

test('a Conversation that held a model of its own before the update runs on its Agent\'s model, and its menu offers none',async({page})=>{
 const runs=fake.settings.runs.length;
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 const conversation=await conversationWith(page,'Plan the launch');
 await expect(page.locator('.msg').filter({hasText:'Reply to: Plan the launch'})).toBeVisible({timeout:20000});
 // As an install from before the update holds it: the column stays, with the choice.
 query(`update public.conversations set model='{"provider":"openrouter","model":"openai/gpt-5.5"}' where id='${conversation}'`);
 await expect(plus(page)).toHaveAttribute('aria-label','More: attach, call someone, commands');
 await plus(page).click();
 await expect(menu(page).getByText('Model',{exact:true})).toHaveCount(0);
 await expect(menu(page).getByRole('menuitemradio')).toHaveCount(0);
 await page.keyboard.press('Escape');
 await field(page).fill('Write the first post');
 await field(page).press('Enter');
 await expect(page.locator('.msg').filter({hasText:'Reply to: Write the first post'})).toBeVisible({timeout:20000});
 // Its next message is a Turn that names no model (#1511), so the Engine runs it on the profile's own.
 expect(sentIn(conversation)).toEqual(['Plan the launch','Write the first post']);
 expect(liveOf(conversation)).toMatchObject({profile,model:'claude-opus-4-6'});
 expect(fake.settings.runs.length,'no Run was started').toBe(runs);
 // The Agent's own model, which its page in Settings shows, is the Engine profile's, and nothing asked to change it.
 expect(fake.settings.profiles.get(profile)).toMatchObject({provider:'anthropic',model:'claude-opus-4-6'});
 expect(fake.settings.managementRequests.filter(request=>request.method!=='GET'&&/model|config/.test(request.path||''))).toEqual([]);
});

test('the Agent\'s settings set its model, and the Conversation\'s next Turn names none',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 const conversation=await conversationWith(page,'Plan the launch');
 await expect(page.locator('.msg').filter({hasText:'Reply to: Plan the launch'})).toBeVisible({timeout:20000});
 // The Owner changes Lead's model in its settings, not in the Conversation.
 const saved=await page.request.post('/api/agent-settings',{data:{company,agent:lead,setting:'model',value:'openrouter/openai/gpt-5.5'}});
 expect(saved.status()).toBe(200);
 expect(fake.settings.profiles.get(profile)).toMatchObject({provider:'openrouter',model:'openai/gpt-5.5'});
 await field(page).fill('Write the first post');
 await field(page).press('Enter');
 await expect(page.locator('.msg').filter({hasText:'Reply to: Write the first post'})).toBeVisible({timeout:20000});
 // Its Turn names no model (#1511): it goes to Lead's profile, which holds the model just set.
 expect(sentIn(conversation).at(-1)).toBe('Write the first post');
 expect(liveOf(conversation)?.profile).toBe(profile);
 expect(fake.settings.profiles.get(profile)).toMatchObject({provider:'openrouter',model:'openai/gpt-5.5'});
});

// #1362: an App on the Agent that nobody signed in to yet is not counted connected; the "+" menu tells it beside the
// count, as Settings, Apps does, and the sidebar counts only the connected one.
test('an App waiting for its first sign-in is told beside the count, never inside it',async({page})=>{
 const config=(fake.settings.profiles.get(profile) as unknown as {config:{mcp_servers:Record<string,unknown>}}).config;
 const before=config.mcp_servers;
 config.mcp_servers={...before,notion:{url:'https://mcp.notion.example/mcp',auth:'oauth',enabled:true}};
 const answers:string[]=[]; const began=Date.now();
 page.on('response',async response=>{ if(response.url().includes('/api/company-apps')) answers.push(`${Date.now()-began}ms ${response.status()} ${response.url().replace(/^.*company-apps/,'').slice(0,60)} ${(await response.text().catch(()=>'')).slice(0,160)}`); });
 try {
  await signIn(page,'omar@example.com',`/c/rs-learning/chat/${lead}`);
  await expect(page.locator('#btn-apps .sb-apps__n')).toHaveText('1 connected · 1 waiting').catch(error=>{ console.log(`DIAG answers:\n${answers.join('\n')}`); throw error; });
  await plus(page).click();
  await expect(menu(page).getByRole('menuitem',{name:/^Connect apps/}).locator('.menu__d')).toHaveText('Connect a new tool to an agent · 1 connected · 1 waiting for a sign-in');
 } finally { config.mcp_servers=before; }
});
