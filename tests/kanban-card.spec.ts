import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { motionEnded } from './settled';

// Spec #831 (#835): a Card on the board opens in the approved Card window (design-reference-card: openCard,
// renderCardWin) over the board, two columns, and full screen in one column on a phone, with everything the Company's
// fake Engine keeps about it: its description as Markdown with its to-do items and their count, its Agent, its column
// and symbol, what it waits for, its summary when done, and the Comments, Activity and Runs tabs. Its address opens it
// on load, through sign-in; a Viewer reads it and is offered nothing that writes; a tab the Engine stops answering for
// keeps what it last read while the rest of the window still draws.
const query=laneRunAsync;
const pq='10000000-0000-0000-0000-000000000001';
const pqProfile=`co-${pq.replaceAll('-','')}`;
const ads=randomUUID(), adsProfile=`ag-${ads.replaceAll('-','')}`;
const seo=randomUUID(), seoProfile=`ag-${seo.replaceAll('-','')}`;
const viewer='20000000-0000-0000-0000-000000000004';
const board='/c/pq-learning/work/kanban';
let fake:Awaited<ReturnType<typeof laneHermes>>;
const cards:Record<string,string>={};
const brief=['## Steps','- [x] Read last month’s numbers','- [ ] Draft three ads','- [ ] Send them for review','','Keep the **price** in every ad: [the course page](https://example.com/course).'].join('\n');

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 await query(`do $$ begin
   insert into public.agent_profiles(agent_id,company_id) values ('${ads}','${pq}'),('${seo}','${pq}');
   insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${ads}','${pq}','Ads',false,'${adsProfile}'),
    ('${seo}','${pq}','Seo',false,'${seoProfile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${pq}','${pqProfile}',true)
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
   insert into public.member_agent_access(company_id,person_id,agent_id) values ('${pq}','${viewer}','${ads}');
  end $$;`);
 const kanban=fake.settings.kanban;
 cards.page=kanban.task({title:'Course page copy',status:'running',assignee:adsProfile}).id;
 cards.ads=kanban.task({title:'December ad copy',status:'todo',assignee:adsProfile,body:brief,tenant:'December campaign'}).id;
 kanban.link(cards.page,cards.ads);
 cards.report=kanban.task({title:'Weekly report',status:'done',assignee:adsProfile,body:'Numbers for the week.'}).id;
 const asked=kanban.run(cards.report,{profile:adsProfile,status:'blocked',outcome:'blocked',summary:'Which week should I cover?',ended_at:Math.floor(Date.now()/1000)});
 kanban.event(cards.report,'claimed',{run_id:asked.id},asked.id);
 kanban.event(cards.report,'blocked',{reason:'Which week?'},asked.id);
 kanban.comment(cards.report,adsProfile,'Which week should I cover?');
 kanban.comment(cards.report,'Omar Hale','The last one, 29 Oct to 4 Nov.');
 kanban.event(cards.report,'unblocked',null);
 const finished=kanban.run(cards.report,{profile:adsProfile,status:'done',outcome:'completed',summary:'Sent the weekly report for 29 Oct to 4 Nov to the team.',ended_at:Math.floor(Date.now()/1000)});
 kanban.event(cards.report,'claimed',{run_id:finished.id},finished.id);
 kanban.event(cards.report,'completed',null,finished.id);
 cards.hidden=kanban.task({title:'Seo keywords for the diploma',status:'ready',assignee:seoProfile}).id;
 // #2794: a Run the provider's usage limit stopped; the Engine put the Task back to Ready and waits out the cooldown.
 cards.limited=kanban.task({title:'Facebook post draft',status:'ready',assignee:adsProfile}).id;
 const limited=kanban.run(cards.limited,{profile:adsProfile,status:'rate_limited',outcome:'rate_limited',error:'pid 54835 exited rate-limited (quota wall)',ended_at:Math.floor(Date.now()/1000)});
 kanban.event(cards.limited,'claimed',{run_id:limited.id},limited.id);
 kanban.event(cards.limited,'rate_limited',null,limited.id);
 kanban.event(cards.limited,'respawn_guarded',{reason:'rate_limit_cooldown'});
 kanban.event(cards.limited,'respawn_guarded',{reason:'rate_limit_cooldown'});
});
test.afterAll(async()=>{ await fake?.close(); });

