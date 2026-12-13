import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { signIn } from './sign-in';
import { laneHermes } from './lane-hermes';
import { drawnWithoutReload } from './drawn-without-reload';
import { pageRequests } from './page-quiet';

// #3035: a change made in Settings at their own address (/c/<slug>/settings?…) draws the part again without loading the
// whole page (app/settings-redraw.ts). Settings reached at their address are drawn over the Company's frame, and a move
// inside them is drawn over it; on Next 16 a router.refresh() there loads the whole page again, losing an open form and
// cutting off a click made meanwhile. Each case loads Settings at their address, moves inside them, then makes one kind of
// change: one only the page shows, one the sidebar shows too (the Company's new name), and one that moves to another
// address (an Agent removed). Settings opened over a page read the sidebar at once.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000003';
const overlayOf=(page:Page)=>page.getByRole('dialog',{name:'Settings'});
const switcher=(page:Page)=>page.locator('.sidebar').getByRole('button',{name:'Choose company'});
const nameOf=()=>JSON.parse(query(`select name from public.companies where id='${company}'`))[0].name as string;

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
 const original=nameOf(), renamed=`Aleem ${Date.now()}`;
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
  expect(nameOf()).toBe(renamed);
  // The sidebar is the Company's layout, which Next reads only with a refresh: it is read as Settings close.
  await drawnWithoutReload(page,async()=>{
   await overlay.locator('#sov-close').click();
   await expect(overlay).toHaveCount(0);
  });
  await expect(switcher(page)).toContainText(renamed);
 } finally {
  query(`update public.companies set name='${original.replaceAll("'","''")}' where id='${company}'`);
 }
});

test('a section seen before a change at Settings\' address is read afresh when reached again, with no reload',async({page})=>{
 const original=nameOf(), renamed=`Aleem ${Date.now()}`;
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
  query(`update public.companies set name='${renamed}' where id='${company}'`);
  await drawnWithoutReload(page,async()=>{
   await overlay.locator('#sov-nav-company').click();
   await expect(page).toHaveURL(addressOf('company'));
   await expect(overlay.locator('.sov__co'),'the section reached is read again').toHaveText(renamed);
  });
 } finally {
  query(`update public.companies set name='${original.replaceAll("'","''")}' where id='${company}'`);
 }
});

test('an Agent removed at Settings\' address leaves the Agents list it moves to, with no reload',async({page})=>{
 const [first,second,lead,ads]=[randomUUID(),randomUUID(),randomUUID(),randomUUID()];
 const adsProfile=`ag-${ads.replaceAll('-','')}`;
 query(`do $$ begin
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
  query(`do $$ begin delete from public.conversations where company_id='${company}' and (agent_id in ('${lead}','${ads}') or kept_agent_id in ('${lead}','${ads}')); delete from public.hermes_agents where id in ('${lead}','${ads}'); delete from public.agent_profiles where agent_id='${ads}'; end $$;`);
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
  query(`insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${joined}','${company}','${randomUUID()}','${name}',false,'ag-${joined.replaceAll('-','')}')`);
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
  query(`delete from public.hermes_agents where id='${joined}'`);
 }
});

test('the Company renamed in Settings opened over a page shows its new name in the sidebar at once, with no reload',async({page})=>{
 const original=nameOf(), renamed=`Aleem over ${Date.now()}`;
 try {
  await signIn(page,'omar@example.com','/c/aleem/home');
  // Opened by the sidebar's link to the Company knowledge: drawn over the page, which stays under them.
  await expect(async()=>{ await page.locator('.sidebar').getByRole('link',{name:'Company knowledge'}).click(); await expect(overlayOf(page)).toBeVisible({timeout:2000}); }).toPass({timeout:30000});
  const overlay=overlayOf(page);
  await overlay.locator('#sov-nav-company').click();
  await expect(page).toHaveURL(addressOf('company'));
  await overlay.locator('#co-name').fill(renamed);
  await drawnWithoutReload(page,async()=>{
   await overlay.getByRole('button',{name:'Save',exact:true}).click();
   await expect(overlay.locator('.sov__co')).toHaveText(renamed);
  });
  await expect(switcher(page)).toContainText(renamed);
 } finally {
  query(`update public.companies set name='${original.replaceAll("'","''")}' where id='${company}'`);
 }
});
