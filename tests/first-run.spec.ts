import { test, expect, type Page } from './offline-browser';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { localQuery, localStatement, resetFirstRun } from '../scripts/first-run-db.mjs';
import { signIn } from './sign-in';
import { pageRequests } from './page-quiet';
import { dialogExit, recordDialogExit, dialogRecords, type DialogExitRecord } from './dialog-exit';
import { inbox, serverLogOf } from './lane.mjs';
import { expectDarkContrast } from './contrast';
import { loseNextAnswer } from './lose-answer';

// The install's setup code (playwright.config.ts), as the installer's setup link carries it (issue #50).
const code=process.env.SETUP_CODE!;
const input={name:'First owner',email:'first-owner@example.test',company:'First Company',code,password:'first-owner-password',confirm:'first-owner-password'};
const counts=(baseURL:string)=>localQuery(`select
 (select count(*)::int from auth.users) accounts,
 (select count(*)::int from public.people) people,
 (select count(*)::int from public.companies) companies,
 (select count(*)::int from public.members where role='owner') owners`,baseURL)[0];
test.beforeEach(({baseURL})=>resetFirstRun(baseURL));
// The case that fails a save takes the right to it away: it is back for every other.
const savable='grant execute on function public.choose_work_mode(uuid,text) to authenticated';
test.afterEach(({baseURL})=>localStatement(savable,baseURL));
test.afterEach(async({},testInfo)=>{
 if(testInfo.status===testInfo.expectedStatus) return;
 const log=await readFile(join(process.cwd(),serverLogOf()),'utf8').catch(error=>{
  if(error.code==='ENOENT') return '';
  throw error;
 });
 const lines=log.split(/\r?\n/).filter(line=>/first.run|setup|complete_setup|createUser|server_action_failed/.test(line)).slice(-40);
 if(lines.length) console.log(`[first-run server log]\n${lines.join('\n')}`);
});
test.afterAll(({baseURL})=>resetFirstRun(baseURL,true));

async function fillFirstRun(page:Page,values:typeof input) {
 await page.getByLabel('Your name',{exact:true}).fill(values.name);
 await page.getByLabel('Email',{exact:true}).fill(values.email);
 await page.getByLabel('Password',{exact:true}).fill(values.password);
 await page.getByLabel('Confirm password',{exact:true}).fill(values.confirm);
 await page.getByLabel('Company name',{exact:true}).fill(values.company);
}

test('empty install creates its first person as the Owner of its first company with a password and opens Home signed in, with no email',async({page,baseURL})=>{
 await page.request.delete(inbox);
 await page.goto('/');
 await expect(page).toHaveURL('/first-run');
 // Without the setup link's code the page says where the link comes from and shows no form. Next's route announcer is
 // an alert too, outside the page's main landmark.
 await expect(page.getByRole('main').getByRole('alert')).toHaveText('Open the setup link the installer printed on your server. To see it again, run the installer there.');
 await expect(page.getByLabel('Your name')).toHaveCount(0);
 // The code is in the link's fragment (issue #50): no request the browser makes carries it except the submit body.
 const requests:{url:string,body:string|null}[]=[];
 page.on('request',request=>requests.push({url:request.url(),body:request.postData()}));
 await page.goto(`/first-run#code=${code}`);
 // The form asks no language: the interface is English (ADR 0070).
 await expect(page.locator('select')).toHaveCount(0);
 await fillFirstRun(page,input);
 await page.getByRole('button',{name:'Create and sign in'}).click();
 await expect(page).toHaveURL(/\/c\/first-company-[a-f0-9]{8}\/(?:chat|team\/[0-9a-f-]{36})$/);
 await expect(page.locator('html')).toHaveAttribute('lang','en');
 await expect(page.locator('.chat')).toBeVisible();
 // The rail's Company button names the new Company (#3701: its initial, and its whole name as its title).
 await expect(page.locator('.shell-rail').getByRole('button',{name:'Choose company'})).toHaveAttribute('title',input.company);
 expect(counts(baseURL!)).toEqual({accounts:1,people:1,companies:1,owners:1});
 expect(localQuery(`select p.language,m.role,m.grant_publishing,m.grant_money_figures,m.grant_customer_data,c.name company from public.people p join public.members m on m.person_id=p.id and m.removed_at is null join public.companies c on c.id=m.company_id`,baseURL)).toEqual([{language:'en',role:'owner',grant_publishing:false,grant_money_figures:false,grant_customer_data:false,company:input.company}]);
 // The new Company's days are this browser's: its zone waits for the worker, which this suite runs without an Engine (#4341).
 expect(localQuery('select first_zone from public.companies',baseURL)).toEqual([{first_zone:await page.evaluate(()=>Intl.DateTimeFormat().resolvedOptions().timeZone)}]);
 expect((await page.request.get('/first-run')).status()).toBe(404);
 // Two requests carry it, both in a submit body: the page's check that the code is right, then the submission.
 const carrying=requests.filter(request=>request.url.includes(code) || request.body?.includes(code));
 expect(carrying.map(request=>request.url)).toEqual([`${baseURL}/first-run/submit`,`${baseURL}/first-run/submit`]);
 for(const request of carrying) expect(new URLSearchParams(request.body!).get('code')).toBe(code);
 // The code worked once: after setup the same link and a second submission with it are refused.
 expect((await page.request.get(`/first-run?code=${code}`)).status()).toBe(404);
 expect((await page.request.post('/first-run/submit',{form:{...input,email:'second@example.test'},maxRedirects:0})).status()).toBe(404);
 expect(counts(baseURL!)).toEqual({accounts:1,people:1,companies:1,owners:1});
 // No email step: the local inbox stays empty.
 const mailbox=await (await page.request.get(inbox)).json();
 expect(mailbox.messages ?? []).toHaveLength(0);
});

