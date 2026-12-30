import { test, expect, freshSeed, laneRunAsync } from './fresh-seed';
import { signIn } from './sign-in';

// #4796: a person in several Companies lands on the one they opened last on this browser, kept in a cookie the sign-out
// leaves; one they were removed from since is passed over for the first by name. The seed's multi@example.com is a
// Contributor of Aleem, the first by name, and of RS Learning.
const multi='20000000-0000-0000-0000-000000000005', rsLearning='10000000-0000-0000-0000-000000000001';
const landed=(slug:string)=>new RegExp(`/c/${slug}/(?:chat|team/[0-9a-f-]{36})$`);

test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

test('a person of two Companies lands on the one they opened last after signing in again, and on the first by name once removed from it',async({page})=>{
 test.setTimeout(120000);
 // Nothing kept yet: the first by name.
 await signIn(page,'multi@example.com','/sign-in');
 await expect(page).toHaveURL(landed('aleem'));
 // The second is opened, and the person logs out from there.
 await page.goto('/c/rs-learning/settings?section=account');
 await page.getByRole('main',{name:'Settings'}).getByRole('button',{name:'Log out',exact:true}).click();
 await expect(page).toHaveURL(/\/sign-in/);
 await signIn(page,'multi@example.com','/sign-in');
 await expect(page).toHaveURL(landed('rs-learning'));
 // Removed from it since, they open the first by name, with no error on the way.
 await laneRunAsync(`update public.members set removed_at=now() where company_id='${rsLearning}' and person_id='${multi}'`);
 await page.goto('/');
 await expect(page).toHaveURL(landed('aleem'));
 await expect(page.locator('[data-workspace]')).toBeVisible();
});
