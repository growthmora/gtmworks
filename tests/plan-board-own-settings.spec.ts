import { test, expect, freshSeed, laneRowsAsync } from './fresh-seed';
import type { APIRequestContext } from '@playwright/test';
import { signIn } from './sign-in';

// #3462: a person's own Plan board choices changed in gtmworks's Settings › Your account while a board is open beside it.
// Settings are a page of the frame (#3812), opened from the board by the gear; colour-blind friendly mode and keyboard
// shortcuts switched there are drawn on the board gone back to. A Settings left open after someone else signed in on the browser names the
// earlier person: its change is refused, said as such, and the choice of whoever is signed in now is kept.
const omar='20000000-0000-0000-0000-000000000001', manager='20000000-0000-0000-0000-000000000002';
const slug='rs-learning', frame=`/c/${slug}/plan`, addon=`/c/${slug}/plan/addon`;
const settingsOf=(page:import('@playwright/test').Page)=>page.getByRole('main',{name:'Settings'});
const choicesOf=async(person:string)=>(await laneRowsAsync<{colour_blind:boolean,shortcuts:boolean}>(`select colour_blind,shortcuts from plan_board.person_settings where person_id='${person}'`))[0]??null;
const makeBoard=async(request:APIRequestContext,name:string)=>{
 const made=await request.post(`${addon}/api/boards`,{headers:{'content-type':'application/json'},data:JSON.stringify({name})});
 expect(made.status()).toBe(201);
 return (await made.json()).id as string;
};

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

test('colour-blind mode and shortcuts switched in Settings are drawn on the board gone back to (#3462, #3812)',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/${slug}/home`);
 const board=await makeBoard(page.request,'Live settings');
 // A Plan card with a label: its bar on the card's front shows its pattern in colour-blind mode alone.
 const ask=async(method:string,path:string,body?:unknown)=>(await page.request.fetch(`${addon}/api/${path}`,{method,headers:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)})).json();
 const list=(await ask('POST',`boards/${board}/lists`,{name:'Ideas'})).id as string;
 const card=(await ask('POST',`lists/${list}/cards`,{name:'Labelled'})).id as string;
 const label=(await ask('GET',`boards/${board}`)).labels[0].id as string;
 await ask('POST',`cards/${card}/labels`,{label});
 await page.goto(`${frame}/b/${board}`);
 const inner=page.frameLocator('iframe');
 const bar=inner.locator(`.card[data-card="${card}"] .label-bar`);
 await expect(inner.locator('main#board')).not.toHaveClass(/colour-blind/);
 await expect(bar).toHaveCSS('background-image','none');
 await expect(inner.locator('body')).toHaveAttribute('data-shortcuts','on');
 // Settings are a page of the frame (#3812), opened from the board by the rail's gear: the board is left, and the choices
 // switched there are saved on the person's own row.
 await page.locator('.shell-rail #btn-settings').click();
 const settings=settingsOf(page);
 await settings.locator('#sov-nav-account').click();
 const blind=settings.getByRole('switch',{name:'Colour-blind friendly mode'}), keys=settings.getByRole('switch',{name:'Plan board shortcuts'});
 await blind.click();
 await expect(blind).toHaveAttribute('aria-checked','true');
 await keys.click();
 await expect(keys).toHaveAttribute('aria-checked','false');
 expect(await choicesOf(omar)).toEqual({colour_blind:true,shortcuts:false});
 // Back on the board, it is drawn with both.
 await page.goBack();
 await expect(inner.locator('main#board')).toHaveClass(/colour-blind/);
 await expect(bar).toHaveCSS('background-image',/gradient/);
 await expect(inner.locator('body')).toHaveAttribute('data-shortcuts','off');
});

test('a Settings left open after someone else signed in refuses its change and keeps theirs (#3462)',async({page,context})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/${slug}/settings?section=account`);
 const settings=settingsOf(page);
 const blind=settings.getByRole('switch',{name:'Colour-blind friendly mode'});
 const before=await blind.getAttribute('aria-checked');
 const managerBefore=await choicesOf(manager);
 // Another person signs in on the same browser, in another tab.
 await context.clearCookies();
 const other=await context.newPage();
 await signIn(other,'manager@example.com',`/c/${slug}/home`);
 await blind.click();
 await expect(settings.getByRole('alert')).toHaveText('Someone else signed in on this browser since. Open Settings again.');
 await expect(blind).toHaveAttribute('aria-checked',before!);
 expect(await choicesOf(manager)).toEqual(managerBefore);
});
