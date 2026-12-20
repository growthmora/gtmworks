import { test, expect, freshSeed, laneRunAsync as query, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #1507 (spec #1460, A20 and B93; the design Omar approved in #1472, design-reference-conversation/
// 9-projects-floating-box.html): the box of a private Conversation floats over the thread from the grip at its top, is
// dragged or moved with the arrow keys, and docks again by Esc, Dock or a drop on the dashed place it left; where it was
// left is kept for that person in their browser and is where it floats when the page opens again; at phone width it
// stays docked with no grip. The Conversation's menu copies its Engine
// session's stored id, and says so when no Turn has made one yet. Every wait is for something drawn, never a fixed time.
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
 await query(`update public.people set language='en' where id='${omar}'`);
 await query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Ads',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake.close(); });

const fresh=async(session:string|null=null)=>{
 const conversation=randomUUID();
 await query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agent}','Ads',${session?`'${session}'`:'null'})`);
 return conversation;
};
const box=(page:Page)=>page.getByLabel('Message',{exact:true});
const area=(page:Page)=>page.locator('.composer-area');
const composer=(page:Page)=>page.locator('.composer');
const kept=(page:Page)=>page.evaluate(person=>localStorage.getItem(`gw-box-place:${person}`),omar);
// Where the box sits inside the Conversation, as its kept place counts it (inline start and top, in an English page).
const inChat=async(page:Page)=>{ const chat=(await page.locator('.chat').boundingBox())!, at=(await composer(page).boundingBox())!; return {x:Math.round(at.x-chat.x),y:Math.round(at.y-chat.y)}; };
const dragBy=async(page:Page,name:string,dx:number,dy:number)=>{
 const at=(await page.getByRole('button',{name}).boundingBox())!;
 await page.mouse.move(at.x+at.width/2,at.y+at.height/2);
 await page.mouse.down();
 await page.mouse.move(at.x+at.width/2+dx,at.y+at.height/2+dy,{steps:10});
};
// The box rises when it starts to float and when a drag lets it go (#2381): read its place only once that animation has
// ended, or its fraction of a pixel rounds the drawn place a pixel off the kept place the keys move from.
const settled=async(page:Page)=>{ await composer(page).evaluate(node=>Promise.all(node.getAnimations().map(animation=>animation.finished))); };

test('pressed, the box floats over the thread; its grip moves it by hand and by the keys; it floats there again after a reload; Esc docks it',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1440,height:900});
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await expect(area(page)).toHaveAttribute('data-box','docked');
 await box(page).fill('Kept while it floats');
 await composer(page).hover();
 await page.getByRole('button',{name:'Float the box'}).click();
 await expect(area(page)).toHaveAttribute('data-box','floating');
 await expect(page.getByText('Floating over the thread')).toBeVisible();
 await settled(page);
 const grip=page.getByRole('button',{name:'Move the box'});
 await expect(grip).toBeFocused();
 // At the Conversation's end side, 32 clear of it at the floating box's own width, 480.
 const room=(await page.locator('.chat').boundingBox())!;
 await expect.poll(async()=>(await inChat(page)).x).toBe(Math.round(room.width-480-32));
 await expect(box(page)).toHaveValue('Kept while it floats');
 await expect(page.getByRole('status').filter({hasText:'The box floats over the thread.'})).toBeAttached();
 // Its grip drags it, by 100 to the start and 150 up.
 const from=await inChat(page);
 await dragBy(page,'Move the box',-100,-150);
 await expect(page.getByText('Moving',{exact:true})).toBeVisible();
 await page.mouse.up();
 await expect(area(page)).toHaveAttribute('data-box','floating');
 await settled(page);
 // Within a pixel: the hand's place is fractional, and a place is kept in whole pixels.
 await expect.poll(async()=>{ const now=await inChat(page); return Math.abs(now.x-(from.x-100))<=1&&Math.abs(now.y-(from.y-150))<=1; }).toBe(true);
 await expect(grip).toBeFocused();
 // The arrow keys move it too: 16 pixels, 64 with Shift.
 const dragged=await inChat(page);
 await grip.press('ArrowRight');
 await grip.press('Shift+ArrowDown');
 await expect.poll(()=>inChat(page)).toEqual({x:dragged.x+16,y:dragged.y+64});
 const placed=await inChat(page);
 await expect.poll(async()=>JSON.parse((await kept(page))??'null')).toEqual(placed);
 // Opened again, it floats where it was left.
 await page.reload();
 await expect(area(page)).toHaveAttribute('data-box','floating',{timeout:20000});
 await settled(page);
 await expect.poll(()=>inChat(page)).toEqual(placed);
 // Esc in the box docks it, and the grip has the focus to float it again.
 await box(page).press('Escape');
 await expect(area(page)).toHaveAttribute('data-box','docked');
 await expect(page.getByRole('button',{name:'Float the box'})).toBeFocused();
 expect(await kept(page)).toBeNull();
 await page.reload();
 await expect(box(page)).toBeVisible({timeout:20000});
 await expect(area(page)).toHaveAttribute('data-box','docked');
});

