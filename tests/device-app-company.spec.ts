import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { chooseDoor, pictured } from './doors';
import { laneHermes } from './lane-hermes';
import { openMoreSection, signIn } from './sign-in';

// The Agents, an Agent's page, the Skills, the Library and Settings in the Device app (#5793, ADR 0115). That each does what it did is
// its own specs' to say, run through both doors (tests/doors.ts); here is what is between them, and what both doors draw.
const company='10000000-0000-0000-0000-000000000001', owner='20000000-0000-0000-0000-000000000001', at='/c/pq-learning';
const lead='a5793000-0000-0000-0000-000000000001', hidden='a5793000-0000-0000-0000-000000000002';
const profile=`co-${company.replaceAll('-','')}`, other=`ag-${hidden.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;
// Its own answers to the app's requests need them seen by Playwright, which a service worker can hide (playwright.config.ts, `device`).
test.use({serviceWorkers:'block'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 const kept=(name:string,description:string)=>({soul:`You are ${name}.`,provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},display_name:name,description,description_auto:false});
 fake.settings.profiles.set(profile,kept('Lead','Runs the team.'));
 fake.settings.profiles.set(other,kept('Scout','Looks around.'));
 fake.settings.skills.set(profile,new Map(['weekly-recap','post-ideas'].map(name=>[name,`---\nname: ${name}\ndescription: Writes the ${name}\n---\n\nOne line each.\n`])));
 const session=`session-${randomUUID()}`;
 await laneRunAsync(`do $$ begin
  insert into public.agent_profiles(agent_id,company_id) values ('${hidden}','${company}');
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}'),('${hidden}','${company}','${randomUUID()}','Scout',false,'${other}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${randomUUID()}','${company}','${owner}','${lead}','Lead','${session}');
 end $$;`);
 fake.settings.files.set(`/opt/data/work/${profile}`,[{name:'launch-plan.md',size:10}]);
 fake.settings.fileBytes.set(`/opt/data/work/${profile}/launch-plan.md`,{body:'# The plan',type:'text/markdown'});
 fake.settings.sessions.set(session,{profile,messages:[{role:'user',content:'Plan the launch',timestamp:Date.now()/1000-60},{role:'assistant',content:`Here is the plan.\nMEDIA:/work/${profile}/launch-plan.md`,finish_reason:'stop',timestamp:Date.now()/1000-30}]});
});
test.afterAll(async()=>{ await fake?.close(); });

/** Every page the window asks the server to draw: a document of its own, or one of Next's requests for a part. */
function pagesAsked(page:Page) {
 const asked:string[]=[];
 page.on('request',request=>{ const {pathname}=new URL(request.url());
  if(request.isNavigationRequest()&&request.frame()===page.mainFrame()) asked.push(pathname);
  else if(request.headers().rsc) asked.push(`part of ${pathname}`); });
 return asked;
}
const place=(page:Page,name:string)=>page.locator('.shell-rail').getByRole('link',{name,exact:true});
const section=(page:Page,name:string)=>page.getByRole('main',{name:'Settings'}).getByRole('heading',{name,exact:true}).first();
const drawnBy=(page:Page)=>page.evaluate(()=>[...document.scripts].some(script=>script.src.includes('/_next/static/chunks/'))?'server':'device');

test('between the Agents, an Agent, the Skills, the Library and Settings no page is asked of the server but the one that starts the app',async({page,context})=>{
 await signIn(page,'omar@example.com',`${at}/agents`);
 await chooseDoor(context,'device');
 const asked=pagesAsked(page);
 await page.goto(`${at}/agents`);
 const list=page.getByRole('main').getByRole('list',{name:'Agents'});
 await list.getByRole('link',{name:/^Lead/}).click();
 await expect(page).toHaveURL(`${at}/agents/${lead}`);
 for(const tab of ['Tools','Learning','Settings']) {
  await page.getByRole('tab',{name:tab,exact:true}).click();
  await expect(page).toHaveURL(`${at}/agents/${lead}/${tab.toLowerCase()}`);
  await expect(page.getByRole('tabpanel',{name:tab})).toBeVisible();
 }
 await openMoreSection(page,'skills');
 await expect(page.getByRole('main')).toContainText('Weekly recap');
 await openMoreSection(page,'library');
 await expect(page.locator('.lib-list .lib-row')).toHaveCount(1,{timeout:20000});
 await place(page,'Settings').click();
 await expect(section(page,'Company')).toBeVisible();
 for(const [link,name] of [['members','Members'],['agents','Agents'],['about','About']]) {
  await page.locator(`#sov-nav-${link}`).click();
  await expect(page).toHaveURL(`${at}/settings?section=${link}`);
  await expect(section(page,name)).toBeVisible();
 }
 await place(page,'Agents').click();
 await expect(list.getByRole('link',{name:/^Scout/})).toBeVisible();
 // All conversations, which moved before them (#5783), is one of the same app.
 await page.goBack(); await expect(section(page,'About')).toBeVisible();
 expect(await drawnBy(page)).toBe('device');
 expect(asked).toEqual([`${at}/agents`]);
});

