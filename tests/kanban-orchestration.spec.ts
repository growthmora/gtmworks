import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { isEngineRead } from './fake-hermes.mjs';
import { hermesHostOf } from './lane.mjs';
import { signIn } from './sign-in';

// Spec #2118 (#2163): the Kanban board's orchestration settings are an Administrator's. They show the Engine's own
// orchestrator Agent, default Agent, automatic breaking-up of new triage Tasks and promotion of a finished Task's
// children, and the descriptions the orchestrator reads for the Company's Agents, written by hand or by the Engine's own
// describer. Every choice is a Company Agent by name and face, never a profile name; each change is saved as it is made
// and its row is in the Activity log under the Administrator's name. A Manager, a Contributor and a Viewer are offered no
// settings and the server refuses every write before the Engine is asked; a person who is no Member finds no route.
const rs='10000000-0000-0000-0000-000000000001', aleem='10000000-0000-0000-0000-000000000003';
const omar='20000000-0000-0000-0000-000000000001';
const rsProfile=`co-${rs.replaceAll('-','')}`;
const lead=randomUUID(), ads=randomUUID();
const adsProfile=`ag-${ads.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 // The Engine holds each Agent's own profile, and the main Agent keeps the Company's own, with the descriptions the
 // orchestrator reads. The active profile is the Company's, so an unset choice resolves to the main Agent.
 fake.settings.profiles.set(rsProfile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},description:'General',description_auto:false});
 fake.settings.profiles.set(adsProfile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},description:'Runs the Meta ads.',description_auto:false});
 fake.settings.kanban.orchestration.active_profile=rsProfile;
 await laneRunAsync(`do $$ begin
   update public.company_engines set address='http://${hermesHostOf()}:8642'
    where id=(select engine_id from public.companies where id='${rs}');
   insert into public.agent_profiles(agent_id,company_id) values ('${ads}','${rs}');
   insert into public.hermes_agents(id,company_id,name,is_default,profile) values
    ('${lead}','${rs}','Lead',true,'${rsProfile}'),
    ('${ads}','${rs}','Ads',false,'${adsProfile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${rs}','${rsProfile}',true)
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  end $$;`);
});
test.afterAll(async()=>{ await laneRunAsync(`update public.people set language='en' where id='${omar}'`); await fake?.close(); });

const dialog=(page:Page)=>page.getByRole('dialog');
const group=(page:Page,name:string)=>dialog(page).getByRole('group',{name,exact:true});
const agentRow=(page:Page,name:string)=>dialog(page).locator('.orch-agent').filter({hasText:name});
const openSettings=async(page:Page,email='omar@example.com')=>{
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,email,'/c/rs-learning/work/kanban');
 await page.getByRole('button',{name:'Orchestration settings'}).click();
 await expect(dialog(page).getByRole('heading',{name:'Orchestration settings'})).toBeVisible();
};

test('an Administrator opens the settings and every choice is a Company Agent by name and face, never a profile',async({page})=>{
 await openSettings(page);
 const orchestrator=group(page,'Orchestrator Agent');
 await expect(orchestrator.getByRole('radio',{name:'No override'})).toBeChecked();
 for(const name of ['Lead','Ads']) {
  const choice=orchestrator.getByRole('radio',{name:new RegExp(`^${name}`)});
  await expect(choice).toBeVisible();
  await expect(orchestrator.locator('label').filter({hasText:name}).locator('.fw')).toBeVisible();
 }
 await expect(orchestrator.getByText('Uses Lead now')).toBeVisible();
 await expect(group(page,'Default Agent').getByText('Uses Lead now')).toBeVisible();
 // The mode's two switches, as the Engine holds them.
 await expect(dialog(page).getByRole('checkbox',{name:'Break up new triage tasks automatically'})).toBeChecked();
 await expect(dialog(page).getByRole('checkbox',{name:'Promote children when their parent finishes'})).toBeChecked();
 // The roster the orchestrator reads: each Company Agent with its description, and a face.
 await expect(agentRow(page,'Ads').getByRole('textbox',{name:'Description for Ads'})).toHaveValue('Runs the Meta ads.');
 await expect(agentRow(page,'Ads').locator('.fw')).toBeVisible();
 await expect(agentRow(page,'Lead').getByRole('textbox',{name:'Description for Lead'})).toHaveValue('General');
 // Nothing the screen was sent names a profile or the Engine.
 const body=await page.content();
 for(const secret of [rsProfile,adsProfile,fake.settings.key,fake.address,fake.managementAddress]) expect(body).not.toContain(secret);
});

test('each change is saved as it is made, and the description is written by hand and by the Engine\'s own describer',async({page})=>{
 await openSettings(page);
 await group(page,'Orchestrator Agent').getByRole('radio',{name:'Ads'}).check();
 await expect(page.getByRole('status').filter({hasText:'Saved.'})).toBeVisible();
 await expect(group(page,'Orchestrator Agent').getByText('Uses Ads now')).toBeVisible();
 expect(fake.settings.kanban.orchestrationWrites).toContainEqual({orchestrator_profile:adsProfile});
 // #2474: the screen reads the settings again after each change. A change made while that read is on its way is kept:
 // the read's answer, from before the change and landing after it, does not put back the tick the person took off. The
 // read is answered by the server at once and handed to the page only after the next change, whose own write is held
 // until the read has landed.
 const readAnswered=Promise.withResolvers<void>(), letReadLand=Promise.withResolvers<void>(), letWriteGo=Promise.withResolvers<void>();
 await page.route(url=>url.pathname==='/api/board/orchestration'&&url.searchParams.has('company'),async route=>{
  const response=await route.fetch(); readAnswered.resolve(); await letReadLand.promise; await route.fulfill({response});
 },{times:1});
 await page.route(url=>url.pathname==='/api/board/orchestration',async route=>{
  if(route.request().method()!=='PUT'||!route.request().postData()?.includes('autoDecompose')) return route.fallback();
  await letWriteGo.promise; await route.continue();
 });
 await group(page,'Default Agent').getByRole('radio',{name:'Ads'}).check();
 await expect(page.getByRole('status').filter({hasText:'Saved.'})).toBeVisible();
 expect(fake.settings.kanban.orchestrationWrites).toContainEqual({default_assignee:adsProfile});
 await readAnswered.promise;
 const decompose=dialog(page).getByRole('checkbox',{name:'Break up new triage tasks automatically'});
 await decompose.uncheck();
 const readLanded=page.waitForEvent('requestfinished',request=>request.method()==='GET'&&request.url().includes('/api/board/orchestration?company='));
 letReadLand.resolve();
 await readLanded;
 // The read's answer is drawn, if at all, in the tasks right after it is read: two frames later it has been, so the box
 // is read once, as nothing on the page marks a read it dropped.
 await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
 expect(await decompose.isChecked()).toBe(false);
 await expect(dialog(page).getByText('Triage tasks wait until someone breaks one up.')).toBeVisible();
 letWriteGo.resolve();
 await expect(page.getByRole('status').filter({hasText:'Saved.'})).toBeVisible();
 await page.unrouteAll({behavior:'wait'});
 expect(fake.settings.kanban.orchestrationWrites).toContainEqual({auto_decompose:false});
 await dialog(page).getByRole('checkbox',{name:'Promote children when their parent finishes'}).uncheck();
 await expect(page.getByRole('status').filter({hasText:'Saved.'})).toBeVisible();
 expect(fake.settings.kanban.orchestrationWrites).toContainEqual({auto_promote_children:false});
 expect(fake.settings.kanban.orchestration).toMatchObject({orchestrator_profile:adsProfile,default_assignee:adsProfile,auto_decompose:false,auto_promote_children:false});
 // The read after the save is held until the next change has begun, so that change drops it, as it did when Generate was
 // pressed before the read came back (#2474). That change is a describe the Engine makes whose answer is lost on the way:
 // the held read is let go and comes back first, then the answer is lost, so the read the failure makes is sent after it.
 const letSavedReadGo=Promise.withResolvers<void>();
 let descriptionSaved=false, savedReadHeld=false, describeLost=false;
 await page.route(url=>url.pathname.startsWith('/api/board/orchestration'),async route=>{
  const request=route.request();
  // Only the read the description's save makes is held, not one a setting's save above sent late.
  if(request.method()==='PATCH'&&request.url().endsWith('/description')) descriptionSaved=true;
  if(request.method()==='GET'&&descriptionSaved&&!savedReadHeld) { savedReadHeld=true; await letSavedReadGo.promise; return route.continue(); }
  if(request.method()==='POST'&&request.url().endsWith('/description')&&!describeLost) {
   describeLost=true; await route.fetch();
   const savedReadLanded=page.waitForEvent('requestfinished',done=>done.method()==='GET'&&done.url().includes('/api/board/orchestration?company='));
   letSavedReadGo.resolve(); await savedReadLanded;
   return route.fulfill({status:502,body:'Bad gateway'});
  }
  return route.fallback();
 });
 // Written by hand: the Engine's own profile record holds it, with description_auto false.
 await agentRow(page,'Ads').getByRole('textbox',{name:'Description for Ads'}).fill('Runs the Meta and Google ads.');
 await agentRow(page,'Ads').getByRole('button',{name:'Save',exact:true}).click();
 await expect(page.getByRole('status').filter({hasText:'Saved.'})).toBeVisible();
 expect(fake.settings.profiles.get(adsProfile)).toMatchObject({description:'Runs the Meta and Google ads.',description_auto:false});
 // The describe's answer lost (#2474): the screen says it failed and reads again, and the field the person had not
 // written in takes the Engine's new description, so Save does not offer the old one.
 await agentRow(page,'Ads').getByRole('button',{name:'Generate'}).click();
 await expect(dialog(page).getByRole('alert').filter({hasText:'Couldn’t generate a description: Try again'})).toBeVisible();
 await expect(agentRow(page,'Ads').getByRole('textbox',{name:'Description for Ads'})).toHaveValue(`Auto-described ${adsProfile}`);
 await expect(agentRow(page,'Ads').getByRole('button',{name:'Save',exact:true})).toBeDisabled();
 await page.unrouteAll({behavior:'wait'});
 // Written by hand again, so the describer below replaces a description of the person's own.
 await agentRow(page,'Ads').getByRole('textbox',{name:'Description for Ads'}).fill('Runs the Meta and Google ads.');
 await agentRow(page,'Ads').getByRole('button',{name:'Save',exact:true}).click();
 await expect(page.getByRole('status').filter({hasText:'Saved.'})).toBeVisible();
 expect(fake.settings.profiles.get(adsProfile)).toMatchObject({description:'Runs the Meta and Google ads.',description_auto:false});
 await expect(agentRow(page,'Ads').getByText('Automatic — review')).toHaveCount(0);
 // The Engine's own describer: its description replaces that one (the button asks to overwrite), marked automatic.
 await agentRow(page,'Ads').getByRole('button',{name:'Generate'}).click();
 await expect(agentRow(page,'Ads').getByText('Automatic — review')).toBeVisible();
 expect(fake.settings.profiles.get(adsProfile)).toMatchObject({description:`Auto-described ${adsProfile}`,description_auto:true});
 await expect(agentRow(page,'Ads').getByRole('textbox',{name:'Description for Ads'})).toHaveValue(`Auto-described ${adsProfile}`);
});

test('every change is in the Activity log under the Administrator\'s name, and only an Administrator reads it',async({page})=>{
 const settings=await laneRowsAsync<{actor_id:string,setting:string,value:string,agent_name:string}>(`select actor_id,details->>'setting' as setting,details->>'value' as value,details->>'agent_name' as agent_name
   from public.company_log where company_id='${rs}' and source='board_orchestration' order by id`);
 expect(settings.map((row:{setting:string})=>row.setting)).toEqual(['orchestrator_profile','default_assignee','auto_decompose','auto_promote_children']);
 for(const row of settings) {
  expect(row.actor_id).toBe(omar);
  expect(row.value).toBe(row.setting==='orchestrator_profile'||row.setting==='default_assignee'?'agent':'off');
 }
 expect(settings[0].agent_name).toBe('Ads');
 const described=await laneRowsAsync<{actor_id:string,field:string}>(`select actor_id,details->>'field' as field from public.company_log
   where company_id='${rs}' and agent_id='${ads}' and action='agent_setting_changed' order by id`);
 expect(described.length).toBeGreaterThanOrEqual(2);
 for(const row of described) { expect(row.actor_id).toBe(omar); expect(row.field).toBe('about'); }
 await signIn(page,'omar@example.com','/c/rs-learning/log');
 await expect(page.getByText('set the orchestrator Agent to Ads')).toBeVisible();
 await expect(page.getByText('set the default Agent to Ads')).toBeVisible();
 await expect(page.getByText('turned off breaking up new triage tasks')).toBeVisible();
 await expect(page.getByText('turned off promoting a Task’s children when it finishes')).toBeVisible();
 await expect(page.getByText('changed the description in the settings of Ads').first()).toBeVisible();
 // A Manager reads the log, and not these rows.
 await page.context().clearCookies();
 await signIn(page,'manager@example.com','/c/rs-learning/log');
 await expect(page.getByText('set the orchestrator Agent to Ads')).toHaveCount(0);
});

test('a Manager, a Contributor and a Viewer are offered no settings, and the server refuses every write before the Engine',async({page})=>{
 const writes=()=>fake.settings.managementRequests.filter(request=>!isEngineRead(request)&&(String(request.path).startsWith('/api/plugins/kanban/orchestration')||String(request.path).startsWith('/api/plugins/kanban/profiles'))).length;
 const before=writes();
 for(const email of ['manager@example.com','reviewer@example.com','viewer@example.com']) {
  await page.context().clearCookies();
  await signIn(page,email,'/c/rs-learning/work/kanban');
  await expect(page.getByRole('heading',{name:'Kanban board',level:1})).toBeVisible();
  await expect(page.getByRole('button',{name:'Orchestration settings'})).toHaveCount(0);
  const put=await page.request.put('/api/board/orchestration',{data:{company:rs,change:{orchestrator:lead}}});
  expect(put.status()).toBe(403);
  const patch=await page.request.patch('/api/board/orchestration/description',{data:{company:rs,agent:ads,description:'Mine now.'}});
  expect(patch.status()).toBe(403);
  const auto=await page.request.post('/api/board/orchestration/description',{data:{company:rs,agent:ads,overwrite:true}});
  expect(auto.status()).toBe(403);
 }
 expect(writes()).toBe(before);
 expect(fake.settings.kanban.orchestrationWrites).toHaveLength(4);
 expect(fake.settings.profiles.get(adsProfile)?.description).toBe(`Auto-described ${adsProfile}`);
 // A person who is no Member of the Company finds no route, and no page.
 await page.context().clearCookies();
 await signIn(page,'viewer@example.com','/c/rs-learning/home');
 expect((await page.request.get(`/api/board/orchestration?company=${aleem}`)).status()).toBe(404);
 expect((await page.request.put('/api/board/orchestration',{data:{company:aleem,change:{autoDecompose:true}}})).status()).toBe(404);
 expect((await page.goto('/c/aleem/work/kanban'))!.status()).toBe(404);
});

test('the settings read right to left in Arabic',async({page})=>{
 await laneRunAsync(`update public.people set language='ar' where id='${omar}'`);
 try {
  await page.setViewportSize({width:1440,height:900});
  await signIn(page,'omar@example.com','/c/rs-learning/work/kanban');
  await expect(page.locator('html')).toHaveAttribute('dir','rtl');
  await page.getByRole('button',{name:'إعدادات تنظيم الشغل'}).click();
  const box=dialog(page);
  await expect(box.getByRole('heading',{name:'إعدادات تنظيم الشغل'})).toBeVisible();
  await expect(box).toHaveCSS('direction','rtl');
  await expect(box.getByRole('group',{name:'الوكيل اللي بينظّم',exact:true})).toBeVisible();
  await expect(box.getByRole('group',{name:'الوكيل الافتراضي',exact:true})).toBeVisible();
  await expect(box.getByRole('checkbox',{name:'يفكّك مهام الترياج الجديدة لوحده'})).not.toBeChecked();
  await expect(box.getByText('الوكلاء اللي المنظّم بيقراهم')).toBeVisible();
 } finally {
  await laneRunAsync(`update public.people set language='en' where id='${omar}'`);
 }
});

// #2984: a change whose write fails and whose read after it fails too is not drawn as saved. The Engine may hold it or not,
// so the switch is mixed and says it cannot be trusted, neither the refused value nor the old one, until a read succeeds.
test('a change whose save and whose read after it both fail is drawn as not confirmed until the settings are read again',async({page})=>{
 const writes=fake.settings.kanban.orchestrationWrites.length;
 await openSettings(page);
 const promote=dialog(page).getByRole('checkbox',{name:'Promote children when their parent finishes'});
 await expect(promote).not.toBeChecked();
 let refusedRead=false;
 await page.route(url=>url.pathname==='/api/board/orchestration',async route=>{
  if(route.request().method()==='PUT') return route.fulfill({status:502,body:'Bad gateway'});
  if(!refusedRead) { refusedRead=true; return route.fulfill({status:502,body:'Bad gateway'}); }
  return route.fallback();
 });
 await promote.click();
 await expect(dialog(page).getByRole('alert').filter({hasText:'Couldn’t save. Try again.'})).toBeVisible();
 await expect(dialog(page).getByRole('alert').filter({hasText:'Couldn’t read the orchestration settings.'})).toBeVisible();
 await expect(promote).toBeChecked({indeterminate:true});
 await expect(promote).toHaveAccessibleDescription('Not confirmed: the Engine may or may not hold this change. Don’t trust this setting until the settings are read again.');
 await expect(dialog(page).getByText('A child that waited for its parent becomes ready.')).toHaveCount(0);
 await expect(dialog(page).getByText('A child that waited for its parent stays where it is.')).toHaveCount(0);
 // A read that succeeds draws what the Engine holds: the refused change never reached it.
 await dialog(page).getByRole('button',{name:'Read again'}).click();
 await expect(promote).not.toBeChecked();
 await expect(promote).toHaveAccessibleDescription('A child that waited for its parent stays where it is.');
 await expect(dialog(page).getByRole('alert').filter({hasText:'Couldn’t read the orchestration settings.'})).toHaveCount(0);
 await page.unrouteAll({behavior:'wait'});
 expect(fake.settings.kanban.orchestrationWrites).toHaveLength(writes);
});
