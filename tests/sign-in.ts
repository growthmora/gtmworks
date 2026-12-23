import { expect, type Page } from '@playwright/test';
import { inbox, mail } from './lane.mjs';
import { motionEnded } from './settled';
import { drawnForHeader } from '../lib/drawn-for.mjs';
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
  // The form is drawn on the server, and React gives it its submit handler as it hydrates: a press before that sent the
  // browser's own form submission, which reloaded the sign-in page with both fields empty, and no outcome ever came
  // (#2438: three people signing in at once on a loaded shard). Each act below waits for its field's handlers (tests/wired.ts).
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
 // arrived (#1952): a read made then finds no page yet. The page is used once its document has loaded; a press on it waits
 // for the app's own handlers by itself (tests/wired.ts).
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
 // the side panel beside the page, which the Work page opens folded (#3701): it is unfolded by the top bar's button. The
 // menu button is drawn with the page, which can arrive after sign-in with its top bar still on its way (#2051): the
 // width says which layout this is, never a read that finds no button, and a phone's press waits for the button and for
 // React to give it its handlers (tests/wired.ts).
 if((page.viewportSize()?.width??1280)>=768) { await showPanel(page); return; }
 if(await page.locator('.sidebar.is-open').count()) return;
 const menu=page.locator('.mobile-menu');
 await menu.click(); await expect(page.locator('.sidebar.is-open')).toBeVisible();
 // It slides in (200ms): measure it only once the slide has ended.
 await motionEnded(page.locator('.sidebar'),'the sidebar');
}
export async function closeNavigation(page:Page) {
 if(await page.locator('.sidebar.is-open').count()) { await page.keyboard.press('Escape'); await expect(page.locator('.sidebar.is-open')).toHaveCount(0); }
}
// Sections without a place of their own (Home among them) open from the rail's More, on a phone the tab bar's (#3701).
export async function openMoreSection(page:Page,path:string) {
 await openMore(page);
 await page.getByRole('menu',{name:'More sections'}).locator(`a[href$="/${path}"]`).click();
}
export async function chooseCompany(page:Page,slug:string) {
 await openNavigation(page);
 // On a computer the rail holds the Company menu; on a phone the drawer does (#3701): the one that shows is pressed.
 await page.getByLabel('Choose company').filter({visible:true}).first().click();
 await page.locator(`[data-company-slug="${slug}"]`).filter({visible:true}).first().click();
}
// The rail's More, on a phone the tab bar's, opened (#3701).
export async function openMore(page:Page) {
 const more=page.locator((page.viewportSize()?.width??1280)>=768?'#btn-more':'#tab-more');
 if(await more.getAttribute('aria-expanded')!=='true') await more.click();
 await expect(page.getByRole('menu',{name:'More sections'})).toBeVisible();
}
// Connect apps is an item of that More (#3701): it opens the apps sheet over the page.
export async function openApps(page:Page) {
 await openMore(page);
 await page.locator('#btn-apps, #tab-apps').filter({visible:true}).click();
}
// The side panel beside the page on a computer, unfolded if the page opened it folded (the Work page, #3701).
export async function showPanel(page:Page) {
 const layout=page.locator('.gw.app-layout');
 await expect(layout).toHaveAttribute('data-panel',/[01]/);
 if(await layout.getAttribute('data-panel')==='0') await page.getByRole('button',{name:'Show the side panel'}).click();
 await expect(layout).toHaveAttribute('data-panel','1');
}

/** A request's headers as another person's own page would send it again: each page names the person it was drawn for on its
 * writes (lib/drawn-for.mjs), so one sent again as it was is refused as another person's tab, before the Role is asked. */
export const sentByAnyone=(headers:Record<string,string>)=>Object.fromEntries(Object.entries(headers).filter(([name])=>name!==drawnForHeader));