for(const door of ['server','device'] as const) test(`opened, loaded again, Back and Forward keep the address, the place and what is open: ${door}`,async({page,context})=>{
 test.setTimeout(90000);
 await page.setViewportSize({width:1280,height:480});
 await signIn(page,'omar@example.com',`${at}/library`);
 await chooseDoor(context,door);
 // A file open in its window: at its address after a load, gone and there again by Back and Forward.
 await page.goto(`${at}/library`);
 await page.locator('.lib-list .lib-row .lib-open').first().click();
 const file=page.getByRole('dialog');
 await expect(file).toContainText('# The plan'); await expect(page).toHaveURL(/\/library\?file=/);
 const open=page.url();
 await page.reload();
 await expect(file).toContainText('# The plan'); expect(page.url()).toBe(open);
 // A long section, read some way down.
 await page.goto(`${at}/settings?section=about`);
 expect(await drawnBy(page)).toBe(door);
 const box=page.locator('.sov-main'), down=()=>box.evaluate(one=>Math.round(one.scrollTop));
 await expect.poll(()=>box.evaluate(one=>one.scrollHeight-one.clientHeight)).toBeGreaterThan(150);
 await box.hover(); await page.mouse.wheel(0,150); await expect.poll(down).toBeGreaterThanOrEqual(150);
 const left=await down();
 // An Agent's tab from there: its address, loaded again, and both by Back and Forward.
 await place(page,'Agents').click();
 await page.getByRole('main').getByRole('link',{name:/^Scout/}).click();
 await page.getByRole('tab',{name:'Tasks',exact:true}).click();
 const tab=page.getByRole('tab',{name:'Tasks',exact:true});
 await expect(page).toHaveURL(`${at}/agents/${hidden}/tasks`);
 await page.reload();
 await expect(tab).toHaveAttribute('aria-selected','true');
 await page.goBack(); await expect(page).toHaveURL(`${at}/agents`);
 await page.goBack(); await expect(page).toHaveURL(`${at}/settings?section=about`); await expect(section(page,'About')).toBeVisible();
 await page.goForward(); await expect(page).toHaveURL(`${at}/agents`);
 await page.goForward(); await expect(page).toHaveURL(`${at}/agents/${hidden}/tasks`); await expect(tab).toHaveAttribute('aria-selected','true');
 // With no load between, the place in the section is the one left.
 await page.goto(`${at}/settings?section=about`); await expect.poll(()=>box.evaluate(one=>one.scrollHeight-one.clientHeight)).toBeGreaterThan(150);
 await box.hover(); await page.mouse.wheel(0,150); await expect.poll(down).toBeGreaterThanOrEqual(150);
 await place(page,'Agents').click(); await expect(page).toHaveURL(`${at}/agents`);
 await page.goBack(); await expect(section(page,'About')).toBeVisible(); await expect.poll(down).toBe(left);
});

