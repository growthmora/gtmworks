import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// Spec #2118 (#2162): the Company's boards on the Kanban board. A Member switches between the Engine's boards from the
// board's own switcher; the choice lives in their browser alone and goes as `board` on every Kanban call, and the Engine
// never hears `/boards/{slug}/switch`. An Administrator or a Manager makes, changes, archives, exports and imports a board
// from the switcher, and each act is in the Activity log under their name; a Contributor and a Viewer read the list and
// are refused by the server. Archiving asks once and says what becomes of it (#4908).
const pq='10000000-0000-0000-0000-000000000001';
const pqProfile=`co-${pq.replaceAll('-','')}`;
const omar='20000000-0000-0000-0000-000000000001';
const contributor='20000000-0000-0000-0000-000000000003';
const viewer='20000000-0000-0000-0000-000000000004';
const query=(sql:string)=>laneRunAsync(sql);
const rows=async(sql:string)=>await laneRowsAsync(sql);
let fake:Awaited<ReturnType<typeof fakeHermes>>;
// The boards' dialog, whose heading names the step it is on (#4457).
const boards=(page:Page)=>page.locator('dialog.bsw');

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 await query(`do $$ begin
   insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${pq}','${pqProfile}',true)
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  end $$;`);
 fake.settings.kanban.makeBoard({slug:'launch',name:'Launch'});
 fake.settings.kanban.task({title:'The default board task',status:'ready'});
 fake.settings.kanban.on('launch')!.task({title:'Plan the launch',status:'ready'});
});
test.afterAll(async()=>{ await query(`update public.people set language='en' where id='${omar}'`); await fake?.close(); });

