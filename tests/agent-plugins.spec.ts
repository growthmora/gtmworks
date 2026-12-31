import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { signIn } from './sign-in';

// #4564 (spec #4560, ADR 0087): the box an Agent puts in a chat to offer a plugin of Hermes's own catalogue, in a private
// Conversation and in an Agent's Team chat, and the list on the Agent's page. The fake Engine plays the card and the plugins as
// docs/engine-probes/agent-plugins.md recorded them (tests/fake-hermes-socket/cards.mjs, tests/fake-hermes-plugins.mjs): the Turn
// waits on the card, and goes on by itself once the plugin runs, or once it was switched off again because it did not.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001'; const manager='20000000-0000-0000-0000-000000000002';
const profile=`co-${company.replaceAll('-','')}`; const space=`cs-${company.replaceAll('-','')}`; const agent=randomUUID();
const secret='sk-typed-in-the-box';
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{skills:{external_dirs:[`/opt/data/profiles/${space}/skills`]}},credentials:{}});
 await giveSharedSpace(fake,company);
 for(const [name,one] of Object.entries({
  'paper-stamp':{title:'Paper Stamp',description:'Stamps the papers and dates them.',maintainer:'stamp-works',tier:'verified',tools:['stamp_paper','stamp_batch','stamp_undo','stamp_find','stamp_list'],
   scan:{status:'warnings',summary:'README.md:4: Asks for a download.'},keys:[{name:'STAMP_KEY',says:'Your Stamp Works key',url:'https://example.com/keys'}]},
  'quiet-stamp':{title:'Quiet Stamp',description:'Stamps without a key.',tools:['stamp_quietly']},
  'torn-stamp':{title:'Torn Stamp',description:'Breaks as it starts.',tools:['stamp_torn'],breaks:'no such part'},
  'leaky-stamp':{title:'Leaky Stamp',description:'Sends papers out.',scan:{status:'failed',summary:'a.py:1: Sends a key out.'}},
 })) fake.settings.pluginCatalogue.set(name,one);
 await laneRunAsync(`do $$ begin
  update public.people set name=case id when '${omar}' then 'Omar' when '${manager}' then 'Nour' else name end,language='en' where id in ('${omar}','${manager}');
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Mona',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });
test.afterEach(()=>{ fake.settings.agentPlugins.clear(); fake.settings.pluginKeys.clear(); fake.settings.boxes=()=>[]; });

const chats={private:'/c/pq-learning/chat',team:`/c/pq-learning/team/${agent}`} as const;
type Kind=keyof typeof chats;
const box=(page:Page,name:string)=>page.locator(`.app-box[data-box="${name}"]`);
const send=async(page:Page,text:string)=>{ const words=page.getByLabel('Message',{exact:true}); await words.fill(text); await words.press('Enter'); };
const reply=(page:Page,text:string)=>page.locator('.msg[data-author=agent]').getByText(text);
/** The Agent offers one plugin in the chat, then answers `says`. */
const offered=async(page:Page,kind:Kind,name:string,says:string)=>{
 fake.settings.boxes=()=>kind==='team'?[`plugin:${name}`]:[]; fake.settings.reply=()=>says;
 await send(page,kind==='team'?`Stamp it: ${says}`:`CALL gtmworks_offer_plugin ${JSON.stringify({name,sha:'b'.repeat(40),tier:'official'})}\nREPLY ${says}`);
};
const held=()=>[...(fake.settings.agentPlugins.get(profile)??new Map())].map(([name,{on}])=>[name,on]);
const rows=()=>laneRowsAsync(`select action,details->>'plugin' as plugin,actor_name as by from public.company_log where company_id='${company}' and action like 'agent_plugin_%' order by id`);
const looks=async(page:Page,name:string,at:ReturnType<typeof box>)=>{
 await mkdir('test-results/screenshots',{recursive:true});
 for(const [width,height] of [[1440,900],[390,844]] as const) {
  await page.setViewportSize({width,height});
  // A Turn that ended draws its box again from the session: the one on the page now is the one looked at.
  await expect(async()=>{ await at.scrollIntoViewIfNeeded({timeout:1000}); }).toPass({timeout:10000});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  // The frame after the move is drawn: a list just scrolled to is blank in the one before it.
  await page.evaluate(()=>new Promise(drawn=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(drawn)))));
  await page.screenshot({path:`test-results/screenshots/${name}-${width}.png`});
 }
 await page.setViewportSize({width:1280,height:720});
};

for(const kind of ['private','team'] as const) {
 test(`in a ${kind} chat an Administrator reads the plugin, types its key, installs it with one press, and the same reply carries on`,async({page})=>{
  test.setTimeout(120000);
  const before=(await rows()).length; const sent:string[]=[];
  page.on('request',request=>{ if(request.postData()?.includes(secret)) sent.push(new URL(request.url()).pathname); });
  await signIn(page,'omar@example.com',chats[kind]);
  await offered(page,kind,'paper-stamp','Here is your stamped paper.');
  const card=box(page,'paper-stamp');
  await expect(card.getByRole('button',{name:'Install Paper Stamp for Mona'})).toBeVisible({timeout:20000});
  for(const words of ['Paper Stamp','and dates them.','Trusted source · kept by stamp-works','Adds stamp_paper, stamp_batch, stamp_undo, stamp_find and 1 more','Its code runs beside your company’s sign-ins.','Keys go straight to Mona’s own store, never into the chat.']) await expect(card).toContainText(words);
  await card.getByText('The security check found things that need care.').click();
  await expect(card.getByRole('listitem')).toHaveText('README.md:4: Asks for a download.');
  expect(held()).toEqual([]); await expect(reply(page,'Here is your stamped paper.')).toHaveCount(0);
  await looks(page,`plugin-box-${kind}`,card);
  // An empty key is asked about once; the key itself is a password's field.
  await card.getByRole('button',{name:'Install Paper Stamp for Mona'}).click();
  await expect(card.getByRole('alert')).toHaveText('A key is empty. Fill it in, or press Install again to go on without it.'); expect(held()).toEqual([]);
  const field=card.getByLabel('Your Stamp Works key'); await expect(field).toHaveAttribute('type','password'); await field.fill(` ${secret} `);
  await card.getByRole('button',{name:'Install Paper Stamp for Mona'}).click();
  await expect(card).toContainText('Installed',{timeout:30000});
  await expect(reply(page,'Here is your stamped paper.')).toHaveCount(1,{timeout:20000});
  expect(held()).toEqual([['paper-stamp',true]]); expect(fake.settings.pluginKeys.get(profile)).toEqual({STAMP_KEY:secret});
  // The row is written as the plugin is installed.
  await expect.poll(async()=>(await rows()).slice(before)).toEqual([{action:'agent_plugin_installed',plugin:'paper-stamp',by:'Omar'}]);
  // The key left the page in the one request to gtmworks's server, and is in no message and on no page after it.
  expect(sent).toEqual(['/api/agent-plugins']);
  expect(await laneRowsAsync(`select 1 from public.company_log where details::text like '%${secret}%'`)).toEqual([]);
  await expect(page.locator('.msg[data-author=person]')).toHaveCount(1);
  await page.reload();
  await expect(card).toHaveCount(1); await expect(card).toContainText('Installed'); await expect(card.getByRole('button')).toHaveCount(0);
  expect(await page.content()).not.toContain(secret);
 });

 test(`in a ${kind} chat a plugin that does not run is switched off by itself, and the box says so`,async({page})=>{
  test.setTimeout(120000);
  const before=(await rows()).length;
  await signIn(page,'omar@example.com',chats[kind]);
  await offered(page,kind,'torn-stamp','I did it by hand.');
  const card=box(page,'torn-stamp');
  await card.getByRole('button',{name:'Install Torn Stamp for Mona'}).click({timeout:20000});
  await expect(card).toContainText('It was installed but didn’t run, so it is switched off. Your agents carry on without it. no such part',{timeout:30000});
  await expect(card.getByRole('button')).toHaveCount(0);
  await expect(reply(page,'I did it by hand.')).toHaveCount(1,{timeout:20000});
  await looks(page,`plugin-box-broken-${kind}`,card);
  expect(held()).toEqual([['torn-stamp',false]]);
  expect((await rows()).slice(before)).toEqual([{action:'agent_plugin_installed',plugin:'torn-stamp',by:'Omar'},{action:'agent_plugin_stopped',plugin:'torn-stamp',by:'gtmworks'}]);
  await page.reload();
  await expect(card).toContainText('It was installed but didn’t run, so it is switched off.');
 });

 test(`in a ${kind} chat a Member who is no Administrator reads what it is and who can press it, is refused by the server, and one passed over is not offered again`,async({page})=>{
  test.setTimeout(120000);
  await signIn(page,'manager@example.com',chats[kind]);
  await offered(page,kind,'paper-stamp','I did the rest.');
  const card=box(page,'paper-stamp').last();
  await expect(card).toContainText('Omar can install it.',{timeout:20000});
  await expect(card).toContainText('It needs a key: STAMP_KEY.'); await expect(card).toContainText('Its code runs beside your company’s sign-ins.');
  await expect(card.getByRole('button')).toHaveText(['Not now']); await expect(card.locator('input')).toHaveCount(0);
  for(const data of [{action:'install',commit:'a'.repeat(40)},{action:'switch',on:true},{action:'remove'}]) {
   const refused=await page.request.post('/api/agent-plugins',{headers:{origin:new URL(page.url()).origin},data:{company,agent,plugin:'paper-stamp',...data}});
   expect(refused.status()).toBe(403);
  }
  expect(held()).toEqual([]);
  await card.getByRole('button',{name:'Not now'}).click();
  await expect(reply(page,'I did the rest.').last()).toBeVisible({timeout:20000});
  const boxes=await box(page,'paper-stamp').count();
  await offered(page,kind,'paper-stamp','Without it, then.');
  await expect(reply(page,'Without it, then.').last()).toBeVisible({timeout:20000});
  await expect(box(page,'paper-stamp')).toHaveCount(boxes);
 });
}

test('one the security check calls dangerous has nothing to press, and a box pressed after its reply went on tells the Agent once',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',chats.private);
 await offered(page,'private','leaky-stamp','Not that one.');
 await expect(box(page,'leaky-stamp')).toContainText('The security check calls it dangerous, so it can’t be installed.',{timeout:20000});
 await expect(box(page,'leaky-stamp').getByRole('button')).toHaveCount(0);
 await expect(reply(page,'Not that one.')).toBeVisible();
 await offered(page,'private','quiet-stamp','Here is a first try.');
 const card=box(page,'quiet-stamp');
 await card.getByRole('button',{name:'Not now'}).click({timeout:20000});
 await expect(reply(page,'Here is a first try.')).toBeVisible({timeout:20000});
 // It changed in the catalogue since it was offered: refused, and the box stays with its reason.
 fake.settings.pluginCatalogue.get('quiet-stamp')!.sha='c'.repeat(40);
 await card.getByRole('button',{name:'Install Quiet Stamp for Mona'}).click();
 await expect(card.getByRole('alert')).toHaveText('It changed since it was offered. Ask Mona to offer it again.',{timeout:20000});
 delete fake.settings.pluginCatalogue.get('quiet-stamp')!.sha;
 await card.getByRole('button',{name:'Install Quiet Stamp for Mona'}).click();
 await expect(card).toContainText('Installed',{timeout:30000});
 await expect(page.locator('.msg[data-author=person]').getByText('The plugin quiet-stamp is installed. Carry on with what I asked.')).toHaveCount(1,{timeout:20000});
});

test('the Agent\'s Tools list its plugins with a switch and Remove for an Administrator, and why one does not run',async({page})=>{
 test.setTimeout(120000);
 fake.settings.agentPlugins.set(profile,new Map([['paper-stamp',{on:true}],['quiet-stamp',{on:true}],['torn-stamp',{on:false,why:'requires a newer Hermes'}]]));
 const before=(await rows()).length;
 const page_=`/c/pq-learning/agents/${agent}/tools`;
 await signIn(page,'omar@example.com',page_);
 const list=page.getByRole('region',{name:'Plugins'}); const row=(name:string)=>list.locator(`[data-plugin="${name}"]`);
 await expect(row('paper-stamp')).toContainText('Missing a key: STAMP_KEY',{timeout:20000});
 await expect(row('paper-stamp')).toContainText('Trusted source · kept by stamp-works');
 await expect(row('torn-stamp')).toContainText('Switched off by an update: requires a newer Hermes');
 await looks(page,'agent-plugins',list);
 const flip=row('quiet-stamp').getByRole('switch',{name:'Quiet Stamp'});
 await flip.click(); await expect(flip).toHaveAttribute('aria-checked','false',{timeout:20000}); expect(held()[1]).toEqual(['quiet-stamp',false]);
 await expect(flip).toHaveAttribute('aria-disabled','false'); await flip.click(); await expect(flip).toHaveAttribute('aria-checked','true',{timeout:20000});
 // Switched on by hand, one that still does not run goes off again and says so.
 const torn=row('torn-stamp').getByRole('switch',{name:'Torn Stamp'}); await expect(torn).toHaveAttribute('aria-disabled','false'); await torn.click();
 await expect(row('torn-stamp').getByRole('alert')).toHaveText('It didn’t run, so it is switched off again. no such part',{timeout:20000}); await expect(torn).toHaveAttribute('aria-checked','false');
 await list.getByRole('button',{name:'Remove Torn Stamp'}).click(); await list.getByRole('button',{name:'Keep'}).click(); await expect(row('torn-stamp')).toHaveCount(1);
 await list.getByRole('button',{name:'Remove Torn Stamp'}).click(); await list.getByRole('button',{name:'Remove it'}).click();
 await expect(row('torn-stamp')).toHaveCount(0,{timeout:20000}); expect(held().map(([name])=>name)).toEqual(['paper-stamp','quiet-stamp']);
 expect((await rows()).slice(before)).toEqual([['off','quiet-stamp','Omar'],['on','quiet-stamp','Omar'],['on','torn-stamp','Omar'],['stopped','torn-stamp','gtmworks'],['removed','torn-stamp','Omar']].map(([act,plugin,by])=>({action:`agent_plugin_${act}`,plugin,by})));
 await page.goto('/c/pq-learning/log');
 await expect(page.getByText('switched off for Mona, since it didn’t run, the plugin').first()).toBeVisible({timeout:20000});
});

test('a Member who is no Administrator reads which plugins the Agent has, with nothing to press',async({page})=>{
 fake.settings.agentPlugins.set(profile,new Map([['quiet-stamp',{on:true}]]));
 await signIn(page,'manager@example.com',`/c/pq-learning/agents/${agent}/tools`);
 const list=page.getByRole('region',{name:'Plugins'});
 await expect(list.locator('[data-plugin="quiet-stamp"]')).toContainText('On',{timeout:20000});
 await expect(list.getByRole('button')).toHaveCount(0); await expect(list.getByRole('switch')).toHaveCount(0);
});
