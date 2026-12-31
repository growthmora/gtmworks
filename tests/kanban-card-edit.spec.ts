import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { laneHermes } from './lane-hermes';
import { isEngineRead } from './fake-hermes.mjs';
import { signIn } from './sign-in';

// Spec #831 (#837, #2155): a person changes a Task after it is made, on the Company's fake Engine: its title and
// description, one to-do ticked in place, the Task it waits for and its column, carried on the board or chosen in the
// Task window's status, with Undo; and the board filters by Assignee, an Agent only (its line filter is
// kanban-lines.spec.ts). In progress and Review are the work's own, and a move the Engine does not take leaves the Task
// where it was with its reason in one line. A Viewer is offered none of this and is refused on the server.
const query=(sql:string)=>laneRunAsync(sql);
const pq='10000000-0000-0000-0000-000000000001';
const pqProfile=`co-${pq.replaceAll('-','')}`;
const ads=randomUUID(), adsProfile=`ag-${ads.replaceAll('-','')}`;
const seo=randomUUID(), seoProfile=`ag-${seo.replaceAll('-','')}`;
const viewer='20000000-0000-0000-0000-000000000004', contributor='20000000-0000-0000-0000-000000000003';
const board='/c/pq-learning/work/kanban';
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 await query(`do $$ begin
   insert into public.agent_profiles(agent_id,company_id) values ('${ads}','${pq}'),('${seo}','${pq}');
   insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${ads}','${pq}','Ads',false,'${adsProfile}'),
    ('${seo}','${pq}','Seo',false,'${seoProfile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${pq}','${pqProfile}',true)
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
   insert into public.member_agent_access(company_id,person_id,agent_id) values ('${pq}','${viewer}','${ads}'),('${pq}','${contributor}','${ads}');
  end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

const kanban=()=>fake.settings.kanban;
const task=(id:string)=>kanban().tasks.find(found=>found.id===id)!;
const put=(fields:Record<string,unknown>)=>kanban().task(fields).id as string;
const windowOf=(page:Page)=>page.getByRole('dialog');
const cardOn=(page:Page,id:string)=>page.locator(`#board-cols .kcard[data-card="${id}"]`);
const inColumn=(page:Page,column:string,id:string)=>page.locator(`#board-cols .col[data-column="${column}"] .kcard[data-card="${id}"]`);
const toast=(page:Page)=>page.locator('.toast');
// Carry a Card with the mouse into a column (design-reference-card: pointerdown, dragMove, pointerup).
// The board is wide enough for all eight columns, so neither end scrolls the other out of view.
async function carry(page:Page,id:string,column:string) {
 await page.setViewportSize({width:3200,height:900});
 const source=cardOn(page,id);
 await expect(source).toBeVisible();
 await source.scrollIntoViewIfNeeded();
 const target=page.locator(`#board-cols .col[data-column="${column}"] .col__body`);
 const [from,to]=[(await source.boundingBox())!,(await target.boundingBox())!];
 await page.mouse.move(from.x+from.width/2,from.y+20);
 await page.mouse.down();
 await page.mouse.move(from.x+from.width/2+8,from.y+20,{steps:2});
 // A point of the column in view, wherever its body starts and ends.
 await page.mouse.move(to.x+to.width/2,Math.min(Math.max(to.y+40,40),Math.min(to.y+to.height,900)-20),{steps:12});
 await page.mouse.up();
}

test('a Member renames a Task, edits its description and ticks one to-do: each changes the Engine, the to-do only its own line',async({page})=>{
 const id=put({title:'December ads',status:'todo',body:'## Steps\n- [ ] Draft three ads\n- [ ] Send them for review'});
 await signIn(page,'omar@example.com',`${board}?card=${id}`);
 const sheet=windowOf(page);
 // The title is a button that becomes a field; Enter saves it on the Engine.
 await sheet.getByRole('button',{name:'December ads'}).click();
 const field=sheet.getByRole('textbox',{name:'Task title'});
 await expect(field).toBeFocused();
 await field.fill('December ad copy');
 await field.press('Enter');
 await expect(sheet.getByRole('heading',{level:2})).toHaveText('December ad copy');
 await expect(sheet.getByRole('button',{name:'December ad copy'})).toBeFocused();
 expect(task(id).title).toBe('December ad copy');
 await expect(cardOn(page,id)).toHaveAccessibleName(/^December ad copy/);
 // An empty title is not saved and says why; Escape leaves the field without closing the Card.
 await sheet.getByRole('button',{name:'December ad copy'}).click();
 await field.fill('  ');
 await sheet.getByRole('button',{name:'Save',exact:true}).click();
 await expect(sheet.getByRole('alert')).toHaveText('A task needs a title, even two words.');
 await field.press('Escape');
 await expect(sheet).toBeVisible();
 await expect(sheet.getByRole('heading',{level:2})).toHaveText('December ad copy');
 // The description's Markdown is edited in place and saved with Done; the title stays as it is.
 await sheet.getByRole('button',{name:'Edit the description'}).click();
 const text=sheet.getByRole('textbox',{name:'Description'});
 await expect(text).toHaveValue('## Steps\n- [ ] Draft three ads\n- [ ] Send them for review');
 await text.fill('## Steps\n- [ ] Draft three ads\n- [ ] Send them for review\n- [ ] Post the winner');
 await sheet.getByRole('button',{name:'Done',exact:true}).click();
 const description=sheet.locator('.de');
 await expect(description.getByRole('checkbox',{name:'Post the winner'})).toHaveAttribute('aria-checked','false');
 expect([task(id).title,task(id).body]).toEqual(['December ad copy','## Steps\n- [ ] Draft three ads\n- [ ] Send them for review\n- [ ] Post the winner']);
 // Meanwhile the Agent ticks the first to-do and adds a note; the person ticks the third: only that line changes.
 task(id).body='## Steps\n- [x] Draft three ads\n- [ ] Send them for review\n- [ ] Post the winner\nAds: drafts are in.';
 await description.getByRole('checkbox',{name:'Post the winner'}).click();
 await expect(description.getByRole('checkbox',{name:'Post the winner'})).toHaveAttribute('aria-checked','true');
 await expect.poll(()=>task(id).body).toBe('## Steps\n- [x] Draft three ads\n- [ ] Send them for review\n- [x] Post the winner\nAds: drafts are in.');
 await expect(description.getByRole('checkbox',{name:'Draft three ads'})).toHaveAttribute('aria-checked','true');
 await expect(description.locator('.de-prog')).toHaveText('2/3 done');
 // No publishing date is read or written: it left the board (ADR 0050 item 4).
 const details=sheet.getByRole('complementary',{name:'Task details'});
 await expect(details.getByRole('button',{name:/^Publishing date/})).toHaveCount(0);
 await expect(details.locator('#cw-date')).toHaveCount(0);
 // The Task window as a person sees it while writing, and the board's filters, kept as screenshots of the run.
 await mkdir('test-results/screenshots',{recursive:true});
 for(const width of [1440,390]) { await page.setViewportSize({width,height:900}); await page.screenshot({path:`test-results/screenshots/card-edit-${width}.png`}); }
 await page.setViewportSize({width:1280,height:720});
 // The Engine's delete is never asked for.
 expect(fake.settings.managementRequests.some(request=>request.method==='DELETE'&&String(request.path).startsWith('/api/plugins/kanban/tasks'))).toBe(false);
});

// #2977: the Activity names who edited a Task's title or description: the person, from the event gtmworks's plugin wrote,
// and an Agent, from its Run open when the Engine's edit_task ran.
test('the Activity names who edited the title and the description, a person or an Agent',async({page})=>{
 const id=put({title:'Webinar outline',status:'running',assignee:adsProfile,body:'Three parts.'});
 kanban().run(id,{profile:adsProfile});
 await signIn(page,'omar@example.com',`${board}?card=${id}`);
 const sheet=windowOf(page);
 await sheet.getByRole('button',{name:'Webinar outline'}).click();
 const field=sheet.getByRole('textbox',{name:'Task title'});
 await field.fill('Webinar outline, final');
 await field.press('Enter');
 await expect(sheet.getByRole('heading',{level:2})).toHaveText('Webinar outline, final');
 await sheet.getByRole('button',{name:'Edit the description'}).click();
 await sheet.getByRole('textbox',{name:'Description'}).fill('Four parts.');
 await sheet.getByRole('button',{name:'Done',exact:true}).click();
 await expect.poll(()=>task(id).body).toBe('Four parts.');
 // The Agent edits the description in its Run, as `hermes kanban edit` writes it: field names, no author.
 kanban().event(id,'edited',{fields:['body']});
 const edits=()=>sheet.getByRole('tabpanel').locator('[data-event="edited"]');
 await page.reload();
 await sheet.getByRole('tab',{name:/^Activity \d+$/}).click();
 await expect(edits().locator('.lg-line')).toHaveText(['Edited the title','Edited the description','Edited the description']);
 await expect(edits().locator('.lg-meta')).toContainText([/Omar/,/Omar/,/Ads/]);
 // No text of the edit is in the Activity: no old title, no old description.
 await expect(sheet.getByRole('tabpanel')).not.toContainText('Three parts.');
 await mkdir('test-results/screenshots',{recursive:true});
 await page.screenshot({path:'test-results/screenshots/card-edit-activity-en.png'});
});

test('two people editing one Card: the second save does not undo the first one\'s other field, and a save over a change made since is refused once with the words kept, and the next one lands over the Card as it is now',async({page,browser})=>{
 const id=put({title:'Launch email',status:'todo',body:'Tell the old students.'});
 // The row a Card the board made has beside it: with no Agent, it is what lets the Manager, who does not see Seo, open
 // the Card (#912, lib/company-board.mjs shownWithoutAgent).
 await query(`insert into public.kanban_cards(company_id,task_id) values ('${pq}','${id}') on conflict do nothing`);
 await signIn(page,'omar@example.com',`${board}?card=${id}`);
 const sheet=windowOf(page);
 // Omar starts on the description.
 await sheet.getByRole('button',{name:'Edit the description'}).click();
 await sheet.getByRole('textbox',{name:'Description'}).fill('Tell the old students about the new group.');
 const context=await browser.newContext(); const other=await context.newPage();
 try {
  // The Manager renames it meanwhile.
  await signIn(other,'manager@example.com',`${board}?card=${id}`);
  const theirs=windowOf(other);
  await theirs.getByRole('button',{name:'Launch email'}).click();
  await theirs.getByRole('textbox',{name:'Task title'}).fill('Launch email to old students');
  await theirs.getByRole('textbox',{name:'Task title'}).press('Enter');
  await expect(theirs.getByRole('heading',{level:2})).toHaveText('Launch email to old students');
  // Omar's save keeps the Manager's title.
  await sheet.getByRole('button',{name:'Done',exact:true}).click();
  await expect(sheet.locator('.de')).toHaveText('Tell the old students about the new group.');
  expect([task(id).title,task(id).body]).toEqual(['Launch email to old students','Tell the old students about the new group.']);
  await expect(sheet.getByRole('heading',{level:2})).toHaveText('Launch email to old students');
  // The Manager opens the description from what they read, Omar changes it, and the Manager's save is refused:
  // Omar's words stay on the Engine, the Manager's stay in their field, and the window says why.
  await theirs.getByRole('button',{name:'Edit the description'}).click();
  await theirs.getByRole('textbox',{name:'Description'}).fill('Only the 2025 group.');
  await sheet.getByRole('button',{name:'Edit the description'}).click();
  await sheet.getByRole('textbox',{name:'Description'}).fill('Tell the old students about the new group, with the price.');
  await sheet.getByRole('button',{name:'Done',exact:true}).click();
  await expect.poll(()=>task(id).body).toBe('Tell the old students about the new group, with the price.');
  await theirs.getByRole('button',{name:'Done',exact:true}).click();
  await expect(theirs.getByRole('alert')).toHaveText('Someone changed this meanwhile. Check it below, then save yours again.');
  await expect(theirs.getByRole('textbox',{name:'Description'})).toHaveValue('Only the 2025 group.');
  expect(task(id).body).toBe('Tell the old students about the new group, with the price.');
  // The description as it is now is drawn under their field, and their next Done is made over it and lands (#1743).
  await expect(theirs.locator('[data-now="description"]')).toHaveText('Tell the old students about the new group, with the price.');
  await theirs.getByRole('button',{name:'Done',exact:true}).click();
  await expect.poll(()=>task(id).body).toBe('Only the 2025 group.');
  await expect(theirs.locator('.de')).toHaveText('Only the 2025 group.');
  // The same for the title: both open it, Omar saves first, the Manager's Save is refused once with their words kept and
  // the title as it is now under the field, and their next Save lands.
  await theirs.getByRole('button',{name:'Launch email to old students'}).click();
  await theirs.getByRole('textbox',{name:'Task title'}).fill('Launch email: 2025 group');
  await sheet.getByRole('button',{name:'Launch email to old students'}).click();
  await sheet.getByRole('textbox',{name:'Task title'}).fill('Launch email with the price');
  await sheet.getByRole('textbox',{name:'Task title'}).press('Enter');
  await expect.poll(()=>task(id).title).toBe('Launch email with the price');
  await theirs.getByRole('button',{name:'Save',exact:true}).click();
  await expect(theirs.getByRole('alert')).toHaveText('Someone changed this meanwhile. Check it below, then save yours again.');
  await expect(theirs.getByRole('textbox',{name:'Task title'})).toHaveValue('Launch email: 2025 group');
  await expect(theirs.locator('[data-now="title"]')).toHaveText('Launch email with the price');
  expect(task(id).title).toBe('Launch email with the price');
  await theirs.getByRole('button',{name:'Save',exact:true}).click();
  await expect.poll(()=>task(id).title).toBe('Launch email: 2025 group');
  await expect(theirs.getByRole('heading',{level:2})).toHaveText('Launch email: 2025 group');
 } finally { await context.close(); }
});

test('a drop into a column the Engine\'s workflow allows moves the Task on the Engine, with Undo; the keyboard and the Task\'s status do the same',async({page})=>{
 const id=put({title:'Reel: a day at the academy',status:'ready'});
 await signIn(page,'omar@example.com',board);
 await expect(inColumn(page,'ready',id)).toBeVisible();
 await carry(page,id,'done');
 await expect(toast(page)).toContainText('Moved to “Done”');
 await expect(inColumn(page,'done',id)).toBeVisible();
 expect(task(id).status).toBe('done');
 await toast(page).getByRole('button',{name:'Undo'}).click();
 await expect(toast(page)).toContainText('Back in “Ready”');
 await expect(inColumn(page,'ready',id)).toBeVisible();
 expect(task(id).status).toBe('ready');
 await carry(page,id,'triage');
 await expect(inColumn(page,'triage',id)).toBeVisible();
 expect(task(id).status).toBe('triage');
 // Shift and the arrow toward the reading end is the next column the workflow takes the Task into; it keeps the keyboard.
 await cardOn(page,id).locator('a').focus();
 await page.keyboard.press('Shift+ArrowRight');
 await expect(inColumn(page,'todo',id)).toBeVisible();
 await expect(inColumn(page,'todo',id).locator('a')).toBeFocused();
 // Scheduled is no drop target, so the arrow passes it: the next column the workflow takes the Task into is Ready.
 await page.keyboard.press('Shift+ArrowRight');
 await expect(inColumn(page,'ready',id)).toBeVisible();
 expect(task(id).status).toBe('ready');
 // The Task window's status: a menu of the Engine's columns, Running (In progress) not offered, saying why, and the
 // columns no board offers as a drop still reached from here.
 await cardOn(page,id).locator('a').click();
 const sheet=windowOf(page);
 await sheet.getByRole('button',{name:'Status: Ready'}).click();
 const menu=sheet.getByRole('menu',{name:'Status'});
 await expect(menu.getByRole('menuitemradio',{name:/^Running/})).toHaveAttribute('aria-disabled','true');
 await menu.getByRole('menuitemradio',{name:'Scheduled'}).click();
 await expect(sheet.getByRole('button',{name:'Status: Scheduled'})).toBeVisible();
 expect(task(id).status).toBe('scheduled');
 await sheet.getByRole('button',{name:'Status: Scheduled'}).click();
 await expect(menu.getByRole('menuitemradio',{name:/^Done/})).toHaveAttribute('aria-disabled','true');
 await menu.getByRole('menuitemradio',{name:'Ready'}).click();
 await expect(sheet.getByRole('button',{name:'Status: Ready'})).toBeVisible();
 expect(task(id).status).toBe('ready');
 await page.screenshot({path:'test-results/screenshots/card-status-1280.png'});
});

// The board's live read draws a moved Task in its new column before the move's own answer is back, and a second press then
// was lost without a word (#4979).
test('a second Shift and arrow pressed before the first move is answered is made once the answer is in, and another Task\'s move does not wait for it',async({page})=>{
 const id=put({title:'Second press of the arrow',status:'triage'}), other=put({title:'A Task beside it',status:'triage'});
 await signIn(page,'omar@example.com',board);
 await expect(inColumn(page,'triage',id)).toBeVisible();
 let answer=()=>{}; const held=new Promise<void>(let_go=>{ answer=let_go; }); let first=true; const asked:string[]=[];
 await page.route('**/api/board/card/edit*',async route=>{
  const {card,change}=route.request().postDataJSON() as {card:string,change:{column:string}}; asked.push(`${card===id?'first':'other'} ${change.column}`);
  if(card!==id||!first) return route.continue();
  first=false; const response=await route.fetch(); await held; await route.fulfill({response});
 });
 await cardOn(page,id).locator('a').focus();
 await page.keyboard.press('Shift+ArrowRight');
 // Drawn in Todo by the live read, its move still unanswered: the keyboard is on it there, for the next press.
 await expect(inColumn(page,'todo',id).locator('a')).toBeFocused();
 await page.keyboard.press('Shift+ArrowRight');
 // Another Task is moved meanwhile.
 await cardOn(page,other).locator('a').focus();
 await page.keyboard.press('Shift+ArrowRight');
 await expect(inColumn(page,'todo',other)).toBeVisible();
 expect(asked).toEqual(['first todo','other todo']);
 answer();
 await expect(inColumn(page,'ready',id)).toBeVisible();
 await expect.poll(()=>task(id).status).toBe('ready');
 expect(asked).toEqual(['first todo','other todo','first ready']);
});

test('a press of Shift and an arrow before the Task is drawn in its new column steps on from where it is going, and one after a refused move is let go',async({page})=>{
 const id=put({title:'Two quick presses',status:'triage'});
 await signIn(page,'omar@example.com',board);
 await expect(inColumn(page,'triage',id)).toBeVisible();
 let answer=()=>{}; let refuse=false; const asked:string[]=[];
 // The first move of each pair waits before it reaches the Engine, so the Task is still drawn where it was.
 await page.route('**/api/board/card/edit*',async route=>{
  asked.push((route.request().postDataJSON() as {change:{column:string}}).change.column);
  if(asked.length%2===0) return route.continue();
  await new Promise<void>(release=>{ answer=release; });
  await (refuse?route.fulfill({status:409,json:{error:'cardMoveRefused'}}):route.continue());
 });
 const press=async(...keys:string[])=>{ const before=asked.length; await cardOn(page,id).locator('a').focus(); for(const key of keys) await page.keyboard.press(key); await expect.poll(()=>asked.length).toBe(before+1); answer(); };
 // Right and Right: two columns on.
 await press('Shift+ArrowRight','Shift+ArrowRight');
 await expect(inColumn(page,'ready',id)).toBeVisible();
 await expect.poll(()=>asked).toEqual(['todo','ready']);
 await expect(inColumn(page,'ready',id).locator('a')).toBeFocused();
 // The board draws the Task there once the Engine has it, before the move itself is answered: two presses made until then are
 // kept as one, which is where the Task is. What the board says of the move is the answer.
 await expect(toast(page)).toContainText('Moved to “Ready”');
 // Left and Right: back where it was, not a column past it.
 await press('Shift+ArrowLeft','Shift+ArrowRight');
 await expect.poll(()=>asked).toEqual(['todo','ready','todo','ready']);
 await expect(inColumn(page,'ready',id)).toBeVisible();
 await expect.poll(()=>task(id).status).toBe('ready');
 await expect(toast(page)).toContainText('Moved to “Ready”');
 // The first is refused: the board says so, and the press after it moves nothing.
 refuse=true; await press('Shift+ArrowLeft','Shift+ArrowLeft');
 await expect(toast(page)).toHaveText('The Engine refused that move, so the task stayed where it is.');
 await expect(inColumn(page,'ready',id).locator('a')).toBeFocused();
 expect([asked.length,task(id).status]).toEqual([5,'ready']);
});

test('a drop the Engine does not take leaves the Task where it was and says why in one line',async({page})=>{
 const first=put({title:'Course page',status:'todo'});
 const then=put({title:'Email after the course page',status:'todo'});
 kanban().link(first,then);
 await signIn(page,'omar@example.com',board);
 await expect(inColumn(page,'todo',then)).toBeVisible();
 // Running is the work's own: carried over it, the column is refused and says why; dropped there, nothing moves.
 const patches=()=>fake.settings.managementRequests.filter(request=>request.method==='PATCH'&&String(request.path).endsWith(then)).length;
 const before=patches();
 await carry(page,then,'running');
 await expect(toast(page)).toHaveText('The Engine moves a task to “Running” on its own.');
 await expect(inColumn(page,'todo',then)).toBeVisible();
 // Done is no column the workflow takes a Todo Task into, either.
 await carry(page,then,'done');
 await expect(toast(page)).toHaveText('The Engine refused that move, so the task stayed where it is.');
 await expect(inColumn(page,'todo',then)).toBeVisible();
 expect(patches()).toBe(before);
 // From Ready the Engine takes Scheduled and Review, but its workflow offers them no drag target: the board refuses the
 // drop, says to move it from the Task window, and sends nothing.
 const parkable=put({title:'Park the launch for next week',status:'ready'});
 const parkablePatches=()=>fake.settings.managementRequests.filter(request=>request.method==='PATCH'&&String(request.path).endsWith(parkable)).length;
 await expect(inColumn(page,'ready',parkable)).toBeVisible();
 await carry(page,parkable,'scheduled');
 await expect(toast(page)).toHaveText('The board can’t move a task into “Scheduled”. Use the task window.');
 await expect(inColumn(page,'ready',parkable)).toBeVisible();
 await carry(page,parkable,'review');
 await expect(toast(page)).toHaveText('The board can’t move a task into “Review”. Use the task window.');
 await expect(inColumn(page,'ready',parkable)).toBeVisible();
 expect(parkablePatches()).toBe(0);
 // The Engine refuses Ready for a Task that waits for an open one: it stays in Todo.
 await carry(page,then,'ready');
 await expect(toast(page)).toHaveText('It waits for another task that isn’t done yet.');
 await expect(inColumn(page,'todo',then)).toBeVisible();
 expect(task(then).status).toBe('todo');
});

test('a Card set to wait for another stays out of the dispatcher\'s reach until the first is done, then starts',async({page})=>{
 const first=put({title:'Landing page for the diploma',status:'ready'});
 const then=put({title:'Ads for the diploma',status:'ready',assignee:adsProfile});
 await signIn(page,'omar@example.com',`${board}?card=${then}`);
 const sheet=windowOf(page);
 const details=sheet.getByRole('complementary',{name:'Task details'});
 await details.getByRole('button',{name:'Wait for another task'}).click();
 await sheet.getByRole('menu',{name:'Wait for another task'}).getByRole('menuitem',{name:/^Landing page for the diploma/}).click();
 await expect(details.getByRole('link',{name:'Landing page for the diploma · Ready'})).toBeVisible();
 await expect(sheet.locator('.cw-status').getByRole('img',{name:'Waiting for another task'})).toBeVisible();
 expect(task(then).status).toBe('todo');
 // The dispatcher's own tick passes it by.
 kanban().dispatch();
 expect(task(then).status).toBe('todo');
 await sheet.getByRole('button',{name:'Close the task',exact:true}).click();
 await expect(sheet).toHaveCount(0);
 // The first is done by a person's drop: the Engine frees the second, gtmworks asks for a tick, and Ads starts on it.
 const ticks=kanban().ticks;
 await carry(page,first,'done');
 await expect(inColumn(page,'done',first)).toBeVisible();
 expect(task(first).status).toBe('done');
 await expect(inColumn(page,'running',then)).toBeVisible();
 expect(task(then).status).toBe('running');
 expect(kanban().ticks).toBe(ticks+1);
 // A Card no longer waiting for another is ready again.
 const other=put({title:'Follow-up post',status:'todo'});
 const last=put({title:'Thank-you post',status:'todo'});
 kanban().link(other,last);
 await page.goto(`${board}?card=${last}`);
 await details.getByRole('button',{name:'Stop waiting for Follow-up post'}).click();
 await expect(details.getByRole('link',{name:/^Follow-up post/})).toHaveCount(0);
 expect(task(last).status).toBe('ready');
});

// Restored from agent-visibility.spec.ts, which #834 cut with the old board's Agent chips: the Assignee filter.
test('the board\'s Assignee filter offers a Member the Agents they see only, and a Viewer filters by them too',async({page,browser})=>{
 const adsCard=put({title:'Ads runs the launch',status:'todo',assignee:adsProfile});
 put({title:'Seo drafts the blog',status:'todo',assignee:seoProfile});
 await signIn(page,'omar@example.com',board);
 await page.getByRole('button',{name:'Assignee',exact:true}).click();
 const offered=page.getByRole('menu',{name:'Assignee'}).getByRole('menuitemradio');
 await expect(offered).toContainText(['Everyone','No one','Ads','Seo']);
 await page.keyboard.press('Escape');
 await expect(page.getByRole('button',{name:'Assignee',exact:true})).toBeFocused();
 const context=await browser.newContext(); const member=await context.newPage();
 try {
  await signIn(member,'viewer@example.com',board);
  await member.getByRole('button',{name:'Assignee',exact:true}).click();
  const theirs=member.getByRole('menu',{name:'Assignee'}).getByRole('menuitemradio');
  await expect(theirs.filter({hasText:'Seo'})).toHaveCount(0);
  await theirs.filter({hasText:'Ads'}).click();
  await expect(member.getByRole('button',{name:'Assignee: Ads'})).toBeFocused();
  const shown=member.locator('#board-cols .kcard');
  await expect(shown.first()).toBeVisible();
  for(const one of await shown.all()) await expect(one).toHaveAccessibleName(/Assignee: Ads/);
  await expect(cardOn(member,adsCard)).toBeVisible();
  await member.getByRole('button',{name:'Assignee: Ads'}).click();
  await member.getByRole('menu',{name:'Assignee'}).getByRole('menuitemradio',{name:'No one'}).click();
  await expect(cardOn(member,adsCard)).toHaveCount(0);
 } finally { await context.close(); }
});

// #1776: the menu took the account menu's `bottom` with its own `top` and was squeezed to a 9-pixel strip, its choices
// clipped inside it. At a wide and a phone width it shows every choice, each filters the board, and the account menu
// still opens upwards. The shared rule no longer carries that place (#1995), so the menu keeps only its own `top`.
test('the board\'s Assignee filter opens a menu that shows every choice, at 1440 and 390 wide, and each one filters the board',async({page})=>{
 const adsCard=put({title:'Ads plans the spring sale',status:'todo',assignee:adsProfile});
 const seoCard=put({title:'Seo writes the guide',status:'todo',assignee:seoProfile});
 const nobodys=put({title:'Nobody has the newsletter yet',status:'todo'});
 await signIn(page,'omar@example.com',board);
 // The menu's choices are made from the Tasks the board read draws: open it only once a Task is there.
 await expect(cardOn(page,adsCard)).toBeVisible();
 const ours=[adsCard,seoCard,nobodys];
 const picks:[string,string[]][]=[['No one',[nobodys]],['Ads',[adsCard]],['Seo',[seoCard]],['Everyone',ours]];
 // On a phone the Assignee choices are the first group of the board's one Filter menu (#1780), which shares the
 // Assignee menu's `.bf-menu` and so its place; it holds more than the Assignee choices, so it may stop at its max-height.
 for(const [width,button,name] of [[1440,'#bf-who','Assignee'],[390,'#bf-all','Filter']] as const) {
  await page.setViewportSize({width,height:900});
  await page.goto(board);
  await expect(cardOn(page,adsCard)).toBeVisible();
  for(const [choice,shownCards] of picks) {
   await page.locator(button).click();
   const menu=page.getByRole('menu',{name});
   await expect(menu).toBeVisible();
   const {client,scroll,most}=await menu.evaluate(element=>({client:element.clientHeight,scroll:element.scrollHeight,most:parseFloat(getComputedStyle(element).maxHeight)}));
   expect(client,`the menu at ${width} is ${client}px high`).toBeGreaterThan(100);
   expect(Math.abs(client-Math.min(scroll,most)),`the menu at ${width} is ${client}px high of ${scroll}px, max ${most}px`).toBeLessThanOrEqual(2);
   const item=menu.getByRole('menuitemradio',{name:choice,exact:true});
   await item.scrollIntoViewIfNeeded();
   // The choice's middle is the choice itself, not something drawn over it or clipped away.
   expect(await item.evaluate(element=>{ const box=element.getBoundingClientRect();
    return element.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)); })).toBe(true);
   await item.click();
   for(const card of ours) await expect(cardOn(page,card)).toHaveCount(shownCards.includes(card)?1:0);
  }
 }
});

