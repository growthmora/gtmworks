import { test, expect, freshSeed } from './fresh-seed';
import { signIn } from './sign-in';

// A page opened with no connection waits for it (lib/link.tsx): the app and what is open in it stay, never the browser's
// own error page in their place, which an installed web app has no way back from. On a phone, where a connection drops
// between two taps.
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

test('a link pressed with no connection says so, keeps the app, and opens its page once the connection is back',async({page,context})=>{
 await page.setViewportSize({width:390,height:844});
 await signIn(page,'omar@example.com','/c/pq-learning/numbers');
 await expect(page.locator('h1').filter({hasText:'Numbers'}).first()).toBeVisible();
 await context.setOffline(true);
 await page.locator('.shell-tabbar').getByRole('link',{name:'Agents'}).click();
 await expect(page.getByText('Something went wrong. Check your connection and try again.')).toBeVisible();
 await expect(page.locator('.shell-tabbar')).toBeVisible();
 await expect(page).toHaveURL(/\/c\/pq-learning\/numbers$/);
 await context.setOffline(false);
 await expect(page).toHaveURL(/\/c\/pq-learning\/agents$/);
 await expect(page.locator('h1').filter({hasText:'Agents'}).first()).toBeVisible();
});

test('words being written stay on the page when another page is asked for with no connection',async({page,context,clientErrors})=>{
 clientErrors.expect({source:'server-action',message:'Failed to fetch'}); // the search box's own reads, sent with no connection
 await signIn(page,'omar@example.com','/c/pq-learning/settings?section=lines');
 const name=page.locator('main').getByRole('textbox',{name:'Name'});
 await name.fill('Ramadan courses');
 await context.setOffline(true);
 // The search box's own way to a page, which presses no link.
 await page.keyboard.press('Control+KeyK');
 await page.keyboard.type('Numbers');
 await page.getByRole('option',{name:/Numbers/}).first().waitFor();
 await page.keyboard.press('Enter');
 await expect(page.getByRole('status').getByText('Something went wrong. Check your connection and try again.')).toBeVisible();
 await expect(name).toHaveValue('Ramadan courses');
 await context.setOffline(false);
 await expect(page).toHaveURL(/\/c\/pq-learning\/numbers/);
});

test('a page whose request the server never answered is asked for again, with the app in place',async({page})=>{
 await signIn(page,'omar@example.com','/c/pq-learning/numbers');
 let lost=0;
 await page.route(url=>url.pathname==='/c/pq-learning/library',route=>lost++?route.fallback():route.abort('connectionrefused'));
 await page.evaluate(()=>{ document.body.dataset.kept='yes'; });
 await page.keyboard.press('Control+KeyK');
 await page.keyboard.type('Library');
 await page.getByRole('option',{name:/Library/}).first().waitFor();
 await page.keyboard.press('Enter');
 await expect(page).toHaveURL(/\/c\/pq-learning\/library/);
 expect(lost).toBeGreaterThan(1);
 expect(await page.evaluate(()=>document.body.dataset.kept),'the page was never loaded again').toBe('yes');
});