for(const door of ['server','device'] as const) test(`a change left unsaved is asked about before the person leaves it: ${door}`,async({page,context})=>{
 await signIn(page,'omar@example.com',`${at}/agents`);
 await chooseDoor(context,door);
 await page.goto(`${at}/agents/${lead}/settings`);
 expect(await drawnBy(page)).toBe(door);
 const field=page.locator('#set-desc'), bar=page.getByRole('region',{name:'Save settings'}), save=bar.getByRole('button',{name:'Save',exact:true});
 await expect(field).toHaveValue('Runs the team.');
 await field.fill('Runs the team and its ads.');
 await expect(bar).toBeVisible();
 // A place of the rail, another tab and the way back to all Agents: each keeps the page, says why, and offers Save.
 for(const way of [place(page,'Settings'),place(page,'Agents'),page.getByRole('tab',{name:'Tools',exact:true}),page.locator('.ag-back')]) {
  await way.click();
  await expect(page.locator('.toast')).toContainText('Save or discard your changes first');
  await expect(save).toBeFocused();
  await expect(page).toHaveURL(`${at}/agents/${lead}/settings`);
  await expect(field).toHaveValue('Runs the team and its ads.');
  await field.focus();
 }
 // Leaving gtmworks itself, by a load, is the browser's own question.
 const asked=page.waitForEvent('dialog');
 const loads=page.evaluate(()=>location.reload()).catch(()=>{});
 const question=await asked; expect(question.type()).toBe('beforeunload'); await question.dismiss(); await loads;
 await expect(field).toHaveValue('Runs the team and its ads.');
 // Discarded, nothing holds the person.
 await bar.getByRole('button',{name:'Cancel',exact:true}).click();
 await place(page,'Settings').click();
 await expect(section(page,'Company')).toBeVisible();
 // Settings: the Company knowledge being written holds its own sections and the rail alike.
 await page.locator('#sov-nav-knowledge').click();
 await page.locator('#know-edit-btn').click();
 const words=page.locator('#know-edit');
 await words.fill('We answer within a day.');
 for(const way of [page.locator('#sov-nav-members'),place(page,'Agents')]) {
  await way.click();
  await expect(page.locator('.toast')).toContainText('Save the page or cancel the edit first');
  await expect(page.locator('#know-save')).toBeFocused();
  await expect(page).toHaveURL(`${at}/settings?section=knowledge`);
  await expect(words).toHaveValue('We answer within a day.');
  await words.focus();
 }
 await page.getByRole('main',{name:'Settings'}).getByRole('button',{name:'Cancel',exact:true}).click();
 await page.locator('#sov-nav-members').click();
 await expect(section(page,'Members')).toBeVisible();
});

test('with no connection the way to a page of the server\'s says so and keeps what is written, and goes on once there is one',async({page,context,clientErrors})=>{
 clientErrors.expect({source:'server-action',message:'Failed to fetch'}); // the search box's own reads, sent with no connection
 await chooseDoor(context,'device');
 await signIn(page,'omar@example.com',`${at}/settings?section=lines`);
 const name=page.locator('main').getByRole('textbox',{name:'Name'});
 await name.fill('Evening courses');
 // The app is turned off meanwhile in another tab: the next page is the server's.
 await chooseDoor(context,'server');
 await context.setOffline(true);
 await place(page,'Numbers').click();
 await expect(page.getByText('Something went wrong. Check your connection and try again.')).toBeVisible();
 // The page being opened soon draws its placeholder over this one, which stays under it, out of sight (app/frame.tsx).
 await expect(page.locator('[data-page-opening]')).toBeVisible();
 await expect(page.locator('main').getByRole('textbox',{name:'Name',includeHidden:true})).toHaveValue('Evening courses');
 await context.setOffline(false);
 await expect(page).toHaveURL(`${at}/numbers`);
 await expect.poll(()=>drawnBy(page)).toBe('server');
});

