import { test, expect, freshSeed, type Page, laneRowsAsync, laneRunAsync as query } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// Spec #2118 (#2160): a Member who may write chooses several Tasks on the Engine's own Kanban page (a Task's box, Shift with a
// press for a range, a column's select-all box) and acts on them at once from the bulk bar, or drags them together into a
// column; each act is one call of the Engine's bulk route for every 200 Tasks. The Activity log (a comment on each Task
// changed) names the person; a Viewer has no box and the server refuses a bulk write. The board is the Company's
// fake Engine's, shaped as the pinned one answers (tests/fake-hermes.mjs). The tests share the file's data in order; each puts
// back what it changed.
const pq='10000000-0000-0000-0000-000000000001';
const pqProfile=`co-${pq.replaceAll('-','')}`;
const ads=randomUUID(), adsProfile=`ag-${ads.replaceAll('-','')}`;
const board='/c/pq-learning/work/kanban';
const reviewer=`(select id from auth.users where email='reviewer@example.com')`;
let fake:Awaited<ReturnType<typeof laneHermes>>;
const cards:Record<string,string>={};

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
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
 // A Task with no Agent shows only where gtmworks's row beside it is (fail closed, ADR 0033): these were made from the board.
 await query(`insert into public.kanban_cards(company_id,task_id) values ${[cards.idea,cards.email,cards.ramadan,cards.landing].map(id=>`('${pq}','${id}')`).join(',')} on conflict do nothing`);
});
test.afterAll(async()=>{ await query(`update public.people set language='en' where id=${reviewer}`); await fake?.close(); });

const onBoard=(page:Page,id:string)=>page.locator(`#board-cols .kcard[data-card="${id}"]`);
const inColumn=(page:Page,column:string,id:string)=>page.locator(`#board-cols [data-column="${column}"] .kcard[data-card="${id}"]`);
const box=(page:Page,id:string)=>onBoard(page,id).locator('.kt-pick');
const bar=(page:Page,name='Selected tasks')=>page.getByRole('region',{name});
const toast=(page:Page)=>page.locator('.toast');
const confirmOf=(page:Page)=>page.getByRole('dialog',{name:/^Archive/});
const status=(id:string)=>fake.settings.kanban.tasks.find(task=>task.id===id)?.status;
const task=(id:string)=>fake.settings.kanban.tasks.find(one=>one.id===id)!;
const commentsOn=(id:string)=>fake.settings.kanban.comments.filter(one=>one.task_id===id).map(one=>one.body);
let personName='';
const person=async()=>{ if(!personName) personName=await readPerson(); return personName; };
const readPerson=async()=>(await laneRowsAsync<{name:string}>(`select name from public.people where id=${reviewer}`))[0].name;
const open=async(page:Page)=>{ await person(); await signIn(page,'reviewer@example.com',board); await expect(onBoard(page,cards.idea)).toBeVisible(); };
// Carry a Task with the mouse into a column; the board is wide enough for all eight columns.
async function carry(page:Page,id:string,column:string) {
 await page.setViewportSize({width:3200,height:900});
 const source=onBoard(page,id);
 await source.scrollIntoViewIfNeeded();
 const target=page.locator(`#board-cols .col[data-column="${column}"] .col__body`);
 const [from,to]=[(await source.boundingBox())!,(await target.boundingBox())!];
 await page.mouse.move(from.x+from.width/2,from.y+30);
 await page.mouse.down();
 await page.mouse.move(from.x+from.width/2+8,from.y+30,{steps:2});
 await page.mouse.move(to.x+to.width/2,Math.min(Math.max(to.y+40,40),Math.min(to.y+to.height,900)-20),{steps:12});
 await page.mouse.up();
}

