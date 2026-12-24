import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { readsAlone } from './reads-in';

// #1497: a folder of an Agent's work folder opened as one of the Engine's own projects, from the sidebar, with a
// Conversation started in it working in that folder; the project's rename, colour, hide and delete (with Undo) acting on
// the Engine's own project and leaving the folder's files; and its idea, IDEA.md, written, read back and generated. The
// fake Engine (tests/fake-hermes-socket.mjs) holds the projects as the pinned Engine's projects.db does
// (docs/engine-probes/conversation-socket.md, section 7), and its plugin route writes IDEA.md as the Work sandbox would.
// Every wait is on what the page or the Engine shows, never a fixed time.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002';
const agent=randomUUID();
const profile=`ag-${agent.replaceAll('-','')}`;
const work=`/opt/data/work/${profile}`;
const main=`co-${company.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 for(const one of [main,profile]) fake.settings.profiles.set(one,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await laneRunAsync(`update public.people set language='en' where id='${omar}'`);
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Mira',false,'${profile}');
  -- The Manager writes to Mira too (#1692): a project is the Agent's, shared by every Member who writes to it.
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${manager}','${agent}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${main}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake.close(); });
test.beforeEach(()=>{
 fake.settings.chat.projects.clear();
 fake.settings.files.set(work,[{name:'tidewater',isFolder:true},{name:'brief.md',size:4,mtime:1763500000}]);
 fake.settings.files.set(`${work}/tidewater`,[{name:'launch',isFolder:true},{name:'spring-plan',isFolder:true}]);
 fake.settings.files.set(`${work}/tidewater/launch`,[{name:'reels.md',size:3,mtime:1763500000}]);
 fake.settings.files.set(`${work}/tidewater/spring-plan`,[]);
});

const projectsOf=()=>fake.settings.chat.projects.get(profile)?.list??[];
const sidebar=(page:Page)=>page.locator('.prj-sec');
const row=(page:Page,name:string)=>sidebar(page).locator('.prj-item',{hasText:name});
// One of the Engine's projects in the Agent's work folder, as the fake Engine lists it.
const made=(name:string)=>({id:`p_${name}`,slug:name,name,description:null,icon:null,color:null,board_slug:null,primary_path:`/work/${profile}/tidewater/${name}`,created_at:'2026-11-01T00:00:00Z',archived:false,folders:[{path:`/work/${profile}/tidewater/${name}`,label:null,is_primary:true}]});
const menu=async(page:Page,name:string)=>{ await page.getByRole('button',{name:`More: ${name}`,exact:true}).click(); return page.getByRole('menu',{name:`More: ${name}`}); };
// The Agent's folder `tidewater/launch` opened as a project from the sidebar's +.
async function openLaunch(page:Page) {
 await sidebar(page).getByRole('button',{name:'Open a folder as a project'}).click();
 const picker=page.getByRole('dialog',{name:'Open a folder as a project'});
 await picker.getByRole('radio',{name:'Mira'}).click();
 await picker.getByRole('button',{name:'Open tidewater'}).click();
 await expect(picker.getByRole('button',{name:'tidewater'})).toHaveAttribute('aria-current','location');
 await picker.getByRole('radio',{name:'launch'}).click();
 await expect(picker.locator('.pk-note')).toContainText('tidewater/launch');
 await picker.getByRole('button',{name:'Open as a project'}).click();
 await expect(picker).toHaveCount(0);
}

// With no project the section is its head and its + (#4436), once the projects are read.
async function noProject(page:Page) {
 await expect(sidebar(page).getByRole('button',{name:'Open a folder as a project'})).toBeEnabled({timeout:20000});
 await expect(sidebar(page).getByRole('button')).toHaveCount(1);
 await expect(sidebar(page).locator('#sb-projects')).toHaveCount(0);
}

test('a folder of the Agent\'s work folder becomes a project, and a Conversation started in it works in that folder',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 await noProject(page);
 await openLaunch(page);
 await expect(page).toHaveURL(new RegExp(`/chat/${agent}\\?project=`),{timeout:20000});
 expect(projectsOf().map((project:{name:string,primary_path:string})=>`${project.name} ${project.primary_path}`)).toEqual([`launch /work/${profile}/tidewater/launch`]);
 await expect(page.getByText('Mira works in tidewater/launch.')).toBeVisible();
 // A folder that is already a project cannot be chosen again.
 await sidebar(page).getByRole('button',{name:'Open a folder as a project'}).click();
 const picker=page.getByRole('dialog',{name:'Open a folder as a project'});
 await picker.getByRole('radio',{name:'Mira'}).click();
 await picker.getByRole('button',{name:'Open tidewater'}).click();
 await expect(picker.getByRole('radio',{name:/launch/})).toHaveAttribute('aria-disabled','true');
 await picker.getByRole('button',{name:'Cancel'}).click();
 const box=page.getByLabel('Message',{exact:true});
 // Naming another Agent keeps the message with the project's own Agent, in its folder.
 await box.fill('Ask @Lead too.\nREPLY In the folder.'); await box.press('Enter');
 await expect(page).toHaveURL(/\/conversations\//,{timeout:20000});
 const conversation=page.url().split('/conversations/')[1];
 await expect(page.locator('.msg[data-author=agent]')).toHaveText(/In the folder\./,{timeout:20000});
 const stored=String((await laneRowsAsync(`select hermes_session_id from public.conversations where id='${conversation}'`))[0].hermes_session_id);
 expect((fake.settings.sessions.get(stored) as {cwd?:string}|undefined)?.cwd).toBe(`/work/${profile}/tidewater/launch`);
 // The sidebar lists it under its project, not in the flat list, and the head names the project and its folder.
 await expect(sidebar(page).getByRole('list',{name:'Conversations in launch'}).getByRole('link')).toHaveCount(1,{timeout:20000});
 await expect(page.locator('.head-pill__prj')).toHaveText('launch');
 await expect(page.locator('.prj-path')).toContainText('tidewater/launch');
 // A chat opened for the project offers no other Agent's chip, even while the project list is still being read, so the
 // first message can only go to the project's own Agent.
 const project=projectsOf()[0].id as string;
 let release=()=>{};
 const held=new Promise<void>(done=>{ release=done; });
 await readsAlone(page);
 await page.route(/\/api\/projects\?company=/,async route=>{ await held; await route.continue(); });
 await page.goto(`/c/rs-learning/chat/${agent}?project=${project}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await expect(page.locator('.agent-picker')).toHaveCount(0);
 release();
 await expect(page.getByText('Mira works in tidewater/launch.')).toBeVisible({timeout:20000});
 await expect(page.locator('.agent-picker')).toHaveCount(0);
 await page.unroute(/\/api\/projects\?company=/);
});

