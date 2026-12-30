import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { connectOutsideAssistant, outsideAssistantTokens } from './outside-assistant';

// #1031 (spec #1017, ADR 0037 item 6): Agents message each other from their team chats with the Engine's own
// message_agent, and the team sees both sides. The fake Engine plays the exchange the probe of #969 measured
// (tests/fake-hermes.mjs messageAsks): the ask and the tool's answer in the asking Agent's chat, the message under the
// Engine's head and its reply in the other Agent's chat (made by the Engine if it had none), and the reply back in the
// asking Agent's chat as a process notice, which the Engine has that Agent answer by itself (since v1.1.0, #4864). No wrapper or head of the Engine's is ever drawn.
const query=(sql:string)=>laneRunAsync(sql);
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const mainProfile=`co-${company.replaceAll('-','')}`;
const profileOf=(id:string)=>id===mona?mainProfile:`ag-${id.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;
let mona=''; let reach=''; let nour=''; let karim='';
// #3548: a reply of many lines, its Arabic escaped in the Engine's notice.
const longReply=Array.from({length:24},(_,n)=>`مصدر ${n+1}: ${n+3} ليدز «اتراجعت» ومطابقة للتقرير.`).join('\n');
const chatOf=(agent:string)=>fake.settings.botChats.get(profileOf(agent));
// The Runs gtmworks started in an Agent's chat: the ones a person's message starts, and none for a reply that comes back.
const runsIn=(agent:string)=>fake.settings.runs.filter(run=>run.sessionId===chatOf(agent)?.id);
const send=async(page:Page,text:string)=>{ const box=page.getByLabel('Message',{exact:true}); await box.fill(text); await box.press('Enter'); };
// Nothing of the Engine's own wrapping reaches the page: its head, its process notice, its tool answer, or the words gtmworks woke it with before v1.1.0.
const noWrapper=async(page:Page)=>{
 for(const text of ['Message from 🤖','[IMPORTANT','Background process','dm_delivery','fanout','delivery_id','"status"','[gtmworks]','carry on with it']) await expect(page.locator('main .turns')).not.toContainText(text);
};

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 await query(`update public.people set name='Omar',language='en' where id='${omar}'`);
 await query(`update public.hermes_agents set is_default=false where company_id='${company}' and is_default`);
 await query(`insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','co-${company.replaceAll('-','')}',true)
  on conflict (company_id) do update set tools_confirmed=true,tools_pending=false`);
 mona=randomUUID(); reach=randomUUID(); nour=randomUUID(); karim=randomUUID();
 // Agents each on its own Engine profile, the main one shown to every Member and the others shown to the Owner.
 await query(`do $$ begin
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${reach}','${company}',true),('${nour}','${company}',true),('${karim}','${company}',true);
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
   ('${mona}','${company}','${randomUUID()}','Mona',true,'${profileOf(mona)}'),
   ('${reach}','${company}','${randomUUID()}','Reach',false,'${profileOf(reach)}'),
   ('${nour}','${company}','${randomUUID()}','Nour',false,'${profileOf(nour)}'),
   ('${karim}','${company}','${randomUUID()}','Karim',false,'${profileOf(karim)}');
 end $$;`);
 for(const agent of [mona,reach,nour,karim]) fake.settings.profiles.set(profileOf(agent),{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.livePace=10;
 fake.settings.messageAsks=input=>input.includes('Ask Nobody alone')?{target:'Nobody',message:'Are you there?'}
  :input.includes('Ask Nobody and Reach')?{target:`Nobody, ${profileOf(reach)}`,message:'Who is on today?'}
  :input.includes('Ask all three')?{target:[reach,nour,karim].map(profileOf).join(', '),message:'What is live now?'}
  :input.includes('Ask Reach in full')?{target:profileOf(reach),message:'Every lead this week, by source.'}
  :input.includes('Ask Reach')?{target:profileOf(reach),message:'How many leads came in this week?'}
  :input.includes('Ask the root')?{target:'hermes',message:'Ping from Mona.'}:null;
 fake.settings.messageAgentReply=(message,target)=>target==='default'?'Pong.':message==='What is live now?'?`**${target===profileOf(reach)?'Two campaigns':'Five posts'}** are live.`:message.startsWith('Every lead')?longReply:'42 leads came in.';
 fake.settings.reply=(input:string)=>input.startsWith('[IMPORTANT: Background process')?'Reach says 42 leads: I will plan the week with that.':'I asked.';
});
test.afterAll(async()=>{ await fake?.close(); });

test('an Agent messages another from its team chat: both chats show both sides, and the asking Agent carries on once',async({page})=>{
 test.setTimeout(180000);
 await signIn(page,'omar@example.com',`/c/rs-learning/team/${mona}`);
 await expect(page.locator('main .chat__h').filter({hasText:'Team chat with Mona'})).toBeVisible();
 await send(page,'Ask Reach for the leads');
 // Mona's own message to Reach, under Mona's name, sent to Reach; then Reach's reply with Reach's face and name.
 const asked=page.locator('.msg[data-kind=toAgent]');
 await expect(asked).toHaveCount(1,{timeout:20000});
 await expect(asked.locator('.sender bdi').first()).toHaveText('Mona');
 await expect(asked.locator('.sender__to')).toHaveText('to Reach');
 await expect(asked.locator('.bubble')).toHaveText('How many leads came in this week?');
 const answered=page.locator('.msg[data-kind=fromAgent]');
 await expect(answered).toHaveCount(1,{timeout:20000});
 await expect(answered.locator('.sender bdi').first()).toHaveText('Reach');
 await expect(answered.locator('.sender .face')).toHaveAttribute('data-agent',reach);
 await expect(answered.locator('.sender__to')).toHaveText('to Mona');
 await expect(answered.locator('.bubble')).toHaveText('42 leads came in.');
 // Mona carries on with it by herself, once, under the reply, with no Run of gtmworks's.
 await expect(page.locator('.msg[data-author=agent] .bubble').last()).toContainText('I will plan the week with that',{timeout:20000});
 await noWrapper(page);
 await page.reload();
 await expect(page.locator('.msg[data-kind=fromAgent] .bubble')).toHaveText('42 leads came in.');
 await expect(page.locator('.msg[data-author=agent] .bubble').filter({hasText:'I will plan the week with that'})).toHaveCount(1);
 expect(runsIn(mona).length).toBe(1);
 await noWrapper(page);
 // Reach's own team chat, which the Engine made for the message: Mona's message with Mona's face and name, to Reach,
 // then Reach's reply under its own name.
 await page.goto(`/c/rs-learning/team/${reach}`);
 await expect(page.locator('main .chat__h').filter({hasText:'Team chat with Reach'})).toBeVisible();
 const from=page.locator('.msg[data-kind=fromAgent]');
 await expect(from).toHaveCount(1);
 await expect(from.locator('.sender bdi').first()).toHaveText('Mona');
 await expect(from.locator('.sender .face')).toHaveAttribute('data-agent',mona);
 await expect(from.locator('.sender__to')).toHaveText('to Reach');
 await expect(from.locator('.bubble')).toHaveText('How many leads came in this week?');
 await expect(page.locator('.msg[data-author=agent]').last().locator('.bubble')).toHaveText('42 leads came in.');
 await expect(page.locator('.msg[data-author=agent]').last().locator('.sender bdi').first()).toHaveText('Reach');
 await noWrapper(page);
 expect(runsIn(reach)).toEqual([]);
});

test('a message to the Engine\'s root profile, and its reply, are plain lines naming that profile in the sender\'s chat',async({page})=>{
 test.setTimeout(180000);
 await signIn(page,'omar@example.com',`/c/rs-learning/team/${mona}`);
 await send(page,'Ask the root for a ping');
 const to=page.locator('.note[data-kind=profileTo]');
 await expect(to).toHaveCount(1,{timeout:20000});
 await expect(to).toHaveText('To @hermes Ping from Mona.');
 const reply=page.locator('.note[data-kind=profileReply]');
 await expect(reply).toHaveCount(1,{timeout:20000});
 await expect(reply).toHaveText('Reply from @hermes Pong.');
 // The root's reply carries Mona on as any other's does.
 await expect(page.locator('.msg[data-author=agent] .bubble').filter({hasText:'I will plan the week with that'})).toHaveCount(2,{timeout:20000});
 await noWrapper(page);
});

test('a reply too long for the Engine\'s notice is drawn whole, once, on the web and to an Outside assistant, and never as undelivered',async({page,browser})=>{
 test.setTimeout(180000);
 await signIn(page,'omar@example.com',`/c/rs-learning/team/${mona}`);
 await send(page,'Ask Reach in full for the leads');
 const reply=page.locator('.msg[data-kind=fromAgent]').filter({hasText:'مصدر 24'});
 await expect(reply).toHaveCount(1,{timeout:20000});
 await expect(reply.locator('.sender bdi').first()).toHaveText('Reach');
 await expect(reply.locator('.sender__to')).toHaveText('to Mona');
 // The bubble draws each line of the reply as its own paragraph.
 await expect(reply.locator('.bubble')).toHaveText(longReply.replaceAll('\n',''));
 await expect(page.locator('[data-kind=undelivered], [data-kind=replyUnread]')).toHaveCount(0);
 await noWrapper(page);
 await expect(page.locator('main .turns')).not.toContainText('INTERNAL NOTIFICATION');
 // Read through the Outside assistant's read_team_chat, the same reply once, attributed, and no line calling it undelivered.
 const flow=await outsideAssistantTokens(browser,'omar@example.com','Claude');
 const client=await connectOutsideAssistant(flow.tokens.access_token);
 try {
  const result=await client.callTool({name:'read_team_chat',arguments:{company:'rs-learning',agent:mona}});
  const text=(result.content as Array<{type:string,text?:string}>).find(part=>part.type==='text')?.text||'';
  expect(result.isError,text).toBeFalsy();
  const messages=JSON.parse(text).messages as Array<{kind?:string,body:string,author_name:string,to?:string}>;
  expect(messages.filter(message=>message.body===longReply)).toEqual([expect.objectContaining({kind:'fromAgent',author_name:'Reach',to:'Mona'})]);
  expect(messages.filter(message=>message.kind==='undelivered'||message.kind==='replyUnread')).toEqual([]);
  expect(messages.filter(message=>'steps' in message)).toEqual([]);
  for(const raw of ['[IMPORTANT','INTERNAL NOTIFICATION','dm_delivery']) expect(text).not.toContain(raw);
 } finally { await client.close(); await flow.context.close(); }
 // Reach's own chat holds its reply once, under its own name.
 await page.goto(`/c/rs-learning/team/${reach}`);
 await expect(page.locator('.msg[data-author=agent] .bubble').filter({hasText:'مصدر 24'})).toHaveCount(1);
});

test('several Agents asked at once are named one by one, and each reply is its own message under its Agent\'s face and name',async({page})=>{
 test.setTimeout(180000);
 fake.settings.messageAgentOutcome=target=>target===profileOf(nour)?{status:'pending',error:'No outcome within the bound.'}:null;
 await signIn(page,'omar@example.com',`/c/rs-learning/team/${mona}`);
 await send(page,'Ask all three what is live');
 const asked=page.locator('.msg[data-kind=toAgent]').filter({hasText:'What is live now?'});
 await expect(asked).toHaveCount(3,{timeout:20000});
 await expect(asked.locator('.sender__to')).toHaveText(['to Reach','to Nour','to Karim']);
 const replies=page.locator('.msg[data-kind=fromAgent]').filter({hasText:'are live.'});
 await expect(replies).toHaveCount(2,{timeout:20000});
 await expect(replies.locator('.sender__to')).toHaveText(['to Mona','to Mona']);
 for(const [at,[agent,name,words]] of [[reach,'Reach','Two campaigns'],[karim,'Karim','Five posts']].entries()) {
  await expect(replies.nth(at).locator('.sender bdi').first()).toHaveText(name);
  await expect(replies.nth(at).locator('.sender .face')).toHaveAttribute('data-agent',agent);
  await expect(replies.nth(at).locator('.bubble')).toHaveText(`${words} are live.`);
  await expect(replies.nth(at).locator('.bubble strong')).toHaveText(words);
 }
 await expect(page.locator('.note[data-kind=noReply]')).toHaveText(['Nour did not answer.']);
 await noWrapper(page);
 // Answering the second reply answers that one alone.
 await replies.nth(1).hover();
 await replies.nth(1).getByRole('button',{name:'Reply',exact:true}).click();
 await send(page,'Which five?');
 const sent=page.locator('.msg[data-author=person]').last();
 await expect(sent).toContainText('Which five?');
 await expect(sent).toContainText('Karim');
 await expect(sent).toContainText('Five posts are live.');
});

test('a message the Engine refused to send says it was not delivered, alone and beside one that went',async({page})=>{
 test.setTimeout(180000);
 fake.settings.messageAgentRefuses=target=>target==='Nobody'?'No teammate named \'Nobody\' on this install.':null;
 await signIn(page,'omar@example.com',`/c/rs-learning/team/${mona}`);
 await send(page,'Ask Nobody alone');
 const undelivered=page.locator('.note[data-kind=undelivered]');
 await expect(page.locator('.note[data-kind=profileTo]').filter({hasText:'Are you there?'})).toHaveCount(1,{timeout:20000});
 await expect(undelivered).toHaveText(['The message to @Nobody was not delivered.']);
 await send(page,'Ask Nobody and Reach');
 await expect(page.locator('.msg[data-kind=toAgent]').filter({hasText:'Who is on today?'}).locator('.sender__to')).toHaveText(['to Reach'],{timeout:20000});
 await expect(page.locator('.msg[data-kind=fromAgent]').filter({hasText:'42 leads came in.'}).last()).toBeVisible({timeout:20000});
 await expect(undelivered).toHaveCount(2);
 await noWrapper(page);
 await page.reload();
 await expect(undelivered).toHaveCount(2);
});
