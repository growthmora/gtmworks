import { test, expect, freshSeed } from './fresh-seed';
import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { dbContainerOf } from './lane.mjs';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { shortcuts as shortcutRows } from '../addons/plan-board/shortcuts.mjs';

// #2362 (spec #2350 story 20): a person's account pages and the keyboard shortcuts dialog are drawn as Trello draws
// them. Profile and Visibility shows the person's face, name and Role; Activity groups what they did under the day;
// Cards keeps its table and filters; Settings keeps its sections and the person's own choices, drawn in Trello's
// settings frame with the Personal Settings sidebar, its collapse chevron, the way back and the blue home top bar. The
// shortcuts dialog opens with ? on any page and lists every shortcut with its keys. English and Arabic, light and dark,
// and no billing, Premium or Upgrade anywhere.
const manager='20000000-0000-0000-0000-000000000002';
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const catalogues=cataloguesOf('addons/plan-board/messages');
const inside=(page:Page)=>page.frameLocator('iframe');
const query=(sql:string)=>execFileSync('docker',['exec','-i',dbContainerOf(),'psql','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-qc',sql],{encoding:'utf8'});

async function signedIn(browser:Browser) {
 const context=await browser.newContext({viewport:{width:1440,height:741}});
 const page=await context.newPage();
 await signIn(page,'manager@example.com',frame);
 return {context,page};
}
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 return {status:answer.status(),body:await answer.json().catch(()=>null)};
}

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