test('the page shows the form only for the setup link with the right code',async({page,baseURL})=>{
 const needsLink='Open the setup link the installer printed on your server. To see it again, run the installer there.';
 const requests:{url:string,body:string|null}[]=[];
 page.on('request',request=>requests.push({url:request.url(),body:request.postData()}));
 const wrong=['0'.repeat(64),code.slice(0,-1),`${code.slice(0,-1)}${code.endsWith('0')?'1':'0'}`,'not-a-code'];
 for(const fragment of ['','#code=',...wrong.map(value=>`#code=${value}`)]) {
  // A full load for each link, so the previous link's message cannot answer for this one.
  await page.goto('about:blank');
  await page.goto(`/first-run${fragment}`);
  await expect(page.getByRole('main').getByRole('alert'),fragment).toHaveText(needsLink);
  await expect(page.getByLabel('Your name'),fragment).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Create and sign in'}),fragment).toHaveCount(0);
 }
 // A code reaches the server only in one check's body, and the check creates nothing. Bodies are matched on their exact
 // code field: one wrong code is a prefix of the next, so a substring match would count both.
 const checks=(value:string)=>requests.filter(request=>new URLSearchParams(request.body ?? '').get('code')===value);
 for(const value of wrong) {
  expect(requests.filter(request=>request.url.includes(value)).map(request=>request.url),value).toEqual([]);
  const carrying=checks(value);
  expect(carrying.map(request=>request.url),value).toEqual([`${baseURL}/first-run/submit`]);
  expect(Object.fromEntries(new URLSearchParams(carrying[0].body!)),value).toEqual({code:value,check:'1'});
 }
 await page.goto(`/first-run#code=${code}`);
 await expect(page.getByLabel('Your name')).toBeVisible();
 await expect(page.getByRole('button',{name:'Create and sign in'})).toBeVisible();
 await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
 expect(requests.filter(request=>request.url.includes(code)).map(request=>request.url)).toEqual([]);
 expect(checks(code).map(request=>Object.fromEntries(new URLSearchParams(request.body!)))).toEqual([{code,check:'1'}]);
 expect(counts(baseURL!)).toEqual({accounts:0,people:0,companies:0,owners:0});
});

test('a submission with no setup code or a wrong one is refused and creates no account or company',async({request,baseURL})=>{
 const noCode={name:input.name,email:input.email,company:input.company};
 // The page's check is refused the same way, and with the right code it answers without creating anything.
 expect((await request.post('/first-run/submit',{form:{code,check:'1'},maxRedirects:0})).status()).toBe(204);
 for(const form of <Record<string,string>[]>[noCode,{...input,code:'0'.repeat(64)},{...input,code:code.slice(0,-1)},{check:'1'},{code:'0'.repeat(64),check:'1'},{code:code.slice(0,-1),check:'1'}]) {
  const refused=await request.post('/first-run/submit',{form,maxRedirects:0});
  expect(refused.status()).toBe(403);
  expect(await refused.text()).toBe('Open the setup link the installer printed on your server. To see it again, run the installer there.');
 }
 expect(localQuery('select (select count(*)::int from auth.users) accounts, (select count(*)::int from public.companies) companies',baseURL)[0]).toEqual({accounts:0,companies:0});
 expect(counts(baseURL!)).toEqual({accounts:0,people:0,companies:0,owners:0});
});

test('a password shorter than 10 characters is refused with a clear message, and creates nothing',async({page,baseURL})=>{
 const message='Use at least 10 characters.';
 await page.goto(`/first-run#code=${code}`);
 await fillFirstRun(page,{...input,password:'short-pw1',confirm:'short-pw1'});
 await page.getByRole('button',{name:'Create and sign in'}).click();
 await expect(page).toHaveURL(new RegExp(`/first-run\\?invalid=passwordTooShort#code=${code}&`));
 await expect(page.getByRole('alert').filter({hasText:message})).toHaveText(message);
 // Everything else typed is still there, and the password is in no field and not in the address.
 for(const [label,value] of [['Your name',input.name],['Email',input.email],['Company name',input.company],['Password',''],['Confirm password','']]) await expect(page.getByLabel(label,{exact:true})).toHaveValue(value);
 expect(page.url()).not.toContain('short-pw1');
 await fillFirstRun(page,{...input,confirm:'another-password'});
 await page.getByRole('button',{name:'Create and sign in'}).click();
 await expect(page.getByRole('alert').filter({hasText:'The passwords don’t match.'})).toBeVisible();
 expect(counts(baseURL!)).toEqual({accounts:0,people:0,companies:0,owners:0});
});