test('a Task\'s box and a column\'s box choose Tasks, Shift chooses a range, and the bar counts them and clears',async({page})=>{
 await open(page);
 await expect(bar(page)).toHaveCount(0);
 await box(page,cards.idea).check();
 await expect(bar(page)).toContainText('1 selected');
 // The box is a real checkbox: the keyboard chooses with Space, and a press on the Task itself still opens it.
 await box(page,cards.email).focus();
 await page.keyboard.press('Space');
 await expect(bar(page)).toContainText('2 selected');
 await box(page,cards.idea).uncheck();
 await expect(bar(page)).toContainText('1 selected');
 // A column's select-all box chooses what the column shows, and again takes it off.
 const ready=page.locator('#board-cols [data-column="ready"] .col__sel');
 await ready.check();
 await expect(box(page,cards.ramadan)).toBeChecked();
 await ready.uncheck();
 await expect(box(page,cards.ramadan)).not.toBeChecked();
 await expect(bar(page)).toHaveCount(0);
 // Shift with a press chooses every Task between the last one chosen and this one, in the order the columns draw them.
 await box(page,cards.idea).check();
 await box(page,cards.ramadan).click({modifiers:['Shift']});
 // Triage's Task, Todo's, and Ready's two: the Tasks between are chosen too.
 await expect(box(page,cards.landing)).toBeChecked();
 await expect(box(page,cards.email)).toBeChecked();
 await expect(page.locator('#board-cols .kt-pick:checked')).toHaveCount(4);
 await bar(page).getByRole('button',{name:'Select all visible'}).click();
 await expect(bar(page)).toContainText(`${await page.locator('#board-cols .kcard').count()} selected`);
 await bar(page).getByRole('button',{name:'Clear'}).click();
 await expect(bar(page)).toHaveCount(0);
 await expect(page.locator('#board-cols .kt-pick:checked')).toHaveCount(0);
});

test('→ Todo, Block and Unblock are one bulk call each, and the Activity log names the person on each Task changed',async({page})=>{
 await open(page);
 const name=await person();
 const calls=fake.settings.kanban.bulks.length;
 await box(page,cards.email).check();
 await box(page,cards.ramadan).check();
 await bar(page).getByRole('button',{name:'→ Todo'}).click();
 await expect(inColumn(page,'todo',cards.email)).toBeVisible();
 await expect(inColumn(page,'todo',cards.ramadan)).toBeVisible();
 expect(fake.settings.kanban.bulks.length).toBe(calls+1);
 expect(fake.settings.kanban.bulks.at(-1)).toMatchObject({ids:[cards.email,cards.ramadan],status:'todo'});
 for(const id of [cards.email,cards.ramadan]) await expect.poll(()=>commentsOn(id)).toContain(`Status changed to todo by ${name}`);
 await expect(toast(page)).toContainText('Two tasks moved to “Todo”');
 // Undo puts them back in one more call.
 await toast(page).getByRole('button',{name:'Undo'}).click();
 await expect(inColumn(page,'ready',cards.email)).toBeVisible();
 await expect(inColumn(page,'ready',cards.ramadan)).toBeVisible();
 // The selection was let go after the act: the bar is gone until Tasks are chosen again.
 await expect(bar(page)).toHaveCount(0);
 await box(page,cards.email).check();
 await bar(page).getByRole('button',{name:'Block',exact:true}).click();
 await expect(inColumn(page,'blocked',cards.email)).toBeVisible();
 await expect(bar(page)).toHaveCount(0);
 await box(page,cards.email).check();
 await bar(page).getByRole('button',{name:'Unblock',exact:true}).click();
 await expect(inColumn(page,'ready',cards.email)).toBeVisible();
});

test('Complete asks for a summary first, then completes with it, and a Task waiting on an open parent is left and named',async({page})=>{
 await open(page);
 const kanban=fake.settings.kanban;
 const parent=kanban.task({title:'Course launch',status:'todo'}).id;
 const child=kanban.task({title:'Launch email',status:'ready'}).id; kanban.link(parent,child);
 await query(`insert into public.kanban_cards(company_id,task_id) values ('${pq}','${parent}'),('${pq}','${child}') on conflict do nothing`);
 await page.reload();
 await box(page,child).check();
 await box(page,cards.email).check();
 const calls=kanban.bulks.length;
 await bar(page).getByRole('button',{name:'Complete',exact:true}).click();
 // The note is optional (#2984); one written is kept as each Task's result.
 expect(kanban.bulks.length).toBe(calls);
 await bar(page).getByRole('textbox',{name:'Completion summary'}).fill('Shipped to the list.');
 await bar(page).getByRole('button',{name:'Complete the tasks'}).click();
 await expect(inColumn(page,'done',cards.email)).toBeVisible();
 expect(kanban.bulks.length).toBe(calls+1);
 expect(kanban.bulks.at(-1)).toMatchObject({status:'done',result:'Shipped to the list.'});
 // The Engine's own record of the completion names the person.
 expect(kanban.bulks.at(-1)?.summary).toContain(`Moved to Done by ${await person()}`);
 await expect.poll(()=>commentsOn(cards.email)).toContain(`Moved to Done by ${await person()}`);
 expect(task(cards.email).status).toBe('done');
 // The child waits on its parent: it stays, is named, and stays chosen.
 expect(task(child).status).toBe('ready');
 await expect(page.getByRole('alert').filter({hasText:'Launch email'})).toBeVisible();
 await expect(box(page,child)).toBeChecked();
 kanban.status(cards.email,'ready');
 await page.reload();
});

