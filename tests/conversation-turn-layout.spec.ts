import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { motionEnded } from './settled';
import { opensBeneath } from './opened-step';

// #2742: a Lead turn of 19 tool calls, some of them failed with a long error path, read on a desktop (1920 px) and a phone
// (390 px, 360 px). Each step's status reads in full, the list keeps to the Conversation's column,
// a long error wraps inside it, nothing in the turn scrolls sideways, and the pinned question (the prompt kept under the
// head, `.kept`) never covers a message: the place under it holds no text.
const query=(sql:string)=>laneRunAsync(sql);
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;
const words=JSON.parse(readFileSync('lib/messages/conversation.en.json','utf8'));

const spillover=`/opt/data/profiles/${profile}/cache/spillover/toolu_01TXjEbFkQ2m8vYpL3cN9RzA.txt`;
const missing=`FileNotFoundError: [Errno 2] No such file or directory: '${spillover}'`;
const prompt='Find out the Deal lines that we have in every Scheduele and the results of last week, compare them with the week before and tell me which of them need a change';
const reply=Array.from({length:8},(_,n)=>`Deal lines, paragraph ${n+1}: every line of the schedule was read and compared with last week, and the ones that moved are listed here with what changed and why it matters for the week ahead.`).join('\n\n');
const call=(id:string,name:string,args:object)=>({id,type:'function',function:{name,arguments:JSON.stringify(args)}});

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

// The first prompt, scrolled up under the head with its long answer still on screen: the pinned question shows, and has
// finished rising into its place (`gw-rise` draws it up to 4px lower first, #3720): its box is then where it rests.
async function pinned(page:Page) {
 await page.evaluate(()=>{
  const view=document.querySelector<HTMLElement>('.transcript')!;
  const prompt=view.querySelector<HTMLElement>('[data-prompt]')!;
  view.scrollTop=prompt.getBoundingClientRect().bottom-view.getBoundingClientRect().top+view.scrollTop;
 });
 const chip=page.locator('.kept');
 await expect(chip).toBeVisible();
 await motionEnded(chip,'the chip',{subtree:true});
}

// Whether anything is drawn in a box of the page: its pixels with the pinned question hidden, all the colour of the page.
// The clip holds the whole pixels the box touches, from its first row and column to its last, never one past its far edge (#3720).
async function drawn(page:Page,box:{x:number,y:number,width:number,height:number}) {
 const x=Math.floor(box.x), y=Math.floor(box.y);
 const clip={x,y,width:Math.ceil(box.x+box.width)-x,height:Math.ceil(box.y+box.height)-y};
 const image=(await page.screenshot({clip})).toString('base64');
 return page.evaluate(async source=>{
  const bitmap=await createImageBitmap(await (await fetch(`data:image/png;base64,${source}`)).blob());
  const canvas=document.createElement('canvas'); canvas.width=bitmap.width; canvas.height=bitmap.height;
  const context=canvas.getContext('2d')!; context.drawImage(bitmap,0,0);
  const pixels=context.getImageData(0,0,bitmap.width,bitmap.height).data;
  let different=0;
  for(let at=4;at<pixels.length;at+=4) if(Math.abs(pixels[at]-pixels[0])+Math.abs(pixels[at+1]-pixels[1])+Math.abs(pixels[at+2]-pixels[2])>12) different++;
  return different;
 },image);
}