const windowOf=(page:Page)=>page.getByRole('dialog');
const cardLink=(page:Page,id:string)=>page.locator(`#board-cols .kcard[data-card="${id}"] a`);
const at=(path:string)=>new RegExp(`${path.replace('?','\\?')}$`);

test('a click or Enter opens a Card over the board at an address that reloads; Escape and Close give the Card the keyboard back',async({page})=>{
 await signIn(page,'omar@example.com',board);
 const sheet=windowOf(page);
 await cardLink(page,cards.ads).click();
 await expect(sheet).toBeVisible();
 await expect(page).toHaveURL(at(`${board}?card=${cards.ads}&board=default`));
 await expect(sheet.getByRole('heading',{level:2})).toHaveText('December ad copy');
 await expect(page.locator(`#board-cols .kcard[data-card="${cards.ads}"]`)).toBeAttached();
 await page.keyboard.press('Escape');
 await expect(sheet).toHaveCount(0);
 await expect(page).toHaveURL(at(`${board}?board=default`));
 await expect(cardLink(page,cards.ads)).toBeFocused();

 await page.keyboard.press('Enter');
 await expect(sheet).toBeVisible();
 await expect(page).toHaveURL(at(`${board}?card=${cards.ads}&board=default`));
 await page.reload();
 await expect(sheet.getByRole('heading',{level:2})).toHaveText('December ad copy');
 await expect(page.locator(`#board-cols .kcard[data-card="${cards.ads}"]`)).toBeAttached();
 await sheet.getByRole('button',{name:'Close the task',exact:true}).click();
 await expect(sheet).toHaveCount(0);
 await expect(page).toHaveURL(at(`${board}?board=default`));
 await expect(cardLink(page,cards.ads)).toBeFocused();
});