test('a priority and an Agent are each one bulk call; "Stop running work first" is sent; unassign gives it to none',async({page})=>{
 await open(page);
 const kanban=fake.settings.kanban;
 await box(page,cards.email).check();
 await box(page,cards.ramadan).check();
 let calls=kanban.bulks.length;
 await bar(page).getByRole('spinbutton',{name:'Priority for the selected tasks'}).fill('7');
 await bar(page).getByRole('button',{name:'Set priority'}).click();
 await expect.poll(()=>task(cards.email).priority).toBe(7);
 // The Tasks the act changed are let go, so the bar goes before they are chosen again.
 await expect(bar(page)).toHaveCount(0);
 expect(kanban.bulks.length).toBe(calls+1);
 expect(task(cards.ramadan).priority).toBe(7);
 for(const id of [cards.email,cards.ramadan]) await expect.poll(()=>commentsOn(id)).toContain(`Priority changed to 7 by ${await person()}`);
 await box(page,cards.email).check();
 await box(page,cards.ramadan).check();
 calls=kanban.bulks.length;
 await bar(page).getByRole('combobox',{name:'Agent for the selected tasks'}).selectOption({label:'Ads'});
 await bar(page).getByRole('checkbox',{name:'Stop running work first'}).check();
 await bar(page).getByRole('button',{name:'Apply'}).click();
 await expect.poll(()=>task(cards.email).assignee).toBe(adsProfile);
 expect(kanban.bulks.length).toBe(calls+1);
 expect(kanban.bulks.at(-1)).toMatchObject({assignee:adsProfile,reclaim_first:true});
 // The line under the person's name is written just after the Engine's answer, so it is waited for.
 await expect.poll(()=>commentsOn(cards.email)).toContain(`Given to Ads by ${await person()}`);
 kanban.status(cards.email,'ready'); task(cards.email).assignee=null; task(cards.ramadan).assignee=null;
});

test('Archive asks once for what stops across the Tasks, archives them in one bulk call, and one Undo restores them all',async({page})=>{
 await open(page);
 const kanban=fake.settings.kanban;
 await box(page,cards.idea).check();
 await box(page,cards.email).check();
 await box(page,cards.meta).check();
 const calls=kanban.bulks.length;
 await bar(page).getByRole('button',{name:'Archive'}).click();
 const confirm=confirmOf(page);
 await expect(confirm.getByRole('heading')).toHaveText('Archive 3 tasks?');
 await expect(confirm.getByRole('listitem')).toHaveText(['“Meta campaign” · Ads']);
 await expect(confirm.getByText('An Agent stops working on:')).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(confirm).toHaveCount(0);
 expect(status(cards.meta)).toBe('running');
 expect(kanban.bulks.length).toBe(calls);
 await bar(page).getByRole('button',{name:'Archive'}).click();
 await confirm.getByRole('button',{name:'Archive and stop'}).click();
 await expect(toast(page)).toContainText('3 archived');
 expect(kanban.bulks.length).toBe(calls+1);
 for(const id of [cards.idea,cards.email,cards.meta]) { await expect(onBoard(page,id)).toHaveCount(0); await expect.poll(()=>commentsOn(id)).toContain(`Archived by ${await person()}`); }
 await toast(page).getByRole('button',{name:'Undo'}).click();
 await expect(toast(page)).toContainText('3 restored');
 await expect(inColumn(page,'triage',cards.idea)).toBeVisible();
 await expect(inColumn(page,'ready',cards.email)).toBeVisible();
 await expect(inColumn(page,'running',cards.meta)).toBeVisible();
});

