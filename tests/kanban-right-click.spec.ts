import { test, expect, freshSeed, laneRowsAsync, type Locator, type Page, laneRunAsync as query } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneTaskWindowHermes } from './lane-task-window-hermes';
import { signIn } from './sign-in';

// #2535 (spec #2531, ADR 0053): on the Kanban board a right-click on a Task opens, at the pointer, its own acts that the
// person may do, or the bulk bar's acts when the Task is one of the chosen ones. Shift+F10 and the menu key open it on
// a focused Task. It is a second door to acts the window and the bar already have: each act does what it does there (the same
// Engine call, the same line on the Activity log), Delete is an Administrator's or a Manager's alone and asks as it does there,
// a Viewer keeps the browser's menu, and a finger's long press stays the drag's. The board is the Company's fake Engine's,
// shaped as the pinned one answers (tests/fake-hermes.mjs). The tests share the file's data in order; each puts back what it changed.
const pq='10000000-0000-0000-0000-000000000001';
const pqProfile=`co-${pq.replaceAll('-','')}`;
const ads=randomUUID(), adsProfile=`ag-${ads.replaceAll('-','')}`;
const board='/c/pq-learning/work/kanban';
const contributor=`(select id from auth.users where email='reviewer@example.com')`;
let fake:Awaited<ReturnType<typeof laneTaskWindowHermes>>;
const cards:Record<string,string>={};

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 // The Task window's fake Engine, whose plugin routes answer Specify (as tests/kanban-task-recovery.spec.ts has it).
 fake=await laneTaskWindowHermes();
 // The Task a Manager deletes for good goes through gtmworks's delete route (tests/engine-routes.mjs).
 fake.settings.taskDeletesAllowed=true;
 await query(`do $$ begin
   insert into public.agent_profiles(agent_id,company_id) values ('${ads}','${pq}');
   insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${ads}','${pq}','Ads',false,'${adsProfile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${pq}','${pqProfile}',true)
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
   insert into public.member_agent_access(company_id,person_id,agent_id) select m.company_id,m.person_id,a.id from public.members m join public.hermes_agents a on a.company_id=m.company_id
    where m.company_id='${pq}' and m.removed_at is null and m.role<>'owner' on conflict do nothing;
  end $$;`);
 const kanban=fake.settings.kanban;
 cards.idea=kanban.task({title:'Reel: a day in an accountant\'s life',status:'triage'}).id;
 cards.email=kanban.task({title:'Email to old subscribers',status:'ready'}).id;
 cards.ramadan=kanban.task({title:'Ideas for Ramadan',status:'ready'}).id;
 cards.landing=kanban.task({title:'Landing page copy',status:'todo'}).id;
 cards.meta=kanban.task({title:'Meta campaign',status:'running',assignee:adsProfile}).id;
 kanban.run(cards.meta,{profile:adsProfile});
 cards.numbers=kanban.task({title:'Google Ads numbers',status:'blocked',assignee:adsProfile}).id;
 cards.doomed=kanban.task({title:'Old webinar plan',status:'todo'}).id;
 // A Task with no Agent shows only where gtmworks's row beside it is (fail closed, ADR 0033): these were made from the board.
 await query(`insert into public.kanban_cards(company_id,task_id) values ${[cards.idea,cards.email,cards.ramadan,cards.landing,cards.doomed].map(id=>`('${pq}','${id}')`).join(',')} on conflict do nothing`);
});
test.afterAll(async()=>{ await query(`update public.people set language='en' where id=${contributor}`); await fake?.close(); });

