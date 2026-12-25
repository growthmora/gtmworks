import { test, expect, freshSeed, laneRunAsync } from './fresh-seed';
import type { Browser, Page } from '@playwright/test';
import en from '../addons/plan-board/messages/board.en.json' with { type: 'json' };
import comments from '../addons/plan-board/messages/comments.en.json' with { type: 'json' };
import sharing from '../addons/plan-board/messages/sharing.en.json' with { type: 'json' };
import { signIn } from './sign-in';

// #4242: a person whose standing on a Plan board changes while they have it open. Taken off it, they are shown none of it,
// an open card included; given another role, or the board changed for everyone, the page is drawn again for what they may do
// now, with no reload of theirs, and never while they are writing.
const frame='/c/rs-learning/plan', addon='/c/rs-learning/plan/addon';
const manager='20000000-0000-0000-0000-000000000002';
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string) {
 const context=await browser.newContext({viewport:{width:1440,height:900}});
 const page=await context.newPage();
 await signIn(page,email,frame);
 const call=async(method:string,path:string,body?:unknown)=>{
  const answer=await page.request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
  return {status:answer.status(),body:JSON.parse(await answer.text()||'null')};
 };
 return {context,page,call};
}
type Person=Awaited<ReturnType<typeof signedIn>>;
/** A private board with the Manager on it, and a card of it. */
async function boardWith(admin:Person) {
 const board=(await admin.call('POST','boards',{name:'Launch',visibility:'private'})).body.id as string;
 expect((await admin.call('POST',`boards/${board}/members`,{person:manager,role:'member'})).status).toBe(201);
 const list=(await admin.call('POST',`boards/${board}/lists`,{name:'Posts'})).body.id as string;
 return {board,card:(await admin.call('POST',`lists/${list}/cards`,{name:'Launch post'})).body.id as string};
}
async function drawn(page:Page,board:string) {
 await page.goto(`${frame}/b/${board}`);
 const inside=page.frameLocator('iframe');
 await expect(inside.locator('#live')).toHaveAttribute('data-live','open');
 await expect(inside.locator('.card')).toHaveCount(1);
 return inside;
}

test('a person taken off a board, or whose board is deleted, is shown none of it, its open card included (#4242)',async({browser})=>{
 const [admin,member]=await Promise.all([signedIn(browser,'reviewer@example.com'),signedIn(browser,'manager@example.com')]);
 try {
  for(const end of ['removed','deleted']) {
   const {board,card}=await boardWith(admin);
   const theirs=await drawn(member.page,board);
   await theirs.locator(`[data-card="${card}"] .card-name`).click();
   await expect(theirs.getByRole('dialog',{name:'Launch post'})).toBeVisible();
   if(end==='removed') expect((await admin.call('DELETE',`boards/${board}/members/${manager}`)).status).toBe(200);
   else {
    expect((await admin.call('PATCH',`boards/${board}`,{closed:true})).status).toBe(200);
    // Closing loads their page anew. A delete heard before that load is answered gives the missing page, which has no
    // board to say it on (#4972): the board is deleted once it stands closed on their page, its card open on it.
    await expect(theirs.locator('#board')).toHaveAttribute('data-closed','true');
    await expect(theirs.locator('#live')).toHaveAttribute('data-live','open');
    await expect(theirs.getByRole('dialog',{name:'Launch post'})).toBeVisible();
    expect((await admin.call('DELETE',`boards/${board}`)).status).toBe(200);
   }
   await expect(theirs.locator('body')).not.toContainText('Launch post');
   await expect(theirs.locator('#canvas')).toHaveText(en.boardMissing);
  }
 } finally { await Promise.all([admin.context.close(),member.context.close()]); }
});

test('a person given another role on a board is offered what it lets them do, and hears its changes, with no reload of theirs (#4242)',async({browser})=>{
 const [admin,member]=await Promise.all([signedIn(browser,'reviewer@example.com'),signedIn(browser,'manager@example.com')]);
 try {
  const {board,card}=await boardWith(admin);
  const theirs=await drawn(member.page,board);
  const complete=theirs.locator(`[data-card="${card}"] .front-complete`);
  await expect(complete).toHaveCount(1);
  for(const [role,may] of [['observer',0],['member',1]] as const) {
   expect((await admin.call('PATCH',`boards/${board}/members/${manager}`,{role})).status).toBe(200);
   await expect(complete).toHaveCount(may);
   await expect(theirs.locator('#live')).toHaveAttribute('data-live','open');
   expect((await admin.call('PATCH',`cards/${card}`,{name:`Seen by the ${role}`})).status).toBe(200);
   await expect(theirs.locator('.card')).toContainText(`Seen by the ${role}`);
  }
 } finally { await Promise.all([admin.context.close(),member.context.close()]); }
});

