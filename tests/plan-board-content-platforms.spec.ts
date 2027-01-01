import { test, expect, freshSeed, laneRunAsync as query } from './fresh-seed';
import type { Locator } from '@playwright/test';
import { platforms } from '../addons/plan-board/public/platforms.mjs';
import { attach, boardWith, call, cardIn, company, contentOf, en, feedOpen, fill, frame, phone, people, pictureOf, signedIn, submitted, waitingOn, wide, type Submission } from './content-lane';
import { laneHermes } from './lane-hermes';

// #5837: a channel of a card's content may name its platform, whose logo stands beside the channel's name wherever it is
// named (the reviewer's tabs, the card and its form, the Calendar's joined entry) and once on the card's front, on the board
// and in Focus; and Review content says when the card is due, in the reader's own time zone.
const nour={id:'a5837000-0000-4000-8000-000000000001',name:'Nour',profile:'ag-a5837000000040008000000000000001'};
const words=en as Record<string,string>, named=Object.entries(platforms).map(([key,word])=>({key,said:words[word]}));
let fake:Awaited<ReturnType<typeof laneHermes>>;
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(nour.profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await query(`insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${nour.id}','${company}','${nour.name}',false,'${nour.profile}') on conflict (id) do nothing;
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${people.manager}','${nour.id}') on conflict do nothing;`);
});
test.afterAll(async()=>{ await fake?.close(); });
/** The logos in a part of the page: what each says to a screen reader, whether its file loaded, and that it is the Add-on's own. */
const logosIn=async(part:Locator)=>{
 await expect.poll(()=>part.locator('.platform-logo').evaluateAll(all=>all.length>0&&all.every(one=>(one as HTMLImageElement).complete&&(one as HTMLImageElement).naturalWidth>0))).toBe(true);
 return part.locator('.platform-logo').evaluateAll(all=>all.map(one=>{ const at=new URL((one as HTMLImageElement).src); return {file:at.pathname.split('/').pop()!.replace('.svg',''),said:(one as HTMLImageElement).alt,own:at.origin===location.origin}; }));
};

test('a platform is kept with its channel and read back by people and by Agents, one that is not on the list is refused naming the list, and a submission without one is as before (#5837)',async({browser,request})=>{
 test.setTimeout(180000);
 const admin=await signedIn(browser,'manager@example.com'), reviewer=await signedIn(browser,'reviewer@example.com');
 const tool=async(method:string,path:string,body?:unknown)=>{
  const answer=await request.fetch(`/api/plan-board/member/${path}`,{method,headers:{authorization:`Bearer ${fake.settings.key}`,'x-gtmworks-profile':nour.profile,...body?{'content-type':'application/json'}:{}},data:body?JSON.stringify(body):undefined});
  return {status:answer.status(),body:await answer.json()};
 };
 try {
  const {board,list}=await boardWith(admin.request,'Platforms');
  expect((await call(admin.request,'POST',`boards/${board}/members`,{agent:nour.id,role:'member'})).status).toBe(201);
  const card=await cardIn(admin.request,list,'Post'), bare=[{name:'Facebook',text:'As before'}];
  // An Agent that names none submits as it did, and nothing is guessed from the channel's name.
  expect((await tool('POST',`cards/${card}/content`,{channels:bare,checkedBy:'Nour'})).status).toBe(201);
  expect((await contentOf(admin.request,card)).submissions[0].channels).toEqual([{name:'Facebook',text:'As before',attachments:[]}]);
  expect((await call(admin.request,'GET',`cards/${card}`)).body.platforms).toEqual([]);
  const refused=await tool('POST',`cards/${card}/content`,{channels:[{...bare[0],platform:'pinterest'}],checkedBy:'Nour'});
  expect(refused).toMatchObject({status:400,body:{error:'contentPlatformUnknown',channel:'Facebook',platforms:Object.keys(platforms)}});
  for(const platform of [5,'face book',{}]) expect((await call(admin.request,'POST',`cards/${card}/content`,{channels:[{...bare[0],platform}],checkedBy:'Sami'})).body.error).toBe('contentPlatformUnknown');
  // Facebook twice under two names, and one with none: the platform is said once for the card, in the channels' order.
  const channels=[{name:'Main page',platform:'facebook',text:'One'},{name:'Letters',platform:'EMAIL',text:'Two'},{name:'صفحة الدورات',platform:'facebook',text:'Three'},{name:'Notes',platform:null,text:'Four'}];
  await submitted(admin.request,card,channels);
  const kept=[['Main page','facebook'],['Letters','email'],['صفحة الدورات','facebook'],['Notes',undefined]];
  const said=(from:{name:string,platform?:string}[])=>from.map(one=>[one.name,one.platform]);
  expect(said((await waitingOn(reviewer.request,board))[0].channels)).toEqual(kept);
  expect(said(((await tool('GET',`cards/${card}`)).body.content.submissions as Submission[])[0].channels)).toEqual(kept);
  expect((await call(admin.request,'GET',`cards/${card}`)).body.platforms).toEqual(['facebook','email']);
  // The same content sent again is the submission already there; a platform changed is another.
  expect((await call(admin.request,'POST',`cards/${card}/content`,{channels,checkedBy:'Sami'})).body.repeated).toBe(true);
  expect((await call(admin.request,'POST',`cards/${card}/content`,{channels:[{...channels[0],platform:'threads'}],checkedBy:'Sami'})).body).toMatchObject({repeated:false});
 } finally { for(const one of [admin,reviewer]) await one.context.close(); }
});

