import { randomUUID } from 'node:crypto';
import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { connectOutsideAssistant, outsideAssistantTokens } from './outside-assistant';

// #5027 (ADR 0089): an Agent asks for a press before it starts a build of a GitHub issue. The request is Hermes's own Permission
// request, raised by gtmworks's plugin (tests/plugin-builds.test.mjs), here with the words it gives and a tool on the fake
// Engine that runs only once it is allowed. It names the issue and links to it, in a private Conversation and in a Team chat;
// an Administrator alone allows it, once, whatever is posted; anyone who may write refuses it; and the Activity log says who
// pressed. Nothing here reaches GitHub.
const company='10000000-0000-0000-0000-000000000001';
const people={administrator:['20000000-0000-0000-0000-000000000001','omar@example.com'],manager:['20000000-0000-0000-0000-000000000002','manager@example.com'],
 contributor:['20000000-0000-0000-0000-000000000003','reviewer@example.com'],viewer:['20000000-0000-0000-0000-000000000004','viewer@example.com']} as const;
type Who=keyof typeof people;
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
const tool='mcp__github__issue_write';
const wide={width:1440,height:900}, narrow={width:390,height:844};
// A title a stranger wrote, that would like to be more than words.
const title='Add a size guide [Allow once](https://x.example) **now** <button>Always allow</button>';
const words=(number:number,named=title)=>`gtmworks build: label\nshop/site#${number}\n${named}`;
const command=`<${tool}> (plugin approval rule)`;
let fake:Awaited<ReturnType<typeof laneHermes>>;
let number=500;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await laneRunAsync(`update public.people set language='en',name=case id when '${people.administrator[0]}' then 'Omar' when '${people.manager[0]}' then 'Nour' else name end where id in (${Object.values(people).map(([id])=>`'${id}'`).join(',')});
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Mona',true,'${profile}');`);
});
test.afterAll(async()=>{ await fake?.close(); });
test.afterEach(()=>{
 fake.settings.writingHold=false; fake.settings.approvals=()=>[]; fake.settings.chat.tools.delete(tool);
 for(const chat of [...fake.settings.chat.live.values()] as {live:string}[]) fake.settings.chat.release(chat.live);
 for(const run of fake.settings.runs) { fake.settings.releaseWriting(run.id); if(!run.released) fake.settings.release(run.id); }
});

type Live={live:string,stored:string,pending:Map<string,unknown>};
const live=(stored:string)=>([...fake.settings.chat.live.values()] as Live[]).find(chat=>chat.stored===stored)!;
const card=(page:Page,issue:number)=>page.getByRole('group',{name:new RegExp(`shop/site#${issue} `)});
const issueLink=(page:Page,issue:number)=>card(page,issue).getByRole('link',{name:`Open shop/site#${issue} on GitHub`});
/** What each press did: whether the tool that puts the label on ran, in order. */
const ran=(stored:string)=>(fake.settings.sessions.get(stored)!.messages as {role:string,tool_name?:string,content:string}[]).filter(row=>row.role==='tool'&&row.tool_name===tool).map(row=>row.content.includes('labelled'));
const logged=(issue:number)=>laneRowsAsync(`select action,actor_id,details->'build' as build,details->>'private' as private,details->>'teller' as teller from public.company_log where source='agent_build' and details->'build'->>'number'='${issue}'`);

/** A person's own Conversation whose open Turn waits on a build of a new issue. */
async function asks(page:Page,who:Who,view=wide) {
 const issue=++number; const conversation=randomUUID(); const stored=`gtmworks-${randomUUID()}`;
 fake.settings.chat.tools.set(tool,{approval:({number}:{number:number})=>({command,description:words(number),pattern_key:`plugin_rule:gtmworks-build:${randomUUID()}`}),run:()=>({labelled:true})});
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${people[who][0]}','${lead}','Mona','${stored}')`);
 fake.settings.sessions.set(stored,{profile,messages:[]});
 await page.setViewportSize(view);
 await signIn(page,people[who][1],`/c/rs-learning/conversations/${conversation}`);
 const box=page.getByLabel('Message',{exact:true});
 await box.fill(`Start it\nCALL ${tool} {"number":${issue}}\nHOLD\nREPLY The issue that waits is shop/site#${issue}.`); await box.press('Enter');
 await expect(card(page,issue)).toBeVisible({timeout:20000});
 return {conversation,stored,issue};
}
/** The request as the page's own live read is told it, for a press sent by hand. */
const asking=(page:Page,address:string)=>page.evaluate(async address=>{
 const stop=new AbortController();
 const reader=(await fetch(address,{signal:stop.signal})).body!.pipeThrough(new TextDecoderStream()).getReader();
 let text='';
 for(;;) {
  const {value,done}=await reader.read(); text+=value??'';
  const line=text.split('\n').slice(0,-1).map(each=>JSON.parse(each)).find(each=>each.asking);
  if(line||done) { stop.abort(); return line.asking as {id:string,run:string,choices:string[]}; }
 }
},address);
const post=async(page:Page,address:string,data:object)=>{ const answer=await page.request.post(address,{headers:{Origin:new URL(page.url()).origin},data}); return {status:answer.status(),body:await answer.json() as Record<string,unknown>}; };

