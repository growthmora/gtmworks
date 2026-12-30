import { test, expect, laneRowsAsync, type Page } from './fresh-seed';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import { signIn, chooseCompany } from './sign-in';
import { appOrigin } from './lane.mjs';
import {openedRow} from './opened-row';
// Every page here is read at 1440, and the List and the Agents page also at 390; the next case reads every page at 390
// (#257). The interface is English only (ADR 0070), so there is no Arabic-only face.
test('Paperclip Inter loads locally and draws every page',async({page,context})=>{
 // Whole pages, one after another, on a shard of four lanes on four cores: the budget is the time this test may take;
 // every face, page and width is still read as below.
 test.setTimeout(120000);
 const fontRequests:string[]=[];
 const externalFonts:string[]=[];
 context.on('request',request=>{
  const url=new URL(request.url());
  if(request.resourceType()==='font'||/\.(?:otf|ttf|woff2?|eot)(?:$|\?)/i.test(url.pathname)) fontRequests.push(request.url());
  if(['fonts.googleapis.com','fonts.gstatic.com'].includes(url.hostname)) externalFonts.push(request.url());
 });
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'manager@example.com','/c/pq-learning/home');
 await expect(page.locator('html')).toHaveAttribute('lang','en');
 {
  for(const [path,width] of [...['home','work/kanban','approvals','agents','settings'].map(path=>[path,1440] as const),['work/kanban',390] as const,['agents',390] as const]) {
   await page.setViewportSize({width,height:900});
   await page.goto(`/c/pq-learning/${path}`);
   await page.evaluate(()=>document.fonts.ready);
   const family=await page.locator('body').evaluate(el=>getComputedStyle(el).fontFamily.split(',')[0].trim().replaceAll(/["']/g,''));
   expect(family).toMatch(/^InterVariable$/);
   // The shell, the board views and every page draw their words in the approved prototype's bundled Inter, the one
   // interface face (#3796: the IBM Plex Sans load is gone); no other face draws text, and it has loaded (#3833).
   const drawn=await page.evaluate(()=>[...new Set([...document.querySelectorAll('body *')].filter(el=>el.getClientRects().length&&[...el.childNodes].some(node=>node.nodeType===Node.TEXT_NODE&&node.textContent!.trim())).map(el=>getComputedStyle(el).fontFamily.split(',')[0].trim().replaceAll(/["']/g,'')))]);
   expect(drawn,`${path}: Inter alone draws text`).toEqual([family]);
   for(const font of drawn) expect(await page.evaluate(font=>Array.from(document.fonts).some(face=>face.family.replaceAll(/["']/g,'')===font&&face.status==='loaded'),font),`${font} loaded`).toBe(true);
   for(const el of await page.locator(':is(.content h1,.content h2,.content h3,.modal h2):not(.board-view *)').all()) expect(await el.evaluate(el=>getComputedStyle(el).fontFamily.split(',')[0].trim().replaceAll(/["']/g,''))).toBe(family);
   // The shell's rail, top bar and panel labels and the board's headings (ADR 0013) take the same face.
   if(width===1440) for(const heading of await page.locator('.shell-rail, .shell-top, .sidebar .sb-label, .board-view h1, .board-view h2').all()) expect(await heading.evaluate(el=>getComputedStyle(el).fontFamily.split(',')[0].trim().replaceAll(/["']/g,''))).toBe(family);
   if(path==='home') for(const metric of await page.locator('.stats .stat').all()) {
    // "Waiting on you" is read in the browser after the page has drawn, and says nothing until it has (home-board.tsx):
    // its empty box sits at 0,0, which would read as no overlap (#1952). Each figure is measured once it is written.
    await expect(metric.locator('strong')).not.toBeEmpty();
    const geometry=await metric.evaluate(node=>{
     const value=node.querySelector('strong')!,icon=node.querySelector('svg')!;
     const range=document.createRange();range.selectNodeContents(value);
     const text=range.getBoundingClientRect(),graphic=icon.getBoundingClientRect();
     return {width:text.width,gap:graphic.left-text.right};
    });
    expect(geometry.width,'work figure is drawn').toBeGreaterThan(0);
    expect(geometry.gap,'work figure must not overlap its icon').toBeGreaterThanOrEqual(0);
   }
   expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
  }
 }
 expect(fontRequests.length).toBeGreaterThan(0);
 for(const request of fontRequests) {
  const url=new URL(request);
  expect(url.origin).toBe(appOrigin);
  expect(url.pathname).toMatch(/^\/_next\/static\/media\/[^/]+$/);
 }
 expect(externalFonts).toEqual([]);
});

// #3978: IBM Plex Sans Arabic ships from the app itself and draws Arabic text; document.fonts.check confirms all
// three bundled weights (400, 500 and 700) are loaded for an Arabic paragraph, with no third-party font request.
test('IBM Plex Sans Arabic is bundled locally and draws an Arabic paragraph',async({page,context})=>{
 const fontRequests:string[]=[];
 const externalFonts:string[]=[];
 context.on('request',request=>{
  const url=new URL(request.url());
  if(request.resourceType()==='font'||/\.(?:otf|ttf|woff2?|eot)(?:$|\?)/i.test(url.pathname)) fontRequests.push(request.url());
  if(['fonts.googleapis.com','fonts.gstatic.com'].includes(url.hostname)) externalFonts.push(request.url());
 });
 await signIn(page,'manager@example.com','/c/pq-learning/home');
 await page.goto('/c/pq-learning/home');
 await page.evaluate(()=>{
  const paragraph=document.createElement('p');
  paragraph.id='arabic-probe';
  paragraph.lang='ar';
  paragraph.dir='auto';
  paragraph.textContent='مرحبا بالعالم';
  document.body.append(paragraph);
 });
 const probe=page.locator('#arabic-probe');
 const read=await probe.evaluate(async node=>{
  const text=node.textContent!;
  const loaded=await Promise.all(['400','500','700'].map(weight=>document.fonts.load(`${weight} 16px "IBM Plex Sans Arabic"`,text)));
  await document.fonts.ready;
  return {
   stack:getComputedStyle(node).fontFamily,
   check:['400','500','700'].map(weight=>[weight,document.fonts.check(`${weight} 16px "IBM Plex Sans Arabic"`,text)] as const),
   loaded:loaded.map(faces=>faces.length),
   faces:[...document.fonts].filter(face=>face.family.replaceAll(/["']/g,'')==='IBM Plex Sans Arabic').map(face=>({weight:face.weight,status:face.status,unicodeRange:face.unicodeRange})),
  };
 });
 expect(read.stack.split(',').map(part=>part.trim().replaceAll(/["']/g,''))).toContain('IBM Plex Sans Arabic');
 expect(read.check).toEqual([['400',true],['500',true],['700',true]]);
 expect(read.loaded).toEqual([1,1,1]);
 expect(read.faces).toHaveLength(3);
 expect(read.faces.every(face=>face.status==='loaded')).toBe(true);
 expect(read.faces.every(face=>/U\+0?600/i.test(face.unicodeRange)),'each Arabic face carries the Arabic unicode-range').toBe(true);
 expect(fontRequests.length).toBeGreaterThan(0);
 for(const request of fontRequests) {
  const url=new URL(request);
  expect(url.origin).toBe(appOrigin);
  expect(url.pathname).toMatch(/^\/_next\/static\/media\/[^/]+$/);
 }
 expect(externalFonts).toEqual([]);
});

// Each page in English at 390 keeps Inter, has loaded every face it draws text
// in, and does not scroll sideways.
test('every page in English at 390 draws in faces that loaded, Inter for its own text',async({page})=>{
 await page.setViewportSize({width:390,height:900});
 await signIn(page,'manager@example.com','/c/pq-learning/home');
 await expect(page.locator('html')).toHaveAttribute('lang','en');
 for(const path of ['home','work/kanban','approvals','agents','settings']) {
  await page.goto(`/c/pq-learning/${path}`);
  await page.evaluate(()=>document.fonts.ready);
  expect(await page.locator('body').evaluate(el=>getComputedStyle(el).fontFamily.split(',')[0].trim().replaceAll(/["']/g,'')),path).toBe('InterVariable');
  const unloaded=await page.evaluate(()=>[...new Set([...document.querySelectorAll('body *')].filter(el=>el.getClientRects().length&&[...el.childNodes].some(node=>node.nodeType===Node.TEXT_NODE&&node.textContent!.trim())).map(el=>getComputedStyle(el).fontFamily.split(',')[0].trim().replaceAll(/["']/g,'')))].filter(font=>!Array.from(document.fonts).some(face=>face.family.replaceAll(/["']/g,'')===font&&face.status==='loaded')));
  expect(unloaded,`${path}: every face that draws text has loaded`).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth),path).toBe(390);
 }
});

test('sign-in returns to requested page, company switch preserves section, and access is isolated',async({page})=>{
 await signIn(page,'multi@example.com','/c/pq-learning/approvals'); await expect(page).toHaveURL(/\/c\/pq-learning\/approvals/); await chooseCompany(page,'alder'); await expect(page).toHaveURL(/\/c\/alder\/approvals/); const response=await page.goto('/c/pq-consultations/home'); expect(response?.status()).toBe(404); const unknown=await page.goto('/c/unknown/home'); expect(unknown?.status()).toBe(404);
});
test('an expired session is refreshed and the rotated cookies survive another request', async ({ page, context }) => {
 await signIn(page, 'manager@example.com', '/c/pq-learning/home');
 await expect(page).toHaveURL(/\/c\/pq-learning\/home/);
 const readCookies = async () => (await context.cookies()).filter(cookie => /^sb-.*-auth-token(?:\.\d+)?$/.test(cookie.name)).sort((a,b) => a.name.localeCompare(b.name, 'en', {numeric:true}));
 const cookies = await readCookies();
 expect(cookies.length).toBeGreaterThan(0);
 const encoded = cookies.map(cookie => cookie.value).join('');
 expect(encoded.startsWith('base64-')).toBe(true);
 const session = JSON.parse(Buffer.from(encoded.slice(7), 'base64url').toString('utf8'));
 const oldRefreshToken = session.refresh_token;
 session.expires_at = 1;
 const expired = 'base64-' + Buffer.from(JSON.stringify(session)).toString('base64url');
 const baseName = cookies[0].name.replace(/\.\d+$/, '');
 for (const cookie of cookies) await context.clearCookies({name:cookie.name});
 const chunks = expired.match(/.{1,3000}/g) || [];
 await context.addCookies(chunks.map((value, index) => ({name: chunks.length === 1 ? baseName : `${baseName}.${index}`, value, url:appOrigin})));
 await page.goto('/c/pq-learning/approvals');
 await expect(page).toHaveURL(/\/c\/pq-learning\/approvals/);
 const refreshed = (await readCookies()).map(cookie => cookie.value).join('');
 const newSession = JSON.parse(Buffer.from(refreshed.slice(7), 'base64url').toString('utf8'));
 expect(newSession.refresh_token).not.toBe(oldRefreshToken);
 await page.goto('/c/pq-learning/home');
 await expect(page).toHaveURL(/\/c\/pq-learning\/home/);
});

// The three Grants' words (#931), which neither Settings › Members nor the invitation form shows.
const grantWords=['Publishing','Money figures','Customer data'];
const pqLearning='10000000-0000-0000-0000-000000000001';
// A Member's row in Settings › Members (#1351), by their whole name, and the Members' change log under the table.
const membersPage=(page:Page)=>{
 const settings=page.getByRole('main',{name:'Settings'});
 return {settings,
  row:(name:string)=>settings.getByRole('row').filter({has:page.locator('.ta-name bdi',{hasText:new RegExp(`^${name}$`)})}),
  log:settings.getByRole('region',{name:'Change log'})};
};
// #3995: asked directly with each Role's own session, the database gives a Viewer no Members change history in the
// change log or in the Activity log, while a Contributor, a Manager and an Administrator read it all.
test('the database refuses a Viewer the Member change history, directly, as each Role',async()=>{
 const counted=async(email:string)=>{
  const client=await memberSession(email);
  const [audit,log]=await Promise.all([
   client.from('member_audit').select('id').eq('company_id',pqLearning),
   client.from('company_log').select('id').eq('company_id',pqLearning).eq('source','member_audit'),
  ]);
  expect(audit.error).toBeNull(); expect(log.error).toBeNull();
  return {audit:audit.data?.length??-1,log:log.data?.length??-1};
 };
 expect(await counted('viewer@example.com')).toEqual({audit:0,log:0});
 for(const email of ['reviewer@example.com','manager@example.com','omar@example.com']) {
  const read=await counted(email);
  expect(read.audit,email).toBeGreaterThan(0);
  expect(read.log,email).toBe(read.audit);
 }
});

test('an Administrator changes a Member\'s Role and removes a Member in Settings › Members, the last Administrator stays, and a Viewer changes nothing',async({page,context})=>{
 await signIn(page,'omar@example.com','/c/pq-learning/settings/members');
 // #1351: the old Members address opens Settings › Members, where every power over a Member is; no menu lists it.
 await expect(page).toHaveURL(/\/c\/pq-learning\/settings\?section=members$/);
 const {settings,row,log}=membersPage(page);
 // #931: a Member has no Grant. A row changes the Role and removes the Member, and no row shows a Grant switch or value.
 for(const gone of grantWords) await expect(settings.getByText(gone)).toHaveCount(0);
 await expect(settings.getByRole('button',{name:"Make an invite link"})).toBeVisible();
 for(const name of ['Omar','Vera','Layla']) await openedRow(row(name));
 await settings.getByRole('button',{name:'Remove · Omar'}).click();
 await settings.getByRole('group',{name:'Remove Omar'}).getByRole('button',{name:'Remove Omar'}).click();
 await expect(row('Omar').getByRole('alert')).toHaveText('The last Administrator can’t be removed or given another Role.');
 await row('Omar').getByRole('combobox',{name:'Member role · Omar'}).selectOption('manager'); await settings.getByRole('button',{name:'Save · Omar'}).click();
 await expect(row('Omar').getByRole('alert')).toHaveText('The last Administrator can’t be removed or given another Role.');
 const role=settings.getByRole('combobox',{name:'Member role · Vera',exact:true});
 expect(await role.locator('option').evaluateAll(options=>options.map(option=>(option as HTMLOptionElement).value))).toEqual(['owner','manager','contributor','viewer']);
 await expect(settings.getByRole('combobox',{name:/Agent role/})).toHaveCount(0);
 await role.selectOption('contributor'); await settings.getByRole('button',{name:'Save · Vera'}).click();
 await expect(row('Vera').locator('.ta-role')).toHaveText('Contributor');
 await expect(role).toHaveValue('contributor');
 // Every change is in the change log, newest first, and in the Activity log as before (member_audit, #1351).
 await expect(log.getByRole('listitem').first()).toContainText('Omar: Changed member permissions · Vera');
 await expect(log.getByRole('listitem').first()).toContainText('Member role: Viewer to Contributor');
 expect((await laneRowsAsync(`select action,details->>'old_role' as old,details->>'new_role' as new from public.company_log where company_id='${pqLearning}' and source='member_audit' and details->>'person_name'='Vera' order by created_at desc limit 1`))).toEqual([{action:'member_changed',old:'viewer',new:'contributor'}]);
 await role.selectOption('viewer'); await settings.getByRole('button',{name:'Save · Vera'}).click();
 await expect(row('Vera').locator('.ta-role')).toHaveText('Viewer');
 // A removal names the Member before it happens; the Member leaves the table and the log says so.
 await settings.getByRole('button',{name:'Remove · Layla'}).click();
 await expect(settings.getByRole('group',{name:'Remove Layla'})).toContainText('Remove Layla? They lose access to this Company at once. The Activity log keeps their name.');
 await settings.getByRole('group',{name:'Remove Layla'}).getByRole('button',{name:'Remove Layla'}).click();
 await expect(row('Layla')).toHaveCount(0);
 await expect(log.getByRole('listitem').first()).toContainText('Omar: Removed a member · Layla');
 expect((await laneRowsAsync(`select action from public.company_log where company_id='${pqLearning}' and source='member_audit' and details->>'person_name'='Layla' order by created_at desc limit 1`))).toEqual([{action:'member_removed'}]);
 expect((await page.goto('/all-brands'))?.status()).toBe(404);
 // A Viewer reads the Members, changes nothing, and sees no change log (#3995).
 await context.clearCookies(); await signIn(page,'viewer@example.com','/c/pq-learning/settings/members');
 await expect(page).toHaveURL(/\/c\/pq-learning\/settings\?section=members$/);
 const viewer=membersPage(page);
 await expect(viewer.settings.locator('[aria-labelledby="co-h-mem"] .panel-row').filter({hasText:'Vera'})).toContainText('Viewer');
 await expect(viewer.settings.getByRole('button',{name:/^Remove/})).toHaveCount(0);
 await expect(viewer.settings.getByRole('combobox')).toHaveCount(0);
 await expect(viewer.log).toHaveCount(0);
 await expect(viewer.settings.getByRole('region',{name:'Change log'})).toHaveCount(0);
 const res=await page.goto('/all-brands'); expect(res?.status()).toBe(404);
});

// A Manager is offered nothing guard_member refuses (#774, #1351): no control on an Administrator's row, none on their
// own Role, no Administrator among the Roles, and no Invite link, which is the Administrator's alone (#950); they still
// change a Viewer. Asked directly, with the Manager's own session, the database refuses all the rest.
test('a Manager has no control on an Administrator\'s row or their own, still changes a Viewer, and the database refuses the rest',async({page})=>{
 await signIn(page,'manager@example.com','/c/pq-learning/settings/members');
 const {settings,row}=membersPage(page);
 for(const name of ['Omar','Marta','Vera']) await openedRow(row(name));
 for(const name of ['Omar','Marta']) { await expect(row(name).getByRole('button',{name:/^Remove/})).toHaveCount(0); await expect(row(name).getByRole('combobox')).toHaveCount(0); }
 await expect(row('Omar').locator('.ta-role')).toHaveText('Administrator');
 await expect(settings.getByRole('button',{name:"Make an invite link"})).toHaveCount(0);
 const role=settings.getByRole('combobox',{name:'Member role · Vera',exact:true});
 expect(await role.locator('option').evaluateAll(options=>options.map(option=>(option as HTMLOptionElement).value))).toEqual(['manager','contributor','viewer']);
 // The Viewer goes back to Viewer, as the other specs sign in as one.
 for(const next of ['contributor','viewer'] as const) {
  await role.selectOption(next); await settings.getByRole('button',{name:'Save · Vera'}).click();
  await expect(row('Vera').locator('.ta-role')).toHaveText(next==='viewer'?'Viewer':'Contributor');
 }
 const manager=await memberSession('manager@example.com');
 const omar='20000000-0000-0000-0000-000000000001', self='20000000-0000-0000-0000-000000000002', viewer='20000000-0000-0000-0000-000000000004';
 const refused=async(write:PromiseLike<{error:{message:string}|null}>)=>expect((await write).error?.message).toBeTruthy();
 await refused(manager.from('members').update({role:'viewer'}).eq('company_id',pqLearning).eq('person_id',omar));
 await refused(manager.rpc('remove_member',{target_company:pqLearning,target_person:omar}));
 await refused(manager.from('members').update({role:'owner'}).eq('company_id',pqLearning).eq('person_id',self));
 await refused(manager.from('members').update({role:'owner'}).eq('company_id',pqLearning).eq('person_id',viewer));
 expect((await laneRowsAsync(`select person_id::text,role from public.members where company_id='${pqLearning}' and person_id in ('${omar}','${self}','${viewer}') and removed_at is null order by person_id`)))
  .toEqual([{person_id:omar,role:'owner'},{person_id:self,role:'manager'},{person_id:viewer,role:'viewer'}]);
});

test('Invite link signs the new member into the company',async({page,context})=>{
 await signIn(page,'omar@example.com','/c/pq-learning/settings?section=members');
 await page.getByRole('button',{name:"Make an invite link"}).click();
 await page.getByLabel("Person’s name").fill('Invited Person');
 // #931: the form sets the Role and the Agents, and no Grant.
 for(const gone of grantWords) await expect(page.getByRole('main',{name:'Settings'}).getByText(gone)).toHaveCount(0);
 await page.getByRole('button',{name:"Make link"}).click();
 const link=await page.getByRole('textbox',{name:'Invite link for Invited Person'}).inputValue();
 expect(link).toMatch(/\/join#code=[a-f0-9]{64}$/);
 await context.clearCookies(); await page.goto(link);
 // A new Person chooses a password on the link's page before the Company opens (#41, #950).
 await page.getByLabel('Your name').fill('Invited Person'); await page.getByLabel('Email').fill('invited@example.com');
 await page.getByLabel('Password',{exact:true}).fill('invited-password'); await page.getByLabel('Confirm password').fill('invited-password');
 await page.getByRole('button',{name:'Join and sign in'}).click();
 await expect(page).toHaveURL(/\/c\/pq-learning\/(?:chat|team\/[0-9a-f-]{36})$/); await expect(page.locator('.chat')).toBeVisible();
 // The joined Person reads and works by the Role the link gave, a Contributor: the Members page shows it, and offers them
 // no change to a Member.
 await page.goto('/c/pq-learning/settings?section=members');
 await expect(membersPage(page).settings.locator('[aria-labelledby="co-h-mem"] .panel-row').filter({hasText:'Invited Person'})).toContainText('Contributor');
 await expect(membersPage(page).settings.getByRole('button',{name:/^Remove/})).toHaveCount(0);
});

test('the Owner of every company lands on a Company home from the sign-in page and opens each one with no extra verification step',async({page})=>{
 // Signing in from the sign-in page itself, with no page asked for, lands a person of several companies on a Company home.
 await signIn(page,'omar@example.com','/sign-in'); await expect(page).toHaveURL(/\/c\/[^/]+\/(?:chat|team\/[0-9a-f-]{36})$/);
 await page.goto('/c/pq-learning/home'); await expect(page.locator('.home-dashboard')).toBeVisible();
 for(const slug of ['pq-consultations','alder']) { await chooseCompany(page,slug); await expect(page).toHaveURL(new RegExp(`/c/${slug}/home$`)); await expect(page.locator('.home-dashboard')).toBeVisible(); }
});

test('the old agent API routes answer not found', async ({request}) => {
 const key={Authorization:'Bearer agt_local_fixture_for_tests_only'};
 const root='/api/v1/companies/pq-learning';
 for(const [method,path] of [['GET',`${root}/cards?next_actor=me`],['POST',`${root}/cards`],['PATCH',`${root}/cards/1`],['POST',`${root}/cards/1/comment`],
  ['POST',`${root}/cards/1/run-keys`],['DELETE',`${root}/cards/1/run-keys`],['GET',`${root}/skills`],['GET',`${root}/cards/1/files/1`]] as const)
  for(const headers of [key,{}]) expect((await request.fetch(path,{method,headers,data:method==='GET'||method==='DELETE'?undefined:{}})).status(),`${method} ${path}`).toBe(404);
});

test('an error thrown in the page is reported to the server log endpoint',async({page,clientErrors})=>{
 clientErrors.expect({source:'page',message:'forced page error'});
 await page.goto('/sign-in');
 const reported=page.waitForRequest(request=>request.url().endsWith('/api/client-errors')&&request.method()==='POST');
 const answered=page.waitForResponse(response=>response.url().endsWith('/api/client-errors'));
 await page.evaluate(()=>{ setTimeout(()=>{ throw new Error('forced page error'); }); });
 const body=(await reported).postDataJSON();
 expect(body).toMatchObject({source:'page',message:'forced page error',path:'/sign-in'});
 expect(body.stack).toContain('forced page error');
 expect((await answered).status()).toBe(204);
});

test('an error thrown right after load on a slow CPU is still reported to the server log endpoint',async({page,clientErrors})=>{
 clientErrors.expect({source:'page',message:'forced slow page error'});
 const session=await page.context().newCDPSession(page);
 await session.send('Emulation.setCPUThrottlingRate',{rate:8});
 await page.goto('/sign-in');
 const reported=page.waitForRequest(request=>request.url().endsWith('/api/client-errors')&&request.method()==='POST');
 await page.evaluate(()=>{ setTimeout(()=>{ throw new Error('forced slow page error'); }); });
 const body=(await reported).postDataJSON();
 expect(body).toMatchObject({source:'page',message:'forced slow page error',path:'/sign-in'});
});

// A Member's own database session, signed in by email link (tests/team-work.spec.ts): what a server action does with
// their Role, asked directly.
async function memberSession(email:string) {
 const env=(await promisify(execFile)('npx',['--no-install','supabase','status','-o','env'],{encoding:'utf8',timeout:30000})).stdout;
 const value=(name:string)=>env.match(new RegExp(`^${name}="(.*)"$`,'m'))![1];
 const options={auth:{persistSession:false,autoRefreshToken:false}};
 const service=createClient(value('API_URL'),value('SERVICE_ROLE_KEY'),options);
 const person=createClient(value('API_URL'),value('ANON_KEY'),options);
 const {data:link,error}=await service.auth.admin.generateLink({type:'magiclink',email});
 expect(error).toBeNull();
 expect((await person.auth.verifyOtp({type:'email',token_hash:link.properties!.hashed_token})).error).toBeNull();
 return person;
}