test('a folder outside the Agent\'s own work folder cannot be opened',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 for(const folder of ['../other','/etc','tidewater/../../x']) {
  const answer=await page.request.post('/api/projects',{data:{company,agent,act:'make',folder}});
  expect(answer.status(),folder).toBe(400);
  expect((await answer.json()).error).toBe('projectFolderRefused');
 }
 expect(projectsOf()).toEqual([]);
});

test('rename, colour, hide and delete act on the Engine\'s project, and deleting leaves the files and can be undone',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 await openLaunch(page);
 await expect(row(page,'launch')).toBeVisible({timeout:20000});
 await (await menu(page,'launch')).getByRole('menuitem',{name:'Rename'}).click();
 const input=page.getByLabel('Project name');
 await input.fill('Tidewater launch'); await input.press('Enter');
 await expect(row(page,'Tidewater launch')).toBeVisible();
 expect(projectsOf()[0].name).toBe('Tidewater launch');
 await (await menu(page,'Tidewater launch')).getByRole('menuitemradio',{name:'Rose'}).click();
 await expect.poll(()=>projectsOf()[0].color).toBe('rose');
 await (await menu(page,'Tidewater launch')).getByRole('menuitem',{name:/^Hide/}).click();
 await expect(sidebar(page).getByRole('button',{name:'Hidden · 1 Show'})).toBeVisible();
 expect(projectsOf()[0].archived).toBe(true);
 await sidebar(page).getByRole('button',{name:'Hidden · 1 Show'}).click();
 await (await menu(page,'Tidewater launch')).getByRole('menuitem',{name:'Show in the list'}).click();
 await expect(sidebar(page).getByRole('button',{name:/^Hidden/})).toHaveCount(0);
 expect(projectsOf()[0].archived).toBe(false);
 await (await menu(page,'Tidewater launch')).getByRole('menuitem',{name:'Delete project'}).click();
 const confirm=page.getByRole('alertdialog',{name:'Delete “Tidewater launch”?'});
 await expect(confirm).toContainText('The files stay in Mira’s work folder, in tidewater/launch.');
 await expect(confirm.getByRole('button',{name:'Cancel'})).toBeFocused();
 await confirm.getByRole('button',{name:'Delete project'}).click();
 await expect(row(page,'Tidewater launch')).toHaveCount(0);
 expect(projectsOf()).toEqual([]);
 expect(fake.settings.files.get(`${work}/tidewater/launch`)?.map((entry:{name:string})=>entry.name)).toEqual(['reels.md']);
 await page.getByRole('button',{name:'Undo'}).click();
 await expect(row(page,'Tidewater launch')).toBeVisible({timeout:20000});
 expect(projectsOf().map((project:{name:string,color:string})=>`${project.name} ${project.color}`)).toEqual(['Tidewater launch rose']);
});

