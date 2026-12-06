import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #1507 (spec #1460, A20 and B93): the box of a private Conversation floats out of its dock, is dragged or moved with the
// arrow keys, and docks again; where it was left is kept for that person in their browser and is where it floats when
// the page opens again; at phone width it stays docked with neither control. The Conversation's menu copies its Engine
// session's stored id, and says so when no Turn has made one yet. Every wait is for something drawn, never a fixed time.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const agent=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 query(`update public.people set language='en' where id='${omar}'`);
 query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Ads','Ads',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake.close(); });

const fresh=(session:string|null=null)=>{
 const conversation=randomUUID();
 query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agent}','Ads',${session?`'${session}'`:'null'})`);
 return conversation;
};
const box=(page:Page)=>page.getByLabel('Message',{exact:true});
const area=(page:Page)=>page.locator('.composer-area');
const kept=(page:Page)=>page.evaluate(person=>localStorage.getItem(`gw-box-place:${person}`),omar);

test('the box floats, is dragged and moved with the keys, keeps its place over a reload, and docks again',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1440,height:900});
 const conversation=fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await expect(area(page)).toHaveAttribute('data-box','docked');
 await box(page).fill('Kept while it floats');
 await page.getByRole('button',{name:'Float the message box'}).click();
 await expect(area(page)).toHaveAttribute('data-box','floating');
 const grip=page.getByRole('button',{name:'Move the message box'});
 await expect(grip).toBeFocused();
 // What was typed stays in the box as it leaves the dock.
 await expect(box(page)).toHaveValue('Kept while it floats');
 // Dragged by its grip, by 200 to the start and 150 up.
 const from=(await area(page).boundingBox())!;
 const at=(await grip.boundingBox())!;
 await page.mouse.move(at.x+at.width/2,at.y+at.height/2);
 await page.mouse.down();
 await page.mouse.move(at.x+at.width/2-200,at.y+at.height/2-150,{steps:8});
 await page.mouse.up();
 await expect.poll(async()=>{ const now=(await area(page).boundingBox())!; return [Math.round(from.x-now.x),Math.round(from.y-now.y)]; }).toEqual([200,150]);
 // The arrow keys move it too: 16 pixels, 64 with Shift.
 const dragged=(await area(page).boundingBox())!;
 await grip.press('ArrowRight');
 await grip.press('Shift+ArrowDown');
 await expect.poll(async()=>{ const now=(await area(page).boundingBox())!; return [Math.round(now.x-dragged.x),Math.round(now.y-dragged.y)]; }).toEqual([16,64]);
 const placed=(await area(page).boundingBox())!;
 expect(JSON.parse((await kept(page))!)).toEqual({x:Math.round(placed.x),y:Math.round(placed.y)});
 // Opened again, it floats where it was left.
 await page.reload();
 await expect(area(page)).toHaveAttribute('data-box','floating',{timeout:20000});
 await expect.poll(async()=>{ const now=(await area(page).boundingBox())!; return [Math.round(now.x),Math.round(now.y)]; }).toEqual([Math.round(placed.x),Math.round(placed.y)]);
 // Docked again, it is back under the messages and stays so over a reload.
 await page.getByRole('button',{name:'Dock the message box'}).click();
 await expect(area(page)).toHaveAttribute('data-box','docked');
 await expect(page.getByRole('button',{name:'Float the message box'})).toBeFocused();
 expect(await kept(page)).toBeNull();
 await page.reload();
 await expect(box(page)).toBeVisible({timeout:20000});
 await expect(area(page)).toHaveAttribute('data-box','docked');
});

test('at phone width the box stays docked with neither control, a kept place waiting for a wider window',async({page})=>{
 test.setTimeout(120000);
 const conversation=fresh();
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await page.evaluate(person=>localStorage.setItem(`gw-box-place:${person}`,JSON.stringify({x:120,y:200})),omar);
 await page.setViewportSize({width:390,height:844});
 await page.reload();
 await expect(box(page)).toBeVisible({timeout:20000});
 await expect(area(page)).toHaveAttribute('data-box','docked');
 await expect(page.getByRole('button',{name:'Float the message box'})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Move the message box'})).toHaveCount(0);
 // Wider again, it floats where it was kept.
 await page.setViewportSize({width:1440,height:900});
 await expect(area(page)).toHaveAttribute('data-box','floating');
 await expect.poll(async()=>{ const now=(await area(page).boundingBox())!; return [Math.round(now.x),Math.round(now.y)]; }).toEqual([120,200]);
});

test('"Copy session ID" copies the Conversation\'s Engine session id, and says when there is none yet',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1440,height:900});
 await page.context().grantPermissions(['clipboard-read','clipboard-write']);
 const session=`20261206_101500_${randomUUID().slice(0,6)}`;
 const conversation=fresh(session);
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await page.getByRole('button',{name:'More: this conversation'}).click();
 await page.getByRole('menuitem',{name:'Copy session ID'}).click();
 await expect(page.getByText('Session ID copied')).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe(session);
 // A Conversation no Turn has made a session for yet says so, and copies nothing.
 const none=fresh();
 await page.goto(`/c/rs-learning/conversations/${none}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await page.getByRole('button',{name:'More: this conversation'}).click();
 await page.getByRole('menuitem',{name:'Copy session ID'}).click();
 await expect(page.getByText('This conversation has no session yet: it starts with your first message.')).toBeVisible();
 expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(session);
 // Once a Turn has made it, the same page copies it, read again at the press.
 const made=`20261206_101600_${randomUUID().slice(0,6)}`;
 query(`update public.conversations set hermes_session_id='${made}' where id='${none}'`);
 await page.getByRole('button',{name:'More: this conversation'}).click();
 await page.getByRole('menuitem',{name:'Copy session ID'}).click();
 await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe(made);
});