test('empty, refused and failed, on a phone too, each says so in the Device app',async({page,context,clientErrors},info)=>{
 clientErrors.expect({source:'error-page',message:/screens\/(skills|settings-section) was answered with status 503/});
 test.setTimeout(90000);
 const seen=async(name:string)=>{ expect(await drawnBy(page)).toBe('device'); await info.attach(name,{body:await page.screenshot({animations:'disabled',caret:'hide'}),contentType:'image/png'}); };
 await chooseDoor(context,'device');
 // A Contributor with no files of their own, for whom the Engine's own sections of Settings are not, and an address of no Agent.
 await signIn(page,'reviewer@example.com',`${at}/library`);
 for(const [width,height,at390] of [[1440,900,''],[390,844,'-390']] as const) {
  await page.setViewportSize({width,height});
  await page.goto(`${at}/library`);
  await expect(page.getByRole('main')).toContainText('Files your agents write will show up here.');
  await seen(`empty${at390}.png`);
  await page.goto(`${at}/settings?section=tools`);
  await expect(page.locator('#sov-refused')).toBeVisible();
  await seen(`refused${at390}.png`);
  await page.goto(`${at}/agents/${randomUUID()}`);
  await expect(page.getByRole('heading',{name:'Page not found'})).toBeVisible();
  await seen(`missing${at390}.png`);
  // The read behind it fails: the page says so, and Try again draws it.
  for(const [path,read,drawn] of [['skills','skills',page.getByRole('banner').getByRole('heading',{name:'Skills'})],['settings?section=about','settings-section',section(page,'About')]] as const) {
   let failing=true;
   await page.route(`**/api/screens/${read}?*`,route=>failing?route.fulfill({status:503,json:{error:'screenUnread'}}):route.continue());
   await page.goto(`${at}/${path}`);
   await expect(page.getByRole('heading',{name:'Could not load this page'})).toBeVisible();
   if(read==='skills') await seen(`failed${at390}.png`);
   failing=false;
   await page.getByRole('button',{name:'Try again'}).click();
   await expect(drawn).toBeVisible();
   await page.unroute(`**/api/screens/${read}?*`);
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
 }
});

const looks:[string,string,(page:Page)=>Promise<void>][]=[
 ['the Agents','agents',page=>expect(page.getByRole('main').getByRole('link',{name:/^Scout/})).toContainText('Looks around.')],
 ['an Agent\'s Settings',`agents/${lead}/settings`,page=>expect(page.locator('#set-desc')).toHaveValue('Runs the team.')],
 ['the Skills','skills',page=>expect(page.getByRole('main')).toContainText('Weekly recap')],
 ['the Library','library',page=>expect(page.locator('.lib-list .lib-row')).toHaveCount(1)],
 ['a section of Settings','settings?section=company',page=>expect(section(page,'Company')).toBeVisible()],
];
for(const [name,path,drawn] of looks) test(`${name} looks the same through both doors, on a computer and on a phone`,async({page,context},info)=>{
 // Still: a face blinks and a time ago moves on by themselves, and neither is a door's.
 await page.emulateMedia({reducedMotion:'reduce'});
 await signIn(page,'omar@example.com',`${at}/${path}`);
 for(const [width,height] of [[1440,900],[390,844]]) {
  await page.setViewportSize({width,height});
  const shots:Buffer[]=[], titles:string[]=[];
  for(const door of ['server','device'] as const) {
   await chooseDoor(context,door);
   await page.goto(`${at}/${path}`);
   await drawn(page);
   expect(await drawnBy(page)).toBe(door);
   const shot=await pictured(page); titles.push(await page.title());
   await info.attach(`${width}-${door}.png`,{body:shot,contentType:'image/png'}); shots.push(shot);
  }
  expect(titles[1],'the title of the window').toBe(titles[0]);
  const [one,two]=await Promise.all(shots.map(shot=>sharp(shot).removeAlpha().raw().toBuffer()));
  expect(two).toHaveLength(one.length);
  // As tests/device-app.spec.ts counts them: the round edges of a face are rastered a little differently from draw to draw.
  let far=0, some=0;
  for(let from=0;from<one.length;from+=3) { const by=Math.max(...[0,1,2].map(part=>Math.abs(one[from+part]-two[from+part]))); if(by>32) far++; if(by>2) some++; }
  expect(far,`pixels plainly different between the doors at ${width}`).toBe(0);
  expect(some,`pixels a little different between the doors at ${width}`).toBeLessThan(150);
 }
});