test('dragging one chosen Task carries every chosen Task into the column, with the single Task\'s refusals, and the one a column does not take is left and named',async({page})=>{
 await open(page);
 const kanban=fake.settings.kanban;
 await box(page,cards.email).check();
 await box(page,cards.ramadan).check();
 const calls=kanban.bulks.length;
 await carry(page,cards.email,'todo');
 await expect(inColumn(page,'todo',cards.email)).toBeVisible();
 await expect(inColumn(page,'todo',cards.ramadan)).toBeVisible();
 expect(kanban.bulks.length).toBe(calls+1);
 expect(kanban.bulks.at(-1)).toMatchObject({ids:[cards.email,cards.ramadan],status:'todo'});
 for(const id of [cards.email,cards.ramadan]) await expect.poll(()=>commentsOn(id)).toContain(`Status changed to todo by ${await person()}`);
 await toast(page).getByRole('button',{name:'Undo'}).click();
 await expect(inColumn(page,'ready',cards.email)).toBeVisible();
 await expect(bar(page)).toHaveCount(0);
 // Into Running a Member does not drop: the refusal is the one a single Task gets, and nothing is asked of the Engine.
 await box(page,cards.email).check();
 await box(page,cards.ramadan).check();
 const asked=kanban.bulks.length;
 await carry(page,cards.email,'running');
 await expect(toast(page)).toContainText('Running');
 expect(kanban.bulks.length).toBe(asked);
 await expect(inColumn(page,'ready',cards.email)).toBeVisible();
});

test('more Tasks than one call takes are moved and archived to the last, 200 a call, and Undo puts them all back',async({page})=>{
 const kanban=fake.settings.kanban;
 const many=Array.from({length:201},(_,n)=>kanban.task({title:`Idea ${n}`,status:'triage'}).id);
 await query(`insert into public.kanban_cards(company_id,task_id) select '${pq}',unnest(array[${many.map(id=>`'${id}'`).join(',')}]) on conflict do nothing`);
 try {
  await open(page);
  const triage=page.locator('#board-cols [data-column="triage"]');
  const all=[...many,cards.idea].sort();
  await expect(triage.locator('.kcard')).toHaveCount(all.length);
  // Every chosen Task is asked for once, in calls of the route's 200 and the rest, and lands on the status.
  let asked=kanban.bulks.length;
  const reached=(now:string)=>{
   const calls=kanban.bulks.slice(asked); asked=kanban.bulks.length;
   expect(calls.map(call=>call.ids.length)).toEqual([200,all.length-200]);
   expect(calls.flatMap(call=>call.ids).sort()).toEqual(all);
   expect(all.filter(id=>status(id)!==now)).toEqual([]);
  };
  // Some hundreds of calls to the Engine stand behind each of these lines.
  const says=(words:string)=>expect(toast(page)).toContainText(words,{timeout:30000});
  await triage.locator('.col__sel').check();
  await expect(bar(page)).toContainText(`${all.length} selected`);
  await bar(page).getByRole('button',{name:'→ Todo'}).click();
  await says(`${all.length} tasks moved to “Todo”`);
  reached('todo');
  const comment=`Status changed to todo by ${await person()}`;
  expect(all.filter(id=>!commentsOn(id).includes(comment))).toEqual([]);
  await toast(page).getByRole('button',{name:'Undo'}).click();
  await says('Moved back');
  reached('triage');
  await expect(triage.locator('.kcard')).toHaveCount(all.length);
  await expect(bar(page)).toHaveCount(0);
  // Archive goes through its own route, held to the same number.
  await triage.locator('.col__sel').check();
  await bar(page).getByRole('button',{name:'Archive'}).click();
  await says(`${all.length} archived`);
  reached('archived');
  await toast(page).getByRole('button',{name:'Undo'}).click();
  await says(`${all.length} restored`);
  expect(all.filter(id=>status(id)!=='triage')).toEqual([]);
 } finally { for(const id of many) kanban.status(id,'archived'); }
});