const onBoard=(page:Page,id:string)=>page.locator(`#board-cols .kcard[data-card="${id}"]`);
const inColumn=(page:Page,column:string,id:string)=>page.locator(`#board-cols [data-column="${column}"] .kcard[data-card="${id}"]`);
const box=(page:Page,id:string)=>onBoard(page,id).locator('.kt-pick');
const bar=(page:Page,name='Selected tasks')=>page.getByRole('region',{name});
const toast=(page:Page)=>page.locator('.toast');
const menuOf=(page:Page)=>page.getByRole('menu');
const task=(id:string)=>fake.settings.kanban.tasks.find(one=>one.id===id)!;
const commentsOn=(id:string)=>fake.settings.kanban.comments.filter(one=>one.task_id===id).map(one=>one.body);
const person=async(email:string)=>(await laneRowsAsync<{name:string}>(`select name from public.people where id=(select id from auth.users where email='${email}')`))[0].name;
const open=async(page:Page,email='reviewer@example.com',at=board)=>{ await signIn(page,email,at); await expect(onBoard(page,cards.email)).toBeVisible(); };
// The label and whether it is off, of each item of a menu.
const itemsOf=(menu:Locator)=>menu.locator('[role^="menuitem"]').evaluateAll(list=>list.map(one=>({name:(one.textContent??'').trim().replace(/\s+/g,' '),off:one.getAttribute('aria-disabled')==='true'})));
const rightClick=async(page:Page,id:string,options:{position?:{x:number,y:number},modifiers?:('Shift')[]}={})=>onBoard(page,id).click({button:'right',...options});

// The menu of one Task (#4908): Open and Select, the Engine's triage acts, every move its workflow lets a person make from
// that column (`GET /workflow`, `manual`: hermes_cli/kanban_workflow.py) and no other, then the acts of its window's menu.
const own={first:['Open','Select'],last:['Archive','Copy the id','Hand to an Agent']};
const moves={ready:['→ Triage','→ Todo','→ Scheduled','Block','→ Review','Complete'],triage:['→ Todo','→ Ready'],
 running:['→ Triage','→ Todo','→ Scheduled','→ Ready','Block','→ Review','Complete'],blocked:['→ Triage','→ Todo','→ Scheduled','Unblock','Complete']};

test('a right-click on a Task opens, at the pointer, its own acts and the moves the Engine\'s workflow allows from its column',async({page})=>{
 test.setTimeout(120000);
 await open(page);
 for(const [what,id,column] of [['a Task in Ready',cards.email,'ready'],['a Task in Triage',cards.idea,'triage'],['a running Task',cards.meta,'running'],['a blocked Task',cards.numbers,'blocked']] as const) {
  await expect(inColumn(page,column,id),what).toBeVisible();
  await onBoard(page,id).scrollIntoViewIfNeeded();
  // A board scrolled sideways draws the start gutter (app/kanban-look.css .board-edge.is-start, #3877) and its columns
  // move over to leave it room, so the Task can move while the board scrolls to it: the pointer goes where the Task is
  // at the right-click, and its box is read there, once the menu is open and the board is still.
  await rightClick(page,id,{position:{x:30,y:20}});
  const menu=menuOf(page); await expect(menu,what).toBeVisible();
  const at=(await onBoard(page,id).boundingBox())!;
  expect(await itemsOf(menu),what).toEqual([...own.first,...column==='triage'?['Specify','Decompose']:[],...moves[column],...own.last].map(name=>({name,off:false})));
  // It opens at the pointer, inside the window, named for the Task, with the keyboard on its first item.
  const place=(await menu.boundingBox())!; const view=page.viewportSize()!;
  expect(Math.abs(place.x-(at.x+30)),what).toBeLessThan(3);
  expect(place.y>=0&&place.y+place.height<=view.height&&place.x+place.width<=view.width,what).toBe(true);
  await expect(menu).toHaveAttribute('aria-label',/^Task actions: /);
  await expect(menu.locator('[role^="menuitem"]').first()).toBeFocused();
  // Escape gives the keyboard back to the Task, and the page is as it was.
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  // The part of the Task that held the keyboard has it again (the box or the title).
  await expect(onBoard(page,id).locator(':focus')).toHaveCount(1);
 }
 // Open opens the Task's window, and Select ticks its box.
 await rightClick(page,cards.email);
 await menuOf(page).getByRole('menuitem',{name:'Open',exact:true}).click();
 await expect(page.getByRole('dialog',{name:/Email to old subscribers/})).toBeVisible();
 await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
 await rightClick(page,cards.email);
 await menuOf(page).getByRole('menuitem',{name:'Select',exact:true}).click();
 await expect(box(page,cards.email)).toBeChecked();
 // Escape clears the choice, only once an open menu has taken its own.
 await rightClick(page,cards.landing); await page.keyboard.press('Escape');
 await expect(menuOf(page)).toHaveCount(0); await expect(box(page,cards.email)).toBeChecked();
 await page.keyboard.press('Escape'); await expect(box(page,cards.email)).not.toBeChecked();
 // A Contributor has no Delete, on the menu as in the window.
 await rightClick(page,cards.email);
 await expect(menuOf(page).getByRole('menuitem',{name:/^Delete/})).toHaveCount(0);
 // A second right-click moves the menu: only one is open.
 await rightClick(page,cards.numbers);
 await expect(menuOf(page)).toHaveCount(1);
 await expect(menuOf(page)).toHaveAttribute('aria-label',/Google Ads numbers/);
 await page.keyboard.press('Escape');
});

