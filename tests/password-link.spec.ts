import { test, expect, freshSeed, laneRowsAsync, type Page, laneRunAsync as query } from './fresh-seed';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { signIn, seededPassword } from './sign-in';
import { createClient } from '@supabase/supabase-js';
import { totp, wrongCode, codeAfter } from './totp';
import {openedMember} from './opened-row';

// #954, ADR 0019: a Member who forgot their password gets back in through a password link an Administrator or a
// Manager of their Company makes from the Team page. Opening the link, as a chat app's preview does, uses nothing; its
// form sets the new password, signs the Member in and ends their other sessions. It works once and ends after 24 hours;
// a Manager gets none for an Administrator. The sign-in page sends no reset email. The rows behind it are proven in
// supabase/tests/password_links.sql.
const company='10000000-0000-0000-0000-000000000001';
const viewer='20000000-0000-0000-0000-000000000004';
const rows=async <T,>(sql:string)=>(await laneRowsAsync(sql)) as T[];
const hash=(secret:string)=>createHash('sha256').update(secret).digest('hex');
const refusedPage='This link was used, replaced or has ended. Ask an Administrator or Manager of your Company for a new one.';
const newPassword='viewer-new-password-954';
const alertWith=(page:Page,text:string)=>page.getByRole('alert').filter({hasText:text});

test.describe.configure({mode:'serial'});
test.beforeAll(async ({},testInfo)=>{
 freshSeed(testInfo);
 await query(`update public.people set language='en' where id in ('20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','${viewer}')`);
});
// Later tests sign in with the seeded password.
test.afterAll(async ()=>{
 await query(`update auth.users set encrypted_password=extensions.crypt('${seededPassword}',extensions.gen_salt('bf')) where email='viewer@example.com'`);
});

// Team is in Settings › Members (#3418: the account menu's Team dialog is gone), opened at its address for the Company
// of the page the person is on, read afresh each time.
async function openTeam(page:Page) {
 const slug=new URL(page.url()).pathname.split('/')[2];
 await page.goto(`/c/${slug}/settings?section=members`);
 const dialog=page.getByRole('main',{name:'Settings'});
 await expect(dialog).toBeVisible();
 await expect(dialog.getByRole('row').first()).toBeVisible();
 return dialog;
}

test('Forgot password sends no email and says whom to ask',async({page})=>{
 await page.goto('/sign-in');
 await page.getByRole('link',{name:'Forgot password?'}).click();
 await expect(page).toHaveURL(/\/forgot-password$/);
 await expect(page.getByRole('status').filter({hasText:'Ask an'})).toHaveText('Ask an Administrator or Manager of your Company for a password link: they make it in Settings › Members. It works once, for 24 hours.');
 // A new install's only person is its Administrator, with nobody to ask: the page names the server's own command.
 await expect(page.getByText('gtmworks company password-link "<Company>" --email <email>')).toBeVisible();
 // Nothing to send: no email field and no button.
 await expect(page.getByLabel('Email')).toHaveCount(0);
 await expect(page.getByRole('button')).toHaveCount(0);
 await page.getByRole('link',{name:'Back to sign in'}).click();
 await expect(page).toHaveURL(/\/sign-in$/);
});

