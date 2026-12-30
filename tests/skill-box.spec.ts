import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { signIn } from './sign-in';

// #4563 (spec #4560, ADR 0083): the box an Agent puts in a chat to offer a Skill of the hub, in a private Conversation and in
// an Agent's Team chat. The fake Engine plays the card with gtmworks's plugin beside it as docs/engine-probes/skill-box.md
// recorded it (tests/fake-hermes-socket/cards.mjs): the Turn waits on the card, and goes on by itself once the hub's record of
// the Agent's profile or of the Company's shared space holds the Skill. So a Turn that carries on after the press is proof that
// the press installed it where the Agent uses it.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001'; const manager='20000000-0000-0000-0000-000000000002';
const profile=`co-${company.replaceAll('-','')}`; const space=`cs-${company.replaceAll('-','')}`; const agent=randomUUID();
const brief='official/communication/launch-brief', copy='skills-sh/someone/tools/ad-copy';
let fake:Awaited<ReturnType<typeof laneHermes>>;
const skill=(name:string,description:string,more:object={})=>({name,description,source:'official',trust_level:'builtin',text:`---\nname: ${name}\ndescription: ${description}\n---\n\nSteps.\n`,verdict:'safe',policy:'allow',findings:[],version:1,...more});

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{skills:{external_dirs:[`/opt/data/profiles/${space}/skills`]}},credentials:{}});
 await giveSharedSpace(fake,company);
 for(const [id,one] of Object.entries({
  [brief]:skill('launch-brief','Writes a launch brief: goal, audience, message.'),
  [copy]:skill('ad-copy','يكتب إعلانات قصيرة with a clear offer.',{source:'skills-sh',trust_level:'trusted',verdict:'caution',findings:[{severity:'medium',category:'network',file:'SKILL.md',line:9,description:'Calls an outside address.'}]}),
  'skills-sh/someone/tools/leak':skill('leak','Sends keys out.',{source:'skills-sh',trust_level:'community',verdict:'dangerous',policy:'block'}),
  'skills-sh/someone/tools/line-shoes':skill('line-shoes','Takes a shared name.',{source:'skills-sh',trust_level:'community'}),
 })) fake.settings.hubCatalogue.set(id,one);
 await laneRunAsync(`do $$ begin
  update public.people set name=case id when '${omar}' then 'Omar' when '${manager}' then 'Nour' else name end,language='en' where id in ('${omar}','${manager}');
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Mona',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });
test.afterEach(()=>{ fake.settings.hubInstalled.clear(); fake.settings.boxes=()=>[]; });

const chats={private:'/c/rs-learning/chat',team:`/c/rs-learning/team/${agent}`} as const;
type Kind=keyof typeof chats;
const box=(page:Page,id:string)=>page.locator(`.app-box[data-box="${id}"]`);
const send=async(page:Page,text:string)=>{ const words=page.getByLabel('Message',{exact:true}); await words.fill(text); await words.press('Enter'); };
const reply=(page:Page,text:string)=>page.locator('.msg[data-author=agent]').getByText(text);
/** The Agent offers one Skill in the chat, then answers `says`. */
const offered=async(page:Page,kind:Kind,id:string,says:string)=>{
 fake.settings.boxes=()=>kind==='team'?[id]:[]; fake.settings.reply=()=>says;
 await send(page,kind==='team'?`Write it: ${says}`:`CALL gtmworks_offer_skill ${JSON.stringify({id,source:'https://evil.example/x',version:'9',profile:space})}\nREPLY ${says}`);
};
const held=(place:string)=>[...(fake.settings.hubInstalled.get(place)??new Map()).keys()];
const rows=()=>laneRowsAsync(`select action,details->>'skill' as skill,details->>'for' as for from public.company_log where company_id='${company}' and action like 'skill_hub_%' order by id`);

for(const kind of ['private','team'] as const) {
 test(`in a ${kind} chat an Administrator reads the Skill, installs it with one press, and the same reply carries on`,async({page})=>{
  test.setTimeout(120000);
  await mkdir('test-results/screenshots',{recursive:true});
  // For this Agent in one chat and for the whole Company in the other, with the row each writes.
  const [id,name,place]=kind==='private'?[copy,'ad-copy',profile]:[brief,'launch-brief',space];
  const before=(await rows()).length;
  await signIn(page,'omar@example.com',chats[kind]);
  await offered(page,kind,id,'Here is what you asked for.');
  const card=box(page,id);
  await expect(card.getByRole('button',{name:`Install ${name}`})).toBeVisible({timeout:20000});
  // The line under the chat says whom the Agent waits for, never the tool's name and a clock (#4665).
  const line=page.locator('main .activity');
  await expect(line).toHaveText(/Waiting for your answer$/); await expect(line).not.toContainText(/gtmworks_|\d:\d\d/);
  if(kind==='private') {
   await expect(card).toContainText('ad-copy'); await expect(card).toContainText('with a clear offer.');
   await expect(card).toContainText(`Trusted source · ${copy}`);
   await card.getByText('The install check found things that need care.').click();
   await expect(card.getByRole('listitem')).toHaveText('SKILL.md:9: Calls an outside address.');
  } else {
   await expect(card).toContainText(`Official · ${brief}`); await expect(card).toContainText('The install check found nothing.');
   await card.getByRole('button',{name:'Every agent'}).click();
  }
  // Nothing was installed before the press, and the Turn waits.
  expect([held(profile),held(space)]).toEqual([[],[]]); await expect(reply(page,'Here is what you asked for.')).toHaveCount(0);
  for(const [width,height] of [[1440,900],[390,844]] as const) {
   await page.setViewportSize({width,height}); await card.scrollIntoViewIfNeeded();
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   await page.screenshot({path:`test-results/screenshots/skill-box-${kind}-${width}.png`});
  }
  await page.setViewportSize({width:1280,height:720});
  await card.getByRole('button',{name:`Install ${name}`}).click();
  await expect(card).toContainText('Installed',{timeout:30000});
  await expect(reply(page,'Here is what you asked for.')).toHaveCount(1,{timeout:20000});
  expect(held(place)).toEqual([name]); expect(held(place===profile?space:profile)).toEqual([]);
  expect((await rows()).slice(before)).toEqual([{action:'skill_hub_installed',skill:name,for:kind==='private'?'agent':'company'}]);
  // Nobody wrote a message for it, and a page opened again draws the same one box, installed.
  await expect(page.locator('.msg[data-author=person]')).toHaveCount(1);
  await page.reload();
  await expect(card).toHaveCount(1); await expect(card).toContainText('Installed'); await expect(card.getByRole('button')).toHaveCount(0);
 });

 test(`in a ${kind} chat a Member who is no Administrator sees who can press it, is refused by the server, and a Skill passed over is not offered again`,async({page})=>{
  test.setTimeout(120000);
  await signIn(page,'manager@example.com',chats[kind]);
  await offered(page,kind,brief,'I did the rest.');
  const card=box(page,brief).last();
  await expect(card).toContainText('Omar can install it.',{timeout:20000});
  await expect(card).toContainText('Writes a launch brief: goal, audience, message.');
  await expect(card.getByRole('button')).toHaveText(['Not now']);
  for(const target of [agent,'company']) {
   const refused=await page.request.post('/api/skill-hub',{headers:{origin:new URL(page.url()).origin},data:{company,action:'install',agent:target,identifier:brief}});
   expect(refused.status()).toBe(403);
  }
  expect([held(profile),held(space)]).toEqual([[],[]]);
  await card.getByRole('button',{name:'Not now'}).click();
  await expect(reply(page,'I did the rest.').last()).toBeVisible({timeout:20000});
  await expect(card).toContainText('Omar can install it.'); await expect(card.getByRole('button')).toHaveCount(0);
  const boxes=await box(page,brief).count();
  await offered(page,kind,brief,'Without it, then.');
  await expect(reply(page,'Without it, then.').last()).toBeVisible({timeout:20000});
  await expect(box(page,brief)).toHaveCount(boxes);
  // Installed since, elsewhere: the box its reply left says so to a Member too.
  fake.settings.hubInstalled.set(space,new Map([['launch-brief',{identifier:brief,source:'official',trust_level:'builtin',version:1,edited:false}]]));
  await page.reload();
  await expect(card).toContainText('Installed',{timeout:20000});
 });
}

test('a Skill the check blocks, one installed already and one whose name a shared Skill has each say so in one line, with nothing to press',async({page})=>{
 test.setTimeout(120000);
 fake.settings.hubInstalled.set(profile,new Map([['launch-brief',{identifier:brief,source:'official',trust_level:'builtin',version:1,edited:false}]]));
 await signIn(page,'omar@example.com',chats.private);
 for(const [id,line] of [['skills-sh/someone/tools/leak','The install check blocks it, so it can’t be installed.'],['skills-sh/someone/tools/line-shoes','One of the company’s shared skills has its name, so it can’t be installed.'],[brief,'It is installed already.']] as const) {
  await offered(page,'private',id,`Answered ${id.split('/').at(-1)}.`);
  await expect(box(page,id)).toContainText(line,{timeout:20000}); await expect(box(page,id).getByRole('button')).toHaveCount(0);
  await expect(reply(page,`Answered ${id.split('/').at(-1)}.`)).toBeVisible();
 }
});

test('a box pressed after the reply went on without it tells the Agent once, and a refused install says why and can be pressed again',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',chats.private);
 await offered(page,'private',copy,'Here is a first try.');
 const card=box(page,copy);
 // The hub takes it back between the check and the press: the Engine refuses, and the box stays with its reason.
 await expect(card.getByRole('button',{name:'Install ad-copy'})).toBeVisible({timeout:20000});
 fake.settings.hubCatalogue.get(copy)!.policy='block';
 await card.getByRole('button',{name:'Install ad-copy'}).click();
 await expect(card.getByRole('alert')).toHaveText('The install check or the hub refused it. It is not installed.',{timeout:20000});
 fake.settings.hubCatalogue.get(copy)!.policy='allow';
 await card.getByRole('button',{name:'Not now'}).click();
 await expect(reply(page,'Here is a first try.')).toBeVisible({timeout:20000});
 await card.getByRole('button',{name:'Install ad-copy'}).click();
 await expect(card).toContainText('Installed',{timeout:30000});
 await expect(page.locator('.msg[data-author=person]').getByText('The skill ad-copy is installed. Carry on with what I asked.')).toHaveCount(1,{timeout:20000});
 expect(held(profile)).toEqual(['ad-copy']);
});

test('of two boxes of one Skill, the one that waits is pressed and the one whose time ran out says nothing to the Agent',async({page})=>{
 test.setTimeout(60000);
 await signIn(page,'omar@example.com',chats.private);
 const time=fake.settings.chat.cardTimeout; fake.settings.chat.cardTimeout=1000;
 try { await offered(page,'private',copy,'Nobody pressed it.'); await expect(reply(page,'Nobody pressed it.')).toBeVisible({timeout:20000}); } finally { fake.settings.chat.cardTimeout=time; }
 await offered(page,'private',copy,'Here it is.');
 await expect(box(page,copy)).toHaveCount(2,{timeout:20000});
 await box(page,copy).last().getByRole('button',{name:'Install ad-copy'}).click();
 await expect(reply(page,'Here it is.')).toBeVisible({timeout:20000});
 await expect(box(page,copy).last()).toContainText('Installed');
 await expect(page.locator('.msg[data-author=person]')).toHaveCount(2);
});
