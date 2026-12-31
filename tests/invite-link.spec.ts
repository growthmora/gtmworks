import { test, expect, freshSeed, laneRowsAsync, type Page, laneRunAsync as query } from './fresh-seed';
import { createHash, randomBytes } from 'node:crypto';
import { signIn, seededPassword } from './sign-in';
import type { Locator } from '@playwright/test';
import { loseNextAnswer } from './lose-answer';

// #950, ADR 0019: an Administrator makes an Invite link in the Team dialog with the Person's name, a Role and the
// Agents they will see, and copies it once. Opening the link, as a chat app's preview does, uses nothing; the Person
// sends its form with their name, email and password, lands in the Company signed in and sees the chosen Agents and the
// main one. The link works once, also when two sends race. The rows behind it are proven in supabase/tests/invite_links.sql.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002';
// psql in the lane's own database container, as its owner: the Supabase CLI took 5-6 s per write on a loaded shard, and
// this file's tests make several (issue #2044).
const id=(n:number)=>`95000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
const [lead,ads,seo]=[1,2,3].map(n=>id(10+n));
// A Person with an account who is no Member of the Company yet (#952).
const existing={id:id(20),name:'Hala Farouk',email:'hala-952@example.test',password:'hala-farouk-password'};
const names=(page:Page)=>page.locator('.sidebar .agent-tile .agent-tile__name');
const hash=(secret:string)=>createHash('sha256').update(secret).digest('hex');
const joiner={name:'Nour Salah',email:'nour-950@example.test',password:'nour-salah-password'};

test.describe.configure({mode:'serial'});
test.beforeAll(async ({},testInfo)=>{
 freshSeed(testInfo);
 await query(`do $$ begin
  update public.people set language='en' where id='${omar}';
  delete from public.member_agent_access where company_id='${company}';
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
   ('${lead}','${company}','${id(1)}','Lead',true,'co-${company.replaceAll('-','')}'),
   ('${ads}','${company}','${id(2)}','Meta Ads',false,'team-ads'),
   ('${seo}','${company}','${id(3)}','SEO',false,'team-seo')
  on conflict (id) do nothing;
  insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data,confirmation_token,email_change,email_change_token_new,recovery_token) values
   ('00000000-0000-0000-0000-000000000000','${existing.id}','authenticated','authenticated','${existing.email}',extensions.crypt('${existing.password}',extensions.gen_salt('bf')),now(),now(),now(),'{"provider":"email","providers":["email"]}','{}','','','','');
  insert into auth.identities(id,user_id,identity_data,provider,provider_id,last_sign_in_at,created_at,updated_at)
   values ('${existing.id}','${existing.id}',jsonb_build_object('sub','${existing.id}','email','${existing.email}'),'email','${existing.email}',now(),now(),now());
  insert into public.people(id,name) values ('${existing.id}','${existing.name}');
 end $$;`);
});

// Team is in Settings › Members (#3418: the account menu's Team dialog is gone), opened at its address for the Company
// of the page the person is on, read afresh each time.
async function openTeam(page:Page) {
 const slug=new URL(page.url()).pathname.split('/')[2];
 await page.goto(`/c/${slug}/settings?section=members`);
 const dialog=page.getByRole('main',{name:'Settings'});
 await expect(dialog).toBeVisible();
 return dialog;
}
async function join(page:Page,person:typeof joiner&{confirm?:string}) {
 await page.getByLabel('Your name').fill(person.name);
 await page.getByLabel('Email').fill(person.email);
 await page.getByLabel('Password',{exact:true}).fill(person.password);
 await page.getByLabel('Confirm password').fill(person.confirm??person.password);
 await page.getByRole('button',{name:'Join and sign in'}).click();
}
async function makeLink(page:Page,dialog:Locator,label:string,role:string,agent:string) {
 await dialog.getByRole('button',{name:'Make an invite link'}).click();
 await page.locator('#lnk-label').fill(label);
 await page.locator('#lnk-role').selectOption(role);
 await dialog.getByRole('switch',{name:agent,exact:true}).click();
 await dialog.getByRole('button',{name:'Make link'}).click();
 const field=dialog.getByRole('textbox',{name:`Invite link for ${label}`});
 await expect(field).toHaveValue(/\/join#code=[a-f0-9]{64}$/);
 return field.inputValue();
}
const refusedPage='This link no longer works. If you joined with it, sign in. If not, ask your Administrator for a new one.';

test('the Administrator makes an Invite link, a preview leaves it unused, and the new Person joins once, seeing only the chosen Agents',async({page,browser,context})=>{
 await context.grantPermissions(['clipboard-read','clipboard-write']);
 await signIn(page,'omar@example.com','/c/pq-learning/work/kanban');
 const dialog=await openTeam(page);
 await dialog.getByRole('button',{name:'Make an invite link'}).click();
 await expect(dialog.getByLabel('Role').last()).toHaveValue('contributor');
 // The Role list never offers Administrator.
 expect(await page.locator('#lnk-role option').evaluateAll(options=>options.map(option=>(option as HTMLOptionElement).value))).toEqual(['manager','contributor','viewer']);
 await page.locator('#lnk-label').fill(joiner.name);
 await page.locator('#lnk-role').selectOption('viewer');
 await dialog.getByRole('switch',{name:'SEO',exact:true}).click();
 await dialog.getByRole('button',{name:'Make link'}).click();
 const field=dialog.getByRole('textbox',{name:`Invite link for ${joiner.name}`});
 await expect(field).toHaveValue(/\/join#code=[a-f0-9]{64}$/);
 const link=await field.inputValue();
 const secret=link.split('#code=')[1];
 await dialog.getByRole('button',{name:'Copy link'}).click();
 await expect(page.getByText(`Link copied. Send it to ${joiner.name}.`)).toBeVisible();
 expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(link);
 // Only the hash is kept, with the label, the Role and the chosen Agent; making it is in the log.
 expect((await laneRowsAsync(`select l.label,l.role,l.used_at is null unused,l.secret_hash=${`'${hash(secret)}'`} hashed,(select array_agg(agent_id) from public.company_link_agents a where a.link_id=l.id) agents from public.company_links l`)))
  .toEqual([{label:joiner.name,role:'viewer',unused:true,hashed:true,agents:[seo]}]);
 expect((await laneRowsAsync(`select count(*)::int n from public.company_links l where l::text like '%${secret}%'`))).toEqual([{n:0}]);
 // The line names the chosen Agent by its id (#1432).
 expect((await laneRowsAsync(`select actor_id,details->>'label' label,details->'agents' agents from public.company_log where action='invite_link_made'`))).toEqual([{actor_id:omar,label:joiner.name,agents:[seo]}]);

 // A link preview fetches the page with a GET, as WhatsApp's does (#948): the link stays unused.
 const preview=await page.request.get(link,{headers:{'user-agent':'WhatsApp/2.23.20.0'}});
 expect(preview.status()).toBe(200);
 expect((await laneRowsAsync(`select used_at is null unused from public.company_links`))).toEqual([{unused:true}]);

 // The new Person opens the link in a browser of their own, sees the Company and the Role, and joins.
 const fresh=await browser.newContext();
 const person=await fresh.newPage();
 const requests:string[]=[];
 person.on('request',request=>requests.push(request.url()));
 await person.goto(link);
 await expect(person.getByText('You’re joining PQ Learning as Viewer.')).toBeVisible();
 await expect(person.getByText('Omar invited you.')).toBeVisible();
 await expect(person.getByText('Agents you’ll see: SEO.')).toBeVisible();
 await expect(person.getByLabel('Your name')).toHaveValue(joiner.name);
 await expect(person.getByText('Use at least 10 characters.')).toBeVisible();
 expect((await laneRowsAsync(`select used_at is null unused from public.company_links`))).toEqual([{unused:true}]);
 await join(person,joiner);
 await expect(person).toHaveURL(/\/c\/pq-learning\/(?:chat|team\/[0-9a-f-]{36})$/);
 // The landing is Lead's Team chat (#3701), which these Agents, rows with no Engine behind them, cannot open: the panel
 // is read on All conversations, a page drawn without the Engine.
 await person.goto('/c/pq-learning/conversations');
 await expect(names(person)).toHaveText(['Lead','SEO']);
 // No request address ever carried the secret.
 expect(requests.filter(url=>url.includes(secret))).toEqual([]);
 const [member]=(await laneRowsAsync(`select m.role,p.name,m.person_id from public.members m join public.people p on p.id=m.person_id join auth.users u on u.id=m.person_id where m.company_id='${company}' and u.email='${joiner.email}'`));
 expect(member).toMatchObject({role:'viewer',name:joiner.name});
 expect((await laneRowsAsync(`select used_by from public.company_links`))).toEqual([{used_by:member.person_id}]);
 expect((await laneRowsAsync(`select actor_id,person_id,details->>'label' label,details->'agents' agents from public.company_log where action='invite_link_used'`))).toEqual([{actor_id:member.person_id,person_id:member.person_id,label:joiner.name,agents:[seo]}]);
 // The Activity log names the Agent the link gives after its Role, on the line for the link and the one for the join.
 await page.goto('/c/pq-learning/log');
 for(const act of ['made an invite link for','joined with the invite link for'])
  await expect(page.locator('.lg-body').filter({has:page.locator('.lg-act',{hasText:act})}).locator('.lg-change')).toHaveText('Viewer · sees SEO');

 // Opened again by the person it brought in, it says so and leads to their Company.
 await person.goto(link);
 await expect(person.getByText('You already joined with this link.')).toBeVisible();
 await person.getByRole('link',{name:'Home'}).click();
 await expect(person).toHaveURL(/\/c\/pq-learning\//);

 // The same link a second time is refused, opened or sent, and makes nobody.
 const late=await (await browser.newContext()).newPage();
 await late.goto(link);
 await expect(late.getByRole('main').getByRole('alert')).toHaveText('This link no longer works. If you joined with it, sign in. If not, ask your Administrator for a new one.');
 await expect(late.getByLabel('Your name')).toHaveCount(0);
 await expect(late.getByText(/invited you/)).toHaveCount(0);
 await expect(late.getByText(/Agents you’ll see/)).toHaveCount(0);
 const again=await late.request.post('/join/submit',{form:{code:secret,name:'Late',email:'late-950@example.test',password:'late-person-password',confirm:'late-person-password'},maxRedirects:0});
 expect(again.status()).toBe(410);
 expect((await laneRowsAsync(`select count(*)::int n from auth.users where email='late-950@example.test'`))).toEqual([{n:0}]);
 await fresh.close();
});

// #952: a Person who already has an account signs in on the link page instead of making a second one, and joins with the
// link's Role and Agents. The link is spent once.
test('a Person with an account signs in on the link page, joins with the link’s Role and Agents, and uses it up',async({browser})=>{
 const secret=randomBytes(32).toString('hex');
 await query(`insert into public.company_links(company_id,kind,secret_hash,made_by,label,role,ends_at) values ('${company}','invite','${hash(secret)}','${omar}','Existing account','viewer',now()+interval '7 days')`);
 await query(`insert into public.company_link_agents(company_id,link_id,agent_id) select '${company}',id,'${ads}' from public.company_links where secret_hash='${hash(secret)}'`);
 const fresh=await browser.newContext();
 const person=await fresh.newPage();
 try {
  await person.goto(`/join#code=${secret}`);
  await expect(person.getByText('You’re joining PQ Learning as Viewer.')).toBeVisible();
  await person.getByRole('button',{name:'I already have an account'}).click();
  await person.getByLabel('Email',{exact:true}).fill(existing.email);
  await person.getByLabel('Password',{exact:true}).fill(existing.password);
  await person.getByRole('button',{name:'Sign in and join'}).click();
  await expect(person).toHaveURL(/\/c\/pq-learning\/(?:chat|team\/[0-9a-f-]{36})$/);
  await person.goto('/c/pq-learning/conversations');
  await expect(names(person)).toHaveText(['Lead','Meta Ads']);
  expect((await laneRowsAsync(`select m.role,p.name,m.person_id from public.members m join public.people p on p.id=m.person_id join auth.users u on u.id=m.person_id where m.company_id='${company}' and u.email='${existing.email}'`)))
   .toMatchObject([{role:'viewer',name:existing.name}]);
  expect((await laneRowsAsync(`select used_by from public.company_links where secret_hash='${hash(secret)}'`))).toEqual([{used_by:existing.id}]);
  expect((await laneRowsAsync(`select actor_id,person_id,details->>'label' label from public.company_log where action='invite_link_used' and person_id='${existing.id}'`)))
   .toEqual([{actor_id:existing.id,person_id:existing.id,label:'Existing account'}]);
 } finally { await fresh.close(); }
});

