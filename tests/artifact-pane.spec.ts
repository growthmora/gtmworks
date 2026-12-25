import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #4562: what an Agent made opens large, beside the chat on a computer and over the whole screen on a phone, in a private
// Conversation and in a Team chat: a page it wrote in its reply with every version, a file it handed over read again when it
// changes it, copied and saved from there. The frame a page runs in is as closed as before (tests/components/reply-cards.test.tsx
// proves what it cannot reach).
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const work=`/opt/data/work/${profile}`;
const lead=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;
const pageOf=(days:string)=>`<!doctype html><title>Week 2 plan</title><h1>${days}</h1>`;
const put=(name:string,body:string,type:string)=>{ fake.settings.fileBytes.set(`${work}/${name}`,{body:Buffer.from(body),type}); return {name,size:Buffer.byteLength(body)}; };
const landing=(words:string)=>fake.settings.files.set(work,[put('landing.html',`<!doctype html><h1>${words}</h1>`,'text/html'),put('sales.csv',`Region,Leads\n${Array.from({length:12},(_,n)=>`City ${n+1},${n}`).join('\n')}\n`,'text/csv')]);
// What the model answers, by the person's words.
const answers:Record<string,()=>string>={
 'Plan the week':()=>`Here it is.\n\`\`\`html title="plan.html"\n${pageOf('Monday')}\n\`\`\``,
 'Add Tuesday':()=>`Done.\n\`\`\`html title="plan.html"\n${pageOf('Monday and Tuesday')}\n\`\`\``,
 'Build the landing page':()=>`Ready.\nMEDIA:/work/${profile}/landing.html\nMEDIA:/work/${profile}/sales.csv`,
 'Change the headline':()=>`Changed.\nMEDIA:/work/${profile}/landing.html`,
};

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.livePace=5;
 fake.settings.reply=(input:string)=>{ const said=Object.keys(answers).find(words=>input.includes(words)); return said?answers[said]():'Got it.'; };
 landing('First headline');
 await laneRunAsync(`update public.people set language='en' where id='${omar}'`);
 await laneRunAsync(`do $$ begin
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

const send=async(page:Page,text:string)=>{ const box=page.getByLabel('Message',{exact:true}); await box.fill(text); await box.press('Enter'); };
const last=(page:Page)=>page.locator('.msg[data-author=agent]:not([data-live])').last();
// The page an Agent made, two frames deep.
const inside=(page:Page)=>page.locator('.made iframe.apage').contentFrame().locator('iframe').contentFrame();

for(const chat of ['private','team'] as const) test(`in a ${chat} chat a page opens beside the chat, follows its new version, and an HTML file opens the same way`,async({page})=>{
 test.setTimeout(150000);
 landing('First headline');
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com',chat==='team'?`/c/rs-learning/team/${lead}`:`/c/rs-learning/chat/${lead}`);
 await send(page,'Plan the week');
 await expect(last(page).locator('.bubble--agent')).toHaveText('Here it is.',{timeout:30000});
 const pane=page.getByRole('complementary',{name:'Week 2 plan'});
 const details=page.locator('#details');
 await expect(details).toBeVisible();
 await last(page).getByRole('button',{name:'Open',exact:true}).click();
 await expect(inside(page).getByRole('heading',{name:'Monday'})).toBeVisible();
 // Beside the chat, larger than it, in the details' place; the chat is still written in.
 await expect(details).toBeHidden();
 const box=(await pane.boundingBox())!; const beside=(await page.locator('.chat').boundingBox())!;
 expect(box.width).toBeGreaterThan(beside.width);
 expect(beside.x+beside.width).toBeLessThanOrEqual(box.x+1);
 await send(page,'Add Tuesday');
 // The newest version takes its place by itself, and the one before is a press away.
 await expect(inside(page).getByRole('heading',{name:'Monday and Tuesday'})).toBeVisible({timeout:30000});
 await expect(pane.getByRole('status')).toHaveText('Version 2 of 2');
 await pane.getByRole('button',{name:'Older version'}).click();
 await expect(inside(page).getByRole('heading',{name:'Monday',exact:true})).toBeVisible();
 await expect(pane.getByRole('status')).toHaveText('Version 1 of 2');
 const saved=page.waitForEvent('download');
 await pane.getByRole('button',{name:'Download'}).click();
 const file=await saved; expect(file.suggestedFilename()).toBe('plan.html');
 expect(await readFile(await file.path(),'utf8')).toBe(pageOf('Monday'));
 await pane.getByRole('button',{name:'What it is written in'}).click();
 await expect(pane.locator('pre')).toContainText('<h1>Monday</h1>');
 // The details' own button brings them back in its place.
 await page.getByRole('button',{name:'Show details'}).click();
 await expect(pane).toHaveCount(0); await expect(details).toBeVisible();

 // An HTML file handed over opens the same way, and shows what the Agent changed in it.
 await send(page,'Build the landing page');
 await expect(last(page).locator('.bubble--agent')).toHaveText('Ready.',{timeout:30000});
 await last(page).getByRole('region',{name:'Preview of landing.html'}).getByRole('button',{name:'Open',exact:true}).click();
 const made=page.getByRole('complementary',{name:'landing.html'});
 await expect(inside(page).getByRole('heading',{name:'First headline'})).toBeVisible();
 landing('Second headline');
 await send(page,'Change the headline');
 await expect(inside(page).getByRole('heading',{name:'Second headline'})).toBeVisible({timeout:30000});
 await expect(made.getByRole('link',{name:'Download'})).toHaveAttribute('download','landing.html');
 await made.press('Escape');
 await expect(made).toHaveCount(0);
 // A sheet is read as a table, whole.
 await page.getByRole('button',{name:'View sales.csv'}).click();
 await expect(page.getByRole('complementary',{name:'sales.csv'}).getByRole('row')).toHaveCount(13);
});

test('on a phone what an Agent made fills the screen, and closing it gives the chat back where it was',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:390,height:844});
 await signIn(page,'omar@example.com',`/c/rs-learning/team/${lead}`);
 const open=page.getByRole('region',{name:'Artifact: Week 2 plan'}).last().getByRole('button',{name:'Open',exact:true});
 await open.click({timeout:30000});
 const pane=page.getByRole('dialog',{name:'Week 2 plan'});
 await expect(inside(page).getByRole('heading',{name:'Monday and Tuesday'})).toBeVisible();
 expect(await pane.boundingBox()).toEqual({x:0,y:0,width:390,height:844}); await expect(pane).toHaveCSS('position','fixed');
 // Every control takes a finger, and nothing is wider than the screen.
 for(const button of await pane.locator('header .circle-btn').all()) { const size=(await button.boundingBox())!; expect(Math.min(size.width,size.height)).toBeGreaterThanOrEqual(44); expect(size.x+size.width).toBeLessThanOrEqual(390); }
 await page.keyboard.press('Escape');
 await expect(pane).toHaveCount(0);
 await expect(open).toBeFocused();
});

// #5124: the button went down in the reply being written and came up in the stored one, and the press was lost.
for(const chat of ['private','team'] as const) test(`in a ${chat} chat a press held on a card's Open while its reply is stored still opens it`,async({page})=>{
 test.setTimeout(90000);
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com',chat==='team'?`/c/rs-learning/team/${lead}`:`/c/rs-learning/chat/${lead}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible();
 // The reply stays the one being written until the button is down: a private Turn is held before its end. A Team chat's is
 // held at its first word until the page follows it, and then the page waits on its read of the session.
 let store=()=>{ for(const [id,each] of fake.settings.chat.live) if(each.running) fake.settings.chat.release(id); };
 fake.settings.writingHold=chat==='team';
 await send(page,chat==='team'?'Plan the week':'Plan the week\nHOLD WRITTEN');
 const live=page.locator('.msg[data-live]');
 const open=live.getByRole('button',{name:'Open',exact:true});
 await expect(live).toContainText('Here',{timeout:30000});
 if(chat==='team') {
  const stored=new Promise<void>(resolve=>{ store=resolve; });
  await page.route(url=>url.pathname==='/api/team-chat',async route=>{ await stored; await route.continue(); });
  fake.settings.writingHold=false; fake.settings.releaseWriting(fake.settings.runs.at(-1)!.id);
 }
 await expect(open).toBeVisible();
 // On the edge the button slides away from as the reply is stored.
 await open.hover({position:{x:30,y:4}});
 await page.mouse.down();
 store();
 await expect(live).toHaveCount(0,{timeout:20000});
 await expect(last(page).locator('.bubble--agent')).toHaveText('Here it is.');
 await page.mouse.up();
 await expect(page.getByRole('complementary',{name:'Week 2 plan'})).toBeVisible();
});
