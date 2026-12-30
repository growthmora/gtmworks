import { test, expect, freshSeed, laneRowsAsync, type Page, laneRunAsync as query } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #5168: a correction with an image or a file goes into the Agent's running Turn, and a message the Engine holds in its queue
// is drawn as waiting. The fake Engine (tests/fake-hermes-socket) keeps a steer's row and a queued message's as the pinned one
// does (docs/engine-probes/conversation-socket.md section 24). No step waits a fixed time: a Turn is held at its DELAY, or
// after its Steps at its HOLD, until the test lets it go.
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
 await query(`update public.people set language='en' where id='${omar}'`);
 await query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Ads',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake.close(); });

type Row={role:string,content:string,display_kind?:string,display_content?:string,display_metadata?:{_queued_prompt?:boolean}};
type LiveChat={stored:string,live:string,running:boolean,images:string[]};
const storedOf=async(conversation:string)=>String((await laneRowsAsync<{hermes_session_id:string|null}>(`select hermes_session_id from public.conversations where id='${conversation}'`))[0].hermes_session_id);
const liveOf=async(conversation:string)=>{ const stored=await storedOf(conversation); return ([...fake.settings.chat.live.values()] as LiveChat[]).find(chat=>chat.stored===stored); };
const rowsOf=async(conversation:string)=>(fake.settings.sessions.get(await storedOf(conversation)) as {messages:Row[]}).messages;
const letGo=async(conversation:string)=>expect.poll(async()=>{ const chat=await liveOf(conversation); return !!chat&&fake.settings.chat.release(chat.live); },{timeout:20000}).toBe(true);
const copies=()=>[...fake.settings.fileBytes.keys()].filter(path=>path.startsWith(`/opt/data/work/${profile}/attachments/`));
const box=(page:Page)=>page.getByLabel('Message',{exact:true});
const steerButton=(page:Page)=>page.getByRole('button',{name:/^Steer Ads now/});
const tiles=(page:Page)=>page.locator('.composer .att');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64');
const attach=(page:Page,...files:{name:string,mimeType:string,buffer:Buffer}[])=>page.locator('.composer input[type=file]').setInputFiles(files);
const shot={name:'shot.png',mimeType:'image/png',buffer:png}, sheet={name:'week1.csv',mimeType:'text/csv',buffer:Buffer.from('Shop,Cans\nHarbour Deli,41\n')};
// An image pasted in the box, as a screenshot is.
const paste=(page:Page)=>box(page).evaluate((field,bytes)=>{
 const data=new DataTransfer(); data.items.add(new File([Uint8Array.from(atob(bytes),each=>each.charCodeAt(0))],'image.png',{type:'image/png'}));
 field.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
},png.toString('base64'));
// The thread's messages in order: who wrote each, a steer or a waiting one marked, and its first words.
const thread=(page:Page)=>page.locator('.msg').evaluateAll(items=>items.map(item=>{
 const words=(item.querySelector('.bubble')?.textContent??'').trim().split('\n')[0];
 return `${item.getAttribute('data-author')}${item.classList.contains('steer-in')?' steer':''}${item.classList.contains('is-queued')?' waiting':''}${words?` ${words}`:''}`;
}));
async function working(page:Page,text:string) {
 const conversation=randomUUID();
 await query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agent}','Ads',null)`);
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await box(page).fill(text); await box(page).press('Enter');
 await expect.poll(async()=>(await liveOf(conversation).catch(()=>undefined))?.running===true,{timeout:20000}).toBe(true);
 await expect(page.getByRole('button',{name:'Stop Ads'})).toBeVisible({timeout:20000});
 return conversation;
}
const loaded=(image:ReturnType<Page['locator']>)=>expect.poll(()=>image.evaluate(drawn=>(drawn as HTMLImageElement).complete&&(drawn as HTMLImageElement).naturalWidth>0),{timeout:20000}).toBe(true);