test('a press with no connection keeps what was typed, and once setup is done elsewhere the page says so and leads in',async({page,context,baseURL})=>{
 await page.goto(`/first-run#code=${code}`);
 await fillFirstRun(page,input);
 await context.setOffline(true);
 await page.getByRole('button',{name:'Create and sign in'}).click();
 await page.waitForURL(url=>url.protocol==='chrome-error:');
 await context.setOffline(false);
 await page.goBack();
 for(const [label,value] of [['Your name',input.name],['Email',input.email],['Company name',input.company]]) await expect(page.getByLabel(label,{exact:true})).toHaveValue(value);
 expect(counts(baseURL!)).toEqual({accounts:0,people:0,companies:0,owners:0});
 // Another tab finishes setup first; this one's press is answered in words, not with a blank page.
 const other=await context.newPage();
 await other.goto(`/first-run#code=${code}`);
 await fillFirstRun(other,input);
 await other.getByRole('button',{name:'Create and sign in'}).click();
 await expect(other).toHaveURL(/\/c\/first-company-/);
 await fillFirstRun(page,{...input,email:'second-tab@example.test'});
 await page.getByRole('button',{name:'Create and sign in'}).click();
 const done=page.getByText('gtmworks is already set up on this server.');
 await expect(done).toBeVisible();
 expect(counts(baseURL!)).toEqual({accounts:1,people:1,companies:1,owners:1});
 // The setup link opened again says the same, and its way in is the Company of the person signed in here.
 await page.goto(`/first-run#code=${code}`);
 await expect(done).toBeVisible();
 await page.getByRole('link',{name:'Sign in'}).click();
 await expect(page).toHaveURL(/\/c\/first-company-/);
});

test('no password appears in the web or worker log or in any public table after sign-up and sign-in',async({page,context,baseURL})=>{
 const marker=`marker-${Date.now()}-pw`;
 await page.goto(`/first-run#code=${code}`);
 await fillFirstRun(page,{...input,password:marker,confirm:marker});
 await page.getByRole('button',{name:'Create and sign in'}).click();
 await expect(page).toHaveURL(/\/c\/first-company-[a-f0-9]{8}\/(?:chat|team\/[0-9a-f-]{36})$/);
 await context.clearCookies();
 await signIn(page,input.email,'/sign-in',marker);
 await expect(page).toHaveURL(/\/c\/first-company-[a-f0-9]{8}\/(?:chat|team\/[0-9a-f-]{36})$/);
 // A wrong attempt that includes the marker goes through the same path and must not be logged either.
 await context.clearCookies();
 await page.goto('/sign-in');
 await page.getByLabel('Email',{exact:true}).fill(input.email);
 await page.getByLabel('Password',{exact:true}).fill(`${marker}-wrong`);
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await expect(page.getByRole('alert').filter({hasText:'Wrong email or password.'})).toBeVisible();
 // The web server and the worker both write to this log (playwright.config.ts, scripts/web.sh).
 const log=await readFile(join(process.cwd(),serverLogOf()),'utf8');
 expect(log.length).toBeGreaterThan(0);
 expect(log.includes(marker)).toBe(false);
 // Every row of every public table, read as text; the check proves itself on a value that is there (the email).
 const tablesWith=(needle:string)=>localQuery(`select t.table_name from information_schema.tables t
  where t.table_schema='public' and t.table_type='BASE TABLE'
  and (xpath('/row/n/text()',query_to_xml(format('select count(*) as n from public.%I r where r::text like %L',t.table_name,'%${needle}%'),false,true,'')))[1]::text::int>0`,baseURL).map(row=>row.table_name);
 expect(tablesWith(input.company)).toContain('companies');
 expect(tablesWith(marker)).toEqual([]);
});

test('concurrent submissions leave exactly one account, person, company and Owner; every later submission is 404',async({request,baseURL})=>{
 const submit=(email:string)=>request.post('/first-run/submit',{form:{...input,email},maxRedirects:0});
 const responses=await Promise.all([submit('race-one@example.test'),submit('race-two@example.test')]);
 expect(responses.map(response=>response.status()).sort()).toEqual([303,404]);
 expect(counts(baseURL!)).toEqual({accounts:1,people:1,companies:1,owners:1});
 expect(localQuery(`select count(*)::int winners from auth.users a join public.people p on p.id=a.id join public.members m on m.person_id=p.id join public.companies c on c.id=m.company_id where m.role='owner' and m.removed_at is null`,baseURL)[0]).toEqual({winners:1});
 expect((await request.get('/first-run')).status()).toBe(404);
 expect((await submit('late@example.test')).status()).toBe(404);
 expect(counts(baseURL!)).toEqual({accounts:1,people:1,companies:1,owners:1});
});

