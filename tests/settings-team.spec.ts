import { test, expect, freshSeed, laneRowsAsync, type Page, laneRunAsync as query } from './fresh-seed';
import { signIn, openNavigation } from './sign-in';
import {openedMember,openedRow} from './opened-row';

// #187, #3418: Team, which Agents each Member works with, in Settings › Members for an Owner and a Manager only (the
// account menu's Team dialog is gone, #3418). A switch turned there is read by the second Member's sidebar; the Owner
// makes Invite links from it (#950) and adds a Person from another Company they administer (#952), and a Manager has no
// way to do either. The rows behind the table are proven in supabase/tests/member_agent_visibility.sql.
const company='10000000-0000-0000-0000-000000000001';
const aleem='10000000-0000-0000-0000-000000000003';
const omar='20000000-0000-0000-0000-000000000001';
const id=(n:number)=>`67000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
const [lead,ads]=[1,2].map(n=>id(10+n));
// #952: a Person in another Company Omar administers, and one in a Company he does not.
const mona=id(30), outsider=id(31);
const names=(page:Page)=>page.locator('.sidebar .agent-tile .agent-tile__name');

test.describe.configure({mode:'serial'});
test.beforeAll(async ({},testInfo)=>{
 freshSeed(testInfo);
 await query(`do $$ begin
  update public.people set language='en' where id in ('${omar}','20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000004');
  delete from public.member_agent_access where company_id='${company}';
  delete from public.member_invitations where company_id='${company}';
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
   ('${lead}','${company}','${id(1)}','Lead',true,'co-${company.replaceAll('-','')}'),
   ('${ads}','${company}','${id(2)}','Meta Ads',false,'team-ads')
  on conflict (id) do nothing;
  insert into public.company_engines(id,address,key_encrypted) values ('${id(90)}','http://127.0.0.1:8642','seed');
  insert into public.companies(id,slug,name,engine_id) values ('19000000-0000-0000-0000-000000000952','elsewhere-952','Elsewhere','${id(90)}');
  insert into auth.users(id,email) values ('${mona}','mona-952@example.test'),('${outsider}','outsider-952@example.test');
  insert into public.people(id,name) values ('${mona}','Mona Selim'),('${outsider}','Outsider');
  insert into public.members(company_id,person_id,role) values ('${aleem}','${mona}','contributor'),('19000000-0000-0000-0000-000000000952','${outsider}','owner');
 end $$;`);
});

// Opens Settings › Members, where the Team table is, as the sidebar's gear and the Members row do.
async function openTeam(page:Page) {
 await page.goto('/c/rs-learning/settings?section=members');
 const dialog=page.getByRole('main',{name:'Settings'});
 await expect(dialog.locator('.ta-table')).toBeVisible();
 return {dialog};
}

test('the Owner turns a switch in Settings › Members: Settings reads it again and the second Member sees that Agent in the sidebar',async({page,browser})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/work/kanban');
 const {dialog}=await openTeam(page);
 const row=dialog.locator('.ta-table tbody tr').filter({hasText:'مراجع'});
 await openedRow(row);
 await expect(row.getByText('Shown to all').first()).toBeVisible();
 await expect(row.getByRole('switch',{name:'مراجع · Lead'})).toHaveCount(0);
 const toggle=row.getByRole('switch',{name:'مراجع · Meta Ads'});
 await expect(toggle).toHaveAttribute('aria-checked','false');
 const administrator=await openedMember(dialog,'عمر');
 await expect(administrator.getByText('Administrators see every agent')).toBeVisible();
 await toggle.click();
 await expect(page.locator('.toast')).toHaveText('Meta Ads now shows for مراجع');
 await expect(toggle).toHaveAttribute('aria-checked','true');
 await expect(toggle).toBeEnabled();

 // The same switch, read again after the change; the Owner's add from another Company is there too (#952).
 await page.reload();
 const settingsTable=page.getByRole('main',{name:'Settings'}).locator('.ta-table');
 const inSettings=settingsTable.locator('tbody tr').filter({hasText:'مراجع'}).getByRole('switch',{name:'مراجع · Meta Ads'});
 await openedMember(page.getByRole('main',{name:'Settings'}),'مراجع');
 await expect(inSettings).toHaveAttribute('aria-checked','true');
 await expect(page.getByRole('main',{name:'Settings'}).getByRole('button',{name:'Add someone from another company'})).toBeVisible();

 // The second Member finds the Agent in their sidebar.
 const context=await browser.newContext(); const member=await context.newPage();
 try {
  await signIn(member,'reviewer@example.com','/c/rs-learning/chat');
  await openNavigation(member);
  await expect(names(member)).toHaveText(['Lead','Meta Ads']);
 } finally { await context.close(); }

 // Hidden again, with the same table and the other toast; the Member's sidebar then has Lead alone.
 await inSettings.click();
 await expect(page.locator('.toast')).toHaveText('Meta Ads is hidden from مراجع');
 await expect(inSettings).toHaveAttribute('aria-checked','false');
});

// #952: the Owner adds a Person who is a Member of another Company they administer, with a Role and Agents and no link;
// a Person from a Company they do not administer is not offered.
test('the Owner adds a Person from another Company they administer, with a Role and an Agent and no link',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/work/kanban');
 const {dialog}=await openTeam(page);
 await dialog.getByRole('button',{name:'Add someone from another company'}).click();
 // The form says the Company they join; the list says the one each comes from (#5463).
 await expect(dialog.getByRole('heading',{name:'Add someone from another company to RS Learning'})).toBeVisible();
 const person=dialog.getByLabel('Person');
 const offered=await person.locator('option').evaluateAll(options=>options.map(option=>({value:(option as HTMLOptionElement).value,text:option.textContent})));
 expect(offered).toEqual([{value:mona,text:'Mona Selim · Aleem'}]);
 expect(offered.some(option=>option.text?.includes('Outsider')),'a Person outside the Administrator’s Companies is not offered').toBe(false);
 await person.selectOption(mona);
 await dialog.locator('#addm-role').selectOption('contributor');
 await dialog.getByRole('switch',{name:'Mona Selim · Meta Ads'}).click();
 await dialog.getByRole('button',{name:'Add member'}).click();
 await expect(page.locator('.toast')).toHaveText('Mona Selim was added to the team.');
 // The table shows the new Member at once, with no link made for her.
 await expect(dialog.locator('.ta-table tbody tr').filter({hasText:'Mona Selim'})).toBeVisible();
 expect((await laneRowsAsync(`select m.role from public.members m join auth.users u on u.id=m.person_id where m.company_id='${company}' and u.email='mona-952@example.test'`))).toEqual([{role:'contributor'}]);
 expect((await laneRowsAsync(`select agent_id from public.member_agent_access where company_id='${company}' and person_id='${mona}'`))).toEqual([{agent_id:ads}]);
 expect((await laneRowsAsync(`select actor_id,person_id,details->>'new_role' new_role from public.company_log where company_id='${company}' and action='member_added' and person_id='${mona}'`)))
  .toEqual([{actor_id:omar,person_id:mona,new_role:'contributor'}]);
 expect((await laneRowsAsync(`select count(*)::int n from public.company_links`))).toEqual([{n:0}]);
});

test('a Manager holds the Team table and can turn a switch, and makes no Invite link',async({page})=>{

 // A Manager's table holds the Agents shown to them, as Settings, Company does (hermes_agents_read): Meta Ads is shown
 // to them here, so its column is theirs to switch for another Member.
 await query(`insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','20000000-0000-0000-0000-000000000002','${ads}') on conflict do nothing`);
 await signIn(page,'manager@example.com','/c/rs-learning/home');
 const {dialog}=await openTeam(page);
 await expect(dialog.locator('.ta-table')).toBeVisible();
 await expect(dialog.getByRole('button',{name:'Make an invite link'})).toHaveCount(0);
 await expect(dialog.locator('#lnk-label')).toHaveCount(0);
 // Adding a Person from another Company is the Administrator's alone (#952).
 await expect(dialog.getByRole('button',{name:'Add someone from another company'})).toHaveCount(0);
 await openedMember(dialog,'عضو');
 const toggle=dialog.locator('.ta-table tbody tr').filter({hasText:'عضو'}).getByRole('switch',{name:'عضو · Meta Ads'});
 await expect(toggle).toHaveAttribute('aria-checked','false');
 await toggle.click();
 await expect(page.locator('.toast')).toHaveText('Meta Ads now shows for عضو');
 await expect(toggle).toHaveAttribute('aria-checked','true');
 await expect(toggle).toBeEnabled();
});

