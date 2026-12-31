import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { laneTaskWindowHermes } from './lane-task-window-hermes';
import { providerRefuses } from './task-window-fake.mjs';
import { isEngineRead } from './fake-hermes.mjs';
import { giveSharedSpace } from './shared-space';
import { signIn } from './sign-in';
import { lockedSkills } from '../lib/shared-skills.mjs';
import { businessLinesSkill } from '../lib/business-lines-skill.mjs';

// Spec #2118 (#2158): the Task window is Hermes's own drawer over the fake Engine. A Member reads every field the Engine
// holds of a Task -- title, status, Agent, priority, model, Business line, workspace, skills, goal mode, who made it, its
// description, its parents and children (each child's result), its result, attachments, comments, events, worker log and
// Runs -- and a Member who may write changes the fields Hermes changes, links a parent or a child, and acts with
// -> triage, -> ready, Block, Unblock, Complete and Archive. A Viewer reads all of it and writes none, and the server
// refuses each write. The Engine's own model options feed the model choice.
const pq='10000000-0000-0000-0000-000000000001';
const pqProfile=`co-${pq.replaceAll('-','')}`;
const space=`cs-${pq.replaceAll('-','')}`;
const ads=randomUUID(), adsProfile=`ag-${ads.replaceAll('-','')}`;
const viewer='20000000-0000-0000-0000-000000000004', contributor='20000000-0000-0000-0000-000000000003';
const board='/c/pq-learning/work/kanban';
const lines=[{slug:'pq-learning',name:'PQ Learning',description:'The online platform.'}];
let fake:Awaited<ReturnType<typeof laneTaskWindowHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 await mkdir('test-results/screenshots',{recursive:true});
 fake=await laneTaskWindowHermes();
 await laneRunAsync(`do $$ begin
   insert into public.agent_profiles(agent_id,company_id) values ('${ads}','${pq}');
   insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${ads}','${pq}','Ads',false,'${adsProfile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${pq}','${pqProfile}',true)
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
   insert into public.member_agent_access(company_id,person_id,agent_id) values ('${pq}','${viewer}','${ads}'),('${pq}','${contributor}','${ads}');
  end $$;`);
 fake.settings.profiles.set(pqProfile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await giveSharedSpace(fake,pq,{key:null});
 fake.settings.skills.set(space,new Map(lockedSkills.map(({name,content})=>[name,content])));
 fake.settings.skills.get(space)!.set('business-lines',businessLinesSkill(lines));
});
test.afterAll(async()=>{ await fake?.close(); });

const kanban=()=>fake.settings.kanban as typeof fake.settings.kanban&{setLog:(id:string,text:string)=>void};
const windowOf=(page:Page)=>page.getByRole('dialog');
const task=(id:string)=>kanban().tasks.find(found=>found.id===id)!;
const details=(page:Page,name='Task details')=>windowOf(page).getByRole('complementary',{name});
const writes=()=>fake.settings.managed.filter(request=>!isEngineRead(request)&&String(request.path).startsWith('/api/plugins/kanban'));

