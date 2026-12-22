import { test, expect, laneRunAsync } from './fresh-seed';
import { readFileSync } from 'node:fs';
import { signIn } from './sign-in';
import { readWhatsNew } from '../lib/whats-new.mjs';

// #616, ADR 0070: the page is dark whatever the device or a stored choice says; About names the installed version, lists
// What's new from the shipped release notes, and opens the licenses.
const viewer='20000000-0000-0000-0000-000000000004';
const query=(sql:string)=>laneRunAsync(sql);
// What's new as the server reads it from its files (#1231).
const notes=readWhatsNew();
// The shell's pane colour (#3701: the layout's tokens, --gw-bg-pane).
const dark='rgb(22, 22, 22)';

test('Your account holds no theme choice: the page is dark on a dark device and on a light one',async({page})=>{
 await page.emulateMedia({colorScheme:'dark'});
 await signIn(page,'viewer@example.com','/c/rs-learning/settings?section=account');
 const overlay=page.getByRole('main',{name:'Settings'});
 await expect(overlay.getByRole('radiogroup',{name:'Appearance'})).toHaveCount(0);
 await expect(page.locator('html')).not.toHaveAttribute('data-theme',/./);
 await expect(page.locator('.app-layout')).toHaveCSS('background-color',dark);
 await page.emulateMedia({colorScheme:'light'});
 await expect(page.locator('.app-layout')).toHaveCSS('background-color',dark);
 // An account that stored Light before keeps the dark page.
 await query(`update public.people set theme='light' where id='${viewer}'`);
 try {
  await page.reload();
  await expect(page.locator('.app-layout')).toHaveCSS('background-color',dark);
 } finally { await query(`update public.people set theme='device' where id='${viewer}'`); }
});


test('a Viewer sees no outside-assistant set-up at 390 or 1440, while a Contributor still does', async ({page}) => {
 await signIn(page,'viewer@example.com','/c/rs-learning/settings?section=account');
 for (const width of [390, 1440]) {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  await page.goto('/c/rs-learning/settings?section=account');
  const overlay = page.getByRole('main', { name: 'Settings' });
  await expect(overlay.getByRole('heading', { name: 'Assistants with access' })).toHaveCount(0);
  await expect(overlay.getByText(/Add this install’s \/mcp address/)).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
 }
 await page.context().clearCookies();
 await signIn(page,'reviewer@example.com','/c/rs-learning/settings?section=account');
 const overlay = page.getByRole('main', { name: 'Settings' });
 await expect(overlay.getByRole('heading', { name: 'Assistants with access' })).toBeVisible();
 await expect(overlay.getByText('No assistant has access. Add this install’s /mcp address to Claude to connect one.')).toBeVisible();
});

test('About shows the installed version, What\'s new from the release notes and the licenses',async({page})=>{
 await signIn(page,'viewer@example.com','/c/rs-learning/settings?section=account');
 const overlay=page.getByRole('main',{name:'Settings'});
 await overlay.locator('#sov-nav-about').click();
 await expect(page).toHaveURL(/\?section=about$/);
 await expect(overlay.getByRole('heading',{name:'About',exact:true})).toBeVisible();
 // The lane's server runs as 0.0.1 (scripts/web.sh), the version a release image carries.
 await expect(overlay.getByRole('region',{name:'Version'})).toContainText('v0.0.1');
 const news=overlay.getByRole('region',{name:'What’s new'});
 await expect(news.getByRole('listitem')).toHaveCount(5);
 for(const [at,item] of notes.slice(0,5).entries()) await expect(news.getByRole('listitem').nth(at)).toContainText(`${item.en.title}${item.en.body}`);
 const older=notes.length-5;
 await news.getByText(`${older} earlier changes`).click();
 await expect(news.getByRole('listitem')).toHaveCount(notes.length);
 await expect(news.getByRole('listitem').last()).toContainText(notes.at(-1)!.en.title);
 const licenses=overlay.getByRole('region',{name:'Licenses'});
 const [own]=await Promise.all([page.waitForEvent('popup'),licenses.getByRole('link',{name:/^gtmworks/}).click()]);
 await expect(own.locator('body')).toContainText('MIT License');
 await expect(own.locator('body')).toContainText(readFileSync('LICENSE','utf8').split('\n')[2]);
 await own.close();
 const third=await page.request.get('/licenses/third-party');
 expect(third.headers()['content-type']).toBe('text/plain; charset=utf-8');
 expect(await third.text()).toBe(readFileSync('THIRD_PARTY_NOTICES.md','utf8'));
 expect((await page.request.get('/licenses/..%2Fpackage.json')).status()).toBe(404);
 expect((await page.request.get('/licenses/constructor')).status()).toBe(404);
 // Nothing sideways on a phone.
 await page.setViewportSize({width:390,height:844});
 await expect.poll(()=>page.locator('#sov-main').evaluate(node=>node.scrollWidth-node.clientWidth)).toBe(0);
});
