import { test, expect, freshSeed, laneRowsAsync, laneRunAsync } from './fresh-seed';
import type { APIRequestContext } from '@playwright/test';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { signIn } from './sign-in';

// #3420 (spec #3413): the Drawer, the Planner, the split screen and the Plan board's own Personal Settings are gone, and
// people's photos show. A board is drawn with no Drawer, Planner or foot bar; Move has no Drawer tab; the avatar menu
// leads to gtmworks's Settings; every old address of the Drawer, the Planner and the Personal Settings leads to the
// board's Home or to Settings; and a comment shows its writer's photo, the initial when they have none.
const reviewer='20000000-0000-0000-0000-000000000003';
const slug='rs-learning', frame=`/c/${slug}/plan`, addon=`/c/${slug}/plan/addon`;
const en=cataloguesOf('addons/plan-board/messages').en;
// A square PNG of one pixel: a photo the browser can draw.
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==','base64');
const call=async(request:APIRequestContext,method:string,path:string,body?:unknown)=>{
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 const text=await answer.text();
 return {status:answer.status(),body:text?JSON.parse(text):null};
};

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });
test.afterAll(async()=>{ await laneRunAsync(`update public.people set photo=null where id='${reviewer}'`); });

test('a board has no Drawer, Planner or foot bar, Move has no Drawer tab, and a comment shows its writer\'s photo (#3420)',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'reviewer@example.com',`/c/${slug}/home`);
 const {request}=page;
 const board=(await call(request,'POST','boards',{name:'Plain board'})).body.id as string;
 const list=(await call(request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
 const card=(await call(request,'POST',`lists/${list}/cards`,{name:'Photo here'})).body.id as string;
 expect((await request.put(`/api/profile/photo?person=${reviewer}`,{headers:{'Content-Type':'image/png'},data:pixel})).status()).toBe(200);
 expect((await call(request,'POST',`cards/${card}/comments`,{body:'With my photo'})).status).toBe(201);

 await page.goto(`${frame}/b/${board}`);
 const inner=page.frameLocator('iframe');
 await expect(inner.locator('main#board')).toBeVisible();
 await expect(inner.locator('.card[data-card] .card-name')).toHaveText('Photo here');
 // No split screen, no foot bar with its Drawer, Planner and Board switch, and no word of either anywhere on the page.
 await expect(inner.locator('#split, #split-bar, #board-panel, .split-bar')).toHaveCount(0);
 await expect(inner.getByText(/\bDrawer\b|\bPlanner\b/)).toHaveCount(0);

 // Move offers the board's form alone: no tab for a Drawer.
 await page.goto(`${frame}/c/${card}`);
 const open=inner.getByRole('dialog',{name:'Photo here'});
 await open.getByRole('button',{name:en.actions,exact:true}).click();
 await open.getByRole('group',{name:en.actions}).getByRole('button',{name:en.moveAction}).click();
 const moving=open.getByRole('dialog',{name:en.moveCard});
 await expect(moving.getByRole('combobox',{name:en.boardLabel})).toBeVisible();
 await expect(moving.getByRole('tab')).toHaveCount(0);
 await page.keyboard.press('Escape');

 // The comment shows its writer's photo, served by the Add-on's photo route to the people of its board (#3514).
 const comment=open.locator('li.comment').filter({hasText:'With my photo'});
 const photo=comment.locator('.face.has-photo img.face-photo');
 await expect(photo).toHaveAttribute('src',`api/people/${reviewer}/photo`);
 await expect.poll(()=>photo.evaluate(image=>(image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
 // With no photo, the initial is drawn alone.
 await laneRunAsync(`update public.people set photo=null where id='${reviewer}'`);
 await page.reload();
 await expect(inner.getByRole('dialog',{name:'Photo here'}).locator('li.comment').filter({hasText:'With my photo'}).locator('.face')).not.toHaveClass(/has-photo/);
});

test('the avatar menu leads to gtmworks\'s Settings, and every old Drawer, Planner and Personal Settings address leads Home or to Settings (#3420)',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'reviewer@example.com',frame);
 // The avatar menu is the Add-on's top bar's, drawn where the page is not inside the Work page (#3702, #3704): its own
 // address here; inside Work gtmworks's rail stands for it.
 await page.goto(`${addon}/`);
 await page.locator('#tb-account').click();
 const account=page.locator('#menu-pop a[target="_top"]').filter({hasText:en.yourAccount});
 await expect(account).toHaveAttribute('href',new RegExp(`/c/${slug}/settings\\?section=account$`));
 await account.click();
 await expect(page).toHaveURL(new RegExp(`/c/${slug}/settings\\?section=account$`));
 await expect(page.getByRole('dialog',{name:'Settings'})).toBeVisible();
 // Each old address, as a bookmark opens it: the Drawer's and the Planner's lead to the board's Home, a Personal
 // Settings page to Settings, its profile or its account.
 for(const [old,to] of [['drawer',`${frame}$`],['planner',`${frame}$`],['inbox',`${frame}$`],['split',`${frame}$`],
  ['profile',`/c/${slug}/settings\\?section=profile$`],['settings',`/c/${slug}/settings\\?section=account$`],['apps',`/c/${slug}/settings\\?section=account$`],
  ['ai',`/c/${slug}/settings\\?section=account$`],['labs',`/c/${slug}/settings\\?section=account$`],['help',`/c/${slug}/settings\\?section=account$`],
  ['privacy',`/c/${slug}/settings\\?section=account$`],['account',`/c/${slug}/settings\\?section=account$`],['switch',`/c/${slug}/settings\\?section=account$`]] as const) {
  await page.goto(`${frame}/${old}`);
  await expect(page,old).toHaveURL(new RegExp(to));
 }
});

test('Create board with AI asked from several tabs at once waits as one act, with no Drawer to hold them (#3420)',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'manager@example.com',`/c/${slug}/home`);
 // The Drawer's row was the lock a board act was asked under; with it gone, the person's own lock keeps one act waiting.
 // An act an earlier run of this test left waiting (the spec repeated in one lane) is withdrawn first (#3492).
 const manager='20000000-0000-0000-0000-000000000002';
 await laneRunAsync(`update public.plan_board_acts n set withdrawn_at=now() from plan_board.agent_acts x
  where x.id=n.id and x.act='board' and x.decided_at is null and x.person_id='${manager}' and n.withdrawn_at is null`);
 const asked=await Promise.all(Array.from({length:6},(_,n)=>call(page.request,'POST','board-acts',{prompt:`A board for December, tab ${n}`})));
 expect(asked.map(one=>one.status)).toEqual(Array(6).fill(201));
 // Never two acts waiting at once: each tab is answered with the act waiting when it asked. The worker may end that act
 // (a Run with no model ends at once) while the tabs still wait their turn, and a tab after it then waits on a new one:
 // so of the acts the tabs were answered with, every one but the newest had ended (#3492).
 const ids=[...new Set(asked.map(one=>one.body.id as string))];
 const acts=await laneRowsAsync(`select x.id,n.ended_at from plan_board.agent_acts x join public.plan_board_acts n on n.id=x.id
  where x.id in (${ids.map(id=>`'${id}'`).join(',')}) order by x.asked_at,x.id`) as {id:string,ended_at:string|null}[];
 expect(acts.length,'every act a tab was answered with is the person\'s').toBe(ids.length);
 // An act's time is its transaction's start, before it waited for the lock, so what holds is that each act but the last
 // had ended: the person's lock gave the next tab a new one only then.
 for(const before of acts.slice(0,-1)) expect(before.ended_at,'an act was made only once the one before it ended').not.toBeNull();
 expect(await laneRunAsync(`select count(*) from plan_board.agent_acts x join public.plan_board_acts n on n.id=x.id
  where x.act='board' and x.decided_at is null and n.withdrawn_at is null and n.ended_at is null and x.person_id='${manager}'`),'one act waits at most').toMatch(/^[01]$/);
});