test('a Member reads every field and section Hermes\'s drawer shows, from the Engine', async ({page})=>{
 const tasks=kanban();
 const parent=tasks.task({title:'The course brief',status:'done',assignee:adsProfile}).id;
 const child=tasks.task({title:'Write the launch email',status:'done',assignee:adsProfile,result:'Three emails, ready.'}).id;
 const id=tasks.task({title:'Launch the online course',status:'done',assignee:adsProfile,created_by:adsProfile,priority:3,tenant:'pq-learning',
  workspace_kind:'worktree',workspace_path:'/work/ads/launch',skills:['copywriting','seo'],goal_mode:true,goal_max_turns:4,
  model_override:'fake-model',provider_override:'openrouter',body:'Launch the course on 12 December.',result:'The launch is out.'}).id;
 tasks.link(parent,id); tasks.link(id,child);
 tasks.run(id,{profile:adsProfile,status:'done',outcome:'completed',summary:'Sent the launch email.',started_at:10,ended_at:20});
 tasks.comment(id,'Omar Hale','Looks good.');
 tasks.event(id,'claimed',{assignee:adsProfile},1);
 tasks.attach(id,{filename:'launch-brief.pdf',body:'the brief'});
 tasks.setLog(id,'worker: read the brief\nworker: sent the email');
 await signIn(page,'omar@example.com',`${board}?card=${id}`);
 const sheet=windowOf(page);
 await expect(sheet.getByRole('heading',{level:2})).toHaveText('Launch the online course');
 await expect(sheet.locator('.cw-head .cw-status')).toContainText('Done');
 await expect(details(page)).toContainText('Ads');
 await expect(details(page).getByRole('button',{name:'Priority: 3'})).toBeVisible();
 await expect(details(page).getByRole('button',{name:'Model: openrouter: fake-model'})).toBeVisible();
 await expect(details(page)).toContainText('PQ Learning');
 await expect(details(page)).toContainText('worktree: /work/ads/launch');
 await expect(details(page)).toContainText('copywriting, seo');
 await expect(details(page)).toContainText('On, 4 turns at most');
 await expect(sheet.locator('.cwp--made')).toContainText('Ads');
 await expect(details(page).getByRole('link',{name:'The course brief · Done'})).toBeVisible();
 await expect(details(page).getByRole('link',{name:'Write the launch email · Done'})).toBeVisible();
 await expect(sheet.locator('.cw-desc-sec')).toContainText('Launch the course on 12 December.');
 // Its result, and each child's, are Hermes's own sections.
 await expect(sheet.locator('.cw-result .cw-sum')).toHaveText('The launch is out.');
 await expect(sheet.getByRole('heading',{name:'Child results'})).toBeVisible();
 await expect(sheet.locator('.cw-child')).toContainText('Write the launch email');
 await expect(sheet.locator('.cw-child')).toContainText('Three emails, ready.');
 // Its files, comments, events and Runs.
 await expect(details(page).locator('.cw-fls')).toContainText('launch-brief.pdf');
 await sheet.getByRole('tab',{name:/^Comments/}).click();
 await expect(sheet.getByRole('tabpanel').locator('.lg-name')).toHaveText('Omar Hale');
 await expect(sheet.getByRole('tabpanel').locator('.lg-note')).toHaveText('Looks good.');
 await sheet.getByRole('tab',{name:/^Activity/}).click();
 await expect(sheet.getByRole('tabpanel').locator('.lg-row[data-event="claimed"]')).toBeVisible();
 await sheet.getByRole('tab',{name:/^Runs/}).click();
 await expect(sheet.getByRole('tabpanel')).toContainText('Sent the launch email.');
 // The worker log is the Engine's last bytes, not a path.
 await sheet.getByRole('tab',{name:'Worker log'}).click();
 await expect(sheet.getByRole('tabpanel')).toContainText('worker: read the brief');
 await expect(sheet.getByRole('tabpanel')).not.toContainText('/opt/data');
 await page.screenshot({path:'test-results/screenshots/task-window-fields-1440.png'});
});

test('a Member who may write changes the priority and the model in place, and the Engine holds them', async ({page})=>{
 const id=kanban().task({title:'December ads',status:'todo',assignee:adsProfile,body:'Write three ads.'}).id;
 await signIn(page,'omar@example.com',`${board}?card=${id}`);
 // Priority: a number field on its click, Enter saves it on the Engine.
 await details(page).getByRole('button',{name:'Priority: 0'}).click();
 const priority=details(page).getByRole('spinbutton',{name:'Priority'});
 await expect(priority).toBeFocused();
 await priority.fill('5');
 await priority.press('Enter');
 await expect(details(page).getByRole('button',{name:'Priority: 5'})).toBeVisible();
 expect(task(id).priority).toBe(5);
 // The model choice is the Engine's own providers and models.
 await details(page).getByRole('button',{name:'Model: The Agent’s model'}).click();
 const models=details(page).getByRole('group',{name:'Model'});
 await expect(models.locator('optgroup')).toHaveCount(2);
 expect(await models.locator('optgroup').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('label')))).toEqual(['OpenRouter','Anthropic']);
 await models.getByRole('combobox').selectOption('openrouter::fake-model-pro');
 await expect(details(page).getByRole('button',{name:'Model: openrouter: fake-model-pro'})).toBeVisible();
 expect([task(id).model_override,task(id).provider_override]).toEqual(['fake-model-pro','openrouter']);
 // So is the thinking level, this Task's alone (#4908).
 await details(page).getByRole('button',{name:'Thinking: The Agent’s own'}).click();
 await details(page).getByRole('menuitemradio',{name:'High',exact:true}).click();
 await expect(details(page).getByRole('button',{name:'Thinking: High'})).toBeVisible();
 expect(task(id).reasoning_effort).toBe('high');
 await page.screenshot({path:'test-results/screenshots/task-window-edit-1280.png'});
});

