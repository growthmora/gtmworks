import { test, expect, type Locator } from './fresh-seed';
import { signIn } from './sign-in';
import { asAdmin, holdReads, unprefetched, watchPlaceholders, wholePages } from './slow-reads';
import { i18n } from '../lib/i18n.mjs';

// The Numbers page (#35; lab). The seed's Company has kept no figures, so the page offers the three ways to bring them; the
// waiting list's rows and the agents' week's log lines are gtmworks's own records, and their Cards are the Engine board's,
// which no Engine in this lane answers (#3284).
const {t}=i18n();

const numbersPath='/c/rs-learning/numbers';

test('the Numbers page lists what waits on its reader from their own list',async({page})=>{
 const placeholders=await watchPlaceholders(page);
 await wholePages(page,url=>url.pathname===numbersPath);
 await signIn(page,'omar@example.com',numbersPath);
 // The page's own panel: a part of the page still on its way waits, hidden, outside <main> until React puts it in
 // place, and a count read there would be read twice.
 const panel=page.getByRole('main').locator('.panel--wait');
 await expect(panel.getByRole('heading',{name:t('numbersWaitingYou')})).toBeVisible();
 // Its Cards are the Engine board's (#3284), and no Engine answers in this lane, so the board is never read: the panel
 // says so and counts nothing it does not know, over the reader's own rows the server drew (none in the seed). A read
 // board's count, the sidebar pill's sum, is numbers-board.spec.ts's.
 const unread=panel.locator('.wait-empty[role="status"]');
 await expect(unread).toBeVisible();
 await expect(unread).toHaveText(t('numbersBoardUnread'));
 await expect(panel.locator('.panel__h .muted')).toHaveText('');
 await expect(panel.locator('.panel-row')).toHaveCount(0);
 await expect(panel.getByText(t('numbersNothingWaiting'))).toHaveCount(0);

 // A page that arrives whole shows no placeholder (#172): opened, reached from the sidebar, or for another period.
 const board=page.locator('.rs-empty');
 await expect(board.getByRole('button',{name:/Paste a sheet/})).toBeVisible();
 await page.locator('.shell-rail [data-place="work"]').click();
 // On a computer the Plan board's page draws the Work page's head row, its tabs first, inside its frame (#3704).
 await page.frameLocator('iframe[name="gw-plan"]').getByRole('navigation',{name:'Work'}).getByRole('link',{name:'Kanban'}).click();
 await expect(page.locator('.board')).toBeVisible();
 await page.locator(`.shell-rail a[href="${numbersPath}"]`).click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/numbers$/);
 await expect(board).toBeVisible();
 // The period is the page's own and stays in its address, so the page opened again shows it, and no figure is read twice.
 const week=page.getByRole('group',{name:'Period'}).getByRole('button',{name:'7 days'});
 await week.click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/numbers\?period=7$/);
 await page.reload();
 await expect(week).toHaveAttribute('aria-pressed','true');
 await expect.poll(placeholders.waiting).toBe(0);
 expect(placeholders.seen()).toEqual([]);
});

// The figures read the Agents' rows of the last 7 days in the log, and a filter is only weighed on rows a read finds: the
// log needs one, of an Agent the reader sees, for the figures to wait. Written with triggers off, taken away after.
const ads=(n:number)=>`6c000000-0000-0000-0000-00000000000${n}`;
const agentWeek={
 set:`  insert into public.hermes_agents(id,company_id,connection_id,name,profile) values ('${ads(2)}','10000000-0000-0000-0000-000000000001','${ads(1)}','Ads','slow-numbers');
  insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at) values
   ('10000000-0000-0000-0000-000000000001','${ads(2)}','agent','Ads','agent','${ads(2)}','agent_changed','{"agent_name":"Ads"}','hermes_agent_audit',691173,now()-interval '1 hour');`,
 unset:`delete from public.company_log where source='hermes_agent_audit' and source_id=691173;
  delete from public.hermes_agents where id='${ads(2)}';`,
};
const where=async(locator:Locator)=>{ const box=(await locator.boundingBox())!; return {x:Math.round(box.x),y:Math.round(box.y),width:Math.round(box.width)}; };

// The figures' read of the log waits on the test's own lock (holdReads), which the test lets go once it has seen the
// placeholder, so the placeholder is there for as long as the test needs it and no clock decides when the figures come.
// The page opens through the router on the test's own activation (unprefetched), because a prefetched page that is still
// on its way makes the router wait for it whole, and the page that then draws is the figures' with no placeholder.
test('while its figures are slow Numbers holds their place with a busy placeholder, and they take it',async({page})=>{
 const placeholders=await watchPlaceholders(page);
 // Only the figures read the log (Figures in app/c/[slug]/numbers/page.tsx); the page's frame and the sidebar do not.
 await unprefetched(page);
 await asAdmin(agentWeek.unset); await asAdmin(agentWeek.set);
 let figures:Awaited<ReturnType<typeof holdReads>>|undefined;
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  const placeholder=page.locator('.numbers-page [aria-busy="true"]');
  figures=await holdReads('company_log');
  // The activation opens the page through the router, so the frame this case guards is the one the router streams, not
  // a document the browser loaded.
  await page.evaluate(()=>{ (window as unknown as {routerOpened?:number}).routerOpened=1; });
  await page.locator(`.shell-rail a[href="${numbersPath}"]`).focus(); await page.keyboard.press('Enter');
  await expect(placeholder).toBeVisible();
  expect(await page.evaluate(()=>(window as unknown as {routerOpened?:number}).routerOpened),'the page came through the router').toBe(1);
  await expect(placeholder).toHaveText(t('numbersLoading'));
  await expect(page).toHaveURL(/\/c\/rs-learning\/numbers$/);
  const head=await where(placeholder.locator('.sk').first());
  figures.letGo();
  await expect(page.locator('.rs-empty')).toBeVisible();
  await expect(placeholder).toHaveCount(0);
  expect((await where(page.locator('.rs-head'))).y,'the page keeps its place').toBe(head.y);
  expect(placeholders.seen()).toEqual([t('numbersLoading')]);
 } finally { await figures?.stop(); await asAdmin(agentWeek.unset); }
});