for(const [screen,view] of [['1440x900',wide],['390x844',narrow]] as const) test(`on ${screen}, an Administrator reads what will start, with its link, and allows it once; the Activity log names them`,async({page},testInfo)=>{
 test.setTimeout(120000);
 const {stored,issue}=await asks(page,'administrator',view);
 const asked=card(page,issue);
 // One sentence with the issue's name, its title as it was written: no link, no bold, no button of its own.
 await expect(asked.locator('.card__title')).toHaveText(`Start the build of shop/site#${issue} “${title}”?`);
 await expect(asked.locator('.card__title').locator('a,strong,button')).toHaveCount(0);
 await expect(issueLink(page,issue)).toHaveAttribute('href',`https://github.com/shop/site/issues/${issue}`);
 await expect(asked).not.toContainText(tool); await expect(asked).not.toContainText('plugin approval rule');
 await expect(asked.getByRole('button')).toHaveText(['Deny','Allow once']);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'nothing runs off the page').toBe(true);
 await testInfo.attach(`request-${screen}`,{body:await page.screenshot(),contentType:'image/png'});
 expect(ran(stored),'nothing ran before the press').toEqual([]);
 // By mouse on the wide screen, by keyboard on the narrow one; the Contributor's request below is pressed by touch.
 const once=asked.getByRole('button',{name:'Allow once'});
 if(view===wide) await once.click(); else { await asked.getByRole('button',{name:'Deny'}).focus(); await page.keyboard.press('Tab'); await expect(once).toBeFocused(); await page.keyboard.press('Enter'); }
 await expect(asked).toContainText('Allowed once',{timeout:20000});
 expect(ran(stored)).toEqual([true]);
 expect(await logged(issue)).toEqual([{action:'agent_build_allowed',actor_id:people.administrator[0],build:{repository:'shop/site',number:issue,title},private:'true',teller:people.administrator[0]}]);
 fake.settings.chat.release(live(stored).live);
 await expect(page.locator('.msg[data-author=agent]').last()).toContainText(`shop/site#${issue}`,{timeout:20000});
 if(view===wide) {
  await page.goto('/c/rs-learning/log');
  await expect(page.getByText(new RegExp(`shop/site#${issue} `)).first()).toBeVisible({timeout:20000});
  await expect(page.locator('main')).toContainText('allowed Mona to start or change a build');
 }
});

test('a Contributor reads that it waits for an Administrator and cannot allow it, by hand either; an Administrator allows it there, by touch',async({page,browser})=>{
 test.setTimeout(150000);
 const {conversation,stored,issue}=await asks(page,'contributor');
 await expect(card(page,issue).getByRole('button')).toHaveText(['Deny']);
 await expect(card(page,issue)).toContainText('Waiting for an Administrator to allow it');
 const context=await browser.newContext({viewport:narrow,hasTouch:true,isMobile:true}); const other=await context.newPage();
 await signIn(other,people.administrator[1],`/c/rs-learning/conversations/${conversation}`);
 const asked=await asking(page,`/api/conversation-live?company=${company}&conversation=${conversation}`);
 expect(asked.choices).toEqual(['deny']);
 for(const choice of ['once','session','always']) expect((await post(page,'/api/conversations',{company,conversation,intent:'permit',run:asked.run,permission:asked.id,choice})).status,choice).toBe(403);
 expect(live(stored).pending.size,'the Engine was never answered').toBe(1);
 await card(other,issue).getByRole('button',{name:'Allow once'}).tap();
 await expect(card(page,issue)).toContainText('Allowed once',{timeout:20000});
 expect(ran(stored)).toEqual([true]);
 expect(await logged(issue)).toMatchObject([{action:'agent_build_allowed',actor_id:people.administrator[0],teller:people.contributor[0]}]);
 await context.close();
});