test('a Contributor and a Viewer read the Members with no Team table',async({page})=>{
 for(const email of ['reviewer@example.com','viewer@example.com']) {
  await page.context().clearCookies();
  await signIn(page,email,'/c/rs-learning/settings?section=members');
  const dialog=page.getByRole('main',{name:'Settings'});
  await expect(dialog.locator('.ta-member').first()).toBeVisible();
  await expect(dialog.locator('.ta-table')).toHaveCount(0);
  await expect(dialog.getByRole('switch')).toHaveCount(0);
 }
});

// #4796: last in the file, as it gives RS Learning a second Administrator.
test('the only Administrator is told to name a second, a Manager is not, and the line goes once there are two',async({page,browser})=>{
 const line='You’re the only Administrator.';
 const context=await browser.newContext(); const manager=await context.newPage();
 try {
  await signIn(manager,'manager@example.com','/c/rs-learning/chat');
  await expect((await openTeam(manager)).dialog.getByText(line)).toHaveCount(0);
 } finally { await context.close(); }
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 // A Company of one person has nobody to name.
 await page.goto('/c/rs-consultations/settings?section=members');
 const alone=page.getByRole('main',{name:'Settings'});
 await expect(alone.locator('.ta-table .ta-member')).toHaveCount(1);
 await expect(alone.getByText(line)).toHaveCount(0);
 const {dialog}=await openTeam(page);
 await expect(dialog.getByText(line)).toBeVisible();
 await dialog.getByRole('button',{name:'Change a Role'}).click();
 // The Role control that is already there, on the first other Member's row, which here is the Manager's.
 const row=dialog.locator('[id="member-20000000-0000-0000-0000-000000000002"]'), role=row.getByRole('combobox');
 await expect(role).toBeFocused();
 await role.selectOption('owner');
 await row.getByRole('button',{name:/^Save/}).click();
 await expect(dialog.getByText(line)).toHaveCount(0);
 await expect(row.locator('.ta-role')).toHaveText('Administrator');
});
