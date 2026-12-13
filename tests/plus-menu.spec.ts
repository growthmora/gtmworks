import { test, expect, freshSeed, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #153, the composer's "+" menu: whom it calls in a Conversation (no channel since #922), and a new chat's first message that
// calls an Agent, sent as the page sends it to the lane's fake Hermes (a Conversation is its Agent's Engine session since
// #883, and each message a Turn on the Engine's chat socket since #1511). The menu's own behaviour (focus, keys, the caret) is proven in tests/components/plus-menu.test.tsx.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const rows=(sql:string)=>{ const out=JSON.parse(query(sql)); return (Array.isArray(out)?out:out.rows) as Record<string,unknown>[]; };
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const contributor='20000000-0000-0000-0000-000000000003';
const profile=`co-${company.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof fakeHermes>>;
const id=(n:number)=>`68153000-0000-0000-0000-${String(n).padStart(12,'0')}`;
// Faye's empty chat is the one open; Reach is the Agent called. Reach is hidden from the Contributor (مراجع). Reach and
// Sage keep the ready-made roles an older release gave them (meta, writer): since #1097 nothing reads an Agent's
// template, so the Commands are "/agent" alone even for them, and only an Administrator has them (#1202).
const [faye,reach,sage]=[id(11),id(12),id(13)];
// Nudge has the long name a real Agent was given, and Wren a name of middle length, to see the menu draw them on one line (#1603).
const [nudge,wren]=[id(14),id(15)]; const longName='Follow-up Nudge 📌 متابعة العملاء'; const middleName='Wednesday Reminder';

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 // A retry starts from the seed again: this file's rows below are inserted once per run of it.
 freshSeed(testInfo);
 // Every Agent is on the Company's profile of the lane's fake Hermes: which Agent a Conversation is with is its row's.
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 query(`do $$ begin
  update public.people set language='en' where id in ('${omar}','${contributor}');
    insert into public.hermes_agents(id,company_id,connection_id,name,profile,template) values
   ('${faye}','${company}','${id(1)}','Faye','${profile}',null),('${reach}','${company}','${id(2)}','Reach','${profile}','meta'),
   ('${sage}','${company}','${id(3)}','Sage','${profile}','writer'),('${nudge}','${company}','${id(4)}','${longName}','${profile}',null),
   ('${wren}','${company}','${id(5)}','${middleName}','${profile}',null);
  -- Ten more, so the Company has the 15 Agents a real one had when Karim's menu hid Attach a file below them (#1608).
  insert into public.hermes_agents(id,company_id,connection_id,name,profile)
   select ('68153000-0000-0000-0000-'||lpad((15+n)::text,12,'0'))::uuid,'${company}',
     ('68153002-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,x.name,'${profile}'
   from unnest(array['Ada','Bram','Cleo','Dev','Eli','Fern','Gus','Hana','Iris','Jon']) with ordinality x(name,n);
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${contributor}','${faye}');
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

// A message sent as the composer sends it: the open Conversation's composer names no Agent (app/conversation-thread.tsx).
const send=async(page:Page,conversation:string,message:string,agent?:string)=>{
 const sent=await page.request.post('/api/conversations',{data:{company,conversation,sendKey:randomUUID(),message,...(agent?{agent}:{})}});
 expect(sent.status(),await sent.text()).toBe(200);
};
// The words of each of the person's messages on the Conversation's own Engine session, in order: each is a Turn on the
// Engine's chat socket (#1511), and one sent while another runs waits for it, so they are read once all are in.
const inputsOf=(conversation:string)=>{ const session=String(rows(`select hermes_session_id from public.conversations where id='${conversation}'`)[0]?.hermes_session_id);
 return (fake.settings.sessions.get(session)?.messages??[]).filter(message=>message.role==='user').map(message=>message.content); };
const agentOf=(conversation:string)=>rows(`select agent_id from public.conversations where id='${conversation}'`)[0]?.agent_id;
// The menu's entries under each of its labels, in order, each by its name without the line under it. The product's own
// rows come before any label (#1608), so they are kept under ''.
const groups=(page:Page)=>page.getByRole('menu').evaluate(menu=>{
 const found:Record<string,string[]>={}; let label='';
 for(const child of menu.children) {
  if(child.classList.contains('menu__label')) found[label=child.textContent||'']=[];
  else if(child.classList.contains('menu__item')) (found[label]??=[]).push(child.querySelector('.menu__t')?.firstChild?.textContent||'');
 }
 return found;
});

const conversations:Record<string,string>={};
test('integration: on the Engine a first message from Faye\'s empty chat that calls @Reach starts the Conversation with Reach',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 const conversation=randomUUID();
 await send(page,conversation,'@Reach plan the outreach week',faye);
 expect(agentOf(conversation)).toBe(reach);
 await expect.poll(()=>inputsOf(conversation),{timeout:20000}).toEqual(['@Reach plan the outreach week']);
});

test('integration: on the Engine a call of an Agent hidden from the Contributor changes nothing: the Conversation is Faye\'s',async({page})=>{
 await signIn(page,'reviewer@example.com','/c/rs-learning/home');
 const conversation=randomUUID();
 await send(page,conversation,'@Reach plan the outreach week',faye);
 expect(agentOf(conversation)).toBe(faye);
 await expect.poll(()=>inputsOf(conversation),{timeout:20000}).toEqual(['@Reach plan the outreach week']);
 conversations.contributor=conversation;
});

test('integration: on the Engine an open Conversation keeps its Agent: a message that calls @Reach goes, as typed, to Faye',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 const conversation=randomUUID();
 await send(page,conversation,'Plan the launch',faye);
 await send(page,conversation,'@Reach take over the outreach');
 expect(agentOf(conversation)).toBe(faye);
 await expect.poll(()=>inputsOf(conversation),{timeout:20000}).toEqual(['Plan the launch','@Reach take over the outreach']);
});