test('the Engine\'s acts are Hermes\'s for the Task\'s status, and each one moves it on the Engine', async ({page})=>{
 const id=kanban().task({title:'Launch email',status:'ready'}).id;
 await signIn(page,'omar@example.com',`${board}?card=${id}`);
 const sheet=windowOf(page);
 const action=(name:string|RegExp)=>sheet.getByRole('group',{name:'Task actions'}).getByRole('button',{name});
 // Ready: Block and Complete are offered, Unblock is not.
 await expect(action(/Triage/)).toBeEnabled();
 await expect(action(/Ready/)).toBeDisabled();
 await expect(action(/^Block$/)).toBeEnabled();
 await expect(action(/^Unblock$/)).toBeDisabled();
 await expect(action('Complete')).toBeEnabled();
 // -> triage calls the Engine's own move.
 await action(/Triage/).click();
 await expect(sheet.locator('.cw-status')).toContainText('Triage');
 expect(task(id).status).toBe('triage');
 // -> ready brings it back, then Block holds it, and Unblock lets it go on.
 await action(/Ready/).click();
 await expect(sheet.locator('.cw-status')).toContainText('Ready');
 await action(/^Block$/).click();
 await expect(sheet.locator('.cw-status')).toContainText('Blocked');
 expect(task(id).status).toBe('blocked');
 await expect(action(/^Unblock$/)).toBeEnabled();
 await action(/^Unblock$/).click();
 await expect(sheet.locator('.cw-status')).toContainText('Ready');
 expect(task(id).status).toBe('ready');
 // Complete asks for its summary, which the Engine keeps as the result.
 await action('Complete').click();
 const summary=sheet.getByRole('textbox',{name:'Completion summary'});
 await expect(summary).toBeVisible();
 await summary.fill('Sent the launch email to 1,200 people.');
 await sheet.getByRole('button',{name:'Complete the task'}).click();
 await expect(sheet.locator('.cw-status')).toContainText('Done');
 expect([task(id).status,task(id).result]).toEqual(['done','Sent the launch email to 1,200 people.']);
 await expect(sheet.locator('.cw-result .cw-sum')).toHaveText('Sent the launch email to 1,200 people.');
 // Archive is the Engine's own archive.
 await action('Archive').click();
 await expect(sheet.locator('.cw-status')).toContainText('Archived');
 expect(task(id).status).toBe('archived');
});

