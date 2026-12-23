import { test, expect, freshSeed } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { giveFile } from './composer-files';

// #756: a message sent in an open Conversation is on screen within 200 ms of the press, while the Engine is slow to take
// it (its send answered only once the message is drawn). The time is measured in the `alone` project, with no other browser, stack or
// worker beside it (#1945): on a browser shard four lanes share the runner's four CPUs, and the same press was drawn in
// 204-274 ms there seven times (#1438), as the navigation budgets were before #69 measured them alone. What the page
// draws meanwhile (its own `sending` copy, "Thinking…", the message once after the reply) is message-sending.spec.ts's.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 query(`update public.people set language='en' where id='${omar}'`);
 query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ if(fake) fake.settings.chat.beforeSubmit=null; await fake?.close(); });

test('a message sent while the Engine is slow to take it is drawn within 200 ms of the press',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${lead}`);
 const first=`Hello ${Date.now()}`;
 await page.getByLabel('Message',{exact:true}).fill(first);
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/);
 await expect(page.locator('.turn--agent').filter({hasText:`Reply to: ${first}`})).toBeVisible({timeout:30000});

 let answerSend=()=>{};
 fake.settings.chat.beforeSubmit=new Promise<void>(resolve=>{ answerSend=resolve; });
 const text=`Plan the December campaign ${Date.now()}`;
 await page.getByLabel('Message',{exact:true}).fill(text);
 // The time from the press to the message in the transcript, measured in the page itself.
 await page.evaluate(said=>{
  const marks=window as unknown as {pressed?:number,drawn?:number};
  document.querySelector('.composer__send')!.addEventListener('click',()=>{ marks.pressed=performance.now(); },{capture:true,once:true});
  const seen=new MutationObserver(()=>{ const bubble=[...document.querySelectorAll('.turn--user .bubble--user')].find(each=>each.textContent===said); if(bubble) { marks.drawn=performance.now(); seen.disconnect(); } });
  seen.observe(document.querySelector('.turns')!,{subtree:true,childList:true,characterData:true});
 },text);
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page.locator('.turn--user').filter({hasText:text})).toBeVisible();
 const {pressed:at,drawn}=await page.evaluate(()=>{ const marks=window as unknown as {pressed:number,drawn:number}; return {pressed:marks.pressed,drawn:marks.drawn}; });
 expect(drawn-at,'drawn within 200 ms of the press').toBeLessThan(200);
 answerSend();
 await expect(page.locator('.turn--agent').filter({hasText:`Reply to: ${text}`})).toBeVisible({timeout:30000});
});

// #4534: an image a Member sends in a Team chat is on their own screen within 300 ms of the press of Send, before the server
// has answered. That it stays, and that a second Member sees it, is team-chat.spec.ts's.
for(const [screen,size] of [['a phone',{width:390,height:844}],['a desktop',{width:1440,height:900}]] as const)
test(`on ${screen}, an image sent in a Team chat is drawn within 300 ms of the press`,async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize(size);
 const shot=Buffer.from(await page.evaluate(()=>{ const canvas=Object.assign(document.createElement('canvas'),{width:640,height:400}); const paint=canvas.getContext('2d')!; paint.fillStyle='#2a8c6a'; paint.fillRect(0,0,640,400); return canvas.toDataURL('image/png').split(',')[1]; }),'base64');
 await signIn(page,'omar@example.com',`/c/rs-learning/team/${lead}`);
 const words=`Our new shop front, from ${screen}`;
 await giveFile(page.locator('.composer'),'pick',{name:'shop front.png',type:'image/png',body:shot});
 await page.getByLabel('Message',{exact:true}).fill(words);
 let letGo=()=>{}; const held=new Promise<void>(resolve=>{ letGo=resolve; });
 await page.route('**/api/team-chat',async route=>{ if(route.request().method()==='POST') await held; await route.continue(); });
 // From the press to the first frame that has the image, by the page's own clock.
 await page.evaluate(said=>{
  const marks=window as unknown as {drawnAfter?:number};
  document.querySelector('.composer__send')!.addEventListener('click',()=>{ const pressed=performance.now(); const look=()=>{
   const turn=[...document.querySelectorAll('.msg[data-author=person]')].findLast(each=>each.textContent?.includes(said)); const image=turn?.querySelector<HTMLImageElement>('.file-thumb img');
   if(image?.complete&&image.naturalWidth) marks.drawnAfter=performance.now()-pressed; else requestAnimationFrame(look); }; look(); },{capture:true,once:true});
 },words);
 await page.locator('.composer__send').click();
 const drawnAfter=()=>page.evaluate(()=>(window as unknown as {drawnAfter?:number}).drawnAfter);
 await expect.poll(drawnAfter).toBeDefined();
 expect(await drawnAfter(),'milliseconds from the press').toBeLessThan(300);
 letGo();
 await expect(page.locator('.msg[data-author=person]').filter({hasText:words}).locator('a.file-thumb')).toHaveAttribute('href',/\/files\/team\//,{timeout:20000});
});