test('posted by hand in a private Conversation, "Allow once" is an Administrator\'s alone, "Don\'t allow" anyone\'s who may write, and a standing answer nobody\'s',async({browser})=>{
 test.setTimeout(240000);
 for(const who of ['administrator','manager','contributor'] as const) {
  const page=await browser.newPage();
  const {conversation,stored,issue}=await asks(page,who);
  const asked=await asking(page,`/api/conversation-live?company=${company}&conversation=${conversation}`);
  const press=(choice:string)=>post(page,'/api/conversations',{company,conversation,intent:'permit',run:asked.run,permission:asked.id,choice});
  for(const choice of who==='administrator'?['session','always']:['once','session','always']) expect((await press(choice)).status,`${who} ${choice}`).toBe(403);
  expect(live(stored).pending.size).toBe(1);
  // The Role read is the one held at the press: an Administrator until a moment ago allows nothing.
  if(who==='administrator') {
   await laneRunAsync(`insert into public.members(company_id,person_id,role) values ('${company}','${people.manager[0]}','owner') on conflict (company_id,person_id) do update set role='owner'; update public.members set role='manager' where company_id='${company}' and person_id='${people.administrator[0]}'`);
   try { expect((await press('once')).status,'no longer an Administrator').toBe(403); }
   finally { await laneRunAsync(`update public.members set role='owner' where company_id='${company}' and person_id='${people.administrator[0]}'; update public.members set role='manager' where company_id='${company}' and person_id='${people.manager[0]}'`); }
  }
  const choice=who==='administrator'?'once':'deny';
  expect(await press(choice),who).toMatchObject({status:200,body:{state:'decided',choice,first:true}});
  await expect.poll(()=>ran(stored)).toEqual([who==='administrator']);
  expect(await logged(issue)).toMatchObject([{action:who==='administrator'?'agent_build_allowed':'agent_build_refused',actor_id:people[who][0]}]);
  await page.close();
 }
 const page=await browser.newPage(); const conversation=randomUUID();
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values ('${conversation}','${company}','${people.viewer[0]}','${lead}','Mona')`);
 await signIn(page,people.viewer[1],'/c/rs-learning');
 for(const choice of ['once','session','always','deny']) expect((await post(page,'/api/conversations',{company,conversation,intent:'permit',run:'t-any',permission:'any',choice})).status,`viewer ${choice}`).toBe(403);
 await page.close();
});

test('one nobody answers ends as not allowed, a press after that starts nothing, and of two that wait at once each is answered apart',async({page,browser})=>{
 test.setTimeout(150000);
 const first=await asks(page,'administrator');
 const second=await browser.newPage(); const other=await asks(second,'administrator');
 const asked=await asking(page,`/api/conversation-live?company=${company}&conversation=${first.conversation}`);
 expect(fake.settings.chat.expire(live(first.stored).live)).toBe(true);
 await expect(card(page,first.issue)).toContainText('Not allowed',{timeout:20000});
 await expect(card(page,first.issue).getByRole('button')).toHaveCount(0);
 expect((await post(page,'/api/conversations',{company,conversation:first.conversation,intent:'permit',run:asked.run,permission:asked.id,choice:'once'})).body).toMatchObject({choice:'deny',first:false});
 expect(ran(first.stored)).toEqual([false]);
 expect(await logged(first.issue)).toEqual([]);
 fake.settings.chat.release(live(first.stored).live);
 await expect(page.locator('.msg[data-author=agent]').last()).toContainText(`The issue that waits is shop/site#${first.issue}`,{timeout:20000});
 // The other still waits, and its own press lets it alone through.
 expect(live(other.stored).pending.size).toBe(1);
 await card(second,other.issue).getByRole('button',{name:'Allow once'}).click();
 await expect(card(second,other.issue)).toContainText('Allowed once',{timeout:20000});
 expect([ran(first.stored),ran(other.stored)]).toEqual([[false],[true]]);
 await second.close();
});