test('a long name leaves every project\'s menu and every folder of the picker in reach',async({page})=>{
 const long='n'.repeat(120);
 fake.settings.files.set(work,[{name:'tidewater',isFolder:true},{name:long,isFolder:true}]);
 fake.settings.chat.projects.set(profile,{list:[made('launch'),made(long)],active:null});
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 for(const name of ['launch',long]) { await row(page,name).hover({timeout:20000}); await expect(page.getByRole('button',{name:`More: ${name}`,exact:true})).toBeInViewport({ratio:1}); }
 await sidebar(page).getByRole('button',{name:'Open a folder as a project'}).click();
 const picker=page.getByRole('dialog',{name:'Open a folder as a project'});
 await picker.getByRole('radio',{name:'Mira'}).click();
 for(const name of ['tidewater',long]) await expect(picker.getByRole('button',{name:`Open ${name}`,exact:true})).toBeInViewport({ratio:1});
});

test('IDEA.md is written and read back, and Generate idea fills it',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 await openLaunch(page);
 await (await menu(page,'launch')).getByRole('menuitem',{name:/^The idea/}).click();
 const idea=page.getByRole('dialog',{name:'The idea IDEA.md'});
 await expect(idea.getByText('No idea yet')).toBeVisible({timeout:20000});
 await idea.getByRole('button',{name:'Generate idea'}).click();
 const text=idea.getByLabel('IDEA.md');
 await expect(text).toHaveValue(/A spring plan for the cold brew\./,{timeout:20000});
 expect(fake.settings.chat.oneshotAsked.input).toMatch(/reels\.md/);
 await text.fill('# Launch\n\nReels first.');
 await expect(idea.locator('.idea__st')).toHaveText('Saved',{timeout:20000});
 await idea.getByRole('button',{name:'Close the idea'}).click();
 await expect(idea).toHaveCount(0);
 // Opened again, it is read back from the folder.
 await page.locator('.prj-end').getByRole('button',{name:'The idea, IDEA.md, of launch'}).click();
 await expect(page.getByRole('dialog',{name:'The idea IDEA.md'}).getByLabel('IDEA.md')).toHaveValue('# Launch\n\nReels first.',{timeout:20000});
 // "Generate again" asks before it replaces it.
 await page.getByRole('button',{name:'Generate again'}).click();
 await expect(page.getByText('Replace this idea?')).toBeVisible();
 await page.getByRole('button',{name:'Keep this one'}).click();
 await expect(page.getByRole('dialog',{name:'The idea IDEA.md'}).getByLabel('IDEA.md')).toHaveValue('# Launch\n\nReels first.');
});