test('in a Conversation the Contributor\'s "Call an agent" lists exactly the Agents they see, each with its face, name and @name, and not Reach',async({page})=>{
 for(const path of [`/c/rs-learning/chat/${faye}`,`/c/rs-learning/conversations/${conversations.contributor}`]) {
  if(path.includes('/chat/')) await signIn(page,'reviewer@example.com',path); else await page.goto(path);
  const plus=page.getByRole('button',{name:path.includes('/chat/')?'More: attach, connect apps, call someone':'More: attach, add a link, connect apps, call someone'});
  await plus.click();
  await expect(plus).toHaveAttribute('aria-expanded','true');
  await expect(page.getByRole('menuitem',{name:/^Attach a file/})).toBeFocused();
  const seen=await page.locator('.sidebar .agent-tile:not(.agent-tile--new) .agent-tile__name').allTextContents();
  expect(seen).not.toContain('Reach');
  // Connect apps is every Member's (#158; design-reference: plusMenuHTML's open-apps item), drawn once its code arrives,
  // among the product's own rows before the Agents (#2707). A Contributor has no Commands (#1202): the Agents follow under
  // their own label (#1608). A person's own Conversation also has Add a link after Attach a file, since its box takes any
  // file and links on the Engine's socket (#1494, #1511), and the Read replies aloud switch last (#1482); an Agent's empty
  // chat has neither.
  const open=path.includes('/conversations/');
  await expect.poll(()=>groups(page)).toEqual({'':['Attach a file',...(open?['Add a link']:[]),'Connect apps'],'Call an agent':[...seen,...(open?['Read replies aloud']:[])]});
  await expect(page.getByRole('menu').locator('.menu__item .face')).toHaveCount(seen.length);
  await expect(page.getByRole('menuitem',{name:/Reach/})).toHaveCount(0);
 }
});

test('in a Conversation the Administrator\'s Commands are /agent alone, after "/" and in the "+" menu',async({page})=>{
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${faye}`);
 const plus=page.getByRole('button',{name:/^More: attach, connect apps, call someone, commands/});
 await plus.click();
 // Reach and Sage keep the roles an older release gave them, and no job command is listed for either (#1097);
 // Attach a file comes first (#1608), then Connect apps before the Agents (#2707), and /agent alone under Commands.
 // Connect apps is drawn once its code arrives, so both groups are read together until it is.
 await expect.poll(async()=>{ const found=await groups(page); return [found[''],found.Commands]; }).toEqual([['Attach a file','Connect apps'],['Make a new agent']]);
 // The "/" list offers the same Command, with the command in code after the line; opening it closes the "+" menu.
 await page.getByRole('textbox',{name:'Message'}).fill('/');
 const options=page.getByRole('listbox',{name:'Suggestions'}).getByRole('option');
 await expect(options).toHaveCount(1);
 expect(await options.allTextContents()).toEqual(['Make a new agent/agent']);
 await expect(page.getByRole('menu')).toHaveCount(0);
});

test('integration: on the Engine a command typed in an Agent\'s own Conversation runs there, as typed, with no handoff',async({page})=>{
 // Item 4: nothing in the send path reads a command: a command in Faye's Conversation is Faye's one Turn with the
 // words as typed.
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 const conversation=randomUUID();
 await send(page,conversation,'Plan the launch',faye);
 await send(page,conversation,'/campaign Launch the December ads');
 expect(agentOf(conversation)).toBe(faye);
 await expect.poll(()=>inputsOf(conversation),{timeout:20000}).toEqual(['Plan the launch','/campaign Launch the December ads']);
});

test('in a Company worked as a team the Owner\'s "+" menu has no New channel: Channels are switched off (#922)',async({page})=>{
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${faye}`);
 const plus=page.getByRole('button',{name:'More: attach, connect apps, call someone, commands'});
 await plus.click();
 await expect.poll(async()=>(await groups(page))['Call an agent']).toEqual(expect.arrayContaining(['Faye','Reach','Sage']));
 const found=await groups(page);
 expect(Object.keys(found)).toEqual(['','Call an agent','Commands']);
 expect([found[''][0],...found['Call an agent'],...found.Commands]).not.toContain('New channel');
 await expect(page.getByRole('menuitem',{name:/New channel/})).toHaveCount(0);
});

