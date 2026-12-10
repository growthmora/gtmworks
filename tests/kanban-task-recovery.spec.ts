import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { laneTaskWindowHermes } from './lane-task-window-hermes';
import { signIn } from './sign-in';
import { chooseLanguageInSettings } from './choose-language';
import { lockedSkills } from '../lib/shared-skills.mjs';
import { businessLinesSkill } from '../lib/business-lines-skill.mjs';

// Spec #2118 (#2159): the rest of Hermes's drawer. A Member who may write Specifies or Decomposes a Task in Triage (the
// Engine's own model, the person's name as its author), reclaims or reassigns a Task its warning flags name, ends a
// running Run, and turns each notification toggle the Engine shows for the platforms it has connected on or off; each
// reclaim, reassign and terminate is one line in the Activity log under the person's name. A Viewer has none of these
// controls and the server refuses each write. The window reads right to left in Arabic.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const rs='10000000-0000-0000-0000-000000000001';
const rsProfile=`co-${rs.replaceAll('-','')}`;
const space=`cs-${rs.replaceAll('-','')}`;
const ads=randomUUID(), adsProfile=`ag-${ads.replaceAll('-','')}`;
const seo=randomUUID(), seoProfile=`ag-${seo.replaceAll('-','')}`;
const omar='20000000-0000-0000-0000-000000000001', viewer='20000000-0000-0000-0000-000000000004';
const board='/c/rs-learning/work/kanban';
const lines=[{slug:'rs-learning',name:'RS Learning',description:'The online platform.'}];
let fake:Awaited<ReturnType<typeof laneTaskWindowHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 await mkdir('test-results/screenshots',{recursive:true});
 fake=await laneTaskWindowHermes();
 fake.settings.bundledPlugin=true;
 query(`do $$ begin
   insert into public.agent_profiles(agent_id,company_id) values ('${ads}','${rs}'),('${seo}','${rs}');
   insert into public.hermes_agents(id,company_id,name,speciality,is_default,profile) values
    ('${ads}','${rs}','Ads','Runs the ads.',false,'${adsProfile}'),('${seo}','${rs}','SEO','Writes for search.',false,'${seoProfile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${rs}','${rsProfile}',true)
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
   insert into public.member_agent_access(company_id,person_id,agent_id) values ('${rs}','${viewer}','${ads}'),('${rs}','${viewer}','${seo}');
  end $$;`);
 for(const profile of [rsProfile,adsProfile,seoProfile]) fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.profiles.set(space,{soul:'',provider:'auto',model:'',key:null,config:{},credentials:{}});
 fake.settings.skills.set(space,new Map(lockedSkills.map(({name,content})=>[name,content])));
 fake.settings.skills.get(space)!.set('business-lines',businessLinesSkill(lines));
});
test.afterAll(async()=>{ await fake?.close(); });

type Kanban=typeof fake.settings.kanban&{diagnostics:Map<string,unknown[]>,homeChannels:{platform:string,chat_id:string,thread_id:string,name:string}[],subscribed:Map<string,Set<string>>,
 aux:Record<string,{ok?:boolean,reason?:string,title?:string,children?:string[]}>};
const kanban=()=>fake.settings.kanban as Kanban;
const windowOf=(page:Page)=>page.getByRole('dialog');
const task=(id:string)=>kanban().tasks.find(found=>found.id===id)!;
const actions=(page:Page,name='Task actions')=>windowOf(page).getByRole('group',{name});
const pathOf=(request:{path?:string})=>new URL(String(request.path),'http://engine').pathname;
const writes=()=>fake.settings.managed.filter(request=>request.method!=='GET'&&String(request.path).startsWith('/api/plugins/kanban'));
const logRows=(action:string)=>JSON.parse(query(`select actor_id,actor_name,agent_id,details->>'task' as task,details->>'title' as title from public.company_log
  where company_id='${rs}' and source='board_task' and action='${action}' order by id`)) as {actor_id:string,actor_name:string,agent_id:string|null,task:string,title:string}[];
const stale=(id:string)=>({kind:'stale_running',severity:'error',title:'Worker stopped answering',detail:`Task ${id} was claimed but its worker went quiet.`,
 actions:[{kind:'reclaim',label:'Reclaim the dead claim',payload:{},suggested:true},{kind:'reassign',label:'Reassign to a different worker',payload:{reclaim_first:true}}],first_seen_at:1,last_seen_at:2,count:1,run_id:null,data:{}});

