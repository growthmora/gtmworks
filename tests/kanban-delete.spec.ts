import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// Spec #2118 (#2161): an Administrator or a Manager deletes a Task for good on the Engine's own Kanban page: by carrying it onto the
// Trash zone, from the Task window's More menu, or from the bulk bar, each after one confirmation that says its comments, files and Runs
// go with it and that it cannot be undone. Confirming is the Engine's delete (DELETE /tasks/{id}), the Activity log keeps the delete under the
// person's name with the Task's title, and gtmworks's row beside the Task goes with it. A Contributor and a Viewer have no Trash and no
// Delete, and the server refuses a delete from them whatever the browser sends. The board is the Company's fake Engine's, shaped as the pinned
// one answers (tests/fake-hermes.mjs). The tests share the file's data in order.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const rows=(sql:string):Record<string,unknown>[]=>{ const out=JSON.parse(query(sql)); return out.rows??out; };
const rs='10000000-0000-0000-0000-000000000001';
const rsProfile=`co-${rs.replaceAll('-','')}`;
const ads=randomUUID(), adsProfile=`ag-${ads.replaceAll('-','')}`;
const board='/c/rs-learning/work/kanban';
const manager=`(select id from auth.users where email='manager@example.com')`;
let fake:Awaited<ReturnType<typeof laneHermes>>;
const cards:Record<string,string>={};

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 // This file's Tasks are deleted through gtmworks's delete route; the run's teardown otherwise fails on any delete (tests/engine-routes.mjs).
 fake.settings.taskDeletesAllowed=true;
 query(`do $$ begin
   insert into public.agent_profiles(agent_id,company_id) values ('${ads}','${rs}');
   insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${ads}','${rs}','Ads',false,'${adsProfile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${rs}','${rsProfile}',true)
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
   insert into public.member_agent_access(company_id,person_id,agent_id) select m.company_id,m.person_id,a.id from public.members m join public.hermes_agents a on a.company_id=m.company_id
    where m.company_id='${rs}' and m.removed_at is null and m.role<>'owner' on conflict do nothing;
  end $$;`);
 const kanban=fake.settings.kanban;
 cards.trashed=kanban.task({title:'Old webinar plan',status:'ready',assignee:adsProfile}).id;
 cards.windowed=kanban.task({title:'Outdated landing page',status:'todo',assignee:adsProfile}).id;
 cards.first=kanban.task({title:'Draft reel script',status:'ready',assignee:adsProfile}).id;
 cards.second=kanban.task({title:'Draft email series',status:'ready',assignee:adsProfile}).id;
 cards.kept=kanban.task({title:'Meta campaign',status:'ready',assignee:adsProfile}).id;
 cards.loose=kanban.task({title:'Idea with no Agent',status:'triage'}).id;
 kanban.comment(cards.trashed,'Omar Abdo','Cut this one');
 kanban.run(cards.trashed,{profile:adsProfile});
 // A Task with no Agent shows only where gtmworks's row beside it is (fail closed, ADR 0033), made from the board by the person.
 query(`insert into public.kanban_cards(company_id,task_id,made_by) values ('${rs}','${cards.loose}',${manager}) on conflict do nothing`);
});
test.afterAll(async()=>{ query(`update public.people set language='en' where id=${manager}`); await fake?.close(); });