// #1603: a long name sits on one line in its row, as tall as a short name's; the name has the room, its @handle gives way
// first, and what does not fit ends with an ellipsis.
test('in the "+" menu at 390 and 1440 an Agent with a long name has a row as tall as Faye\'s, its name and @handle each on one line, the name wider, and what is cut ends with an ellipsis',async({page})=>{
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${faye}`);
 for(const width of [390,1440]) {
  await page.setViewportSize({width,height:900});
  const plus=page.getByRole('button',{name:/^More: attach/});
  await plus.click();
  const row=(name:string)=>page.getByRole('menuitem',{name:`${name} @${name}`});
  await expect(row(longName)).toBeVisible();
  const measure=(name:string)=>row(name).evaluate(item=>{
   // The text's own laid-out width, which a cut box does not change: a cut of a fraction of a pixel still draws an ellipsis.
   const text=(part:HTMLElement)=>{ const range=document.createRange(); range.selectNodeContents(part); return range.getBoundingClientRect().width; };
   const box=(selector:string)=>{ const part=item.querySelector<HTMLElement>(selector)!; const style=getComputedStyle(part);
    return {width:part.getBoundingClientRect().width,lines:Math.round(part.getBoundingClientRect().height/parseFloat(style.lineHeight)),
     cut:text(part)>part.getBoundingClientRect().width+0.5,ellipsis:style.textOverflow}; };
   return {height:item.getBoundingClientRect().height,name:box('.menu__t'),hint:box('.menu__hint')};
  });
  const [fayeRow,nudgeRow,wrenRow]=[await measure('Faye'),await measure(longName),await measure(middleName)];
  for(const [who,measured] of [['Nudge',nudgeRow],['Wren',wrenRow]] as const) {
   expect(measured.height,`${who} at ${width}`).toBeCloseTo(fayeRow.height,0);
   expect([measured.name.lines,measured.hint.lines],`${who} at ${width}`).toEqual([1,1]);
   expect(measured.name.width,`${who} at ${width}`).toBeGreaterThan(measured.hint.width);
   for(const part of [measured.name,measured.hint]) if(part.cut) expect(part.ellipsis,`${who} at ${width}`).toBe('ellipsis');
  }
  // Nudge's handle is cut at both widths, and its name too at 390; Wren's name fits whole once its handle has given way.
  expect(nudgeRow.hint.cut,`at ${width}`).toBe(true);
  if(width===390) expect(nudgeRow.name.cut).toBe(true);
  expect(wrenRow.name.cut,`at ${width}`).toBe(false);
  await plus.click();
 }
});

// #1608: with 15 Agents the number of Agents no longer hides the way to attach: "Attach a file" is the menu's first item
// and is in view when the menu opens, at 390 and at 1440, with the menu not scrolled.
test('with 15 Agents "Attach a file" is the "+" menu\'s first item and in view when the menu opens, at 390 and 1440',async({page})=>{
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${faye}`);
 for(const width of [390,1440]) {
  await page.setViewportSize({width,height:900});
  const plus=page.getByRole('button',{name:/^More: attach/});
  await plus.click();
  await expect(page.locator('.menu__item--agent')).toHaveCount(15);
  const first=page.getByRole('menuitem').first();
  await expect(first).toHaveText('Attach a file');
  await expect(first).toBeFocused();
  await expect(first).toBeInViewport();
  const opened=await page.getByRole('menu').evaluate(menu=>{
   const item=menu.querySelector<HTMLElement>('.menu__item')!;
   const [box,row]=[menu.getBoundingClientRect(),item.getBoundingClientRect()];
   return {scrolled:menu.scrollTop,withinMenu:row.top>=box.top-0.5&&row.bottom<=box.bottom+0.5,withinWindow:row.top>=0&&row.bottom<=innerHeight};
  });
  expect(opened,`at ${width}`).toEqual({scrolled:0,withinMenu:true,withinWindow:true});
  await page.keyboard.press('Escape');
 }
});
