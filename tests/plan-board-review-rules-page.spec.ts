import { test, expect, freshSeed } from './fresh-seed';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { answer, call, cardIn, contentOf, en, feedOpen, fill, frame, isolated, people, phone, signedIn, waitingOn, wide } from './content-lane';
import { settled } from './settled';

// #5841: what a person sees of rules that send a card to review: the ready-made sets mapped to their own lists, the line at a
// list's head, each card that was sent or not and why, the reviewer's page, and the answers no rule routes; by the keyboard
// alone and by touch. Arabic and English are what people write; the interface is English. plan-board-review-rules.spec.ts
// holds what the store does.
const names={draft:'Draft table',review:'مراجعة المحتوى قبل النشر',out:'Blue shelf',back:'يحتاج تعديل',lost:'Cellar'};
/** Presses Tab until a control has the keyboard. */
async function tabTo(page:Page,control:Locator,key='Tab') {
 await expect(control).toBeVisible();
 for(let left=120;left;left--) { if(await control.evaluate(one=>one===document.activeElement)) return; await page.keyboard.press(key); }
 throw new Error(`the keyboard never reached ${control}`);
}
/** An option of a select chosen as the keyboard chooses it: its words typed, or its place reached with the arrows. */
async function pick(page:Page,select:Locator,value:string) {
 await tabTo(page,select);
 await page.keyboard.press('Home');
 for(let left=30;left&&await select.inputValue()!==value;left--) await page.keyboard.press('ArrowDown');
 await expect(select).toHaveValue(value);
}
const boardOf=async(admin:APIRequestContext,name:string)=>{
 const board=(await call(admin,'POST','boards',{name,visibility:'private'})).body.id as string;
 expect((await call(admin,'POST',`boards/${board}/members`,{person:people.reviewer,role:'member'})).status).toBe(201);
 const lists={} as Record<keyof typeof names,string>;
 for(const [key,said] of Object.entries(names)) lists[key as keyof typeof names]=(await call(admin,'POST',`boards/${board}/lists`,{name:said})).body.id;
 return {board,lists};
};
const pieceIn=async(admin:APIRequestContext,list:string,name:string,channel:string,text:string)=>{
 const card=await cardIn(admin,list,name);
 expect((await call(admin,'POST',`cards/${card}/content/channels`,{name:channel,text})).status).toBe(201);
 return card;
};
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

