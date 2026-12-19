import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { openMore, signIn } from './sign-in';
import { laneHermes } from './lane-hermes';
import { drawnWithoutReload } from './drawn-without-reload';
import { pageRequests } from './page-quiet';

// #3035: a change made in Settings at their own address (/c/<slug>/settings?…) draws the part again without loading the
// whole page (app/settings-redraw.ts). Settings reached at their address are drawn over the Company's frame, and a move
// inside them is drawn over it; on Next 16 a router.refresh() there loads the whole page again, losing an open form and
// cutting off a click made meanwhile. Each case loads Settings at their address, moves inside them, then makes one kind of
// change: one only the page shows, one the sidebar shows too (the Company's new name), and one that moves to another
// address (an Agent removed). Settings opened over a page read the sidebar at once.
const company='10000000-0000-0000-0000-000000000003';
// The Company's one Member other than Omar (supabase/seed.sql), a Contributor.
const member='20000000-0000-0000-0000-000000000005';
const overlayOf=(page:Page)=>page.getByRole('dialog',{name:'Settings'});
// The rail's Company button (#3701): its initial, and the Company's whole name as its title.
const switcher=(page:Page)=>page.locator('.shell-rail').getByRole('button',{name:'Choose company'});
const nameOf=async()=>(await laneRowsAsync<{name:string}>(`select name from public.companies where id='${company}'`))[0].name;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

// Settings' address of a section: Company's is the bare address.
const addressOf=(section:string)=>new RegExp(`/c/aleem/settings${section==='company'?'':`\\?section=${section}`}$`);
// Settings loaded at their own address, then moved inside to `section`.
async function movedAtAddress(page:Page,from:string,section:string) {
 await page.goto(`/c/aleem/settings${from?`?section=${from}`:''}`);
 const overlay=overlayOf(page);
 // A press made before the page has its script does nothing, so it is made again until the move is drawn.
 await expect(async()=>{ await overlay.locator(`#sov-nav-${section}`).click(); await expect(page).toHaveURL(addressOf(section),{timeout:2000}); }).toPass({timeout:30000});
 await expect(overlay.locator(`#sov-nav-${section}`)).toHaveAttribute('aria-current','page');
 return overlay;
}

