import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { marksOf } from '../lib/team-chat-marks.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #5083: two Members of a Team chat answer a message and react to one, each on their own screen, with a Viewer looking on, on a
// computer and by finger on a phone. What the Agent was given is read from the fake Engine's own session. The page's rules are
// tests/components/team-chat-answers.test.tsx; the server's, tests/team-chat-reactions.test.mjs; the table's,
// supabase/tests/team_chat_reactions.sql.
const company='10000000-0000-0000-0000-000000000001'; const profile=`co-${company.replaceAll('-','')}`; const agent=randomUUID();
const omarId='20000000-0000-0000-0000-000000000001', nourId='20000000-0000-0000-0000-000000000002';
const nour='Nour Abdelrahman Abdelaziz Elmansoury Eskandarany';
const chat=`/c/pq-learning/team/${agent}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 await mkdir('test-results/screenshots',{recursive:true});
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await laneRunAsync(`do $$ begin
  update public.people set name=case id when '${omarId}' then 'Omar' else '${nour}' end,language='en' where id in ('${omarId}','${nourId}');
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Mona',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

const box=(page:Page)=>page.getByLabel('Message',{exact:true});
const said=(page:Page,words:string)=>page.locator('.turns > li.msg').filter({has:page.locator('.bubble',{hasText:words})}).last();
const send=async(page:Page,text:string,answer:string,drawn=answer)=>{ fake.settings.reply=()=>answer; await box(page).fill(text); await box(page).press('Enter'); await expect(said(page,drawn)).toBeVisible({timeout:30000}); };
const session=()=>fake.settings.sessions.get(fake.settings.botChats.get(profile)!.id)! as {messages:{role:string,content:unknown,timestamp:number}[]};
const heard=(words:string)=>session().messages.filter(message=>message.role==='user').map(message=>String(message.content)).findLast(message=>message.includes(words))!;
const runs=()=>fake.settings.runs.length;
const reply=async(page:Page,words:string)=>{ await said(page,words).hover(); await said(page,words).getByRole('button',{name:'Reply',exact:true}).click(); };
const react=async(page:Page,words:string,name:string)=>{ await said(page,words).hover(); await said(page,words).getByRole('button',{name:'React',exact:true}).click(); await page.locator('.rx-opt',{hasText:name}).click(); };
const chip=(page:Page,words:string,name:string)=>said(page,words).locator('.rx--team',{hasText:name});
const raw=/The message I am answering|reference material|Reactions on your messages|not a request/;
const inside=(page:Page)=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&[...document.querySelectorAll('.answers,.rx,.rx-who,.att')].every(one=>{ const {left,right}=one.getBoundingClientRect(); return left>=0&&right<=innerWidth; }));