// A runner can draw the box a fraction of a pixel off its whole-pixel place (#3832, Full suite after merge at 7eeeeec): a key
// moves it from the place it is kept at, so the arrows still move it 16 pixels, 64 with Shift.
test('an arrow key moves the floating box 16 pixels, 64 with Shift, though its drawn box sits a fraction of a pixel off its place',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${await fresh()}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await composer(page).hover();
 await page.getByRole('button',{name:'Float the box'}).click();
 await expect(area(page)).toHaveAttribute('data-box','floating');
 const grip=page.getByRole('button',{name:'Move the box'});
 await expect(grip).toBeFocused();
 await grip.press('ArrowUp');
 await expect.poll(async()=>JSON.parse((await kept(page))??'null')).not.toBeNull();
 const from=JSON.parse((await kept(page))!) as {x:number,y:number};
 await page.addStyleTag({content:'.composer-area[data-box="floating"] .composer { translate: 0.6px 0.6px; }'});
 await grip.press('ArrowRight');
 await grip.press('Shift+ArrowDown');
 await expect.poll(async()=>JSON.parse((await kept(page))??'null')).toEqual({x:from.x+16,y:from.y+64});
});

test('dragged from its dock, the place it left is a dashed target: dropped away it floats, dropped back it docks, as Dock does',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1440,height:900});
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await composer(page).hover();
 await dragBy(page,'Float the box',-150,-300);
 await expect(area(page)).toHaveAttribute('data-box','dragging');
 await expect(page.getByText('Drop here to dock')).toBeVisible();
 await page.mouse.up();
 await expect(area(page)).toHaveAttribute('data-box','floating');
 await expect(page.getByText('Drop here to dock')).toHaveCount(0);
 // Dragged back near the dashed place, it says so, and letting go docks it.
 const at=(await page.getByRole('button',{name:'Move the box'}).boundingBox())!;
 await page.mouse.move(at.x+at.width/2,at.y+at.height/2);
 await page.mouse.down();
 await page.mouse.move(at.x+at.width/2+20,at.y+at.height/2+20,{steps:4});
 const dashed=(await page.locator('.dock-target').boundingBox())!;
 await page.mouse.move(dashed.x+dashed.width/2,dashed.y+dashed.height/2,{steps:10});
 await expect(page.locator('.dock-target')).toHaveText('Release to dock');
 await page.mouse.up();
 await expect(area(page)).toHaveAttribute('data-box','docked');
 expect(await kept(page)).toBeNull();
 // Dock in the bar does the same in one press.
 await composer(page).hover();
 await page.getByRole('button',{name:'Float the box'}).click();
 await page.getByRole('button',{name:'Dock',exact:true}).click();
 await expect(area(page)).toHaveAttribute('data-box','docked');
 // Esc in the middle of a drag docks it and ends the drag: letting go after does not float it again.
 await composer(page).hover();
 await page.getByRole('button',{name:'Float the box'}).click();
 await dragBy(page,'Move the box',-80,-80);
 await expect(area(page)).toHaveAttribute('data-box','dragging');
 await page.keyboard.press('Escape');
 await expect(area(page)).toHaveAttribute('data-box','docked');
 await page.mouse.move(400,300,{steps:4});
 await page.mouse.up();
 await expect(area(page)).toHaveAttribute('data-box','docked');
 await expect(page.locator('html')).not.toHaveClass(/is-grabbing/);
 expect(await kept(page)).toBeNull();
 // A drag the browser takes away (a touch turned scroll, a lost pointer) leaves it docked, as it was.
 await composer(page).hover();
 await dragBy(page,'Float the box',-150,-300);
 await expect(area(page)).toHaveAttribute('data-box','dragging');
 await page.evaluate(()=>document.dispatchEvent(new PointerEvent('pointercancel',{pointerId:1,bubbles:true})));
 await expect(area(page)).toHaveAttribute('data-box','docked');
 await page.mouse.up();
 expect(await kept(page)).toBeNull();
});

test('floating at the Conversation\'s foot, the box grown by a longer message stays inside it',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1440,height:900});
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await composer(page).hover();
 await page.getByRole('button',{name:'Float the box'}).click();
 const grip=page.getByRole('button',{name:'Move the box'});
 await expect(grip).toBeFocused();
 // Down to the foot: held 8 pixels clear of it.
 const foot=async()=>{ const chat=(await page.locator('.chat').boundingBox())!, at=(await composer(page).boundingBox())!; return Math.round(chat.y+chat.height-(at.y+at.height)); };
 for(let step=0;step<16;step++) await grip.press('Shift+ArrowDown');
 await expect.poll(foot).toBe(8);
 const before=(await composer(page).boundingBox())!.height;
 await box(page).fill('one\ntwo\nthree\nfour\nfive\nsix');
 await expect.poll(async()=>(await composer(page).boundingBox())!.height).toBeGreaterThan(before);
 await expect.poll(foot).toBeGreaterThanOrEqual(8);
});