test('the window opens as a side peek at the board\'s end, opens full with the details beside, and full screen in one column on a phone',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com',`${board}?card=${cards.ads}`);
 const sheet=windowOf(page);
 const details=sheet.getByRole('complementary',{name:'Task details'});
 await expect(details).toBeVisible();
 await motionEnded(sheet,'the card\'s sheet');
 // The new layout's side peek (#3705, #3811; design-reference-layout's `.peek`): not modal, 600px at the page's end edge
 // from the columns' top to the bottom, the page head and the board beside it still usable, one column (the details under
 // the title).
 // Its end is the page's end (the end of `.board-view`, the box it is placed in), wherever the shell's Agent strip or Lead's
 // dock ends the page (#3815); the board's columns end where it begins (#3800).
 const columns=page.locator('.board-view > .board-cols');
 // Read again until they agree: the head above the columns is still drawing its parts as the window opens, and each moves
 // both, the window a frame after the columns.
 const placed=()=>Promise.all([sheet.boundingBox(),columns.boundingBox(),page.locator('.board-view:has(> .cw[open])').boundingBox()]);
 await expect.poll(async()=>{ const [peek,cols,view]=await placed();
  const end=Math.round(view!.x+view!.width); return Object.values(peek!).map(Math.round).map((value,side)=>value-[end-600,Math.round(cols!.y),600,900-Math.round(cols!.y)][side]); }).toEqual([0,0,0,0]);
 const [peek,,view]=await placed(); const end=Math.round(view!.x+view!.width);
 const [top,side]=await Promise.all([sheet.locator('.cw-top').boundingBox(),details.boundingBox()]);
 expect(await sheet.evaluate(element=>element.matches(':modal'))).toBe(false);
 // Where columns are past the board's end, its gutter (design-reference-layout: .board-edge) sits between them and the
 // window: the columns end where it begins and it ends where the window begins.
 // The board's pager (BoardPager) learns the room the open window leaves a frame after it opens, so both are read again
 // until the gutter it draws, or its absence, and the columns' end agree.
 const edge=page.locator('.board-view .board-edge:not(.is-start)');
 await expect.poll(async()=>{
  const gutter=await edge.count()?await edge.boundingBox():null, now=(await columns.boundingBox())!;
  // [where the columns end less where the gutter (or else the window) begins, where the gutter ends less the window's start]
  return [Math.round(now.x+now.width)-(gutter?Math.round(gutter.x):end-600),gutter?Math.round(gutter.x+gutter.width)-(end-600):0]; }).toEqual([0,0]);
 expect(side!.y).toBeGreaterThan(top!.y+top!.height-1);
 // The page head's controls and the board's other Tasks take a press while it is open: another Task opens in the same window.
 await page.getByRole('button',{name:'New task'}).first().click({trial:true});
 // The board keeps room at its end as wide as the peek, so a column under it scrolls out to beside it.
 const pageCard=page.locator(`#board-cols .kcard[data-card="${cards.page}"]`);
 await pageCard.evaluate(element=>element.closest('.col')!.scrollIntoView({inline:'start',block:'nearest'}));
 expect((await pageCard.boundingBox())!.x+(await pageCard.boundingBox())!.width).toBeLessThan(peek!.x);
 await cardLink(page,cards.page).click();
 await expect(page).toHaveURL(at(`${board}?card=${cards.page}&board=default`));
 await expect(sheet).toHaveCount(1);
 await cardLink(page,cards.ads).click();
 await expect(sheet.getByRole('heading',{level:2})).toHaveText('December ad copy');
 // Open full: the details sit beside the rest, at the reading direction's end.
 await sheet.getByRole('button',{name:'Open full'}).click();
 // The columns' box is read again: a line above them (the board's own status while it reads) can come or go meanwhile,
 // and the window follows the columns' top. It covers the board from its start, the start gutter's too (#3800).
 const [wide,fullTop,fullSide,colsNow]=await Promise.all([sheet.boundingBox(),sheet.locator('.cw-top').boundingBox(),details.boundingBox(),columns.boundingBox()]);
 expect(Object.values(wide!).map(Math.round)).toEqual([Math.round(view!.x),Math.round(colsNow!.y),end-Math.round(view!.x),900-Math.round(colsNow!.y)]);
 expect(fullSide!.x).toBeGreaterThanOrEqual(fullTop!.x+fullTop!.width-1);
 expect(Math.abs(fullSide!.y-fullTop!.y)).toBeLessThan(40);
 await sheet.getByRole('button',{name:'Side peek'}).click();
 await page.setViewportSize({width:390,height:844});
 await expect.poll(async()=>(await sheet.boundingBox())!.width).toBe(390);
 await motionEnded(sheet,'the card\'s sheet');
 const [phone,phoneTop,phoneSide]=await Promise.all([sheet.boundingBox(),sheet.locator('.cw-top').boundingBox(),details.boundingBox()]);
 // The window rises into place as it opens: its box is read once it has settled, to the pixel. It is the whole screen above
 // the tab bar, which stays reachable; the page head it covers is not drawn (#3811).
 expect(Object.values(phone!).map(Math.round)).toEqual([0,0,390,788]);
 await expect(page.locator('.shell-tabbar')).toBeVisible();
 await expect(page.locator('.frame-head')).toBeHidden();
 // One column: the details below the description, as wide as it.
 expect(phoneSide!.y).toBeGreaterThan(phoneTop!.y+phoneTop!.height-1);
 expect(phoneSide!.x).toBeLessThan(phoneTop!.x+1);
});

