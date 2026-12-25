import { test, expect, freshSeed, laneRunAsync } from './fresh-seed';
import type { Page } from '@playwright/test';
import { signIn } from './sign-in';

// The phone shell's one overlay (#3984, ADR 0075): at 390 x 844 the drawer and Lead's dock are one layer, so opening one
// closes the other; the dock covers the screen with its one head, its note above the chat and the chat's composer, the
// suggestions scroll above that composer, Back and Escape close the open overlay and stay on the page, and a chat's
// head keeps its title's words beside the import action.
const company='10000000-0000-0000-0000-000000000001';
const id=(n:number)=>`69840000-0000-0000-0000-${String(n).padStart(12,'0')}`;
const [lead,writer]=[1,2].map(id);

test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 // Two Agents, so Lead's empty chat is the main Agent's, with its three suggestions.
 await laneRunAsync(`insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
  ('${lead}','${company}','${id(11)}','Lead',true,'co-${company.replaceAll('-','')}'),
  ('${writer}','${company}','${id(12)}','Writer',false,'co-${company.replaceAll('-','')}')`);
});
test.beforeEach(async({page})=>{ await page.setViewportSize({width:390,height:844}); });

type Box={x:number,y:number,width:number,height:number};
const meets=(a:Box,b:Box)=>a.x<b.x+b.width&&b.x<a.x+a.width&&a.y<b.y+b.height&&b.y<a.y+a.height;
const shown=async(page:Page,selector:string)=>{ const node=page.locator(selector).first(); return await node.isVisible()?node.boundingBox():null; };
// The overlays open now: the drawer slid in, the dock drawn.
const overlays=async(page:Page)=>({drawer:await page.locator('.sidebar.is-open').count(),dock:await page.locator('.lead-dock').count()});
const dockFrame=(page:Page)=>page.frameLocator('iframe.dock-frame');

test('the drawer then the dock, and the dock then the drawer, leave exactly one overlay, and nothing of the dock lies on another part',async({page})=>{
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${lead}`);
 await page.getByRole('button',{name:/^Open menu/}).click();
 await expect(page.locator('#sidebar')).toHaveAttribute('aria-modal','true');
 // ⌘J opens the dock from any page, the open drawer's included: the drawer closes under it.
 await page.keyboard.press('Control+KeyJ');
 await expect(page.locator('.lead-dock')).toBeVisible();
 await expect.poll(()=>overlays(page)).toEqual({drawer:0,dock:1});
 await expect(page.locator('#sidebar')).not.toHaveAttribute('aria-modal','true');
 // The dock covers the screen as a modal dialog with its one head: the page's top bar and tab bar are under it.
 await expect(page.getByRole('dialog',{name:'Lead, beside this page'})).toHaveAttribute('aria-modal','true');
 await expect.poll(()=>page.locator('.lead-dock').boundingBox()).toEqual({x:0,y:0,width:390,height:844});
 for(const under of ['.m-top .mobile-menu','.shell-tabbar .tab-item']) {
  const centre=await page.locator(under).first().evaluate(node=>{ const box=node.getBoundingClientRect(); return document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)?.closest('.lead-dock')!==null; });
  expect(centre,`${under} is under the dock`).toBe(true);
 }
 // The frame shows the chat alone: no second top bar or chat head inside it.
 await expect(dockFrame(page).locator('.composer')).toBeVisible();
 for(const head of ['.m-top','.chat__top','.frame-head']) await expect(dockFrame(page).locator(head).first()).toBeHidden();
 // The head, the note, the chat's composer and the drawer's footer, where drawn: no two meet (the tab bar is under the dock, above).
 const frame=(await page.locator('iframe.dock-frame').boundingBox())!;
 const composer=(await dockFrame(page).locator('.composer').first().boundingBox())!;
 const boxes:Record<string,Box|null>={head:await shown(page,'.dock-head'),note:await shown(page,'.dock-foot'),
  composer,drawerFoot:await shown(page,'.drawer-foot')};
 expect(composer.y+composer.height,'the composer is inside the dock').toBeLessThanOrEqual(frame.y+frame.height+0.5);
 expect(boxes.head&&boxes.note&&boxes.composer).toBeTruthy();
 const parts=Object.entries(boxes).filter((entry):entry is [string,Box]=>entry[1]!==null);
 for(const [one,a] of parts) for(const [other,b] of parts) if(one<other) expect(meets(a,b),`${one} and ${other} meet`).toBe(false);
 // The note sits above the chat and its composer.
 expect(boxes.note!.y+boxes.note!.height).toBeLessThanOrEqual(frame.y+0.5);
 // The reverse: a press that opens the drawer while the dock is open (its button is under the dock) closes the dock.
 await page.locator('.mobile-menu').dispatchEvent('click');
 await expect.poll(()=>overlays(page)).toEqual({drawer:1,dock:0});
 await expect(page.locator('.lead-dock')).toHaveCount(0);
 // With the drawer open, the page's tab bar is behind its scrim, never beside it, and the drawer's footer meets nothing.
 await expect(page.locator('.scrim')).toBeVisible();
 const tab=await page.locator('.shell-tabbar .tab-item').last().evaluate(node=>{ const box=node.getBoundingClientRect(); return document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)?.closest('.scrim,#sidebar')!==null; });
 expect(tab,'the tab bar is under the scrim or the drawer').toBe(true);
 const foot=(await shown(page,'.drawer-foot'))!;
 expect(foot).not.toBeNull();
 expect(foot.y+foot.height).toBeLessThanOrEqual(844.5);
});

test('the third suggestion scrolls above the composer, on a phone screen and a shorter one',async({page})=>{
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${lead}`);
 for(const height of [844,600]) {
  await page.setViewportSize({width:390,height});
  await page.getByRole('button',{name:/^Ask Lead|^Open Lead/}).first().click();
  const card=dockFrame(page).locator('.suggest button').nth(2);
  await expect(card).toBeVisible();
  // The suggestion pressed at the first height is kept as a draft, and the dock opened again brings it back once its page
  // is wired: the composer grows by its words and their line, so the places are measured only after that (#4968).
  if(height===600) await expect(dockFrame(page).locator('.composer__ctx').filter({hasText:'Restored your unsent message'})).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  const [seen,composer]=[(await card.boundingBox())!,(await dockFrame(page).locator('.composer').first().boundingBox())!];
  expect(seen.y+seen.height,`at ${height}px the third card ends above the composer`).toBeLessThanOrEqual(composer.y);
  await card.click();
  await expect(dockFrame(page).getByRole('textbox',{name:'Message'})).not.toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(page.locator('.lead-dock')).toHaveCount(0);
 }
});

