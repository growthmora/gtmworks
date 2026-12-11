import { expect, type Page } from '@playwright/test';
import { hydrated } from './hydrated';
import { inbox, mail } from './lane.mjs';
// The password every seeded person has on the local database (supabase/seed.sql).
export const seededPassword='local-seed-password';
export async function signIn(page:Page,email:string,path:string,password=seededPassword) {
 await page.request.delete(inbox); await page.goto(path); await expect(page).toHaveURL(/sign-in/);
 // A wrong password fails at once. Only the auth service's rate limit is waited out: every test signs in from this one
 // address, and the allowance refills within seconds. The install job goes past the limit on purpose (issue #41).
 const button=page.getByRole('button',{name:'Sign in',exact:true});
 let result='';
 // A limited attempt is tried again as the allowance refills: Playwright's own retry asks again every three seconds, for
 // at most a minute and a half, so no test sleeps a fixed time of its own (#2753).
 await expect(async()=>{
  // The form is drawn on the server, and React gives it its submit handler as it hydrates: a press before that sends the
  // browser's own form submission, which reloads the sign-in page with both fields empty, and no outcome ever comes
  // (#2438: three people signing in at once on a loaded shard). The press waits for the form's handler.
  await hydrated(page.locator('form').filter({has:button}));
  await page.getByLabel('Email',{exact:true}).fill(email);
  await page.getByLabel('Password',{exact:true}).fill(password);
  await button.click();
  const outcome=async()=>!new URL(page.url()).pathname.startsWith('/sign-in')?'signed in':await page.getByText('Wrong email or password.').isVisible()?'wrong':await page.getByText('Too many sign-in attempts. Try again later.').isVisible()?'limited':'waiting';
  await expect.poll(outcome,{timeout:15000}).not.toBe('waiting');
  result=await outcome();
  if(result==='limited') { await page.reload(); throw new Error(`Sign-in for ${email} is rate limited`); }
 }).toPass({intervals:[3000],timeout:90000});
 if(result==='wrong') throw new Error(`Sign-in refused for ${email}: wrong email or password`);
 // Sign-in opens the next page as a new document (app/sign-in/form.tsx), whose address is in place before the page has
 // arrived (#1952): a read made then finds no page yet. The page is used once its document has loaded; a press that needs
 // the app's own handlers also waits for them with hydrated() (tests/hydrated.ts).
 await page.waitForLoadState('load');
}

export async function followSignInLink(page:Page,email:string) {
 await page.goto(await emailLink(page,email));
}
// The first auth-service link (/verify) in the newest local-inbox message to this address.
export async function emailLink(page:Page,email:string) {
 // The newest message to the address, once the local inbox holds it: asked again until it does.
 const newest=async()=>{
  const mailbox=await (await page.request.get(inbox)).json();
  const summary=mailbox.messages?.find((message:{To:{Address:string}[]})=>message.To.some(to=>to.Address===email));
  if(!summary) return '';
  const message=await (await page.request.get(`${mail}/api/v1/message/${summary.ID}`)).json();
  const body=message.HTML || message.Text;
  return body.match(/https?:\/\/[^"\s<>]+/g)?.find((url:string)=>url.includes('/verify'))?.replace(/&amp;/g,'&') || '';
 };
 let link='';
 await expect.poll(async()=>(link=await newest()),{message:`a sign-in link to ${email} in the local inbox`,timeout:30000}).not.toBe('');
 return link;
}

export async function openNavigation(page:Page) {
 // Below 768px the sidebar is a drawer behind the menu button, open while it carries is-open; above it the sidebar is
 // beside the page. The menu button is drawn with the page, which can arrive after sign-in with its top bar still on its
 // way (#2051): the width says which layout this is, never a read that finds no button, and a phone waits for the button
 // and for React to give it its handlers before pressing it.
 if((page.viewportSize()?.width??1280)>=768||await page.locator('.sidebar.is-open').count()) return;
 const menu=page.locator('.mobile-menu');
 await hydrated(menu);
 await menu.click(); await expect(page.locator('.sidebar.is-open')).toBeVisible();
 // It slides in (200ms): measure it only once the slide has ended.
 await expect.poll(()=>page.locator('.sidebar').evaluate(node=>node.getAnimations().length)).toBe(0);
}
export async function closeNavigation(page:Page) {
 if(await page.locator('.sidebar.is-open').count()) { await page.keyboard.press('Escape'); await expect(page.locator('.sidebar.is-open')).toHaveCount(0); }
}
// Sections without a sidebar entry (Home among them) open from the account menu's "More sections" group (#8).
export async function openMoreSection(page:Page,path:string) {
 await openNavigation(page);
 await page.locator('.sidebar #btn-me').click();
 await page.getByRole('menu').locator(`[role=group] a[role=menuitem][href$="/${path}"]`).click();
}
export async function chooseCompany(page:Page,slug:string) {
 await openNavigation(page);
 await page.getByLabel(/Choose company|اختيار الشركة/).click();
 await page.locator(`[data-company-slug="${slug}"]`).click();
}
