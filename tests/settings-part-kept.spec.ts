import { test, expect, freshSeed, laneRunAsync } from './fresh-seed';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { signIn } from './sign-in';
import { dropKept } from './drop-kept';
import { holdManaged } from './hold-managed';
import { serverLogOf } from './lane.mjs';
import { i18n } from '../lib/i18n.mjs';

// #2477 (ADR 0030 point 4): a Settings part read before shows at once from the web process's last good read, whatever
// its age, and is read again behind it; every part read writes its settings_part_read line. Models, opened a second
// time after a reload with an Engine whose every call takes three seconds, shows what it read before one second after
// the page drew, with no "Reading…", and then the new read. The page itself is drawn with what was kept (the server reads
// it beside the page's other reads), so it holds no request of the browser's own to wait for.
const query=(sql:string)=>laneRunAsync(sql);
const company='10000000-0000-0000-0000-000000000001';
const hex=company.replaceAll('-','');
const co=`co-${hex}`;
const lead=randomUUID();
const models=['claude-opus-4-6','claude-sonnet-4-6'];
const en=i18n().t;
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 const profile=()=>({soul:'',provider:'anthropic',model:'claude-opus-4-6',key:fake.settings.key,config:{},credentials:{},env:{ANTHROPIC_API_KEY:'sk-ant-playwright-test-only-0123456789'}});
 await giveSharedSpace(fake,company,profile());
 fake.settings.profiles.set(co,profile());
 fake.settings.defaultCredentials.anthropic='test-only-claude-oauth';
 fake.settings.subscriptionModels.anthropic=models;
 fake.settings.providerModels.anthropic=models;
 await query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${co}');
  insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) values ('${company}','${co}',true,true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false,skills_shared=true;
 end $$;`);
});
test.afterEach(()=>{ fake.settings.managedDelay=null; });
test.afterAll(async()=>{ await fake?.close(); });

test('Models opened a second time after a reload shows what it read before, then the new read, while every Engine call takes three seconds',async({page})=>{
 test.setTimeout(180000);
 await page.setViewportSize({width:1440,height:900});
 const reading=page.locator('.sov').getByText(en('settingsPartReading'),{exact:true});
 // The choices a person sees: the Fallback model is a closed row (#2705), opened before each count.
 const choices=page.locator('#md-fallback [role="radiogroup"] [role="radio"]:visible');
 const open=async(timeout?:number)=>{ await page.locator('#md-fallback-head[aria-expanded="false"]').click({timeout}); };
 const from=(await readFile(serverLogOf(),'utf8').catch(()=>'')).length;
 // The first open reads the Engine: the parts say they are reading, then fill in.
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=models');
 await open(30000);
 await expect(choices.nth(1)).toBeVisible({timeout:30000});
 await expect(reading).toHaveCount(0);
 const before=await choices.count();
 // The Engine now lists one more model and answers every call in three seconds.
 const more=[...models,'claude-haiku-4-6'];
 fake.settings.subscriptionModels.anthropic=more; fake.settings.providerModels.anthropic=more;
 fake.settings.managedDelay=()=>3000;
 // The page is drawn with what the web process kept: no request of the browser's own asks for it.
 const asked:string[]=[];
 page.on('request',request=>{ const url=decodeURIComponent(request.url()); if(url.includes('/api/settings-parts')&&url.includes('kept=1')) asked.push(url); });
 await page.reload();
 await expect(page.locator('#sov-h')).toBeVisible();
 // Within a second of the page drawing the part shows what it read the first time (the Engine's own read is still three
 // seconds away), and nothing says «Reading…»: its row is there to open at once, and one poll holds both to the same second.
 await open(1000);
 await expect.poll(async()=>[await choices.count(),await reading.count()],{timeout:1000}).toEqual([before,0]);
 // Then the new read lands behind it.
 // Every Engine call takes three seconds here, and a loaded runner can push one past its five-second deadline: the part
 // is then read again after a pause (3, 10, 30 s) while it keeps showing the last good read.
 await expect(choices).toHaveCount(before+1,{timeout:100000});
 expect(asked,'the kept read came with the page, not from a second fetch').toEqual([]);
 // Every read wrote its line: the kept ones (a few milliseconds) and the Engine's (the three seconds it waited).
 const lines=async()=>(await readFile(serverLogOf(),'utf8').catch(()=>'')).slice(from).split('\n').filter(entry=>entry.includes('"settings_part_read"')&&entry.includes(company))
  .map(entry=>JSON.parse(entry.slice(entry.indexOf('{'))) as {part:string,ms:number,profiles:number,source:string});
 await expect.poll(async()=>{ const read=(await lines()).filter(entry=>entry.part==='models'); return [read.filter(entry=>entry.source==='kept').length,read.filter(entry=>entry.source==='engine').length>=2]; }).toEqual([1,true]);
 const models_=(await lines()).filter(entry=>entry.part==='models');
 expect(models_.find(entry=>entry.source==='kept')!.ms,'a kept read answers at once').toBeLessThan(1000);
 expect(Math.max(...models_.filter(entry=>entry.source==='engine').map(entry=>entry.ms)),'the Engine read waited for the Engine').toBeGreaterThanOrEqual(3000);
});

// An Owner's message marks its session for the plugin's tools, and the chat's socket readies the session it resumes: both write
// to the Engine, and neither changes anything Settings shows. Each dropped every part kept, so Settings opened after any
// message had nothing to show until the Engine answered.
test('Models opened after the Owner sent a message still shows what it read before, with every Engine call held',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=models');
 const choices=page.locator('#md-fallback [role="radiogroup"] [role="radio"]');
 await expect(choices.nth(1)).toBeAttached({timeout:30000});
 await expect(page.locator('.sov').getByText(en('settingsPartReading'),{exact:true})).toHaveCount(0);
 await page.goto('/c/rs-learning/chat');
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/,{timeout:30000});
 const from=fake.settings.managed.length;
 await page.getByRole('textbox',{name:'Message'}).fill('Hello\nREPLY Hello back.');
 await page.getByRole('textbox',{name:'Message'}).press('Enter');
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Hello back\./,{timeout:30000});
 expect(fake.settings.managed.slice(from).filter(call=>call.method==='POST').map(call=>String(call.path).split('?')[0]),'the message was marked as the Owner\'s').toContain('/api/plugins/gtmworks/owner-sessions');
 const engine=holdManaged(fake);
 try {
  await page.goto('/c/rs-learning/settings?section=models');
  await expect(page.locator('#sov-h')).toBeVisible();
  await expect.poll(()=>engine.held()).toBeGreaterThan(0);
  await expect(choices.nth(1),'what was read before the message').toBeAttached();
 } finally { engine.release(); }
});

test('a save written to the Engine drops what the web process kept, so the next open waits for the Engine again',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1440,height:900});
 const reading=page.locator('.sov').getByText(en('settingsPartReading'),{exact:true});
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=models');
 // The Fallback model is a closed row (#2705): its choices are there once the part read them.
 await expect(page.locator('#md-fallback [role="radiogroup"] [role="radio"]').nth(1)).toBeAttached({timeout:30000});
 await expect(reading).toHaveCount(0);
 await dropKept(page,company,lead);
 fake.settings.managedDelay=()=>3000;
 await page.reload();
 await expect(page.locator('#sov-h')).toBeVisible();
 await expect(reading.first()).toBeVisible();
});