test('Specify and Decompose are offered on a Task in Triage and call the Engine with the person\'s name', async ({page})=>{
 const tasks=kanban();
 const rough=tasks.task({title:'Do the launch things',status:'triage',assignee:adsProfile,body:'Something about the launch.'}).id;
 const big=tasks.task({title:'Launch the course',status:'triage',assignee:adsProfile}).id;
 const broken=tasks.task({title:'A vague idea',status:'triage',assignee:adsProfile}).id;
 const ready=tasks.task({title:'Already ready',status:'ready',assignee:adsProfile}).id;
 tasks.aux.specify={title:'Plan the December launch'};
 tasks.aux.decompose={children:['Write the emails','Design the ads']};
 await signIn(page,'omar@example.com',`${board}?card=${ready}`);
 const sheet=windowOf(page);
 // Only a Task in Triage offers them.
 await expect(sheet.getByRole('heading',{level:2})).toHaveText('Already ready');
 await expect(actions(page).getByRole('button',{name:'Specify'})).toHaveCount(0);
 await expect(actions(page).getByRole('button',{name:'Decompose'})).toHaveCount(0);
 await page.goto(`${board}?card=${rough}`);
 await expect(actions(page).getByRole('button',{name:'Specify'})).toBeEnabled();
 await expect(actions(page).getByRole('button',{name:'Decompose'})).toBeEnabled();
 await page.screenshot({path:'test-results/screenshots/task-window-triage-1280.png'});
 // Specify: the Engine's model fleshes it out, retitles it and moves it on; its comment names the person.
 await actions(page).getByRole('button',{name:'Specify'}).click();
 await expect(sheet.getByRole('status').filter({hasText:'Specified. New title: Plan the December launch'})).toBeVisible();
 await expect(sheet.getByRole('heading',{level:2})).toHaveText('Plan the December launch');
 await expect(sheet.locator('.cw-head .cw-status')).toContainText('Todo');
 expect([task(rough).status,task(rough).title]).toEqual(['todo','Plan the December launch']);
 expect(fake.settings.managementRequests.filter(request=>pathOf(request).endsWith(`/${rough}/specify`)).map(request=>request.body)).toEqual([{author:'عمر'}]);
 expect(kanban().comments.filter(comment=>comment.task_id===rough).map(comment=>comment.author)).toEqual(['عمر']);
 await expect(actions(page).getByRole('button',{name:'Specify'})).toHaveCount(0);
 // Decompose breaks one up into children the Engine made, again under the person's name.
 await page.goto(`${board}?card=${big}`);
 await actions(page).getByRole('button',{name:'Decompose'}).click();
 await expect(sheet.getByRole('status').filter({hasText:'Broken up into 2 tasks.'})).toBeVisible();
 expect(fake.settings.managementRequests.filter(request=>pathOf(request).endsWith(`/${big}/decompose`)).map(request=>request.body)).toEqual([{author:'عمر'}]);
 expect(kanban().links.filter(link=>link.parent_id===big)).toHaveLength(2);
 await expect(sheet.locator('.cw-side')).toContainText('Write the emails');
 // A model that does not answer well leaves the Task in Triage and says why.
 tasks.aux.specify={ok:false,reason:'the model gave no plan'};
 await page.goto(`${board}?card=${broken}`);
 await actions(page).getByRole('button',{name:'Specify'}).click();
 await expect(sheet.getByRole('alert').filter({hasText:'That wasn’t done: the model gave no plan'})).toBeVisible();
 expect(task(broken).status).toBe('triage');
 await expect(actions(page).getByRole('button',{name:'Specify'})).toBeEnabled();
});

