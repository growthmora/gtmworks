import { test, expect, freshSeed } from './fresh-seed';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { signIn } from './sign-in';

// #3452: a board page's modules are one bundled script, run in order. Saved searches are a chunk of their own that the
// Search page loads as it opens: one that fails to load is the page's error alone, and every control after it in the
// bundle, the account menu among them, is still wired.
const slug='rs-learning', frame=`/c/${slug}/plan`;
const en=cataloguesOf('addons/plan-board/messages').en;

test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

test('a Search page whose saved searches fail to load still wires its menus (#3452)',async({page,clientErrors})=>{
 test.setTimeout(120000);
 await signIn(page,'reviewer@example.com',`/c/${slug}/home`);
 await page.route('**/built/saved-searches.js',route=>route.abort());
 clientErrors.expect({source:'page',message:/^Failed to fetch dynamically imported module: .*\/built\/saved-searches\.js$/}); // the chunk refused above
 const failed:string[]=[];
 page.on('pageerror',error=>failed.push(error.message));
 // The Add-on's page at its own address, where its top bar is drawn (inside the Work page it is not, #3702, #3704).
 await page.goto(`${frame}/addon/search`);
 await expect(page.locator('html')).toHaveAttribute('data-wired','true');
 await page.locator('#tb-account').click();
 await expect(page.locator('#menu-pop').getByRole('link',{name:en.yourAccount})).toBeVisible();
 expect(failed.join(' '),'the failed chunk is reported as the page\'s error').toMatch(/saved-searches|dynamically imported module|Failed to fetch/i);
});
