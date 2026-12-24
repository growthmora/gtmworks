import { test, expect, freshSeed, laneRunAsync, laneRowsAsync, type Page, type Browser } from './fresh-seed';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { appOrigin } from './lane.mjs';
import {openedMember} from './opened-row';

// #3427: Settings' long lists share one search, sort and filter bar; here Members and Apps on the app. #3465: a refused
// press on a Member's row says what happened (the Member gone, the reader's Role lowered, no connection) and the table is
// drawn again, and a Manager's own row has no Agent switch, which the database refuses too.
const company='10000000-0000-0000-0000-000000000001';
const people={omar:'20000000-0000-0000-0000-000000000001',manager:'20000000-0000-0000-0000-000000000002',reviewer:'20000000-0000-0000-0000-000000000003',viewer:'20000000-0000-0000-0000-000000000004'};
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID(), ads=randomUUID();
let fake:Awaited<ReturnType<typeof fakeHermes>>;
const installed=(key:string)=>({url:`https://mcp.${key}.example/mcp`,auth:'oauth',enabled:true,oauth:{redirect_uri:`${appOrigin}/api/apps/callback/${key}`}});

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({browser},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await laneRunAsync(`update public.people set language='en' where id in ('${people.omar}','${people.manager}')`);
 const page=await browser.newPage();
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  await laneRunAsync(`do $$ begin
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
    ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}'),('${ads}','${company}','${randomUUID()}','Meta Ads',false,'lists-ads');
   insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
   insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${people.manager}','${ads}');
  end $$;`);
 } finally { await page.close(); }
});
test.afterAll(async()=>{ await fake?.close(); });

const settingsOf=(page:Page)=>page.getByRole('main',{name:'Settings'});
const memberNames=(page:Page)=>settingsOf(page).locator('tr.ta-member:visible .ta-name bdi');
const rowOf=(page:Page,name:string)=>settingsOf(page).locator('tr.ta-member').filter({has:page.locator('.ta-name bdi',{hasText:new RegExp(`^${name}$`)})});
async function choose(page:Page,menu:string,item:string) {
 await settingsOf(page).getByRole('button',{name:menu}).click();
 await page.getByRole('menuitemradio',{name:item,exact:true}).click();
}
async function another(browser:Browser,email:string,path:string) {
 const context=await browser.newContext(); const page=await context.newPage();
 await signIn(page,email,path);
 return {page,close:()=>context.close()};
}
// The tab left behind while another is used: hidden, so nothing in it reads again by itself. The open Members table
// follows a change within 5 seconds while its tab is visible (#3993, app/members-live.ts), which would draw the row or
// the controls away before the press these tests make on them (#4013).
const leaveBehind=(page:Page)=>page.evaluate(()=>{ Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'}); document.dispatchEvent(new Event('visibilitychange')); });

test('Members are searched, sorted by Role and filtered by Role, with the count heard and one line when nothing matches',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=members');
 // The seed's ten Members of RS Learning: an Administrator, a Manager, seven Contributors and a Viewer.
 await expect(memberNames(page)).toHaveCount(10);
 const search=settingsOf(page).getByRole('searchbox',{name:'Search members'});
 await search.fill('Viewer');
 await expect(memberNames(page)).toHaveText(['مشاهد']);
 await expect(settingsOf(page).locator('#members-count')).toHaveText('1 of 10 shown');
 await search.fill('');
 await choose(page,'Sort: Name','Role');
 await expect(memberNames(page).first()).toHaveText('عمر');
 await expect(memberNames(page).nth(1)).toHaveText('مدير');
 await expect(memberNames(page).last()).toHaveText('مشاهد');
 await expect(settingsOf(page).getByRole('button',{name:'Sort: Role'})).toBeFocused();
 await choose(page,'Filter: All','Manager');
 await expect(memberNames(page)).toHaveText(['مدير']);
 await search.fill('nobody');
 await expect(settingsOf(page).getByText('Nothing matches.')).toBeVisible();
 await settingsOf(page).getByRole('button',{name:'Clear',exact:true}).click();
 await expect(memberNames(page)).toHaveCount(10);
 await expect(search).toBeFocused();
 // Nothing chosen is kept: the list opens again in its own order.
 await page.reload();
 await expect(settingsOf(page).getByRole('button',{name:'Sort: Name'})).toBeVisible();
 await expect(settingsOf(page).getByRole('button',{name:'Filter: All'})).toBeVisible();
});

// #4068: Sort and Filter wrap under the search on a phone, and a menu that opened from its button's far end left the
// window, its words cut: every choice is reached at both widths.
test('every choice of Sort and Filter opens inside the window, on a phone too',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=members');
 await expect(memberNames(page)).toHaveCount(10);
 for(const size of [{width:390,height:844},{width:1440,height:900}]) {
  await page.setViewportSize(size);
  for(const name of ['Sort: Name','Filter: All']) {
   await settingsOf(page).getByRole('button',{name}).click();
   const choices=page.getByRole('menuitemradio');
   await expect(choices.first()).toBeVisible();
   for(const choice of await choices.all()) await expect(choice).toBeInViewport({ratio:1});
   await page.keyboard.press('Escape');
   await expect(choices).toHaveCount(0);
  }
 }
});