test('a warning flag offers Reclaim and Reassign, each the Engine\'s own act and one line in the Activity log', async ({page})=>{
 const tasks=kanban();
 const stuck=tasks.task({title:'December ads',status:'running',assignee:adsProfile,claim_lock:'host:1'}).id;
 tasks.run(stuck,{profile:adsProfile});
 tasks.diagnostics.set(stuck,[stale(stuck)]);
 const fine=tasks.task({title:'No warnings here',status:'ready',assignee:adsProfile}).id;
 await signIn(page,'omar@example.com',`${board}?card=${fine}`);
 const sheet=windowOf(page);
 await expect(sheet.getByRole('region',{name:'Warnings'})).toHaveCount(0);
 await page.goto(`${board}?card=${stuck}`);
 const warnings=sheet.getByRole('region',{name:'Warnings'});
 await expect(warnings.getByRole('heading',{name:'Warnings (1)'})).toBeVisible();
 await expect(warnings).toContainText('Worker stopped answering');
 await expect(warnings).toContainText(`Task ${stuck} was claimed but its worker went quiet.`);
 await page.screenshot({path:'test-results/screenshots/task-window-warnings-1280.png'});
 // Reassign needs an Agent picked; the Agents are the ones the person sees, by name.
 const pick=warnings.getByRole('combobox',{name:'Reassign to'});
 expect(await pick.locator('option').allTextContents()).toEqual(expect.arrayContaining(['Pick an Agent','Ads','SEO']));
 await warnings.getByRole('button',{name:'Reassign',exact:true}).click();
 await expect(warnings.getByText('Pick an Agent first.')).toBeVisible();
 expect(writes().filter(request=>pathOf(request).endsWith('/reassign'))).toHaveLength(0);
 // With one picked: the Engine releases the claim and gives the Task to it, under the person's reason.
 await pick.selectOption({label:'SEO'});
 await warnings.getByRole('button',{name:'Reassign',exact:true}).click();
 await expect(warnings.getByText('Given to SEO.')).toBeVisible();
 expect(task(stuck).assignee).toBe(seoProfile);
 const sent=fake.settings.managementRequests.find(request=>pathOf(request).endsWith(`/${stuck}/reassign`))!;
 expect([sent.body.profile,sent.body.reclaim_first,sent.body.reason]).toEqual([seoProfile,true,'Reassigned by عمر']);
 const reassigned=logRows('task_reassigned');
 expect(reassigned).toHaveLength(1);
 expect([reassigned[0].actor_id,reassigned[0].actor_name,reassigned[0].agent_id,reassigned[0].task,reassigned[0].title]).toEqual([omar,'عمر',seo,stuck,'December ads']);
 // Reclaim takes a running Task back: the Engine ends its Run and the Task is ready again.
 const again=tasks.task({title:'Weekly report',status:'running',assignee:adsProfile,claim_lock:'host:2'}).id;
 tasks.run(again,{profile:adsProfile});
 tasks.diagnostics.set(again,[stale(again)]);
 await page.goto(`${board}?card=${again}`);
 await sheet.getByRole('region',{name:'Warnings'}).getByRole('button',{name:'Reclaim'}).click();
 await expect(sheet.getByText('Reclaimed. The task is ready for the next tick.')).toBeVisible();
 expect([task(again).status,task(again).claim_lock]).toEqual(['ready',null]);
 expect(kanban().runs.filter(run=>run.task_id===again).map(run=>run.outcome)).toEqual(['reclaimed']);
 const reclaimed=logRows('task_reclaimed');
 expect(reclaimed).toHaveLength(1);
 expect([reclaimed[0].actor_id,reclaimed[0].actor_name,reclaimed[0].agent_id,reclaimed[0].task]).toEqual([omar,'عمر',ads,again]);
 // Each is a line of the Activity log, in the person's name.
 await page.goto('/c/rs-learning/log');
 await expect(page.getByText('took the task back from its Agent').first()).toBeVisible();
 await expect(page.getByText('gave the task to SEO').first()).toBeVisible();
});

