import { test, expect, freshSeed, laneRunAsync as query } from './fresh-seed';
import type { FrameLocator, Page } from '@playwright/test';
import { answer, boardWith, call, cardIn, company, contentOf, en, feedOpen, fill, frame, isolated, people, phone, signedIn, submitted, waitingOn, wide, type Submission } from './content-lane';
import { laneHermes } from './lane-hermes';

// #5838: each board has its own list of reasons for its reviewer's answers, which its Admin and its reviewer change from the
// board's menu and from Review content. An answer keeps the words it was given with, and nobody's change is lost.
const nour={id:'a5838000-0000-4000-8000-000000000001',name:'Nour',profile:'ag-a5838000000040008000000000000001'};
const first=[en.contentReasonWording,en.contentReasonTone,en.contentReasonFacts,en.contentReasonLength,en.contentReasonPicture,en.contentReasonVideo,en.contentReasonBrand];
let fake:Awaited<ReturnType<typeof laneHermes>>;
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(nour.profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await query(`insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${nour.id}','${company}','${nour.name}',false,'${nour.profile}') on conflict (id) do nothing;
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${people.manager}','${nour.id}') on conflict do nothing;`);
});
test.afterAll(async()=>{ await fake?.close(); });
type Reason={id:string,words:string};

test('through the gate, an answer keeps its reasons\' words whatever the list says since, two people changing it lose nothing, and only an Admin and the reviewer change it (#5838)',async({browser,request})=>{
 test.setTimeout(180000);
 const admin=await signedIn(browser,'manager@example.com'), reviewer=await signedIn(browser,'reviewer@example.com'), member=await signedIn(browser,'multi@example.com'), observer=await signedIn(browser,'viewer@example.com');
 try {
  const {board,list}=await boardWith(admin.request,'Reasons'), path=`boards/${board}/content-reasons`;
  for(const add of [{person:people.multi,role:'member'},{person:people.viewer,role:'observer'},{agent:nour.id,role:'member'}]) expect((await call(admin.request,'POST',`boards/${board}/members`,add)).status).toBe(201);
  const reasons=async()=>(await call(admin.request,'GET',path)).body.reasons as Reason[], words=async()=>(await reasons()).map(one=>one.words);
  expect(await words()).toEqual(first);
  // An answer given before boards had a list of their own holds the ready-made reasons' keys and no words: it reads in today's.
  const old=await cardIn(admin.request,list,'Answered before'), before=await submitted(admin.request,old,[{name:'Main page',text:'Old'}]);
  await query(`update plan_board.content_submissions set answer='changes',reasons='{tone,brand}',note='Calmer',answered_by='${people.reviewer}',answered_at='2026-12-01T09:00:00Z' where id='${before}'`);
  const agentReads=async(card:string)=>((await (await request.fetch(`/api/plan-board/member/cards/${card}`,{headers:{authorization:`Bearer ${fake.settings.key}`,'x-gtmworks-profile':nour.profile}})).json()).content.submissions as Submission[])[0].answer;
  const reads=async(card:string,said:string[])=>{ expect((await contentOf(admin.request,card)).submissions[0].answer!.reasons).toEqual(said); expect((await agentReads(card))!.reasons).toEqual(said); };
  await reads(old,[en.contentReasonTone,en.contentReasonBrand]);
  expect((await contentOf(admin.request,old)).submissions[0]).toMatchObject({state:'changes',answer:{note:'Calmer',comments:[]}});

  // Added by both at once: both are there. Renamed by both at once: one is, and the other is told what the list says.
  expect((await Promise.all([call(admin.request,'POST',path,{words:'السعر غلط'}),call(reviewer.request,'POST',path,{words:'Ends too soon'})])).map(one=>one.status)).toEqual([201,201]);
  expect((await words()).slice(7).sort()).toEqual(['Ends too soon','السعر غلط']);
  const raced=await Promise.all([call(admin.request,'PATCH',path,{reason:'tone',words:'Voice',was:'Tone'}),call(reviewer.request,'PATCH',path,{reason:'tone',words:'Style',was:'Tone'})]);
  expect(raced.map(one=>one.status).sort()).toEqual([200,409]);
  const won=raced[0].status===200?'Voice':'Style';
  expect(raced.find(one=>one.status===409)!.body).toMatchObject({error:'contentReasonsChanged',reasons:expect.arrayContaining([{id:'tone',words:won}])});

  // Answered with a renamed one and an added one, which are then renamed and removed: the answer reads as it was given.
  const price=(await reasons()).find(one=>one.words==='السعر غلط')!, card=await cardIn(admin.request,list,'Post'), piece=await submitted(admin.request,card);
  const chosen=[price,{id:'tone',words:won}], given=await answer(reviewer.request,piece,'changes',{reasons:chosen});
  expect(given).toMatchObject({status:200,body:{repeated:false}});
  await reads(card,[won,'السعر غلط']);
  expect((await call(reviewer.request,'DELETE',path,{reason:price.id,was:price.words})).status).toBe(200);
  expect((await call(admin.request,'PATCH',path,{reason:'tone',words:'Too loud',was:won})).status).toBe(200);
  await reads(card,[won,'السعر غلط']);
  await reads(old,[en.contentReasonTone,en.contentReasonBrand]);
  // Sent again, it is the answer already kept, though its reasons are on the list no more.
  expect((await answer(reviewer.request,piece,'changes',{reasons:chosen})).body).toMatchObject({repeated:true});
  // One chosen as it no longer is saves nothing and brings the list as it is now.
  const next=await submitted(admin.request,await cardIn(admin.request,list,'Next'));
  const refused=await answer(reviewer.request,next,'rejected',{reasons:chosen,note:'Kept on the page'});
  expect([refused.status,refused.body.error,refused.body.reasons]).toEqual([409,'contentReasonsChanged',await reasons()]);
  expect((await waitingOn(reviewer.request,board)).map(one=>one.id)).toEqual([next]);

  // Nobody else: a Member, an Observer, an Agent and someone signed out read no list and change nothing.
  const now=await reasons();
  for(const by of [member.request,observer.request]) for(const [method,body] of [['GET'],['POST',{words:'Mine'}],['PATCH',{reason:'video',words:'Mine',was:'Video'}],['DELETE',{reason:'video',was:'Video'}]] as const)
   expect((await call(by,method,path,body)).status,method).toBe(403);
  for(const by of [`/api/plan-board/member/${path}`,`/c/pq-learning/plan/addon/api/${path}`]) for(const method of ['POST','GET'])
   expect([401,403,404]).toContain((await request.fetch(by,{method,headers:{authorization:`Bearer ${fake.settings.key}`,'x-gtmworks-profile':nour.profile,'content-type':'application/json'},data:method==='POST'?'{"words":"Mine"}':undefined,maxRedirects:0})).status());
  expect(await reasons()).toEqual(now);
  // Another board has its own.
  const another=await boardWith(admin.request,'Another');
  expect(((await call(admin.request,'GET',`boards/${another.board}/content-reasons`)).body.reasons as Reason[]).map(one=>one.words)).toEqual(first);
 } finally { for(const one of [admin,reviewer,member,observer]) await one.context.close(); }
});