// #952 (#775): an existing Member who signs in on a link keeps their Role and Agents, and the link is left unused. While
// signed in, opening that link again says so without showing the form.
test('an existing Member who opens a link keeps their Role and Agents, and the link is left unused',async({browser})=>{
 const secret=randomBytes(32).toString('hex');
 await query(`insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${manager}','${ads}') on conflict do nothing`);
 await query(`insert into public.company_links(company_id,kind,secret_hash,made_by,label,role,ends_at) values ('${company}','invite','${hash(secret)}','${omar}','Existing member','contributor',now()+interval '7 days')`);
 await query(`insert into public.company_link_agents(company_id,link_id,agent_id) select '${company}',id,'${seo}' from public.company_links where secret_hash='${hash(secret)}'`);
 const fresh=await browser.newContext();
 const person=await fresh.newPage();
 try {
  await person.goto(`/join#code=${secret}`);
  await expect(person.getByText('You’re joining PQ Learning as Contributor.')).toBeVisible();
  await person.getByRole('button',{name:'I already have an account'}).click();
  await person.getByLabel('Email',{exact:true}).fill('manager@example.com');
  await person.getByLabel('Password',{exact:true}).fill(seededPassword);
  await person.getByRole('button',{name:'Sign in and join'}).click();
  await expect(person).toHaveURL(/\/join#code=/);
  await expect(person.getByText('You’re already a Member of this Company. Your Role and Agents stay as they are.')).toBeVisible();
  expect((await laneRowsAsync(`select role from public.members where company_id='${company}' and person_id='${manager}'`))).toEqual([{role:'manager'}]);
  expect((await laneRowsAsync(`select agent_id from public.member_agent_access where company_id='${company}' and person_id='${manager}'`))).toEqual([{agent_id:ads}]);
  expect((await laneRowsAsync(`select used_at is null unused from public.company_links where secret_hash='${hash(secret)}'`))).toEqual([{unused:true}]);
  // Signed in now, opening the same link says so at once and still spends nothing.
  await person.goto(`/join#code=${secret}`);
  await expect(person.getByText('You’re already a Member of this Company. Your Role and Agents stay as they are.')).toBeVisible();
  await expect(person.getByLabel('Your name')).toHaveCount(0);
  expect((await laneRowsAsync(`select used_at is null unused from public.company_links where secret_hash='${hash(secret)}'`))).toEqual([{unused:true}]);
 } finally { await fresh.close(); }
});

test('two sends of one link at the same moment: one Person joins and the other is refused with no account left behind',async({page})=>{
 const secret=randomBytes(32).toString('hex');
 await query(`insert into public.company_links(company_id,kind,secret_hash,made_by,label,role,ends_at) values ('${company}','invite','${hash(secret)}','${omar}','Race','contributor',now()+interval '7 days')`);
 const send=(n:number)=>page.request.post('/join/submit',{form:{code:secret,name:`Racer ${n}`,email:`racer-${n}-950@example.test`,password:'racer-person-password',confirm:'racer-person-password'},maxRedirects:0});
 const answers=await Promise.all([send(1),send(2)]);
 expect(answers.map(answer=>answer.status()).sort()).toEqual([303,410]);
 expect((await laneRowsAsync(`select count(*)::int n from auth.users where email like 'racer-%-950@example.test'`))).toEqual([{n:1}]);
 expect((await laneRowsAsync(`select count(*)::int n from public.members m join auth.users u on u.id=m.person_id where m.company_id='${company}' and u.email like 'racer-%-950@example.test'`))).toEqual([{n:1}]);
});

test('pending links list their label, Role, maker and end; Cancel stops one at once; a cancelled or ended link opens the clear page; a new link for the same Person after one is cancelled joins',async({page,browser})=>{
 const mona={name:'Mona Adel',email:'mona-951@example.test',password:'mona-adel-password'};
 await signIn(page,'omar@example.com','/c/pq-learning/work/kanban');
 const dialog=await openTeam(page);
 // The table lists every link still waiting, each under its label: after the earlier tests, the one the existing Member
 // opened and left unused. The table is drawn only once its read answers, so the count is taken after it: a count taken
 // before passed with none while the read was on its way (#1348).
 await expect(dialog.getByRole('table')).toBeVisible();
 const waiting=(await laneRowsAsync(`select label from public.company_links where company_id='${company}' and kind='invite' and used_at is null and cancelled_at is null and ends_at>now()`)).map(link=>String(link.label));
 // The rows say what they are once, above the first of them, with who made them (#4462).
 if(waiting.length) await expect(dialog.getByRole('row',{name:'Invite links · Made by Omar'})).toHaveCount(1);
 await expect(dialog.getByRole('button',{name:/^Cancel .+ invite link$/})).toHaveCount(waiting.length);
 for(const label of waiting) await expect(dialog.getByRole('button',{name:`Cancel ${label}’s invite link`})).toBeVisible();
 const first=await makeLink(page,dialog,'Mona Adel','viewer','SEO');
 // The made panel closes, and the table lists the link with its label, Role, maker and end.
 await dialog.locator('section[aria-labelledby="lnk-h"]').getByRole('button',{name:'Done'}).click();
 const row=dialog.getByRole('row').filter({hasText:'Mona Adel'});
 await expect(row).toHaveCount(1);
 await expect(row).toContainText('Viewer');
 await expect(row).toContainText('Agents: SEO');
 await expect(row).toContainText(/Ends \w{3} \d{1,2}/);
 await expect(dialog.getByRole('row',{name:'Invite links · Made by Omar'})).toHaveCount(1);
 // Cancel stops it at once, takes it out of the table and is written in the Company log.
 await row.getByRole('button',{name:'Cancel Mona Adel’s invite link'}).click();
 await expect(page.getByText('The invite link for Mona Adel was cancelled.')).toBeVisible();
 await expect(dialog.getByRole('row').filter({hasText:'Mona Adel'})).toHaveCount(0);
 expect((await laneRowsAsync(`select count(*)::int n from public.company_links where label='Mona Adel' and cancelled_at is not null and used_at is null`))).toEqual([{n:1}]);
 expect((await laneRowsAsync(`select actor_id,details->>'label' label,details->>'role' role from public.company_log where action='invite_link_cancelled'`))).toEqual([{actor_id:omar,label:'Mona Adel',role:'viewer'}]);
 // The Person holding it is told what to do, and a send is refused without making an account.
 const secret=first.split('#code=')[1];
 const dead=await (await browser.newContext()).newPage();
 await dead.goto(first);
 await expect(dead.getByRole('main').getByRole('alert')).toHaveText(refusedPage);
 await expect(dead.getByLabel('Your name')).toHaveCount(0);
 const refused=await dead.request.post('/join/submit',{form:{code:secret,name:'Mona',email:`late-${mona.email}`,password:mona.password,confirm:mona.password},maxRedirects:0});
 expect(refused.status()).toBe(410);
 expect((await laneRowsAsync(`select count(*)::int n from auth.users where email='late-${mona.email}'`))).toEqual([{n:0}]);
 // A link past its 7 days is refused the same way, its page saying so too.
 const ended=randomBytes(32).toString('hex');
 await query(`insert into public.company_links(company_id,kind,secret_hash,made_by,label,role,created_at,ends_at) values ('${company}','invite','${hash(ended)}','${omar}','Mona Adel','viewer',now()-interval '8 days',now()-interval '1 day')`);
 await dead.goto(`${new URL(first).origin}/join#code=${ended}`);
 await expect(dead.getByRole('main').getByRole('alert')).toHaveText(refusedPage);
 await expect(dead.getByLabel('Your name')).toHaveCount(0);
 const late=await dead.request.post('/join/submit',{form:{code:ended,name:'Mona',email:`late-${mona.email}`,password:mona.password,confirm:mona.password},maxRedirects:0});
 expect(late.status()).toBe(410);
 expect((await laneRowsAsync(`select count(*)::int n from auth.users where email='late-${mona.email}'`))).toEqual([{n:0}]);
 // An old email invitation's link ends on the same signed-out page, with its name.
 await dead.goto('/auth/accept?token_hash=ended&type=invite');
 await expect(dead).toHaveTitle(/Join your team/);
 await expect(dead.getByRole('main').getByRole('heading',{name:'Join your team'})).toBeVisible();
 await expect(dead.getByRole('main').getByRole('alert')).toHaveText(refusedPage);
 await expect(dead.getByRole('link',{name:'Back to sign in'})).toBeVisible();
 // The Administrator makes a new link for the same Person after the cancelled one, and it works.
 const second=await makeLink(page,dialog,'Mona Adel','viewer','SEO');
 expect(second).not.toBe(first);
 await dialog.locator('section[aria-labelledby="lnk-h"]').getByRole('button',{name:'Done'}).click();
 await expect(dialog.getByRole('row').filter({hasText:'Mona Adel'})).toHaveCount(1);
 // #3993's live poll redraws this open table once Mona joins, which would remove the stale Cancel the #3401 press
 // below checks; keep this tab hidden until that press is made.
 await page.evaluate(()=>{ Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'}); document.dispatchEvent(new Event('visibilitychange')); });
 const fresh=await browser.newContext();
 const person=await fresh.newPage();
 await person.goto(second);
 await expect(person.getByText('You’re joining PQ Learning as Viewer.')).toBeVisible();
 await join(person,mona);
 await expect(person).toHaveURL(/\/c\/pq-learning\/(?:chat|team\/[0-9a-f-]{36})$/);
 // The landing is Lead's Team chat (#3701), which these Agents, rows with no Engine behind them, cannot open: the panel
 // is read on All conversations, a page drawn without the Engine.
 await person.goto('/c/pq-learning/conversations');
 await expect(names(person)).toHaveText(['Lead','SEO']);
 await fresh.close();
 // #3401: the Administrator's table, still open, lists the link she has just used. Cancel on it says she already joined,
 // never that it was cancelled; nothing is cancelled nor logged, and the redraw shows her as a Member.
 const stale=dialog.getByRole('row').filter({hasText:'Mona Adel'});
 await stale.getByRole('button',{name:'Cancel Mona Adel’s invite link'}).click();
 await expect(page.getByText('Mona Adel already joined with this link.')).toBeVisible();
 await expect(page.getByText('The invite link for Mona Adel was cancelled.')).toHaveCount(0);
 await expect(stale.getByRole('button',{name:'Cancel Mona Adel’s invite link'})).toHaveCount(0);
 expect((await laneRowsAsync(`select count(*)::int n from public.company_log where action='invite_link_cancelled'`))).toEqual([{n:1}]);
 expect((await laneRowsAsync(`select cancelled_at is null kept from public.company_links where secret_hash='${hash(second.split('#code=')[1])}'`))).toEqual([{kept:true}]);
 await page.evaluate(()=>{ Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'visible'}); document.dispatchEvent(new Event('visibilitychange')); });
 // The used link leaves the list and the Person shows as a Member.
 const again=await openTeam(page);
 const member=again.getByRole('row').filter({hasText:'Mona Adel'});
 await expect(member).toHaveCount(1);
 await expect(member).toContainText('Viewer');
 await expect(member.getByRole('button',{name:'Cancel Mona Adel’s invite link'})).toHaveCount(0);
 expect((await laneRowsAsync(`select m.role,p.name from public.members m join public.people p on p.id=m.person_id join auth.users u on u.id=m.person_id where m.company_id='${company}' and u.email='${mona.email}'`))).toMatchObject([{role:'viewer',name:'Mona Adel'}]);
 expect((await laneRowsAsync(`select used_at is not null used from public.company_links where secret_hash='${hash(second.split('#code=')[1])}'`))).toEqual([{used:true}]);
});

test('a Company worked alone lists its pending Invite link in Members settings, cancels it there, and a link made in settings joins the list at once',async({page})=>{
 const soloCompany='10000000-0000-0000-0000-000000000002', solo='pq-consultations';
 await query(`insert into public.member_invitations(company_id,email,role,created_at,ended_at) values ('${soloCompany}','ended-953@example.test','viewer',now()-interval '2 days',now()-interval '1 day')`);
 await query(`do $$ begin
   update public.companies set work_mode='alone' where id='${soloCompany}';
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile)
    values ('${id(20)}','${soloCompany}','${id(21)}','SEO',false,'team-seo') on conflict (id) do nothing;
  end $$;`);
 await signIn(page,'omar@example.com',`/c/${solo}/home`);
 const dialog=await openTeam(page);
 // An email invitation left pending at the release is ended, and a Company worked alone is told so before it makes a link.
 await expect(dialog.getByRole('heading',{name:'Email invite ended'})).toBeVisible();
 const ended=dialog.getByRole('list',{name:'Email invite ended'});
 await expect(ended.getByText('Viewer · ended-953@example.test')).toBeVisible();
 const first=await makeLink(page,dialog,'Solo Person','viewer','SEO');
 expect(first).toMatch(/\/join#code=[a-f0-9]{64}$/);
 await dialog.locator('section[aria-labelledby="lnk-h"]').getByRole('button',{name:'Done'}).click();
 const list=dialog.getByRole('list',{name:'Invite links'});
 await expect(list).toHaveCount(1);
 await expect(list).toContainText('Solo Person');
 await expect(list).toContainText('Agents: SEO');
 await expect(dialog.getByText('Made by Omar')).toBeVisible();
 await list.getByRole('button',{name:'Cancel Solo Person’s invite link'}).click();
 await expect(page.getByText('The invite link for Solo Person was cancelled.')).toBeVisible();
 await expect(dialog.getByRole('list',{name:'Invite links'})).toHaveCount(0);
 // Read again at its address, Members settings shows the same list and cancels the link again.
 await makeLink(page,dialog,'Solo Person','viewer','SEO');
 await dialog.locator('section[aria-labelledby="lnk-h"]').getByRole('button',{name:'Done'}).click();
 await page.goto(`/c/${solo}/settings?section=members`);
 const settingsList=page.getByRole('list',{name:'Invite links'});
 await expect(settingsList).toHaveCount(1);
 await expect(settingsList).toContainText('Solo Person');
 await settingsList.getByRole('button',{name:'Cancel Solo Person’s invite link'}).click();
 await expect(page.getByText('The invite link for Solo Person was cancelled.')).toBeVisible();
 await expect(page.getByRole('list',{name:'Invite links'})).toHaveCount(0);
 // A link made right here in Members settings joins the pending list above it at once.
 await page.getByRole('button',{name:'Make an invite link'}).click();
 await page.locator('#lnk-label').fill('Settings Person');
 await page.locator('#lnk-role').selectOption('viewer');
 await page.getByRole('switch',{name:'SEO',exact:true}).click();
 await page.getByRole('button',{name:'Make link'}).click();
 await expect(page.getByRole('textbox',{name:'Invite link for Settings Person'})).toHaveValue(/\/join#code=[a-f0-9]{64}$/);
 await page.locator('section[aria-labelledby="lnk-h"]').getByRole('button',{name:'Done'}).click();
 const made=page.getByRole('list',{name:'Invite links'});
 await expect(made).toContainText('Settings Person');
 await made.getByRole('button',{name:'Cancel Settings Person’s invite link'}).click();
 await expect(page.getByText('The invite link for Settings Person was cancelled.')).toBeVisible();
 await expect(page.getByRole('list',{name:'Invite links'})).toHaveCount(0);
 expect((await laneRowsAsync(`select count(*)::int n from public.company_links where company_id='${soloCompany}' and label in ('Solo Person','Settings Person') and cancelled_at is not null and used_at is null`))).toEqual([{n:3}]);
});

// #966: ending an email invitation (#953) leaves the Auth account it made, unconfirmed, without a password and never
// signed in. The join page's create-account step takes that unused account over with the typed password, so the same
// email joins through the Invite link made to replace the invitation; nothing is deleted. Any account someone has used,
// or one in a Company, is still refused and left exactly as it was, and a spent or cancelled link changes nothing.
test('an ended email invitee joins with the same email through an Invite link, taking over the unused account; a used account is still refused',async({browser,page})=>{
 const shell={id:id(30),name:'Samir Fawzy',email:'samir-966@example.test',password:'samir-fawzy-password'};
 const used=[
  {id:id(31),email:'password-966@example.test',password:`extensions.crypt('a-password-966',extensions.gen_salt('bf'))`,confirmed:'null',signedIn:'null'},
  {id:id(32),email:'confirmed-966@example.test',password:`''`,confirmed:'now()',signedIn:'null'},
  {id:id(33),email:'signed-in-966@example.test',password:`''`,confirmed:'null',signedIn:'now()'},
  {id:id(34),email:'removed-966@example.test',password:`''`,confirmed:'null',signedIn:'null'},
  {id:id(35),email:'member-966@example.test',password:`''`,confirmed:'null',signedIn:'null'},
 ];
 const account=(person:string,email:string,password:string,confirmed:string,signedIn:string)=>`
  insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,last_sign_in_at,invited_at,confirmation_token,confirmation_sent_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data,email_change,email_change_token_new,recovery_token) values
   ('00000000-0000-0000-0000-000000000000','${person}','authenticated','authenticated','${email}',${password},${confirmed},${signedIn},now(),md5('${person}'),now(),now(),now(),'{"provider":"email","providers":["email"]}','{}','','','');
  insert into auth.identities(id,user_id,identity_data,provider,provider_id,created_at,updated_at)
   values ('${person}','${person}',jsonb_build_object('sub','${person}','email','${email}'),'email','${person}',now(),now());`;
 await query(`do $$ begin
  ${account(shell.id,shell.email,`''`,'null','null')}
  ${used.map(u=>account(u.id,u.email,u.password,u.confirmed,u.signedIn)).join('\n')}
  insert into public.people(id,name) values ('${used[3].id}','Removed 966');
  insert into public.members(company_id,person_id,role,removed_at) values ('${company}','${used[3].id}','viewer',now());
  insert into public.people(id,name) values ('${used[4].id}','Member 966');
  insert into public.members(company_id,person_id,role) values ('10000000-0000-0000-0000-000000000003','${used[4].id}','viewer');
 end $$;`);
 const link=async (label:string,extra='')=>{
  const secret=randomBytes(32).toString('hex');
  await query(`insert into public.company_links(company_id,kind,secret_hash,made_by,label,role,ends_at${extra?',cancelled_at':''}) values ('${company}','invite','${hash(secret)}','${omar}','${label}','contributor',now()+interval '7 days'${extra?`,${extra}`:''})`);
  await query(`insert into public.company_link_agents(company_id,link_id,agent_id) select '${company}',id,'${ads}' from public.company_links where secret_hash='${hash(secret)}'`);
  return secret;
 };
 const row=async (person:string)=>(await laneRowsAsync(`select row_to_json(u)::jsonb row from auth.users u where id='${person}'`))[0];
 const send=(secret:string,email:string)=>page.request.post('/join/submit',{form:{code:secret,name:'Someone',email,password:shell.password,confirm:shell.password},maxRedirects:0});

 // An account someone has used, or that belongs to a Company, keeps today's refusal and is left exactly as it was.
 const open=await link('Used accounts');
 for(const {id:person,email} of used) {
  const before=await row(person);
  const answer=await send(open,email);
  expect(answer.status(),email).toBe(303);
  expect(answer.headers().location,email).toContain('invalid=emailTaken');
  expect(await row(person),email).toEqual(before);
 }
 expect((await laneRowsAsync(`select used_at is null unused from public.company_links where secret_hash='${hash(open)}'`))).toEqual([{unused:true}]);
 // A spent or cancelled link changes nothing on the unused account.
 const before=await row(shell.id);
 for(const secret of [await link('Cancelled','now()'),open]) {
  if(secret===open) await query(`update public.company_links set used_at=now() where secret_hash='${hash(open)}'`);
  expect((await send(secret,shell.email)).status()).toBe(410);
  expect(await row(shell.id)).toEqual(before);
 }

 // The ended invitee opens their new link and joins with the same email: the unused account is theirs now, signed in
 // with the password they typed, a Member with the link's Role and Agents. No account is made or deleted.
 const secret=await link(shell.name);
 const fresh=await browser.newContext();
 const person=await fresh.newPage();
 try {
  await person.goto(`/join#code=${secret}`);
  await expect(person.getByText('You’re joining PQ Learning as Contributor.')).toBeVisible();
  await join(person,shell);
  await expect(person).toHaveURL(/\/c\/pq-learning\/(?:chat|team\/[0-9a-f-]{36})$/);
  await person.goto('/c/pq-learning/conversations');
  await expect(names(person)).toHaveText(['Lead','Meta Ads']);
  expect((await laneRowsAsync(`select id,email_confirmed_at is not null confirmed,encrypted_password<>'' has_password,last_sign_in_at is not null signed_in from auth.users where lower(email)='${shell.email}'`)))
   .toEqual([{id:shell.id,confirmed:true,has_password:true,signed_in:true}]);
  expect((await laneRowsAsync(`select m.role,p.name from public.members m join public.people p on p.id=m.person_id where m.company_id='${company}' and m.person_id='${shell.id}' and m.removed_at is null`)))
   .toEqual([{role:'contributor',name:shell.name}]);
  expect((await laneRowsAsync(`select used_by from public.company_links where secret_hash='${hash(secret)}'`))).toEqual([{used_by:shell.id}]);
  // The link is spent: sending it again is refused.
  expect((await send(secret,'another-966@example.test')).status()).toBe(410);
  // Every account this test began with is still there.
  expect((await laneRowsAsync(`select count(*)::int n from auth.users where id in ('${[shell,...used].map(u=>u.id).join("','")}')`))).toEqual([{n:6}]);
 } finally { await fresh.close(); }
 // The password they chose signs them in again.
 const again=await (await browser.newContext()).newPage();
 await signIn(again,shell.email,'/c/pq-learning/home',shell.password);
 await expect(again).toHaveURL(/\/c\/pq-learning\/home$/);
});

// #3466: a refused send keeps the name and email the person typed, and never the password.
test('the join form keeps the typed name and email after the email is taken, the password is short or the passwords differ',async({browser})=>{
 const secret=randomBytes(32).toString('hex');
 await query(`insert into public.company_links(company_id,kind,secret_hash,made_by,label,role,ends_at) values ('${company}','invite','${hash(secret)}','${omar}','Hana 3466','contributor',now()+interval '7 days')`);
 const fresh=await browser.newContext();
 const person=await fresh.newPage();
 try {
  await person.goto(`/join#code=${secret}`);
  await expect(person.getByText('You’re joining PQ Learning as Contributor.')).toBeVisible();
  for(const [typed,refusal] of [
   [{name:'Hana Adel',email:existing.email,password:'hana-adel-password'},'This email already has an account. Sign in with it, or use another email.'],
   [{name:'Hana Adel',email:'hana-3466@example.test',password:'nine-char'},'Use at least 10 characters.'],
   [{name:'Hana Adel',email:'hana-3466@example.test',password:'hana-adel-password',confirm:'hana-adel-passwort'},'The passwords don’t match.'],
  ] as const) {
   await join(person,typed);
   await expect(person.getByRole('main').getByRole('alert')).toHaveText(refusal);
   await expect(person.getByLabel('Your name')).toHaveValue(typed.name);
   await expect(person.getByLabel('Email')).toHaveValue(typed.email);
   await expect(person.getByLabel('Password',{exact:true})).toHaveValue('');
   expect(person.url()).not.toContain(typed.password);
  }
  expect((await laneRowsAsync(`select used_at is null unused from public.company_links where secret_hash='${hash(secret)}'`))).toEqual([{unused:true}]);
 } finally { await fresh.close(); }
});

// #3993: an open Members table shows a join without a reload, and tells the Administrator who made the link.
test('an open Members table shows a join without a reload and tells the Administrator who made the link',async({page,browser})=>{
 const stamp=Date.now(), label=`Live Join ${stamp}`, email=`live-${stamp}@example.test`;
 await signIn(page,'omar@example.com','/c/pq-learning/settings?section=members');
 const overlay=page.getByRole('main',{name:'Settings'});
 const link=await makeLink(page,overlay,label,'viewer','SEO');
 await overlay.locator('section[aria-labelledby="lnk-h"]').getByRole('button',{name:'Done'}).click();
 const pending=overlay.locator('.ta-table tbody tr').filter({hasText:label}).filter({has:page.getByRole('button',{name:`Cancel ${label}’s invite link`})});
 await expect(pending).toContainText('Agents: SEO');
 await page.evaluate(()=>{ (window as unknown as {__open?:boolean}).__open=true; });

 const fresh=await browser.newContext(); const person=await fresh.newPage();
 try {
  await person.goto(link);
  await expect(person.getByLabel('Your name')).toHaveValue(label);
  await join(person,{name:label,email,password:'live-join-password'});
  await expect(person).toHaveURL(/\/c\/pq-learning\/(?:chat|team\/[0-9a-f-]{36})$/);
 } finally { await fresh.close(); }

 await expect(page.locator('.toast')).toHaveText(`${label} joined as Viewer.`,{timeout:20000});
 await expect(overlay.locator('.ta-table tbody tr.ta-member').filter({hasText:label})).toContainText('Viewer',{timeout:20000});
 await expect(pending).toHaveCount(0);
 expect(await page.evaluate(()=> (window as unknown as {__open?:boolean}).__open)).toBe(true);
});

// The link is made and the answer that carries it is lost: made again from the same form it is the same link, shown now,
// never a second one beside a link nobody has seen.
test('a link whose answer was lost is shown when it is made again, and is made once',async({page,clientErrors})=>{
 clientErrors.expect({source:'server-action'}); // the action whose answer is dropped here
 const label='Lost Answer';
 const made=async()=>(await laneRowsAsync(`select role,secret_hash from public.company_links where label='${label}'`));
 await signIn(page,'omar@example.com','/c/pq-learning/work/kanban');
 const dialog=await openTeam(page);
 await dialog.getByRole('button',{name:'Make an invite link'}).click();
 await page.locator('#lnk-label').fill(label);
 await loseNextAnswer(page);
 await dialog.getByRole('button',{name:'Make link'}).click();
 await expect(dialog.getByText('Couldn’t make the link. Try again.')).toBeVisible();
 expect(await made()).toHaveLength(1);
 await dialog.getByRole('button',{name:'Make link'}).click();
 const field=dialog.getByRole('textbox',{name:`Invite link for ${label}`});
 await expect(field).toHaveValue(/\/join#code=[a-f0-9]{64}$/);
 expect(await made()).toEqual([{role:'contributor',secret_hash:hash((await field.inputValue()).split('#code=')[1])}]);
});
