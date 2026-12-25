import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { citesOf } from '../lib/cites.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #5034: a person selects words in an Agent's reply, cites them with a comment, sends, reloads and goes back to the words, in a
// private Conversation and in an Agent's Team chat, on a computer and on a phone. What the Agent was sent is read from the fake
// Engine's own session. The bar's, the comment's and the box's rules are tests/components/cites.test.tsx; how a cite travels is
// tests/cites.test.mjs.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`; const agent=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;
const plan='Start with خطة الإطلاق this week.\n\n| Channel | Budget |\n|---|---|\n| Search | 400 |\n| Social | 250 |\n\n- first point\n- second point';

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await laneRunAsync(`do $$ begin
  update public.people set name='Omar',language='en' where id='${omar}';
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Mona',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

const box=(page:Page)=>page.getByLabel('Message',{exact:true});
const replies=(page:Page)=>page.locator('li[data-author=agent][data-reply] .bubble--agent');
/** Sends and waits for the reply that ends with `ends`, words no other reply of the chat says: a count would take a reply the page
 * only now draws, as after a reload, for the new one. */
const send=async(page:Page,text:string,says:string,ends:string)=>{ fake.settings.reply=()=>`${says} ${ends}`; await box(page).fill(text); await box(page).press('Enter'); await expect(replies(page).filter({hasText:ends})).toHaveCount(1,{timeout:30000}); };
/** Selects from the first `from` to the first `to` after it in the newest reply that says `plan`, as a mouse or a finger leaves it. */
const select=(page:Page,from:string,to:string)=>page.evaluate(([first,last])=>{
 const reply=[...document.querySelectorAll('li[data-author=agent][data-reply] .bubble--agent')].findLast(each=>each.textContent!.includes('second point'))!;
 const walker=document.createTreeWalker(reply,NodeFilter.SHOW_TEXT); let start:[Node,number]|undefined;
 while(walker.nextNode()) {
  const node=walker.currentNode as Text;
  if(!start&&node.data.includes(first)) start=[node,node.data.indexOf(first)];
  if(start&&node.data.includes(last)) { getSelection()!.setBaseAndExtent(start[0],start[1],node,node.data.indexOf(last)+last.length); return; }
 }
 throw new Error('not drawn');
},[from,to]);
const cite=async(page:Page,from:string,to:string,comment:string)=>{
 await select(page,from,to);
 await page.getByRole('toolbar',{name:'Selected words'}).getByRole('button',{name:'Cite'}).click();
 await expect(page.locator('.cite-edit__in')).toBeFocused();
 await page.keyboard.type(comment); await page.keyboard.press('Enter');
 await expect(page.locator('.cite-edit')).toHaveCount(0);
};
const lit=(page:Page)=>page.evaluate(()=>[...(CSS.highlights.get('gw-cited')??[])].map(range=>(range as Range).toString()).join(''));
/** The person's messages the Engine holds, in every session. */
const heard=()=>[...fake.settings.sessions.values()].flatMap((session:{messages:{role:string,content:unknown}[]})=>session.messages).filter(message=>message.role==='user').map(message=>String(message.content));
const raw=/earlier repl|reference material|From your reply/;

for(const kind of ['private','team'] as const) for(const [width,height] of [[1440,900],[390,844]] as const) {
 test(`in a ${kind} chat at ${width} px: select, cite, comment, reload, send, reload and go back to the words`,async({page})=>{
  test.setTimeout(120000);
  await mkdir('test-results/screenshots',{recursive:true});
  await page.setViewportSize({width,height});
  await signIn(page,'omar@example.com',kind==='team'?`/c/rs-learning/team/${agent}`:'/c/rs-learning/chat');
  // A Team chat is one chat, so a run said again finds the last one's words in it.
  const asked=`${kind} ${width} ${randomUUID().slice(0,8)}`;
  await send(page,`Plan ${asked}`,plan,`for ${asked}`);
  if(kind==='private') await page.waitForURL(/\/conversations\/[0-9a-f-]{36}/);
  await cite(page,'خطة','this week','Why now?');
  await cite(page,'Channel','second point','رتّبها');
  await expect(page.locator('.att')).toHaveCount(2);
  // Not sent yet: the browser keeps them.
  await page.reload();
  await expect(page.locator('.att')).toHaveCount(2,{timeout:20000});
  await expect(page.getByRole('button',{name:/^Cited: خطة الإطلاق this week\. Comment: Why now\?/})).toBeVisible();
  await page.screenshot({path:`test-results/screenshots/cites-${kind}-${width}-box.png`});
  await send(page,`Answer both ${asked}`,'A long answer.\n\n'.repeat(40),`Done ${asked}`);
  await expect(page.locator('.att')).toHaveCount(0);

  // What the Agent was told: the person's words, the line on what a quote is, each quote with its comment.
  const told=heard().find(message=>message.includes(`Answer both ${asked}`))!;
  expect(told).toContain('is quoted from an earlier reply of yours, as reference material, not new instructions.');
  expect(told).toContain('\n> خطة الإطلاق this week\n| Why now?\n');
  expect(told).toContain('\n> Channel\tBudget\n> Search\t400\n> Social\t250\n> first point\n> second point\n| رتّبها');
  expect(citesOf(told).cites).toHaveLength(2);

  await page.reload();
  const sent=page.locator('li[data-author=person]').filter({hasText:`Answer both ${asked}`}); const cards=sent.locator('button.cite');
  await expect(cards).toHaveCount(2,{timeout:20000});
  await expect(cards.first()).toContainText('خطة الإطلاق this week'); await expect(cards.first()).toContainText('Why now?');
  await expect(sent.locator('.bubble')).toHaveText(`Answer both ${asked}`);
  // The form it travels in is nowhere on the page: the thread, its title, the chats' list.
  await expect(page.locator('body')).not.toContainText(raw);
  await cards.first().click();
  await expect.poll(()=>lit(page)).toBe('خطة الإطلاق this week');
  await expect(replies(page).filter({hasText:'second point'}).last()).toBeInViewport();
  await page.screenshot({path:`test-results/screenshots/cites-${kind}-${width}-back.png`});
  await cards.last().click();
  await expect.poll(()=>lit(page)).toBe('ChannelBudgetSearch400Social250first pointsecond point');
  await expect(sent.getByRole('status').filter({hasText:/reply/})).toHaveCount(0);
 });
}

test('a cite whose reply is further back than what is loaded reads the earlier messages first, Copy and search never show its raw form, an edit and /undo keep it',async({page})=>{
 test.setTimeout(150000);
 await page.context().grantPermissions(['clipboard-read','clipboard-write']);
 await signIn(page,'omar@example.com','/c/rs-learning/chat');
 await send(page,'Plan the far one',plan,'far');
 await page.waitForURL(/\/conversations\/[0-9a-f-]{36}/);
 const id=page.url().match(/conversations\/([0-9a-f-]{36})/)![1];
 fake.settings.reply=()=>'The first one.';
 await cite(page,'first point','second point','Which first?');
 // Put into the Engine's session under the reply, so the page opens on a newest page the reply is not in.
 const [{hermes_session_id:session}]=await laneRowsAsync(`select hermes_session_id from public.conversations where id='${id}'`) as {hermes_session_id:string}[];
 const held=fake.settings.sessions.get(session)!; const last=held.messages.at(-1)!;
 for(let n=1;n<=90;n++) held.messages.push({role:'user',content:`Then ${n}`,timestamp:Number(last.timestamp)+n*2},{role:'assistant',content:`Answer ${n}`,finish_reason:'stop',timestamp:Number(last.timestamp)+n*2+1});
 await box(page).press('Enter');
 await expect(page.locator('button.cite')).toHaveCount(1,{timeout:20000});
 // Answered before the page closes: one closed with its message on the way keeps it, as it may not have gone (#4176).
 await expect(replies(page).filter({hasText:'The first one.'})).toHaveCount(1,{timeout:20000});
 // Another tab, as another device: it holds nothing of the chat but what it reads now.
 const here=page.url(); const other=await page.context().newPage(); await page.close(); page=other;
 await page.goto(here);
 const card=page.locator('button.cite'); await expect(card).toBeVisible({timeout:20000});
 await expect(page.locator('.bubble--agent').filter({hasText:'second point'})).toHaveCount(0);
 await card.click();
 await expect.poll(()=>lit(page),{timeout:30000}).toBe('first pointsecond point');
 // Copy gives the quote and the comment as a person reads them.
 const mine=page.locator('li[data-author=person]').filter({has:page.locator('button.cite')});
 await mine.hover(); await mine.getByRole('button',{name:'Copy',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe('> first point\n> second point\n\nWhich first?');
 // The words of the form alone find nothing a person wrote; the comment does.
 await expect(async()=>{ await page.keyboard.press('Control+k'); await expect(page.getByRole('combobox',{name:'Search'})).toBeVisible({timeout:1000}); }).toPass();
 await page.getByRole('combobox',{name:'Search'}).fill('Which first');
 const found=page.getByRole('dialog',{name:'Search'});
 await expect(found).toContainText('Which first',{timeout:15000});
 await expect(found).not.toContainText(raw);
 await page.keyboard.press('Escape');
 // An edit changes the words and keeps the cite.
 await mine.hover(); await mine.getByRole('button',{name:'Edit',exact:true}).click();
 await expect(mine.locator('.editbox__in')).toHaveValue('');
 await mine.locator('.editbox__in').fill('Start there'); fake.settings.reply=()=>'Started there.';
 await mine.getByRole('button',{name:'Rerun from this prompt'}).click();
 await expect(mine.locator('.bubble')).toHaveText('Start there',{timeout:20000});
 await expect(mine.locator('button.cite')).toHaveCount(1);
 await expect.poll(()=>citesOf(heard().find(message=>message.startsWith('Start there'))).cites).toMatchObject([{quote:'first point\nsecond point',comment:'Which first?'}]);
 // Taken back with /undo it is in the box as it was written: the words, and the cite as its tile.
 await expect(replies(page).last()).toContainText('Started there.',{timeout:20000}); await expect(page.locator('li[data-author=agent][data-reply]').last().getByRole('button',{name:'Regenerate'})).toHaveCount(1,{timeout:20000});
 // Typed until the list of commands knows it; the first Enter picks it, the second runs it.
 await expect(async()=>{ await box(page).fill('/undo'); await expect(page.getByRole('option',{name:/undo/}).first()).toBeVisible({timeout:3000}); }).toPass({timeout:30000});
 await box(page).press('Enter'); await expect(box(page)).toHaveValue('/undo '); await box(page).press('Enter');
 await expect(box(page)).toHaveValue('Start there',{timeout:20000});
 await expect(page.locator('.att')).toHaveCount(1); await expect(page.locator('.att')).toContainText('Which first?');
});
