import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { laneHermes } from './lane-hermes';
import { doorOf } from './doors';
import { signIn } from './sign-in';
import { giveSharedSpace } from './shared-space';

// The Models slice of #3707: Settings › Providers says how much of each subscription's usage is spent and when it resets,
// as the Engine reads it (docs/engine-probes/models.md M5). PQ Learning holds two ChatGPT accounts and one Claude one. The
// first ChatGPT account has spent 93% of its session, so its row warns before it stops; the Engine could not read the
// second's, which says so; Claude's Opus window is nearly out, which caps those models only and never warns the row. An
// Administrator sees each account's signed-in email (#4163); no email reaches a Manager's page. Screenshots for the
// delivery record are written to design/compare/3707 when DELIVERY_SHOTS is set.
const company='10000000-0000-0000-0000-000000000001';
const hex=company.replaceAll('-','');
const co=`co-${hex}`;
const [omar,manager]=['20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002'];
const lead=randomUUID();
// Five hours: no hour of Cairo's (UTC+2 or +3) for now or for the reset is an hour of UTC's for either.
const soon=new Date(Date.now()+5*3600e3).toISOString();
const b64=(value:object)=>Buffer.from(JSON.stringify(value)).toString('base64url');
const codexProfileClaim='https://'+['api','openai','com'].join('.')+'/profile';
const jwt=(email:string)=>`${b64({alg:'none'})}.${b64({[codexProfileClaim]:{email},sub:email})}.sig`;
const firstToken=jwt('first@example.com');
const secondToken=jwt('second@example.com');
const claudeToken='token-c1aude-playwright-usage';
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 const profile=()=>({soul:'',provider:'openai-codex',model:'gpt-5.5',key:fake.settings.key,config:{},credentials:{}});
 await giveSharedSpace(fake,company,profile());
 fake.settings.profiles.set(co,profile());
 fake.settings.defaultCredentials['openai-codex']=firstToken;
 fake.settings.defaultCredentials.anthropic=claudeToken;
 fake.settings.subscriptionModels['openai-codex']=['gpt-5.5'];
 fake.settings.subscriptionModels.anthropic=['claude-opus-4-6','claude-sonnet-4-6'];
 const oauth=(id:string,label:string,source:string,token:string)=>({id,label,auth_type:'oauth' as const,source,priority:0,access_token:token});
 fake.settings.defaultPool['openai-codex']=[oauth('c0dex1','first@example.com','device_code',firstToken),oauth('c0dex2','second@example.com','manual:device_code',secondToken)];
 fake.settings.defaultPool.anthropic=[oauth('c1aude','claude@example.com','manual:hermes_pkce',claudeToken)];
 fake.settings.claudeProfileEmails.set(claudeToken,'claude@example.com');
 fake.settings.providerUsage['openai-codex']={accounts:[
  {id:'codex:acct:1',label:'first@example.com',state:'ready',resets_at:null,windows:[{label:'Session',used_percent:93.2,resets_at:soon,scope:'account'},{label:'Weekly',used_percent:40,resets_at:null,scope:'account'}]},
  {id:'codex:acct:2',label:'second@example.com',state:'unknown',resets_at:null,windows:[]}]};
 fake.settings.providerUsage.anthropic={windows:[{label:'Weekly',used_percent:20,resets_at:null,scope:'account'},{label:'Opus weekly',used_percent:95,resets_at:null,scope:'model'}]};
 await laneRunAsync(`update public.people set language='en' where id in ('${omar}','${manager}')`);
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${co}');
  insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) values ('${company}','${co}',true,true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false,skills_shared=true;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

// Each account's row as the list names it, Add an account left out.
const accountRows=async(page:Page)=>page.locator('#md-providers .pv-row').evaluateAll(found=>found.map(row=>(row as HTMLElement).innerText.replace(/\s+/g,' ').trim()))
 .then(rows=>rows.filter(text=>text!=='Add an account'));
async function meters(page:Page,who:string,admin=false) {
 await expect.poll(()=>accountRows(page),{timeout:30000}).toEqual(admin
  ?['ChatGPT first@example.com Working, 93% of its usage spent','ChatGPT 2 second@example.com Working','Claude claude@example.com Working']
  :['ChatGPT Working, 93% of its usage spent','ChatGPT 2 Working','Claude Working']);
 // Every account's meter is inline at once, with no row to open.
 await expect(page.locator('#md-providers .pv-row[aria-expanded]')).toHaveCount(0);
 const chatgpt=page.locator('#pv-d-sub-openai-codex-c0dex1');
 const session=chatgpt.getByRole('meter',{name:/^Session 93% spent, resets at /});
 await expect(session).toHaveAttribute('aria-valuenow','93');
 await expect(chatgpt.getByRole('meter',{name:'Weekly 40% spent'})).toHaveAttribute('aria-valuenow','40');
 const second=page.locator('#pv-d-sub-openai-codex-c0dex2');
 await expect(second.getByText('Not known now')).toBeVisible();
 const claude=page.locator('#pv-d-sub-anthropic-c1aude');
 await expect(claude.getByRole('meter',{name:'Opus weekly (some models only) 95% spent'})).toHaveAttribute('aria-valuenow','95');
 await expect(claude.getByRole('meter',{name:'Weekly 20% spent'})).toBeVisible();
 const html=await page.content();
 if(admin) {
  for(const email of ['first@example.com','second@example.com','claude@example.com']) expect(html).toContain(email);
 } else {
  expect(html,`${who} reads no account email`).not.toContain('@example.com');
 }
}

test('an Administrator reads how much of each subscription is spent and when it resets, warned before an account stops',async({page})=>{
 await signIn(page,'omar@example.com','/c/pq-learning/settings?section=models');
 await meters(page,'An Administrator',true);
});

test('a Manager reads the same usage, and no account label reaches their page either',async({page})=>{
 await signIn(page,'manager@example.com','/c/pq-learning/settings?section=models');
 await meters(page,'A Manager');
});

// #4660: the server draws the kept reads into the page in UTC, so each time stays hidden until the reader's zone is known.
// A text that differed between the server and the browser raised React error #418, which every test fails on
// (tests/offline-browser.ts).
test('a reader outside UTC never sees a time in UTC, from the first paint, and the page raises no error',async({browser})=>{
 const context=await browser.newContext({timezoneId:'Africa/Cairo'});
 const page=await context.newPage();
 // Each clock time a person can see on Providers, from the first paint on.
 await page.addInitScript(()=>{
  const seen=new Set<string>(); (window as unknown as {clocksSeen:Set<string>}).clocksSeen=seen;
  const look=()=>{
   for(const part of document.querySelectorAll('#md-status, #md-providers')) {
    const texts=document.createTreeWalker(part,NodeFilter.SHOW_TEXT);
    while(texts.nextNode()) {
     const clock=/\d{1,2}:\d{2}\s[AP]M/.exec(texts.currentNode.textContent??'')?.[0];
     if(clock&&getComputedStyle(texts.currentNode.parentElement!).visibility==='visible') seen.add(clock.replace(/\s/,' '));
    }
   }
   requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
 });
 const clock=(zone:string,at:string|number)=>new Intl.DateTimeFormat('en',{hour:'numeric',minute:'2-digit',timeZone:zone}).format(new Date(at)).replace(/\s/,' ');
 const hourOf=(text:string)=>text.replace(/:\d{2}/,'');
 const began=Date.now();
 await signIn(page,'omar@example.com','/c/pq-learning/settings?section=models');
 await meters(page,'An Administrator',true);
 // Drawn again: the server now holds the last good reads, and draws the times into the page.
 const drawn=await page.reload();
 if(await doorOf(page.context())==='server') expect(await drawn!.text(),'the server draws the usage into the page').toContain('Last read ');
 await meters(page,'An Administrator',true);
 const session=page.locator('#pv-d-sub-openai-codex-c0dex1').getByRole('meter',{name:/^Session 93% spent, resets at /});
 await expect(session).toHaveAccessibleName(new RegExp(`${clock('Africa/Cairo',soon).replace(' ','\\s')}$`));
 await expect(page.locator('#pv-d-sub-openai-codex-c0dex1-usage-read')).toBeVisible();
 const seen=await page.evaluate(()=>[...(window as unknown as {clocksSeen:Set<string>}).clocksSeen]);
 expect(seen).toContain(clock('Africa/Cairo',soon));
 const utc=[began,Date.now(),soon].map(at=>hourOf(clock('UTC',at)));
 expect(seen.filter(text=>utc.includes(hourOf(text))),'no time is seen in UTC').toEqual([]);
 await context.close();
});

// #4159: Refresh reads the Engine again and shows the newer usage with no reload; it only reads, so a Manager can press it too.
test('Refresh reads the Engine again and shows the newer usage with no reload',async({page})=>{
 await signIn(page,'manager@example.com','/c/pq-learning/settings?section=models');
 await meters(page,'A Manager');
 const chatgpt=page.locator('#pv-d-sub-openai-codex-c0dex1');
 await expect(chatgpt.locator('#pv-d-sub-openai-codex-c0dex1-usage-read')).toHaveText(/^Last read /);
 const before=structuredClone(fake.settings.providerUsage);
 fake.settings.providerUsage['openai-codex']={accounts:[
  {id:'codex:acct:1',label:'first@example.com',state:'ready',resets_at:null,windows:[{label:'Session',used_percent:41,resets_at:null,scope:'account'},{label:'Weekly',used_percent:12,resets_at:null,scope:'account'}]},
  {id:'codex:acct:2',label:'second@example.com',state:'unknown',resets_at:null,windows:[]}]};
 try {
  const refresh=chatgpt.getByRole('button',{name:'Refresh'});
  await refresh.click();
  await expect(refresh).toHaveText('Refreshing…');
  await expect(refresh).toBeDisabled();
  await expect(chatgpt.getByRole('meter',{name:/^Session 41% spent/})).toHaveAttribute('aria-valuenow','41',{timeout:30000});
  await expect(refresh).toHaveText('Refresh');
  await expect(chatgpt.locator('#pv-d-sub-openai-codex-c0dex1-usage-read')).toHaveText(/^Last read /);
 } finally {
  fake.settings.providerUsage=before;
 }
});

// #4163: removing the only ChatGPT account whose usage is 100% and signing in with another at 0% never shows the old
// account's 100% on the new one; the row says usage is being read, then shows the new account's own 0% with no reload.
test('replacing the only ChatGPT account never shows the old account\'s usage on the new one, and the new one\'s appears without a reload', async({page})=>{
 const before={pool:structuredClone(fake.settings.defaultPool['openai-codex']),credentials:fake.settings.defaultCredentials['openai-codex'],
  usage:structuredClone(fake.settings.providerUsage['openai-codex']),owners:new Map(fake.settings.usageOwners),delay:fake.settings.usageRefreshDelayMs};
 try {
  // Long enough that the browser draws "Reading the usage…" before the new number lands; the models part asks again on its pause.
  fake.settings.usageRefreshDelayMs=8000;
  const oldToken=jwt('old@example.com');
  fake.settings.defaultCredentials['openai-codex']=oldToken;
  fake.settings.defaultPool['openai-codex']=[{id:'c0dex1',label:'old@example.com',auth_type:'oauth',source:'device_code',priority:0,access_token:oldToken}];
  fake.settings.providerUsage['openai-codex']={windows:[{label:'Session',used_percent:100,resets_at:null,scope:'account'}]};
  fake.settings.usageOwners.delete(`${co}:openai-codex`);
  fake.settings.usageOwners.delete(`${'cs-'+hex}:openai-codex`);
  fake.settings.refreshedUsage['openai-codex']={windows:[{label:'Session',used_percent:0,resets_at:null,scope:'account'}]};
  await signIn(page,'omar@example.com','/c/pq-learning/settings?section=models');
  const old=page.locator('#pv-d-sub-openai-codex-c0dex1');
  await expect(old.getByRole('meter',{name:'Session 100% spent'})).toBeVisible({timeout:30000});
  // Remove the only account, which asks first.
  await old.getByRole('button',{name:'Remove ChatGPT'}).click();
  await page.locator('dialog.cf-dlg').getByRole('button',{name:'Remove the account'}).click();
  await expect(page.locator('#pv-row-sub-openai-codex-c0dex1')).toHaveCount(0,{timeout:30000});
  // Sign in with another account at 0% from Add an account.
  await page.locator('#pv-row-add').click();
  await expect(page.locator('.pv-add')).toBeVisible({timeout:5000});
  await page.locator('#pv-add-openai-codex').click();
  await page.locator('#add-sub-openai-codex').getByRole('button',{name:'Connect ChatGPT'}).click();
  await expect(page.locator('#add-sub-openai-codex').getByText('ABCD-1234')).toBeVisible();
  const [session]=[...fake.settings.signInSessions.keys()];
  // The fake shares one provider usage slot across profiles; forget the root's association so only the models profile's
  // replaced-account slot schedules the delayed refresh.
  fake.settings.usageOwners.delete('default:openai-codex');
  fake.settings.approve(session,'new');
  await expect(page.locator('.toast')).toContainText('Connected as new@example.com',{timeout:30000});
  const newId=fake.settings.defaultPool['openai-codex'][0].id;
  const row=page.locator(`#pv-row-sub-openai-codex-${newId}`);
  await expect(row).toBeVisible({timeout:30000});
  await expect(row).toContainText('new@example.com');
  const detail=page.locator(`#pv-d-sub-openai-codex-${newId}`);
  // The old account's 100% is never drawn on the new account; the row says the usage is being read.
  await expect(detail.getByText('100% spent')).toHaveCount(0);
  await expect(detail.getByText('Reading the usage…')).toBeVisible({timeout:10000});
  await expect(detail.getByText('100% spent')).toHaveCount(0);
  // The new account's own 0% lands without a reload.
  await expect(detail.getByRole('meter',{name:'Session 0% spent'})).toHaveAttribute('aria-valuenow','0',{timeout:30000});
  await expect(detail.getByText('100% spent')).toHaveCount(0);
 } finally {
  for(const timer of fake.settings.usageRefreshTimers.values()) clearTimeout(timer);
  fake.settings.usageRefreshTimers.clear();
  fake.settings.defaultPool['openai-codex']=before.pool;
  fake.settings.defaultCredentials['openai-codex']=before.credentials;
  fake.settings.providerUsage['openai-codex']=before.usage;
  fake.settings.usageOwners=before.owners;
  fake.settings.usageRefreshDelayMs=before.delay;
  delete fake.settings.refreshedUsage['openai-codex'];
 }
});

// Defined only when asked for (DELIVERY_SHOTS=1), as no test is skipped from inside it.
if(process.env.DELIVERY_SHOTS) test('the delivery screenshots',async({browser})=>{
 mkdirSync('design/compare/3707',{recursive:true});
 // A Viewer has no Settings › Models (lib/settings-sections.mjs), so the Roles that reach it are pictured.
 for(const [role,email] of [['admin','omar@example.com'],['manager','manager@example.com'],['contributor','reviewer@example.com']]) for(const width of [1440,390]) {
  const context=await browser.newContext({viewport:{width,height:width===390?844:900},colorScheme:'dark',hasTouch:width<768});
  const page=await context.newPage();
  await signIn(page,email,'/c/pq-learning/settings?section=models');
  await expect(page.locator('#pv-d-sub-openai-codex-c0dex1').getByRole('meter',{name:/^Session 93% spent/})).toBeVisible({timeout:30000});
  await page.locator('#pv-d-sub-openai-codex-c0dex1').getByRole('meter',{name:/^Session 93% spent/}).scrollIntoViewIfNeeded();
  await page.evaluate(()=>document.fonts.ready.then(()=>undefined));
  await page.screenshot({path:`design/compare/3707/settings-providers-meters-${role}-${width}.png`});
  await context.close();
 }
});
