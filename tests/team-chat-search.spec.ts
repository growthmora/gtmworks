import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #5082: a Member finds words another Member and the Agent said in a Team chat and opens the chat at the message, from far back, on
// a phone, a tablet and a computer, with long Arabic and English names. Which messages are found and for whom, one by one, is
// tests/team-chat-search.test.mjs; the arrival's own rules are tests/components/team-chat-arrive.test.tsx.
const company='10000000-0000-0000-0000-000000000001';
const manager='20000000-0000-0000-0000-000000000002', contributor='20000000-0000-0000-0000-000000000003';
const lead=randomUUID(), writer=randomUUID(), profile=`ag-${lead.replaceAll('-','')}`, writers=`ag-${writer.replaceAll('-','')}`;
const longNames={person:'عبد الرحمن محمد عبد العزيز الشرقاوي المنصوري',agent:'Seasonal Campaigns and Partnerships Planning Lead for the Region'};
const started=Math.floor(Date.now()/1000)-400*60; const delivery=randomUUID().replaceAll('-','');
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.use({actionTimeout:15000,deviceScaleFactor:2});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 // The words are the third and the fourth message of 200; the page opens on the newest.
 const messages=Array.from({length:200},(_,at)=>({role:at%2?'assistant':'user',finish_reason:at%2?'stop':undefined,timestamp:started+at*60,message_uid:`uid-${at}`,
  platform_message_id:at%2?undefined:`bot:${at===2?delivery:randomUUID().replaceAll('-','')}`,
  content:at===2?'Message from Sara: which heron fits the launch poster?':at===3?`${'A long answer first. '.repeat(120)}\n\nالشعار فيه **heron** أزرق و heron أبيض`:at%2?`Reply ${at}`:`Message from Sara: note ${at}`}));
 for(const [name,chat,said] of [[profile,'chat-lead',messages],[writers,'chat-writer',[{role:'user',content:'Message from Sara: the secret heron',platform_message_id:`bot:${'c'.repeat(32)}`,timestamp:started,message_uid:'w-1'}]]] as [string,string,Record<string,unknown>[]][]) {
  fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  fake.settings.botChats.set(name,{id:chat,title:'Bot Chat'}); fake.settings.sessions.set(chat,{profile:name,started_at:started,messages:said});
 }
 await laneRunAsync(`do $$ begin
  update public.people set name='${longNames.person}' where id='${manager}';
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','${longNames.agent}',false,'${profile}'),('${writer}','${company}','${randomUUID()}','Writer',false,'${writers}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','co-${company.replaceAll('-','')}',true) on conflict (company_id) do update set tools_confirmed=true,tools_pending=false;
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${lead}','${company}',true),('${writer}','${company}',true);
  insert into public.team_chat_writers(company_id,agent_id,delivery_id,person_id) values ('${company}','${lead}','${delivery}','${manager}');
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${contributor}','${lead}'),('${company}','${contributor}','${writer}') on conflict do nothing;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

async function search(page:Page,words:string) {
 await page.keyboard.press('Control+k');
 await expect(page.getByRole('dialog',{name:'Search'}),'the Search box opens on Ctrl K').toBeVisible();
 await page.getByRole('combobox',{name:'Search'}).fill(words);
 return page.getByRole('group',{name:'In messages'});
}
const lit=(page:Page)=>page.evaluate(()=>[...(CSS.highlights.get('gw-cited')??[])].map(range=>(range as Range).toString()).join(' '));

for(const [width,height] of [[1440,900],[900,900],[390,844]] as const) {
 test(`at ${width} px a word said long ago in a Team chat is found, and its row opens the chat at the message`,async({page})=>{
  test.setTimeout(90000);
  await mkdir('test-results/screenshots',{recursive:true});
  await page.setViewportSize({width,height});
  await signIn(page,'reviewer@example.com','/c/rs-learning/home');
  const group=await search(page,'heron');
  const rows=group.getByRole('option').filter({hasText:longNames.agent});
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({hasText:'which heron fits the launch poster?'})).toContainText('Team chat');
  await expect(rows.filter({hasText:'which heron fits the launch poster?'})).toContainText(longNames.person);
  // Nothing runs out of the row, whatever the names' lengths, and the word found is in sight.
  const drawn=await rows.evaluateAll(all=>all.map(row=>{ const inside=row.getBoundingClientRect(); const parts=[...row.querySelectorAll('.pal__kind,time,.pal__said bdi')].map(part=>part.getBoundingClientRect());
   return {fits:parts.every(part=>part.left>=inside.left-1&&part.right<=inside.right+1),
    // The row marks the word found (#5174), so the mark is what is measured, against the line that may cut it.
    ...(()=>{ const mark=row.querySelector('.pal__d bdi:last-child mark'); if(!mark) return {marked:null,word:false}; const found=mark.getBoundingClientRect(), seen=mark.parentElement!.getBoundingClientRect(); return {marked:mark.textContent,word:found.width>0&&found.left>=seen.left-1&&found.right<=seen.right+1}; })()}; }));
  for(const row of drawn) { expect(row.fits).toBe(true); expect(row.marked,'the word found is marked').toBe('heron'); expect(row.word,'the word found is in sight').toBe(true); }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:`test-results/screenshots/team-chat-search-${width}.png`});
  await expect(rows.filter({hasText:'أزرق'})).not.toContainText('**');
  await rows.filter({hasText:'أزرق'}).click();
  await expect(page.getByRole('dialog',{name:'Search'})).toBeHidden();
  const said=page.locator('li[data-reply]').filter({has:page.locator('.bubble--agent',{hasText:'أزرق'})});
  await expect(said).toHaveAttribute('data-cited','',{timeout:30000});
  expect(await lit(page)).toBe('heron');
  await expect(said.locator('strong')).toBeInViewport();
  await page.screenshot({path:`test-results/screenshots/team-chat-message-${width}.png`});
  await expect(page).toHaveURL(new RegExp(`/c/rs-learning/team/${lead}$`));
  // The chat is open: another of its results goes to its own message.
  await (await search(page,'poster')).getByRole('option').first().click();
  await expect(page.locator('li[data-prompt] .bubble--user').filter({hasText:'which heron fits'})).toBeInViewport();
 });
}

test('an Agent a person lost sight of is in no result, and a message that is gone says so with its chat open',async({page})=>{
 test.setTimeout(90000);
 await signIn(page,'reviewer@example.com','/c/rs-learning/home');
 const found=(await search(page,'heron')).getByRole('option');
 await expect(found.filter({hasText:'the secret heron'})).toHaveCount(1);
 await laneRunAsync(`delete from public.member_agent_access where person_id='${contributor}' and agent_id='${writer}'`);
 await page.reload();
 const left=(await search(page,'heron')).getByRole('option');
 await expect(left).toHaveCount(2);
 await expect(page.getByRole('dialog',{name:'Search'})).not.toContainText(/secret|Writer/);
 await page.goto(`/c/rs-learning/team/${lead}?message=999999`);
 await expect(page.getByText('That message is no longer in this chat.')).toBeVisible({timeout:30000});
 await expect(page.locator('li[data-reply]').last()).toContainText('Reply 199');
 await expect(page).toHaveURL(new RegExp(`/c/rs-learning/team/${lead}$`));
});