test('Back and Escape close the open overlay and stay on the page, and the next Back leaves it as before',async({page})=>{
 await signIn(page,'omar@example.com',`/c/rs-learning/approvals`);
 await page.goto(`/c/rs-learning/chat/${lead}`);
 const here=page.url();
 await page.getByRole('button',{name:/^Open menu/}).click();
 await expect(page.locator('.sidebar.is-open')).toHaveCount(1);
 await page.goBack();
 await expect(page.locator('.sidebar.is-open')).toHaveCount(0);
 expect(page.url()).toBe(here);
 await page.getByRole('button',{name:/^Ask Lead|^Open Lead/}).first().click();
 await expect(page.locator('.lead-dock')).toBeVisible();
 await page.goBack();
 await expect(page.locator('.lead-dock')).toHaveCount(0);
 expect(page.url()).toBe(here);
 // Escape closes it and takes its Back step with it: the next Back leaves the page.
 await page.getByRole('button',{name:/^Ask Lead|^Open Lead/}).first().click();
 await expect(page.locator('.lead-dock')).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(page.locator('.lead-dock')).toHaveCount(0);
 await page.getByRole('button',{name:/^Open menu/}).click();
 await page.keyboard.press('Escape');
 await expect(page.locator('.sidebar.is-open')).toHaveCount(0);
 await expect.poll(()=>page.evaluate(()=>!!(history.state as {gwOverlay?:boolean}|null)?.gwOverlay)).toBe(false);
 await page.goBack();
 await expect(page).toHaveURL(/\/c\/rs-learning\/approvals/);
});

