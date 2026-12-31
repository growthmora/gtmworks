import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import type { WebSocketRoute } from '@playwright/test';
import WebSocket from 'ws';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { holdsPage } from './held-page';
import { signIn } from './sign-in';
import { framesDrawn, pageRequests } from './page-quiet';
import { readsIn } from './reads-in';

// #712: the "Agent's screen" card in an Agent's details shows its real Screen, read through gtmworks from the fake
// Engine: Asleep with "Wake it", Waking up while the start is on its way, then Awake with its picture and "Watch", which
// opens the large view whose picture keeps refreshing; the close button, Escape and the backdrop close it and hand the
// keyboard back to the card. A refused start says why in one line and stays asleep. A Viewer watches but never wakes; a
// Member the Agent is hidden from finds nothing; a wake is one row of the Company log. No page and no answer names the
// Engine or its address, and every picture comes from gtmworks's own address.
const company='10000000-0000-0000-0000-000000000001';
const companyProfile=`co-${company.replaceAll('-','')}`;
const ads=randomUUID(); const adsProfile=`ag-${ads.replaceAll('-','')}`;
const seo=randomUUID(); const seoProfile=`ag-${seo.replaceAll('-','')}`;
const contributor='20000000-0000-0000-0000-000000000003', viewer='20000000-0000-0000-0000-000000000004';
let fake:Awaited<ReturnType<typeof fakeHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 for(const name of [adsProfile,seoProfile]) fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 // A start takes a moment on the Engine, as the desktop comes up.
 fake.settings.screenStartDelay=1200;
 await laneRunAsync(`do $$ begin
   insert into public.agent_profiles(agent_id,company_id) values ('${ads}','${company}'),('${seo}','${company}');
   insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${ads}','${company}','Ads',false,'${adsProfile}'),
    ('${seo}','${company}','Seo',false,'${seoProfile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${companyProfile}',true from public.companies where id='${company}'
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
   insert into public.member_agent_access(company_id,person_id,agent_id) values
    ('${company}','${contributor}','${ads}'),('${company}','${contributor}','${seo}'),('${company}','${viewer}','${ads}');
  end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

async function openScreen(page:Page,email:string,{id=ads,name='Ads'}={}) {
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,email,`/c/pq-learning/chat/${id}`);
 const details=page.getByRole('complementary',{name:`Details: ${name}`,exact:true});
 await expect(details).toBeVisible();
 const card=details.locator('section.dp-sec').filter({has:page.getByRole('heading',{name:/^Agent’s screen/})});
 return {details,card};
}
// What the foot says beside the picture to a Member who may take control, and to the one who has it.
const watchingOnly='Watching onlyTake control and Ads holds still while you use its mouse and keyboard. Closing the screen gives control back.';
const inControl='You have controlAds holds still until you’re done. What you do is done in your name. Paste works here. What you copy on the screen can’t be pasted on your computer: the screen never sends it out. F8 moves the keyboard to Done.';
// The picture the view draws: its address, and the grab it is (each grab names itself in its JPEG comment).
const shown=(page:Page,where:string)=>page.locator(`${where} img.scr__shot`).evaluate(async(image:HTMLImageElement)=>{
 const bytes=new Uint8Array(await (await fetch(image.src)).arrayBuffer());
 return {src:image.src,grab:new TextDecoder().decode(bytes.subarray(6,6+bytes[5]-2))};
});

test('the Owner wakes an Agent\'s Screen from its card, watches it refresh in the large view, and closes the view three ways',async({page})=>{
 const asked:string[]=[]; page.on('request',request=>asked.push(request.url()));
 const {card}=await openScreen(page,'omar@example.com');
 // Asleep: the state beside the heading, the asleep frame, and on pointing the one action and the reference's line.
 await expect(card.getByRole('heading')).toHaveText('Agent’s screenAsleep');
 await expect(card.locator('.scr__off')).toHaveText('Screen is asleep');
 const wake=card.getByRole('button',{name:'Wake it',exact:true});
 await wake.hover();
 await expect(card.locator('.scr-ov')).toHaveCSS('opacity','1');
 await expect(card.locator('.scr-ov__pill')).toHaveText('Wake it');
 await expect(card.locator('.scr-ov__line')).toHaveText('Wakes up by itself when it has work');

 // Wake it: Waking up while the Engine starts it, then Awake with the Engine's own picture, and the reference's toast.
 await wake.click();
 await expect(card.locator('.scr-st')).toHaveText('Waking up');
 await expect(card.locator('.scr__off--waking')).toContainText('Waking up…');
 await expect(card.locator('.scr-st')).toHaveText('Awake');
 await expect(page.locator('.toast')).toContainText('Ads’s screen is awake');
 await expect(card.locator('img.scr__shot')).toBeVisible();
 expect(fake.settings.screenCalls.filter(call=>call.method==='display.start').map(call=>call.params.profile)).toEqual([adsProfile]);
 // The wake is one row of the Company log, with the person and the Agent.
 const woke=await laneRowsAsync(`select actor_id,details->>'agent_name' as agent from public.company_log where agent_id='${ads}' and action='agent_screen_woken'`);
 expect(woke).toEqual([{actor_id:'20000000-0000-0000-0000-000000000001',agent:'Ads'}]);

 // The card's picture refreshes without a reload: a later grab replaces the first.
 const first=await shown(page,'.scr-card');
 await expect.poll(async()=>(await shown(page,'.scr-card')).grab,{timeout:5000}).not.toBe(first.grab);
 expect(first.src).toMatch(/^blob:/);
 // Watch opens the large view with the keyboard on its first action (here Take control, #713), and the live stream
 // replaces the refreshing picture there.
 const watch=card.getByRole('button',{name:'Watch',exact:true});
 await watch.click();
 const view=page.getByRole('dialog',{name:'Ads’s screen'});
 await expect(view).toBeVisible();
 await expect(view.getByRole('button',{name:'Take control'})).toBeFocused();
 await expect(view.locator('.vw-mode')).toHaveText(watchingOnly);
 await expect(view.locator('.scr__live:not(.is-waiting) canvas')).toBeVisible();
 await expect(view.locator('img.scr__shot')).toHaveCount(0);

 // The close button, Escape and a press on the backdrop each close it, and the keyboard goes back to the card.
 await view.getByRole('button',{name:'Close the screen'}).click();
 await expect(view).toBeHidden();
 await expect(watch).toBeFocused();
 await watch.press('Enter');
 await expect(view).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(view).toBeHidden();
 await expect(watch).toBeFocused();
 await expect(page.getByRole('complementary',{name:'Details: Ads',exact:true})).toBeVisible();
 await watch.press('Enter');
 await expect(view).toBeVisible();
 await page.mouse.click(8,8);
 await expect(view).toBeHidden();
 await expect(watch).toBeFocused();

 // Everything came from gtmworks: no request left for the Engine, and no page or answer names it or its address.
 const origin=new URL(page.url()).origin;
 expect(asked.filter(url=>url.includes('agent-screen')).every(url=>new URL(url).origin===origin&&readsIn(url).some(read=>read.pathname.startsWith('/api/agent-screen')))).toBe(true);
 expect(asked.some(url=>url.startsWith(fake.address)||url.startsWith(fake.managementAddress))).toBe(false);
 const html=await page.content();
 for(const leak of [fake.address,fake.managementAddress,new URL(fake.managementAddress).host,adsProfile]) expect(html).not.toContain(leak);
 const state=await page.request.get(`/api/agent-screen?company=${company}&agent=${ads}`);
 expect(await state.json()).toEqual({screen:{state:'awake',control:'agent',refusal:null}});
 const picture=await page.request.get(`/api/agent-screen/picture?company=${company}&agent=${ads}`);
 expect(picture.headers()['content-type']).toBe('image/jpeg');
 expect(picture.headers()['cache-control']).toBe('no-store');
});

test('a Screen that falls asleep while watched is woken from the view\'s asleep block',async({page})=>{
 const {card}=await openScreen(page,'omar@example.com');
 await card.getByRole('button',{name:'Watch',exact:true}).click();
 const view=page.getByRole('dialog',{name:'Ads’s screen'});
 await expect(view.locator('.scr__live:not(.is-waiting) canvas')).toBeVisible();
 // The Engine put it to sleep: the next picture says so, and the view shows the asleep block with the real idle time.
 fake.settings.screens.set(adsProfile,{running:false});
 await expect(view.locator('.vw-off p')).toHaveText('Sleeps after 30 idle minutes, and wakes up when Ads has work.');
 await view.getByRole('button',{name:'Wake it',exact:true}).click();
 await expect(view.locator('.scr__live:not(.is-waiting) canvas')).toBeVisible();
 await expect(view.getByRole('button',{name:'Close the screen'})).toBeFocused();
 await expect(card.locator('.scr-st')).toHaveText('Awake');
 await expect(page.locator('.toast')).toContainText('Ads’s screen is awake');
 expect((await laneRowsAsync(`select count(*)::int as n from public.company_log where agent_id='${ads}' and action='agent_screen_woken'`))[0].n).toBe(2);
});

test('a start that is refused says why in one line and the Screen stays asleep',async({page})=>{
 // Ads holds the Company's one display: Seo's start is refused at once, naming the Agent on it.
 const {card}=await openScreen(page,'reviewer@example.com',{id:seo,name:'Seo'});
 await expect(card.locator('.scr-st')).toHaveText('Asleep');
 await card.getByRole('button',{name:'Wake it',exact:true}).click();
 await expect(card.locator('.scr-err')).toHaveText('Ads is using the screen now. Try again once it sleeps.');
 await expect(card.locator('.scr-st')).toHaveText('Asleep');
 // Once Ads sleeps, a start the Engine itself refuses (the sandbox lacks what the desktop needs) says that.
 fake.settings.screens.set(adsProfile,{running:false});
 fake.settings.screens.set(seoProfile,{missing:['Xvnc']});
 await card.getByRole('button',{name:'Wake it',exact:true}).click();
 await expect(card.locator('.scr-err')).toHaveText('The work sandbox lacks what the screen needs. The install owner can update gtmworks.');
 await expect(card.locator('.scr-st')).toHaveText('Asleep');
 expect(fake.settings.screenCalls.filter(call=>call.method==='display.start'&&call.params.profile===seoProfile)).toEqual([]);
 expect((await laneRowsAsync(`select count(*)::int as n from public.company_log where agent_id='${seo}' and action='agent_screen_woken'`))[0].n).toBe(0);
});

test('a Viewer watches a Screen but cannot wake it, and the server refuses a Viewer\'s wake',async({page})=>{
 fake.settings.screens.set(adsProfile,{running:true});
 const {card}=await openScreen(page,'viewer@example.com');
 await expect(card.locator('.scr-st')).toHaveText('Awake');
 await card.getByRole('button',{name:'Watch',exact:true}).click();
 const view=page.getByRole('dialog',{name:'Ads’s screen'});
 await expect(view.locator('.vw-mode')).toHaveText('Watching onlyYour account is view-only.');
 await page.keyboard.press('Escape');
 fake.settings.screens.set(adsProfile,{running:false});
 await page.reload();
 await expect(card.locator('.scr-st')).toHaveText('Asleep');
 await expect(card.getByRole('button')).toHaveCount(0);
 await expect(card.locator('.scr-ov__pill')).toHaveCount(0);
 const wake=await page.request.post('/api/agent-screen',{data:{company,agent:ads}});
 expect(wake.status()).toBe(403);
 expect(fake.settings.screens.get(adsProfile)?.running).toBe(false);
});

test('the server answers the Screen per Role, and finds nothing of an Agent hidden from the caller',async({page})=>{
 // A Manager the Agent is hidden from: no state, no wake and no picture.
 await signIn(page,'manager@example.com','/c/pq-learning/home');
 for(const answer of [await page.request.get(`/api/agent-screen?company=${company}&agent=${ads}`),await page.request.post('/api/agent-screen',{data:{company,agent:ads}}),
  await page.request.get(`/api/agent-screen/picture?company=${company}&agent=${ads}`)]) {
  expect(answer.status()).toBe(404);
  expect(await answer.json()).toEqual({error:'agentScreenNotFound'});
 }
 expect(fake.settings.screens.get(adsProfile)?.running).toBe(false);
 // A Contributor who sees it wakes it; one already awake is woken again with nothing more logged.
 await page.context().clearCookies();
 await signIn(page,'reviewer@example.com','/c/pq-learning/home');
 const before=(await laneRowsAsync(`select count(*)::int as n from public.company_log where agent_id='${ads}' and action='agent_screen_woken'`))[0].n;
 const woken=await page.request.post('/api/agent-screen',{data:{company,agent:ads}});
 expect([woken.status(),await woken.json()]).toEqual([200,{screen:'awake'}]);
 const again=await page.request.post('/api/agent-screen',{data:{company,agent:ads}});
 expect([again.status(),await again.json()]).toEqual([200,{screen:'awake'}]);
 expect((await laneRowsAsync(`select count(*)::int as n from public.company_log where agent_id='${ads}' and action='agent_screen_woken'`))[0].n).toBe(Number(before)+1);
 // A person controls it: the state says so, and there is no picture.
 fake.settings.screens.set(adsProfile,{running:true,holder:'human'});
 expect(await (await page.request.get(`/api/agent-screen?company=${company}&agent=${ads}`)).json()).toEqual({screen:{state:'awake',control:'person',refusal:null}});
 const withheld=await page.request.get(`/api/agent-screen/picture?company=${company}&agent=${ads}`);
 expect([withheld.status(),await withheld.json()]).toEqual([409,{picture:'withheld'}]);
});

// #713: Take control for one session, then Done. The view's live stream comes through gtmworks's own /api/display/ws;
// a person in control works the Screen with their own mouse and keyboard, and every way the view ends gives it back.
// `stream` opens that socket as the signed-in person of a page, as the browser does, for what a page cannot do itself:
// lose its connection without a word, or send what the page never offers.
async function stream(page:Page,{agent=ads,origin}:{agent?:string,origin?:string}={}) {
 const app=new URL(page.url()).origin;
 const cookie=(await page.context().cookies(app)).map(({name,value})=>`${name}=${value}`).join('; ');
 const socket=new WebSocket(`${app.replace('http','ws')}/api/display/ws?company=${company}&agent=${agent}`,{headers:{cookie,...(origin?{origin}:{})}});
 const said:Record<string,unknown>[]=[];
 socket.on('message',(data,binary)=>{ if(!binary) said.push(JSON.parse(String(data))); });
 const closed=new Promise<number>(resolve=>socket.on('close',code=>resolve(code)));
 const refused=new Promise<number>(resolve=>socket.on('unexpected-response',(_request,response)=>resolve(response.statusCode??0)));
 socket.on('error',()=>{});
 return {socket,said,closed,refused,heard:(match:Record<string,unknown>)=>expect.poll(()=>said.some(message=>Object.entries(match).every(([key,value])=>message[key]===value)),{timeout:10000}).toBe(true)};
}
// The person's own clipboard and paste keys, as the browser gives them to the page.
async function paste(page:Page,words:string) {
 await page.context().grantPermissions(['clipboard-read','clipboard-write']);
 await page.evaluate(text=>navigator.clipboard.writeText(text),words);
 await page.keyboard.press('Control+v');
}
// The fake Engine's open sockets: each viewer of a Screen holds one, closed when gtmworks is done with that viewer.
const engineSockets=()=>fake.settings.chat.sockets.size;
const released=()=>fake.settings.screenCalls.filter(call=>call.method==='display.lease.release'&&call.params.profile===adsProfile).length;
const controlRows=async(action:string)=>(await laneRowsAsync(`select actor_id from public.company_log where agent_id='${ads}' and action='${action}' order by created_at,source_id`)).map(row=>row.actor_id);
// The server writes the row that control went back after the Engine took it, on its own time: a test that ends in control
// leaves its row to land while the next one runs. A test that counts rows from where it began waits until each time control was
// taken has its row that it went back (#4772).
const settledControl=async()=>{ let taken=0,given=0;
 await expect.poll(async()=>{ given=(await controlRows('agent_screen_given_back')).length; taken=(await controlRows('agent_screen_taken')).length; return taken-given; },{message:'control taken before this test went back'}).toBe(0);
 return {taken,given}; };
const owner='20000000-0000-0000-0000-000000000001';

test('a Member takes control of the Screen for this session, works it with their own mouse and keyboard, and every way out gives it back',async({page})=>{
 fake.settings.screens.set(adsProfile,{running:true}); fake.settings.screens.set(seoProfile,{});
 const {card}=await openScreen(page,'omar@example.com');
 await card.getByRole('button',{name:'Watch',exact:true}).click();
 const view=page.getByRole('dialog',{name:'Ads’s screen'});
 await expect(view.locator('.scr__live:not(.is-waiting) canvas')).toBeVisible();
 const take=view.getByRole('button',{name:'Take control'});
 await expect(take).toBeFocused();

 // Nothing typed while watching reaches the Screen.
 await view.locator('.scr__live canvas').click({position:{x:20,y:20}});
 await page.keyboard.press('a');
 // Nor is anything pasted while watching (#5401).
 await paste(page,'only watching');
 expect(fake.settings.screenInputs).toEqual([]);

 // One press takes control (#5401), and the Screen has the keyboard at once: what is typed next reaches it with no click.
 await take.click();
 await expect(view.locator('.vw-mode')).toHaveText(inControl);
 await expect(page.locator('.toast')).toContainText('You have control for this session only');
 expect(await holdsPage(page),'a page in control does not load itself (#5814)').toBe(true);
 await expect(view.locator('.scr.is-control')).toBeVisible();
 const done=view.getByRole('button',{name:'Done',exact:true});
 await expect(view.locator('.scr__live canvas')).toBeFocused();
 const typed=()=>fake.settings.screenInputs.filter(input=>input.kind==='key'&&input.down).map(input=>input.key);
 await page.keyboard.type('hi'); await page.keyboard.press('Enter'); await page.keyboard.press('Space');
 await expect.poll(typed).toEqual([0x68,0x69,0xff0d,0x20]);
 await expect(done).toBeVisible();
 await expect(card.locator('.scr-ov__line')).toHaveText('You have control');
 expect(fake.settings.screens.get(adsProfile)?.holder).toBe('human');
 // The person's own mouse and keyboard reach the Screen.
 await view.locator('.scr__live canvas').click({position:{x:30,y:30}});
 await page.keyboard.press('b');
 await expect.poll(()=>fake.settings.screenInputs.map(input=>input.kind)).toEqual(expect.arrayContaining(['pointer','key']));
 expect(fake.settings.screenInputs.every(input=>input.profile===adsProfile)).toBe(true);
 expect(await controlRows('agent_screen_taken')).toEqual([owner]);

 // Done gives it back: Watching only, the reference's toast, and the Engine's lease back with the Agent.
 await done.click();
 await expect(page.locator('.toast')).toContainText('Gave control back to Ads');
 await expect(view.locator('.vw-mode')).toHaveText(watchingOnly);
 await expect(take).toBeFocused();
 expect(fake.settings.screens.get(adsProfile)?.holder).toBe('agent');
 expect(released()).toBe(1);
 expect(await controlRows('agent_screen_given_back')).toEqual([owner]);

 // Closing the view in control gives it back, with the reference's toast.
 await take.click();
 await expect(done).toBeVisible();
 await view.getByRole('button',{name:'Close the screen'}).click();
 await expect(view).toBeHidden();
 await expect(page.locator('.toast').filter({hasText:'Control went back'})).toHaveText('Control went back to Ads when you closed the screen');
 await expect.poll(()=>fake.settings.screens.get(adsProfile)?.holder).toBe('agent');
 await expect.poll(released).toBe(2);

 // Leaving the page in control gives it back.
 await card.getByRole('button',{name:'Watch',exact:true}).click();
 await view.getByRole('button',{name:'Take control'}).click();
 await expect(done).toBeVisible();
 await page.goto('/c/pq-learning/home');
 await expect.poll(()=>fake.settings.screens.get(adsProfile)?.holder).toBe('agent');
 await expect.poll(released).toBe(3);

 // Losing the connection gives it back: a socket that ends with no closing word.
 const lost=await stream(page);
 await lost.heard({control:'agent'});
 lost.socket.send(JSON.stringify({take:true}));
 await lost.heard({control:'mine'});
 expect(fake.settings.screens.get(adsProfile)?.holder).toBe('human');
 lost.socket.terminate();
 await expect.poll(()=>fake.settings.screens.get(adsProfile)?.holder).toBe('agent');
 await expect.poll(released).toBe(4);
 await expect.poll(async()=>(await controlRows('agent_screen_given_back')).length).toBe(4);
 expect(await controlRows('agent_screen_taken')).toEqual([owner,owner,owner,owner]);
 // Nothing of it went to the Engine from the browser, and the stream is gtmworks's own.
 await expect.poll(()=>fake.settings.screenStreams).toBe(0);
});

// #5401: what a person in control does with their own keyboard, clipboard and mouse goes to the Screen or nowhere.
test('a person in control pastes from their computer onto the Screen, and Escape or a press outside the view leaves them in control',async({page})=>{
 fake.settings.screens.set(adsProfile,{running:true}); fake.settings.screens.set(seoProfile,{});
 const {card}=await openScreen(page,'omar@example.com');
 await card.getByRole('button',{name:'Watch',exact:true}).click();
 const view=page.getByRole('dialog',{name:'Ads’s screen'}); const canvas=view.locator('.scr__live:not(.is-waiting) canvas');
 await expect(canvas).toBeVisible();
 await view.getByRole('button',{name:'Take control'}).click();
 await expect(canvas).toBeFocused();
 const from=fake.settings.screenInputs.length;
 const arrived=()=>fake.settings.screenInputs.slice(from).filter(input=>input.kind!=='pointer').map(input=>input.kind==='clipboard'?input.text:`${input.down?'+':'-'}${input.key?.toString(16)}`);

 // The person's own words, accents included, as the Screen's clipboard, and then its paste keys.
 const words='Łódź: Pa$$ 1\nsecond line';
 await paste(page,words);
 await expect.poll(arrived).toEqual(expect.arrayContaining(['-ffe3']));
 await expect.poll(()=>arrived()[arrived().findIndex(each=>each===words)]).toBe(words);
 expect(arrived().filter(each=>each!=='+ffe3')).toEqual([words,'+76','-76','-ffe3']);
 expect(arrived().indexOf('+ffe3')).toBeLessThan(arrived().indexOf('+76'));
 // From the browser's own menu there is no key: the Screen still gets both.
 const menu=arrived().length;
 await canvas.evaluate(element=>{ const clipboardData=new DataTransfer(); clipboardData.setData('text/plain','from the menu'); element.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true})); });
 await expect.poll(()=>arrived().slice(menu)).toEqual(['from the menu','+ffe3','+76','-76','-ffe3']);
 // What cannot go says so and sends nothing.
 const refused=arrived().length;
 await canvas.evaluate(element=>{ const clipboardData=new DataTransfer(); clipboardData.setData('text/plain','ő'.repeat(130_000)); element.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true})); });
 await expect(page.locator('.toast')).toContainText('That’s too long to paste on the screen at once.');
 await canvas.evaluate(element=>element.dispatchEvent(new ClipboardEvent('paste',{clipboardData:new DataTransfer(),bubbles:true,cancelable:true})));
 await expect(page.locator('.toast').filter({hasText:'Only words can be pasted on the screen.'})).toBeVisible();
 expect(arrived().length).toBe(refused);

 // Escape is the Screen's, also from Done, which F8 reaches; a press outside the view does nothing.
 const done=view.getByRole('button',{name:'Done',exact:true});
 const escapes=()=>arrived().filter(each=>each==='+ff1b').length;
 await page.keyboard.press('Escape'); await expect.poll(escapes).toBe(1);
 await page.keyboard.press('F8'); await expect(done).toBeFocused();
 await page.keyboard.press('Escape'); await expect.poll(escapes).toBe(2);
 await expect(canvas).toBeFocused();
 await page.keyboard.press('F8'); await page.keyboard.press('F8'); await expect(canvas).toBeFocused();
 expect(arrived()).not.toContain('+ffc5');
 await page.mouse.click(4,4);
 await view.locator('.vw-mode').click();
 await expect(view).toBeVisible(); await expect(canvas).toBeFocused();
 expect(fake.settings.screens.get(adsProfile)?.holder).toBe('human');

 await done.click();
 await expect(view.locator('.vw-mode')).toHaveText(watchingOnly);
 // Nothing pasted is kept by gtmworks: not in the log of the Company, nor anywhere in its database's log rows.
 expect((await laneRowsAsync(`select count(*)::int as n from public.company_log where details::text like '%Pa$$%'`))[0].n).toBe(0);
 // Watching again, a press outside closes the view as before.
 await page.mouse.click(4,4);
 await expect(view).toBeHidden();
});

// #5401: the Screen takes the room between the view's head and foot, with no drawn browser bar over the real desktop.
test('the view fills the window: the Screen is at least 1300 wide at 1920 by 1006, and whole at 1280 by 720 and on a phone',async({page})=>{
 fake.settings.screens.set(adsProfile,{running:true}); fake.settings.screens.set(seoProfile,{});
 const {card}=await openScreen(page,'omar@example.com');
 await expect(card.locator('.scr__bar')).toBeVisible();
 await card.getByRole('button',{name:'Watch',exact:true}).click();
 const view=page.getByRole('dialog',{name:'Ads’s screen'}); const drawn=view.locator('.scr--lg');
 await expect(view.locator('.scr__live:not(.is-waiting) canvas')).toBeVisible();
 await expect(view.locator('.scr__bar')).toHaveCount(0);
 for(const control of [false,true]) {
  if(control) { await view.getByRole('button',{name:'Take control'}).click(); await expect(view.locator('.vw-mode b')).toHaveText('You have control'); }
  for(const [width,height,least] of [[1920,1006,1300],[1280,720,700],[390,844,340]] as const) {
   await page.setViewportSize({width,height});
   await expect.poll(async()=>(await drawn.boundingBox())?.width??0).toBeGreaterThanOrEqual(least);
   const at=(await drawn.boundingBox())!, stage=(await view.locator('.vw__stage').boundingBox())!;
   expect(at.width/at.height).toBeCloseTo(1.6,1);
   expect(at.y).toBeGreaterThanOrEqual(stage.y); expect(at.y+at.height).toBeLessThanOrEqual(stage.y+stage.height); expect(at.x).toBeGreaterThanOrEqual(0); expect(at.x+at.width).toBeLessThanOrEqual(width);
   const button=(await view.getByRole('button',{name:control?'Done':'Take control',exact:true}).boundingBox())!;
   expect(button.y+button.height).toBeLessThanOrEqual(height); expect(button.x+button.width).toBeLessThanOrEqual(width);
   await page.screenshot({path:`test-results/screenshots/agent-screen-view-${width}${control?'-control':''}.png`});
  }
 }
});

// #4709: a phone opens its keyboard only for a text field, and the Screen is drawn on none.
test.describe('on a phone',()=>{
 test.use({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
 test('a person in control types on the Screen with the phone\'s keyboard, and a tap on the Screen leaves it open',async({page})=>{
  fake.settings.screens.set(adsProfile,{running:true}); fake.settings.screens.set(seoProfile,{});
  await signIn(page,'omar@example.com',`/c/pq-learning/chat/${ads}`);
  await page.locator('.chat__top .dp-toggle').tap();
  const view=page.getByRole('dialog',{name:'Ads’s screen'});
  await page.getByRole('button',{name:'Watch',exact:true}).tap();
  await expect(view.locator('.scr__live:not(.is-waiting) canvas')).toBeVisible();
  const keyboard=view.getByRole('button',{name:'Keyboard'});
  await expect(keyboard).toHaveCount(0);
  await view.getByRole('button',{name:'Take control'}).tap();
  await keyboard.tap();
  const field=view.getByRole('textbox',{name:'Type on the screen'});
  await expect(field).toBeFocused();
  const from=fake.settings.screenInputs.length;
  const typed=()=>fake.settings.screenInputs.slice(from).filter(input=>input.kind==='key'&&input.down).map(input=>input.key);
  await page.keyboard.type('Pas'); await page.keyboard.press('Backspace');
  // A tap on the Screen reaches it and leaves the keyboard where it was.
  await view.locator('.scr__live canvas').tap({position:{x:40,y:40}});
  await expect(field).toBeFocused();
  // Hidden with the phone's own key, the keyboard leaves the field focused: Keyboard focuses it anew, which opens it again.
  await field.evaluate(element=>element.addEventListener('focus',()=>element.setAttribute('data-focused','again'),{once:true}));
  await keyboard.tap();
  await expect(field).toHaveAttribute('data-focused','again');
  await page.keyboard.type('n1'); await page.keyboard.press('Enter');
  await expect.poll(typed).toEqual([0x50,0x61,0x73,0xff08,0x6e,0x31,0xff0d]);
  // What the phone pastes into the field is pasted on the Screen (#5401).
  await field.evaluate(element=>{ const clipboardData=new DataTransfer(); clipboardData.setData('text/plain','Łódź 42'); element.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true})); });
  await expect.poll(()=>fake.settings.screenInputs.slice(from).find(input=>input.kind==='clipboard')?.text).toBe('Łódź 42');
  await expect.poll(()=>typed().slice(-2)).toEqual([0xffe3,0x76]);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('');
  await page.screenshot({path:'test-results/screenshots/agent-screen-phone-typing.png'});
  // The phone's keyboard takes the lower part of the page: the Screen and Done stay in sight above it.
  await page.evaluate(()=>{ Object.defineProperty(window.visualViewport,'height',{configurable:true,value:500}); window.visualViewport!.dispatchEvent(new Event('resize')); });
  for(const part of [view.locator('.scr__live canvas'),view.getByRole('button',{name:'Done',exact:true})])
   await expect.poll(async()=>{ const at=await part.boundingBox(); return at?at.y>=0&&at.y+at.height<=500:false; }).toBe(true);
  await page.screenshot({path:'test-results/screenshots/agent-screen-phone-phone-keyboard.png'});
  await view.getByRole('button',{name:'Done',exact:true}).tap();
  await expect(keyboard).toHaveCount(0);
  await expect.poll(()=>fake.settings.screens.get(adsProfile)?.holder).toBe('agent');
 });
});

// #752: a dropped connection is opened again after about 2 s, while the server finds the old socket dead only on its
// heartbeat, up to half a minute later.
test('a page that loses its connection while in control has it again on reconnecting, and says control went back only once it did',async({page})=>{
 fake.settings.screens.set(adsProfile,{running:true}); fake.settings.screens.set(seoProfile,{});
 // The page's own socket passes through as it is, until the connection is cut: on the page's side only, as a network
 // that drops before the server knows, or on both sides, as the server finding the dead socket. A side the test cuts is
 // cut alone: Playwright otherwise hands a close on to the other side, so the page would read the server's close at once
 // and reconnect before the test cuts its side, and the toast it then shows could be gone before the test looks.
 // Each socket keeps the words the server sent the page, passed on as they come.
 const sockets:{page:WebSocketRoute,server:ReturnType<WebSocketRoute['connectToServer']>,heard:string[]}[]=[];
 // The page's next socket reaches the server only once the test lets it.
 let reached=Promise.resolve();
 await page.routeWebSocket(/\/api\/display\/ws/,async socket=>{
  await reached;
  const server=socket.connectToServer();
  const heard:string[]=[];
  server.onMessage(message=>{ if(typeof message==='string') heard.push(message); socket.send(message); });
  socket.onClose(()=>{}); server.onClose(()=>{});
  sockets.push({page:socket,server,heard});
 });
 const {taken,given}=await settledControl();
 const {card}=await openScreen(page,'omar@example.com');
 await card.getByRole('button',{name:'Watch',exact:true}).click();
 const view=page.getByRole('dialog',{name:'Ads’s screen'});
 await view.getByRole('button',{name:'Take control'}).click();
 const done=view.getByRole('button',{name:'Done',exact:true});
 await expect(done).toBeVisible();
 await expect.poll(()=>fake.settings.screens.get(adsProfile)?.holder).toBe('human');

 // The network drops while the server still holds the old socket: the new socket has control, with no word of losing it.
 const count=sockets.length;
 let reach=()=>{}; reached=new Promise(resolve=>{ reach=resolve; });
 await sockets.at(-1)?.page.close({code:1011,reason:'lost'});
 // Until a new socket answers, nothing the person types arrives, and the foot says so (#4709).
 await expect(view.locator('.vw-mode')).toHaveText('Connection lostgtmworks is reconnecting. Until then, nothing you type or press reaches the screen.');
 await expect(done).toBeVisible();
 reach();
 await expect.poll(()=>sockets.length).toBe(count+1);
 await expect(view.locator('.vw-mode')).toHaveText(inControl);
 // The view reads as theirs throughout, and the stream comes back on the new socket.
 await expect(done).toBeVisible();
 await expect(view.locator('.scr__live:not(.is-waiting) canvas')).toBeVisible();
 await expect(view.getByText('You have control').first()).toBeVisible();
 // The heartbeat ends the old socket: control stays on the new one. The server is done with it once its viewer's own
 // connection to the Engine is closed.
 const viewers=engineSockets();
 await sockets.at(-2)?.server.close();
 await expect.poll(engineSockets).toBe(viewers-1);
 await expect(done).toBeVisible();
 expect(fake.settings.screens.get(adsProfile)?.holder).toBe('human');
 await expect(page.locator('.toast').filter({hasText:'Control went back'})).toHaveCount(0);
 expect((await controlRows('agent_screen_taken')).length).toBe(taken+1);
 expect((await controlRows('agent_screen_given_back')).length).toBe(given);

 // The server finds the socket dead and gives control back before the page reconnects: the page says so once its
 // next socket reads it. (A page that reconnects first is handed control again, as above.)
 const last=sockets.at(-1);
 await last?.server.close();
 await expect.poll(()=>fake.settings.screens.get(adsProfile)?.holder).toBe('agent');
 await expect.poll(async()=>(await controlRows('agent_screen_given_back')).length).toBe(given+1);
 // The page has not reconnected yet: it learns the connection is gone only now.
 expect(sockets.at(-1)).toBe(last);
 await last?.page.close({code:1011,reason:'lost'});
 // The person closed nothing: the toast names no cause (#1288).
 const wentBack=page.locator('.toast').filter({hasText:'Control went back'});
 await expect(wentBack).toHaveText('Control went back to Ads');
 // The page reconnects, and its next socket tells it who has control: it says so no second time.
 await expect.poll(()=>sockets.at(-1)!==last&&sockets.at(-1)!.heard.some(word=>word.includes('"control"'))).toBe(true);
 await framesDrawn(page);
 await expect(wentBack).toHaveCount(1);
 await expect(view.getByRole('button',{name:'Take control'})).toBeVisible();
});

// #1184: a page whose connection dropped while in control is regaining it until its next socket says who has it. A state
// read that tears the view down meanwhile (the Screen not found, or asleep) still says control went back, once.
for(const [why,answer] of [['is not found',{status:404,json:{error:'agentScreenNotFound'}}],
 ['falls asleep',{json:{screen:{state:'asleep',control:'agent',refusal:null}}}]] as const)
test(`a view torn down while its page is regaining control says control went back: the Screen ${why}`,async({page})=>{
 fake.settings.screens.set(adsProfile,{running:true}); fake.settings.screens.set(seoProfile,{});
 // The page's own socket passes through until it drops; the next one reaches no server, so it never says who has control.
 let reach=true; const sockets:WebSocketRoute[]=[];
 await page.routeWebSocket(/\/api\/display\/ws/,socket=>{ sockets.push(socket); if(reach) socket.connectToServer(); });
 const {card}=await openScreen(page,'omar@example.com');
 await card.getByRole('button',{name:'Watch',exact:true}).click();
 const view=page.getByRole('dialog',{name:'Ads’s screen'});
 await view.getByRole('button',{name:'Take control'}).click();
 const done=view.getByRole('button',{name:'Done',exact:true});
 await expect(done).toBeVisible();
 await expect.poll(()=>fake.settings.screens.get(adsProfile)?.holder).toBe('human');

 reach=false;
 const count=sockets.length;
 await sockets.at(-1)?.close({code:1011,reason:'lost'});
 await expect.poll(()=>sockets.length).toBe(count+1);
 await expect(done).toBeVisible();
 const wentBack=page.locator('.toast').filter({hasText:'Control went back'});
 await expect(wentBack).toHaveCount(0);

 // Each toast raised is a new element: count the ones that say control went back.
 await page.evaluate(()=>{
  const seen=window as unknown as {wentBack:number}; seen.wentBack=0;
  new MutationObserver(changes=>{ for(const change of changes) for(const node of change.addedNodes)
   if(node instanceof HTMLElement&&node.matches('.toast')&&node.textContent?.includes('Control went back')) seen.wentBack++; })
   .observe(document.body,{subtree:true,childList:true});
 });
 const stateRead=/\/api\/agent-screen\?/;
 // The view's own reads of the Screen's state: its picture is a stream the page holds open.
 const requests=await pageRequests(page,url=>stateRead.test(url.href));
 await page.route(stateRead,route=>route.fulfill(answer));
 await expect(wentBack).toHaveText('Control went back to Ads',{timeout:15000});
 await expect(done).toBeHidden();
 // The view's teardown has run its course once every read it began has ended and the page drew past them.
 await requests.quiet('the torn-down view');
 expect(await page.evaluate(()=>(window as unknown as {wentBack:number}).wentBack)).toBe(1);
 await page.unroute(stateRead);
});

// #907: the card reads the Screen's state again every ten seconds, and on a slow machine the Engine can answer one late.
// A read that fails once the Screen was read keeps what the card and the open view show: the view, its socket and the
// control in it stay, so a page that then loses its connection still says control went back.
test('a state read that fails while the view is open keeps the view and the control in it',async({page})=>{
 fake.settings.screens.set(adsProfile,{running:true}); fake.settings.screens.set(seoProfile,{});
 const {taken,given}=await settledControl();
 const {card}=await openScreen(page,'omar@example.com');
 await card.getByRole('button',{name:'Watch',exact:true}).click();
 const view=page.getByRole('dialog',{name:'Ads’s screen'});
 await view.getByRole('button',{name:'Take control'}).click();
 const done=view.getByRole('button',{name:'Done',exact:true});
 await expect(done).toBeVisible();
 await expect.poll(()=>fake.settings.screens.get(adsProfile)?.holder).toBe('human');

 const stateRead=/\/api\/agent-screen\?/;
 await page.route(stateRead,route=>route.fulfill({status:503,json:{error:'agentScreenUnreachable'}}));
 // The failed read is taken once its answer has come whole and the page drew past it.
 await page.waitForEvent('requestfinished',{predicate:async request=>stateRead.test(request.url())&&(await request.response())?.status()===503,timeout:15000});
 await framesDrawn(page);
 await expect(done).toBeVisible();
 await expect(view.getByText('You have control').first()).toBeVisible();
 await expect(card.getByRole('heading',{level:3})).toHaveText('Agent’s screenAwake');
 expect(fake.settings.screens.get(adsProfile)?.holder).toBe('human');
 expect((await controlRows('agent_screen_taken')).length).toBe(taken+1);
 expect((await controlRows('agent_screen_given_back')).length).toBe(given);
 await page.unroute(stateRead);

 await done.click();
 await expect(page.locator('.toast')).toContainText('Gave control back to Ads');
 await expect.poll(()=>fake.settings.screens.get(adsProfile)?.holder).toBe('agent');
});

test('while one person holds the Screen, another sees Watching only with who has control and no picture of what is typed',async({page,browser})=>{
 fake.settings.screens.set(adsProfile,{running:true});
 const {card}=await openScreen(page,'omar@example.com');
 await card.getByRole('button',{name:'Watch',exact:true}).click();
 const view=page.getByRole('dialog',{name:'Ads’s screen'});
 await view.getByRole('button',{name:'Take control'}).click();
 await expect(view.getByRole('button',{name:'Done',exact:true})).toBeVisible();

 const second=await browser.newContext({baseURL:new URL(page.url()).origin});
 try {
  const other=await second.newPage();
  const {card:otherCard}=await openScreen(other,'reviewer@example.com');
  await otherCard.getByRole('button',{name:'Watch',exact:true}).click();
  const otherView=other.getByRole('dialog',{name:'Ads’s screen'});
  await expect(otherView.locator('.vw-mode')).toHaveText('Watching onlyOmar has control of the screen now.');
  await expect(otherView.getByRole('button',{name:'Take control'})).toHaveCount(0);
  await expect(otherView.locator('.scr__off')).toHaveText('Someone has control of the screen, so its picture is hidden.');
  await expect(otherView.locator('.scr__live:not(.is-waiting)')).toHaveCount(0);
  await expect(otherView.locator('.scr__live canvas')).toHaveCount(0);
  await expect(otherView.locator('img.scr__shot')).toHaveCount(0);
  // Only the person in control is streamed the Screen.
  await expect.poll(()=>fake.settings.screenStreams).toBe(1);
  // A take while another holds is refused, and never reaches the Engine.
  const acquired=fake.settings.screenCalls.filter(call=>call.method==='display.lease.acquire').length;
  const asked=await stream(other);
  await asked.heard({control:'other'});
  asked.socket.send(JSON.stringify({take:true}));
  await asked.heard({refused:'held'});
  asked.socket.close();
  expect(fake.settings.screenCalls.filter(call=>call.method==='display.lease.acquire').length).toBe(acquired);

  // Once it is given back the second person watches it live again, and may take it.
  await view.getByRole('button',{name:'Done',exact:true}).click();
  await expect(otherView.locator('.vw-mode')).toHaveText(watchingOnly);
  await expect(otherView.locator('.scr__live:not(.is-waiting) canvas')).toBeVisible();
  await expect(otherView.getByRole('button',{name:'Take control'})).toBeVisible();
  expect((await controlRows('agent_screen_taken')).at(-1)).toBe(owner);
 } finally { await second.close(); }
});

test('the server takes control only for a Member who is not a Viewer and sees the Agent, and opens the stream only for one it is shown to',async({page})=>{
 fake.settings.screens.set(adsProfile,{running:true});
 const acquires=()=>fake.settings.screenCalls.filter(call=>call.method==='display.lease.acquire').length;
 const before=acquires();
 // A Viewer watches live, has no Take control, and the server refuses their take.
 const {card}=await openScreen(page,'viewer@example.com');
 await card.getByRole('button',{name:'Watch',exact:true}).click();
 const view=page.getByRole('dialog',{name:'Ads’s screen'});
 await expect(view.locator('.vw-mode')).toHaveText('Watching onlyYour account is view-only.');
 await expect(view.getByRole('button',{name:'Take control'})).toHaveCount(0);
 await expect(view.locator('.scr__live:not(.is-waiting) canvas')).toBeVisible();
 const watching=await stream(page);
 await watching.heard({control:'agent'});
 watching.socket.send(JSON.stringify({take:true}));
 await watching.heard({refused:'notAllowed'});
 watching.socket.close();
 expect(acquires()).toBe(before);
 // A page on another site may not open it at all.
 expect(await (await stream(page,{origin:'https://elsewhere.example'})).refused).toBe(403);
 // A Manager the Agent is hidden from is not shown its Screen; with no session at all it is refused for signing in.
 await page.context().clearCookies();
 await signIn(page,'manager@example.com','/c/pq-learning/home');
 expect(await (await stream(page)).closed).toBe(4404);
 await page.context().clearCookies();
 expect(await (await stream(page)).closed).toBe(4401);
 expect(acquires()).toBe(before);
 expect(fake.settings.screens.get(adsProfile)?.holder??'agent').toBe('agent');
});
