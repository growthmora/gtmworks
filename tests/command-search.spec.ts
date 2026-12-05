import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { hydrated } from './hydrated';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const contributor='20000000-0000-0000-0000-000000000003';
const lead='a1476000-0000-0000-0000-000000000001';
const conversation='c1476000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;
// The Contributor's one Conversation with Lead, an Engine session on Lead's profile whose title is its first message. It
// is made in beforeAll, so a retry in a new worker starts from the seed again rather than inserting the rows twice (#1617).
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.sessions.set(`session-${conversation}`,{profile,messages:[{role:'user',content:'Launch-week report',timestamp:Math.floor(Date.now()/1000)-60}]});
 query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${lead}','${company}','f1476000-0000-0000-0000-000000000001','Lead','General',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
 query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${contributor}','${lead}','Lead','session-${conversation}')`);
});
test.afterAll(async()=>{ await fake?.close(); });
// Ctrl K is heard once the Shell is hydrated: a press before that is lost (#1617).
async function asPerson(page:Page,email:string,id:string) {
 query(`update public.people set language='en' where id='${id}'`);
 await signIn(page,email,'/c/rs-learning/home');
 await hydrated(page.locator('#btn-search'));
}

test('Ctrl K finds a Contributor\'s Conversation by its title and opens it, and offers them no Administrator setting',async({page})=>{
 await asPerson(page,'reviewer@example.com',contributor);
 await page.keyboard.press('Control+k');
 const field=page.getByRole('combobox',{name:'Search'});
 await expect(field).toBeFocused();
 await field.fill('launch week');
 const found=page.getByRole('option',{name:/Launch-week report/});
 await expect(found).toHaveAttribute('aria-selected','true');
 await page.keyboard.press('Enter');
 await expect(page).toHaveURL(new RegExp(`/c/rs-learning/conversations/${conversation}$`));
 await expect(page.getByRole('dialog',{name:'Search'})).toBeHidden();
 // The Administrator's settings are not offered to a Contributor, by any word of their names.
 await page.keyboard.press('Control+k');
 for(const words of ['backup','tool keys']) {
  await field.fill(words);
  await expect(page.getByRole('status').filter({hasText:`Nothing matches “${words}”`})).toBeAttached();
  await expect(page.getByRole('option')).toHaveCount(0);
 }
 await field.fill('account');
 await expect(page.getByRole('option',{name:/Your account/})).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(page.getByRole('dialog',{name:'Search'})).toBeHidden();
});

test('a Viewer is offered no writing action',async({page})=>{
 await asPerson(page,'viewer@example.com','20000000-0000-0000-0000-000000000004');
 await page.getByRole('button',{name:'Search',exact:true}).click();
 const field=page.getByRole('combobox',{name:'Search'});
 await expect(field).toBeFocused();
 await field.fill('new');
 await expect(page.getByRole('status').filter({hasText:'Nothing matches “new”'})).toBeAttached();
 await expect(page.getByRole('option')).toHaveCount(0);
 await expect(page.getByRole('button',{name:/^Ask /})).toHaveCount(0);
 await field.fill('board');
 await expect(page.getByRole('option',{name:/Marketing board/})).toBeVisible();
});