// #2984 (wish #3045): Mona posts a draft by hand, then completes its Task with the post's link. The note is the Engine's
// own completion summary; the Activity names her and shows it. With no note, Complete still completes.
test('a draft completed with the link of the post a person published reads that link in its Activity, and a note is optional', async ({page})=>{
 const id=kanban().task({title:'Thursday Facebook post',status:'blocked',assignee:adsProfile,body:'Draft: Excel for accountants starts Sunday.'}).id;
 const other=kanban().task({title:'Instagram story',status:'ready'}).id;
 const [{name}]=await laneRowsAsync<{name:string}>(`select name from public.people where id=(select id from auth.users where email='omar@example.com')`);
 await signIn(page,'omar@example.com',`${board}?card=${id}`);
 const sheet=windowOf(page);
 const action=(name:string|RegExp)=>sheet.getByRole('group',{name:'Task actions'}).getByRole('button',{name});
 await action('Complete').click();
 const note=sheet.getByRole('textbox',{name:'Completion summary'});
 await expect(note).toHaveAttribute('placeholder','Result, or a post’s link (optional)');
 await note.fill('Posted: https://www.facebook.com/safwa/posts/1');
 await sheet.getByRole('button',{name:'Complete the task'}).click();
 await expect(sheet.locator('.cw-status')).toContainText('Done');
 expect(task(id).status).toBe('done');
 expect(kanban().runs.filter(run=>run.task_id===id).at(-1)?.summary).toBe(`Moved to Done by ${name}\n\nPosted: https://www.facebook.com/safwa/posts/1`);
 await sheet.getByRole('tab',{name:/^Activity/}).click();
 const done=sheet.getByRole('tabpanel').locator('.lg-row[data-event="completed"]');
 await expect(done.locator('.lg-meta')).toContainText(name);
 await expect(done.locator('.lg-note')).toHaveText('Posted: https://www.facebook.com/safwa/posts/1');
 // No note: the person's own line is the Engine's evidence, and the Activity names them with nothing more.
 await page.goto(`${board}?card=${other}`);
 await action('Complete').click();
 await sheet.getByRole('button',{name:'Complete the task'}).click();
 await expect(sheet.locator('.cw-status')).toContainText('Done');
 expect(task(other).status).toBe('done');
 await sheet.getByRole('tab',{name:/^Activity/}).click();
 const bare=sheet.getByRole('tabpanel').locator('.lg-row[data-event="completed"]');
 await expect(bare.locator('.lg-meta')).toContainText(name);
 await expect(bare.locator('.lg-note')).toHaveCount(0);
});

test('a child is made to wait for the Task and taken off again from the window', async ({page})=>{
 const id=kanban().task({title:'Launch the course',status:'ready'}).id;
 const child=kanban().task({title:'Write the launch email',status:'todo'}).id;
 await signIn(page,'omar@example.com',`${board}?card=${id}`);
 const sheet=windowOf(page);
 const children=details(page);
 await children.getByRole('button',{name:'Make a task wait for this one'}).click();
 await sheet.getByRole('menu',{name:'Make a task wait for this one'}).getByRole('menuitem',{name:/^Write the launch email/}).click();
 await expect(children.getByRole('link',{name:'Write the launch email · Todo'})).toBeVisible();
 expect(kanban().links).toContainEqual({parent_id:id,child_id:child});
 await children.getByRole('button',{name:'Let Write the launch email stop waiting for this one'}).click();
 await expect(children.getByRole('link',{name:/^Write the launch email/})).toHaveCount(0);
 expect(kanban().links).not.toContainEqual({parent_id:id,child_id:child});
});

test('a Viewer reads every part of the window and is refused each write on the server', async ({page})=>{
 const id=kanban().task({title:'Webinar invite',status:'done',assignee:adsProfile,body:'The invite.',result:'Sent.'}).id;
 kanban().comment(id,'Omar Hale','Ready.');
 kanban().setLog(id,'worker: done');
 await signIn(page,'viewer@example.com',`${board}?card=${id}`);
 const sheet=windowOf(page);
 await expect(sheet.getByRole('heading',{level:2})).toHaveText('Webinar invite');
 await expect(sheet.getByRole('group',{name:'Task actions'})).toHaveCount(0);
 await expect(details(page).getByRole('button',{name:/^Priority/})).toHaveCount(0);
 await expect(details(page).getByRole('button',{name:/^Model/})).toHaveCount(0);
 await expect(sheet.locator('input, textarea, select')).toHaveCount(0);
 // The Engine's own model options are a read a Viewer may make.
 const models=await page.request.get(`/api/board/card/models?company=${pq}`);
 expect(models.status()).toBe(200);
 expect((await models.json()).providers.length).toBeGreaterThan(0);
 const asked=writes().length;
 for(const change of [{priority:3},{model:{provider:'openrouter',model:'fake-model'}},{child:id},{column:'done',summary:'Mine.'}]) {
  const answer=await page.request.patch('/api/board/card/edit',{data:{company:pq,card:id,change}});
  expect(answer.status()).toBe(403);
 }
 const removed=await page.request.delete('/api/board/card/files',{data:{company:pq,card:id,file:'a1'}});
 expect(removed.status()).toBe(403);
 expect((await page.request.post('/api/board/archive',{data:{company:pq,cards:[id]}})).status()).toBe(403);
 expect((await page.request.patch('/api/board/cards',{data:{company:pq,card:id,assignee:`agent:${ads}`}})).status()).toBe(403);
 expect(writes().length).toBe(asked);
 expect([task(id).status,task(id).priority,task(id).result]).toEqual(['done',0,'Sent.']);
});