test('a chat\'s head on a phone keeps its title\'s first words beside the import action, which is its icon alone',async({page})=>{
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${lead}`);
 const title=page.locator('.chat__top .head-pill__title');
 await expect(title).toHaveText('New chat');
 const importer=page.getByRole('button',{name:'Continue from Claude Code or Codex'});
 await expect(importer).toBeVisible();
 expect(await importer.boundingBox()).toMatchObject({width:44,height:44});
 // The characters the title shows unclipped: every one of "New chat" here, and never fewer than four.
 const showing=await title.evaluate(node=>{
  const text=node.firstChild as Text; const edge=node.getBoundingClientRect().right; const range=document.createRange(); let count=0;
  for(let at=1;at<=text.length;at++) { range.setStart(text,0); range.setEnd(text,at); if(range.getBoundingClientRect().right<=edge+0.5) count=at; }
  return count;
 });
 expect(showing).toBeGreaterThan(3);
 expect(meets((await title.boundingBox())!,(await importer.boundingBox())!)).toBe(false);
});

test('Screen notes join the phone shell\'s one overlay owner: opening them closes the drawer or dock, and opening either closes them', async ({ page }) => {
 await signIn(page, 'omar@example.com', `/c/rs-learning/chat/${lead}`);
 await expect(page.locator('.sn-layer')).toHaveCount(1);
 await page.getByRole('button', { name: /^Open menu/ }).click();
 await expect(page.locator('#sidebar')).toHaveClass(/is-open/);
 await page.locator('#drawer-notes').click();
 await expect(page.locator('.sn-bar')).toBeVisible();
 await expect(page.locator('#sidebar')).not.toHaveClass(/is-open/);
 await expect(page.locator('.lead-dock')).toHaveCount(0);
 // Opening the dock closes the notes layer and leaves exactly the dock open.
 await page.keyboard.press('Control+KeyJ');
 await expect(page.locator('.lead-dock')).toBeVisible();
 await expect(page.locator('.sn-bar')).toBeHidden();
 // Opening the notes again closes the dock.
 await page.keyboard.press('Control+Period');
 await expect(page.locator('.sn-bar')).toBeVisible();
 await expect(page.locator('.lead-dock')).toHaveCount(0);
 // Opening the drawer (its menu button stays over the notes) closes the notes layer.
 await page.locator('.mobile-menu').click();
 await expect(page.locator('#sidebar')).toHaveClass(/is-open/);
 await expect(page.locator('.sn-bar')).toBeHidden();
});

// #4435: the ⋯ of a row in the drawer's list opens a sheet, which is an overlay of the shell like the others.
test('a row\'s sheet joins the one overlay owner: the drawer gives way to it, the dock, the notes and the drawer close it, and Back goes back one at a time',async({page})=>{
 const chat=id(21);
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,created_at,last_message_at,read_at) values ('${chat}','${company}','20000000-0000-0000-0000-000000000001','${lead}','Lead',now(),now(),now()) on conflict do nothing`);
 await signIn(page,'omar@example.com','/c/rs-learning/approvals');
 await page.goto(`/c/rs-learning/chat/${lead}`);
 const here=page.url();
 const all=async()=>({...await overlays(page),sheet:await page.locator('dialog.thread-sheet').count()});
 const button=page.locator('#sb-recent .thread-row').first().locator('.thread-more');
 const openSheet=async()=>{ await button.click(); await expect.poll(all).toEqual({drawer:0,dock:0,sheet:1}); };
 await page.getByRole('button',{name:/^Open menu/}).click();
 await openSheet();
 // Nothing of the drawer is beside it: its head and its acts meet no footer.
 await expect(page.locator('.drawer-foot')).toBeHidden();
 await expect(page.locator('.app-layout')).toHaveAttribute('data-overlay','sheet');
 await page.goBack();
 await expect.poll(all).toEqual({drawer:1,dock:0,sheet:0});
 await expect(button).toBeFocused();
 await openSheet();
 await page.keyboard.press('Escape');
 await expect.poll(all).toEqual({drawer:1,dock:0,sheet:0});
 await openSheet();
 await page.locator('.m-lead').dispatchEvent('click');
 await expect.poll(all).toEqual({drawer:0,dock:1,sheet:0});
 await page.locator('.mobile-menu').dispatchEvent('click');
 await expect.poll(all).toEqual({drawer:1,dock:0,sheet:0});
 await openSheet();
 await page.locator('.mobile-menu').dispatchEvent('click');
 await expect.poll(all).toEqual({drawer:1,dock:0,sheet:0});
 // Screen notes, over the sheet and under it.
 await openSheet();
 await page.keyboard.press('Control+Period');
 await expect(page.locator('.sn-bar')).toBeVisible();
 await expect.poll(all).toEqual({drawer:0,dock:0,sheet:0});
 await page.getByRole('button',{name:/^Open menu/}).click();
 await expect(page.locator('.sn-bar')).toBeHidden();
 await openSheet();
 await page.goBack();
 await expect.poll(all).toEqual({drawer:1,dock:0,sheet:0});
 await page.goBack();
 await expect.poll(all).toEqual({drawer:0,dock:0,sheet:0});
 expect(page.url()).toBe(here);
 await expect.poll(()=>page.evaluate(()=>!!(history.state as {gwOverlay?:number}|null)?.gwOverlay)).toBe(false);
 await page.goBack();
 await expect(page).toHaveURL(/\/c\/rs-learning\/approvals/);
});

