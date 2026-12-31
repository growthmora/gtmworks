import { test, expect, freshSeed, laneRunAsync as query } from './fresh-seed';
import type { FrameLocator, Locator, Page } from '@playwright/test';
import { answer, attach, boardWith, call, cardIn, clip, company, contentOf, en, feedOpen, fill, frame, isolated, people, phone, pictureOf, signedIn, submitted, waitingOn, wide, type Submission } from './content-lane';
import { laneHermes } from './lane-hermes';
import { settled } from './settled';

// #5839: the reviewer comments on one exact part of a piece — words of a channel's text, a point on a picture, a second of a
// video — by typing or by voice, by touch or by the keyboard alone. The comments are numbered on their parts, are kept on the
// device until the answer saves them all in one write, and read back on the card, in an Agent's tool and beside the next version.
test.use({permissions:['microphone','clipboard-read','clipboard-write'],launchOptions:{args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']}});
const nour={id:'a5839000-0000-4000-8000-000000000001',name:'Nour',profile:'ag-a5839000000040008000000000000001'}, mainAgent='a5839000-0000-4000-8000-0000000000aa';
const arabic='خصم 20% على كل الدورات 🎉\nاحجز مكانك قبل يوم Friday — والسعر زي ما هو, Friday is the last day', english='Spring intake is open.\r\nSix short courses, one price. One price for all.';
let fake:Awaited<ReturnType<typeof laneHermes>>;
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 // The Company's main Agent hears a recording, as plan-board-dictation.spec.ts sets it up.
 const profile=`co-${company.replaceAll('-','')}`;
 for(const name of [profile,nour.profile]) if(!fake.settings.profiles.has(name)) fake.settings.profiles.set(name,{soul:'',provider:'openrouter',model:'test/model',key:name===profile?null:fake.settings.key,config:{},credentials:{}});
 fake.settings.profiles.get(profile)!.config={stt:{provider:'groq'}};
 await query(`insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) values ('${company}','${profile}',true,true) on conflict (company_id) do update set profile=excluded.profile;
  insert into public.hermes_agents(id,company_id,name,is_default,profile) select '${mainAgent}','${company}','Main',true,'${profile}' where not exists(select 1 from public.hermes_agents where company_id='${company}' and is_default);
  insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${nour.id}','${company}','${nour.name}',false,'${nour.profile}') on conflict (id) do nothing;
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${people.manager}','${nour.id}') on conflict do nothing;`);
});
test.afterAll(async()=>{ await fake?.close(); });

/** A card on the board with a picture and a video, submitted for two channels: the Arabic text with both, and the English one with the picture. */
async function pieceOn(admin:Awaited<ReturnType<typeof signedIn>>,board:{list:string},name='Post') {
 const card=await cardIn(admin.request,board.list,name);
 const picture=await attach(admin.request,card,'cover.png','image/png',await pictureOf(admin.page,600,400)), video=await attach(admin.request,card,'reel.mp4','video/mp4',clip);
 const channels=[{name:'صفحة الفرع',platform:'facebook',text:arabic,attachments:[picture.id,video.id]},{name:'Newsletter',text:english,attachments:[picture.id]}];
 return {card,picture,video,channels,submission:await submitted(admin.request,card,channels)};
}
const on=(text:string,quote:string,start=text.indexOf(quote))=>({quote,start});

test('through the gate, each comment reads back letter for letter with what it is about, only the reviewer saves one, and one on what the version does not hold saves nothing (#5839)',async({browser,request})=>{
 test.setTimeout(180000);
 const admin=await signedIn(browser,'manager@example.com'), reviewer=await signedIn(browser,'reviewer@example.com');
 try {
  const made=await boardWith(admin.request,'Comments'), {board}=made;
  expect((await call(admin.request,'POST',`boards/${board}/members`,{agent:nour.id,role:'member'})).status).toBe(201);
  const {card,picture,video,submission}=await pieceOn(admin,made), facebook='صفحة الفرع';
  const comments=[{channel:facebook,note:'اكتبها أوضح, "all courses"',...on(arabic,'كل الدورات 🎉\nاحجز')},{channel:facebook,note:'The second one',...on(arabic,'Friday',arabic.lastIndexOf('Friday'))},
   {channel:'Newsletter',note:'🙂 one line',...on(english,'open.\r\nSix')},{channel:'Newsletter',note:'Again',...on(english,'Spring')},
   {channel:facebook,note:'Too dark',attachment:picture.id,x:0.25,y:0.75},{channel:facebook,note:'قص هنا',attachment:video.id,second:6}];
  // Nobody but the reviewer: not the Admin, and not an Agent. A comment on what is not in this version refuses the whole answer.
  expect((await answer(admin.request,submission,'changes',{comments})).body.error).toBe('contentReviewerOnly');
  expect((await request.fetch(`/api/plan-board/member/content/${submission}/answer`,{method:'POST',headers:{authorization:`Bearer ${fake.settings.key}`,'x-gtmworks-profile':nour.profile,'content-type':'application/json'},data:JSON.stringify({answer:'changes',comments})})).status()).toBeGreaterThanOrEqual(400);
  const elsewhere=await attach(admin.request,await cardIn(admin.request,made.list,'Other'),'else.png','image/png',await pictureOf(admin.page,60,40));
  for(const wrong of [{channel:'Newsletter',note:'x',...on(arabic,'Friday')},{channel:facebook,note:'x',quote:'friday',start:arabic.indexOf('Friday')},{channel:'Newsletter',note:'x',attachment:video.id,second:1},{channel:facebook,note:'x',attachment:elsewhere.id,x:0,y:0}])
   expect(await answer(reviewer.request,submission,'changes',{comments:[...comments,wrong]})).toEqual({status:400,body:{error:'contentCommentGone',number:7}});
  expect((await contentOf(admin.request,card)).submissions[0]).toMatchObject({state:'waiting',answer:null});

  // Saved with the answer in one write, each as it was written; the same answer sent again is the one kept, and one with other comments is refused.
  expect((await answer(reviewer.request,submission,'changes',{comments,reasons:['tone'],note:'See the comments'})).body).toMatchObject({repeated:false});
  expect((await answer(reviewer.request,submission,'changes',{comments,reasons:['tone'],note:'See the comments'})).body).toMatchObject({repeated:true});
  expect((await answer(reviewer.request,submission,'changes',{comments:comments.slice(1),reasons:['tone'],note:'See the comments'})).body.error).toBe('contentChanged');
  const name=(id?:string)=>id===picture.id?{name:'cover.png'}:id===video.id?{name:'reel.mp4'}:{};
  const kept=comments.map((one,at)=>({number:at+1,...one,...name('attachment' in one?one.attachment:undefined)}));
  const agent=async(of:string)=>(await (await request.fetch(`/api/plan-board/member/cards/${of}`,{headers:{authorization:`Bearer ${fake.settings.key}`,'x-gtmworks-profile':nour.profile}})).json()).content.submissions as Submission[];
  expect((await contentOf(admin.request,card)).submissions[0].answer).toMatchObject({answer:'changes',note:'See the comments',comments:kept});
  expect((await agent(card))[0].answer!.comments).toEqual(kept);

  // The next version, with one word changed and the picture gone from the page: beside it, each comment says what is still there.
  await submitted(admin.request,card,[{name:facebook,platform:'facebook',text:arabic.replace('is the last day','ends it').replace('كل الدورات','كل الكورسات'),attachments:[video.id]},{name:'Newsletter',text:english,attachments:[picture.id]}]);
  const [next]=await waitingOn(reviewer.request,board);
  expect(next).toMatchObject({version:2,before:{version:1}});
  expect(next.before!.comments.map(one=>[one.number,one.still])).toEqual([[1,false],[2,true],[3,true],[4,true],[5,false],[6,true]]);
  // Accepted with a comment, and with no reason or note: a comment alone is no answer without a word, so the Agent is not told there was none.
  expect((await answer(reviewer.request,next.id,'accepted',{comments:[comments[2]]})).status).toBe(200);
  expect((await contentOf(admin.request,card)).submissions[0].answer).toMatchObject({answer:'accepted',comments:[{number:1,quote:'open.\r\nSix'}]});
  const alone=await cardIn(admin.request,made.list,'Alone');
  expect((await answer(reviewer.request,await submitted(admin.request,alone,[{name:'Page',text:'Buy it. Buy it.'}]),'changes',{comments:[{channel:'Page',note:'This one',quote:'Buy it.',start:8}]})).status).toBe(200);
  const [only]=await agent(alone);
  expect(only.answer).toEqual(expect.objectContaining({comments:[{number:1,channel:'Page',note:'This one',quote:'Buy it.',start:8}]}));
  expect(only.answer!.said).toBeUndefined();
  // As many and as long as an answer takes, each quoting a whole long text.
  const long='🙂'.repeat(16384), longest=await submitted(admin.request,await cardIn(admin.request,made.list,'Long'),[{name:'Page',text:long}]);
  expect((await answer(reviewer.request,longest,'changes',{comments:Array.from({length:50},()=>({channel:'Page',note:'ض'.repeat(4000),quote:long,start:0}))})).status).toBe(200);
 } finally { for(const one of [admin,reviewer]) await one.context.close(); }
});

const box=(inner:FrameLocator)=>inner.locator('#content-comment'), list=(inner:FrameLocator)=>inner.locator('#content-comments .content-comment');
/** Where a comment's number stands on its picture, as a share of the picture. */
const standsAt=(inner:FrameLocator,number:number)=>inner.getByRole('tabpanel').locator(`.content-shot:has(.content-pin[data-comment="${number}"])`).evaluate((shot,at)=>{
 const image=shot.querySelector('img')!.getBoundingClientRect(), pin=shot.querySelector(`.content-pin[data-comment="${at}"]`)!.getBoundingClientRect();
 return [(pin.left+pin.width/2-image.left)/image.width,(pin.top+pin.height/2-image.top)/image.height].map(one=>Math.round(one*100)/100);
},number);
/** Whether a comment's mark covers the words it quotes, as the page draws them now. */
const marksWords=(inner:FrameLocator,number:number,start:number,length:number)=>inner.getByRole('tabpanel').locator('.content-text').evaluate((text,[of,from,size])=>{
 const range=document.createRange(); range.setStart(text.firstChild!,from); range.setEnd(text.firstChild!,from+size);
 const words=[...range.getClientRects()].filter(one=>one.width>0), marks=[...text.parentElement!.querySelectorAll(`.content-mark[data-comment="${of}"]`)].map(one=>one.getBoundingClientRect());
 return words.length===marks.length&&words.every((word,at)=>Math.abs(word.left-marks[at].left)<1.5&&Math.abs(word.top-marks[at].top)<1.5&&Math.abs(word.width-marks[at].width)<1.5);
},[number,start,length]);
/** The end of a selection in a text box moved to a place in it by the arrow keys, whichever way the line under it is read. */
async function arrowTo(page:Page,box:Locator,place:number,held:string) {
 const at=()=>box.evaluate((text:HTMLTextAreaElement)=>text.selectionDirection==='backward'?text.selectionStart:text.selectionEnd);
 for(let now=await at(), key='ArrowLeft';now!==place;) {
  await page.keyboard.press(held+key);
  const next=await at();
  if(Math.abs(next-place)>=Math.abs(now-place)) key=key==='ArrowLeft'?'ArrowRight':'ArrowLeft';
  now=next;
 }
}
const loaded=(inner:FrameLocator)=>expect(inner.locator('#content-accept')).toBeEnabled();
const sentComments=(answered:Submission)=>answered.answer!.comments.map(one=>[one.channel,one.note,one.quote??one.name,one.start??one.second??[one.x,one.y]]);

test('at 1440 px the keyboard alone comments on words, a point and a second; a reload and a failed save keep them, and a saved answer lets them go and shows them on the card (#5839)',async({browser},testInfo)=>{
 test.setTimeout(240000);
 const admin=await signedIn(browser,'manager@example.com'), reviewer=await signedIn(browser,'reviewer@example.com'), {page,inner}=reviewer;
 const shot=async(name:string,of=page)=>{ await testInfo.attach(`${name}-1440`,{body:await of.screenshot({animations:'disabled'}),contentType:'image/png'}); };
 const press=async(on:Locator,key='Enter')=>{ await on.focus(); await page.keyboard.press(key); };
 try {
  const made=await boardWith(admin.request,'By the keyboard'), {card,picture,submission}=await pieceOn(admin,made);
  await feedOpen(page,inner,made.board);
  await loaded(inner);
  const panel=inner.getByRole('tabpanel');
  // The second "Friday" of the Arabic text: its words picked in a box by the arrows, with nothing typed changing them.
  await press(panel.getByRole('button',{name:en.contentCommentText}));
  const pick=inner.locator('#content-pick-text');
  await expect(pick).toBeFocused();
  await page.keyboard.type('x');
  await expect(pick).toHaveValue(arabic);
  await press(inner.getByRole('button',{name:en.contentCommentPicked}));
  await expect(inner.getByText(en.contentCommentPickNone)).toBeVisible();
  const second=arabic.lastIndexOf('Friday');
  await pick.focus();
  await page.keyboard.press('Control+End');
  await arrowTo(page,pick,second,'');
  await arrowTo(page,pick,second+6,'Shift+');
  await press(inner.getByRole('button',{name:en.contentCommentPicked}));
  await expect(box(inner)).toBeFocused();
  await expect(inner.locator('#content-comment-on')).toHaveText(fill(en.contentCommentOnWords,isolated('Friday')));
  await page.keyboard.type('غيّروا اليوم to Saturday');
  await shot('words-open');
  await page.keyboard.press('Escape');
  await expect(panel.getByRole('button',{name:en.contentCommentText})).toBeFocused();
  expect(await marksWords(inner,1,second,6)).toBe(true);
  // A point: from the middle, 10 to the left at once and 3 down.
  await press(panel.getByRole('button',{name:fill(en.contentCommentPicture,isolated('cover.png'))}));
  await expect(inner.locator('#content-point')).toBeFocused();
  await page.keyboard.press('Shift+ArrowLeft'); for(let step=0;step<3;step++) await page.keyboard.press('ArrowDown');
  await expect(inner.locator('#content-point')).toHaveAttribute('aria-description',fill(en.contentCommentPointAt,40,53));
  await page.keyboard.press('Enter');
  await expect(box(inner)).toBeFocused();
  await page.keyboard.type('Too bright here');
  await press(inner.locator('#content-comment-done'));
  expect(await standsAt(inner,2)).toEqual([0.4,0.53]);
  // A second of the video, reached by its own keys.
  await inner.getByRole('button',{name:en.contentNext}).focus(); await page.keyboard.press('Enter');
  await panel.locator('video').evaluate((video:HTMLVideoElement)=>{ video.currentTime=6.4; });
  await press(panel.getByRole('button',{name:fill(en.contentCommentVideoOf,isolated('reel.mp4'),'0:06')}));
  await page.keyboard.type('Cut before this');
  await expect(inner.locator('#content-comment-label')).toHaveText(`3${fill(en.contentCommentNumber,3)}`);
  await page.keyboard.press('Escape');
  // One opened and left empty is no comment; one made and removed leaves the numbers in order.
  await press(panel.getByRole('button',{name:fill(en.contentCommentPicture,isolated('cover.png'))}));
  await page.keyboard.press('Escape');
  await expect(list(inner)).toHaveCount(3);
  await expect(inner.locator('#content-comments-title')).toHaveText(fill(en.contentCommentCount,3));
  await shot('three-comments');

  // A reload brings all three back, on this device; so does a save that fails.
  await page.reload();
  await settled(inner.locator('#content-feed'),'Review content');
  await expect(list(inner)).toHaveCount(3);
  expect(await standsAt(inner,2)).toEqual([0.4,0.53]);
  // The first is changed from the list, which opens it on its own part.
  await press(inner.getByRole('button',{name:fill(en.contentCommentEdit,1)}));
  await page.keyboard.press('Control+End'); await page.keyboard.type('.');
  await press(inner.locator('#content-comment-done'));
  await loaded(inner);
  let failing=true;
  await page.route('**/api/content/*/answer',route=>failing?route.abort():route.continue());
  await press(inner.getByRole('button',{name:en.contentRequestChanges}));
  await expect(inner.locator('#content-problem')).toHaveText(en.contentNotSaved);
  await expect(list(inner)).toHaveCount(3);
  await page.reload();
  await settled(inner.locator('#content-feed'),'Review content');
  await expect(list(inner)).toHaveCount(3);
  failing=false;
  await loaded(inner);
  await press(inner.getByRole('button',{name:en.contentRequestChanges}));
  await expect(inner.locator('#content-none-left')).toBeVisible();
  expect(await inner.locator('body').evaluate(()=>localStorage.getItem('plan-board-unsent')??'')).not.toContain(card);
  const [answered]=(await contentOf(admin.request,card)).submissions;
  expect(answered.id).toBe(submission);
  expect(sentComments(answered)).toEqual([['صفحة الفرع','غيّروا اليوم to Saturday.','Friday',second],['صفحة الفرع','Too bright here','cover.png',[0.4,0.53]],['صفحة الفرع','Cut before this','reel.mp4',6]]);

  // The team reads them on the card, each with its number, its channel and what it is about; the next version has them beside it.
  await admin.page.goto(`${frame}/c/${card}`);
  const section=admin.inner.locator('.card-content'), read=section.locator('.content-comment');
  await expect(read).toHaveCount(3);
  await expect(read.nth(0)).toContainText('Friday');
  await expect(read.nth(0)).toHaveCSS('direction','ltr');
  await expect(read.nth(1).locator('.content-comment-shot img')).toBeVisible();
  await expect(read.nth(2)).toContainText(fill(en.contentCommentOnSecond,isolated('reel.mp4'),'0:06'));
  await expect(section).not.toContainText(en.contentNoReason);
  await read.nth(2).scrollIntoViewIfNeeded();
  await shot('card-comments',admin.page);
  await submitted(admin.request,card,[{name:'صفحة الفرع',platform:'facebook',text:arabic.replaceAll('Friday','Saturday'),attachments:[picture.id]}]);
  await feedOpen(page,inner,made.board);
  const before=inner.locator('#content-before');
  await expect(before.getByRole('heading')).toHaveText(fill(en.contentCommentsBefore,1));
  await expect(before.locator('.content-still')).toHaveText([en.contentCommentGoneWords,en.contentCommentStillFile,en.contentCommentGoneFile]);
  await expect(before.getByRole('img',{name:'Facebook'})).toHaveCount(3);
  // Another comment removed while one is open: the open one says its new number, as its place in the text does.
  for(const [word,note] of [['خصم','One'],['مكانك','Two']] as const) {
   await inner.getByRole('tabpanel').locator('.content-text').evaluate((text,[from,size])=>getSelection()!.setBaseAndExtent(text.firstChild!,from,text.firstChild!,from+size),[arabic.indexOf(word),word.length]);
   await inner.locator('#content-select').click();
   await box(inner).fill(note);
  }
  await shot('next-version');
  await inner.getByRole('button',{name:fill(en.contentCommentRemove,1)}).click();
  await expect(inner.locator('#content-comment-label')).toHaveText(`1${fill(en.contentCommentNumber,1)}`);
  expect(await marksWords(inner,1,arabic.indexOf('مكانك'),5)).toBe(true);
 } finally { for(const one of [admin,reviewer]) await one.context.close(); }
});

test('at 390 px a finger comments on words beside the phone\'s own selection menu, on a point and on a second, and the point and the words stand where they stand at 1440 px (#5839)',async({browser},testInfo)=>{
 test.setTimeout(240000);
 const admin=await signedIn(browser,'manager@example.com'), reviewer=await signedIn(browser,'reviewer@example.com',{viewport:phone,hasTouch:true,isMobile:true}), {page,inner}=reviewer;
 const shot=async(name:string)=>{ await testInfo.attach(`${name}-390`,{body:await page.screenshot({animations:'disabled'}),contentType:'image/png'}); };
 try {
  const made=await boardWith(admin.request,'By touch'), {card}=await pieceOn(admin,made);
  await feedOpen(page,inner,made.board);
  await loaded(inner);
  const panel=inner.getByRole('tabpanel'), start=arabic.indexOf('Friday'), select=inner.locator('#content-select');
  await expect(select).toBeHidden();
  // A phone's long press ends in the page as a selection and its event, with no mouse or key: Chromium on a computer has no such press of its own, so the words are selected as it would leave them.
  await panel.locator('.content-text').evaluate((text,from)=>getSelection()!.setBaseAndExtent(text.firstChild!,from,text.firstChild!,from+6),start);
  // The control stands at the foot, over the answers, away from the words where the phone puts its own menu; one tap keeps the words that were selected.
  await expect(select).toBeVisible();
  const place=(await select.boundingBox())!, bar=(await inner.locator('.content-bar').boundingBox())!;
  expect(place.height).toBeGreaterThanOrEqual(44);
  expect(place.y+place.height).toBeLessThanOrEqual(bar.y);
  await shot('words-selected');
  await select.tap();
  await expect(box(inner)).toBeFocused();
  await expect(inner.locator('#content-comment-on')).toHaveText(fill(en.contentCommentOnWords,isolated('Friday')));
  await box(inner).fill('أي جمعة؟');
  await inner.locator('#content-comment-done').tap();
  await expect(select).toBeHidden();
  // A point pressed on the picture, a fifth from its left and three fifths down; pressed elsewhere before a word is written, it moves there.
  const image=panel.locator('.content-shot img').first(), size=(await image.boundingBox())!;
  await image.tap({position:{x:size.width*0.7,y:size.height*0.2}});
  await expect(box(inner)).toBeVisible();
  await image.tap({position:{x:size.width*0.2,y:size.height*0.6}});
  await box(inner).fill('Move the logo here');
  await shot('point-open');
  await inner.locator('#content-comment-done').tap();
  await expect(list(inner)).toHaveCount(2);
  const stood=await standsAt(inner,2);
  expect(stood).toEqual([0.2,0.6]);
  // The video, stopped at a second.
  await inner.getByRole('button',{name:en.contentNext}).tap();
  await panel.locator('video').evaluate((video:HTMLVideoElement)=>{ video.currentTime=3.2; });
  await panel.getByRole('button',{name:fill(en.contentCommentVideoOf,isolated('reel.mp4'),'0:03')}).tap();
  await box(inner).fill('قصّوا من هنا');
  await inner.locator('#content-comment-done').tap();
  await expect(list(inner)).toHaveCount(3);
  // Every control is a finger's target, a number on its part aside, whose comment opens from the list; and nothing is wider than the phone.
  expect(await inner.locator('#content-feed button:visible').evaluateAll(all=>all.filter(one=>{ const size=one.getBoundingClientRect(); return size.width<44||size.height<44; }).map(one=>one.outerHTML))).toEqual([]);
  expect(await inner.locator('html').evaluate(root=>root.scrollWidth-root.clientWidth)).toBeLessThanOrEqual(0);
  await inner.locator('#content-comments').scrollIntoViewIfNeeded();
  await shot('comments-listed');

  // The same comments on a wide screen of the same device: the number is on the same place of the picture, and the marks on the same words.
  expect(await marksWords(inner,1,start,6)).toBe(true);
  await page.setViewportSize(wide);
  await expect.poll(()=>marksWords(inner,1,start,6)).toBe(true);
  expect(await standsAt(inner,2)).toEqual(stood);
  await inner.getByRole('button',{name:en.contentRequestChanges}).click();
  await expect(inner.locator('#content-none-left')).toBeVisible();
  expect(sentComments((await contentOf(admin.request,card)).submissions[0])).toEqual([['صفحة الفرع','أي جمعة؟','Friday',start],['صفحة الفرع','Move the logo here','cover.png',[expect.closeTo(0.2,1),expect.closeTo(0.6,1)]],['صفحة الفرع','قصّوا من هنا','reel.mp4',3]]);
 } finally { for(const one of [admin,reviewer]) await one.context.close(); }
});

test('a comment is spoken as the note is, no answer is saved while it is recorded or written down, and a piece changed meanwhile saves nothing and leaves the comments to read and copy (#5839)',async({browser},testInfo)=>{
 test.setTimeout(240000);
 const admin=await signedIn(browser,'manager@example.com'), reviewer=await signedIn(browser,'reviewer@example.com'), {page,inner}=reviewer;
 try {
  const made=await boardWith(admin.request,'By voice'), {card,channels}=await pieceOn(admin,made);
  let sent=0, letGo=()=>{};
  const held=new Promise<void>(done=>{ letGo=done; });
  await page.route('**/api/content/*/answer',route=>{ sent++; return route.continue(); });
  await page.route(url=>url.pathname.endsWith('/dictation'),async route=>{ if(route.request().method()==='POST') await held; return route.continue(); });
  await feedOpen(page,inner,made.board);
  await loaded(inner);
  // Words selected with the mouse, and the control beside them.
  await inner.getByRole('tab',{name:/Newsletter/}).click();
  const second=english.lastIndexOf('One price');
  await inner.getByRole('tabpanel').locator('.content-text').evaluate((text,from)=>getSelection()!.setBaseAndExtent(text.firstChild!,from,text.firstChild!,from+9),second);
  await inner.locator('#content-select').click();
  await expect(box(inner)).toBeFocused();
  fake.settings.transcriptionTranscript='قولوا السعر كام';
  const mic=inner.locator('#content-comment-box .dictation-mic'), answers=[en.contentAccept,en.contentRequestChanges,en.contentReject].map(name=>inner.getByRole('button',{name,exact:true}));
  await mic.click();
  await expect(inner.locator('#content-comment-box .dictation-rec')).toContainText('0:01');
  const off=async()=>{ for(const one of [...answers,inner.locator('#content-comment-done'),inner.locator('#content-comment-remove')]) await expect(one).toBeDisabled(); };
  await off();
  await testInfo.attach('comment-recording-1440',{body:await page.screenshot({animations:'disabled'}),contentType:'image/png'});
  await mic.click();
  await expect(inner.locator('#content-comment-box')).toContainText(en.dictationWriting);
  await off();
  for(const one of answers) await one.dispatchEvent('click');
  letGo();
  await expect(box(inner)).toHaveValue('قولوا السعر كام');
  for(const one of answers) await expect(one).toBeEnabled();
  expect(sent).toBe(0);
  await box(inner).fill('قولوا السعر كام, in the first line');

  // The team changes the piece and submits it again: nothing is saved, and the comment is there to read and copy, before and beside the version that takes its place.
  const said=`1. Newsletter: ${fill(en.contentCommentOnWords,isolated('One price'))}\nقولوا السعر كام, in the first line`;
  expect((await call(admin.request,'PATCH',`cards/${card}`,{description:'New'})).status).toBe(200);
  await submitted(admin.request,card,channels.map(one=>({...one,text:`${one.text} Now.`})));
  await answers[1].click();
  await expect(inner.locator('#content-changed')).toContainText(en.contentChanged);
  await expect(inner.locator('#content-unsent .content-comment')).toContainText('in the first line');
  await inner.locator('#content-unsent-copy').click();
  await expect.poll(()=>inner.locator('body').evaluate(()=>navigator.clipboard.readText())).toBe(said);
  await testInfo.attach('piece-changed-1440',{body:await page.screenshot({animations:'disabled'}),contentType:'image/png'});
  await inner.getByRole('button',{name:en.contentSeeNow}).click();
  await expect(inner.getByRole('tabpanel').locator('.content-text')).toHaveText(`${arabic} Now.`);
  await expect(list(inner)).toHaveCount(0);
  await expect(inner.locator('#content-unsent .content-comment')).toContainText('in the first line');
  await page.reload();
  await settled(inner.locator('#content-feed'),'Review content');
  await expect(inner.locator('#content-unsent .content-comment')).toHaveCount(1);
  expect((await contentOf(admin.request,card)).submissions.map(one=>one.answer)).toEqual([null,null]);
  // They are never sent with the new version's answer.
  await inner.locator('#content-unsent-dismiss').click();
  await expect(inner.locator('#content-unsent')).toHaveCount(0);
  await inner.getByRole('button',{name:en.contentRequestChanges}).click();
  await expect(inner.locator('#content-none-left')).toBeVisible();
  expect((await contentOf(admin.request,card)).submissions[0].answer).toMatchObject({answer:'changes',comments:[]});

  // A piece taken back while a comment is written, and the page loaded again: with nothing left to review, the comment is still there to read, until it is let go.
  const taken=await cardIn(admin.request,made.list,'Taken back');
  await submitted(admin.request,taken,[{name:'Main page',platform:'x',text:'Doors open at nine'}]);
  await feedOpen(page,inner,made.board);
  await inner.getByRole('tabpanel').locator('.content-text').evaluate(text=>getSelection()!.setBaseAndExtent(text.firstChild!,0,text.firstChild!,5));
  await inner.locator('#content-select').click();
  await box(inner).fill('Which doors?');
  expect((await call(admin.request,'DELETE',`cards/${taken}/content`)).status).toBe(200);
  await feedOpen(page,inner,made.board);
  await expect(inner.locator('#content-none-left #content-unsent .content-comment')).toContainText('Which doors?');
  await inner.locator('#content-unsent-dismiss').click();
  await feedOpen(page,inner,made.board);
  await expect(inner.locator('#content-none-left')).toBeVisible();
  await expect(inner.locator('#content-unsent')).toHaveCount(0);
 } finally { for(const one of [admin,reviewer]) await one.context.close(); }
});