const onBoard=(page:Page,id:string)=>page.locator(`#board-cols .kcard[data-card="${id}"]`);
const box=(page:Page,id:string)=>onBoard(page,id).locator('.kt-pick');
const bar=(page:Page,name='Selected tasks')=>page.getByRole('region',{name});
const toast=(page:Page)=>page.locator('.toast');
const trash=(page:Page,name='Trash')=>page.locator('#board-trash').filter({hasText:name});
const confirmOf=(page:Page,name:RegExp)=>page.getByRole('dialog',{name});
const held=(id:string)=>fake.settings.kanban.tasks.some(task=>task.id===id);
const deleteCalls=()=>fake.settings.managementRequests.filter(request=>request.method==='DELETE'&&/\/kanban\/tasks\//.test(String(request.path))).map(request=>String(request.path).split('?')[0].split('/').at(-1));
const logged=()=>rows(`select actor_name,details->>'task' as task,details->>'title' as title,details->>'board' as board from public.company_log where action='task_deleted' and company_id='${rs}' order by created_at`);
const madeRows=(id:string)=>rows(`select 1 from public.kanban_cards where company_id='${rs}' and task_id='${id}'`).length;
const open=async(page:Page,email='manager@example.com')=>{ await signIn(page,email,board); await expect(onBoard(page,cards.kept)).toBeVisible(); };
// Carry a Task with the mouse onto the Trash zone; the board is wide enough for all eight columns.
async function carryToTrash(page:Page,id:string) {
 await page.setViewportSize({width:3200,height:900});
 const source=onBoard(page,id);
 await source.scrollIntoViewIfNeeded();
 const [from,to]=[(await source.boundingBox())!,(await trash(page).boundingBox())!];
 await page.mouse.move(from.x+from.width/2,from.y+30);
 await page.mouse.down();
 await page.mouse.move(from.x+from.width/2+8,from.y+30,{steps:2});
 await page.mouse.move(to.x+to.width/2,to.y+to.height/2,{steps:12});
 await expect(trash(page,'Drop to delete')).toBeVisible();
 await page.mouse.up();
}

test('a Task carried onto the Trash zone asks once, names what goes, and is deleted for good only when confirmed',async({page})=>{
 await open(page);
 await expect(trash(page)).toBeVisible();
 await carryToTrash(page,cards.trashed);
 const dialog=confirmOf(page,/^Delete this task for good\?/);
 await expect(dialog).toBeVisible();
 await expect(dialog).toContainText('Old webinar plan');
 await expect(dialog).toContainText('Its comments, files and runs go with it. This can’t be undone.');
 // Cancel has the keyboard, and asks nothing of the Engine: the Task stays where it was.
 await expect(dialog.getByRole('button',{name:'Cancel'})).toBeFocused();
 await dialog.getByRole('button',{name:'Cancel'}).click();
 await expect(dialog).toHaveCount(0);
 await expect(onBoard(page,cards.trashed)).toBeVisible();
 expect(deleteCalls()).toEqual([]);
 expect(held(cards.trashed)).toBe(true);
 await carryToTrash(page,cards.trashed);
 await dialog.getByRole('button',{name:'Delete for good'}).click();
 await expect(onBoard(page,cards.trashed)).toHaveCount(0);
 await expect(toast(page)).toContainText('Task deleted');
 // The Engine's own delete, once; the Task and everything on it are gone there.
 expect(deleteCalls()).toEqual([cards.trashed]);
 expect(held(cards.trashed)).toBe(false);
 expect(fake.settings.kanban.comments.some(row=>row.task_id===cards.trashed)).toBe(false);
 expect(fake.settings.kanban.runs.some(row=>row.task_id===cards.trashed)).toBe(false);
 // The Activity log keeps who did it and the Task's title as it was.
 await expect.poll(()=>logged().map(row=>[row.task,row.title,row.board])).toEqual([[cards.trashed,'Old webinar plan','default']]);
 expect(logged()[0].actor_name).toBe(rows(`select name from public.people where id=${manager}`)[0].name);
 await page.reload();
 await expect(onBoard(page,cards.kept)).toBeVisible();
 await expect(onBoard(page,cards.trashed)).toHaveCount(0);
});

test('the Task window\'s More menu deletes the Task after one confirmation, and the window closes; gtmworks\'s row beside the Task goes with it',async({page})=>{
 await open(page);
 expect(madeRows(cards.loose)).toBe(1);
 await page.goto(`${board}?card=${cards.loose}`);
 const window=page.getByRole('dialog',{name:'Idea with no Agent'});
 await expect(window).toBeVisible();
 await window.getByRole('button',{name:'More'}).click();
 // The keyboard walks the menu: the first item has the focus, ArrowDown reaches Delete and ArrowUp goes back round to it.
 await expect(window.getByRole('menuitem',{name:'Archive the task'})).toBeFocused();
 await page.keyboard.press('ArrowDown');
 await expect(window.getByRole('menuitem',{name:'Delete the task'})).toBeFocused();
 await page.keyboard.press('ArrowUp');
 await expect(window.getByRole('menuitem',{name:'Archive the task'})).toBeFocused();
 await window.getByRole('menuitem',{name:'Delete the task'}).click();
 const dialog=confirmOf(page,/^Delete this task for good\?/);
 await expect(dialog).toContainText('Idea with no Agent');
 await dialog.getByRole('button',{name:'Delete for good'}).click();
 await expect(window).toHaveCount(0);
 await expect(page).toHaveURL(/\/work\/kanban$/);
 await expect(onBoard(page,cards.loose)).toHaveCount(0);
 expect(deleteCalls()).toEqual([cards.trashed,cards.loose]);
 expect(held(cards.loose)).toBe(false);
 // The row that said who made it is forgotten with the Task, not at the worker's slow check, and the delete is in the log.
 await expect.poll(()=>madeRows(cards.loose)).toBe(0);
 await expect.poll(()=>logged().map(row=>row.title)).toEqual(['Old webinar plan','Idea with no Agent']);
});

test('the bulk bar\'s Delete names every chosen Task, deletes each on the Engine and logs each, and one that is gone meanwhile is left and named',async({page})=>{
 await open(page);
 await box(page,cards.first).check();
 await box(page,cards.second).check();
 await expect(bar(page)).toContainText('2 selected');
 // A Task someone else deleted on the Engine since the board was read is not on the board the server reads: it is left and named.
 const goneMeanwhile=fake.settings.kanban.task({title:'Gone already',status:'ready',assignee:adsProfile}).id;
 await page.getByRole('button',{name:'Refresh'}).click();
 await expect(onBoard(page,goneMeanwhile)).toBeVisible();
 await box(page,goneMeanwhile).check();
 await bar(page).getByRole('button',{name:'Delete',exact:true}).click();
 const dialog=confirmOf(page,/^Delete these 3 tasks for good\?/);
 await expect(dialog).toContainText('Draft reel script');
 await expect(dialog).toContainText('Draft email series');
 await expect(dialog).toContainText('Their comments, files and runs go with them. This can’t be undone.');
 // Gone while the confirmation is open: the page cannot drop it from the choice first, so the dialog above names all three.
 fake.settings.kanban.delete(goneMeanwhile);
 await dialog.getByRole('button',{name:'Delete for good'}).click();
 await expect(onBoard(page,cards.first)).toHaveCount(0);
 await expect(onBoard(page,cards.second)).toHaveCount(0);
 await expect(toast(page)).toContainText('Two tasks deleted');
 await expect(page.getByRole('alert').filter({hasText:'Gone already'})).toContainText('Not deleted, as they are gone or not on your board');
 // The Task gone from the Engine is not on the board the server reads, so it is left without a call; the other two are one call each.
 expect(deleteCalls().slice(-2)).toEqual([cards.first,cards.second]);
 expect(deleteCalls().length).toBe(4);
 expect(held(cards.first)||held(cards.second)).toBe(false);
 expect(held(cards.kept)).toBe(true);
 await expect.poll(()=>logged().map(row=>row.title).slice(-2)).toEqual(['Draft reel script','Draft email series']);
 // A Task left stays out of the log.
 expect(logged().length).toBe(4);
 // The Tasks deleted are let go of the choice, and the one left is on no board any more, so the bar is gone.
 await expect(bar(page)).toHaveCount(0);
});

test('a Contributor and a Viewer have no Trash and no Delete, and the server refuses a delete from them before the Engine is asked',async({browser})=>{
 for(const email of ['reviewer@example.com','viewer@example.com']) {
  const context=await browser.newContext(); const page=await context.newPage();
  await signIn(page,email,board);
  await expect(onBoard(page,cards.kept)).toBeVisible();
  // The Trash is drawn by the page's own code: the board is wired before its absence is read.
  await expect(onBoard(page,cards.kept)).toBeWired();
  await expect(page.locator('#board-trash')).toHaveCount(0);
  if(email.startsWith('reviewer')) {
   // A Contributor still chooses and acts on Tasks, with no Delete among the acts.
   await box(page,cards.kept).check();
   await expect(bar(page).getByRole('button',{name:'Archive'})).toBeVisible();
   await expect(bar(page).getByRole('button',{name:'Delete',exact:true})).toHaveCount(0);
   await page.goto(`${board}?card=${cards.kept}`);
   const window=page.getByRole('dialog',{name:'Meta campaign'});
   await expect(window).toBeVisible();
   await window.getByRole('button',{name:'More'}).click();
   await expect(window.getByRole('menuitem',{name:'Archive the task'})).toBeVisible();
   await expect(window.getByRole('menuitem',{name:'Delete the task'})).toHaveCount(0);
  }
  const asked=deleteCalls().length; const logs=logged().length;
  const refused=await page.request.delete('/api/board/delete',{data:{company:rs,cards:[cards.kept]}});
  expect(refused.status()).toBe(403);
  expect(deleteCalls().length).toBe(asked);
  expect(held(cards.kept)).toBe(true);
  expect(logged().length).toBe(logs);
  await context.close();
 }
});

test('in Egyptian Arabic the Trash zone and the confirmation read right to left in the Egyptian words, and on a phone the bulk bar fits the width',async({page})=>{
 query(`update public.people set language='ar' where id=${manager}`);
 await open(page,'manager@example.com');
 await expect(page.locator('html')).toHaveAttribute('dir','rtl');
 await expect(trash(page,'سلة المهملات')).toBeVisible();
 await page.setViewportSize({width:390,height:844});
 await box(page,cards.kept).check();
 const region=bar(page,'المهام المختارة');
 await expect(region.getByRole('button',{name:'امسح',exact:true})).toBeVisible();
 const edge=await region.boundingBox();
 expect(edge!.x).toBeGreaterThanOrEqual(0); expect(edge!.x+edge!.width).toBeLessThanOrEqual(390);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
 await region.getByRole('button',{name:'امسح',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:/^تمسح المهمة دي نهائياً؟/});
 await expect(dialog).toBeVisible();
 await expect(dialog).toContainText('تعليقاتها وملفاتها وتشغيلاتها هتروح معاها. مفيش رجوع بعد كده.');
 await expect(dialog.getByRole('button',{name:'امسح نهائياً'})).toBeVisible();
 await dialog.getByRole('button',{name:'إلغاء'}).click();
 expect(held(cards.kept)).toBe(true);
 query(`update public.people set language='en' where id=${manager}`);
});