test('the window reads the Card from the Engine: its description with its to-dos, its details, and what it waits for, which opens',async({page})=>{
 await signIn(page,'omar@example.com',`${board}?card=${cards.ads}`);
 const sheet=windowOf(page);
 const description=sheet.locator('.de');
 await expect(description.getByRole('heading',{name:'Steps'})).toBeVisible();
 await expect(description.getByRole('checkbox',{name:'Read last month’s numbers'})).toHaveAttribute('aria-checked','true');
 await expect(description.getByRole('checkbox',{name:'Draft three ads'})).toHaveAttribute('aria-checked','false');
 await expect(description.locator('.de-prog')).toHaveText('1/3 done');
 await expect(description.locator('b')).toHaveText('price');
 await expect(description.getByRole('link',{name:'the course page'})).toHaveAttribute('href','https://example.com/course');
 const details=sheet.getByRole('complementary',{name:'Task details'});
 // A Member who may write reads the Assignee on its menu's button (the menu is the next case's).
 await expect(details.getByRole('button',{name:'Assignee: Ads'})).toBeVisible();
 // A Company with no Business line shows no line, whatever the Card's tenant, and the word Project is gone (#1158).
 await expect(details).not.toContainText('Business line');
 await expect(details).not.toContainText('Project');
 await expect(details).not.toContainText('December campaign');
 // It waits for another Card, which its symbol and its details name; the chip opens that Card.
 await expect(sheet.locator('.cw-status')).toContainText('Todo');
 await expect(sheet.locator('.cw-status').getByRole('img',{name:'Waiting for another task'})).toBeVisible();
 const waits=details.getByRole('link',{name:'Course page copy · Running'});
 await expect(waits).toBeVisible();
 await waits.click();
 await expect(page).toHaveURL(at(`${board}?card=${cards.page}&board=default`));
 await expect(sheet.getByRole('heading',{level:2})).toHaveText('Course page copy');
 await expect(sheet.locator('.cw-status')).toContainText('Running');
 await expect(details.getByRole('link',{name:'December ad copy · Todo'})).toBeVisible();
 // Back returns to the Card it was opened from; Close then goes back to the board as it was.
 await page.goBack();
 await expect(page).toHaveURL(at(`${board}?card=${cards.ads}&board=default`));
 await expect(sheet.getByRole('heading',{level:2})).toHaveText('December ad copy');
 await sheet.getByRole('button',{name:'Close the task',exact:true}).click();
 await expect(sheet).toHaveCount(0);
 await expect(page).toHaveURL(at(`${board}?board=default`));
 await page.goto(`${board}?card=${cards.page}`);
 // A Card with no comments, activity beyond its making, or Runs says so in each tab.
 await expect(sheet.getByRole('tabpanel')).toHaveText('No comments yet');
});