test('invalid input creates nothing and a populated installation refuses setup',async({request,baseURL})=>{
 const invalid=await request.post('/first-run/submit',{form:{...input,name:''},maxRedirects:0});
 expect(invalid.status()).toBe(303);
 expect(invalid.headers().location).toContain('/first-run?invalid=');
 expect(invalid.headers().location).toContain(`#code=${code}`);
 expect(invalid.headers().location).not.toContain(`?code=`);
 expect(counts(baseURL!)).toEqual({accounts:0,people:0,companies:0,owners:0});
 resetFirstRun(baseURL,true);
 const before=counts(baseURL!);
 expect((await request.get('/first-run')).status()).toBe(404);
 expect((await request.get(`/first-run?code=${code}`)).status()).toBe(404);
 expect((await request.post('/first-run/submit',{form:input,maxRedirects:0})).status()).toBe(404);
 expect(counts(baseURL!)).toEqual(before);
});

// #9: after setup the new Owner is asked one question, alone or with a team, and lands in one Conversation with Lead.
const question='Will you work alone or with a team?';
const choiceNames=['Alone','With a team'];
const leadLine='I’m Lead. Need an agent for a job? Tell me in your own words and I’ll make it.';
const workspace=(baseURL:string)=>localQuery(`select c.work_mode,
 (select string_agg(a.name||':'||a.is_default,',') from public.hermes_agents a where a.company_id=c.id) agents,
 (select count(*)::int from public.conversations v where v.company_id=c.id) conversations
 from public.companies c`,baseURL);
// The worker gives a new Company its own profile and its main Agent, Lead (lib/company-profiles.mjs); the browser suite
// runs without the bundled engine, so the test does that step through the same database function.
const workerAddsLead=(baseURL:string)=>{
 localQuery(`insert into public.company_profiles(company_id,profile,tools_confirmed,tools_pending,skills_shared) select id,public.company_engine_profile(id),true,false,true from public.companies returning company_id`,baseURL);
 return localQuery(`select public.attach_company_profile(id) attached from public.companies`,baseURL);
};

for(const mode of ['alone','team'] as const) test(`first run asks only alone or with a team; ${mode} is stored and opens one Conversation with Lead (#9)`,async({page,baseURL})=>{
 await page.goto(`/first-run#code=${code}`);
 await fillFirstRun(page,input);
 await page.getByRole('button',{name:'Create and sign in'}).click();
 await expect(page).toHaveURL(/\/c\/first-company-[a-f0-9]{8}\/(?:chat|team\/[0-9a-f-]{36})$/);
 const slug=new URL(page.url()).pathname.split('/')[2];
 await expect(page.getByRole('dialog',{name:question})).toBeVisible();
 // Step 2 names the dialog by its own title (aria-labelledby fr-title), so it is held as the page's one dialog.
 const dialog=page.getByRole('dialog');
 // Exactly two choices and no other question; nothing is stored until one is picked.
 await expect(dialog.getByRole('radio')).toHaveCount(2);
 for(const [index,name] of choiceNames.entries()) await expect(dialog.getByRole('radio').nth(index)).toHaveAccessibleName(name);
 await expect(dialog.getByRole('textbox')).toHaveCount(0);
 await expect(dialog.getByRole('combobox')).toHaveCount(0);
 expect(workspace(baseURL!)).toEqual([{work_mode:null,agents:null,conversations:0}]);
 expect(workerAddsLead(baseURL!)).toEqual([{attached:true}]);
 await page.reload();
 const go=dialog.getByRole('button',{name:'Continue'});
 await expect(go).toBeDisabled();
 await dialog.getByRole('radio',{name:choiceNames[mode==='alone'?0:1]}).check();
 // A team answers a second step first: who is on it. Alone opens the workspace at once (#186).
 await go.click();
 if(mode==='team') {
  await expect(dialog.getByRole('heading',{name:'Who’s on your team?'})).toBeVisible();
  await expect(dialog.locator('#fr-label-0')).toBeFocused();
  await dialog.getByRole('button',{name:'Skip'}).click();
 }
 await expect(page).toHaveURL(new RegExp(`/c/${slug}/conversations/[0-9a-f-]{36}(\\?first=${mode})?$`));
 // The workspace says it is ready, on the page first run lands on (#169), and the one-time flag leaves the address.
 const ready={alone:'All set. Ask Lead for your first Agent.',
  team:'All set. Ask Lead for your first Agent.'} as const;
 await expect(page.locator('.toast')).toHaveText(ready[mode]);
 await expect.poll(()=>new URL(page.url()).search).not.toContain('first=');
 expect(workspace(baseURL!)).toEqual([{work_mode:mode,agents:'Lead:true',conversations:1}]);
 await expect(page.getByRole('dialog')).toHaveCount(0);
 // One Agent in the list, one chat in the recents, and Lead's first line, which invites asking for an Agent.
 await expect(page.locator('.agent-grid .agent-tile')).toHaveCount(1);
 await expect(page.locator('.agent-grid .agent-tile')).toHaveAccessibleName(/^Team chat with Lead · /);
 await expect(page.locator('#sb-recent .thread-item')).toHaveCount(1);
 await expect(page.locator('#sb-recent .thread-item')).toHaveAttribute('aria-current','true');
 await expect(page.locator('[data-lead-line]')).toHaveText(leadLine);
 // The sentence to try fills the composer, ready to send.
 await page.getByRole('button',{name:'I want someone to run our Meta and Google ads'}).click();
 await expect(page.getByRole('textbox',{name:'Message'})).toHaveValue('I want someone to run our Meta and Google ads');
 // The board is empty, and the question is not asked again. The board is the Company's Engine's own Kanban board
 // (#2154); this file runs no Engine, so it has no workflow to draw its columns from and holds no Task (the empty
 // board's note on a running Engine: fresh-install-journey.spec.ts).
 await page.goto(`/c/${slug}/work/kanban`);
 await expect(page.locator('#board-cols > .col')).toHaveCount(0);
 await expect(page.locator('.kcard')).toHaveCount(0);
 await page.goto(`/c/${slug}/home`);
 await expect(page.locator('.home-dashboard')).toBeVisible();
 await expect(page.getByRole('dialog')).toHaveCount(0);
 expect(workspace(baseURL!)).toEqual([{work_mode:mode,agents:'Lead:true',conversations:1}]);
});