test('a board whose settings change under someone writing keeps their words until they are saved (#4242)',async({browser})=>{
 const [admin,member]=await Promise.all([signedIn(browser,'reviewer@example.com'),signedIn(browser,'manager@example.com')]);
 try {
  const {board,card}=await boardWith(admin);
  const theirs=await drawn(member.page,board);
  await theirs.locator(`[data-card="${card}"] .card-name`).click();
  const open=theirs.getByRole('dialog',{name:'Launch post'});
  await open.getByRole('button',{name:comments.writeComment}).click();
  const box=open.getByRole('textbox',{name:comments.writeComment});
  await box.fill('Shot at nine');
  // Marked, so the page drawn again is told from this one.
  await theirs.locator('body').evaluate(body=>{ body.dataset.drawnBefore='yes'; });
  const settings=(await admin.call('GET',`boards/${board}`)).body.settings as {companyEditing:boolean};
  expect((await admin.call('PATCH',`boards/${board}`,{companyEditing:!settings.companyEditing})).status).toBe(200);
  // A change made after it is on the page, so the setting's was heard: the words are still there.
  expect((await admin.call('PATCH',`boards/${board}`,{name:'Launch in spring'})).status).toBe(200);
  await expect(theirs.locator('#board-name')).toContainText('Launch in spring');
  await expect(box).toHaveValue('Shot at nine');
  await expect(theirs.locator('body')).toHaveAttribute('data-drawn-before','yes');
  await box.press('Control+Enter');
  await expect(theirs.locator('body')).not.toHaveAttribute('data-drawn-before','yes');
  await expect(theirs.locator('.comments, .card-history, .card-window').first()).toContainText('Shot at nine');
 } finally { await Promise.all([admin.context.close(),member.context.close()]); }
});

test('a board stays, with its open card and what is being written on it, when the person\'s session ends, and goes on once they sign in again',async({browser})=>{
 const [admin,member,elsewhere]=await Promise.all([signedIn(browser,'reviewer@example.com'),signedIn(browser,'manager@example.com'),signedIn(browser,'manager@example.com')]);
 try {
  const {board,card}=await boardWith(admin);
  const theirs=await drawn(member.page,board);
  await theirs.locator(`[data-card="${card}"] .card-name`).click();
  const open=theirs.getByRole('dialog',{name:'Launch post'});
  await open.getByRole('button',{name:comments.writeComment}).click();
  const box=open.getByRole('textbox',{name:comments.writeComment});
  await box.fill('Shot at nine');
  // Signed out on every device, from another one.
  expect((await elsewhere.page.request.post('/api/account/sign-out',{data:{all:true},headers:{'content-type':'application/json'}})).status()).toBe(200);
  // The board is read again after the refusal, without a session: nothing of it goes, and what is said stays a sign-in
  // asked for, never a connection that is down (#4452).
  const readAgain=member.page.waitForResponse(answer=>answer.url().endsWith('/addon/api/me')&&answer.status()===401);
  await box.press('Control+Enter');
  await readAgain;
  await expect(theirs.locator('body')).toContainText(en.signedOutHere);
  await expect(theirs.locator('#live')).toHaveAttribute('data-live','reconnecting');
  await expect(theirs.locator('body')).not.toContainText(en.boardMissing);
  await expect(theirs.locator('body')).not.toContainText(en.saveFailedAway);
  await expect(theirs.locator('body')).toContainText(en.signedOutHere);
  await expect(box).toHaveValue('Shot at nine');
  // Signed in again in another tab, the board goes on by itself and the words are saved from where they were.
  const tab=await member.context.newPage();
  await signIn(tab,'manager@example.com',frame);
  await expect(theirs.locator('#live')).toHaveAttribute('data-live','open',{timeout:40000});
  await expect(box).toHaveValue('Shot at nine');
  await box.press('Control+Enter');
  // Drawn at once, and in the store once saved: one comment, though it was pressed twice.
  const saved=async()=>((await admin.call('GET',`cards/${card}/history`)).body.comments as {body:string}[]).map(one=>one.body);
  await expect.poll(saved,{timeout:15000}).toEqual(['Shot at nine']);
 } finally { await Promise.all([admin,member,elsewhere].map(one=>one.context.close())); }
});

test('one removed from the Company is no more in the list of a board\'s members, and is again once they are back',async({browser})=>{
 const [owner,admin]=await Promise.all([signedIn(browser,'omar@example.com'),signedIn(browser,'reviewer@example.com')]);
 const company='10000000-0000-0000-0000-000000000001', viewer='20000000-0000-0000-0000-000000000004';
 const standing=(gone:boolean)=>laneRunAsync(`update public.members set removed_at=${gone?'now()':'null'} where company_id='${company}' and person_id='${viewer}'`);
 try {
  const {board}=await boardWith(admin);
  expect((await admin.call('POST',`boards/${board}/members`,{person:viewer,role:'observer'})).status).toBe(201);
  const listed=async()=>((await owner.call('GET',`boards/${board}/members`)).body.members as {id:string,name:string}[]);
  expect((await listed()).map(one=>one.id)).toContain(viewer);
  await standing(true);
  const without=await listed();
  expect(without.map(one=>one.id)).not.toContain(viewer);
  expect(without.every(one=>one.name)).toBe(true);
  await standing(false);
  expect((await listed()).map(one=>one.id)).toContain(viewer);
 } finally { await standing(false); await Promise.all([owner,admin].map(one=>one.context.close())); }
});

