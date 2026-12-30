import { test, expect, freshSeed, laneRowsAsync, laneRunAsync as query, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #5400: while an Agent's question waits, a message with an image or a file answers it, and never waits in the queue behind the Turn that
// waits for this person. The Agent is given words that name each as a steer's do; the card shows the words and what was attached, after a
// reload too; and a message that cannot go with its attachment stays in the box with the reason.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const agent=randomUUID();
let fake:Awaited<ReturnType<typeof fakeHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Ads',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake.close(); });

type Row={role:string,content:string,tool_name?:string};
const storedOf=async(conversation:string)=>String((await laneRowsAsync<{hermes_session_id:string|null}>(`select hermes_session_id from public.conversations where id='${conversation}'`))[0].hermes_session_id);
const rowsOf=async(conversation:string)=>(fake.settings.sessions.get(await storedOf(conversation)) as {messages:Row[]}).messages;
// What each part was answered with, as the Engine's session keeps the question tool's answer.
const answersOf=async(conversation:string)=>(await rowsOf(conversation)).filter(row=>row.tool_name==='clarify').flatMap(row=>(JSON.parse(row.content) as {responses:{user_response:string|null}[]}).responses.map(each=>each.user_response));
const box=(page:Page)=>page.getByLabel('Message',{exact:true});
const tiles=(page:Page)=>page.locator('.composer .att');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64');
const shot={name:'shot.png',mimeType:'image/png',buffer:png}, sheet={name:'week1.csv',mimeType:'text/csv',buffer:Buffer.from('Shop,Cans\nHarbour Deli,41\n')};
const attach=async(page:Page,...files:{name:string,mimeType:string,buffer:Buffer}[])=>{ await page.locator('.composer input[type=file]').setInputFiles(files); await expect(tiles(page)).toHaveCount(files.length); };
const loaded=(image:ReturnType<Page['locator']>)=>expect.poll(()=>image.evaluate(drawn=>(drawn as HTMLImageElement).complete&&(drawn as HTMLImageElement).naturalWidth>0),{timeout:20000}).toBe(true);
async function asked(page:Page,questions:object,ask:string,before='') {
 const conversation=randomUUID();
 await query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agent}','Ads',null)`);
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 if(before) { await box(page).fill(`REPLY ${before}`); await box(page).press('Enter'); await expect(page.locator('li[data-author=agent][data-reply] .bubble--agent')).toHaveText(before,{timeout:20000}); }
 await box(page).fill(`CALL clarify ${JSON.stringify(questions)}\nREPLY Thank you.`); await box(page).press('Enter');
 await expect(page.locator('.reply-card')).toContainText(ask,{timeout:20000});
 return conversation;
}
// Nothing was put behind the question, on the page or on the Engine.
const nothingWaits=async(page:Page,conversation:string)=>{
 await expect(page.getByText('It\'ll read this after the current reply')).toHaveCount(0);
 await expect(page.getByRole('region',{name:'Queued messages'})).toHaveCount(0);
 expect((await rowsOf(conversation)).filter(row=>row.role==='user')).toHaveLength(1);
};
const done=(page:Page)=>expect(page.locator('.msg[data-author=agent]').last()).toContainText('Thank you.',{timeout:20000});

test('words with an image and a file answer the question at once, and the card shows them after a reload',async({page})=>{
 test.setTimeout(150000);
 const conversation=await asked(page,{question:'Which shot do we use?',choices:['The first','The second']},'Which shot do we use?');
 await attach(page,shot,sheet);
 await box(page).fill('This one, with these numbers'); await box(page).press('Enter');
 await done(page);
 await expect(box(page)).toHaveValue(''); await expect(tiles(page)).toHaveCount(0);
 const [answer]=await answersOf(conversation);
 expect(answer).toMatch(/^[^]*This one, with these numbers\n[^]*\n@image:\/opt\/data\/profiles\/\S+\/images\/upload_\w+\.png$/);
 // The Agent opens the file: its copy is in the Agent's own folder, with its bytes.
 const copy=[...fake.settings.fileBytes.entries()].find(([path])=>path.startsWith(`/opt/data/work/${profile}/attachments/`)&&path.endsWith('.csv'));
 expect(Buffer.from(copy![1].body).toString()).toContain('Harbour Deli,41'); expect(answer).toContain(copy![0].slice(copy![0].lastIndexOf('/')+1));
 await nothingWaits(page,conversation);
 const card=page.locator('.reply-card');
 for(const again of [false,true]) {
  if(again) await page.reload();
  await expect(card).toContainText('This one, with these numbers',{timeout:20000});
  await loaded(card.locator('.file-thumb img')); await expect(card.locator('.file-chip')).toContainText('week1');
  await expect(card).not.toContainText(/Your copies|\/opt\/data|@image/);
 }
 // Drawn whole at a thumbnail's size, beside the words' own side of the card.
 const picture=(await card.locator('.file-thumb img').boundingBox())!, around=(await card.boundingBox())!;
 expect(picture.width).toBe(160); expect(picture.x-around.x).toBeLessThan(24); expect(around.y+around.height-picture.y-picture.height).toBeGreaterThan(12);
 await page.screenshot({path:'test-results/screenshots/answer-files-card.png'});
});