/** The list as a person changes it, in the board's menu or over Review content: by a press, or by the keyboard alone. */
function editorIn(page:Page,inner:FrameLocator,byKeys:boolean) {
 const editor=inner.locator('.content-reason-editor'), press=async(name:string)=>{ const one=editor.getByRole('button',{name,exact:true}); if(byKeys) { await one.focus(); await page.keyboard.press('Enter'); } else await one.tap(); };
 const rows=()=>editor.locator('.content-reason-words').allInnerTexts();
 return {editor,press,rows};
}
for(const [width,viewport] of [[1440,wide],[390,phone]] as const) test(`at ${width} px an Admin changes the reasons in the board's menu and the reviewer in Review content, ${width===390?'by touch':'by the keyboard alone'}, and an emptied list leaves the note alone (#5838)`,async({browser},testInfo)=>{
 test.setTimeout(240000);
 const touch=width===390?{hasTouch:true,isMobile:true}:{};
 const admin=await signedIn(browser,'manager@example.com',{viewport,...touch}), reviewer=await signedIn(browser,'reviewer@example.com',{viewport,...touch}), byKeys=width===1440;
 const shot=async(of:typeof admin,name:string)=>{ await testInfo.attach(`${name}-${width}`,{body:await of.page.screenshot({animations:'disabled'}),contentType:'image/png'}); };
 const isolate=(said:string,words:string)=>fill(said,isolated(words));
 try {
  const {board,list}=await boardWith(admin.request,`Our reasons ${width}`), card=await cardIn(admin.request,list,'Post'), other=await cardIn(admin.request,list,'Second');
  await submitted(admin.request,card,[{name:'صفحة الفرع',text:'التسجيل مفتوح — join us'}]);
  await submitted(admin.request,other);
  // The Admin, in the board's menu: added, renamed, moved up and removed, each kept as it is made, with the keyboard left where it was.
  await admin.page.goto(`${frame}/b/${board}`);
  await expect(admin.inner.locator('#board-menu-button')).toBeVisible();
  await admin.inner.locator('#board-menu-button').click();
  await admin.inner.locator('#menu-content-reasons').click();
  const menu=editorIn(admin.page,admin.inner,byKeys), typed=menu.editor.getByRole('textbox',{name:en.contentReasonNew});
  await expect.poll(menu.rows).toEqual(first);
  await typed.focus(); await admin.page.keyboard.type('العرض مش واضح'); await admin.page.keyboard.press('Enter');
  await expect.poll(menu.rows).toEqual([...first,'العرض مش واضح']);
  await expect(typed).toBeFocused();
  await expect(typed).toHaveValue('');
  await admin.page.keyboard.type('  TONE '); await admin.page.keyboard.press('Enter');
  await expect(menu.editor.getByRole('alert')).toHaveText(en.contentReasonTwice);
  await expect(typed).toHaveValue('  TONE ');
  await typed.fill('');
  await menu.press(isolate(en.contentReasonRename,'Tone'));
  const name=menu.editor.getByRole('textbox',{name:isolate(en.contentReasonRename,'Tone')});
  await expect(name).toBeFocused();
  await name.fill('Voice of the brand'); await admin.page.keyboard.press('Enter');
  await expect(menu.editor.getByRole('button',{name:isolate(en.contentReasonRename,'Voice of the brand')})).toBeFocused();
  await menu.press(isolate(en.contentReasonUp,'العرض مش واضح'));
  await expect(menu.editor.getByRole('button',{name:isolate(en.contentReasonUp,'العرض مش واضح')})).toBeFocused();
  await menu.press(isolate(en.contentReasonRemove,'Length'));
  const now=['Wording','Voice of the brand','Facts are wrong','Picture','Video','العرض مش واضح','Not our brand'];
  await expect.poll(menu.rows).toEqual(now);
  await shot(admin,'menu');
  // Renamed while the box was open: told so, with what was typed still in it, and saved over it only once pressed again.
  await menu.press(isolate(en.contentReasonRename,'Video'));
  await menu.editor.locator('#content-reason-name').fill('Reel');
  expect((await call(reviewer.request,'PATCH',`boards/${board}/content-reasons`,{reason:'video',words:'Clip',was:'Video'})).status).toBe(200);
  await admin.page.keyboard.press('Enter');
  await expect(menu.editor.getByRole('alert')).toHaveText(en.contentReasonsChanged);
  await expect(menu.editor.locator('#content-reason-name')).toHaveValue('Reel');
  await menu.press(en.save);
  now[4]='Reel';
  await expect.poll(menu.rows).toEqual(now);

  // The reviewer sees the list as it is, and chooses from it. One chosen is removed meanwhile: the answer is not saved, says what changed, and loses nothing.
  await feedOpen(reviewer.page,reviewer.inner,board);
  const feed=reviewer.inner, choices=feed.locator('.content-reason'), choose=async(words:string)=>{ const one=feed.getByRole('button',{name:words,exact:true}); if(byKeys) { await one.focus(); await reviewer.page.keyboard.press('Space'); } else await one.tap(); };
  await expect(choices).toHaveText(now);
  for(const words of ['العرض مش واضح','Picture']) await choose(words);
  await feed.getByLabel(en.contentNote,{exact:true}).fill('الصورة قديمة, use the new one');
  await menu.press(isolate(en.contentReasonRemove,'العرض مش واضح'));
  await expect.poll(menu.rows).toHaveLength(6);
  await feed.getByRole('button',{name:en.contentRequestChanges}).click();
  await expect(feed.locator('#content-problem')).toHaveText(fill(en.contentReasonsChangedAnswer,isolate(en.contentReasonGone,'العرض مش واضح')));
  await expect(feed.getByLabel(en.contentNote,{exact:true})).toHaveValue('الصورة قديمة, use the new one');
  await expect(feed.getByRole('button',{name:'Picture',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(choices).toHaveCount(6);
  await shot(reviewer,'reason-gone');
  expect((await contentOf(admin.request,card)).submissions[0].answer).toBeNull();

  // From Review content itself, the reviewer renames the one they chose, which stays chosen, and adds one without waiting for it: what is typed stays where it is typed.
  await choose('Wording');
  const open=feed.locator('#content-reasons-edit');
  if(byKeys) { await open.focus(); await reviewer.page.keyboard.press('Enter'); } else await open.tap();
  const over=editorIn(reviewer.page,feed,byKeys);
  await over.press(isolate(en.contentReasonRename,'Picture'));
  // Meanwhile the Admin renames another one the reviewer chose: that one is let go and said, and never stands for the new words.
  await over.editor.locator('#content-reason-name').fill('الصورة');
  expect((await call(admin.request,'PATCH',`boards/${board}/content-reasons`,{reason:'wording',words:'Too long',was:'Wording'})).status).toBe(200);
  await reviewer.page.keyboard.press('Enter');
  await over.editor.locator('#content-reason-new').focus(); await reviewer.page.keyboard.type('Missing the date'); await reviewer.page.keyboard.press('Enter');
  await expect.poll(over.rows).toEqual(['Too long','Voice of the brand','Facts are wrong','الصورة','Reel','Not our brand','Missing the date']);
  await shot(reviewer,'over-review');
  if(byKeys) await reviewer.page.keyboard.press('Escape'); else await feed.getByRole('dialog').getByRole('button',{name:en.close}).tap();
  await expect(open).toBeFocused();
  await expect(feed.getByRole('button',{name:'الصورة',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(feed.getByRole('button',{name:'Too long',exact:true})).toHaveAttribute('aria-pressed','false');
  await expect(feed.locator('#content-problem')).toHaveText(isolate(en.contentReasonGone,'Wording'));
  await choose('Missing the date');
  await shot(reviewer,'chosen');
  await feed.getByRole('button',{name:en.contentRequestChanges}).click();
  await expect(feed.locator('#content-left')).toHaveText(fill(en.contentLeft,1));
  expect((await contentOf(admin.request,card)).submissions[0].answer).toMatchObject({answer:'changes',reasons:['الصورة','Missing the date'],note:'الصورة قديمة, use the new one'});

  // Every reason removed: Review content asks for none, the note stays, and an answer without one is saved.
  await open.click();
  for(let left=(await over.rows()).length;left>0;left--) { await over.press(isolate(en.contentReasonRemove,(await over.rows())[0])); await expect.poll(over.rows).toHaveLength(left-1); }
  await expect(over.editor).toContainText(en.contentReasonsNone);
  await feed.getByRole('dialog').getByRole('button',{name:en.close}).click();
  await expect(choices).toHaveCount(0);
  await expect(feed.locator('#content-reasons-title')).toBeHidden();
  await expect(feed.getByLabel(en.contentNote,{exact:true})).toBeVisible();
  await shot(reviewer,'no-reasons');
  await feed.getByRole('button',{name:en.contentReject}).click();
  await expect(feed.locator('#content-none-left')).toBeVisible();
  expect((await contentOf(admin.request,other)).submissions[0].answer).toMatchObject({answer:'rejected',reasons:[],note:null});
 } finally { for(const one of [admin,reviewer]) await one.context.close(); }
});