test('a done Card shows its summary above the tabs, and its comments, activity and Runs from the Engine',async({page})=>{
 await signIn(page,'omar@example.com',`${board}?card=${cards.report}`);
 const sheet=windowOf(page);
 const summary=sheet.locator('.cw-sum');
 await expect(summary).toHaveText('Sent the weekly report for 29 Oct to 4 Nov to the team.');
 const [result,tabs]=await Promise.all([summary.boundingBox(),sheet.getByRole('tablist').boundingBox()]);
 expect(result!.y+result!.height).toBeLessThanOrEqual(tabs!.y);
 await expect(sheet.locator('.cw-status')).toContainText('Done');
 // Comments, each under its author and with its time.
 const panel=sheet.getByRole('tabpanel');
 await expect(sheet.getByRole('tab',{name:'Comments 2'})).toHaveAttribute('aria-selected','true');
 const rows=panel.locator('.lg-row');
 await expect(rows).toHaveCount(2);
 await expect(rows.nth(0).locator('.lg-name')).toHaveText('Ads');
 await expect(rows.nth(0).locator('.lg-note')).toHaveText('Which week should I cover?');
 await expect(rows.nth(1).locator('.lg-name')).toHaveText('Omar Hale');
 await expect(rows.nth(1).locator('.lg-time')).toHaveText(/\d{1,2}:\d{2}/);
 // Activity: the Engine's events in words, by the keyboard as a tab list.
 await sheet.getByRole('tab',{name:'Comments 2'}).focus();
 await page.keyboard.press('ArrowRight');
 await expect(sheet.getByRole('tab',{name:/^Activity \d+$/})).toBeFocused();
 await expect(panel.locator('.lg-line')).toHaveText(['Task made','Started working','Stopped on a question','Commented','Commented','Going on again','Started working','Finished']);
 await expect(panel.locator('[data-event="blocked"] .lg-meta')).toContainText('Ads');
 await expect(panel.locator('[data-event="commented"] .lg-meta')).toContainText([/Ads/,/Omar Hale/]);
 // Runs: each attempt, newest first, with its state and summary.
 await page.keyboard.press('ArrowRight');
 await expect(sheet.getByRole('tab',{name:'Runs 2'})).toHaveAttribute('aria-selected','true');
 await expect(panel.locator('.cw-run__t')).toHaveText(['#2 · Ads · Finished','#1 · Ads · Stopped on a question']);
 await expect(panel.locator('.cw-run__n')).toHaveText(['Sent the weekly report for 29 Oct to 4 Nov to the team.','Which week should I cover?']);
});

test('a Run the provider\'s usage limit stopped reads so in its Runs and once in the Activity, never as Finished',async({page})=>{
 await signIn(page,'omar@example.com',`${board}?card=${cards.limited}`);
 const sheet=windowOf(page);
 const panel=sheet.getByRole('tabpanel');
 await sheet.getByRole('tab',{name:/^Activity \d+$/}).click();
 await expect(panel.locator('.lg-line')).toHaveText(['Task made','Started working','The model provider didn’t take it: it is tried again by itself']);
 await expect(panel.locator('[data-event="rate_limited"] .lg-meta')).toContainText('Ads');
 await sheet.getByRole('tab',{name:'Runs 1'}).click();
 await expect(panel.locator('.cw-run__t')).toHaveText(['#1 · Ads · Put back: the model provider didn’t take it']);
 await expect(sheet).not.toContainText('pid 54835');
});

test('a Viewer opens the window and is offered nothing that writes; a Card of an Agent hidden from them, or of another Company, does not open',async({page})=>{
 await signIn(page,'viewer@example.com',`${board}?card=${cards.report}`);
 const sheet=windowOf(page);
 await expect(sheet.locator('.cw-sum')).toBeVisible();
 await expect(sheet.getByRole('img',{name:'Read only'})).toBeVisible();
 await expect(sheet.locator('.ro-line')).toHaveText('Read only');
 await expect(sheet.getByRole('textbox')).toHaveCount(0);
 // Its only buttons widen the side peek (#3705), open the copies (#4908), close the window and pick a tab; nothing else is a control.
 const names=await sheet.getByRole('button').evaluateAll(buttons=>buttons.map(button=>button.getAttribute('aria-label')??button.textContent?.trim()));
 expect(names.slice(0,3)).toEqual(['Open full','More','Close the task']);
 expect(names.slice(3).every(name=>/^(Comments|Activity|Runs) \d+$/.test(name??''))).toBe(true);
 await expect(sheet.locator('input, textarea, select, [contenteditable="true"], form')).toHaveCount(0);
 await expect(sheet.getByRole('checkbox')).toHaveCount(0);
 // A Card given to an Agent hidden from the Viewer is not on their board, on the page or on the route.
 const hidden=await page.request.get(`/api/board/card?company=${pq}&card=${cards.hidden}`);
 expect(hidden.status()).toBe(404);
 expect(await hidden.text()).not.toContain('Seo keywords');
 await page.goto(`${board}?card=${cards.hidden}`);
 await expect(sheet.getByRole('alert')).toHaveText('Not on your board: perhaps removed, or given to an Agent you can’t see.');
 await expect(sheet).not.toContainText('Seo keywords');
 // Alder's board is closed to the Viewer, who is no Member there: the route finds no Card.
 expect((await page.request.get(`/api/board/card?company=10000000-0000-0000-0000-000000000003&card=${cards.report}`)).status()).toBe(404);
});