// #1692: a project is the Agent's, shared by every Member who writes to it, so one Member's change reaches another's
// open sidebar with no reload. The server reads each Agent's projects at most once per 15 seconds behind the sidebar's
// 5-second poll, and the answer that carries a read's mark is the poll after the one that begins it: an act just after
// a read waits 15 + 5 + 5 seconds, and then the page reads the projects itself (lib/project-marks.mjs, app/sidebar-live.tsx,
// app/projects.tsx). 40 s leaves those 25 s plus 15 s for both reads on a loaded shard (#2070).
test('a project another Member makes, renames, colours, hides or deletes shows in this person\'s sidebar without a reload',async({page,browser})=>{
 test.setTimeout(300000);
 const within={timeout:40000};
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 await expect(sidebar(page)).toBeVisible();
 const other=await browser.newContext(); const theirs=await other.newPage();
 try {
  await signIn(theirs,'manager@example.com','/c/rs-learning/chat');
  // The page is never drawn again: a mark kept on its window would be gone after a reload.
  await page.evaluate(()=>{ (window as unknown as {kept:boolean}).kept=true; });
  await openLaunch(theirs);
  await expect(row(page,'launch')).toBeVisible(within);
  await (await menu(theirs,'launch')).getByRole('menuitem',{name:'Rename'}).click();
  const input=theirs.getByLabel('Project name');
  await input.fill('Tidewater launch'); await input.press('Enter');
  await expect(row(page,'Tidewater launch')).toBeVisible(within);
  const mark=row(page,'Tidewater launch').locator('.prj-mark');
  const before=await mark.getAttribute('style');
  await (await menu(theirs,'Tidewater launch')).getByRole('menuitemradio',{name:'Rose'}).click();
  await expect.poll(()=>projectsOf()[0]?.color).toBe('rose');
  await expect.poll(()=>mark.getAttribute('style'),within).not.toBe(before);
  await (await menu(theirs,'Tidewater launch')).getByRole('menuitem',{name:/^Hide/}).click();
  await expect(sidebar(page).getByRole('button',{name:'Hidden · 1 Show'})).toBeVisible(within);
  await sidebar(theirs).getByRole('button',{name:'Hidden · 1 Show'}).click();
  await (await menu(theirs,'Tidewater launch')).getByRole('menuitem',{name:'Show in the list'}).click();
  await expect(sidebar(page).getByRole('button',{name:/^Hidden/})).toHaveCount(0,within);
  await expect(row(page,'Tidewater launch')).toBeVisible();
  await (await menu(theirs,'Tidewater launch')).getByRole('menuitem',{name:'Delete project'}).click();
  await theirs.getByRole('alertdialog',{name:'Delete “Tidewater launch”?'}).getByRole('button',{name:'Delete project'}).click();
  await expect.poll(()=>projectsOf().length).toBe(0);
  await expect(row(page,'Tidewater launch')).toHaveCount(0,within);
  expect(await page.evaluate(()=>(window as unknown as {kept?:boolean}).kept)).toBe(true);
 } finally { await other.close(); }
});

// #3028 (from #2730): the section's place is held from the first draw, so a Conversation row under it is where it was when
// the projects' read lands, and a press aimed at it lands on it.
test('the Projects section holds its place while its read is on its way, so the Conversations under it do not move',async({page})=>{
 const conversation=randomUUID(); const session=`gtmworks-${conversation}`;
 fake.settings.sessions.set(session,{profile,messages:[{role:'user',content:'Hold the place',timestamp:Math.floor(Date.now()/1000)-60}]});
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agent}','Mira','${session}')`);
 let release=()=>{};
 const held=new Promise<void>(resolve=>{ release=resolve; });
 await readsAlone(page);
 await page.route(/\/api\/projects\?company=/,async route=>{ await held; await route.continue(); });
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/chat');
  const chat=page.locator('#sb-recent .thread-row').filter({has:page.getByRole('link',{name:'Hold the place'})});
  await expect(chat).toBeVisible({timeout:20000});
  await expect(sidebar(page)).toHaveAttribute('aria-busy','true');
  await expect(sidebar(page).getByRole('heading',{name:'Projects'})).toBeVisible();
  const before=(await chat.boundingBox())!.y;
  release();
  await expect(sidebar(page)).not.toHaveAttribute('aria-busy','true');
  await noProject(page);
  expect((await chat.boundingBox())!.y,'the row is where it was').toBe(before);
 } finally {
  release();
  await laneRunAsync(`delete from public.conversations where id='${conversation}'`);
 }
});