for(const [width,viewport] of [[1440,wide],[390,phone]] as const) test(`at ${width} px each platform shows its own logo beside the channel's name, on the card, its form, its front, in Focus, in the Calendar and in Review content, and is heard once (#5837)`,async({browser},testInfo)=>{
 test.setTimeout(240000);
 const admin=await signedIn(browser,'manager@example.com',{viewport}), reviewer=await signedIn(browser,'reviewer@example.com',{viewport});
 const shot=async(of:typeof admin,name:string)=>{ await testInfo.attach(`${name}-${width}`,{body:await of.page.screenshot({animations:'disabled'}),contentType:'image/png'}); };
 const {page,inner}=admin, asked:string[]=[];
 for(const one of [admin,reviewer]) one.page.on('request',sent=>{ if(/facebook|instagram|tiktok|youtube|linkedin|threads|whatsapp|telegram|snapchat/i.test(sent.url())) asked.push(sent.url()); });
 try {
  const {board,list}=await boardWith(admin.request,`Everywhere ${width}`);
  const all=await cardIn(admin.request,list,'Every platform'), twice=await cardIn(admin.request,list,'Two pages'), none=await cardIn(admin.request,list,'Not submitted'), plain=await cardIn(admin.request,list,'No platform');
  const due=new Date().toISOString(); // in the month the Calendar opens on
  for(const card of [all,twice]) expect((await call(admin.request,'PATCH',`cards/${card}`,{dates:{start:null,due,repeat:null,reminder:null}})).status).toBe(200);
  // The thirteen are more than one submission holds: ten and three, each channel called by a name that is not its platform's but the first, called as its platform is.
  const channels=named.map((one,at)=>({name:at?`Channel ${at+1}`:one.said,platform:one.key,text:`Text ${at+1}`}));
  await page.goto(`${frame}/b/${board}`);
  const front=(card:string)=>inner.locator(`#canvas [data-card="${card}"]`);
  await expect(front(all)).toBeVisible();
  await expect(inner.locator('.badge-platforms')).toHaveCount(0);
  await submitted(admin.request,all,channels.slice(0,10));
  await submitted(admin.request,twice,[{name:'Main page',platform:'facebook',text:'a'},{name:'Courses page',platform:'facebook',text:'b'}]);
  await submitted(admin.request,plain,[{name:'Facebook',text:'c'}]);
  // Without a reload the fronts show them, each platform once; a card with none, or never submitted, shows nothing new.
  await expect(front(all).locator('.platform-logo')).toHaveCount(10);
  expect(await logosIn(front(all))).toEqual(named.slice(0,10).map(one=>({file:one.key,said:one.said,own:true})));
  expect((await logosIn(front(twice))).map(one=>one.file)).toEqual(['facebook']);
  for(const card of [none,plain]) await expect(front(card).locator('.badge-platforms')).toHaveCount(0);
  await shot(admin,'board-fronts');
  await page.reload();
  expect((await logosIn(front(all))).map(one=>one.file)).toEqual(named.slice(0,10).map(one=>one.key));

  // The open card says each channel with its platform; a channel called as its platform is heard once.
  await page.goto(`${frame}/c/${all}`);
  const section=inner.locator('.card-content'), items=section.locator('.content-channels li');
  await expect(items).toHaveCount(10);
  await expect(items.nth(0).getByRole('heading')).toMatchAriaSnapshot('- heading "Facebook" [level=4]');
  await expect(items.nth(0).getByRole('img')).toHaveCount(0);
  await expect(items.nth(1).getByRole('heading')).toMatchAriaSnapshot('- heading "Instagram Channel 2" [level=4]');
  await section.scrollIntoViewIfNeeded();
  await shot(admin,'card-section');
  // A channel's editor keeps what was chosen, and changes it by the keyboard; the last three are on their own logos too.
  const editor=section.locator('.content-editor'), choice=editor.getByLabel(en.contentPlatform,{exact:true});
  await section.getByRole('button',{name:fill(en.contentChannelEdit,'Channel 2')}).click();
  await expect(choice.locator('option')).toHaveText([en.contentPlatformNone,...named.map(one=>one.said)]);
  await expect(choice).toHaveValue('instagram');
  await editor.getByRole('button',{name:en.cancel,exact:true}).click();
  for(const [at,one] of named.slice(10).entries()) {
   await section.getByRole('button',{name:fill(en.contentChannelEdit,channels[at].name),exact:true}).click();
   await choice.focus(); await page.keyboard.type(one.said); await expect(choice).toHaveValue(one.key);
   expect((await logosIn(editor)).map(logo=>logo.file)).toEqual([one.key]);
   if(!at) await shot(admin,'form');
   await editor.getByRole('button',{name:en.save,exact:true}).click();
   await expect(editor).toHaveCount(0);
  }
  await section.getByRole('button',{name:en.contentSubmitAgain}).click();
  await section.getByLabel(en.contentCheckedBy).fill('Sami');
  await section.locator('.content-submit').getByRole('button',{name:en.contentSubmit}).click();
  await expect(section.locator('.content-submit')).toHaveCount(0);
  expect((await contentOf(admin.request,all)).submissions[0].channels.slice(0,3).map(one=>one.platform)).toEqual(named.slice(10).map(one=>one.key));

  // In Focus, and in the Calendar, where the two cards are one piece due at one minute.
  await page.goto(`${frame}/b/${board}`);
  await expect(inner.locator('#board-menu-button')).toBeVisible();
  expect((await call(admin.request,'PUT',`boards/${board}/view`,{view:'focus'})).status).toBeLessThan(300);
  await page.reload();
  expect((await logosIn(inner.locator(`.focus-card[data-card-id="${twice}"]`).first())).map(one=>[one.file,one.said])).toEqual([['facebook','Facebook']]);
  await shot(admin,'focus');
  expect((await call(admin.request,'PUT',`cards/${twice}/piece`,{of:plain})).status).toBe(200);
  expect((await call(admin.request,'PATCH',`cards/${plain}`,{dates:{start:null,due,repeat:null,reminder:null}})).status).toBe(200);
  const joined=(await call(admin.request,'GET',`boards/${board}`)).body.lists.flatMap((one:{cards:{id:string,channels:unknown}[]})=>one.cards).find((one:{id:string})=>one.id===twice);
  expect(joined.channels).toEqual([{name:'Main page',platform:'facebook'},{name:'Courses page',platform:'facebook'}]);
  expect((await call(admin.request,'PUT',`boards/${board}/view`,{view:'calendar'})).status).toBeLessThan(300);
  await page.reload();
  const entry=inner.locator('.cal-piece');
  await expect(entry.getByRole('button',{name:/^Facebook Main page, Facebook Courses page: /})).toBeVisible();
  // Named "Facebook" with no platform: the name alone, no logo guessed.
  await expect(entry.getByRole('button',{name:/^Facebook: /}).locator('.platform-logo')).toHaveCount(0);
  expect((await logosIn(entry)).map(one=>one.file)).toEqual(['facebook','facebook']);
  await shot(admin,'calendar');

  // The reviewer's tabs.
  await feedOpen(reviewer.page,reviewer.inner,board);
  const tabs=reviewer.inner.getByRole('tab');
  await expect(tabs).toHaveCount(2);
  await expect(tabs.nth(0)).toHaveAccessibleName(`Facebook Main page ${en.contentOpened}`);
  await shot(reviewer,'review-tabs');
  // No platform is asked for anything: every such address is one of the Add-on's own files.
  const own=new URL(page.url()).origin;
  expect(asked.length).toBeGreaterThan(0);
  expect(asked.filter(url=>!url.startsWith(`${own}/`)||!/\/platforms\/[a-z]+\.svg$/.test(new URL(url).pathname))).toEqual([]);
 } finally { for(const one of [admin,reviewer]) await one.context.close(); }
});