test('a pasted image is steered into the running Turn with its words, lands after the Step and is there after a reload',async({page})=>{
 test.setTimeout(150000);
 const conversation=await working(page,'Write the ad copy.\nDELAY 30\nCALL skills_list {}\nREPLY never seen');
 const submitted=fake.settings.chat.submitted.length;
 await paste(page); await expect(tiles(page)).toHaveCount(1);
 // An image alone is no steer: it asks for words, as ever.
 await expect(steerButton(page)).toHaveCount(0);
 await box(page).fill('Use this picture\nHOLD\nREPLY Copy for the picture.');
 await steerButton(page).click();
 const steer=page.locator('.steer-in');
 await expect(steer).toHaveAttribute('data-steer','waiting',{timeout:20000});
 await loaded(steer.locator('.file-thumb img'));
 await expect(box(page)).toHaveValue(''); await expect(tiles(page)).toHaveCount(0);
 // The Engine was given a steer that names the image, and no message; nothing is left staged for the next one.
 const asked=fake.settings.chat.steered.at(-1)!;
 expect(asked.text).toMatch(/^Use this picture\n[^]*\n@image:\/opt\/data\/profiles\/\S+\/images\/upload_\w+\.png$/);
 expect(fake.settings.chat.submitted.length).toBe(submitted);
 expect((await liveOf(conversation))!.images).toEqual([]);
 await letGo(conversation);
 const reply=page.locator('.msg[data-author=agent]').last();
 await expect(reply).toContainText('Copy for the picture.',{timeout:20000});
 const order=['person Write the ad copy.','agent','person steer Use this picture','agent Copy for the picture.'];
 await expect.poll(()=>thread(page),{timeout:20000}).toEqual(order);
 await page.reload();
 await expect.poll(()=>thread(page),{timeout:20000}).toEqual(order);
 await loaded(page.locator('.steer-in .file-thumb img'));
 await expect(page.locator('.steer-in .bubble')).not.toContainText(/OUT-OF-BAND|Your copies|@image/);
});