for(const [width,viewport] of [[1440,wide],[390,phone]] as const) test(`at ${width} px an Admin adds the content set by the keyboard alone, the list says what it does, each card says whether it was sent, and an answer without a rule is offered one (#5841)`,async({browser},testInfo)=>{
 test.setTimeout(180000);
 const small=width===390;
 const admin=await signedIn(browser,'manager@example.com',{viewport}), reviewer=await signedIn(browser,'reviewer@example.com',{viewport,hasTouch:small});
 const {page,inner}=admin, panel=inner.locator('#automation-panel'), set=panel.locator('[data-set="content"]');
 const shot=async(name:string,of=page)=>{ await testInfo.attach(`${name}-${width}`,{body:await of.screenshot({animations:'disabled'}),contentType:'image/png'}); };
 /** Nothing goes past the panel's side, and on a phone each control is a finger's target. */
 const fits=async(part:Locator,box:Locator)=>{
  expect(await box.evaluate(one=>one.scrollWidth-one.clientWidth)).toBeLessThanOrEqual(0);
  if(small) for(const one of await part.locator('button:visible, select:visible, input:visible, summary:visible').all()) expect((await one.boundingBox())!.height,await one.evaluate(node=>node.id||node.className)).toBeGreaterThanOrEqual(43.5);
 };
 try {
  const {board,lists}=await boardOf(admin.request,`Harbour ${width}`);
  await page.goto(`${frame}/b/${board}`);
  await expect(inner.locator('[data-list]').first()).toBeVisible();
  await expect(inner.locator('.list-enters, .card-sent, .content-button')).toHaveCount(0);

  // The sets: no list is chosen by its name, and Add waits for each choice, the reviewer last.
  await page.goto(`${frame}/b/${board}?automation=rules`);
  await expect(panel.locator('#automation-title')).toBeVisible();
  await expect(panel.locator('#answers-unrouted')).toHaveCount(0);
  await tabTo(page,panel.locator('[data-auv="sets"]')); await page.keyboard.press('Enter');
  await expect(panel.locator('#automation-title')).toHaveText(en.ruleSets);
  for(const select of await panel.locator('.rule-set select').all()) expect(await select.inputValue()).toBe('');
  const add=set.locator('#rule-set-content-add'), problem=set.locator('#rule-set-content-problem');
  await expect(problem).toHaveText(en.ruleSetMissing);
  await pick(page,set.locator('#rule-set-content-review'),lists.review);
  await pick(page,set.locator('#rule-set-content-scheduled'),lists.review);
  await pick(page,set.locator('#rule-set-content-changes'),lists.back);
  await expect(problem).toHaveText(en.ruleSetSame);
  await tabTo(page,set.locator('#rule-set-content-scheduled'),'Shift+Tab');
  await pick(page,set.locator('#rule-set-content-scheduled'),lists.out);
  await expect(problem).toHaveText(en.ruleSetNoReviewer);
  await expect(add).toBeDisabled();
  await pick(page,set.locator('#rule-set-content-reviewer'),people.reviewer);
  await expect(add).toBeEnabled();
  // The one answer the set leaves is said, and left as it is here.
  await expect(set.getByText(en.ruleSetLeaves_rejected)).toBeVisible();
  await expect(set.locator('#rule-set-content-rejected')).toHaveValue('');
  await expect(set.locator('.rule-set-rules li')).toHaveCount(3);
  await fits(set,panel.locator('#automation-main'));
  await shot('set');
  await tabTo(page,add); await page.keyboard.press('Enter');
  await expect(panel.getByText(fill(en.ruleSetAdded,en.ruleSet_content))).toBeVisible();
  expect((await call(admin.request,'GET',`boards/${board}/rules`)).body.rules).toHaveLength(3);

  // A rejection is routed by nothing, said on the rules screen, which offers a rule for it.
  await tabTo(page,panel.locator('[data-auv="rules"]'),'Shift+Tab'); await page.keyboard.press('Enter');
  const unrouted=panel.locator('#answers-unrouted');
  await expect(unrouted.locator('li p')).toHaveText([en.answerUnrouted_rejected]);
  await fits(unrouted,panel.locator('#automation-main'));
  await shot('unrouted');
  await pick(page,unrouted.locator('#answer-rejected'),lists.lost);
  await tabTo(page,unrouted.locator('#answer-rejected-add')); await page.keyboard.press('Enter');
  await expect(unrouted).toHaveCount(0);
  await expect(panel.locator('.rule-says').filter({hasText:names.lost})).toHaveCount(1);

  // The board: the line at the list's head, and a card that was sent beside one that was not.
  const ready=await pieceIn(admin.request,lists.draft,'Lighthouse open day','Harbour radio','On the air'), empty=await pieceIn(admin.request,lists.draft,'جدول المد والجزر','نشرة الحي','');
  await page.goto(`${frame}/b/${board}`);
  const at=(key:keyof typeof names)=>inner.locator(`.lists > [data-list="${lists[key]}"]`), line=at('review').locator('.list-enters');
  const front=(card:string)=>inner.locator(`.card[data-card="${card}"] .card-sent`);
  await expect(line).toHaveText(`${en.enteringHead_added}: ${en.ruleSendToReview}`);
  await expect(inner.locator('.list-enters')).toHaveCount(1);
  for(const card of [ready,empty]) expect((await call(admin.request,'PATCH',`cards/${card}`,{list:lists.review,position:1})).status).toBe(200);
  await expect(front(ready)).toHaveText(en.enteringWaiting,{timeout:30000});
  const why=fill(en.enteringNot,fill(en.contentNoText,'نشرة الحي'));
  await expect(front(empty)).toHaveText(why,{timeout:30000});
  await line.scrollIntoViewIfNeeded();
  if(small) expect((await line.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
  await shot('board');
  // The open card says the same where its content is.
  await page.goto(`${frame}/c/${empty}`);
  await settled(inner.locator('.card-window'),'the open card');
  await expect(inner.locator('.card-content .content-unsent')).toHaveText(why);

  // The reviewer's button and page say how many were not sent, and leads to each.
  await reviewer.page.goto(`${frame}/b/${board}`);
  await expect(reviewer.inner.locator('.content-button')).toHaveAttribute('aria-label',`${fill(en.contentReviewCount,1)}, ${en.contentUnsentOne}`);
  await expect(reviewer.inner.locator(small?'.content-unsent-pill':'.content-unsent-count')).toHaveText(small?'1':en.contentUnsentOne);
  await expect(reviewer.inner.locator(small?'.content-unsent-pill':'.content-unsent-count')).toBeVisible();
  await shot('reviewer-board',reviewer.page);
  await feedOpen(reviewer.page,reviewer.inner,board);
  const left=reviewer.inner.locator('#content-not-sent');
  await expect(left.locator('summary')).toHaveText(en.contentUnsentOne);
  if(small) await left.locator('summary').tap(); else { await tabTo(reviewer.page,left.locator('summary')); await reviewer.page.keyboard.press('Enter'); }
  await expect(left.locator('li')).toContainText([fill(en.contentNoText,'نشرة الحي')]);
  await expect(left.getByRole('link',{name:'جدول المد والجزر'})).toHaveAttribute('href',`c/${empty}`);
  await fits(left,reviewer.inner.locator('#content-feed'));
  // Under the title, never squeezed beside it.
  const [title,listed]=[await reviewer.inner.locator('.content-head h1').boundingBox(),await left.boundingBox()];
  expect(listed!.y).toBeGreaterThanOrEqual(title!.y+title!.height);
  await shot('feed',reviewer.page);

  // Accepted, it moves on by itself, and the page says so without being opened again.
  await page.goto(`${frame}/b/${board}`);
  await expect(front(ready)).toHaveText(en.enteringWaiting);
  expect((await answer(reviewer.request,(await waitingOn(reviewer.request,board))[0].id,'accepted')).status).toBe(200);
  await expect(at('out').locator(`[data-card="${ready}"]`)).toHaveCount(1,{timeout:30000});
  await expect(front(ready)).toHaveCount(0);

  // The line opens the rules it says, and is right at once when one is changed, turned off or deleted.
  await line.focus(); await page.keyboard.press('Enter');
  await expect(panel.locator('#rules-of-list h2')).toHaveText(fill(en.enteringRules,isolated(names.review)));
  await expect(panel.locator('.rules > .rule')).toHaveCount(1);
  await shot('rules-of-list');
  const rule=(((await call(admin.request,'GET',`boards/${board}/rules`)).body.rules) as {id:string,name:string,trigger:{event:string},actions:unknown[]}[]).find(one=>one.trigger.event==='added')!;
  await tabTo(page,panel.locator(`#rule-on-${rule.id}`)); await page.keyboard.press('Space');
  await expect(line).toHaveCount(0);
  await expect(front(empty)).toHaveCount(0);
  // The panel reads the rules beside the board: the switch is pressed once it says it is off.
  await expect(panel.locator(`#rule-on-${rule.id}`)).toHaveAttribute('aria-checked','false');
  await expect(panel.locator('.rules > .rule')).toHaveCount(1);
  await tabTo(page,panel.locator(`#rule-on-${rule.id}`)); await page.keyboard.press('Space');
  await expect(line).toHaveText(`${en.enteringHead_added}: ${en.ruleSendToReview}`);
  expect((await call(admin.request,'PATCH',`rules/${rule.id}`,{name:rule.name,trigger:{...rule.trigger,event:'moved'},actions:[...rule.actions,{do:'complete',on:true}]})).status).toBe(200);
  await expect(line).toHaveText(`${en.enteringHead_moved}: ${en.ruleSendToReview}${en.ruleJoiner}${en.ruleComplete}`);
  await tabTo(page,panel.locator('#rules-show-all')); await page.keyboard.press('Enter');
  await expect(panel.locator('.rules > .rule')).toHaveCount(4);
  expect((await call(admin.request,'DELETE',`rules/${rule.id}`)).status).toBe(200);
  await expect(line).toHaveCount(0);
  expect((await contentOf(admin.request,empty)).submissions).toEqual([]);
 } finally { for(const one of [admin,reviewer]) await one.context.close(); }
});

for(const [width,viewport] of [[1440,wide],[390,phone]] as const) test(`at ${width} px the rule editor offers Send to review by the keyboard alone, asks for a reviewer when there is none, and a button says what was missing (#5841)`,async({browser},testInfo)=>{
 test.setTimeout(150000);
 const admin=await signedIn(browser,'manager@example.com',{viewport});
 const {page,inner}=admin, panel=inner.locator('#automation-panel');
 const shot=async(name:string)=>{ await testInfo.attach(`${name}-${width}`,{body:await page.screenshot({animations:'disabled'}),contentType:'image/png'}); };
 try {
  const {board,lists}=await boardOf(admin.request,`Editor ${width}`);
  await page.goto(`${frame}/b/${board}?automation=rules`);
  await tabTo(page,panel.locator('#rule-new')); await page.keyboard.press('Enter');
  await expect(panel.locator('#pick-trigger-event option[value="contentSubmitted"]')).toHaveText(en.ruleEv_contentSubmitted);
  await pick(page,panel.locator('#pick-trigger-event'),'contentSubmitted');
  await expect(panel.locator('.au-trigger')).toContainText(en.ruleSubmittedNote);
  await shot('editor-submitted');
  await pick(page,panel.locator('#pick-trigger-event'),'added');
  await expect(panel.locator('.au-trigger')).not.toContainText(en.ruleSubmittedNote);
  await pick(page,panel.locator('#pick-trigger-list'),lists.review);
  await tabTo(page,panel.locator('.au-trigger .go')); await page.keyboard.press('Enter');
  await tabTo(page,panel.locator('#rule-add-action')); await page.keyboard.press('Enter');
  await tabTo(page,panel.locator('[data-cat="content"]')); await page.keyboard.press('Enter');
  const offered=panel.locator('.rule-action').filter({hasText:en.automationSendToReview});
  await expect(offered).toContainText(en.ruleSendNoReviewer);
  await tabTo(page,offered.locator('.go')); await page.keyboard.press('Enter');
  const checked=panel.locator('#rule-action-0-checked');
  await expect(checked).toHaveAttribute('placeholder',en.ruleCheckedByEmpty);
  await tabTo(page,checked,'Shift+Tab'); await page.keyboard.type('مكتب الليل');
  await shot('editor-no-reviewer');
  await tabTo(page,panel.locator('#rule-save'),'Shift+Tab'); await page.keyboard.press('Enter');
  await expect(panel.locator('.au-said')).toHaveText(en.ruleSendNoReviewer);
  expect((await call(admin.request,'GET',`boards/${board}/rules`)).body.rules).toEqual([]);
  // Named in the editor, and the rule is saved as it was written.
  // The arrows pass over people: nobody is named until the button is pressed.
  const named=async()=>(await call(admin.request,'GET',`boards/${board}`)).body.content?.reviewer?.id ?? null, naming=panel.locator('#rule-action-0-reviewer-name');
  await expect(naming).toBeDisabled();
  await pick(page,panel.locator('#rule-action-0-reviewer'),people.reviewer);
  await expect(naming).toBeEnabled();
  expect(await named()).toBe(null);
  await tabTo(page,naming); await page.keyboard.press('Enter');
  await expect(panel.locator('#rule-action-0-reviewer-said')).not.toHaveText(en.ruleSendNoReviewer);
  expect(await named()).toBe(people.reviewer);
  await expect(checked).toHaveValue('مكتب الليل');
  await tabTo(page,panel.locator('#rule-save'),'Shift+Tab'); await page.keyboard.press('Enter');
  await expect(panel.locator('.rule-says')).toContainText(fill(en.ruleSendToReviewBy,isolated('مكتب الليل')));
  expect(await panel.locator('#automation-main').evaluate(one=>one.scrollWidth-one.clientWidth)).toBeLessThanOrEqual(0);

  // A card button with nothing to send says what, on the card.
  const button=(await call(admin.request,'POST',`boards/${board}/rules`,{name:'Send it',trigger:{kind:'button',on:'card',icon:'check',zone:'UTC'},actions:[{do:'submitContent'}]})).body.id as string;
  const card=await pieceIn(admin.request,lists.draft,'Ferry times','Pigeon post','');
  await page.goto(`${frame}/c/${card}`);
  await settled(inner.locator('.card-window'),'the open card');
  await inner.locator(`#button-${button}`).press('Enter');
  await expect(inner.locator('.card-window .button-said')).toContainText(fill(en.buttonNotSent,fill(en.contentNoText,'Pigeon post')));
  await shot('button');
 } finally { await admin.context.close(); }
});

for(const [width,viewport] of [[1440,wide],[390,phone]] as const) test(`at ${width} px a finger adds the client set, offers a rule for an answer, writes Send to review and opens a list's rules from its line (#5841)`,async({browser})=>{
 test.setTimeout(120000);
 const {context,page,inner,request}=await signedIn(browser,'manager@example.com',{viewport,hasTouch:true}), panel=inner.locator('#automation-panel');
 const choose=async(select:Locator,value:string)=>{ await select.tap(); await select.selectOption(value); await expect(select).toHaveValue(value); };
 try {
  const {board,lists}=await boardOf(request,`Finger ${width}`);
  await page.goto(`${frame}/b/${board}?automation=sets`);
  const set=panel.locator('[data-set="client"]');
  await choose(set.locator('#rule-set-client-client'),lists.review);
  await choose(set.locator('#rule-set-client-approved'),lists.out);
  await choose(set.locator('#rule-set-client-reviewer'),people.reviewer);
  await set.locator('#rule-set-client-add').tap();
  await expect(panel.locator('.au-said')).toHaveText(fill(en.ruleSetAdded,en.ruleSet_client));
  await panel.locator('[data-auv="rules"]').tap();
  const unrouted=panel.locator('#answers-unrouted');
  await expect(unrouted.locator('li p')).toHaveText([en.answerUnrouted_changes,en.answerUnrouted_rejected]);
  await choose(unrouted.locator('#answer-changes'),lists.back);
  await unrouted.locator('#answer-changes-add').tap();
  await expect(unrouted.locator('li p')).toHaveText([en.answerUnrouted_rejected]);

  // The rule editor: a rule of any list, which sends, with who checked.
  await panel.locator('#rule-new').tap();
  await panel.locator('.au-trigger .go').tap();
  await panel.locator('#rule-add-action').tap();
  await panel.locator('[data-cat="content"]').tap();
  const offered=panel.locator('.rule-action').filter({hasText:en.automationSendToReview});
  await expect(offered).not.toContainText(en.ruleSendNoReviewer);
  await offered.locator('.go').tap();
  await panel.locator('#rule-action-0-checked').tap();
  await page.keyboard.type('The night desk');
  await panel.locator('#rule-save').tap();
  await expect(panel.locator('.rule-says').filter({hasText:'The night desk'})).toHaveCount(1);

  await page.goto(`${frame}/b/${board}`);
  const line=inner.locator(`.lists > [data-list="${lists.review}"] .list-enters`);
  await expect(line).toContainText('The night desk');
  await line.tap();
  await expect(panel.locator('.rules > .rule')).toHaveCount(2);
  await panel.locator('#rules-show-all').tap();
  await expect(panel.locator('.rules > .rule')).toHaveCount(4);
 } finally { await context.close(); }
});