test('a request to join opens from its notification, and once approved the asker changes the board with no reload of theirs (#5189)',async({browser})=>{
 const [admin,asker]=await Promise.all([signedIn(browser,'reviewer@example.com'),signedIn(browser,'manager@example.com')]);
 try {
  // A board of the Company: the Manager reads it, and is not on it.
  const board=(await admin.call('POST','boards',{name:'Spring tasting',visibility:'company'})).body.id as string;
  const list=(await admin.call('POST',`boards/${board}/lists`,{name:'To do'})).body.id as string;
  const card=(await admin.call('POST',`lists/${list}/cards`,{name:'Book the room'})).body.id as string;
  const theirs=await drawn(asker.page,board);
  const head=theirs.locator('.board-head'), row=(await head.boundingBox())!.height;
  await expect(theirs.locator('#next-step')).toBeVisible();
  await theirs.getByRole('button',{name:en.askToJoin}).click();
  await expect(theirs.locator('#ask-button')).toHaveText(en.askedToJoin);
  // The strip says it once, on the one row it had.
  await expect(theirs.locator('#next-step')).toBeHidden();
  expect((await head.boundingBox())!.height).toBe(row);
  await theirs.locator(`[data-card="${card}"] .card-name`).click();
  const open=theirs.getByRole('dialog',{name:'Book the room'});
  await expect(open).toBeVisible();
  await expect(open.getByRole('button',{name:comments.writeComment})).toHaveCount(0);

  // The Admin, elsewhere: the bell's line leads to the request itself, and leaves the address as the board's.
  await admin.page.goto('/c/rs-learning/chat');
  await admin.page.getByRole('button',{name:/^Notifications/}).click();
  await admin.page.getByRole('dialog',{name:'Notifications'}).getByText(/asked to join the board Spring tasting/).click();
  const share=admin.page.frameLocator('iframe').getByRole('dialog',{name:sharing.shareTitle});
  const request=share.locator(`[data-request="${manager}"]`);
  await expect(request).toBeVisible();
  await expect(share.getByRole('tab',{name:new RegExp(sharing.joinRequests)})).toBeFocused();
  await expect(admin.page).toHaveURL(new RegExp(`/plan/b/${board}$`));
  await request.getByRole('button',{name:sharing.approve}).click();

  // The asker's page opens up by itself, their card still open on it.
  await expect(open.getByRole('button',{name:comments.writeComment})).toBeVisible();
  await expect(theirs.locator('#ask-button')).toHaveCount(0);
  await open.getByRole('button',{name:comments.writeComment}).click();
  await open.getByRole('textbox',{name:comments.writeComment}).fill('Booked for Tuesday');
  await open.getByRole('textbox',{name:comments.writeComment}).press('Control+Enter');
  await expect(open).toContainText('Booked for Tuesday');
  // A reload of the Admin's page opens the board alone.
  await admin.page.reload();
  await expect(admin.page.frameLocator('iframe').locator('#live')).toHaveAttribute('data-live','open');
  await expect(share).toHaveCount(0);
 } finally { await Promise.all([admin.context.close(),asker.context.close()]); }
});

test('someone waiting at a private board\'s address reads it once the notification that they are on it is pressed (#5189)',async({browser})=>{
 const [admin,asker]=await Promise.all([signedIn(browser,'reviewer@example.com'),signedIn(browser,'manager@example.com')]);
 try {
  const board=(await admin.call('POST','boards',{name:'Quiet launch',visibility:'private'})).body.id as string;
  await asker.page.goto(`${frame}/b/${board}`);
  const theirs=asker.page.frameLocator('iframe');
  await theirs.getByRole('button',{name:en.askToJoin}).click();
  await expect(theirs.getByText(en.askedToJoin)).toBeVisible();
  await expect(asker.page).toHaveURL(new RegExp(`/plan/b/${board}$`));
  expect((await admin.call('PUT',`boards/${board}/requests/${manager}`,{role:'member'})).status).toBe(200);
  await asker.page.getByRole('button',{name:/^Notifications/}).click();
  await asker.page.getByRole('dialog',{name:'Notifications'}).getByText(/added you to the board Quiet launch/).click();
  await expect(theirs.locator('#live')).toHaveAttribute('data-live','open');
  await expect(theirs.locator('#board-name')).toContainText('Quiet launch');
 } finally { await Promise.all([admin.context.close(),asker.context.close()]); }
});