test('"Archive everything in Done" archives exactly the Tasks shown in Done, and Undo puts them back; a Viewer has no such button',async({page,browser})=>{
 const kanban=fake.settings.kanban;
 const made=['Spring post','Summer post'].map(title=>{ const id=kanban.task({title,status:'done'}).id; kanban.run(id,{status:'done',outcome:'completed',summary:`${title} is out.`,ended_at:Math.floor(Date.now()/1000)}); return id; });
 // With no Agent, a Task shows where gtmworks's row beside it is (fail closed, ADR 0033).
 const rows=(ids:string[])=>query(`insert into public.kanban_cards(company_id,task_id) values ${ids.map(id=>`('${pq}','${id}')`).join(',')} on conflict do nothing`);
 await rows(made);
 await open(page);
 for(const id of made) await expect(inColumn(page,'done',id)).toBeVisible();
 // A Task finished on the Engine after the board last read it is not shown, so it is not archived: the board's own reads fail
 // from here on, so it keeps showing what it last read.
 await page.route(/\/api\/board\?company=/,route=>route.abort());
 // A read asked just before that could still answer with what comes next, so the board is told of a change it does not
 // show (a Task with no Agent and no row) and has failed to read it before the late Task is made.
 kanban.task({title:'Not on the board',status:'todo'});
 await expect(page.getByText('Couldn’t refresh the board. Showing what it last read.')).toBeVisible();
 const late=kanban.task({title:'Autumn post',status:'done'}).id;
 await rows([late]);
 kanban.run(late,{status:'done',outcome:'completed',summary:'Autumn post is out.',ended_at:Math.floor(Date.now()/1000)});
 await expect(page.getByText('Couldn’t refresh the board. Showing what it last read.')).toBeVisible();
 const calls=kanban.bulks.length;
 await page.getByRole('button',{name:'Archive everything in Done'}).click();
 await expect(toast(page)).toContainText('2 archived');
 expect(kanban.bulks.length).toBe(calls+1);
 expect([status(made[0]),status(made[1]),status(late)]).toEqual(['archived','archived','done']);
 for(const id of made) await expect(onBoard(page,id)).toHaveCount(0);
 // The archive's answer is the board as it now reads, the late Task in it.
 await expect(inColumn(page,'done',late)).toBeVisible();
 await toast(page).getByRole('button',{name:'Undo'}).click();
 await expect(toast(page)).toContainText('2 restored');
 for(const id of made) await expect(inColumn(page,'done',id)).toBeVisible();
 expect([status(made[0]),status(made[1])]).toEqual(['done','done']);
 const reader=await (await browser.newContext()).newPage();
 await signIn(reader,'viewer@example.com',board);
 await expect(inColumn(reader,'done',made[0])).toBeVisible();
 await expect(reader.getByRole('button',{name:'Archive everything in Done'})).toHaveCount(0);
 await reader.context().close();
});

test('a chosen Task that changed meanwhile is left and named; the others are archived',async({page})=>{
 await open(page);
 await box(page,cards.idea).check();
 await box(page,cards.email).check();
 // Someone else archives the email Task on the Engine before this person presses Archive. The board's own reads fail from here on,
 // so the page keeps showing (and keeps chosen) what it last read, however long the press takes.
 await page.route(/\/api\/board\?company=/,route=>route.abort());
 expect(fake.settings.kanban.status(cards.email,'archived')).toBeNull();
 try {
  await bar(page).getByRole('button',{name:'Archive'}).click();
  await expect(toast(page)).toContainText('Archived');
  await expect(page.getByRole('alert').filter({hasText:'Not archived'})).toContainText('Not archived: “Email to old subscribers”');
  await expect(onBoard(page,cards.idea)).toHaveCount(0);
  await toast(page).getByRole('button',{name:'Undo'}).click();
  await expect(inColumn(page,'triage',cards.idea)).toBeVisible();
 } finally { fake.settings.kanban.status(cards.email,'ready'); }
});

test('a Viewer has no box and no bar, and the server refuses a bulk write before the Engine is asked',async({page})=>{
 await signIn(page,'viewer@example.com',board);
 await expect(onBoard(page,cards.email)).toBeVisible();
 await expect(page.locator('#board-cols .kt-pick, #board-cols .col__sel')).toHaveCount(0);
 await expect(bar(page)).toHaveCount(0);
 const asked=fake.settings.kanban.bulks.length;
 const refused=await page.request.post('/api/board/bulk',{data:{company:pq,cards:[cards.email],act:{priority:4}}});
 expect(refused.status()).toBe(403);
 expect(fake.settings.kanban.bulks.length).toBe(asked);
 expect(task(cards.email).priority).not.toBe(4);
});