test('nothing the browser is sent for a Card names a profile, the Engine\'s address or its key, and a malformed read is refused',async({page})=>{
 const answers:string[]=[];
 page.on('response',response=>{ if(/text|json|javascript/.test(response.headers()['content-type']||'')) void response.text().then(body=>answers.push(body),()=>{}); });
 await signIn(page,'omar@example.com',`${board}?card=${cards.report}`);
 await expect(windowOf(page).locator('.cw-sum')).toBeVisible();
 const read=await page.request.get(`/api/board/card?company=${pq}&card=${cards.report}`);
 expect(read.status()).toBe(200);
 answers.push(await read.text(),await page.content());
 for(const leak of [fake.settings.key,fake.address,fake.managementAddress,adsProfile,pqProfile]) expect(answers.some(body=>body.includes(leak)),leak).toBe(false);
 expect((await page.request.get(`/api/board/card?company=${pq}&card=..%2Fboard`)).status()).toBe(400);
 expect((await page.request.get(`/api/board/card?company=not-a-company&card=${cards.report}`)).status()).toBe(400);
});

test('a tab the Engine stops answering for keeps what it last read, and the rest of the window still draws',async({page})=>{
 await signIn(page,'omar@example.com',`${board}?card=${cards.report}`);
 const sheet=windowOf(page);
 const panel=sheet.getByRole('tabpanel');
 await expect(panel.locator('.lg-row')).toHaveCount(2);
 fake.settings.managedFail=(method,path)=>path.startsWith('/api/plugins/kanban/tasks/')?500:null;
 try {
  // The refused read itself: a read the live stream started before the Engine stopped answering may still come back 200.
  const again=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/board/card'&&response.status()===503);
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  expect((await again).status()).toBe(503);
  await expect(sheet.getByRole('status').filter({hasText:'Couldn’t refresh the task. Showing what it last read.'})).toBeVisible();
  await expect(panel.locator('.lg-row')).toHaveCount(2);
  await expect(sheet.locator('.cw-sum')).toBeVisible();
  // A Card opened while the Engine does not answer draws what the board holds of it, and its tabs say they wait.
  await page.goto(`${board}?card=${cards.page}`);
  await expect(sheet.getByRole('heading',{level:2})).toHaveText('Course page copy');
  await expect(sheet.locator('.cw-status')).toContainText('Running');
  await expect(sheet.getByRole('complementary',{name:'Task details'})).toContainText('Assignee:Ads');
  await expect(panel.getByRole('alert')).toHaveText('The task couldn’t be read. Trying again.');
  await expect(sheet.getByRole('tab')).toHaveCount(4);
 } finally { fake.settings.managedFail=null; }
});

