import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// Spec #2118 (#2162): the Company's boards on the Kanban board. A Member switches between the Engine's boards from the
// board's own switcher; the choice lives in their browser alone and goes as `board` on every Kanban call, and the Engine
// never hears `/boards/{slug}/switch`. An Administrator or a Manager makes, renames, deletes, exports and imports a board
// from the switcher, and each act is in the Activity log under their name; a Contributor and a Viewer read the list and
// are refused by the server. Deleting asks once and says what goes. Every word is in both catalogues, and the Arabic
// screen reads right to left.
const rs='10000000-0000-0000-0000-000000000001';
const rsProfile=`co-${rs.replaceAll('-','')}`;
const omar='20000000-0000-0000-0000-000000000001';
const contributor='20000000-0000-0000-0000-000000000003';
const viewer='20000000-0000-0000-0000-000000000004';
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const rows=(sql:string)=>{ const out=JSON.parse(query(sql)); return (Array.isArray(out)?out:out.rows) as Record<string,unknown>[]; };
let fake:Awaited<ReturnType<typeof fakeHermes>>;
const boards=(page:Page)=>page.getByRole('dialog',{name:'Boards'});

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 query(`do $$ begin
   insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${rs}','${rsProfile}',true)
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  end $$;`);
 fake.settings.kanban.makeBoard({slug:'launch',name:'Launch'});
 fake.settings.kanban.task({title:'The default board task',status:'ready'});
 fake.settings.kanban.on('launch')!.task({title:'Plan the launch',status:'ready'});
});
test.afterAll(async()=>{ query(`update public.people set language='en' where id='${omar}'`); await fake?.close(); });

test('a Member switches boards in their own browser, and every board read carries the chosen slug',async({page})=>{
 const asked:string[]=[];
 page.on('request',request=>{ if(new URL(request.url()).pathname.startsWith('/api/board')) asked.push(request.url()); });
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com','/c/rs-learning/work/kanban');
 await expect(page.getByRole('button',{name:'Boards'})).toBeVisible();
 await expect(page.getByRole('article',{name:/The default board task/})).toBeVisible();
 await page.getByRole('button',{name:'Boards'}).click();
 await expect(boards(page)).toBeVisible();
 await expect(boards(page).getByRole('button',{name:/^Launch/})).toBeVisible();
 await expect(boards(page).getByText('1 task').first()).toBeVisible();
 await boards(page).getByRole('button',{name:/^Launch/}).click();
 await expect(boards(page)).toHaveCount(0);
 await expect(page.getByRole('article',{name:/Plan the launch/})).toBeVisible();
 await expect(page.getByRole('article',{name:/The default board task/})).toHaveCount(0);
 // The browser keeps the choice: a reload reads the same board, and every board call names it.
 await page.reload();
 await expect(page.getByRole('article',{name:/Plan the launch/})).toBeVisible();
 // The tool row names the board this browser chose, so a reload does not hide where the next Card goes.
 await expect(page.getByRole('button',{name:'Boards: Launch'})).toBeVisible();
 expect(asked.some(url=>url.includes('board=launch'))).toBe(true);
 // gtmworks never switches the Engine's own current board; the Engine sees `board=launch` on its board reads.
 expect(fake.settings.managementRequests.some(request=>/^\/api\/plugins\/kanban\/boards\/[^/]+\/switch(?:\?|$)/.test(String(request.path)))).toBe(false);
 expect(fake.settings.managementRequests.some(request=>String(request.path).includes('/api/plugins/kanban/board')&&String(request.path).includes('board=launch'))).toBe(true);
});