test('a Member switches boards in their own browser, and every board read carries the chosen slug',async({page})=>{
 const asked:string[]=[];
 page.on('request',request=>{ if(new URL(request.url()).pathname.startsWith('/api/board')) asked.push(request.url()); });
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com','/c/pq-learning/work/kanban');
 await expect(page.getByRole('button',{name:'Boards'})).toBeVisible();
 await expect(page.getByRole('article',{name:/The default board task/})).toBeVisible();
 await page.getByRole('button',{name:'Boards'}).click();
 await expect(boards(page)).toBeVisible();
 await expect(boards(page).getByRole('button',{name:/^Launch/})).toBeVisible();
 await expect(boards(page).getByRole('button',{name:'Launch 1 task'})).toBeVisible();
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

// #3821 set an open Task beside the board instead of over it, so the switcher is in reach while one is open.
test('switching boards closes the Task open beside the board, which is not on the board switched to',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com','/c/pq-learning/work/kanban');
 await page.getByRole('article',{name:/The default board task/}).getByRole('link').first().click();
 const peek=page.locator('dialog.cw');
 await expect(peek.getByRole('heading',{name:'The default board task'})).toBeVisible();
 await page.getByRole('button',{name:/^Boards/}).click();
 await boards(page).getByRole('button',{name:/^Launch/}).click();
 await expect(page.getByRole('article',{name:/Plan the launch/})).toBeVisible();
 await expect(peek).toHaveCount(0);
 await expect(page).toHaveURL(/\/work\/kanban\?board=launch$/);
 // The next Task opens on the board switched to.
 await page.getByRole('article',{name:/Plan the launch/}).getByRole('link').first().click();
 await expect(peek.getByRole('heading',{name:'Plan the launch'})).toBeVisible();
});

test('an Administrator makes, changes, exports, archives and imports a board, each in the Activity log under their name',async({page})=>{
 await signIn(page,'omar@example.com','/c/pq-learning/work/kanban');
 await page.getByRole('button',{name:'Boards'}).click();
 // The default board cannot be archived, so it is offered no archive at all.
 await expect(boards(page).getByRole('button',{name:'Archive “Default”'})).toHaveCount(0);
 await expect(boards(page).getByRole('button',{name:'Archive “Launch”'})).toBeVisible();
 await boards(page).getByRole('button',{name:'New board'}).click();
 // An address the Engine already holds is refused and logged as nothing: the Engine would answer the board it has as if
 // it were new, and the Activity log checked below holds no row for it.
 await boards(page).getByLabel('Board name').fill('Launch again');
 await boards(page).getByLabel('Board address').fill('launch');
 await boards(page).getByRole('button',{name:'Make board'}).click();
 await expect(boards(page).getByText('Another board has that address. Choose another.')).toBeVisible();
 await boards(page).getByLabel('Board name').fill('Product launch');
 await boards(page).getByLabel('Board address').fill('product-launch');
 await boards(page).getByLabel('Open it now').uncheck();
 await boards(page).getByRole('button',{name:'Make board'}).click();
 await expect(boards(page).getByRole('button',{name:/^Product launch/})).toBeVisible();
 // Rename it.
 await boards(page).getByRole('button',{name:'Settings of “Product launch”'}).click();
 await boards(page).getByLabel('Board name').fill('Launch plan');
 await boards(page).getByLabel('Description').fill('What we ship in May');
 await boards(page).getByRole('button',{name:'Save'}).click();
 await expect(boards(page).getByRole('button',{name:/^Launch plan/})).toBeVisible();
 await expect(boards(page).getByText('What we ship in May')).toBeVisible();
 // Export it, and keep the file for the import below.
 const downloading=page.waitForEvent('download');
 await boards(page).getByRole('button',{name:'Export “Launch plan”'}).click();
 const download=await downloading;
 expect(download.suggestedFilename()).toBe('product-launch.tar.gz');
 const archive=await download.path();
 expect(archive).toBeTruthy();
 // Archive it once the one question says what becomes of it: the Engine is asked to archive, never to delete.
 await boards(page).getByRole('button',{name:'Archive “Launch plan”'}).click();
 await expect(boards(page).getByText('It leaves gtmworks with its tasks, and an Agent working on one of them is stopped. Its files stay on the server, and only whoever runs the server can bring it back.')).toBeVisible();
 await boards(page).getByRole('button',{name:'Archive',exact:true}).click();
 await expect(boards(page).getByRole('button',{name:/^Launch plan/})).toHaveCount(0);
 await expect.poll(()=>fake.settings.managementRequests.filter(request=>request.method==='DELETE').map(request=>String(request.path)).filter(path=>path.includes('/kanban/boards/'))).toEqual(['/api/plugins/kanban/boards/product-launch']);
 // Bring the file back as a new board; its Tasks and their names return with it.
 await boards(page).getByRole('button',{name:'Import board'}).click();
 await boards(page).getByLabel('Board file').setInputFiles(String(archive));
 await boards(page).getByRole('button',{name:'Import',exact:true}).click();
 // The archived board still holds its address on the server, so the Engine gives this one another and it is said.
 await expect(boards(page).getByText('The address “product-launch” was taken, so this board’s is “product-launch-2”.')).toBeVisible();
 await boards(page).getByRole('button',{name:'Close',exact:true}).last().click();
 await page.getByRole('button',{name:/^Boards/}).click();
 await expect(boards(page).getByRole('button',{name:/^Launch plan/})).toBeVisible();
 const logged=await rows(`select action,details,actor_id from public.company_log where company_id='${pq}' and action like 'board_%' order by id`);
 expect(logged.map(row=>row.action)).toEqual(['board_made','board_renamed','board_edited','board_exported','board_archived','board_imported']);
 for(const row of logged) expect(row.actor_id).toBe(omar);
 expect((logged[1].details as {old_name:string,name:string})).toMatchObject({old_name:'Product launch',name:'Launch plan'});
});

test('a Manager makes a board; a Contributor and a Viewer read the list and are refused by the server',async({page,browser})=>{
 await signIn(page,'manager@example.com','/c/pq-learning/work/kanban');
 await page.getByRole('button',{name:'Boards'}).click();
 await expect(boards(page).getByRole('button',{name:'New board'})).toBeVisible();
 await boards(page).getByRole('button',{name:'New board'}).click();
 await boards(page).getByLabel('Board name').fill('Manager board');
 await boards(page).getByLabel('Board address').fill('manager-board');
 await boards(page).getByLabel('Open it now').uncheck();
 await boards(page).getByRole('button',{name:'Make board'}).click();
 await expect(boards(page).getByRole('button',{name:/^Manager board/})).toBeVisible();
 await page.keyboard.press('Escape');
 // The server refuses the act from every other Role, not only hides the control.
 for(const [email,account] of [['reviewer@example.com',contributor],['viewer@example.com',viewer]] as const) {
  const viewerContext=await browser.newContext();
  const other=await viewerContext.newPage();
  try {
   await signIn(other,email,'/c/pq-learning/work/kanban');
   await other.getByRole('button',{name:'Boards'}).click();
   await expect(boards(other).getByRole('button',{name:'New board'})).toHaveCount(0);
   const refused=await other.request.post(`/api/board/boards?company=${pq}`,{data:{company:pq,slug:`${account.slice(0,4)}-board`,name:'Refused board'}});
   expect(refused.status()).toBe(403);
   expect((await refused.json()).error).toBe('boardNotAllowed');
   const exported=await other.request.post(`/api/board/boards/export?company=${pq}&board=default`,{data:{company:pq},headers:{'Content-Type':'application/json'}});
   expect(exported.status()).toBe(403);
  } finally { await other.close(); await viewerContext.close(); }
 }
});

// #4908: a board carries where its Tasks work, is one press away once pinned, and its name can be used again after an archive.
test('a board made with a work folder opens, fills New task with it, stays pinned after a reload, and its address is free once it is archived',async({page})=>{
 await signIn(page,'manager@example.com','/c/pq-learning/work/kanban');
 fake.settings.kanban.folders.add('/srv');
 const make=async(name:string)=>{
  await page.getByRole('button',{name:/^Boards/}).click();
  await boards(page).getByRole('button',{name:'New board'}).click();
  await boards(page).getByLabel('Board name').fill(name);
  await boards(page).getByLabel('Board address').fill('autumn');
  await boards(page).getByLabel('Icon (an emoji)').fill('🍂');
  await boards(page).getByLabel(/^Default work folder/).fill('/srv');
  await boards(page).getByLabel('Open it now').check();
  await boards(page).getByRole('button',{name:'Make board'}).click();
  await expect(page.getByRole('button',{name:`Boards: ${name}`})).toBeVisible();
  await expect(boards(page)).toHaveCount(0);
  await page.getByRole('button',{name:/^Boards/}).click();
 };
 await make('Autumn');
 await boards(page).getByRole('button',{name:'Pin “Autumn” as a tab'}).click();
 await page.keyboard.press('Escape'); await page.reload();
 const pinned=page.getByRole('navigation',{name:'Pinned boards'});
 await expect(pinned.getByRole('button',{name:/Autumn/})).toBeVisible();
 await page.getByRole('button',{name:'New task'}).first().click();
 const form=page.getByRole('dialog',{name:'New task'});
 await form.getByText('Advanced',{exact:true}).click();
 // A temporary workspace stays temporary; one kept in a folder starts in the board's.
 await expect(form.getByLabel('Workspace',{exact:true})).toHaveValue('scratch');
 await form.getByLabel('Workspace',{exact:true}).selectOption('dir');
 await expect(form.getByLabel('Path',{exact:true})).toHaveValue('/srv');
 await page.keyboard.press('Escape');
 await page.getByRole('button',{name:/^Boards/}).click();
 await boards(page).getByRole('button',{name:'Archive “Autumn”'}).click();
 await boards(page).getByRole('button',{name:'Archive',exact:true}).click();
 await expect(page.getByRole('button',{name:'Boards: Default'})).toBeVisible();
 await expect(pinned).toHaveCount(0);
 await page.keyboard.press('Escape');
 await make('Autumn again');
 await expect(boards(page).getByRole('button',{name:/^Autumn again/})).toContainText('0 tasks');
});

test('a board archived elsewhere is replaced by the default board on the next load, without opening the switcher',async({page})=>{
 await signIn(page,'omar@example.com','/c/pq-learning/work/kanban');
 await page.getByRole('button',{name:'Boards'}).click();
 await boards(page).getByRole('button',{name:'Launch 1 task'}).click();
 await expect(page.getByRole('button',{name:'Boards: Launch'})).toBeVisible();
 // Another Manager archives the board this browser chose; the load itself puts the choice back on the default board.
 const gone=await page.request.delete(`/api/board/boards?company=${pq}&board=launch`,{data:{company:pq,board:'launch',name:'Launch'}});
 expect(gone.status()).toBe(200);
 await page.reload();
 await expect(page.getByRole('button',{name:'Boards: Default'})).toBeVisible();
 await expect(page.getByRole('article',{name:/The default board task/})).toBeVisible();
 await expect(page.getByRole('article',{name:/Plan the launch/})).toHaveCount(0);
 await expect(boards(page)).toHaveCount(0);
});