test('an Invite link made in Members at Settings\' address joins the pending list, with no reload',async({page})=>{
 await signIn(page,'omar@example.com','/c/aleem/home');
 const overlay=await movedAtAddress(page,'company','members');
 const label=`Redrawn ${Date.now()}`;
 await overlay.getByRole('button',{name:'Make an invite link'}).click();
 await page.locator('#lnk-label').fill(label);
 await page.locator('#lnk-role').selectOption('viewer');
 await drawnWithoutReload(page,async()=>{
  await overlay.getByRole('button',{name:'Make the link'}).click();
  await expect(overlay.getByLabel(`Invite link for ${label}`)).toHaveValue(/\/join#code=[a-f0-9]{64}$/);
 });
 // The Members table, read again from the server, holds the pending link.
 await expect(overlay.getByRole('row',{name:new RegExp(`^${label} Viewer`)})).toBeVisible();
 await expect(page).toHaveURL(/\/c\/aleem\/settings\?section=members$/);
});

// #3160: the redraw at Settings' own address keeps the tree the person holds: the dialog, the section (the form open in
// it) and the focus are the same elements after a save, both while the address is Settings' own page and after a move
// inside them, where a fresh read replaces the page. The marks name the elements this drawing made; a redraw that mounts
// them anew loses them, with the state they hold (found in #3139, #3140, #3143, #3171, fixed by #3140, #3144, #3146,
// #3187 and #3356 before this case could hold it).
const kept=(page:Page,selector:string,mark:string)=>page.evaluate(([selector,mark])=>{ document.querySelector(selector)!.setAttribute('data-kept',mark); },[selector,mark] as const);
const markOf=(page:Page,selector:string)=>page.evaluate(selector=>document.querySelector(selector)?.getAttribute('data-kept'),selector);

test('a save at Settings\' address moves nothing of the person\'s: the dialog, the section\'s form and the focus stay, before a move inside and after',async({page})=>{
 const original=await nameOf(), renamed=`In place ${Date.now()}`, label=`In place ${Date.now()}`;
 try {
  // Settings' own page, no move inside: the Company's name is saved by Enter, the field keeping the focus.
  await signIn(page,'omar@example.com','/c/aleem/settings?section=company');
  const overlay=overlayOf(page);
  await expect(overlay.locator('#co-name')).toBeVisible();
  await kept(page,'.sov','dialog');
  await kept(page,'section[aria-labelledby="co-h-name"]','name');
  await overlay.locator('#co-name').fill(renamed);
  await overlay.locator('#co-name').focus();
  await drawnWithoutReload(page,async()=>{
   await overlay.locator('#co-name').press('Enter');
   await expect(page.locator('.toast')).toHaveText(`The company is now called ${renamed}`);
  },{dialog:true});
  await expect(overlay.locator('.sov__co')).toHaveText(renamed);
  expect(await markOf(page,'.sov'),'the dialog is the one drawn before the save').toBe('dialog');
  expect(await markOf(page,'section[aria-labelledby="co-h-name"]'),'the section is the one drawn before the save').toBe('name');
  expect(await page.evaluate(()=>document.activeElement?.id),'the focus stayed in the field').toBe('co-name');

  // After a move inside Settings: the Invite form is open with a name in it as another save of the same section reads the
  // page again; the dialog, the section and the field are the ones that held it, the field keeps what was typed, and the
  // made link is shown until Done.
  await expect(async()=>{ await overlay.locator('#sov-nav-members').click(); await expect(page).toHaveURL(/\?section=members$/,{timeout:2000}); }).toPass({timeout:30000});
  await expect(page.locator('[data-settings-moved]')).toHaveCount(1);
  await expect(async()=>{ await overlay.getByRole('button',{name:'Make an invite link'}).click(); await expect(page.locator('#lnk-label')).toBeVisible({timeout:2000}); }).toPass({timeout:30000});
  await page.locator('#lnk-label').fill(label);
  await kept(page,'.sov','moved-dialog');
  await kept(page,'section[aria-labelledby="lnk-h"]','invite');
  await kept(page,'#lnk-label','label');
  // The Member's Role, by its own value, saved from the row's controls whatever language the page speaks. The row is the
  // Member's own (#3484): the table is sorted by name (#3427), so a row's place says nothing of whose it is, and Omar's
  // row, the last Administrator, refuses the change on the row with no redraw.
  const change=overlay.locator(`#member-${member} .ta-change`);
  await change.locator('select').selectOption('viewer');
  await drawnWithoutReload(page,async()=>{ await change.locator('button').first().click(); },{dialog:true});
  expect(await markOf(page,'.sov'),'the dialog is the one drawn before the role save').toBe('moved-dialog');
  expect(await markOf(page,'section[aria-labelledby="lnk-h"]'),'the Invite section is the one whose form was open').toBe('invite');
  expect(await markOf(page,'#lnk-label'),'the open form\'s field is the one drawn before the role save').toBe('label');
  await expect(page.locator('#lnk-label')).toHaveValue(label);
  await drawnWithoutReload(page,async()=>{
   await overlay.getByRole('button',{name:'Make the link'}).click();
   await expect(overlay.getByLabel(`Invite link for ${label}`)).toHaveValue(/\/join#code=[a-f0-9]{64}$/);
  },{dialog:true});
  expect(await markOf(page,'.sov'),'the dialog is the one drawn before the make').toBe('moved-dialog');
  expect(await markOf(page,'section[aria-labelledby="lnk-h"]'),'the Invite section is the one whose form was open').toBe('invite');
  await overlay.locator('section[aria-labelledby="lnk-h"]').getByRole('button',{name:'Done'}).click();
  await expect(overlay.getByLabel(`Invite link for ${label}`)).toHaveCount(0);
  await expect(page).toHaveURL(/\/c\/aleem\/settings\?section=members$/);
 } finally {
  await laneRunAsync(`do $$ begin update public.companies set name='${original.replaceAll("'","''")}' where id='${company}'; update public.members set role='contributor' where company_id='${company}' and person_id='${member}'; end $$;`);
 }
});

// #3144: Settings loaded at their own address and changed before any move inside are drawn by their address's own page
// (app/c/[slug]/@settings/settings); a fresh read there is drawn by the page over the frame instead ((.)settings), and Next
// draws the whole overlay anew, so the link made, shown only once, would be lost with its form: a refresh keeps it.
test('an Invite link made in Members loaded at Settings\' address, before any move, stays shown and joins the pending list, with no reload',async({page})=>{
 await signIn(page,'omar@example.com','/c/aleem/settings?section=members');
 const overlay=overlayOf(page);
 const label=`Kept ${Date.now()}`;
 // A press made before the page has its script does nothing, so it is made again until the form opens.
 await expect(async()=>{ await overlay.getByRole('button',{name:'Make an invite link'}).click(); await expect(page.locator('#lnk-label')).toBeVisible({timeout:2000}); }).toPass({timeout:30000});
 await page.locator('#lnk-label').fill(label);
 await page.locator('#lnk-role').selectOption('viewer');
 await drawnWithoutReload(page,async()=>{
  await overlay.getByRole('button',{name:'Make the link'}).click();
  await expect(overlay.getByLabel(`Invite link for ${label}`)).toHaveValue(/\/join#code=[a-f0-9]{64}$/);
 });
 await expect(overlay.getByRole('row',{name:new RegExp(`^${label} Viewer`)})).toBeVisible();
 // The link made is still shown, once, with its form, after the table is read again.
 await expect(overlay.getByLabel(`Invite link for ${label}`)).toHaveValue(/\/join#code=[a-f0-9]{64}$/);
 await expect(page).toHaveURL(/\/c\/aleem\/settings\?section=members$/);
});

test('the Company renamed at Settings\' address shows its new name in Settings at once and in the sidebar once they close, with no reload',async({page})=>{
 const original=await nameOf(), renamed=`Aleem ${Date.now()}`;
 try {
  await signIn(page,'omar@example.com','/c/aleem/home');
  const overlay=await movedAtAddress(page,'members','company');
  const field=overlay.locator('#co-name');
  await field.fill(renamed);
  await drawnWithoutReload(page,async()=>{
   await overlay.getByRole('button',{name:'Save',exact:true}).click();
   await expect(page.locator('.toast')).toHaveText(`The company is now called ${renamed}`);
  });
  await expect(overlay.locator('.sov__co'),'Settings read the page again').toHaveText(renamed);
  await expect(field).toHaveValue(renamed);
  await expect(page).toHaveURL(addressOf('company'));
  expect(await nameOf()).toBe(renamed);
  // The sidebar is the Company's layout, which Next reads only with a refresh: it is read as Settings close.
  await drawnWithoutReload(page,async()=>{
   await overlay.locator('#sov-close').click();
   await expect(overlay).toHaveCount(0);
  });
  await expect(switcher(page)).toHaveAttribute('title',renamed);
 } finally {
  await laneRunAsync(`update public.companies set name='${original.replaceAll("'","''")}' where id='${company}'`);
 }
});

test('a section seen before a change at Settings\' address is read afresh when reached again, with no reload',async({page})=>{
 const original=await nameOf(), renamed=`Aleem ${Date.now()}`;
 try {
  await signIn(page,'omar@example.com','/c/aleem/home');
  // Company is seen, and kept by the router, before the change is made in Members.
  const overlay=await movedAtAddress(page,'members','company');
  await expect(overlay.locator('.sov__co')).toHaveText(original);
  await overlay.locator('#sov-nav-members').click();
  await expect(overlay.locator('#sov-nav-members')).toHaveAttribute('aria-current','page');
  const label=`Seen ${Date.now()}`;
  await overlay.getByRole('button',{name:'Make an invite link'}).click();
  await page.locator('#lnk-label').fill(label);
  await overlay.getByRole('button',{name:'Make the link'}).click();
  await expect(overlay.getByRole('row',{name:new RegExp(`^${label} `)})).toBeVisible();
  // Meanwhile the Company is renamed elsewhere: the copy the router kept of Company is from before.
  await laneRunAsync(`update public.companies set name='${renamed}' where id='${company}'`);
  await drawnWithoutReload(page,async()=>{
   await overlay.locator('#sov-nav-company').click();
   await expect(page).toHaveURL(addressOf('company'));
   await expect(overlay.locator('.sov__co'),'the section reached is read again').toHaveText(renamed);
  });
 } finally {
  await laneRunAsync(`update public.companies set name='${original.replaceAll("'","''")}' where id='${company}'`);
 }
});

test('an Agent removed at Settings\' address leaves the Agents list it moves to, with no reload',async({page})=>{
 const [first,second,lead,ads]=[randomUUID(),randomUUID(),randomUUID(),randomUUID()];
 const adsProfile=`ag-${ads.replaceAll('-','')}`;
 await laneRunAsync(`do $$ begin
  insert into public.agent_profiles(agent_id,company_id) values ('${ads}','${company}');
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${first}','Lead',true,'co-${company.replaceAll('-','')}'),('${ads}','${company}','${second}','Ads',false,'${adsProfile}');
 end $$;`);
 const fake=await laneHermes();
 fake.settings.profiles.set(adsProfile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},display_name:'Ads',description:'Ads agent',description_auto:false});
 try {
  await signIn(page,'omar@example.com','/c/aleem/home');
  const overlay=await movedAtAddress(page,'company','agents');
  const rows=overlay.locator('.sov-ag');
  await expect(rows).toHaveCount(2);
  await rows.nth(1).click();
  await expect(page).toHaveURL(new RegExp(`\\?agent=${ads}$`));
  await overlay.locator('#set-g-advanced').click();
  await overlay.locator('#danger-delete').click();
  await overlay.locator('#del-confirm').fill('Ads');
  await drawnWithoutReload(page,async()=>{
   await overlay.locator('#del-go').click();
   await expect(page).toHaveURL(/\/c\/aleem\/settings\?section=agents$/);
   await expect(rows).toHaveCount(1);
  });
  await expect(rows.nth(0)).toContainText('Lead');
  expect(fake.settings.profiles.has(adsProfile)).toBe(false);
  // The sidebar's Agents follow once Settings close.
  await drawnWithoutReload(page,async()=>{
   await overlay.locator('#sov-close').click();
   await expect(overlay).toHaveCount(0);
  });
  await expect(page.locator('.sidebar').getByText('Ads',{exact:true})).toHaveCount(0);
 } finally {
  await fake.close();
  await laneRunAsync(`do $$ begin delete from public.conversations where company_id='${company}' and (agent_id in ('${lead}','${ads}') or kept_agent_id in ('${lead}','${ads}')); delete from public.hermes_agents where id in ('${lead}','${ads}'); delete from public.agent_profiles where agent_id='${ads}'; end $$;`);
 }
});

test('an Agent the Owner sees joining while Settings at their address are open after a move reloads nothing, and the sidebar lists it once they close',async({page})=>{
 const joined=randomUUID(), name=`Joined ${joined.slice(0,4)}`;
 try {
  await signIn(page,'omar@example.com','/c/aleem/home');
  const overlay=await movedAtAddress(page,'company','members');
  const reloads:string[]=[];
  page.on('request',request=>{ if(request.isNavigationRequest()&&request.frame()===page.mainFrame()) reloads.push(request.url()); });
  // The sidebar's poll finds the Agents the Owner sees changed (app/sidebar-live.tsx): it once called router.refresh(),
  // which loads the whole page again here.
  const requests=await pageRequests(page);
  const sidebarAnswer=(seen:(body:string)=>boolean)=>page.waitForResponse(async response=>new URL(response.url()).pathname==='/api/sidebar'&&seen(JSON.stringify(await response.json().catch(()=>null))),{timeout:20000});
  const polled=sidebarAnswer(body=>body.includes(joined));
  await laneRunAsync(`insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${joined}','${company}','${randomUUID()}','${name}',false,'ag-${joined.replaceAll('-','')}')`);
  await polled;
  // What that answer made the page do is over by the poll after it.
  await sidebarAnswer(()=>true);
  await requests.quiet('the page after the sidebar\'s answers');
  expect(reloads,'the page is never loaded again').toEqual([]);
  await expect(overlay.locator('#sov-nav-members')).toHaveAttribute('aria-current','page');
  await drawnWithoutReload(page,async()=>{
   await overlay.locator('#sov-close').click();
   await expect(overlay).toHaveCount(0);
  });
  await expect(page.locator('.sidebar').getByText(name,{exact:true})).toBeVisible();
 } finally {
  await laneRunAsync(`delete from public.hermes_agents where id='${joined}'`);
 }
});

test('the Company renamed in Settings opened over a page shows its new name in the sidebar at once, with no reload',async({page})=>{
 const original=await nameOf(), renamed=`Aleem over ${Date.now()}`;
 try {
  await signIn(page,'omar@example.com','/c/aleem/home');
  // Opened by the rail's More, its Company knowledge (#3701): drawn over the page, which stays under them.
  await expect(async()=>{ await openMore(page); await page.getByRole('menu',{name:'More sections'}).getByRole('menuitem',{name:'Company knowledge'}).click(); await expect(overlayOf(page)).toBeVisible({timeout:2000}); }).toPass({timeout:30000});
  const overlay=overlayOf(page);
  await overlay.locator('#sov-nav-company').click();
  await expect(page).toHaveURL(addressOf('company'));
  await overlay.locator('#co-name').fill(renamed);
  await drawnWithoutReload(page,async()=>{
   await overlay.getByRole('button',{name:'Save',exact:true}).click();
   await expect(overlay.locator('.sov__co')).toHaveText(renamed);
  });
  await expect(switcher(page)).toHaveAttribute('title',renamed);
 } finally {
  await laneRunAsync(`update public.companies set name='${original.replaceAll("'","''")}' where id='${company}'`);
 }
});