test('Review content says when the card is due in the reader\'s own time zone, or that it has no date, and ten channels with long names in two languages are read whole on a phone (#5837)',async({browser},testInfo)=>{
 test.setTimeout(180000);
 const admin=await signedIn(browser,'manager@example.com');
 const {board,list}=await boardWith(admin.request,'Due'), card=await cardIn(admin.request,list,'Dated'), undated=await cardIn(admin.request,list,'Undated');
 expect((await call(admin.request,'PATCH',`cards/${card}`,{dates:{start:null,due:'2027-01-14T22:30:00.000Z',repeat:null,reminder:null}})).status).toBe(200);
 const names=['صفحة الدورات التدريبية للمبتدئين في القاهرة والجيزة','Spring courses for absolute beginners — evening groups','حساب الفروع','Newsletter','Main page','قناة الأخبار والمواعيد الجديدة لكل المجموعات المسائية','Short videos','Partners in the north and in the south, both languages','موقع التسجيل','Everything else that has no page of its own just yet'];
 const picture=await attach(admin.request,card,'cover.png','image/png',await pictureOf(admin.page,600,400));
 await submitted(admin.request,card,names.map((name,at)=>({name,platform:named[at].key,text:at%2?'Enrolment is open.\nSix short courses.':'التسجيل مفتوح الآن\nستة كورسات قصيرة',attachments:[picture.id]})));
 await submitted(admin.request,undated);
 try {
  for(const [timezoneId,said] of [['Africa/Cairo','Jan 15, 2027, 12:30 AM'],['America/New_York','Jan 14, 2027, 5:30 PM']] as const) {
   const reader=await signedIn(browser,'reviewer@example.com',{viewport:phone,timezoneId});
   try {
    await feedOpen(reader.page,reader.inner,board);
    await expect(reader.inner.locator('#content-due')).toHaveText(fill(en.contentDue,said).replace(/ (AM|PM)$/,'\u202f$1'));
    if(timezoneId==='Africa/Cairo') {
     const tabs=reader.inner.getByRole('tab');
     await expect(tabs).toHaveCount(10);
     // Each name whole in its tab, no letter cut off, and the page never wider than the phone.
     expect(await tabs.evaluateAll(all=>all.filter(one=>one.scrollWidth>one.clientWidth+1||one.getBoundingClientRect().width>innerWidth).map(one=>one.textContent))).toEqual([]);
     expect(await reader.inner.locator('html').evaluate(root=>root.scrollWidth-root.clientWidth)).toBeLessThanOrEqual(0);
     await expect(reader.inner.locator('#content-accept')).toBeEnabled();
     for(const at of [0,1,5,9]) { await tabs.nth(at).click(); await tabs.nth(at).scrollIntoViewIfNeeded(); await testInfo.attach(`ten-channels-${at}-390`,{body:await reader.page.screenshot({animations:'disabled'}),contentType:'image/png'}); }
    } else {
     await reader.inner.getByRole('button',{name:en.contentRequestChanges}).click();
     await expect(reader.inner.locator('#content-due')).toHaveText(en.contentNoDue);
    }
   } finally { await reader.context.close(); }
  }
 } finally { await admin.context.close(); }
});