test('a Member who may write gives an open Task to an Agent or to nobody from its Assignee menu, and no person is offered',async({page})=>{
 const kanban=fake.settings.kanban;
 const task=kanban.task({title:'Course reel script',status:'todo',assignee:adsProfile});
 await signIn(page,'omar@example.com',`${board}?card=${task.id}`);
 const sheet=windowOf(page);
 const assignee=sheet.getByRole('button',{name:'Assignee: Ads'});
 await expect(assignee).toBeVisible();
 // The menu offers the Agents the reader sees and nobody: no Member and no "Assign to me" (ADR 0050 item 5).
 await assignee.click();
 const menu=sheet.getByRole('menu',{name:'Assignee'});
 await expect(menu.getByRole('menuitemradio',{name:'Assign to me'})).toHaveCount(0);
 await expect(menu.getByRole('menuitemradio',{name:'Marta'})).toHaveCount(0);
 await menu.getByRole('menuitemradio',{name:'No one'}).click();
 await expect.poll(()=>task.assignee).toBeNull();
 await expect(sheet.getByRole('button',{name:'Assignee: No one'})).toBeFocused();
 // Given to an Agent: the Engine's Task is the Agent's, and the board's Task shows its face.
 await sheet.getByRole('button',{name:'Assignee: No one'}).click();
 await menu.getByRole('menuitemradio',{name:'Ads'}).click();
 await expect.poll(()=>task.assignee).toBe(adsProfile);
 await expect(sheet.getByRole('button',{name:'Assignee: Ads'})).toBeVisible();
 await expect(page.locator(`#board-cols .kcard[data-card="${task.id}"]`)).toHaveAccessibleName(/Assignee: Ads/);
 // Escape closes the menu, not the Task.
 await sheet.getByRole('button',{name:'Assignee: Ads'}).click();
 await page.keyboard.press('Escape');
 await expect(menu).toHaveCount(0);
 await expect(sheet).toBeVisible();
 // A Task an Agent is working now asks first (#4908): Cancel keeps its Agent, and a yes stops it and gives the Task away.
 Object.assign(task,{status:'running',claim_lock:'host:1'});
 kanban.event(task.id,'claimed',null);
 await expect(sheet.getByRole('button',{name:'Stop Ads'}),'the open Task hears it began').toBeVisible();
 await sheet.getByRole('button',{name:'Assignee: Ads'}).click();
 await menu.getByRole('menuitemradio',{name:'No one'}).click();
 const question=sheet.getByRole('group',{name:'An Agent is working on it. Stop it and leave the task to no one?'});
 await question.getByRole('button',{name:'Cancel'}).click();
 await expect(question).toHaveCount(0);
 expect([task.assignee,task.status]).toEqual([adsProfile,'running']);
 await sheet.getByRole('button',{name:'Assignee: Ads'}).click();
 await menu.getByRole('menuitemradio',{name:'No one'}).click();
 await question.getByRole('button',{name:'Stop and reassign'}).click();
 await expect(sheet.getByRole('button',{name:'Assignee: No one'})).toBeVisible();
 await expect.poll(()=>[task.assignee,task.status]).toEqual([null,'ready']);
});

test('an open Card follows the Engine live: a comment added there shows in its window, with no reload',async({page})=>{
 const kanban=fake.settings.kanban;
 const card=kanban.task({title:'Course launch email',status:'running',assignee:adsProfile}).id;
 const opened:string[]=[];
 page.on('websocket',socket=>opened.push(new URL(socket.url()).pathname));
 await signIn(page,'omar@example.com',`${board}?card=${card}`);
 const sheet=windowOf(page);
 await expect(sheet.getByRole('tabpanel')).toHaveText('No comments yet');
 await expect.poll(()=>opened.includes('/api/board/events')).toBe(true);
 // The page asked for again, not an address the page itself wrote, which 'framenavigated' says as well.
 let reloaded=false;
 page.on('request',request=>{ if(request.isNavigationRequest()&&request.frame()===page.mainFrame()) reloaded=true; });
 // The Agent working it comments on the Engine, and a person answers; each shows in the open window within seconds.
 kanban.comment(card,adsProfile,'Draft is ready for a look.');
 await expect(sheet.getByRole('tabpanel').locator('.lg-note')).toHaveText(['Draft is ready for a look.'],{timeout:3000});
 await expect(sheet.getByRole('tab',{name:'Comments 1'})).toBeVisible();
 kanban.comment(card,'Mona','Use the new price.');
 await expect(sheet.getByRole('tabpanel').locator('.lg-note')).toHaveText(['Draft is ready for a look.','Use the new price.'],{timeout:3000});
 expect(reloaded).toBe(false);
});