test('floating at the Conversation\'s top, the box opens its menu below itself, inside the Conversation',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1440,height:900});
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await composer(page).hover();
 await page.getByRole('button',{name:'Float the box'}).click();
 const grip=page.getByRole('button',{name:'Move the box'});
 await expect(grip).toBeFocused();
 for(let step=0;step<16;step++) await grip.press('Shift+ArrowUp');
 await expect.poll(async()=>(await inChat(page)).y).toBe(8);
 await composer(page).locator('.composer__btn[aria-haspopup="menu"]').click();
 const menu=composer(page).getByRole('menu');
 await expect(menu).toBeVisible();
 const chat=(await page.locator('.chat').boundingBox())!, at=(await composer(page).boundingBox())!;
 await expect.poll(async()=>(await menu.boundingBox())!.y).toBeGreaterThan(at.y+at.height);
 const drawn=(await menu.boundingBox())!;
 expect(drawn.y+drawn.height).toBeLessThanOrEqual(chat.y+chat.height);
});

test('floating in a Conversation with no room beside the box, its menu still shows its entries',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1440,height:900});
 const conversation=await fresh();
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await composer(page).hover();
 await page.getByRole('button',{name:'Float the box'}).click();
 await expect(page.getByRole('button',{name:'Move the box'})).toBeFocused();
 // A window hardly taller than the box: no room above it or below it.
 await page.setViewportSize({width:1440,height:104});
 await expect.poll(()=>composer(page).evaluate(node=>node.style.getPropertyValue('--room'))).toBe('0px');
 await composer(page).locator('.composer__btn[aria-haspopup="menu"]').click();
 const menu=composer(page).getByRole('menu');
 await expect(menu).toBeVisible();
 await expect.poll(async()=>(await menu.boundingBox())!.height).toBeGreaterThanOrEqual(100);
});

test('at phone width the box stays docked with no grip, a kept place waiting for a wider window',async({page})=>{
 test.setTimeout(120000);
 const conversation=await fresh();
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await page.evaluate(person=>localStorage.setItem(`gw-box-place:${person}`,JSON.stringify({x:120,y:200})),omar);
 await page.setViewportSize({width:390,height:844});
 await page.reload();
 await expect(box(page)).toBeVisible({timeout:20000});
 await expect(area(page)).toHaveAttribute('data-box','docked');
 await expect(page.getByRole('button',{name:'Float the box'})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Move the box'})).toHaveCount(0);
 // Wider again, it floats where it was kept.
 await page.setViewportSize({width:1440,height:900});
 await expect(area(page)).toHaveAttribute('data-box','floating');
 await expect.poll(()=>inChat(page)).toEqual({x:120,y:200});
});

test('"Copy session ID" copies the Conversation\'s Engine session id, and says when there is none yet',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1440,height:900});
 await page.context().grantPermissions(['clipboard-read','clipboard-write']);
 const session=`20261206_101500_${randomUUID().slice(0,6)}`;
 const conversation=await fresh(session);
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await page.getByRole('button',{name:'More: this conversation'}).click();
 await page.getByRole('menuitem',{name:'Copy session ID'}).click();
 await expect(page.getByText('Session ID copied')).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe(session);
 // A Conversation no Turn has made a session for yet says so, and copies nothing.
 const none=await fresh();
 await page.goto(`/c/rs-learning/conversations/${none}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await page.getByRole('button',{name:'More: this conversation'}).click();
 await page.getByRole('menuitem',{name:'Copy session ID'}).click();
 await expect(page.getByText('This conversation has no session yet: it starts with your first message.')).toBeVisible();
 expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(session);
 // Once a Turn has made it, the same page copies it, read again at the press.
 const made=`20261206_101600_${randomUUID().slice(0,6)}`;
 await query(`update public.conversations set hermes_session_id='${made}' where id='${none}'`);
 await page.getByRole('button',{name:'More: this conversation'}).click();
 await page.getByRole('menuitem',{name:'Copy session ID'}).click();
 await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe(made);
 // A session the Engine would not resume is replaced by a new one: the same page copies the new one.
 const replaced=`20261206_101700_${randomUUID().slice(0,6)}`;
 await query(`update public.conversations set hermes_session_id='${replaced}' where id='${none}'`);
 await page.getByRole('button',{name:'More: this conversation'}).click();
 await page.getByRole('menuitem',{name:'Copy session ID'}).click();
 await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe(replaced);
});