// #186: the Owner signs up and answers first run's second question, "Who’s on your team?".
async function newOwner(page:Page) {
 await page.request.delete(inbox);
 await page.goto(`/first-run#code=${code}`);
 await fillFirstRun(page,input);
 await page.getByRole('button',{name:'Create and sign in'}).click();
 await expect(page).toHaveURL(/\/c\/first-company-[a-f0-9]{8}\/(?:chat|team\/[0-9a-f-]{36})$/);
 return new URL(page.url()).pathname.split('/')[2];
}
const links=(baseURL:string)=>localQuery(`select label,role from public.company_links order by label`,baseURL);
const linkLog=(baseURL:string)=>localQuery(`select details->>'label' label, details->>'role' role from public.company_log where action='invite_link_made' order by id`,baseURL);

test('"Make invite links" with two named rows makes two Invite links with their Roles, shows each once to copy, and two log rows, saves team, and lands in the Owner\'s Conversation with Lead; no email is sent (#186, #953)',async({page,baseURL})=>{
 const labelOne='Nour Salah', labelTwo='Karim Adel';
 const slug=await newOwner(page);
 await expect(page.getByRole('dialog',{name:question})).toBeVisible();
 // Step 2 names the dialog by its own title (aria-labelledby fr-title), so it is held as the page's one dialog.
 const dialog=page.getByRole('dialog');
 expect(workspace(baseURL!)).toEqual([{work_mode:null,agents:null,conversations:0}]);
 expect(workerAddsLead(baseURL!)).toEqual([{attached:true}]);
 await page.reload();

 await dialog.getByRole('radio',{name:'With a team'}).check();
 await dialog.getByRole('button',{name:'Continue'}).click();
 await dialog.getByRole('button',{name:'Add member'}).click();
 await dialog.locator('#fr-label-0').fill(labelOne);
 await dialog.locator('#fr-role-0').selectOption('manager');
 await dialog.locator('#fr-label-1').fill(labelTwo);
 await dialog.locator('#fr-role-1').selectOption('viewer');
 await dialog.getByRole('button',{name:'Make invite links'}).click();

 // The links are shown once, in full, before the workspace opens.
 await expect(page.getByRole('dialog',{name:'Your invite links'})).toBeVisible();
 const [first,second]=await dialog.locator('.fr-link input').evaluateAll(fields=>fields.map(field=>(field as HTMLInputElement).value));
 expect(first).toMatch(/\/join#code=[a-f0-9]{64}$/);
 expect(second).toMatch(/\/join#code=[a-f0-9]{64}$/);
 await expect(dialog.getByRole('textbox',{name:`Invite link for ${labelOne}`})).toBeVisible();
 const secrets=[first,second].map(link=>link.split('#code=')[1]);
 expect(localQuery(`select count(*)::int n from public.company_links where used_at is null and cancelled_at is null`,baseURL)[0]).toEqual({n:2});
 for(const secret of secrets) expect(localQuery(`select count(*)::int n from public.company_links l where l::text like '%${secret}%'`,baseURL)[0]).toEqual({n:0});
 await dialog.getByRole('button',{name:'Done'}).click();

 await expect(page).toHaveURL(new RegExp(`/c/${slug}/conversations/[0-9a-f-]{36}`));
 await expect(page.locator('.toast')).toHaveText('Two invite links made. Ask Lead for your first Agent.');
 await expect.poll(()=>new URL(page.url()).search).not.toContain('first=');
 expect(workspace(baseURL!)).toEqual([{work_mode:'team',agents:'Lead:true',conversations:1}]);
 // Ordered by label, as the query reads them: Karim before Nour.
 expect(links(baseURL!)).toEqual([{label:labelTwo,role:'viewer'},{label:labelOne,role:'manager'}]);
 expect(linkLog(baseURL!)).toEqual([{label:labelOne,role:'manager'},{label:labelTwo,role:'viewer'}]);
 // No email left the app: the old invitation table took no row, and the mailbox stays empty.
 expect(localQuery(`select count(*)::int n from public.member_invitations`,baseURL)[0]).toEqual({n:0});
 const mailbox=await (await page.request.get(inbox)).json();
 expect(mailbox.messages ?? []).toHaveLength(0);
});

// The answer is saved and its reply is lost on the way back: pressed again, the question is over, never "not saved" for good.
test('an answer whose reply was lost is taken as given when it is pressed again, and its Invite links are shown, none made twice',async({page,baseURL,clientErrors})=>{
 clientErrors.expect({source:'server-action'}); // the action whose reply is dropped here
 await newOwner(page);
 workerAddsLead(baseURL!);
 await page.reload();
 const dialog=page.getByRole('dialog');
 await dialog.getByRole('radio',{name:'With a team'}).check();
 await dialog.getByRole('button',{name:'Continue'}).click();
 await dialog.locator('#fr-label-0').fill('Nour Salah');
 await dialog.locator('#fr-role-0').selectOption('manager');
 await loseNextAnswer(page);
 await dialog.getByRole('button',{name:'Make invite links'}).click();
 await expect(dialog.getByRole('alert')).toHaveText('Answer not saved. Try again.');
 expect(workspace(baseURL!)).toEqual([{work_mode:'team',agents:'Lead:true',conversations:1}]);
 // A person added to the list since is given a link too.
 await dialog.getByRole('button',{name:'Add member'}).click();
 await dialog.locator('#fr-label-1').fill('Karim Adel');
 await dialog.getByRole('button',{name:'Make invite links'}).click();
 await expect(page.getByRole('dialog',{name:'Your invite links'})).toBeVisible();
 await expect(dialog.locator('.fr-link input')).toHaveCount(2);
 expect(links(baseURL!)).toEqual([{label:'Karim Adel',role:'contributor'},{label:'Nour Salah',role:'manager'}]);
 // The link shown for the first is the one that was made, so it opens.
 const secret=(await dialog.getByRole('textbox',{name:'Invite link for Nour Salah'}).inputValue()).split('#code=')[1];
 expect((await page.request.post('/join/submit',{form:{code:secret,check:'1'}})).status()).toBe(200);
 await dialog.getByRole('button',{name:'Done'}).click();
 await expect(page).toHaveURL(/\/conversations\/[0-9a-f-]{36}/);
 await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('"Back" and Escape return to the question with the team chosen and nothing saved; "Skip" saves team with no invitation (#186)',async({page,baseURL})=>{
 const slug=await newOwner(page);
 await expect(page.getByRole('dialog',{name:question})).toBeVisible();
 // Step 2 names the dialog by its own title (aria-labelledby fr-title), so it is held as the page's one dialog.
 const dialog=page.getByRole('dialog');
 expect(workerAddsLead(baseURL!)).toEqual([{attached:true}]);
 await page.reload();

 await dialog.getByRole('radio',{name:'With a team'}).check();
 await dialog.getByRole('button',{name:'Continue'}).click();
 await dialog.getByRole('button',{name:'Back'}).click();
 await expect(dialog.getByRole('radio',{name:'With a team'})).toBeChecked();
 await expect(dialog.getByRole('button',{name:'Continue'})).toBeVisible();
 expect(workspace(baseURL!)).toEqual([{work_mode:null,agents:'Lead:true',conversations:0}]);

 await dialog.getByRole('button',{name:'Continue'}).click();
 await page.keyboard.press('Escape');
 await expect(dialog.getByRole('radio',{name:'With a team'})).toBeChecked();
 await expect(dialog.getByRole('button',{name:'Continue'})).toBeVisible();
 expect(workspace(baseURL!)).toEqual([{work_mode:null,agents:'Lead:true',conversations:0}]);

 await dialog.getByRole('button',{name:'Continue'}).click();
 await dialog.getByRole('button',{name:'Skip'}).click();
 await expect(page).toHaveURL(new RegExp(`/c/${slug}/conversations/[0-9a-f-]{36}`));
 await expect(page.locator('.toast')).toHaveText('All set. Ask Lead for your first Agent.');
 expect(workspace(baseURL!)).toEqual([{work_mode:'team',agents:'Lead:true',conversations:1}]);
 expect(links(baseURL!)).toEqual([]);
 expect(linkLog(baseURL!)).toEqual([]);
});

// #5368: the flag leaves the address without the page being read again. A press made during such a read was dropped, so
// a read of the page already drawn is held here: the press after it opens its page all the same.
test('a link pressed just after first set-up opens its page, on the page it lands on, loaded anew and on a new chat, and Back says nothing again (#5368)',async({page,baseURL})=>{
 const slug=await newOwner(page);
 const dialog=page.getByRole('dialog');
 await expect(dialog).toBeVisible();
 expect(workerAddsLead(baseURL!)).toEqual([{attached:true}]);
 const held:string[]=[]; let landing='';
 // Every toast a loaded page raises, read two frames on so one raised by the page just drawn is in it.
 await page.addInitScript(()=>{ const seen:string[]=[], once=new WeakSet<Element>(); Object.assign(window,{said:seen}); new MutationObserver(all=>{ for(const one of all) for(const node of one.addedNodes) if(node instanceof Element) for(const toast of [node,...node.querySelectorAll('.toast')]) if(toast.matches('.toast')&&!once.has(toast)) { once.add(toast); seen.push(toast.textContent??''); } }).observe(document,{childList:true,subtree:true}); });
 await page.route(url=>url.searchParams.has('_rsc'),async route=>{
  const url=new URL(route.request().url());
  if(landing&&url.pathname===landing&&!url.searchParams.has('first')&&!route.request().headers()['next-router-prefetch']) { held.push(url.pathname); return; }
  await route.continue();
 });
 const said=()=>page.evaluate(async()=>{ for(let frame=0;frame<2;frame++) await new Promise(requestAnimationFrame); return (window as unknown as {said:string[]}).said; });
 const flagless=()=>expect.poll(()=>new URL(page.url()).search).toBe('');
 const allChats=page.locator(`a[href="/c/${slug}/conversations"]`).first();
 await page.reload();

 // The page first set-up lands on, reached by the router.
 await dialog.getByRole('radio',{name:'With a team'}).check();
 await dialog.getByRole('button',{name:'Continue'}).click();
 const opening=page.waitForRequest(request=>/\/conversations\/[0-9a-f-]{36}\?.*first=team/.test(request.url())).then(request=>{ landing=new URL(request.url()).pathname; });
 await dialog.getByRole('button',{name:'Skip'}).click();
 await opening;
 await expect(page.locator('.toast')).toHaveText('All set. Ask Lead for your first Agent.');
 await flagless();
 const chat=landing;
 await allChats.click();
 await expect(page).toHaveURL(`/c/${slug}/conversations`);
 expect(held).toEqual([]);
 landing='';
 // Back draws the page as it was, and its notice was said once.
 await page.goBack();
 await expect(page).toHaveURL(chat);
 await expect(page.locator('[data-lead-line]')).toBeVisible();
 expect(await said()).toEqual(['All set. Ask Lead for your first Agent.']);

 // The same page loaded anew, opened by Lead, so its notice is said as the page is first drawn: before Next listens for a
 // new address. The router is told all the same: Back finds its entry, with no flag put back on it.
 localQuery(`update public.conversations set lead_opening=true returning id`,baseURL);
 landing=chat;
 await page.goto(`${chat}?first=team&invites=0`);
 await expect(page.locator('.toast')).toHaveText('All set. Ask Lead for your first Agent.');
 await flagless();
 await allChats.click();
 await expect(page).toHaveURL(`/c/${slug}/conversations`);
 await expect(page.locator('.all-convos')).toBeVisible();
 expect(held).toEqual([]);
 landing='';
 await page.goBack();
 await expect(page).toHaveURL(chat);
 await expect(page.getByRole('textbox',{name:'Message'})).toBeVisible();
 expect(await said()).toEqual(['All set. Ask Lead for your first Agent.']);

 // A new chat, where an answer already saved leads, here as a page loaded anew: the chat of the side panel opens.
 landing=`/c/${slug}/chat`;
 await page.goto(`${landing}?first=team&invites=0`);
 await expect(page.locator('.toast')).toHaveText('All set. Ask Lead for your first Agent.');
 await flagless();
 await page.locator('#sb-recent .thread-item').first().click();
 await expect(page).toHaveURL(chat);
 expect(held).toEqual([]);
 // The entry left behind is still the router's own, so Back draws it.
 landing='';
 await page.goBack();
 await expect(page).toHaveURL(`/c/${slug}/chat`);
 await expect(page.locator('#sb-recent .thread-item[aria-current="true"]')).toHaveCount(0);
 expect(await said()).toEqual(['All set. Ask Lead for your first Agent.']);
});

// #130: once the answer is saved the question leaves with the dialog's exit (design-reference: closeDlg, .fr.is-closing)
// and only then does Lead's Conversation take the keyboard; a save that fails keeps the question with its error. Its parts
// rise in the reference's order (.fr__col > *), and with reduced motion nothing rises and it leaves at once.
const recordLeave=async(page:Page)=>{
 await recordDialogExit(page,{part:'.fr',shown:'.fr-root:not([hidden])'});
 await page.evaluate(()=>{
  const {seen}=window as unknown as {seen:DialogExitRecord[]};
  // tests/dialog-exit.ts reads the exit from the closing class (#595, #725). An exit started without it (after a failed
  // save) is read from animationstart, since the question then stays.
  document.addEventListener('animationstart',event=>{ const part=event.target as Element; if(event.animationName==='gw-modal-out'&&!part.classList.contains('is-closing')) seen.push(['exit',part.className,location.pathname+location.search]); });
  document.addEventListener('focusin',event=>{ if((event.target as Element).matches('textarea.composer__input')) seen.push(['composer',location.pathname+location.search]); });
 });
};
for(const motion of ['no-preference','reduce'] as const) test(`the saved answer leaves the question ${motion==='reduce'?'at once':'with the exit'} before Lead's Conversation takes the keyboard, and a failed save stays (#130, reduced motion ${motion})`,async({page,baseURL})=>{
 await page.emulateMedia({reducedMotion:motion});
 const slug=await newOwner(page);
 const dialog=page.getByRole('dialog',{name:question});
 await expect(dialog).toBeVisible();
 expect(workerAddsLead(baseURL!)).toEqual([{attached:true}]);
 await page.reload();
 await expect(dialog).toBeVisible();
 const parts=await page.evaluate(()=>['.fr__head','.fr__choices','.fr__actions'].map(part=>{ const style=getComputedStyle(document.querySelector(part)!); return [style.animationName,style.animationDelay,style.animationDuration,style.animationTimingFunction,style.animationFillMode]; }));
 expect(parts).toEqual(motion==='reduce'?[['none','0s','0s','ease','none'],['none','0.04s','0s','ease','none'],['none','0.08s','0s','ease','none']]
  :[['gw-rise','0s','0.26s','cubic-bezier(0.16, 1, 0.3, 1)','both'],['gw-rise','0.04s','0.26s','cubic-bezier(0.16, 1, 0.3, 1)','both'],['gw-rise','0.08s','0.26s','cubic-bezier(0.16, 1, 0.3, 1)','both']]);

 // The answer cannot be saved: the question stays with its error and does not leave.
 localStatement('revoke execute on function public.choose_work_mode(uuid,text) from authenticated',baseURL);
 await recordLeave(page);
 await dialog.getByRole('radio',{name:'Alone'}).check();
 const requests=await pageRequests(page);
 await dialog.getByRole('button',{name:'Continue'}).click();
 await expect(dialog.getByRole('alert')).toHaveText('Answer not saved. Try again.');
 // A leave would begin as the answer's failure is drawn: once every request the press began has ended and two frames
 // were drawn, none began.
 await requests.quiet('the failed answer');
 await expect(page.locator('.fr.is-closing')).toHaveCount(0);
 expect(await dialogRecords(page)).toEqual([]);
 await expect(page).toHaveURL(new RegExp(`/c/${slug}/(?:chat|team/[0-9a-f-]{36})$`));
 // The Chats landing the question stands over (#3701): the page the dialog leaves from.
 const landing=new URL(page.url()).pathname;

 localStatement(savable,baseURL);
 await dialog.getByRole('button',{name:'Continue'}).click();
 await expect(page).toHaveURL(new RegExp(`/c/${slug}/conversations/[0-9a-f-]{36}`));
 await expect(page.getByRole('textbox',{name:'Message'})).toBeFocused();
 await expect(page.getByRole('dialog')).toHaveCount(0);
 const seen=await dialogRecords(page);
 expect(seen.slice(0,2)).toEqual(motion==='reduce'?[['gone',landing],['composer',expect.stringMatching(new RegExp(`^/c/${slug}/conversations/`))]]
  :[['closing',dialogExit,landing],['gone',landing]]);
 if(motion!=='reduce') expect(seen[2]).toEqual(['composer',expect.stringMatching(new RegExp(`^/c/${slug}/conversations/`))]);
});

// Contrast is never removed (#218): first run's form keeps every text run at 4.5:1 in the dark theme at 1440 and 390. It was the visual lane's `first-run` screen (#257) until the lane went (#805); it is measured here, where
// the install is empty.
test('the first-run form keeps its text at 4.5:1 in the dark theme at 1440 and 390',async({page})=>{
 for(const width of [1440,390]) {
  await page.setViewportSize({width,height:900});
  await page.emulateMedia({colorScheme:'dark'});
  await page.goto(`/first-run#code=${code}`);
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await expect(page.locator('input[name=company]')).toBeVisible();
  await expectDarkContrast(page);
 }
});