for(const width of [1920,390,360]) {
 test(`a turn of 19 tools at ${width} px keeps its steps in the column with each status in full, wraps its errors, and the pinned question covers no message`,async({page})=>{
  const conversation=randomUUID(); const session=`session-${conversation.slice(0,8)}`;
  const sent=Date.parse('2026-12-11T10:12:00Z')/1000;
  const names=['execute_code','read_file','web_search','terminal','search_files','skills_list'];
  // A command too long for any width: its row is cut in the command, never in the words for what was done.
  const command=`python3 build_the_report.py ${'--with-every-flag '.repeat(12)}`;
  const calls=Array.from({length:19},(_,n)=>call(`call_${n}`,names[n%names.length],names[n%names.length]==='terminal'?{command}:{path:`/tmp/lines-${n}.csv`}));
  // Every sixth call fails with the long error path; the others answer.
  const failed=(n:number)=>n%6===0;
  await query(`do $$ begin
   insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${lead}','Lead','${session}');
  end $$;`);
  fake.settings.sessions.set(session,{profile,messages:[
   {role:'user',content:prompt,timestamp:sent+1},
   {role:'assistant',content:'',tool_calls:calls,timestamp:sent+3},
   ...calls.map((each,n)=>({role:'tool',tool_call_id:each.id,tool_name:each.function.name,content:failed(n)?JSON.stringify({success:false,error:missing}):'{"results":[]}',timestamp:sent+10+n})),
   {role:'assistant',content:reply,timestamp:sent+60},
   {role:'user',content:'Fine, thank you',timestamp:sent+90},
   {role:'assistant',content:reply,timestamp:sent+95}]});
  await page.setViewportSize({width,height:900});
  await signIn(page,'omar@example.com','/c/pq-learning/home');
  await page.goto(`/c/pq-learning/conversations/${conversation}`);
  const toggle=page.locator('.steps__toggle').first();
  await expect(toggle).toBeVisible();
  await toggle.click();
  const rows=page.locator('.steps__list').first().locator('.step');
  await expect(rows).toHaveCount(19);

  // Each failed step says so in full, cut by nothing, and no other says a state (#5660).
  const edge=(await page.locator('.transcript__col').boundingBox())!;
  const states=await page.locator('.steps__list').first().locator('.step__state').evaluateAll((elements,edge)=>elements.map(element=>{
   const box=element.getBoundingClientRect();
   return {text:element.textContent?.trim(),clipped:element.scrollWidth>element.clientWidth||box.right>edge.right+0.5||box.left<edge.left-0.5};
  }),{left:edge.x,right:edge.x+edge.width});
  expect(states.map(state=>state.text)).toEqual(calls.flatMap((_,n)=>failed(n)?[words.stepFailed]:[]));
  expect(states.filter(state=>state.clipped),'a status clipped').toEqual([]);
  // The ellipsis is paint alone, so the words are measured against the box they have.
  const cut=await page.locator('.steps__list').first().locator('.step__said').evaluateAll(elements=>elements.filter(element=>{
   const words=document.createRange(); words.selectNodeContents(element);
   return words.getBoundingClientRect().width>element.getBoundingClientRect().width+0.01;
  }).map(element=>element.textContent));
  expect(cut,'what a step did, cut').toEqual([]);

  // The card keeps to the Conversation's column, and an error, once its step is opened, wraps inside it, whole.
  const column=(await page.locator('.transcript__col').boundingBox())!;
  const list=(await page.locator('.steps__list').first().boundingBox())!;
  expect(list.x,'the list starts inside the column').toBeGreaterThanOrEqual(column.x-0.5);
  expect(list.x+list.width,'the list ends inside the column').toBeLessThanOrEqual(column.x+column.width+0.5);
  for(const row of await page.locator('.steps__list').first().locator('.step--failed .step__open').all()) await row.click();
  await expect(page.locator('.steps__list').first().locator('.sdet__sum--fail')).toHaveCount(4,{timeout:20000});
  const errors=await page.locator('.steps__list').first().locator('.sdet__sum--fail span').evaluateAll(elements=>elements.map(element=>{
   const box=element.getBoundingClientRect(); const style=getComputedStyle(element);
   return {text:element.textContent,left:box.left,right:box.right,clipped:element.scrollWidth>element.clientWidth,nowrap:style.whiteSpace==='nowrap'||style.textOverflow==='ellipsis'};
  }));
  expect(errors.length).toBe(4);
  for(const error of errors) {
   expect(error.text).toBe(missing);
   expect(error.clipped,'an error line cut').toBe(false);
   expect(error.nowrap,'an error line that cannot wrap').toBe(false);
   expect(error.left).toBeGreaterThanOrEqual(column.x-0.5);
   expect(error.right).toBeLessThanOrEqual(column.x+column.width+0.5);
  }

  for(const row of await page.locator('.steps__list').first().locator('.step--failed .step__open').all()) await row.click();

  // A failed Step opens beneath its name and its state, at every width from the widest page (#4474).
  await expect(rows.first()).toHaveClass(/step--failed/);
  await opensBeneath(page,rows.first(),width===1920?undefined:[[width,900]]);
  await page.setViewportSize({width,height:900});

  // Nothing in the turn, nor the page, scrolls sideways.
  const sideways=await page.evaluate(()=>{
   const view=document.querySelector<HTMLElement>('.transcript')!;
   const wide=[...view.querySelectorAll<HTMLElement>('.turn *')].filter(element=>element.getBoundingClientRect().right>view.getBoundingClientRect().right+0.5||element.getBoundingClientRect().left<view.getBoundingClientRect().left-0.5).length;
   return {view:view.scrollWidth-view.clientWidth,page:document.documentElement.scrollWidth-document.documentElement.clientWidth,wide};
  });
  expect(sideways).toEqual({view:0,page:0,wide:0});

  // The pinned question covers no message: with it hidden, the place it takes holds nothing drawn. The head (`.chat__top`)
  // is drawn over the question, so the question covers none of it: it is hidden too, as its Agent's glow reaches a pixel
  // or two below the head pill since the head is 44px (#3701, #3720).
  await pinned(page);
  const chipBox=(await page.locator('.kept').boundingBox())!;
  await page.addStyleTag({content:'.kept, .chat__top { visibility: hidden !important; }'});
  expect(await drawn(page,chipBox),'a message drawn under the pinned question').toBe(0);
 });
}