test('an act chosen from the menu does what it does from the Task window, with the same line on the Activity log',async({page})=>{
 test.setTimeout(120000);
 await open(page);
 const kanban=fake.settings.kanban; const name=await person('reviewer@example.com');
 // Block: the Engine's own move, the person's name on the Task, and told with Undo, as the window's acts are (#3705):
 // Undo puts it back where it was, with the person's name again.
 await rightClick(page,cards.email);
 await menuOf(page).getByRole('menuitem',{name:'Block',exact:true}).click();
 await expect(inColumn(page,'blocked',cards.email)).toBeVisible();
 expect(task(cards.email).status).toBe('blocked');
 await expect.poll(()=>commentsOn(cards.email)).toContain(`Status changed to blocked by ${name}`);
 await expect(toast(page)).toContainText('Moved to “Blocked”');
 await toast(page).getByRole('button',{name:'Undo'}).click();
 await expect(inColumn(page,'ready',cards.email)).toBeVisible();
 expect(task(cards.email).status).toBe('ready');
 await expect.poll(()=>commentsOn(cards.email)).toContain(`Status changed to ready by ${name}`);
 await rightClick(page,cards.email);
 await menuOf(page).getByRole('menuitem',{name:'Block',exact:true}).click();
 await expect(inColumn(page,'blocked',cards.email)).toBeVisible();
 await rightClick(page,cards.email);
 await menuOf(page).getByRole('menuitem',{name:'Unblock',exact:true}).click();
 await expect(inColumn(page,'ready',cards.email)).toBeVisible();
 expect(task(cards.email).status).toBe('ready');
 // A move the Engine does not take from here is not offered: a Task in Ready has nothing to unblock.
 await rightClick(page,cards.email);
 await expect(menuOf(page).getByRole('menuitem',{name:'Unblock',exact:true})).toHaveCount(0);
 await page.keyboard.press('Escape');
 // Complete asks for an optional note, which the Engine keeps as the Task's result, as in the window (#2984).
 await rightClick(page,cards.email);
 await menuOf(page).getByRole('menuitem',{name:'Complete',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Complete'});
 await expect(dialog).toBeVisible();
 await dialog.getByRole('textbox',{name:'Completion summary'}).fill('Sent to 1,200 people.');
 await dialog.getByRole('button',{name:'Complete the task'}).click();
 await expect(inColumn(page,'done',cards.email)).toBeVisible();
 expect([task(cards.email).status,task(cards.email).result]).toEqual(['done','Sent to 1,200 people.']);
 // The Engine's own record of the completion names the person, as the window's does.
 expect(JSON.stringify(fake.settings.managementRequests.filter(request=>String(request.path).includes(cards.email)).map(request=>request.body))).toContain(`Moved to Done by ${name}`);
 kanban.status(cards.email,'ready'); await page.reload(); await expect(inColumn(page,'ready',cards.email)).toBeVisible();
 // Cancel keeps it where it was.
 await rightClick(page,cards.email);
 await menuOf(page).getByRole('menuitem',{name:'Complete',exact:true}).click();
 await page.getByRole('dialog',{name:'Complete'}).getByRole('button',{name:'Cancel'}).click();
 await expect(page.getByRole('dialog')).toHaveCount(0);
 expect(task(cards.email).status).toBe('ready');
 // A completion the Engine refuses keeps the dialog and what was typed, as the window does, so it can be sent again.
 await rightClick(page,cards.email);
 await menuOf(page).getByRole('menuitem',{name:'Complete',exact:true}).click();
 const again=page.getByRole('dialog',{name:'Complete'});
 await again.getByRole('textbox',{name:'Completion summary'}).fill('Sent to 800 people.');
 kanban.status(cards.email,'todo'); await expect(inColumn(page,'todo',cards.email)).toBeVisible();
 await again.getByRole('button',{name:'Complete the task'}).click();
 await expect(toast(page)).toContainText('The Engine refused that move');
 await expect(again).toBeVisible();
 await expect(again.getByRole('textbox',{name:'Completion summary'})).toHaveValue('Sent to 800 people.');
 kanban.status(cards.email,'ready'); await expect(inColumn(page,'ready',cards.email)).toBeVisible();
 await again.getByRole('button',{name:'Complete the task'}).click();
 await expect(inColumn(page,'done',cards.email)).toBeVisible();
 expect(task(cards.email).result).toBe('Sent to 800 people.');
 kanban.status(cards.email,'ready'); await page.reload(); await expect(inColumn(page,'ready',cards.email)).toBeVisible();
 // Archive is the Engine's own archive, told with Undo.
 await rightClick(page,cards.ramadan);
 await menuOf(page).getByRole('menuitem',{name:'Archive',exact:true}).click();
 await expect(onBoard(page,cards.ramadan)).toHaveCount(0);
 expect(task(cards.ramadan).status).toBe('archived');
 await toast(page).getByRole('button',{name:'Undo'}).click();
 await expect(inColumn(page,'ready',cards.ramadan)).toBeVisible();
 expect(task(cards.ramadan).status).toBe('ready');
 // Specify runs the Engine's model under the person's name, as the window's does.
 (kanban as typeof kanban&{aux:Record<string,{title?:string}>}).aux.specify={title:'Plan the reel'};
 await rightClick(page,cards.idea);
 await menuOf(page).getByRole('menuitem',{name:'Specify',exact:true}).click();
 await expect(toast(page)).toContainText('Specified. New title: Plan the reel');
 await expect(inColumn(page,'todo',cards.idea)).toBeVisible();
 expect([task(cards.idea).status,task(cards.idea).title]).toEqual(['todo','Plan the reel']);
 kanban.status(cards.idea,'triage'); task(cards.idea).title='Reel: a day in an accountant\'s life';
 await page.reload(); await expect(inColumn(page,'triage',cards.idea)).toBeVisible();
});

test('Delete is an Administrator\'s or a Manager\'s alone, marked dangerous, and asks as it does from the Task window',async({page,browser})=>{
 test.setTimeout(150000);
 // A Contributor and a Viewer are offered none; the Viewer has no menu at all (the next test).
 await open(page,'manager@example.com');
 await rightClick(page,cards.doomed);
 const menu=menuOf(page); await expect(menu).toBeVisible();
 const remove=menu.getByRole('menuitem',{name:'Delete the task'});
 await expect(remove).toBeVisible();
 await expect(remove).toHaveClass(/is-danger/);
 // It is the last item, set apart.
 expect((await itemsOf(menu)).at(-1)?.name).toBe('Delete the task');
 await remove.click();
 const confirm=page.getByRole('dialog',{name:/^Delete/});
 await expect(confirm).toBeVisible();
 await expect(confirm).toContainText('Old webinar plan');
 // Cancel deletes nothing.
 await confirm.getByRole('button',{name:'Cancel'}).click();
 await expect(page.getByRole('dialog')).toHaveCount(0);
 expect(fake.settings.kanban.tasks.some(one=>one.id===cards.doomed)).toBe(true);
 // The same dialog the window's own More menu opens.
 await page.goto(`${board}?card=${cards.doomed}`);
 await page.getByRole('button',{name:'More',exact:true}).click();
 await page.getByRole('menuitem',{name:'Delete the task'}).click();
 const fromWindow=await page.getByRole('dialog',{name:/^Delete/}).evaluate(element=>({title:element.querySelector('.modal__title')?.textContent,text:(element.querySelector('.modal__body')?.textContent??'').trim()}));
 await page.getByRole('dialog',{name:/^Delete/}).getByRole('button',{name:'Cancel'}).click();
 await page.goto(board); await expect(onBoard(page,cards.doomed)).toBeVisible();
 await rightClick(page,cards.doomed);
 await menuOf(page).getByRole('menuitem',{name:'Delete the task'}).click();
 const fromMenu=await page.getByRole('dialog',{name:/^Delete/}).evaluate(element=>({title:element.querySelector('.modal__title')?.textContent,text:(element.querySelector('.modal__body')?.textContent??'').trim()}));
 expect(fromMenu).toEqual(fromWindow);
 // Confirming is the Engine's delete, and the Activity log keeps it under the person's name.
 await page.getByRole('dialog',{name:/^Delete/}).getByRole('button').last().click();
 await expect(onBoard(page,cards.doomed)).toHaveCount(0);
 expect(fake.settings.kanban.tasks.some(one=>one.id===cards.doomed)).toBe(false);
 expect((await laneRowsAsync(`select details->>'task' as task from public.company_log where action='task_deleted' and company_id='${pq}'`)).map(row=>row.task)).toContain(cards.doomed);
 // A Contributor is not offered it.
 const other=await browser.newContext(); const contributorPage=await other.newPage();
 try {
  await open(contributorPage);
  await rightClick(contributorPage,cards.landing);
  await expect(menuOf(contributorPage)).toBeVisible();
  await expect(menuOf(contributorPage).getByRole('menuitem',{name:/^Delete/})).toHaveCount(0);
 } finally { await other.close(); }
});

// Whether the page took a right-click over: the browser's own menu stays where it did not.
const listen=(on:Page)=>on.evaluate(()=>{ (window as unknown as {prevented:boolean[]}).prevented=[]; document.addEventListener('contextmenu',event=>(window as unknown as {prevented:boolean[]}).prevented.push(event.defaultPrevented)); });
const answered=(on:Page)=>()=>on.evaluate(()=>(window as unknown as {prevented:boolean[]}).prevented.at(-1));

test('a Viewer gets the browser\'s menu on a Task, and a focused Task answers the menu key with nothing',async({page})=>{
 test.setTimeout(120000);
 await open(page,'viewer@example.com');
 await listen(page);
 await rightClick(page,cards.email);
 await expect.poll(answered(page)).toBe(false);
 await expect(menuOf(page)).toHaveCount(0);
 await onBoard(page,cards.email).locator('a.kcard__title').focus();
 await page.keyboard.press('Shift+F10');
 await expect(menuOf(page)).toHaveCount(0);
});

test('for a Member who may write the browser\'s menu stays with Shift held and on an empty spot, and the Task\'s box takes the Task\'s menu',async({page})=>{
 test.setTimeout(120000);
 await open(page);
 await listen(page);
 await rightClick(page,cards.email,{modifiers:['Shift']});
 await expect.poll(answered(page)).toBe(false);
 await expect(menuOf(page)).toHaveCount(0);
 // An empty spot of the page: the board's own margin, where no Task is.
 const margin=(await page.locator('#board-cols').boundingBox())!;
 await page.mouse.click(margin.x+2,margin.y+margin.height-6,{button:'right'});
 await expect.poll(answered(page)).toBe(false);
 await expect(menuOf(page)).toHaveCount(0);
 // The Task's own box is no text field: a right-click on it is the Task's menu.
 await box(page,cards.email).click({button:'right'});
 await expect(menuOf(page)).toBeVisible();
 await expect.poll(answered(page)).toBe(true);
 await page.keyboard.press('Escape');
});

test('on a Task that is chosen the menu holds the bulk bar\'s acts, on one that is not its own, and the choice stays',async({page})=>{
 test.setTimeout(150000);
 await open(page);
 const kanban=fake.settings.kanban; const name=await person('reviewer@example.com');
 await box(page,cards.email).check();
 await box(page,cards.ramadan).check();
 await expect(bar(page)).toContainText('2 selected');
 const barActs=await bar(page).locator('.bbar__row > .btn').evaluateAll(list=>list.filter(one=>!one.closest('.bbar__group')&&!/Clear/.test(one.textContent??'')).map(one=>(one.textContent??'').trim().replace(/\s+/g,' ')));
 expect(barActs).toEqual([...moves.ready,'Archive']);
 await rightClick(page,cards.email);
 const menu=menuOf(page); await expect(menu).toBeVisible();
 await expect(menu).toHaveAttribute('aria-label','Actions on the selected tasks (2)');
 const names=(await itemsOf(menu)).map(one=>one.name);
 expect(names.slice(0,7)).toEqual(barActs);
 expect(names.slice(7)).toEqual(['Set priority…','Give to an Agent…']);
 // On a Task that is not chosen: its own menu, and the choice is kept.
 await rightClick(page,cards.landing);
 await expect(menu).toHaveAttribute('aria-label',/^Task actions: Landing page copy/);
 await page.keyboard.press('Escape');
 await expect(bar(page)).toContainText('2 selected');
 await expect(box(page,cards.email)).toBeChecked();
 // The priority and the Agent are the bar's own fields: the menu takes the keyboard there.
 await rightClick(page,cards.ramadan);
 await menuOf(page).getByRole('menuitem',{name:'Set priority…'}).click();
 await expect(bar(page).getByRole('spinbutton',{name:'Priority for the selected tasks'})).toBeFocused();
 // An act is the bar's one bulk call for the whole choice, with the same line on each Task.
 const calls=kanban.bulks.length;
 await rightClick(page,cards.ramadan);
 await menuOf(page).getByRole('menuitem',{name:'→ Todo'}).click();
 await expect(inColumn(page,'todo',cards.email)).toBeVisible();
 await expect(inColumn(page,'todo',cards.ramadan)).toBeVisible();
 expect(kanban.bulks.length).toBe(calls+1);
 expect(kanban.bulks.at(-1)).toMatchObject({ids:[cards.email,cards.ramadan],status:'todo'});
 for(const id of [cards.email,cards.ramadan]) await expect.poll(()=>commentsOn(id)).toContain(`Status changed to todo by ${name}`);
 await expect(toast(page)).toContainText('Two tasks moved to “Todo”');
 await toast(page).getByRole('button',{name:'Undo'}).click();
 await expect(inColumn(page,'ready',cards.email)).toBeVisible();
 await expect(inColumn(page,'ready',cards.ramadan)).toBeVisible();
 // Complete from the menu asks once for the whole choice, as the bar does.
 await box(page,cards.email).check(); await box(page,cards.ramadan).check();
 await rightClick(page,cards.email);
 await menuOf(page).getByRole('menuitem',{name:'Complete',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Actions on the selected tasks (2)'});
 await dialog.getByRole('textbox',{name:'Completion summary'}).fill('Both sent.');
 await dialog.getByRole('button',{name:'Complete the tasks'}).click();
 await expect(inColumn(page,'done',cards.email)).toBeVisible();
 expect(kanban.bulks.at(-1)).toMatchObject({status:'done',result:'Both sent.'});
 for(const id of [cards.email,cards.ramadan]) { kanban.status(id,'ready'); }
 await page.reload(); await expect(inColumn(page,'ready',cards.email)).toBeVisible();
});

test('a Manager\'s menu on a chosen Task holds Delete, which asks once for the whole choice',async({page})=>{
 test.setTimeout(120000);
 await open(page,'manager@example.com');
 await box(page,cards.email).check();
 await box(page,cards.ramadan).check();
 await rightClick(page,cards.ramadan);
 const remove=menuOf(page).getByRole('menuitem',{name:'Delete',exact:true});
 await expect(remove).toHaveClass(/is-danger/);
 await remove.click();
 const confirm=page.getByRole('dialog',{name:/^Delete/});
 await expect(confirm).toContainText('Ideas for Ramadan');
 await expect(confirm).toContainText('Email to old subscribers');
 await confirm.getByRole('button',{name:'Cancel'}).click();
 expect(fake.settings.kanban.tasks.some(one=>one.id===cards.email)&&fake.settings.kanban.tasks.some(one=>one.id===cards.ramadan)).toBe(true);
 await expect(bar(page)).toContainText('2 selected');
});

test('Shift+F10 and the menu key open the menu on a focused Task, with the arrows, Home, End and Tab as in ⋯',async({page})=>{
 test.setTimeout(120000);
 await open(page);
 const link=onBoard(page,cards.numbers).locator('a.kcard__title');
 for(const key of ['Shift+F10','ContextMenu']) {
  await link.focus();
  await page.keyboard.press(key);
  const menu=menuOf(page); await expect(menu,key).toBeVisible();
  const items=menu.getByRole('menuitem');
  await expect(items.first()).toBeFocused();
  const count=await items.count();
  await page.keyboard.press('ArrowDown'); await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press('End'); await expect(items.nth(count-1)).toBeFocused();
  await page.keyboard.press('ArrowDown'); await expect(items.first()).toBeFocused();
  await page.keyboard.press('ArrowUp'); await expect(items.nth(count-1)).toBeFocused();
  await page.keyboard.press('Home'); await expect(items.first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(link).toBeFocused();
 }
 await link.focus(); await page.keyboard.press('Shift+F10');
 await expect(menuOf(page)).toBeVisible();
 await page.keyboard.press('Tab');
 await expect(menuOf(page)).toHaveCount(0);
 // The keyboard's menu is the same one: the Task's own acts, and an act chosen with Enter is done.
 await link.focus(); await page.keyboard.press('Shift+F10');
 await menuOf(page).getByRole('menuitem',{name:'Unblock',exact:true}).focus();
 await page.keyboard.press('Enter');
 // The Task has an Agent, so the Engine's dispatcher takes it on as it is unblocked: it leaves Blocked, wherever it lands.
 await expect(inColumn(page,'blocked',cards.numbers)).toHaveCount(0);
 expect(task(cards.numbers).status).not.toBe('blocked');
 fake.settings.kanban.status(cards.numbers,'blocked'); await page.reload(); await expect(inColumn(page,'blocked',cards.numbers)).toBeVisible();
});

test.describe('on a phone',()=>{
 test.use({hasTouch:true,viewport:{width:390,height:844},isMobile:true});
 // One protocol session holds a finger from its touch start to its end.
 const finger=async(page:Page)=>{
  const session=await page.context().newCDPSession(page);
  const send=(type:'touchStart'|'touchMove'|'touchEnd',x?:number,y?:number)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:x===undefined?[]:[{x,y:y!}]});
  return {down:(x:number,y:number)=>send('touchStart',x,y),move:(x:number,y:number)=>send('touchMove',x,y),up:()=>send('touchEnd')};
 };
 test('a long press on a Task opens no menu and drag and drop still carries it',async({page})=>{
  test.setTimeout(150000);
  await open(page);
  const hand=await finger(page);
  const source=onBoard(page,cards.landing); await source.scrollIntoViewIfNeeded();
  const target=page.locator('#board-cols [data-column="ready"] .col__body');
  const from=(await source.boundingBox())!;
  // The page's clock stands still and its timers are the test's to run, so the half second passes at once and by no machine's speed.
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now()+60000));
  // The finger rests on the Task past half a second: no menu, and the browser's own does not come over it.
  await hand.down(from.x+from.width/2,from.y+from.height/2);
  await page.clock.runFor(800);
  await expect(menuOf(page)).toHaveCount(0);
  // The same finger then carries the Task into Ready, as it did before the menu existed.
  await target.scrollIntoViewIfNeeded();
  const to=(await target.boundingBox())!;
  const steps=10;
  for(let step=1;step<=steps;step++) { await hand.move(from.x+from.width/2+(to.x+to.width/2-from.x-from.width/2)*step/steps,from.y+from.height/2+(to.y+40-from.y-from.height/2)*step/steps); await page.clock.runFor(16); }
  await hand.up();
  await expect.poll(()=>task(cards.landing).status).toBe('ready');
  await expect(menuOf(page)).toHaveCount(0);
  fake.settings.kanban.status(cards.landing,'todo');
 });
});

test('a move picked from a board that has moved on is not made, and the Task is drawn where it is',async({page})=>{
 await open(page);
 await expect(inColumn(page,'ready',cards.email)).toBeVisible();
 // Finished behind the page's back, as an Agent does while the board still draws it in Ready.
 task(cards.email).status='done';
 await rightClick(page,cards.email);
 await menuOf(page).getByRole('menuitem',{name:'→ Todo'}).click();
 await expect(toast(page)).toContainText('The task had already moved, so your move was not made.');
 await expect(inColumn(page,'done',cards.email)).toBeVisible();
 expect(task(cards.email).status).toBe('done');
 // The same from the bulk bar's acts: the finished one is named and left, the other moves.
 await box(page,cards.ramadan).check();
 await box(page,cards.landing).check();
 task(cards.ramadan).status='done';
 await bar(page).getByRole('button',{name:'→ Triage'}).click();
 await expect(page.locator('.bulk-left')).toContainText('Not moved, as they had already moved: “Ideas for Ramadan”.');
 expect([task(cards.ramadan).status,task(cards.landing).status]).toEqual(['done','triage']);
 task(cards.email).status='ready'; task(cards.ramadan).status='ready'; task(cards.landing).status='todo';
});