test('an Administrator makes, renames, exports, imports and deletes a board, each in the Activity log under their name',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/work/kanban');
 await page.getByRole('button',{name:'Boards'}).click();
 // The default board cannot be deleted, so it is offered no delete at all.
 await expect(boards(page).getByRole('button',{name:'Delete “Default”'})).toHaveCount(0);
 await expect(boards(page).getByRole('button',{name:'Delete “Launch”'})).toBeVisible();
 await boards(page).getByRole('button',{name:'New board'}).click();
 // An address the Engine already holds is refused and logged as nothing: the Engine would answer the board it has as if
 // it were new, and the Activity log checked below holds no row for it.
 await boards(page).getByLabel('Board name').fill('Launch again');
 await boards(page).getByLabel('Board address').fill('launch');
 await boards(page).getByRole('button',{name:'Make board'}).click();
 await expect(boards(page).getByText('That address is already taken by a board. Choose another.')).toBeVisible();
 await boards(page).getByLabel('Board name').fill('Product launch');
 await boards(page).getByLabel('Board address').fill('product-launch');
 await boards(page).getByRole('button',{name:'Make board'}).click();
 await expect(boards(page).getByRole('button',{name:/^Product launch/})).toBeVisible();
 // Rename it.
 await boards(page).getByRole('button',{name:'Rename “Product launch”'}).click();
 await boards(page).getByLabel('Board name').fill('Launch plan');
 await boards(page).getByRole('button',{name:'Rename',exact:true}).click();
 await expect(boards(page).getByRole('button',{name:/^Launch plan/})).toBeVisible();
 // Export it, and keep the file for the import below.
 const downloading=page.waitForEvent('download');
 await boards(page).getByRole('button',{name:'Export “Launch plan”'}).click();
 const download=await downloading;
 expect(download.suggestedFilename()).toBe('product-launch.tar.gz');
 const archive=await download.path();
 expect(archive).toBeTruthy();
 // Delete it once the one question says what goes with it.
 await boards(page).getByRole('button',{name:'Delete “Launch plan”'}).click();
 await expect(boards(page).getByText('“Launch plan” and every task on it leave for good: their comments, files and runs go with them.')).toBeVisible();
 await boards(page).getByRole('button',{name:'Delete for good'}).click();
 await expect(boards(page).getByRole('button',{name:/^Launch plan/})).toHaveCount(0);
 // Bring the file back as a new board; its Tasks and their names return with it.
 await boards(page).getByRole('button',{name:'Import board'}).click();
 await boards(page).getByLabel('Board file').setInputFiles(String(archive));
 await boards(page).getByRole('button',{name:'Import',exact:true}).click();
 await expect(boards(page).getByRole('button',{name:/^Launch plan/})).toBeVisible();
 const logged=rows(`select action,details,actor_id from public.company_log where company_id='${rs}' and action like 'board_%' order by id`);
 expect(logged.map(row=>row.action)).toEqual(['board_made','board_renamed','board_exported','board_deleted','board_imported']);
 for(const row of logged) expect(row.actor_id).toBe(omar);
 expect((logged[1].details as {old_name:string,name:string})).toMatchObject({old_name:'Product launch',name:'Launch plan'});
});

test('a Manager makes a board; a Contributor and a Viewer read the list and are refused by the server',async({page,browser})=>{
 await signIn(page,'manager@example.com','/c/rs-learning/work/kanban');
 await page.getByRole('button',{name:'Boards'}).click();
 await expect(boards(page).getByRole('button',{name:'New board'})).toBeVisible();
 await boards(page).getByRole('button',{name:'New board'}).click();
 await boards(page).getByLabel('Board name').fill('Manager board');
 await boards(page).getByLabel('Board address').fill('manager-board');
 await boards(page).getByRole('button',{name:'Make board'}).click();
 await expect(boards(page).getByRole('button',{name:/^Manager board/})).toBeVisible();
 await page.keyboard.press('Escape');
 // The server refuses the act from every other Role, not only hides the control.
 for(const [email,account] of [['reviewer@example.com',contributor],['viewer@example.com',viewer]] as const) {
  const viewerContext=await browser.newContext();
  const other=await viewerContext.newPage();
  try {
   await signIn(other,email,'/c/rs-learning/work/kanban');
   await other.getByRole('button',{name:'Boards'}).click();
   await expect(boards(other).getByRole('button',{name:'New board'})).toHaveCount(0);
   const refused=await other.request.post(`/api/board/boards?company=${rs}`,{data:{company:rs,slug:`${account.slice(0,4)}-board`,name:'Refused board'}});
   expect(refused.status()).toBe(403);
   expect((await refused.json()).error).toBe('boardNotAllowed');
   const exported=await other.request.post(`/api/board/boards/export?company=${rs}&board=default`,{data:{company:rs},headers:{'Content-Type':'application/json'}});
   expect(exported.status()).toBe(403);
  } finally { await other.close(); await viewerContext.close(); }
 }
});

test('a board deleted elsewhere is replaced by the default board on the next load, without opening the switcher',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/work/kanban');
 await page.getByRole('button',{name:'Boards'}).click();
 await boards(page).getByRole('button',{name:'Launch 1 task'}).click();
 await expect(page.getByRole('button',{name:'Boards: Launch'})).toBeVisible();
 // Another Manager deletes the board this browser chose; the load itself puts the choice back on the default board.
 const gone=await page.request.delete(`/api/board/boards?company=${rs}&board=launch`,{data:{company:rs,board:'launch',name:'Launch'}});
 expect(gone.status()).toBe(200);
 await page.reload();
 await expect(page.getByRole('button',{name:'Boards: Default'})).toBeVisible();
 await expect(page.getByRole('article',{name:/The default board task/})).toBeVisible();
 await expect(page.getByRole('article',{name:/Plan the launch/})).toHaveCount(0);
 await expect(boards(page)).toHaveCount(0);
});

test('the switcher reads in Egyptian Arabic, right to left',async({page})=>{
 query(`update public.people set language='ar' where id='${omar}'`);
 await signIn(page,'omar@example.com','/c/rs-learning/work/kanban');
 await expect(page.locator('html')).toHaveAttribute('dir','rtl');
 await page.getByRole('button',{name:'اللوحات'}).click();
 const arabic=page.getByRole('dialog',{name:'اللوحات'});
 await expect(arabic).toBeVisible();
 await expect(arabic.getByRole('button',{name:'لوحة جديدة'})).toBeVisible();
 await expect(arabic.getByText('مهمة واحدة').first()).toBeVisible();
 await page.keyboard.press('Escape');
});