test('a model set without a provider is selected from the Engine catalog, not shown as Default', async ({page})=>{
 const id=kanban().task({title:'A model without a provider',status:'todo',model_override:'fake-model'}).id;
 await signIn(page,'omar@example.com',`${board}?card=${id}`);
 await details(page).getByRole('button',{name:'Model: fake-model'}).click();
 const models=details(page).getByRole('group',{name:'Model'});
 await expect(models.getByRole('combobox')).toHaveValue('openrouter::fake-model');
});

test('a Task the model account stopped says why with the way to Providers and goes on from there, and one held back is marked until it works again', async ({page,browser})=>{
 const tasks=kanban();
 const stopped=tasks.task({title:'Holiday gift guide',status:'running',assignee:adsProfile}).id, held=tasks.task({title:'Gift card page',status:'todo',assignee:adsProfile}).id;
 providerRefuses(tasks,stopped,'custom rejected your API key.\n\nProvider said: HTTP 401: Incorrect API key provided.',{forGood:true});
 const tile=(at:Page,id:string)=>at.locator(`#board-cols .kcard[data-card="${id}"]`);
 await signIn(page,'omar@example.com',board);
 await expect(tile(page,stopped).getByRole('img',{name:'Stopped after it failed'})).toBeVisible();
 await tile(page,stopped).click();
 const call=windowOf(page).getByRole('region',{name:'Stopped after it failed'});
 await expect(call).toContainText('It failed and stopped. The provider refused the sign-in or the key.');
 await call.getByRole('link',{name:'Check the agent’s model in Providers'}).click();
 await expect(page).toHaveURL(/\/settings\?section=models$/);
 await page.goBack();
 await windowOf(page).getByRole('button',{name:'Continue'}).click();
 await expect.poll(()=>task(stopped).status).not.toBe('blocked');
 // Another one's try finds the account empty: the board on the screen says so.
 providerRefuses(tasks,held,'Billing or credits exhausted: HTTP 402: Insufficient credits.');
 await expect(tile(page,held)).toContainText('Waiting for the model provider');
 // Somebody who cannot open Providers is told whom to ask, and the provider's own words reach no browser.
 const context=await browser.newContext(); const other=await context.newPage();
 const read=other.waitForResponse(response=>response.url().includes('/api/board/card?')&&response.url().includes(held));
 await signIn(other,'reviewer@example.com',`${board}?card=${held}`);
 const waiting=windowOf(other).getByRole('region',{name:'Waiting for the model provider'});
 await expect(waiting).toContainText('The company’s account with the model provider has no credit left. The Task is tried again by itself every few minutes. Ask an Administrator of the company to check it in Settings.');
 await expect(waiting.getByRole('link')).toHaveCount(0);
 expect(await (await read).text()).not.toContain('Insufficient');
 await context.close();
 // The Engine tries it again, and this time the provider answers.
 task(held).status='running'; const run=tasks.run(held,{profile:adsProfile}); tasks.event(held,'claimed',{assignee:adsProfile},run.id);
 await expect(tile(page,held)).not.toContainText('Waiting for the model provider');
});

// #5419: a Task open over the board prints alone, with its description, its comments and its result.
test('a Task printed holds its description, every comment and its result, without the board under it', async ({page})=>{
 const tasks=kanban();
 const id=tasks.task({title:'Spring catalogue',status:'done',assignee:adsProfile,body:'Write the spring catalogue.',result:'The catalogue is out.'}).id;
 for(let n=1;n<=15;n++) tasks.comment(id,'Omar Hale',`Note ${n} on the catalogue.`);
 await signIn(page,'omar@example.com',`${board}?card=${id}`);
 const sheet=windowOf(page);
 await sheet.getByRole('tab',{name:/^Comments/}).click();
 await expect(sheet.getByRole('tabpanel').locator('.lg-note')).toHaveCount(15);
 await expect(page.locator('.board')).toBeVisible();
 await page.emulateMedia({media:'print'});
 await expect(sheet.locator('.cw-desc-sec')).toContainText('Write the spring catalogue.');
 await expect(sheet.locator('.cw-result')).toContainText('The catalogue is out.');
 await expect(sheet.getByRole('tabpanel').locator('.lg-note').last()).toBeVisible();
 // The window runs on over the pages: nothing of it waits under a scroll of its own.
 for(const part of ['.cw','.cw-body','.cw-main']) await expect.poll(()=>page.locator(part).evaluate(element=>element.scrollHeight-element.clientHeight),{message:part}).toBeLessThanOrEqual(1);
 for(const round of ['.board','.shell-rail','.sidebar']) await expect(page.locator(round).first(),round).toBeHidden();
});