test('a Viewer is offered none of these changes and is refused each on the server, with nothing asked of the Engine',async({page})=>{
 const id=put({title:'Webinar invite',status:'todo',assignee:adsProfile,body:'- [ ] Write it'});
 const other=put({title:'Webinar page',status:'todo'});
 await signIn(page,'viewer@example.com',`${board}?card=${id}`);
 const sheet=windowOf(page);
 await expect(sheet.locator('.de').getByRole('checkbox',{name:'Write it'})).toHaveAttribute('aria-disabled','true');
 await expect(sheet.getByRole('button',{name:/^Status/})).toHaveCount(0);
 await expect(sheet.getByRole('button',{name:'Webinar invite'})).toHaveCount(0);
 await expect(sheet.getByRole('button',{name:'Edit the description'})).toHaveCount(0);
 await expect(sheet.getByRole('button',{name:'Wait for another task'})).toHaveCount(0);
 await expect(sheet.locator('input, textarea')).toHaveCount(0);
 const asked=fake.settings.managementRequests.length;
 for(const change of [{title:'Mine',was:'Webinar invite'},{description:'x',was:'- [ ] Write it'},{tick:{index:0,text:'Write it',done:true}},{column:'done'},{waitFor:other}]) {
  const answer=await page.request.patch('/api/board/card/edit',{data:{company:pq,card:id,change}});
  expect(answer.status()).toBe(403);
 }
 // Nothing is changed on the Engine. The board's own reads go on meanwhile, one of them a POST: gtmworks's batch of
 // Engine reads (lib/engine/read-batch.mjs), which the plugin answers with read routes only, and which can land in this
 // window or not (#3684), so it is no change.
 expect(fake.settings.managementRequests.slice(asked).filter(request=>!isEngineRead(request))).toEqual([]);
 expect([task(id).title,task(id).body,task(id).status]).toEqual(['Webinar invite','- [ ] Write it','todo']);
 // A person of another Company finds no such board.
 const stranger=await page.request.patch('/api/board/card/edit',{data:{company:'10000000-0000-0000-0000-000000000003',card:id,change:{column:'done'}}});
 expect(stranger.status()).toBe(404);
});
