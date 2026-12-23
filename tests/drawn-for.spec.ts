import { test, expect, freshSeed, laneRowsAsync } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import {openedRow} from './opened-row';

// A browser holds one session for all its tabs: a tab left open for one person, after another signs in beside it, wrote in
// the other's name. A Member's Role is changed from such a tab, by a server action both people may use: it is refused, the
// page says why, and the person signed in now writes as themselves.
const company='10000000-0000-0000-0000-000000000001', viewer='20000000-0000-0000-0000-000000000004';
let fake:Awaited<ReturnType<typeof laneHermes>>;
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); fake=await laneHermes(); });
test.afterAll(async()=>{ await fake?.close(); });

test('a tab left open for one person writes nothing once another signs in on the browser, and says so',async({context,page,clientErrors})=>{
 test.setTimeout(120000);
 clientErrors.expect({source:'server-action',message:'A server action was answered with status 409'});
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=members');
 const row=page.getByRole('row').filter({hasText:'مشاهد'});
 await openedRow(row);
 const role=row.getByRole('combobox',{name:'Member role · مشاهد'});
 await expect(role).toHaveValue('viewer');
 const other=await context.newPage();
 expect((await other.request.post('/api/account/sign-out',{data:{all:false},headers:{'content-type':'application/json'}})).status()).toBe(200);
 await signIn(other,'manager@example.com','/c/rs-learning/settings?section=members');
 // A Manager may change a Viewer's Role too, so nothing but whose page it is refuses this one.
 await role.selectOption('contributor');
 await row.getByRole('button',{name:'Save'}).click();
 await expect(row.getByRole('alert')).toContainText('Couldn’t save the change for مشاهد.');
 await expect(page.locator('.toast')).toContainText('Another account is signed in on this browser, so this page no longer works.',{timeout:30000});
 const stored=async()=>(await laneRowsAsync(`select role::text as role from public.members where company_id='${company}' and person_id='${viewer}'`))[0].role;
 expect(await stored()).toBe('viewer');
 // The page the Manager opened is theirs, and writes as them.
 const own=other.getByRole('row').filter({hasText:'مشاهد'});
 await openedRow(own);
 await own.getByRole('combobox',{name:'Member role · مشاهد'}).selectOption('contributor');
 await own.getByRole('button',{name:'Save'}).click();
 await expect.poll(stored).toBe('contributor');
 expect((await laneRowsAsync(`select actor_name from public.company_log where company_id='${company}' and person_id='${viewer}' order by id desc limit 1`))[0].actor_name).toBe('مدير');
});

test('a password typed in a tab left open for one person never becomes the password of whoever signed in since',async({context,page})=>{
 test.setTimeout(120000);
 await signIn(page,'viewer@example.com','/c/rs-learning/settings?section=account');
 const form=page.locator('form.password-form');
 await expect(form).toBeVisible();
 const other=await context.newPage();
 expect((await other.request.post('/api/account/sign-out',{data:{all:false},headers:{'content-type':'application/json'}})).status()).toBe(200);
 await signIn(other,'reviewer@example.com','/c/rs-learning/settings?section=account');
 const kept=async(email:string)=>(await laneRowsAsync(`select encrypted_password as kept from auth.users where email='${email}'`))[0].kept;
 const before=[await kept('viewer@example.com'),await kept('reviewer@example.com')];
 await form.getByLabel('New password').fill('typed-by-the-viewer-1');
 await form.getByLabel('Confirm password').fill('typed-by-the-viewer-1');
 await form.getByRole('button',{name:'Save password'}).click();
 await expect(form.getByRole('alert')).toHaveText('Another account is signed in on this browser, so this page no longer works.');
 expect([await kept('viewer@example.com'),await kept('reviewer@example.com')]).toEqual(before);
 // The person signed in now changes their own from their own page.
 const own=other.locator('form.password-form');
 await own.getByLabel('New password').fill('typed-by-the-reviewer-1');
 await own.getByLabel('Confirm password').fill('typed-by-the-reviewer-1');
 await own.getByRole('button',{name:'Save password'}).click();
 await expect(own.getByRole('status')).toHaveText('Password saved.');
 expect(await kept('reviewer@example.com')).not.toBe(before[1]);
});