test('a running Run is ended from the Runs tab after one confirmation, and an ended Run has no such button', async ({page})=>{
 const tasks=kanban();
 const id=tasks.task({title:'December ads',status:'running',assignee:adsProfile,claim_lock:'host:3'}).id;
 tasks.run(id,{profile:adsProfile,status:'done',outcome:'completed',summary:'First pass.',ended_at:9});
 const open=tasks.run(id,{profile:adsProfile});
 await signIn(page,'omar@example.com',`${board}?card=${id}`);
 const sheet=windowOf(page);
 await sheet.getByRole('tab',{name:/^Runs/}).click();
 const end=sheet.getByRole('tabpanel').getByRole('button',{name:'End run'});
 await expect(end).toHaveCount(1);
 await end.click();
 await expect(sheet.getByRole('group',{name:'End this run? Its worker stops now.'})).toBeVisible();
 await sheet.getByRole('button',{name:'Cancel'}).click();
 expect(writes().filter(request=>String(request.path).includes('/terminate'))).toHaveLength(0);
 await end.click();
 await sheet.getByRole('button',{name:'End the run'}).click();
 // The button is hidden while the confirmation shows, so what is awaited is the Run the Engine ended.
 await expect.poll(()=>kanban().runs.find(run=>run.id===open.id)!.outcome).toBe('reclaimed');
 const sent=fake.settings.managementRequests.filter(request=>pathOf(request).endsWith(`/runs/${open.id}/terminate`));
 expect(sent.map(request=>request.body.reason)).toEqual(['Ended by عمر']);
 const ended=logRows('run_terminated');
 expect(ended).toHaveLength(1);
 expect([ended[0].actor_id,ended[0].actor_name,ended[0].agent_id,ended[0].task]).toEqual([omar,'عمر',ads,id]);
 await page.goto('/c/rs-learning/log');
 await expect(page.getByText('ended a running run of the task').first()).toBeVisible();
});

test('the notification toggles are the platforms the Engine has connected, and each subscribes or unsubscribes the Task', async ({page})=>{
 const tasks=kanban();
 const id=tasks.task({title:'December ads',status:'ready',assignee:adsProfile}).id;
 // Nothing connected: no toggles at all.
 await signIn(page,'omar@example.com',`${board}?card=${id}`);
 const sheet=windowOf(page);
 await expect(sheet.getByRole('heading',{level:2})).toHaveText('December ads');
 await expect(sheet.getByRole('region',{name:'Notify home channels'})).toHaveCount(0);
 tasks.homeChannels=[{platform:'telegram',chat_id:'-1001234',thread_id:'',name:'Marketing room'},{platform:'slack',chat_id:'C0ABC',thread_id:'',name:'Home'}];
 await page.goto(`${board}?card=${id}`);
 const notify=sheet.getByRole('region',{name:'Notify home channels'});
 await expect(notify.getByRole('button')).toHaveText(['telegram','slack']);
 await expect(notify.getByRole('button',{name:'telegram',pressed:false})).toBeVisible();
 await expect(notify.locator('button').first()).not.toContainText('-1001234');
 await notify.getByRole('button',{name:'telegram'}).click();
 await expect(notify.getByRole('button',{name:'telegram',pressed:true})).toBeVisible();
 await expect.poll(()=>tasks.subscribed.get('telegram')?.has(id)).toBe(true);
 expect(tasks.subscribed.get('slack')?.has(id)??false).toBe(false);
 // It is the Engine's own state: opened again, the toggle is still on.
 await page.reload();
 await expect(sheet.getByRole('region',{name:'Notify home channels'}).getByRole('button',{name:'telegram',pressed:true})).toBeVisible();
 await page.screenshot({path:'test-results/screenshots/task-window-notify-1280.png'});
 await sheet.getByRole('region',{name:'Notify home channels'}).getByRole('button',{name:'telegram'}).click();
 await expect(sheet.getByRole('region',{name:'Notify home channels'}).getByRole('button',{name:'telegram',pressed:false})).toBeVisible();
 await expect.poll(()=>tasks.subscribed.get('telegram')?.has(id)).toBe(false);
 tasks.homeChannels=[];
});