// The dock's keyboard (#5205). On a computer its chat's message box has the cursor as soon as it is drawn, with what was
// typed until then, and the app's own keys work from inside it. On a phone the box waits for the finger; a Viewer has none.
test('on a computer Ask Lead puts the cursor and the words typed at once in its message box, and Ctrl+J and Ctrl+K stay the app\'s there (#5205)',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com','/c/rs-learning/approvals');
 const dock=page.locator('.lead-dock'), box=dockFrame(page).locator('textarea.composer__input'), opener=page.locator('.top-lead');
 await expect(opener).toBeVisible();
 // "N" is the page's key for a new chat: here it is the message's first letter.
 await page.keyboard.press('Control+KeyJ');
 await page.keyboard.type('new numbers please');
 await expect(box).toHaveValue('new numbers please');
 await expect(box).toBeFocused();
 expect(new URL(page.url()).pathname).toBe('/c/rs-learning/approvals');
 // The app's search, over the page and not inside the dock.
 await page.keyboard.press('Control+KeyK');
 const search=page.getByRole('combobox',{name:'Search'}).or(page.getByRole('dialog',{name:'Search'})).first();
 await expect(search).toBeVisible();
 await expect(dockFrame(page).getByRole('dialog')).toHaveCount(0);
 await page.keyboard.press('Escape');
 await expect(search).toBeHidden();
 // Closed, it gives the cursor back to the box, and Ctrl+J from there closes the dock it was opened with.
 await expect(box).toBeFocused();
 await page.keyboard.press('Control+KeyJ');
 await expect(dock).toHaveCount(0);
 // By its button too, with the words left there, and the keyboard back on it after; the other chat takes the cursor as it is chosen.
 await opener.click();
 await expect(box).toBeFocused();
 await page.keyboard.press('Control+KeyJ');
 await expect(opener).toBeFocused();
 await opener.press('Enter');
 await expect(box).toBeFocused();
 // This lane's Engine has no Team chat: a page with the box alone stands for it.
 await page.route(`**/c/rs-learning/team/${lead}`,route=>route.fulfill({contentType:'text/html',body:'<textarea class="composer__input" aria-label="Message"></textarea>'}));
 await dock.getByRole('button',{name:'Team',exact:true}).click();
 await expect(page.locator('iframe.dock-frame')).toHaveAttribute('src',`/c/rs-learning/team/${lead}`);
 await expect(box).toBeFocused();
 await page.keyboard.type('now');
 await expect(box).toHaveValue('now');
 await page.keyboard.press('Escape');
 await expect(dock).toHaveCount(0);
 expect(new URL(page.url()).pathname).toBe('/c/rs-learning/approvals');
 // A chat slow to come: what is typed meanwhile waits for its box, an Arabic keyboard's letters too, and follows the words left there.
 let draw=()=>{}; let held=Promise.resolve();
 const hold=()=>{ held=new Promise<void>(done=>{ draw=done; }); };
 await page.route(`**/c/rs-learning/chat/${lead}`,async route=>{ await held; await route.continue(); });
 hold(); await page.keyboard.press('Control+KeyJ');
 await expect(dock).toBeFocused();
 await page.keyboard.type(' next: ');
 // Playwright's keyboard has no Arabic layout: a real one's press, by its letter.
 for(const key of 'خطة') await dock.dispatchEvent('keydown',{key,bubbles:true,cancelable:true});
 draw();
 await expect(box).toHaveValue(/^new numbers please\n? next: خطة$/);
 await expect(box).toBeFocused();
 await page.keyboard.press('Control+KeyJ');
 await expect(dock).toHaveCount(0);
 // Whoever goes elsewhere before the box is drawn stays there, and what they had typed goes nowhere.
 hold(); await page.keyboard.press('Control+KeyJ');
 await expect(dock).toBeFocused();
 await page.keyboard.type('lost');
 await opener.focus(); draw();
 await expect(box).toBeVisible();
 await expect(box).toHaveValue(/^new numbers please\n? next: خطة$/);
 await expect(opener).toBeFocused();
});

// The Plan board is a page in a frame too, and its keys come out of it the same way.
test('Ctrl+J pressed in the Plan board opens Ask Lead over it, and pressed again gives the board its keys back (#5205)',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com','/c/rs-learning/plan');
 const dock=page.locator('.lead-dock'), box=dockFrame(page).locator('textarea.composer__input'), board=page.locator('.plan-board-frame iframe');
 await expect(board.contentFrame().getByRole('main')).toBeVisible();
 await expect(board).toBeFocused();
 await page.keyboard.press('Control+KeyJ');
 await page.keyboard.type('new board please');
 await expect(box).toHaveValue('new board please');
 await expect(box).toBeFocused();
 await page.keyboard.press('Control+KeyJ');
 await expect(dock).toHaveCount(0);
 await expect(board).toBeFocused();
});

test('on a phone the dock opens with its message box at rest, and a Viewer\'s dock keeps the focus (#5205)',async({page})=>{
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${writer}`);
 await page.locator('.m-lead').click();
 await expect(dockFrame(page).locator('textarea.composer__input')).toBeVisible();
 await expect(page.locator('.lead-dock')).toBeFocused();
 await page.context().clearCookies();
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'viewer@example.com','/c/rs-learning/approvals');
 await page.keyboard.press('Control+KeyJ');
 await expect(dockFrame(page).locator('main')).toBeVisible();
 await expect(page.locator('.lead-dock')).toBeFocused();
});
