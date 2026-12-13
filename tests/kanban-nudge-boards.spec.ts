import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #3103 (spec #2118; #2156 with #2162): "Nudge dispatcher" asks the Engine for one tick on the board the Member has
// chosen at the press, never on the default board in its place. One ready Task with an Agent waits on each of three
// boards; each press sends one POST /dispatch to the Engine with that board's slug, and only that board's Task starts.
// A late answer after a switch neither moves the Member's choice, nor draws the old board, nor asks again. Another Member's
// choice is their own, and the Engine's own current board is never switched. A slug the Engine would not read, or a board
// it does not have, dispatches nothing and is not told as asked.
const rs='10000000-0000-0000-0000-000000000001';
const rsProfile=`co-${rs.replaceAll('-','')}`;
const kanban='/c/rs-learning/work/kanban';
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const slugs=['default','launch','content'] as const;
let fake:Awaited<ReturnType<typeof fakeHermes>>;
const waiting:Record<string,string>={};

const board=(slug:string)=>fake.settings.kanban.on(slug)!;
const statusOf=(slug:string,id:string)=>board(slug).tasks.find(task=>task.id===id)?.status;
// What the Engine was asked: every POST /dispatch's path, in order, and what each board's waiting Task is now.
const dispatches=()=>fake.settings.managementRequests.filter(request=>String(request.path).startsWith('/api/plugins/kanban/dispatch')).map(request=>String(request.path));
const states=()=>Object.fromEntries(slugs.map(slug=>[slug,statusOf(slug,waiting[slug])]));
const switches=()=>fake.settings.managementRequests.filter(request=>/^\/api\/plugins\/kanban\/boards\/[^/]+\/switch(?:\?|$)/.test(String(request.path)));

async function choose(page:Page,name:string) {
 await page.getByRole('button',{name:/^Boards/}).click();
 const list=page.getByRole('dialog',{name:'Boards'});
 await list.getByRole('button',{name:new RegExp(`^${name}`)}).click();
 await expect(list).toHaveCount(0);
 await expect(page.getByRole('button',{name:name==='Default'?/^Boards/:`Boards: ${name}`})).toBeVisible();
}
async function nudge(page:Page) {
 const answered=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/board/dispatch');
 await page.getByRole('button',{name:'Nudge dispatcher'}).click();
 return answered;
}

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 query(`do $$ begin
   insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${rs}','${rsProfile}',true)
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  end $$;`);
 fake.settings.kanban.makeBoard({slug:'launch',name:'Launch'});
 fake.settings.kanban.makeBoard({slug:'content',name:'Content'});
 for(const slug of slugs) waiting[slug]=board(slug).task({title:`Waiting on ${slug}`,status:'ready',assignee:rsProfile}).id;
});
test.afterAll(async()=>{ await fake?.close(); });

test('each press dispatches the board chosen at that moment, and only its Task starts',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com',kanban);
 await choose(page,'Launch');
 const before=dispatches().length;
 expect((await nudge(page)).status()).toBe(200);
 await expect(page.getByText('Asked the dispatcher to start waiting tasks.')).toBeVisible();
 expect(dispatches().slice(before)).toEqual(['/api/plugins/kanban/dispatch?board=launch']);
 expect(states()).toEqual({default:'ready',launch:'running',content:'ready'});

 await choose(page,'Content');
 expect((await nudge(page)).status()).toBe(200);
 expect(dispatches().slice(before)).toEqual(['/api/plugins/kanban/dispatch?board=launch','/api/plugins/kanban/dispatch?board=content']);
 expect(states()).toEqual({default:'ready',launch:'running',content:'running'});

 // Back to Launch, where new work waits: the second visit starts it, and still nothing on the default board.
 const again=board('launch').task({title:'More launch work',status:'ready',assignee:rsProfile}).id;
 await choose(page,'Launch');
 expect((await nudge(page)).status()).toBe(200);
 expect(statusOf('launch',again)).toBe('running');
 expect(statusOf('default',waiting.default)).toBe('ready');

 // The default board is still the default board's tick when it is the one chosen.
 await choose(page,'Default');
 expect((await nudge(page)).status()).toBe(200);
 expect(dispatches().slice(before)).toEqual(['launch','content','launch','default'].map(slug=>`/api/plugins/kanban/dispatch?board=${slug}`));
 expect(states()).toEqual({default:'running',launch:'running',content:'running'});
 expect(switches()).toEqual([]);
});

test('a late answer after a switch keeps the new choice and its board, and asks for no second tick',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 const late=board('launch').task({title:'Late launch work',status:'ready',assignee:rsProfile}).id;
 const content=board('content').task({title:'Content work that waits',status:'ready',assignee:rsProfile}).id;
 // What each board draws: a Task with no Agent, which no tick starts, named after its board.
 board('content').task({title:'Drawn on Content',status:'ready'}); board('launch').task({title:'Drawn on Launch',status:'ready'});
 await signIn(page,'omar@example.com',kanban);
 await choose(page,'Launch');
 await expect(page.getByRole('article',{name:/Drawn on Launch/})).toBeVisible();
 // The press's request is held in the browser until the Member has switched to Content.
 let release:()=>void=()=>{}; const held=new Promise<void>(done=>{ release=done; });
 await page.route('**/api/board/dispatch*',async route=>{ await held; await route.continue(); });
 const before=dispatches().length;
 const answered=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/board/dispatch');
 await page.getByRole('button',{name:'Nudge dispatcher'}).click();
 await choose(page,'Content');
 await expect(page.getByRole('article',{name:/Drawn on Content/})).toBeVisible();
 release();
 expect((await answered).status()).toBe(200);
 await page.unroute('**/api/board/dispatch*');
 // The tick was Launch's, the board pressed on; Content's Task still waits.
 expect(dispatches().slice(before)).toEqual(['/api/plugins/kanban/dispatch?board=launch']);
 expect(statusOf('launch',late)).toBe('running');
 expect(statusOf('content',content)).toBe('ready');
 // The Member stays on Content, which is still what is drawn, and nothing asked again.
 await expect(page.getByRole('button',{name:'Boards: Content'})).toBeVisible();
 await expect(page.getByRole('article',{name:/Drawn on Content/})).toBeVisible();
 await expect(page.getByRole('article',{name:/Drawn on Launch/})).toHaveCount(0);
 // The late answer has been handled once its toast shows; still one request.
 await expect(page.getByText('Asked the dispatcher to start waiting tasks.')).toBeVisible();
 expect(dispatches().slice(before)).toHaveLength(1);
 expect(switches()).toEqual([]);
});