test('Apps are filtered to the connected or not and sorted by name in one list',async({page})=>{
 fake.settings.profiles.get(profile)!.config.mcp_servers={klaviyo:installed('klaviyo'),notion:installed('notion')};
 fake.settings.appTokens.add(`${profile}:klaviyo`);
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=apps');
 await expect(page.locator('#apps-h-on')).toHaveText('Connected 1');
 const names=page.locator('.sov .app-card .app__name');
 const all=await names.count();
 await choose(page,'Filter: All','Connected');
 await expect(names).toHaveText(['Klaviyo']);
 await expect(page.locator('#apps-count')).toHaveText(`1 of ${all} shown`);
 await choose(page,'Filter: Connected','Not connected');
 await expect(names).toHaveCount(all-1);
 await expect(names.filter({hasText:/^Klaviyo$/})).toHaveCount(0);
 await choose(page,'Filter: Not connected','All');
 await choose(page,'Sort: Connected first','Name');
 await expect(page.locator('.sov .apps-sec')).toHaveCount(1);
 await expect.poll(async()=>{ const listed=await names.allTextContents(); return listed.length===all&&listed.every((one,index)=>!index||listed[index-1].localeCompare(one,undefined,{sensitivity:'base',numeric:true})<=0); },'by name').toBe(true);
 await page.locator('#apps-q').fill('klav');
 await expect(names).toHaveText(['Klaviyo']);
});

test('a Manager\'s own row shows their Agents as words, and the database refuses them their own switch',async({page})=>{
 await signIn(page,'manager@example.com','/c/rs-learning/settings?section=members');
 const own=await openedMember(settingsOf(page),'مدير');
 await openedMember(settingsOf(page),'مراجع');
 await expect(own.getByText('Shown',{exact:true})).toBeVisible();
 await expect(own.getByRole('switch')).toHaveCount(0);
 await expect(rowOf(page,'مراجع').getByRole('switch',{name:'مراجع · Meta Ads'})).toBeVisible();
 const manager=await memberSession('manager@example.com');
 const {error}=await manager.rpc('set_agent_visible',{c:company,person:people.manager,agent:ads,visible:false});
 expect(error?.message).toBe('ownAgentsUnchangeable');
 expect(await laneRowsAsync(`select count(*)::int as n from public.member_agent_access where person_id='${people.manager}' and agent_id='${ads}'`)).toEqual([{n:1}]);
});

test('a Manager lowered in another tab is told their Role changed and loses the controls; a Save with no connection says so',async({page,browser,clientErrors})=>{
 clientErrors.expect({source:'server-action',message:'Failed to fetch'}); // the Save sent while the connection is off
 await signIn(page,'manager@example.com','/c/rs-learning/settings?section=members');
 await openedMember(settingsOf(page),'مشاهد');
 const role=settingsOf(page).getByRole('combobox',{name:'Member role · مشاهد'});
 await expect(role).toBeVisible();
 // The connection cut: the Save never reaches the server.
 await page.context().setOffline(true);
 await role.selectOption('contributor');
 await settingsOf(page).getByRole('button',{name:'Save · مشاهد'}).click();
 await expect(rowOf(page,'مشاهد').getByRole('alert')).toHaveText('Not saved: no connection. Try again.');
 await page.context().setOffline(false);
 await leaveBehind(page);
 const omar=await another(browser,'omar@example.com','/c/rs-learning/settings?section=members');
 try {
  await openedMember(settingsOf(omar.page),'مدير');
  await settingsOf(omar.page).getByRole('combobox',{name:'Member role · مدير'}).selectOption('contributor');
  await settingsOf(omar.page).getByRole('button',{name:'Save · مدير'}).click();
  await expect(rowOf(omar.page,'مدير').locator('.ta-role')).toHaveText('Contributor');
 } finally { await omar.close(); }
 await settingsOf(page).getByRole('button',{name:'Save · مشاهد'}).click();
 await expect(page.getByText('Your Role no longer lets you change مشاهد. Ask an Administrator.')).toBeVisible();
 await expect(settingsOf(page).getByRole('combobox')).toHaveCount(0);
 expect(await laneRowsAsync(`select role::text from public.members where company_id='${company}' and person_id='${people.viewer}'`)).toEqual([{role:'viewer'}]);
});

test('a Member removed in another tab is said to be gone on a Save, a switch and a password link, and their row leaves',async({page,browser})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=members');
 await expect(memberNames(page)).toHaveCount(10);
 await leaveBehind(page);
 const remove=async(name:string)=>{
  const other=await another(browser,'omar@example.com','/c/rs-learning/settings?section=members');
  try {
   await openedMember(settingsOf(other.page),name);
   await settingsOf(other.page).getByRole('button',{name:`Remove · ${name}`}).click();
   await settingsOf(other.page).getByRole('button',{name:`Remove ${name}`,exact:true}).click();
   await expect(rowOf(other.page,name)).toHaveCount(0);
  } finally { await other.close(); }
 };
 const gone=async(name:string,press:()=>Promise<void>)=>{
  await openedMember(settingsOf(page),name);
  await remove(name);
  await press();
  await expect(page.getByText(`${name} is no longer in the team. The list is up to date now.`)).toBeVisible();
  await expect(rowOf(page,name)).toHaveCount(0);
 };
 await gone('مشاهد',async()=>{
  await settingsOf(page).getByRole('combobox',{name:'Member role · مشاهد'}).selectOption('manager');
  await settingsOf(page).getByRole('button',{name:'Save · مشاهد'}).click();
 });
 await gone('مراجع',()=>rowOf(page,'مراجع').getByRole('switch',{name:'مراجع · Meta Ads'}).click());
 await gone('مدير',()=>settingsOf(page).getByRole('button',{name:'Make a password link for مدير'}).click());
 expect(await laneRowsAsync(`select count(*)::int as n from public.company_links where kind='password' and person_id='${people.manager}'`)).toEqual([{n:0}]);
});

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