// A code line no line holds scrolls in its own box: it widened the whole description past the window, where the rest of
// a right-to-left line stood out of sight and the code itself was cut off with nothing to scroll.
test('a long code line in a Task\'s description scrolls in its own box, and the words above it stay in the window', async ({page})=>{
 const id=kanban().task({title:'Paste the tracking code',status:'ready',assignee:adsProfile,body:`ضع الكود في الصفحة\n\n\`\`\`\n${'x'.repeat(300)}\n\`\`\``}).id;
 await signIn(page,'omar@example.com',`${board}?card=${id}`);
 const description=windowOf(page).locator('.cw-desc-sec');
 await expect(description).toContainText('ضع الكود في الصفحة');
 expect(await description.evaluate(section=>{ const room=section.closest('dialog')!.getBoundingClientRect(); const [words,code]=[...section.querySelectorAll('.de-t')];
  const read=document.createRange(); read.selectNodeContents(words); const text=read.getBoundingClientRect(), box=code.getBoundingClientRect();
  return {words:text.left>=room.left&&text.right<=room.right,code:box.right<=room.right,scrolls:code.scrollWidth>code.clientWidth}; })).toEqual({words:true,code:true,scrolls:true});
});

// #5772: a waited-for Task with a title of about 90 characters was a tall ellipse eight lines high in a column of 85px.
test('a long title in Waits for, Sub-tasks and Files is whole in a rounded rectangle the column\'s width, and a short one a pill of one line', async ({page})=>{
 const english='Check the December brochure for the online course against the brand guide and the price list';
 const arabic='مراجعة كتيب ديسمبر للدورة الإلكترونية ومقارنته بدليل الهوية وقائمة الأسعار قبل إرساله للعملاء';
 const file='december-brochure-for-the-online-course-checked-against-the-brand-guide-and-price-list.pdf';
 for(const title of [english,arabic]) expect(title.length).toBeGreaterThanOrEqual(88);
 const tasks=kanban(); const id=tasks.task({title:'Send the brochure',status:'todo',assignee:adsProfile}).id;
 for(const [title,status] of [[english,'done'],[arabic,'todo'],['The price list','done']]) { tasks.link(tasks.task({title,status,assignee:adsProfile}).id,id); tasks.link(id,tasks.task({title,status:'todo',assignee:adsProfile}).id); }
 for(const filename of [file,'brief.pdf','notes.md']) tasks.attach(id,{filename,body:'the brochure',uploaded_by:'Omar'});
 /** Each chip of the three rows as it is drawn: its lines, and what is out of place. */
 const drawn=()=>details(page).locator('.cwp--chips').evaluateAll(rows=>rows.flatMap(row=>{
  const box=(element:Element)=>element.getBoundingClientRect(); const middle=(rect:DOMRect)=>rect.top+rect.height/2;
  const list=row.querySelector('ul')!, add=row.querySelector('.ib')!, column=box(row);
  return [...list.children].map(item=>{
   const open=item.querySelector<HTMLElement>('.cw-chip__open, .cw-file')!, words=open.querySelector('bdi')!, mark=open.querySelector('.gw-icon, .dot')!, away=item.querySelector('.cw-chip__x')!;
   const range=document.createRange(); range.selectNodeContents(words);
   const rects=[...range.getClientRects()]; const tops=[...new Set(rects.map(rect=>Math.round(rect.top)))];
   // The chip's own box: the row's, whose × is inside it, or the file's.
   const chip=item.matches('.cw-chip')?item:open; const around=box(chip); const radius=Math.min(parseFloat(getComputedStyle(chip).borderTopLeftRadius),around.height/2);
   const cut=rects.some(rect=>[[rect.left,rect.top],[rect.right,rect.top],[rect.left,rect.bottom],[rect.right,rect.bottom]].some(([x,y])=>{
    const across=Math.max(around.left+radius-x,x-around.right+radius,0), down=Math.max(around.top+radius-y,y-around.bottom+radius,0);
    return across>0&&down>0&&Math.hypot(across,down)>radius; }));
   const said=(name:string,wrong:boolean)=>wrong?[name]:[];
   return {title:words.textContent,lines:tops.length,radius:Math.round(radius),height:Math.round(around.height),target:Math.round(Math.min(box(open).height,box(away).height,box(away).width)),faults:[
    ...said('cut by a corner',cut),...said('not whole',words.scrollWidth>words.clientWidth+1),
    ...said('mark off the first line',Math.abs(middle(box(mark))-middle(rects[0]))>2),...said('× off the first line',Math.abs(middle(box(away))-middle(rects[0]))>2),
    ...said('past the column',[open,away,item].some(each=>box(each).right>column.right+1||box(each).left<column.left-1)),
    ...said('not the column\'s width',Math.abs(box(list).width-column.width)>1),...said('beside the row\'s name',box(add).bottom>box(list).top+1||box(add).top<column.top-1)]};
  });
 }));
 // The Engine gives linked Tasks in its own order.
 const whole=(chips:Awaited<ReturnType<typeof drawn>>)=>chips.map(({title,faults})=>`${title}: ${faults.join(', ')}`).sort();
 const titles=[english,arabic,'The price list',english,arabic,'The price list',file,'brief.pdf','notes.md'].map(title=>`${title}: `).sort();
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com',`${board}?card=${id}`);
 await windowOf(page).getByRole('button',{name:'Open full'}).click();
 await expect(windowOf(page)).toHaveClass(/is-full/);
 await expect.poll(async()=>whole(await drawn())).toEqual(titles);
 for(const chip of await drawn()) {
  const long=chip.title!.length>80;
  expect(chip.lines,chip.title!).toBeLessThanOrEqual(long?4:1);
  if(long) expect([chip.lines>1,chip.radius],chip.title!).toEqual([true,12]);
  else expect([chip.height,chip.radius],chip.title!).toEqual([30,15]);
 }
 await page.screenshot({path:'test-results/screenshots/task-window-long-chips-1440.png'});
 await page.setViewportSize({width:390,height:844});
 await expect.poll(async()=>whole(await drawn())).toEqual(titles);
 for(const chip of await drawn()) {
  expect(chip.lines,chip.title!).toBeLessThanOrEqual(chip.title!.length>80?4:1);
  expect(chip.target,chip.title!).toBeGreaterThanOrEqual(44);
  if(chip.title!.length<80) expect([chip.height,chip.radius],chip.title!).toEqual([44,22]);
 }
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await details(page).locator('.cwp--chips').first().scrollIntoViewIfNeeded();
 // The details keep their place above what follows them, a window opened full on a wider screen too.
 expect(await windowOf(page).evaluate(sheet=>sheet.querySelector('.cw-side')!.getBoundingClientRect().bottom<=sheet.querySelector('.cw-main')!.getBoundingClientRect().top)).toBe(true);
 await page.screenshot({path:'test-results/screenshots/task-window-long-chips-390.png'});
 // A person who only reads the Task sees the same rows, with nothing to press beside their names.
 await page.setViewportSize({width:1440,height:900});
 await page.context().clearCookies();
 await signIn(page,'viewer@example.com',`${board}?card=${id}`);
 await windowOf(page).getByRole('button',{name:'Open full'}).click();
 const chips=details(page).locator('.cwp--chips .cw-chip');
 await expect(chips).toHaveCount(6);
 const long=chips.filter({hasText:english}).first();
 await expect.poll(()=>long.evaluate(chip=>getComputedStyle(chip).borderTopLeftRadius)).toBe('12px');
 expect(await long.evaluate(chip=>chip.getBoundingClientRect().height)).toBeLessThan(80);
});
