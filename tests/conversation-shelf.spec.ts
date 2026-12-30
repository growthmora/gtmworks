import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #1508: the shelf above the box (spec #1460 A133, A134, A138, B11, B12; design-reference-conversation:
// 3-steer-queue-shelf.html). "Ads's work" shows the Agent's background processes, its goal and its to-do list, read from
// the Conversation's session on the Engine's socket (docs/engine-probes/conversation-socket.md section 13) through
// gtmworks's server. A process the Agent started reads running, then its exit code; Stop ends one; Dismiss removes an ended
// one's row. A goal set with /goal shows its state and criteria, and Pause, Resume and Clear act on the Engine's own goal.
// The to-do list updates while the Agent works, and the Conversation's row says "Tasks completed" once the Agent finished
// it while it was unread. Hide is remembered in the person's browser. A process ends when the test ends it
// (`endProcess`) and a Turn holds on `DELAY` until the test releases it, so no step here waits a fixed time.
const query=(sql:string)=>laneRunAsync(sql);
const list=(sql:string)=>laneRowsAsync(sql);
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const agent=randomUUID();
let fake:Awaited<ReturnType<typeof fakeHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await query(`do $$ begin
  update public.people set language='en' where id='${omar}';
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Ads',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake.close(); });

type LiveChat={stored:string,live:string,running:boolean};
const liveOf=(stored:string)=>([...fake.settings.chat.live.values()] as LiveChat[]).find(chat=>chat.stored===stored)!;
const storedOf=async(conversation:string)=>String((await list(`select hermes_session_id from public.conversations where id='${conversation}'`))[0].hermes_session_id);
const fresh=async()=>{
 const conversation=randomUUID();
 await query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agent}','Ads',null)`);
 return conversation;
};
const box=(page:Page)=>page.getByLabel('Message',{exact:true});
const send=async(page:Page,text:string)=>{ await box(page).fill(text); await box(page).press('Enter'); };
const shelf=(page:Page)=>page.getByRole('region',{name:'Ads\'s work'});
const replied=(page:Page,text:string)=>expect(page.locator('.msg[data-author=agent]:not([data-live])').last()).toContainText(text,{timeout:20000});
const call=(tool:string,args:object)=>`CALL ${tool} ${JSON.stringify(args)}`;
const open=async(page:Page,conversation:string)=>{
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
};

test('a background process the Agent started reads running, then its exit code; Stop ends one; Dismiss removes an ended one\'s row, also after a reload',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await open(page,conversation);
 await expect(shelf(page)).toHaveCount(0);
 await send(page,`${call('terminal',{command:'npm run build',background:true,notify_on_complete:true})}\n${call('terminal',{command:'npm run watch',background:true})}\nREPLY started two`);
 await replied(page,'started two');
 const build=shelf(page).locator('[data-process-command="npm run build"]');
 const watch=shelf(page).locator('[data-process-command="npm run watch"]');
 await expect(build).toContainText('Running');
 await expect(watch).toContainText('Running');
 // With no Turn running, the Turn goes on by itself once the process it asked to be told of ends.
 await expect(shelf(page)).toContainText('Resumes when 1 background task finishes');
 // Opened, a row shows its command and its output so far.
 await build.getByRole('button',{name:'Show more of npm run build'}).click();
 await expect(build.locator('pre.scode').first()).toHaveText('npm run build');
 // The build fails: its row reads its exit code, and the Engine's own Turn answers it.
 fake.settings.chat.endProcess('npm run build',1);
 await expect(build).toContainText('Failed · exit code 1',{timeout:20000});
 await expect(shelf(page)).not.toContainText('Resumes when');
 // Stop ends the running one for real.
 await watch.getByRole('button',{name:'Stop npm run watch'}).click();
 await expect(watch).toContainText('Stopped by you',{timeout:20000});
 const stored=await storedOf(conversation);
 expect((fake.settings.chat.processes as {owner?:string,command:string,status:string,completion_reason?:string}[]).filter(row=>row.owner===stored).map(row=>[row.command,row.status,row.completion_reason]))
  .toEqual([['npm run build','exited','exited'],['npm run watch','exited','killed']]);
 // Dismiss removes an ended row; the Engine still keeps the process, so the dismissal is the browser's, kept on a reload.
 await build.getByRole('button',{name:'Dismiss npm run build'}).click();
 await expect(build).toHaveCount(0);
 await page.reload();
 await expect(watch).toContainText('Stopped',{timeout:20000});
 await expect(build).toHaveCount(0);
 await watch.getByRole('button',{name:'Dismiss npm run watch'}).click();
 await expect(shelf(page)).toHaveCount(0);
 // A tab loaded before #3028 asks with the number it last read, and again as soon as it is answered: its answer waits
 // the route's pace (oldTabPace, 3 s), so it never asks in a loop. This release's page sends none, and is not held.
 const ask=async(seen:string)=>{ const began=Date.now(); const answer=await page.request.get(`/api/conversation-shelf?${new URLSearchParams({company,conversation,...(seen?{seen}:{})})}`); expect(answer.ok()).toBe(true); return {took:Date.now()-began,seen:(await answer.json()).seen}; };
 const now=await ask('');
 expect(typeof now.seen).toBe('number');
 expect((await ask(String(now.seen))).took,'a tab from before the release is paced').toBeGreaterThanOrEqual(3000);
});