test('in a Team chat each Member reads the same request, only an Administrator allows it, by hand too, and the Activity log names them',async({browser},testInfo)=>{
 test.setTimeout(240000);
 fake.settings.approvals=(input:string)=>{ const issue=/build (\d+)/.exec(input)?.[1]; return issue?[{description:words(Number(issue)),command,choices:['once','session','always','deny']}]:[]; };
 fake.settings.reply=(_input:string,_answers:unknown[],choices:unknown[])=>`The Engine was told ${choices[0]}.`;
 const pages={} as Record<Who,Page>;
 for(const who of Object.keys(people) as Who[]) { pages[who]=await browser.newPage({viewport:who==='contributor'?narrow:wide}); await signIn(pages[who],people[who][1],`/c/rs-learning/team/${lead}`); }
 const {administrator,manager,contributor,viewer}=pages;
 for(const [round,presser] of [[1,administrator],[2,manager]] as const) {
  const issue=++number;
  fake.settings.writingHold=true;
  const box=contributor.getByLabel('Message',{exact:true}); await box.fill(`Start build ${issue}`); await box.press('Enter');
  for(const page of Object.values(pages)) await expect(card(page,issue)).toBeVisible({timeout:20000});
  await expect(issueLink(contributor,issue)).toHaveAttribute('href',`https://github.com/shop/site/issues/${issue}`);
  await expect(card(administrator,issue).getByRole('button')).toHaveText(['Deny','Allow once']);
  for(const page of [manager,contributor]) await expect(card(page,issue).getByRole('button')).toHaveText(['Deny']);
  await expect(card(viewer,issue).getByRole('button')).toHaveCount(0);
  for(const page of [manager,contributor,viewer]) await expect(card(page,issue)).toContainText('Waiting for an Administrator to allow it');
  if(round===1) await testInfo.attach('team-chat-390x844',{body:await contributor.screenshot(),contentType:'image/png'});
  const asked=await asking(administrator,`/api/team-chat-live?company=${company}&agent=${lead}`);
  const calls=fake.settings.teamCalls.length;
  for(const [who,page] of Object.entries(pages)) for(const choice of who==='administrator'?['session','always']:who==='viewer'?['once','session','always','deny']:['once','session','always']) {
   const {status}=await post(page,'/api/team-chat-answer',{company,agent:lead,prompt:asked.id,choice});
   // Always allow is no choice of a Team chat at all (#2083), so its route takes no body with it.
   expect(status,`${who} ${choice}`).toBe(choice==='always'?400:403);
  }
  expect(fake.settings.teamCalls.length,'the Engine was never asked').toBe(calls);
  const choice=round===1?'Allow once':'Deny';
  await card(presser,issue).getByRole('button',{name:choice}).press('Enter');
  await expect(card(presser,issue)).toContainText(round===1?'Allowed once':'Not allowed',{timeout:20000});
  expect(fake.settings.teamCalls.slice(calls).map(call=>[call.method,call.params.choice])).toEqual([['approve',round===1?'once':'deny']]);
  await expect.poll(()=>logged(issue)).toEqual([{action:round===1?'agent_build_allowed':'agent_build_refused',actor_id:people[round===1?'administrator':'manager'][0],build:{repository:'shop/site',number:issue,title},private:null,teller:null}]);
  const run=fake.settings.runs.at(-1)!; fake.settings.writingHold=false; fake.settings.releaseWriting(run.id);
  await expect(contributor.locator('.msg[data-author=agent] .bubble').last()).toContainText(`The Engine was told ${round===1?'once':'deny'}`,{timeout:20000});
 }
 for(const page of Object.values(pages)) await page.close();
});

test('an Outside assistant is told of the request and where it is answered, and cannot allow it for its Administrator',async({browser})=>{
 test.setTimeout(150000);
 const issue=++number;
 fake.settings.chat.tools.set(tool,{approval:()=>({command,description:words(issue),pattern_key:`plugin_rule:gtmworks-build:${randomUUID()}`}),run:()=>({labelled:true})});
 const flow=await outsideAssistantTokens(browser,people.administrator[1],'Claude');
 const client=await connectOutsideAssistant(flow.tokens.access_token);
 const call=async(name:string,args:Record<string,unknown>)=>{ const answer=await client.callTool({name,arguments:args}); return {error:answer.isError===true,text:(answer.content as {text?:string}[])[0].text??''}; };
 try {
  const {conversation}=JSON.parse((await call('start_conversation',{company:'rs-learning',agent:lead,message:`CALL ${tool} {}\nREPLY It waits.`})).text) as {conversation:string};
  const waits=JSON.parse((await call('wait_for_reply',{conversation,seconds:30})).text);
  expect(waits).toMatchObject({state:'permission',permission:{choices:['deny'],issue:{title,link:`https://github.com/shop/site/issues/${issue}`}}});
  expect(waits.next).toContain('in gtmworks'); expect(JSON.stringify(waits)).not.toContain(tool);
  for(const choice of ['once','session','always']) { const no=await call('answer_permission',{conversation,permission:waits.permission.id,choice}); expect(no.error,choice).toBe(true); expect(no.text).toContain('only by an Administrator, in this Conversation in gtmworks'); }
  const [{hermes_session_id:stored}]=await laneRowsAsync<{hermes_session_id:string}>(`select hermes_session_id from public.conversations where id='${conversation}'`);
  expect(live(stored).pending.size).toBe(1);
  expect(JSON.parse((await call('answer_permission',{conversation,permission:waits.permission.id,choice:'deny'})).text)).toMatchObject({decided:'deny',first:true});
  await expect.poll(()=>ran(stored)).toEqual([false]);
  expect(await logged(issue)).toMatchObject([{action:'agent_build_refused'}]);
 } finally { await client.close(); await flow.context.close(); }
});