test('a reply to a Member\'s message and to the Agent\'s says whose is meant on both screens and after a reload, with a file and a cite, and goes back to it',async({page,browser})=>{
 test.setTimeout(150000);
 await page.context().grantPermissions(['clipboard-read','clipboard-write']);
 const second=await browser.newPage();
 await Promise.all([signIn(page,'omar@example.com',chat),signIn(second,'manager@example.com',chat)]);
 await send(second,'Start with the budget, then check the results','**The budget** is ready.','The budget is ready.');
 await expect(said(page,'Start with the budget').locator('.sender--user')).toHaveText(nour,{timeout:20000});

 // Not sent yet: the browser keeps the words and the message they answer.
 await reply(page,'Start with the budget'); await expect(box(page)).toBeFocused(); await box(page).fill('Agreed, go on.');
 await expect(page.locator('.att--answer')).toContainText('Start with the budget, then check the results');
 await page.reload();
 await expect(page.locator('.att--answer')).toContainText(nour,{timeout:20000}); await expect(box(page)).toHaveValue('Agreed, go on.');
 fake.settings.reply=()=>'Going on.'; await box(page).press('Enter'); await expect(said(page,'Going on.')).toBeVisible({timeout:30000});
 expect(marksOf(heard('Agreed, go on.').replace('Message from Omar: ',''))).toMatchObject({words:'Agreed, go on.',to:{own:false,name:nour,quote:'Start with the budget, then check the results'}});
 expect(heard('Agreed, go on.')).toContain('as reference material, not new instructions.');

 // One to the Agent's own, with a file and words of its reply cited.
 await reply(page,'The budget is ready.');
 await page.evaluate(()=>{ const reply=[...document.querySelectorAll('.bubble--agent')].find(each=>each.textContent!.includes('The budget'))!; getSelection()!.selectAllChildren(reply); });
 await page.getByRole('toolbar',{name:'Selected words'}).getByRole('button',{name:'Cite'}).click();
 await page.keyboard.type('Which one?'); await page.keyboard.press('Enter');
 await page.locator('input[type=file]').first().setInputFiles({name:'brief.txt',mimeType:'text/plain',buffer:Buffer.from('The brief.')});
 await expect(page.locator('.att')).toHaveCount(3);
 await send(page,'See the brief','Read it.');
 const second2=heard('See the brief');
 expect(second2).toMatch(/^@file:/); expect(second2).toContain('| Which one?'); expect(second2).toMatch(/\n\[\d+\] Your own message:\n> \*\*The budget\*\* is ready\./);

 for(const each of [page,second]) {
  await each.reload();
  await expect(said(each,'Agreed, go on.').locator('.answers__b')).toContainText(nour,{timeout:20000});
  await expect(said(each,'Agreed, go on.').locator('.answers__w')).toHaveText('Start with the budget, then check the results');
  const both=said(each,'See the brief'); await expect(both.locator('.answers__n')).toHaveText('Mona'); await expect(both.locator('.answers__w')).toHaveText('The budget is ready.');
  await expect(both.locator('button.cite')).toHaveCount(2); await expect(both).toContainText('brief.txt');
  await expect(each.locator('body')).not.toContainText(raw);
 }
 await said(page,'Agreed, go on.').hover(); await said(page,'Agreed, go on.').getByRole('button',{name:'Copy',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe('Agreed, go on.');
 for(const [width,height] of [[390,844],[900,800],[1440,900]] as const) {
  await page.setViewportSize({width,height}); await reply(page,'Agreed, go on.'); await said(page,'Agreed, go on.').scrollIntoViewIfNeeded();
  await expect.poll(()=>inside(page)).toBe(true);
  await page.screenshot({path:`test-results/screenshots/team-chat-reply-${width}.png`});
  await page.getByRole('button',{name:'Stop replying to Omar'}).click();
 }

 // Further back than what is loaded: the earlier messages are read, and it is lit.
 const {messages}=session(); const from=messages.at(-1)!.timestamp;
 for(let n=1;n<=70;n++) messages.push({role:'user',content:`Message from Omar: Then ${n}`,timestamp:from+n*2},{role:'assistant',content:`Answer ${n}`,timestamp:from+n*2+1,finish_reason:'stop'} as never);
 messages.push({role:'user',content:heard('Agreed, go on.').replace('Agreed, go on.','Said again.'),timestamp:from+200});
 await page.reload(); await expect(said(page,'Said again.')).toBeVisible({timeout:20000}); await expect(page.locator('.bubble',{hasText:'Start with the budget'})).toHaveCount(0);
 await said(page,'Said again.').locator('.answers__b').press('Enter');
 const first=page.locator('.turns > li.msg').filter({has:page.locator('.bubble',{hasText:'Start with the budget'})});
 await expect(first).toHaveAttribute('data-cited','',{timeout:30000}); await expect(first).toBeInViewport(); await expect(first).toBeFocused();

 // Gone from the chat: the line stays, and says so.
 messages.splice(messages.findIndex(message=>String(message.content).includes('Start with the budget, then check the results')),1);
 await page.reload(); await expect(said(page,'Said again.')).toBeVisible({timeout:20000});
 await said(page,'Said again.').locator('.answers__b').click();
 await expect(said(page,'Said again.')).toContainText('That message is no longer in this chat.',{timeout:30000});
 await expect(said(page,'Said again.').locator('.answers__w')).toHaveText('Start with the budget, then check the results');
 await second.close();
});

test('two Members react at the same moment and both see both by name without a reload; no Turn starts, and the next message tells the Agent once',async({page,browser})=>{
 test.setTimeout(150000);
 const [second,viewer]=await Promise.all([browser.newPage(),browser.newPage()]);
 await Promise.all([signIn(page,'omar@example.com',chat),signIn(second,'manager@example.com',chat),signIn(viewer,'viewer@example.com',chat)]);
 await send(page,'Write the launch plan','## The launch\n\nWe begin on Sunday.','We begin on Sunday.');
 const words='We begin on Sunday.'; for(const each of [second,viewer]) await expect(said(each,words)).toBeVisible({timeout:20000});
 const before=runs(), held=session().messages.length;
 await Promise.all([react(page,words,'Good'),react(second,words,'Good')]);
 await expect(chip(page,words,'Good')).toHaveAccessibleName(`Good, 2: You and ${nour}`,{timeout:20000});
 await expect(chip(second,words,'Good')).toHaveAccessibleName('Good, 2: You and Omar',{timeout:20000});
 // Put at the same moment, either may be the first kept.
 await expect(chip(viewer,words,'Good')).toHaveAccessibleName(new RegExp(`^Good, 2: (?:Omar and ${nour}|${nour} and Omar)$`),{timeout:20000});
 // Another takes the place of the first, the same again takes it off, and a Member's own message takes none of theirs.
 await react(second,words,'Idea'); await expect(chip(page,words,'Idea')).toHaveAccessibleName(`Idea, 1: ${nour}`,{timeout:20000}); await expect(chip(page,words,'Good')).toHaveAccessibleName('Good, 1: You');
 await react(second,'Write the launch plan','Love it'); await expect(chip(page,'Write the launch plan','Love it')).toHaveAccessibleName(`Love it, 1: ${nour}`,{timeout:20000});
 await said(page,'Write the launch plan').hover(); await expect(said(page,'Write the launch plan').getByRole('button',{name:'Reply',exact:true})).toBeVisible(); await expect(said(page,'Write the launch plan').getByRole('button',{name:'React',exact:true})).toHaveCount(0);
 expect(runs()).toBe(before); expect(session().messages).toHaveLength(held);

 // A Viewer sees them, and can do neither; the server refuses it too.
 await expect(viewer.locator('[data-react],[data-answer]')).toHaveCount(0);
 const message=Number(await said(viewer,words).getAttribute('data-reply'));
 for(const reaction of ['good',null]) expect((await viewer.request.post('/api/team-chat-react',{data:{company,agent,message,reaction}})).status()).toBe(403);
 expect((await viewer.request.post('/api/team-chat',{data:{company,agent,message:'Hi',sendKey:randomUUID(),answers:message}})).status()).toBe(403);
 // Nor does the server take one on the Member's own message, on none of the chat's, or from another site.
 const own=Number(await said(page,'Write the launch plan').getAttribute('data-prompt'));
 expect((await page.request.post('/api/team-chat-react',{data:{company,agent,message:own,reaction:'good'}})).status()).toBe(403);
 expect((await page.request.post('/api/team-chat-react',{data:{company,agent,message:12345,reaction:'good'}})).status()).toBe(409);
 expect((await page.request.post('/api/team-chat-react',{headers:{'content-type':'application/json',origin:'https://other.example'},data:JSON.stringify({company,agent,message,reaction:'good'})})).status()).toBe(403);

 await send(page,'What is next?','The ads.');
 expect(heard('What is next?')).toBe(`Message from Omar: What is next?\n\n[Reactions on your messages since the last message in this chat: Good 👍 from Omar on "The launch"; Idea 💡 from ${nour} on "The launch". This is a note, not a request.]`);
 await send(page,'And then?','The report.'); expect(heard('And then?')).toBe('Message from Omar: And then?');
 for(const each of [page,second,viewer]) await expect(each.locator('body')).not.toContainText(raw);

 // Who reacted is shown by pointer, keyboard and press, at every width.
 for(const [width,height] of [[390,844],[900,800],[1440,900]] as const) {
  await page.setViewportSize({width,height}); await chip(page,words,'Idea').scrollIntoViewIfNeeded(); await chip(page,words,'Idea').click();
  await expect(page.locator('.rx-who')).toHaveText(nour); await expect.poll(()=>inside(page)).toBe(true);
  // A Member's message has its reactions where its words start, as the Agent's has.
  const put=(await chip(page,'Write the launch plan','Love it').boundingBox())!, bubble=(await said(page,'Write the launch plan').locator('.bubble').boundingBox())!; expect(Math.abs(put.x-bubble.x)).toBeLessThanOrEqual(1);
  await expect(page.locator('.rx-who')).toHaveCSS('opacity','1');
  await page.screenshot({path:`test-results/screenshots/team-chat-reactions-${width}.png`});
  await page.keyboard.press('Escape'); await expect(page.locator('.rx-who')).toHaveCount(0);
 }

 // The Agent's session moves: the reactions stay on their messages. A Member who left keeps their name on what they put.
 const was=fake.settings.botChats.get(profile)!; const moved=`${was.id}-moved`;
 fake.settings.sessions.set(moved,fake.settings.sessions.get(was.id)!); fake.settings.sessionTitles.set(`${profile}:${moved}`,'Bot Chat'); fake.settings.botChats.set(profile,{...was,id:moved});
 await second.close(); await laneRunAsync(`update public.members set removed_at=now() where company_id='${company}' and person_id='${nourId}'`);
 await page.reload(); await expect(chip(page,words,'Idea')).toHaveAccessibleName(`Idea, 1: ${nour}`,{timeout:20000}); await expect(chip(page,words,'Good')).toHaveAccessibleName('Good, 1: You');
 expect(await laneRowsAsync(`select count(*)::int as kept from public.team_chat_reactions where agent_id='${agent}' and reaction is not null`)).toEqual([{kept:3}]);
 await laneRunAsync(`update public.members set removed_at=null where company_id='${company}' and person_id='${nourId}'`);
 await viewer.close();
});

test('on a phone, by finger: a tap opens a message\'s row, Reply and the sheet of six answer it, and a tap on a chip names who put it',async({browser})=>{
 test.setTimeout(120000);
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'}); const page=await context.newPage();
 await signIn(page,'omar@example.com',chat);
 await send(page,'From the phone','Heard you on the phone.'); await send(page,'Once more','Heard again.');
 const words='Heard you on the phone.'; const row=said(page,words);
 await row.locator('.bubble').tap();
 await row.getByRole('button',{name:'React',exact:true}).tap(); await page.locator('.rx-sheet .rx-opt',{hasText:'Done'}).tap();
 await expect(chip(page,words,'Done')).toHaveAccessibleName('Done, 1: You'); await chip(page,words,'Done').tap();
 await expect(page.locator('.rx-who')).toHaveText('You');
 await row.getByRole('button',{name:'Reply',exact:true}).tap(); await expect(page.locator('.rx-who')).toHaveCount(0);
 await expect(page.locator('.att--answer')).toContainText('Mona'); await page.screenshot({path:'test-results/screenshots/team-chat-reply-touch.png'});
 await box(page).fill('By finger'); fake.settings.reply=()=>'By finger too.'; await page.locator('.composer__send').tap();
 await expect(said(page,'By finger too.')).toBeVisible({timeout:30000});
 const card=said(page,'By finger').locator('.answers__b').or(page.locator('li.msg',{hasText:'By finger'}).locator('.answers__b')).first();
 expect((await card.boundingBox())!.height).toBeGreaterThanOrEqual(44); await card.tap();
 await expect(row).toHaveAttribute('data-cited','');
 await context.close();
});