test('a goal set with /goal shows its state, turns and criteria; Pause, Resume and Clear act on the Engine\'s own goal',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await open(page,conversation);
 // Typed as the person types it, once the commands menu has read the catalogue; the menu is closed before Enter sends.
 await box(page).fill('/');
 await expect(page.getByRole('listbox',{name:'Commands and Skills'}).getByRole('option',{name:/\/goal$/})).toBeVisible({timeout:20000});
 await box(page).fill('/goal Write three posts\nverify: three posts saved\nconstraints: no prices');
 await box(page).press('Escape');
 await box(page).press('Enter');
 await replied(page,'Reply to: Write three posts');
 const goal=shelf(page).locator('[data-shelf-goal]');
 await expect(goal).toContainText('Write three posts',{timeout:20000});
 await expect(goal).toContainText('Turn 0 of 250');
 await expect(goal.locator('[data-goal-state]')).toHaveText('Active');
 await goal.getByRole('button',{name:'Show more of Goal'}).click();
 await expect(goal.locator('.schecks li')).toHaveText(['Checked by: three posts saved','Constraints: no prices']);
 const engineGoal=async()=>(fake.settings.chat.goals as Map<string,{status:string}>).get(await storedOf(conversation))?.status??'none';
 // Another tab of the Conversation, with no Turn running, hears of no change made in this one: it reads its shelf again
 // every 15 s while one is shown (#3028 review), so the pause reaches it.
 const other=await page.context().newPage();
 await other.goto(`/c/rs-learning/conversations/${conversation}`);
 const otherGoal=shelf(other).locator('[data-shelf-goal] [data-goal-state]');
 await expect(otherGoal).toHaveText('Active',{timeout:20000});
 await goal.getByRole('button',{name:'Pause'}).click();
 await expect(goal.locator('[data-goal-state]')).toHaveText('Paused',{timeout:20000});
 expect(await engineGoal()).toBe('paused');
 await expect(otherGoal,'the idle tab reads its shelf again').toHaveText('Paused',{timeout:25000});
 await other.close();
 await goal.getByRole('button',{name:'Resume'}).click();
 await expect(goal.locator('[data-goal-state]')).toHaveText('Active',{timeout:20000});
 expect(await engineGoal()).toBe('active');
 // Clear asks once, in place.
 await goal.getByRole('button',{name:'Clear',exact:true}).click();
 await expect(goal).toContainText('Clear this goal? Ads stops working toward it. What it made stays.');
 await goal.getByRole('button',{name:'Keep it'}).click();
 expect(await engineGoal()).toBe('active');
 await goal.getByRole('button',{name:'Clear',exact:true}).click();
 await goal.getByRole('button',{name:'Clear goal'}).click();
 await expect(shelf(page)).toHaveCount(0,{timeout:20000});
 expect(await engineGoal()).toBe('none');
});