test('a Viewer has none of these controls and the server refuses each one', async ({page})=>{
 const tasks=kanban();
 tasks.homeChannels=[{platform:'telegram',chat_id:'-1',thread_id:'',name:'Home'}];
 const stuck=tasks.task({title:'Viewer sees this',status:'running',assignee:adsProfile,claim_lock:'host:4'}).id;
 const run=tasks.run(stuck,{profile:adsProfile});
 tasks.diagnostics.set(stuck,[stale(stuck)]);
 const rough=tasks.task({title:'A rough idea',status:'triage',assignee:adsProfile}).id;
 await signIn(page,'viewer@example.com',`${board}?card=${stuck}`);
 const sheet=windowOf(page);
 await expect(sheet.getByRole('heading',{level:2})).toHaveText('Viewer sees this');
 await sheet.getByRole('tab',{name:/^Runs/}).click();
 await expect(sheet.getByRole('tabpanel')).toContainText('Running');
 await expect(sheet.getByRole('button',{name:'End run'})).toHaveCount(0);
 await expect(sheet.getByRole('region',{name:'Warnings'})).toHaveCount(0);
 await expect(sheet.getByRole('region',{name:'Notify home channels'})).toHaveCount(0);
 await expect(sheet.getByRole('button',{name:/^(Reclaim|Reassign|Specify|Decompose)/})).toHaveCount(0);
 await page.goto(`${board}?card=${rough}`);
 await expect(sheet.getByRole('heading',{level:2})).toHaveText('A rough idea');
 await expect(sheet.getByRole('button',{name:/^(Specify|Decompose)/})).toHaveCount(0);
 const asked=writes().length;
 const refused=[
  await page.request.post('/api/board/card/triage',{data:{company:rs,card:rough,action:'specify'}}),
  await page.request.post('/api/board/card/triage',{data:{company:rs,card:rough,action:'decompose'}}),
  await page.request.post('/api/board/card/recover',{data:{company:rs,card:stuck,action:'reclaim'}}),
  await page.request.post('/api/board/card/recover',{data:{company:rs,card:stuck,action:'reassign',agent:seo,reclaimFirst:true}}),
  await page.request.post('/api/board/card/recover',{data:{company:rs,card:stuck,action:'terminate',run:run.id}}),
  await page.request.get(`/api/board/card/notify?company=${rs}&card=${stuck}`),
  await page.request.post('/api/board/card/notify',{data:{company:rs,card:stuck,platform:'telegram',on:true}}),
 ];
 expect(refused.map(answer=>answer.status())).toEqual([403,403,403,403,403,403,403]);
 expect(writes().length).toBe(asked);
 expect([task(stuck).status,task(stuck).assignee,task(rough).status]).toEqual(['running',adsProfile,'triage']);
 expect(tasks.subscribed.get('telegram')?.has(stuck)??false).toBe(false);
 tasks.homeChannels=[];
});

test('the new controls read right to left in Arabic, in Egyptian Arabic', async ({page})=>{
 const tasks=kanban();
 const stuck=tasks.task({title:'إعلانات ديسمبر',status:'running',assignee:adsProfile,claim_lock:'host:5'}).id;
 tasks.run(stuck,{profile:adsProfile});
 tasks.diagnostics.set(stuck,[stale(stuck)]);
 const rough=tasks.task({title:'فكرة أولية',status:'triage',assignee:adsProfile}).id;
 tasks.homeChannels=[{platform:'telegram',chat_id:'-1',thread_id:'',name:'Home'}];
 await signIn(page,'omar@example.com',board);
 await chooseLanguageInSettings(page,'ar');
 await page.goto(`${board}?card=${rough}`);
 const sheet=windowOf(page);
 await expect(sheet.getByRole('group',{name:'أوامر المهمة'}).getByRole('button',{name:'فصّلها'})).toBeVisible();
 await expect(sheet.getByRole('group',{name:'أوامر المهمة'}).getByRole('button',{name:'قسّمها'})).toBeVisible();
 await page.goto(`${board}?card=${stuck}`);
 const warnings=sheet.getByRole('region',{name:'تحذيرات'});
 await expect(warnings.getByRole('heading',{name:'تحذيرات (1)'})).toBeVisible();
 await expect(warnings.getByRole('button',{name:'اسحبها'})).toBeVisible();
 await expect(warnings.getByRole('button',{name:'غيّر الوكيل'})).toBeVisible();
 await expect(warnings.getByRole('combobox',{name:'ادّيها لـ'})).toBeVisible();
 await expect(sheet.getByRole('region',{name:'ابعت إشعارات للقنوات الرئيسية'}).getByRole('button',{name:'telegram'})).toBeVisible();
 await sheet.getByRole('tab',{name:/^مرات التشغيل/}).click();
 await expect(sheet.getByRole('button',{name:'وقّف التشغيلة'})).toBeVisible();
 expect(await sheet.evaluate(element=>getComputedStyle(element).direction)).toBe('rtl');
 await page.screenshot({path:'test-results/screenshots/task-window-recovery-ar-1280.png'});
 await chooseLanguageInSettings(page,'en');
 tasks.homeChannels=[];
});