test('a CSV is steered with Ctrl+Enter on a phone, named by its copy in the Agent\'s work folder',async({page})=>{
 test.setTimeout(150000);
 await page.setViewportSize({width:390,height:844});
 const conversation=await working(page,'Plan the week.\nDELAY 30\nCALL skills_list {}\nREPLY never seen');
 await attach(page,sheet); await expect(tiles(page)).toHaveCount(1);
 await box(page).fill('Read this sheet first\nREPLY Harbour Deli leads.');
 await expect(steerButton(page)).toBeVisible();
 await box(page).press('Control+Enter');
 const steer=page.locator('.steer-in');
 await expect(steer).toHaveAttribute('data-steer','waiting',{timeout:20000});
 await expect(steer.locator('.file-chip')).toHaveText('week1.csv');
 const path=/\n- (\/work\/\S+\/attachments\/week1(?:-\d+)?\.csv)$/.exec(fake.settings.chat.steered.at(-1)!.text)?.[1];
 expect(path).toBeTruthy();
 expect(copies()).toContain(path!.replace(/^\/work\//,'/opt/data/work/'));
 // The steer waits with its file on a page opened again too.
 await page.reload();
 await expect(steer).toHaveAttribute('data-steer','waiting',{timeout:20000});
 await expect(steer.locator('.file-chip')).toHaveText('week1.csv');
 await letGo(conversation);
 const order=['person Plan the week.','agent','person steer Read this sheet first','agent Harbour Deli leads.'];
 await expect.poll(()=>thread(page),{timeout:20000}).toEqual(order);
 await page.reload();
 await expect.poll(()=>thread(page),{timeout:20000}).toEqual(order);
 await expect(page.locator('.steer-in .file-chip')).toHaveText('week1.csv');
});

test('a steer refused as its Turn ends leaves the words and the files in the box, and nothing on the Engine',async({page})=>{
 test.setTimeout(150000);
 const conversation=await working(page,'Name it.\nDELAY 30\nREPLY Spring launch.');
 const before=copies();
 await attach(page,shot,sheet); await expect(tiles(page)).toHaveCount(2);
 await box(page).fill('Make it about summer');
 // The Engine decides the steer once the Turn has ended.
 let decide:(()=>void)|undefined; fake.settings.chat.steerLater=answer=>{ decide=answer; };
 await steerButton(page).click();
 await expect.poll(()=>!!decide,{timeout:20000}).toBe(true);
 await letGo(conversation);
 await expect.poll(async()=>(await liveOf(conversation))!.running,{timeout:20000}).toBe(false);
 decide!();
 await expect(page.getByText(/already ended|has ended|finished/i).first()).toBeVisible({timeout:20000});
 await expect(box(page)).toHaveValue('Make it about summer');
 await expect(tiles(page)).toHaveCount(2);
 expect((await liveOf(conversation))!.images).toEqual([]);
 await expect.poll(copies,{timeout:20000}).toEqual(before);
 await expect.poll(()=>thread(page),{timeout:20000}).toEqual(['person Name it.','agent Spring launch.']);
 // Sent as a message then, they go once.
 await box(page).press('Enter');
 await expect(page.locator('.msg[data-author=person]')).toHaveCount(2,{timeout:20000});
 await expect.poll(async()=>(await rowsOf(conversation)).filter(row=>row.role==='user').length,{timeout:20000}).toBe(2);
});

test('a steer let go by Stop gives back its words and its files',async({page})=>{
 test.setTimeout(150000);
 await working(page,'Write the plan.\nDELAY 30\nCALL skills_list {}\nREPLY never seen');
 await attach(page,sheet); await box(page).fill('Read this sheet first');
 await steerButton(page).click();
 await expect(page.locator('.steer-in')).toHaveAttribute('data-steer','waiting',{timeout:20000});
 await expect(tiles(page)).toHaveCount(0);
 await page.getByRole('button',{name:'Stop Ads'}).click();
 await expect(box(page)).toHaveValue('Read this sheet first',{timeout:20000});
 await expect(tiles(page)).toHaveText(/^week1\.csv/);
 await expect(page.locator('.steer-in')).toHaveCount(0);
});

test('a message the Engine queued waits once after the reply in progress, on every page, until its own Turn begins',async({page,context})=>{
 test.setTimeout(180000);
 const conversation=await working(page,'Write the ad copy.\nDELAY 30\nCALL skills_list {}\nHOLD\nREPLY The copy.');
 await attach(page,{...sheet,name:'queued.csv'}); await expect(tiles(page)).toHaveCount(1);
 await box(page).fill('And read this sheet\nDELAY 30\nREPLY Read.'); await box(page).press('Enter');
 // The Engine wrote its row at accept, before the running Turn's later rows.
 await expect.poll(async()=>(await rowsOf(conversation)).map(row=>row.display_metadata?._queued_prompt===true),{timeout:20000}).toEqual([false,true]);
 const waits=['person Write the ad copy.','agent','person waiting And read this sheet'];
 const drawn=async(on:Page)=>{
  await expect.poll(()=>thread(on),{timeout:30000}).toEqual(waits);
  await expect(on.locator('.msg.is-queued')).toContainText('It’ll read this after the current reply');
  await expect(on.locator('.msg.is-queued .file-chip')).toHaveText('queued.csv');
 };
 await drawn(page);
 await letGo(conversation);
 // A Step later its row stands above the Turn's own rows; the message still waits below them.
 await expect.poll(async()=>(await rowsOf(conversation)).length,{timeout:20000}).toBe(4);
 await drawn(page);
 await page.reload(); await drawn(page);
 await expect(page.locator('.msg[data-author=agent] .steps__toggle:enabled')).toBeVisible();
 const other=await context.newPage();
 await other.goto(`/c/rs-learning/conversations/${conversation}`); await drawn(other);
 await letGo(conversation);
 // Its own Turn begins: one bubble each, on both pages, waiting no more.
 const begun=['person Write the ad copy.','agent The copy.','person And read this sheet'];
 for(const on of [page,other]) {
  await expect.poll(async()=>(await thread(on)).slice(0,3),{timeout:30000}).toEqual(begun);
  await expect(on.locator('.msg[data-author=person]')).toHaveCount(2);
  await expect(on.locator('.msg.is-queued')).toHaveCount(0);
 }
 await letGo(conversation);
 for(const on of [page,other]) await expect.poll(()=>thread(on),{timeout:30000}).toEqual([...begun,'agent Read.']);
 await page.reload();
 await expect.poll(()=>thread(page),{timeout:20000}).toEqual([...begun,'agent Read.']);
 await other.close();
});