test('the to-do list updates while the Agent works; hiding the shelf is remembered; the row says "Tasks completed" once the list is done while unread',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await open(page,conversation);
 const todos=[{id:'1',content:'Draft the posts',status:'completed'},{id:'2',content:'Pick the images',status:'in_progress'},{id:'3',content:'Schedule them',status:'pending'}];
 // The list is written, then the Turn holds before its reply: the shelf shows it while the Agent still works.
 await send(page,`${call('tool_call',{name:'todo_list',arguments:{todos}})}\nHOLD\nREPLY planned`);
 const list=shelf(page).locator('[data-shelf-todos]');
 await expect(list).toContainText('Now: Pick the images',{timeout:20000});
 await expect(list.locator('[data-todo-count]')).toHaveText('1 of 3 done');
 await list.getByRole('button',{name:'Show more of To-do list'}).click();
 await expect(list.locator('[data-todo]')).toHaveText(['Draft the posts (Done)','Pick the images (Now)','Schedule them (Next)']);
 // Hidden, the shelf is one pill, also after a reload; shown again, it is back.
 await shelf(page).getByRole('button',{name:'Hide Ads\'s work'}).click();
 await expect(shelf(page)).toHaveCount(0);
 await page.reload();
 await expect(page.getByRole('button',{name:'Show Ads\'s work'})).toBeVisible({timeout:20000});
 await expect(shelf(page)).toHaveCount(0);
 await page.getByRole('button',{name:'Show Ads\'s work'}).click();
 await expect(list).toContainText('Now: Pick the images');
 fake.settings.chat.release(liveOf(await storedOf(conversation)).live);
 await replied(page,'planned');
 // The Agent finishes the list in its next Turn, held until the person has gone to another Conversation.
 await send(page,`${call('tool_call',{name:'todo_list',arguments:{todos:todos.map(todo=>({...todo,status:'completed'}))}})}\nDELAY 60\nREPLY all done`);
 await expect.poll(async()=>liveOf(await storedOf(conversation))?.running===true,{timeout:20000}).toBe(true);
 const elsewhere=await fresh();
 await page.goto(`/c/rs-learning/conversations/${elsewhere}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 fake.settings.chat.release(liveOf(await storedOf(conversation)).live);
 await expect.poll(async()=>liveOf(await storedOf(conversation))?.running,{timeout:20000}).toBe(false);
 await query(`update public.conversations set read_at=now()-interval '1 hour' where id='${conversation}'`);
 const row=page.locator(`a[href$="/conversations/${conversation}"]`).first();
 await expect(row.locator('[data-tasks-done]')).toHaveText('Tasks completed',{timeout:30000});
 // Opened, it is read: the row shows its time again.
 await row.click();
 await expect(box(page)).toBeVisible({timeout:20000});
 await expect(page.locator(`a[href$="/conversations/${conversation}"] [data-tasks-done]`)).toHaveCount(0,{timeout:30000});
});

// #3706, CRITIQUE Fix 6: on a phone, "Ads's work" is one 44 px row that says what is in it, so the transcript keeps the
// screen; a tap opens the shelf, and a computer shows it open.
test('on a phone the shelf is one 44 px row that opens on tap; a computer shows it open',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:390,height:844});
 const conversation=await fresh();
 await open(page,conversation);
 const todos=[{id:'1',content:'Draft the posts',status:'completed'},{id:'2',content:'Pick the images',status:'in_progress'},{id:'3',content:'Schedule them',status:'pending'}];
 await send(page,`${call('tool_call',{name:'todo_list',arguments:{todos}})}\nHOLD\nREPLY planned`);
 const row=page.getByRole('button',{name:/^Ads's work · 3 steps/});
 await expect(row).toBeVisible({timeout:20000});
 await expect(row).toHaveAttribute('aria-expanded','false');
 await expect(shelf(page)).toHaveCount(0);
 const box=await row.boundingBox();
 expect(box!.height).toBeGreaterThanOrEqual(44);
 await row.click();
 await expect(shelf(page).locator('[data-shelf-todos]')).toContainText('Now: Pick the images');
 await page.setViewportSize({width:1440,height:900});
 await expect(page.getByRole('button',{name:/^Ads's work · 3 steps/})).toHaveCount(0);
 await expect(shelf(page)).toBeVisible();
 // CRITIQUE Fix 9: floated, only the box and its row leave; the shelf stays where it was, in the page.
 const before=(await shelf(page).boundingBox())!;
 await page.locator('.composer').hover();
 await page.getByRole('button',{name:'Float the box'}).click();
 await expect(page.locator('.composer-area')).toHaveAttribute('data-box','floating');
 await expect(page.locator('.composer.is-float').getByRole('region',{name:'Ads\'s work'})).toHaveCount(0);
 const after=(await shelf(page).boundingBox())!;
 expect(Math.abs(after.x-before.x)).toBeLessThanOrEqual(1);
 await page.getByRole('button',{name:'Dock',exact:true}).click();
 fake.settings.chat.release(liveOf(await storedOf(conversation)).live);
 await replied(page,'planned');
});

// The sub-agents working for the Conversation (#5412): one row each on the same shelf, after the to-do list.
const subRows=(page:Page)=>shelf(page).locator('[data-shelf-subagent]');
const subRow=(page:Page,goal:string)=>subRows(page).filter({hasText:goal});
const release=async(page:Page,goal:string)=>{ const id=await subRow(page,goal).getAttribute('data-subagent'); fake.settings.chat.release(id!); };
const handOut=(tasks:{goal:string,context:string}[])=>`${call('delegate_task',{tasks})}\nREPLY handed over`;

test('a Turn hands out tasks and ends: each sub-agent has a row above the box whose Steps go up, kept by a reload, stopped alone, and saying how it ended; the phone\'s folded line counts them',async({page})=>{
 test.setTimeout(150000);
 const conversation=await fresh();
 await open(page,conversation);
 const arabic='أعدّ قائمة بمنشورات الأسبوع القادم مع موعد كل منشور';
 await send(page,handOut([
  {goal:'Count the posts of last month\nThen say which did best.',context:'DELAY 1\nCALL skills_list {}\nDELAY 1\nREPLY counted'},
  {goal:arabic,context:'DELAY 1\nCALL skills_list {}\nDELAY 1\nREPLY listed'},
  {goal:'Read the old calendar',context:'DELAY 1\nFAIL\nREPLY could not'}]));
 await replied(page,'handed over');
 const count=subRow(page,'Count the posts'); const list_=subRow(page,arabic); const read=subRow(page,'Read the old calendar');
 await expect(subRows(page)).toHaveCount(3);
 for(const each of [count,list_,read]) await expect(each.locator('[data-sub-state]')).toContainText(/^Working · \d+:\d\d$/);
 // The goal's first line only, in its own direction.
 await expect(count.locator('.srow__t')).toHaveText('Count the posts of last month');
 await expect(list_.locator('.srow__t')).toHaveCSS('direction','rtl');
 // The Turn is over and they still work; each Step shows with no reload.
 await expect(count.locator('[data-sub-count]')).toHaveCount(0);
 await release(page,'Count the posts');
 await expect(count.locator('[data-sub-count]')).toHaveText('1 step',{timeout:20000});
 await expect(count.locator('[data-sub-step]')).toContainText(/skill/i);
 await release(page,arabic);
 await expect(list_.locator('[data-sub-count]')).toHaveText('1 step',{timeout:20000});
 // A reload while they work shows the same rows.
 await page.reload(); await expect(box(page)).toBeVisible({timeout:20000});
 await expect(subRows(page)).toHaveCount(3,{timeout:20000});
 await expect(count.locator('[data-sub-count]')).toHaveText('1 step');
 // Opened, a row shows its whole goal and its Steps as the card draws them.
 await count.getByRole('button',{name:'Show more of Count the posts of last month'}).click();
 await expect(count.locator('.sbody__t--goal')).toContainText('Then say which did best.');
 await expect(count.locator('.relay li')).toHaveCount(1);
 await page.setViewportSize({width:1440,height:900}); await page.screenshot({path:'test-results/screenshots/conversation-subagents-desktop.png'});
 await page.setViewportSize({width:390,height:844});
 await page.reload(); await expect(box(page)).toBeVisible({timeout:20000});
 const fold=page.locator('.shelf-fold'); await expect(fold).toContainText('3 sub-agents working',{timeout:20000});
 await page.screenshot({path:'test-results/screenshots/conversation-subagents-phone-folded.png'});
 await fold.click();
 await expect(subRows(page)).toHaveCount(3);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:'test-results/screenshots/conversation-subagents-phone.png'});
 await page.setViewportSize({width:1440,height:900});
 // One fails, one is stopped alone, one ends well: each row says how, with its time.
 await release(page,'Read the old calendar');
 await expect(read.locator('[data-sub-state]')).toContainText(/^Failed · \d+:\d\d$/,{timeout:20000});
 await list_.getByRole('button',{name:`Stop ${arabic}`}).click();
 await expect(list_.locator('[data-sub-state]')).toContainText(/^Stopped · \d+:\d\d$/,{timeout:20000});
 await expect(count.locator('[data-sub-state]')).toContainText('Working');
 await release(page,'Count the posts');
 await expect(count.locator('[data-sub-state]')).toContainText(/^Done · \d+:\d\d$/,{timeout:20000});
 await page.screenshot({path:'test-results/screenshots/conversation-subagents-ended.png'});
 // Dismiss takes an ended one's row; one already ended at the first read has none.
 await read.getByRole('button',{name:'Dismiss Read the old calendar'}).click();
 await expect(subRows(page)).toHaveCount(2);
 await page.reload(); await expect(box(page)).toBeVisible({timeout:20000});
 await expect(page.locator('.msg[data-author=agent]').first()).toBeVisible({timeout:20000});
 await expect(subRows(page)).toHaveCount(0);
});