for(const language of ['en','ar'] as const) for(const theme of ['light','dark'] as const) {
 const t=language==='en'?catalogues.en:catalogues.ar;
 test(`a Member's account pages and the shortcuts dialog are drawn as Trello's, in ${language==='en'?'English':'Arabic'}, ${theme} (#2362)`,async({browser})=>{
  test.setTimeout(180_000);
  query(`update public.people set language='${language}',theme='${theme}' where id='${manager}'`);
  query(`delete from plan_board.person_settings where person_id='${manager}'`);
  const {context,page}=await signedIn(browser);
  try {
   const inner=inside(page);
   // A board with a list and a card, the person's own acts, for the Activity page.
   const board=(await call(page.request,'POST','boards',{name:`Account ${language} ${theme}`})).body.id as string;
   const ideas=(await call(page.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
   expect((await call(page.request,'POST',`lists/${ideas}/cards`,{name:'A card'})).status).toBe(201);

   // Settings: the blue Trello top bar over the settings frame, the Personal Settings sidebar 296 wide, and the page.
   await page.goto(`${frame}/settings`);
   await expect(inner.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
   await expect(inner.locator('html')).toHaveAttribute('data-theme',theme);
   await expect(inner.locator('.top-bar')).toHaveCSS('background-color','rgb(12, 102, 228)');
   const side=inner.locator('#st-side');
   await expect(side).toBeVisible();
   const frameWidth=await inner.locator('html').evaluate(html=>html.clientWidth);
   const sidebar=await side.evaluate(element=>element.getBoundingClientRect().toJSON());
   expect(Math.round(sidebar.width)).toBe(296);
   expect(Math.round(sidebar.x)).toBe(language==='ar'?frameWidth-296:0);
   const personal=inner.getByRole('navigation',{name:t.personalSettings});
   await expect(personal.getByRole('link')).toHaveText([t.profileTab,t.myActivity,t.myCards,t.settingsTab]);
   await expect(personal.getByRole('link',{name:t.settingsTab})).toHaveAttribute('aria-current','page');
   await expect(inner.getByRole('heading',{level:1,name:t.settingsTab})).toHaveCSS('font-size','24px');
   // The way back sits at the frame's top end, and the collapse chevron folds the sidebar to the page alone.
   const close=inner.getByRole('link',{name:t.close});
   await expect(close).toBeVisible();
   const closeBox=await close.boundingBox();
   expect(Math.round(closeBox!.width)).toBe(40);
   const chevron=inner.locator('#st-collapse');
   await chevron.click();
   await expect(inner.locator('#st-app')).toHaveClass(/is-collapsed/);
   await expect(chevron).toHaveAttribute('aria-expanded','false');
   await chevron.click();
   await expect(inner.locator('#st-app')).not.toHaveClass(/is-collapsed/);
   // Its sections, and no billing, Premium or Upgrade anywhere.
   await expect(inner.getByRole('heading',{name:t.theme})).toBeVisible();
   await expect(inner.getByRole('heading',{name:t.language})).toBeVisible();
   await expect(inner.getByRole('heading',{name:t.accessibility})).toBeVisible();
   const box=inner.getByRole('checkbox',{name:t.colourBlind});
   await expect(box).not.toBeChecked();
   await expect(box).toHaveAccessibleDescription(t.colourBlindSaid);
   await expect(inner.getByText(/billing|premium|upgrade|الفاتورة|بريميوم|ترقية/i)).toHaveCount(0);
   await page.screenshot({path:test.info().outputPath(`account-settings-${language}-${theme}.png`)});
   // The keyboard shortcuts: ? opens Trello's dialog, every shortcut with its keys and what it does, the person's own
   // "Shortcuts enabled" switch, and Escape closes it.
   await page.keyboard.press('?');
   const dialog=inner.getByRole('dialog',{name:t.shortcutsTitle});
   await expect(dialog).toBeVisible();
   await expect(dialog.locator('.sc-row')).toHaveCount(shortcutRows.length);
   for(const [index,row] of [shortcutRows[0],shortcutRows[shortcutRows.length-1]].entries()) {
    const found=dialog.locator('.sc-row').nth(index===0?0:shortcutRows.length-1);
    await expect(found.locator('h3')).toHaveText(t[row.title]);
    await expect(found.locator('kbd')).toHaveText(row.keys.map(key=>key==='@click'?t.keyClick:key));
    await expect(found.locator('p')).toHaveText(t[row.said].split('\n'));
   }
   await expect(dialog.getByRole('checkbox',{name:t.shortcutsEnabled})).toBeChecked();
   // The label-by-number help the old list named is still there (#2362).
   await expect(dialog.getByRole('heading',{name:t.scLabelNumberTitle,exact:true})).toBeVisible();
   await page.screenshot({path:test.info().outputPath(`account-shortcuts-${language}-${theme}.png`)});
   await page.keyboard.press('Escape');
   await expect(dialog).toBeHidden();

   // Profile and Visibility: the person's face, name and Role, and what their boards' people see.
   await personal.getByRole('link',{name:t.profileTab}).click();
   await expect(inner.getByRole('link',{name:t.profileTab})).toHaveAttribute('aria-current','page');
   const banner=inner.locator('.prof-banner');
   await expect(banner).toContainText('مدير');
   await expect(banner.locator('.who span')).toHaveText(t.companyRoleManager);
   await expect(inner.getByText(t.profileSaid)).toBeVisible();
   await expect(inner.getByText(t.profileNote)).toBeVisible();
   await page.screenshot({path:test.info().outputPath(`account-profile-${language}-${theme}.png`)});

   // Activity: under the day it happened, each entry ending with its board.
   await personal.getByRole('link',{name:t.myActivity}).click();
   await expect(inner.getByRole('link',{name:t.myActivity})).toHaveAttribute('aria-current','page');
   await expect(inner.getByRole('heading',{level:1,name:t.myActivity})).toBeVisible();
   await expect(inner.locator('#my-activity > li.acc-day').first()).toHaveText(t.today);
   await page.screenshot({path:test.info().outputPath(`account-activity-${language}-${theme}.png`)});

   // Cards: its table and filters in the frame, the page marked in the sidebar.
   await personal.getByRole('link',{name:t.myCards}).click();
   await expect(inner.getByRole('link',{name:t.myCards})).toHaveAttribute('aria-current','page');
   await expect(inner.getByRole('heading',{level:1,name:t.myCards})).toBeVisible();
   await expect(inner.getByText(t.cardsSaid)).toBeVisible();
   await expect(inner.getByLabel(t.keywordLabel)).toBeVisible();
   await page.screenshot({path:test.info().outputPath(`account-cards-${language}-${theme}.png`)});
  } finally {
   query(`update public.people set language='en',theme='device' where id='${manager}'`);
   await context.close();
  }
 });
}