test('a Manager makes a password link for a Viewer; a preview leaves it unused; the Viewer sets a new password once, is signed in, and their other session ends',async({page,browser,context})=>{
 await context.grantPermissions(['clipboard-read','clipboard-write']);
 // The Viewer is signed in on another device.
 const device=await browser.newContext();
 const old=await device.newPage();
 await signIn(old,'viewer@example.com','/c/pq-learning/home');
 await expect(old).toHaveURL(/\/c\/pq-learning\/home$/);

 await signIn(page,'manager@example.com','/c/pq-learning/work/kanban');
 const dialog=await openTeam(page);
 // A Manager gets no password link for an Administrator, nor for themself.
 for(const name of ['Rita','Omar','Marta','Milo','Vera']) await openedMember(dialog,name);
 await expect(dialog.getByRole('button',{name:'Make a password link for Rita'})).toBeVisible();
 await expect(dialog.getByRole('button',{name:'Make a password link for Omar'})).toHaveCount(0);
 await expect(dialog.getByRole('button',{name:'Make a password link for Marta'})).toHaveCount(0);
 // One password opens every Company of a Member: the PQ Learning Manager is refused one for a Contributor who is also
 // in Alder, where the Manager is no Member.
 await dialog.getByRole('button',{name:'Make a password link for Milo'}).click();
 await expect(dialog.getByRole('row').filter({hasText:'Milo'}).getByRole('alert')).toHaveText('You can’t make this link: it opens every Company they’re in, so it takes an Administrator of each one, or a Manager where they aren’t an Administrator.');
 await dialog.getByRole('button',{name:'Make a password link for Vera'}).click();
 const field=dialog.getByRole('textbox',{name:'Password link for Vera'});
 await expect(field).toHaveValue(/\/password#code=[a-f0-9]{64}$/);
 const link=await field.inputValue();
 const secret=link.split('#code=')[1];
 await dialog.getByRole('button',{name:'Copy link'}).click();
 await expect(page.getByText('Link copied. Send it to Vera.')).toBeVisible();
 expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(link);
 // Only the secret's hash is kept, and it ends after 24 hours.
 const [kept]=(await rows<{secret_hash:string,hours:number,used_at:string|null}>(`select secret_hash,(extract(epoch from ends_at-created_at)/3600)::int as hours,used_at from public.company_links where kind='password' and person_id='${viewer}'`));
 expect(kept).toEqual({secret_hash:hash(secret),hours:24,used_at:null});

 // A chat app's preview fetches the page: nothing is used.
 const preview=await page.request.get(link.split('#')[0]);
 expect(preview.status()).toBe(200);
 expect(await preview.text()).not.toContain(secret);

 // The Viewer opens it in a fresh browser.
 const fresh=await browser.newContext();
 const person=await fresh.newPage();
 await person.goto(link);
 await expect(person.getByRole('heading',{name:'Set a new password'})).toBeVisible();
 await expect(person.getByText('For Vera in PQ Learning')).toBeVisible();
 expect((await rows<{used_at:string|null}>(`select used_at from public.company_links where secret_hash='${hash(secret)}'`))[0].used_at).toBeNull();
 // The usual rule: a short password is refused and the link stays unused.
 await person.getByLabel('New password').fill('too-short');
 await person.getByLabel('Confirm password').fill('too-short');
 await person.getByRole('button',{name:'Save and sign in'}).click();
 await expect(alertWith(person,'Use at least 10 characters.')).toBeVisible();
 expect((await rows<{used_at:string|null}>(`select used_at from public.company_links where secret_hash='${hash(secret)}'`))[0].used_at).toBeNull();
 await person.getByLabel('New password').fill(newPassword);
 await person.getByLabel('Confirm password').fill(newPassword);
 await person.getByRole('button',{name:'Save and sign in'}).click();
 await expect(person).toHaveURL(/\/c\/pq-learning\/(?:chat|team\/[0-9a-f-]{36})$/);

 // The other device's session ended.
 await old.reload();
 await expect(old).toHaveURL(/\/sign-in/);
 await device.close();

 // Made and used are in the Company log; the new password signs in, the old one no longer does.
 expect((await rows<{action:string,actor_id:string}>(`select action,actor_id from public.company_log where company_id='${company}' and action like 'password_link_%' order by id`)))
  .toEqual([{action:'password_link_made',actor_id:'20000000-0000-0000-0000-000000000002'},{action:'password_link_used',actor_id:viewer}]);
 await fresh.clearCookies();
 await person.goto('/sign-in');
 await person.getByLabel('Email',{exact:true}).fill('viewer@example.com');
 await person.getByLabel('Password',{exact:true}).fill(seededPassword);
 await person.getByRole('button',{name:'Sign in',exact:true}).click();
 await expect(alertWith(person,'Wrong email or password.')).toBeVisible();
 await signIn(person,'viewer@example.com','/c/pq-learning/home',newPassword);
 await expect(person).toHaveURL(/\/c\/pq-learning\/home$/);

 // A second use is refused with the clear page, and its submit too.
 await fresh.clearCookies();
 await person.goto(link);
 await expect(alertWith(person,refusedPage)).toHaveText(refusedPage);
 await expect(person.getByLabel('New password')).toHaveCount(0);
 const again=await person.request.post('/password/submit',{form:{code:secret,password:'another-password-954',confirm:'another-password-954'}});
 // A sent form for a spent link opens the page's clear refusal, with no secret in its address.
 expect(again.status()).toBe(200);
 expect(new URL(again.url()).pathname+new URL(again.url()).search).toBe('/password');
 await person.goto(again.url());
 await expect(alertWith(person,refusedPage)).toHaveText(refusedPage);
 await fresh.close();
});

test('an Administrator makes a password link for a Manager; an ended link and one replaced by a newer link are refused with the clear page',async({page,browser})=>{
 await signIn(page,'omar@example.com','/c/pq-learning/work/kanban');
 const dialog=await openTeam(page);
 await openedMember(dialog,'Marta');
 await dialog.getByRole('button',{name:'Make a password link for Marta'}).click();
 const first=await dialog.getByRole('textbox',{name:'Password link for Marta'}).inputValue();
 await dialog.locator('#pwl-h').getByRole('button',{name:'Done'}).click();
 await expect(dialog.getByRole('textbox',{name:'Password link for Marta'})).toHaveCount(0);
 await dialog.getByRole('button',{name:'Make a password link for Marta'}).click();
 await expect(dialog.getByRole('textbox',{name:'Password link for Marta'})).not.toHaveValue(first);
 const second=await dialog.getByRole('textbox',{name:'Password link for Marta'}).inputValue();

 const fresh=await browser.newContext();
 const person=await fresh.newPage();
 // The first link was replaced by the second, and that is in the Company log.
 expect((await rows<{n:number}>(`select count(*)::int as n from public.company_log where company_id='${company}' and action='password_link_cancelled' and person_id='20000000-0000-0000-0000-000000000002'`))[0].n).toBe(1);
 await person.goto(first);
 await expect(alertWith(person,refusedPage)).toHaveText(refusedPage);
 // The second, once its 24 hours are over.
 await query(`update public.company_links set created_at=now()-interval '2 days',ends_at=now()-interval '1 day' where secret_hash='${hash(second.split('#code=')[1])}'`);
 await person.goto('about:blank');
 await person.goto(second);
 await expect(alertWith(person,refusedPage)).toHaveText(refusedPage);
 const ended=await person.request.post('/password/submit',{form:{code:second.split('#code=')[1],password:'manager-new-password',confirm:'manager-new-password'}});
 expect(new URL(ended.url()).pathname).toBe('/password');
 await fresh.close();
 // The Manager's password never changed.
 await page.context().clearCookies();
 await signIn(page,'manager@example.com','/c/pq-learning/home');
});

// #954, Omar's decision on the review: a password link never goes around the second step. For an account with a
// verified authenticator the page asks for its code, and the password is set only with a valid one; a refused code says
// in one line how a Member who lost the authenticator too gets back in (the server command, #955).
test('a password link for an account with a verified authenticator sets the password only with a valid code',async({page,browser,clientErrors})=>{
 clientErrors.expect({source:'password'}); // the wrong verification code below
 const env=(await promisify(execFile)('npx',['--no-install','supabase','status','-o','env'],{encoding:'utf8',timeout:30000})).stdout;
 const value=(name:string)=>env.match(new RegExp(`^${name}="(.*)"$`,'m'))![1];
 const options={auth:{persistSession:false,autoRefreshToken:false}};
 const service=createClient(value('API_URL'),value('SERVICE_ROLE_KEY'),options);
 const email=`two-step-954-${Date.now()}@example.com`;
 const {data:{user},error:created}=await service.auth.admin.createUser({email,password:'old-password-954',email_confirm:true});
 expect(created).toBeNull();
 await query(`insert into public.people(id,name,language) values ('${user!.id}','Two-step Member','en')`);
 await query(`insert into public.members(company_id,person_id,role) values ('${company}','${user!.id}','contributor')`);
 // The Member sets up an authenticator and verifies it once.
 const own=createClient(value('API_URL'),value('ANON_KEY'),options);
 expect((await own.auth.signInWithPassword({email,password:'old-password-954'})).error).toBeNull();
 const {data:factor,error:enrolled}=await own.auth.mfa.enroll({factorType:'totp',friendlyName:'Authenticator'});
 expect(enrolled).toBeNull();
 const window=Math.floor(Date.now()/30000);
 expect((await own.auth.mfa.challengeAndVerify({factorId:factor!.id,code:totp(factor!.totp.secret)})).error).toBeNull();
 const signsIn=async(password:string)=>!(await createClient(value('API_URL'),value('ANON_KEY'),options).auth.signInWithPassword({email,password})).error;

 await signIn(page,'omar@example.com','/c/pq-learning/work/kanban');
 const dialog=await openTeam(page);
 await openedMember(dialog,'Two-step Member');
 await dialog.getByRole('button',{name:'Make a password link for Two-step Member'}).click();
 const link=await dialog.getByRole('textbox',{name:'Password link for Two-step Member'}).inputValue();
 const secret=link.split('#code=')[1];
 const unused=async ()=>(await rows<{used_at:string|null}>(`select used_at from public.company_links where secret_hash='${hash(secret)}'`))[0].used_at;

 const fresh=await browser.newContext();
 const person=await fresh.newPage();
 await person.goto(link);
 await expect(person.getByLabel('Verification code')).toBeVisible();
 // Without a code, and with a wrong one, nothing is set and the link stays unused.
 await person.request.post('/password/submit',{form:{code:secret,password:'new-password-954',confirm:'new-password-954'}});
 expect(await signsIn('new-password-954')).toBe(false);
 expect(await unused()).toBeNull();
 await person.getByLabel('New password').fill('new-password-954');
 await person.getByLabel('Confirm password').fill('new-password-954');
 await person.getByLabel('Verification code').fill(wrongCode(factor!.totp.secret));
 await person.getByRole('button',{name:'Save and sign in'}).click();
 await expect(alertWith(person,'Wrong code. Lost your authenticator app? The install owner makes your link with the gtmworks command on the server.')).toBeVisible();
 expect(await signsIn('new-password-954')).toBe(false);
 expect(await signsIn('old-password-954')).toBe(true);
 expect(await unused()).toBeNull();
 // A code is used once: the code after the one that verified the authenticator.
 await person.getByLabel('New password').fill('new-password-954');
 await person.getByLabel('Confirm password').fill('new-password-954');
 await person.getByLabel('Verification code').fill(codeAfter(factor!.totp.secret,window));
 await person.getByRole('button',{name:'Save and sign in'}).click();
 await expect(person).toHaveURL(/\/c\/pq-learning\/(?:chat|team\/[0-9a-f-]{36})$/);
 expect(await signsIn('new-password-954')).toBe(true);
 expect(await unused()).not.toBeNull();
 await fresh.close();
});