test('of a question of two parts with one picked already, the words and the image go to the part left open',async({page})=>{
 test.setTimeout(150000);
 const conversation=await asked(page,{questions:[{question:'Which city?',choices:['Cairo','Giza']},{question:'Which shot?',choices:['The first','The second']}]},'Which city?');
 await page.locator('.reply-card').getByRole('button',{name:/Giza/}).click();
 await attach(page,shot); await box(page).fill('Like this one'); await box(page).press('Enter');
 await done(page);
 const [city,picture]=await answersOf(conversation);
 expect(city).toBe('Giza'); expect(picture).toMatch(/^Like this one\n[^]*@image:\S+$/);
 await nothingWaits(page,conversation);
 await page.reload();
 const cards=page.locator('.reply-card'); await expect(cards).toHaveCount(2,{timeout:20000});
 await expect(cards.nth(0)).toContainText('Giza'); await expect(cards.nth(0).locator('.file-thumb')).toHaveCount(0);
 await expect(cards.nth(1)).toContainText('Like this one'); await loaded(cards.nth(1).locator('.file-thumb img'));
});

test('an image with no words answers too, and says to the Agent that it is the answer',async({page})=>{
 test.setTimeout(120000);
 const conversation=await asked(page,{question:'Which logo?'},'Which logo?');
 await attach(page,shot); await page.getByRole('button',{name:'Send',exact:true}).click();
 await done(page);
 expect((await answersOf(conversation))[0]).toMatch(/^My answer is in what is attached\.\n[^]*@image:\S+$/);
 await nothingWaits(page,conversation);
 await page.reload();
 await loaded(page.locator('.reply-card .file-thumb img')); await expect(page.locator('.reply-card')).not.toContainText('My answer is in what is attached');
});

test('an attachment that cannot go with the answer is told, and the message stays in the box',async({page})=>{
 test.setTimeout(150000);
 const conversation=await asked(page,{questions:[{question:'Which city?',choices:['Cairo','Giza']},{question:'Which day?',choices:['Sat','Sun']}]},'Which city?');
 const card=page.locator('.reply-card');
 // Every part has an answer chosen, so there is nothing left for the message to answer.
 await card.getByRole('button',{name:/Giza/}).click(); await card.getByRole('button',{name:/Sun/}).click();
 await expect(card.getByRole('button',{name:'Confirm and continue'})).toBeEnabled();
 await attach(page,shot); await box(page).fill('And this'); await box(page).press('Enter');
 await expect(page.locator('.composer')).toContainText('Every part of the question has an answer.',{timeout:20000});
 await expect(box(page)).toHaveValue('And this'); await expect(tiles(page)).toHaveCount(1);
 await nothingWaits(page,conversation);
 // The Engine takes no image now: the answer is not given without it.
 await card.getByRole('button',{name:/Sun/}).click();
 await page.route('**/api/conversations',async route=>{ if((route.request().postData()??'').includes('answer')) await route.fulfill({status:422,json:{error:'attachFileNotTaken'}}); else await route.fallback(); });
 await box(page).press('Enter');
 await expect(page.locator('.composer')).toContainText('one of the files was not attached',{timeout:20000});
 await expect(box(page)).toHaveValue('And this'); await expect(tiles(page)).toHaveCount(1);
 await nothingWaits(page,conversation);
 await page.unroute('**/api/conversations');
 await box(page).press('Enter'); await done(page);
 expect((await answersOf(conversation))[0]).toBe('Giza'); expect((await answersOf(conversation))[1]).toContain('And this\n');
});

test('a quote of the Agent\'s words answers the parts left open, and Steer never takes a file past the question',async({page})=>{
 test.setTimeout(150000);
 const conversation=await asked(page,{questions:[{question:'Which city?',choices:['Cairo','Giza']},{question:'Which day?',choices:['Sat','Sun']}]},'Which city?','The launch plan in full.');
 const card=page.locator('.reply-card');
 await card.getByRole('button',{name:/Giza/}).click(); await card.getByRole('button',{name:/Sun/}).click();
 await attach(page,shot); await box(page).fill('Steer me');
 const steer=page.getByRole('button',{name:/^Steer Ads now/});
 if(await steer.count()) { await steer.click(); await expect(page.locator('.composer')).toContainText('Every part of the question has an answer.'); await expect(box(page)).toHaveValue('Steer me'); }
 expect(fake.settings.chat.steered.filter((each:{text:string})=>each.text.includes('Steer me'))).toEqual([]);
 await page.locator('.composer .att').getByRole('button',{name:/^Remove/}).click(); await expect(tiles(page)).toHaveCount(0);
 await card.getByRole('button',{name:/Sun/}).click();
 // Brought into view first: the bar hides with words that are scrolled away.
 await page.locator('li[data-author=agent][data-reply] .bubble--agent').first().evaluate(reply=>{ reply.scrollIntoView({block:'center'}); const walker=document.createTreeWalker(reply,NodeFilter.SHOW_TEXT); while(walker.nextNode()) { const node=walker.currentNode as Text; const at=node.data.indexOf('launch plan'); if(at>=0) { getSelection()!.setBaseAndExtent(node,at,node,at+11); return; } } });
 await page.getByRole('toolbar',{name:'Selected words'}).getByRole('button',{name:'Cite'}).click();
 await expect(page.locator('.cite-edit__in')).toBeFocused(); await page.keyboard.type('Why?'); await page.keyboard.press('Enter');
 await box(page).fill('As here'); await box(page).press('Enter');
 await done(page);
 const [city,day]=await answersOf(conversation); expect(city).toBe('Giza'); expect(day).toContain('As here'); expect(day).toContain('launch plan');
 await page.reload();
 const last=page.locator('.reply-card').nth(1); await expect(last).toContainText('As here',{timeout:20000}); await expect(last.locator('.cites')).toContainText('Why?');
});
