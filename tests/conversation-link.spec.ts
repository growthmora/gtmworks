import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #1505: a person drags one of their own Conversations from the list onto the box ("Drop to link this conversation"),
// or links it from the row's ⋯ menu, and the message carries it as Hermes Desktop's `@session:<profile>/<id>` line; the
// Agent reads it with session_search, another Agent's Conversation included (docs/engine-probes/conversation-socket.md
// section 12). The fake Engine plays that read as the probe recorded it (tests/fake-hermes-socket/turns.mjs). No step
// waits a fixed time.
const query=(sql:string)=>laneRunAsync(sql);
const list=(sql:string)=>laneRowsAsync(sql);
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002';
const mira=randomUUID(), juno=randomUUID();
const miraProfile=`co-${company.replaceAll('-','')}`, junoProfile=`ag-${juno.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof fakeHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 for(const profile of [miraProfile,junoProfile]) fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await query(`update public.people set language='en' where id='${omar}'`);
 await query(`do $$ begin
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${juno}','${company}',true);
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
   ('${mira}','${company}','${randomUUID()}','Mira',false,'${miraProfile}'),('${juno}','${company}','${randomUUID()}','Juno',false,'${junoProfile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${miraProfile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ fake.settings.chat.replyFrom=null; await fake.close(); });

const chatWith=async(agent:string,name:string,person=omar)=>{
 const conversation=randomUUID();
 await query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${person}','${agent}','${name}',null)`);
 return conversation;
};
// A Conversation with Juno the person has had already, its session on the Engine with the person's first words.
const talkedWith=async(words:string)=>{
 const conversation=await chatWith(juno,'Juno'), session=`gtmworks-${conversation}`, at=Math.floor(Date.now()/1000);
 fake.settings.sessions.set(session,{profile:junoProfile,messages:[{role:'user',content:words,timestamp:at},{role:'assistant',content:'Noted.',timestamp:at+1}]});
 await query(`update public.conversations set hermes_session_id='${session}' where id='${conversation}'`);
 return conversation;
};
const storedOf=async(conversation:string)=>String((await list(`select hermes_session_id from public.conversations where id='${conversation}'`))[0].hermes_session_id);
const personRows=async(conversation:string)=>(fake.settings.sessions.get(await storedOf(conversation))?.messages??[]).filter(message=>message.role==='user').map(message=>String(message.content));
const box=(page:Page)=>page.getByLabel('Message',{exact:true});
const send=async(page:Page,words:string)=>{ await box(page).fill(words); await page.getByRole('button',{name:'Send',exact:true}).click(); };
const row=(page:Page,conversation:string)=>page.locator(`#sb-recent a.thread-item[href$="/conversations/${conversation}"]`);
const lastReply=(page:Page)=>page.locator('.msg[data-author=agent]').last();
// The list names a Conversation by its Engine session's own words, read behind the page (ADR 0030), so a row drawn before
// that read lands is titled by its Agent's name ("Juno") and the sidebar's next poll renames it (#2410, #2466). The title
// is read once the row carries its first words, so the tile, the menu and the chip name the same title; 40 s covers the
// list's 15 s freshness and the sidebar's 5 s poll on a loaded shard.
const titleOnceNamed=async(page:Page,conversation:string,words:RegExp)=>{
 const title=row(page,conversation).locator('.thread-item__txt > .od-truncate');
 await expect(title).toHaveText(words,{timeout:40000});
 return (await title.textContent())??'';
};
let launch='';

test('a Conversation dragged from the list onto the box is linked, and the Agent\'s reply uses what was said there',async({page})=>{
 test.setTimeout(180000);
 // A Conversation with Juno, which the person has had already.
 launch=await chatWith(juno,'Juno');
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${launch}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await send(page,'Our launch subject line is Cold & Bold.\nREPLY Noted: Cold & Bold.');
 await expect(lastReply(page)).toHaveText(/Noted: Cold & Bold\./,{timeout:30000});
 // Now a Conversation with Mira: the open one's own row does not drag; Juno's does.
 const here=await chatWith(mira,'Mira');
 await page.goto(`/c/rs-learning/conversations/${here}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await expect(row(page,launch)).toBeVisible({timeout:20000});
 await expect(row(page,launch)).toHaveAttribute('draggable','true');
 const title=await titleOnceNamed(page,launch,/^Our launch subject line is Cold & Bold\./);
 // Dragged over the Conversation, the layer names it; the row is faded while it is dragged.
 // The list's head can load after the row and move it down under a pressed pointer, so the gesture is begun again until
 // the drag takes hold.
 await expect(async()=>{
  await page.mouse.up();
  await row(page,launch).hover(); await page.mouse.down();
  const to=(await page.locator('.composer').boundingBox())!;
  await page.mouse.move(to.x+40,to.y+20,{steps:12});
  await expect(page.locator('.drop[data-drop=chat]')).toContainText('Drop to link this conversation',{timeout:2000});
 }).toPass({timeout:20000});
 await expect(page.locator('.drop[data-drop=chat]')).toContainText(title);
 await expect(row(page,launch)).toHaveClass(/is-dragged/);
 await page.mouse.up();
 await expect(page.locator('.drop')).toHaveCount(0);
 await expect(page.locator('.composer .att')).toHaveText([`${title}Conversation · linked`]);
 // Its preview says what linking does.
 await page.getByRole('button',{name:new RegExp(`^Preview ${title.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}`)}).click();
 await expect(page.getByText('Mira reads this conversation when you send. Nothing in it changes, and it stays private to you.')).toBeVisible();
 await expect(page.getByRole('link',{name:'Open the conversation'})).toHaveAttribute('href',`/c/rs-learning/conversations/${launch}`);
 await page.keyboard.press('Escape');
 // The Agent's reply names what the linked Conversation's person said first, from its session_search read.
 fake.settings.chat.replyFrom=(reply,answers)=>{ const read=answers.find(answer=>answer?.mode==='read'); return read?`In that chat you said: ${read.messages.find((message:{role:string})=>message.role==='user')?.content.split('\n')[0]}`:reply; };
 await send(page,'Which subject line did we pick?');
 await expect(lastReply(page)).toHaveText(/In that chat you said: Our launch subject line is Cold & Bold\./,{timeout:30000});
 // The Engine is sent Hermes Desktop's own link to Juno's session, at the head of the message.
 expect((await personRows(here)).at(-1)).toBe(`@session:${junoProfile}/${await storedOf(launch)}\n\nWhich subject line did we pick?`);
 await expect(page.locator('.composer .att')).toHaveCount(0);
 // After a reload the sent message carries the linked Conversation as a chip that opens it.
 await page.reload();
 const chip=page.locator('.msg[data-author=person] .file-chip[data-ref=chat]');
 await expect(chip).toHaveText(title,{timeout:20000});
 await expect(chip).toHaveAttribute('href',`/c/rs-learning/conversations/${launch}`);
});

test('a row\'s menu links it in the message, and is off on the open Conversation\'s own row',async({page})=>{
 test.setTimeout(120000);
 // Its own Conversation with Juno, so it never depends on the one the test above made (#2466).
 const linked=await talkedWith('Our spring menu goes out on Monday.');
 const here=await chatWith(mira,'Mira');
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${here}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await expect(row(page,linked)).toBeVisible({timeout:20000});
 const title=await titleOnceNamed(page,linked,/^Our spring menu goes out on Monday\./);
 await row(page,linked).locator('xpath=..').getByRole('button',{name:`More: ${title}`}).click();
 await page.getByRole('menuitem',{name:/Link in the message/}).click();
 await expect(page.locator('.composer .att')).toHaveText([`${title}Conversation · linked`]);
 await expect(box(page)).toBeFocused();
 const status=page.locator('.composer [data-said=chat]');
 await expect(status).toHaveText(`“${title}” is linked in your message.`);
 // Linked once only: the same row again adds nothing, and says so.
 await row(page,linked).locator('xpath=..').getByRole('button',{name:`More: ${title}`}).click();
 await page.getByRole('menuitem',{name:/Link in the message/}).click();
 await expect(page.locator('.composer .att')).toHaveCount(1);
 await expect(status).toHaveText(`“${title}” is already linked in your message.`);
 // The unsent message keeps it: after a reload it is in the box again.
 await box(page).fill('Draft with a link');
 await expect.poll(()=>page.evaluate(()=>Object.keys(localStorage).some(key=>(localStorage.getItem(key)??'').includes('Draft with a link')))).toBe(true);
 await page.reload();
 await expect(box(page)).toHaveValue('Draft with a link',{timeout:20000});
 await expect(page.locator('.composer .att')).toHaveText([`${title}Conversation · linked`]);
});

test('only the person\'s own Conversations can be linked: another person\'s is refused and nothing is sent',async({page})=>{
 test.setTimeout(120000);
 const here=await chatWith(mira,'Mira');
 // Another Member's Conversation with Juno, with a session the Engine holds.
 const theirs=await chatWith(juno,'Juno',manager);
 await query(`update public.conversations set hermes_session_id='${await storedOf(launch)}' where id='${theirs}'`);
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${here}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 const sent=await page.evaluate(async([here,theirs])=>{
  const response=await fetch('/api/conversations',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company:'10000000-0000-0000-0000-000000000001',conversation:here,message:'What did they say?',sendKey:crypto.randomUUID(),chats:[theirs]})});
  return {status:response.status,body:await response.json()};
 },[here,theirs] as const);
 expect(sent).toEqual({status:403,body:{error:'conversationLinkRefused'}});
 expect((await list(`select hermes_session_id from public.conversations where id='${here}'`))[0].hermes_session_id).toBeNull();
});

test('"Link a conversation" in the + menu lists the person\'s own Conversations and the Team chats, and links a Team chat as its Bot Chat',async({page})=>{
 test.setTimeout(120000);
 // #3706 (CRITIQUE Fix 1): Mira's Team chat is her profile's Bot Chat on the Engine.
 const bot=`local-${randomUUID().replaceAll('-','')}`;
 fake.settings.botChats.set(miraProfile,{id:bot,title:'Bot Chat'});
 fake.settings.sessions.set(bot,{profile:miraProfile,messages:[],started_at:Date.now()/1000});
 const mine=await talkedWith('Our autumn sale starts on the first.');
 const here=await chatWith(juno,'Juno');
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${here}`);
 await expect(box(page)).toBeVisible({timeout:20000});
 await expect(row(page,mine)).toBeVisible({timeout:20000});
 const title=await titleOnceNamed(page,mine,/^Our autumn sale starts on the first\./);
 await page.getByRole('button',{name:/^More: attach/}).click();
 await page.getByRole('menuitem',{name:'Link a conversation…'}).click();
 const picker=page.getByRole('menu',{name:'Link a conversation'});
 await expect(picker.getByRole('menuitem',{name:title})).toBeVisible();
 await expect(picker.getByRole('menuitem',{name:'Team chat with Mira'})).toBeVisible();
 // The open Conversation is not offered to itself.
 await expect(picker.getByRole('menuitem',{name:/^Juno$/})).toHaveCount(0);
 await picker.getByRole('menuitem',{name:'Team chat with Mira'}).click();
 await expect(picker).toHaveCount(0);
 await expect(page.locator('.composer .att')).toHaveCount(1);
 await send(page,'What does the team say?');
 await expect.poll(async()=>(await personRows(here)).at(-1),{timeout:30000}).toBe(`@session:${miraProfile}/${bot}\n\nWhat does the team say?`);
 // A Team chat of an Agent the person does not see is refused, and nothing is sent.
 const sent=await page.evaluate(async([here,stranger])=>{
  const response=await fetch('/api/conversations',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company:'10000000-0000-0000-0000-000000000001',conversation:here,message:'And theirs?',sendKey:crypto.randomUUID(),chats:[`team:${stranger}`]})});
  return {status:response.status,body:await response.json()};
 },[here,randomUUID()] as const);
 expect(sent).toEqual({status:403,body:{error:'conversationLinkRefused'}});
});