test('another Member\'s choice is their own: each press dispatches the presser\'s board',async({page,browser})=>{
 await page.setViewportSize({width:1440,height:900});
 const mine=board('launch').task({title:'Omar\'s launch work',status:'ready',assignee:rsProfile}).id;
 const theirs=board('default').task({title:'The Contributor\'s default work',status:'ready',assignee:rsProfile}).id;
 await signIn(page,'omar@example.com',kanban);
 await choose(page,'Launch');
 const other=await browser.newContext({viewport:{width:1440,height:900}}); const contributor=await other.newPage();
 try {
  await signIn(contributor,'reviewer@example.com',kanban);
  // The Contributor has their own browser, so their board is the default one whatever Omar chose.
  await expect(contributor.getByRole('button',{name:'Boards'})).toBeVisible();
  const before=dispatches().length;
  expect((await nudge(contributor)).status()).toBe(200);
  expect(dispatches().slice(before)).toEqual(['/api/plugins/kanban/dispatch?board=default']);
  expect(statusOf('default',theirs)).toBe('running');
  expect(statusOf('launch',mine)).toBe('ready');
  expect((await nudge(page)).status()).toBe(200);
  expect(statusOf('launch',mine)).toBe('running');
  await expect(page.getByRole('button',{name:'Boards: Launch'})).toBeVisible();
  await expect(contributor.getByRole('button',{name:'Boards'})).toBeVisible();
 } finally { await other.close(); }
});

test('a board the Engine would not read, or no longer has, dispatches nothing and says so; a Viewer is refused',async({page})=>{
 const left=board('content').task({title:'Content work left alone',status:'ready',assignee:rsProfile}).id;
 const home=board('default').task({title:'Default work left alone',status:'ready',assignee:rsProfile}).id;
 fake.settings.kanban.makeBoard({slug:'brief',name:'Brief'});
 await signIn(page,'omar@example.com',kanban);
 const before=dispatches().length;
 // A board chosen here and deleted elsewhere: the press asks for that board alone, starts nothing and says why.
 // The request is held in the browser while the board goes, as the page would otherwise fall back to the default board.
 await choose(page,'Brief');
 let release:()=>void=()=>{}; const held=new Promise<void>(done=>{ release=done; });
 let sent:()=>void=()=>{}; const pressed=new Promise<void>(done=>{ sent=done; });
 await page.route('**/api/board/dispatch*',async route=>{ sent(); await held; await route.continue(); });
 const answered=nudge(page);
 await pressed;
 fake.settings.kanban.removeBoard('brief',true);
 release();
 expect((await answered).status()).toBe(404);
 await page.unroute('**/api/board/dispatch*');
 await expect(page.getByText('That board is no longer there, so nothing was started.')).toBeVisible();
 expect(dispatches().slice(before)).toEqual(['/api/plugins/kanban/dispatch?board=brief']);
 const bad=await page.request.post('/api/board/dispatch?board=Not%20a%20board!',{data:{company:rs}});
 expect(bad.status()).toBe(400);
 expect(await bad.json()).toEqual({error:'boardInvalid'});
 expect(dispatches().length).toBe(before+1);
 const gone=await page.request.post('/api/board/dispatch?board=nowhere',{data:{company:rs}});
 expect(gone.status()).toBe(404);
 expect(await gone.json()).toEqual({error:'boardGone'});
 // The Engine was asked for that board alone, answered its 404, and no Task started on any board.
 expect(dispatches().slice(before)).toEqual(['/api/plugins/kanban/dispatch?board=brief','/api/plugins/kanban/dispatch?board=nowhere']);
 expect(statusOf('content',left)).toBe('ready');
 expect(statusOf('default',home)).toBe('ready');
 // A Viewer's press on a named board is refused before the Engine hears of it.
 await page.context().clearCookies();
 await signIn(page,'viewer@example.com',kanban);
 const refused=await page.request.post('/api/board/dispatch?board=content',{data:{company:rs}});
 expect(refused.status()).toBe(403);
 // A Company the Viewer is no Member of is the guard's own 404, a different word, so the page never calls it a board gone.
 const stranger=await page.request.post('/api/board/dispatch?board=launch',{data:{company:'10000000-0000-0000-0000-000000000003'}});
 expect(stranger.status()).toBe(404);
 expect(await stranger.json()).toEqual({error:'boardNotFound'});
 expect(dispatches().slice(before)).toHaveLength(2);
 expect(statusOf('content',left)).toBe('ready');
});