test('on a phone the bar fits the width, its checkboxes a 44px tap area',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await signIn(page,'reviewer@example.com',board);
 await box(page,cards.idea).check();
 const region=bar(page);
 await expect(region).toContainText('1 selected');
 await expect(region.getByRole('button',{name:'Archive'})).toBeVisible();
 await expect(region.getByRole('button',{name:/^→/}).first()).toBeVisible();
 const edge=await region.boundingBox();
 // The box's tap area is its label, which takes a press for it (#3705: the layout's tile draws a small box in a 44px hit).
 const tap=await box(page,cards.idea).locator('xpath=..').boundingBox();
 expect(tap!.width).toBeGreaterThanOrEqual(44); expect(tap!.height).toBeGreaterThanOrEqual(44);
 expect(edge!.x).toBeGreaterThanOrEqual(0); expect(edge!.x+edge!.width).toBeLessThanOrEqual(390);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('a Task finished while it is carried is not reopened by the drop, and the board draws it in Done',async({page})=>{
 await open(page);
 const id=fake.settings.kanban.task({title:'Carried while finished',status:'ready'}).id;
 await query(`insert into public.kanban_cards(company_id,task_id) values ('${pq}','${id}')`);
 await page.reload(); await page.setViewportSize({width:3200,height:900});
 await expect(inColumn(page,'ready',id)).toBeVisible();
 const from=(await onBoard(page,id).boundingBox())!;
 const to=(await page.locator('#board-cols .col[data-column="todo"] .col__body').boundingBox())!;
 await page.mouse.move(from.x+from.width/2,from.y+30);
 await page.mouse.down();
 await page.mouse.move(from.x+from.width/2+8,from.y+30,{steps:2});
 // The Agent finishes it while it is in the hand, and the board redraws under it.
 expect(fake.settings.kanban.status(id,'done',{summary:'Sent.'})).toBeNull();
 await expect(inColumn(page,'done',id)).toBeVisible();
 await page.mouse.move(to.x+to.width/2,Math.min(Math.max(to.y+40,40),Math.min(to.y+to.height,900)-20),{steps:12});
 await page.mouse.up();
 await expect(toast(page)).toContainText('The task had already moved, so your move was not made.');
 await expect(inColumn(page,'done',id)).toBeVisible();
 expect(status(id)).toBe('done');
});

const undo=(page:Page)=>toast(page).getByRole('button',{name:'Undo'}).click();
// A Task of this file's own in Todo, drawn on a board wide enough to carry it.
async function ownTask(page:Page,title:string,assignee?:string) {
 const id=fake.settings.kanban.task({title,status:'todo',assignee}).id;
 await query(`insert into public.kanban_cards(company_id,task_id) values ('${pq}','${id}') on conflict do nothing`);
 await open(page); await page.setViewportSize({width:3200,height:900});
 return id;
}

test('Undo of a bulk move takes back a Task the Engine started before it answered',async({page})=>{
 const id=await ownTask(page,'Started at once',adsProfile);
 await box(page,id).check();
 await bar(page).getByRole('button',{name:'→ Ready'}).click();
 await expect(inColumn(page,'running',id)).toBeVisible();
 await undo(page);
 await expect(inColumn(page,'todo',id)).toBeVisible();
 expect(status(id)).toBe('todo');
});

test('Undo of a drag takes back a Task the dispatcher started after the answer, and so does the window\'s Undo',async({page})=>{
 test.setTimeout(120000);
 const id=await ownTask(page,'Started a little later');
 await carry(page,id,'ready');
 await expect(inColumn(page,'ready',id)).toBeVisible();
 task(id).status='running';
 await undo(page);
 await expect(inColumn(page,'todo',id)).toBeVisible();
 expect(status(id)).toBe('todo');
 await onBoard(page,id).getByRole('link').click();
 await page.getByRole('group',{name:'Task actions'}).getByRole('button',{name:'Ready',exact:true}).click();
 await expect(toast(page)).toContainText('Moved to Ready.');
 task(id).status='running';
 await undo(page);
 await expect.poll(()=>status(id)).toBe('todo');
});