// #3028 review: a person with projects holds the height the section last had in this browser, so its rows landing move
// nothing under it either. #3972: a Conversation of one of those projects, newer than the row, stays out of the flat list
// while the projects are read again, as the last read in this browser placed it, so it does not leave from above the row
// when the read lands.
test('a person with projects keeps the Conversations under the section in place while it is read again',async({page})=>{
 const conversation=randomUUID(); const session=`gtmworks-${conversation}`;
 const inProject=randomUUID(); const projectSession=`gtmworks-${inProject}`;
 fake.settings.sessions.set(session,{profile,messages:[{role:'user',content:'Keep the place',timestamp:Math.floor(Date.now()/1000)-60}]});
 fake.settings.sessions.set(projectSession,{profile,cwd:`/work/${profile}/tidewater/launch`,messages:[{role:'user',content:'Plan the launch',timestamp:Math.floor(Date.now()/1000)-30}]});
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agent}','Mira','${session}'),('${inProject}','${company}','${omar}','${agent}','Mira','${projectSession}')`);
 fake.settings.chat.projects.set(profile,{list:[made('launch'),made('spring-plan')],active:null});
 let release=()=>{};
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/chat');
  await expect(row(page,'spring-plan')).toBeVisible({timeout:20000});
  const flat=(name:string)=>page.locator('#sb-recent .thread-row').filter({has:page.getByRole('link',{name})});
  await expect(sidebar(page).getByRole('button',{name:/^launch, \d+ Conversations?$/})).toBeVisible({timeout:20000});
  await expect(flat('Plan the launch')).toHaveCount(0);
  const held=new Promise<void>(resolve=>{ release=resolve; });
  await readsAlone(page);
  await page.route(/\/api\/projects\?company=/,async route=>{ await held; await route.continue(); });
  await page.reload();
  const chat=flat('Keep the place');
  await expect(chat).toBeVisible({timeout:20000});
  await expect(sidebar(page)).toHaveAttribute('aria-busy','true');
  await expect(flat('Plan the launch'),'the project\'s Conversation stays out of the flat list').toHaveCount(0);
  const before=(await chat.boundingBox())!.y;
  release();
  await expect(row(page,'spring-plan')).toBeVisible({timeout:20000});
  expect((await chat.boundingBox())!.y,'the row is where it was').toBe(before);
 } finally {
  release();
  await laneRunAsync(`delete from public.conversations where id in ('${conversation}','${inProject}')`);
 }
});

// #3972: what the last read placed under a project is let go when the read again fails, so no Conversation is lost
// from both the list and the section.
test('a project\'s Conversation is back in the list when the projects cannot be read again',async({page})=>{
 const inProject=randomUUID(); const projectSession=`gtmworks-${inProject}`;
 fake.settings.sessions.set(projectSession,{profile,cwd:`/work/${profile}/tidewater/launch`,messages:[{role:'user',content:'Brief the launch',timestamp:Math.floor(Date.now()/1000)-30}]});
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${inProject}','${company}','${omar}','${agent}','Mira','${projectSession}')`);
 fake.settings.chat.projects.set(profile,{list:[made('launch')],active:null});
 const flat=page.locator('#sb-recent .thread-row').filter({has:page.getByRole('link',{name:'Brief the launch'})});
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/chat');
  await expect(sidebar(page).getByRole('button',{name:/^launch, \d+ Conversations?$/})).toBeVisible({timeout:20000});
  await expect(flat).toHaveCount(0);
  await readsAlone(page);
  await page.route(/\/api\/projects\?company=/,route=>route.fulfill({status:503,contentType:'application/json',body:'{"error":"projectUnavailable"}'}));
  await page.reload();
  await expect(flat,'the Conversation is listed while no read can place it').toBeVisible({timeout:20000});
  await expect(sidebar(page)).toHaveAttribute('aria-busy','true');
 } finally {
  await page.unroute(/\/api\/projects\?company=/);
  await laneRunAsync(`delete from public.conversations where id='${inProject}'`);
 }
});

// #3500 (the review of #3488): the section folded while it is read again holds only its head, not the height it last had
// open in this browser, so no blank space stays under it until the read lands.
test('the Projects section folded while it is read again holds only its head',async({page})=>{
 fake.settings.chat.projects.set(profile,{list:[made('launch'),made('spring-plan'),made('summer-plan')],active:null});
 let release=()=>{};
 const fold=()=>sidebar(page).getByRole('button',{name:'Projects section',exact:true});
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/chat');
  await expect(row(page,'summer-plan')).toBeVisible({timeout:20000});
  const held=new Promise<void>(resolve=>{ release=resolve; });
  await readsAlone(page);
  await page.route(/\/api\/projects\?company=/,async route=>{ await held; await route.continue(); });
  await page.reload();
  await expect(sidebar(page)).toHaveAttribute('aria-busy','true');
  const open=(await sidebar(page).boundingBox())!.height;
  await fold().click();
  await expect(fold()).toHaveAttribute('aria-expanded','false');
  const head=(await sidebar(page).locator('.prj-head').boundingBox())!.height;
  expect(open,'the section held its open height before').toBeGreaterThan(head*2);
  await expect.poll(async()=>(await sidebar(page).boundingBox())!.height,'the folded section holds only its head').toBeLessThan(head*2);
 } finally {
  release();
  if(await fold().getAttribute('aria-expanded').catch(()=>null)==='false') await fold().click();
  await expect(fold()).toHaveAttribute('aria-expanded','true');
 }
});
