import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { giveSharedSpace } from './shared-space';

// The Models slice of #3707: Settings › Providers says how much of each subscription's usage is spent and when it resets,
// as the Engine reads it (docs/engine-probes/models.md M5). RS Learning holds two ChatGPT accounts and one Claude one. The
// first ChatGPT account has spent 93% of its session, so its row warns before it stops; the Engine could not read the
// second's, which says so; Claude's Opus window is nearly out, which caps those models only and never warns the row. No
// label the Engine knows an account by (an email) reaches the page, and a Manager reads the same meters. Screenshots for the
// delivery record are written to design/compare/3707 when DELIVERY_SHOTS is set.
const company='10000000-0000-0000-0000-000000000001';
const hex=company.replaceAll('-','');
const co=`co-${hex}`;
const [omar,manager]=['20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002'];
const lead=randomUUID();
const soon=new Date(Date.now()+3*3600e3).toISOString();
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 const profile=()=>({soul:'',provider:'openai-codex',model:'gpt-5.5',key:fake.settings.key,config:{},credentials:{}});
 await giveSharedSpace(fake,company,profile());
 fake.settings.profiles.set(co,profile());
 fake.settings.defaultCredentials['openai-codex']='codex-token-playwright-usage-0123';
 fake.settings.defaultCredentials.anthropic='claude-token-playwright-usage-0123';
 fake.settings.subscriptionModels['openai-codex']=['gpt-5.5'];
 fake.settings.subscriptionModels.anthropic=['claude-opus-4-6','claude-sonnet-4-6'];
 const oauth=(id:string,label:string,source:string)=>({id,label,auth_type:'oauth' as const,source,priority:0,access_token:`token-${id}-playwright-usage`});
 fake.settings.defaultPool['openai-codex']=[oauth('c0dex1','first@example.com','device_code'),oauth('c0dex2','second@example.com','manual:device_code')];
 fake.settings.defaultPool.anthropic=[oauth('c1aude','claude@example.com','manual:hermes_pkce')];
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
async function meters(page:Page,who:string) {
 await expect.poll(()=>accountRows(page),{timeout:30000}).toEqual(['ChatGPT Working, 93% of its usage spent','ChatGPT 2 Working','Claude Working']);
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
 expect(await page.content(),`${who} reads no account label`).not.toContain('@example.com');
}

test('an Administrator reads how much of each subscription is spent and when it resets, warned before an account stops',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=models');
 await meters(page,'An Administrator');
});

test('a Manager reads the same usage, and no account label reaches their page either',async({page})=>{
 await signIn(page,'manager@example.com','/c/rs-learning/settings?section=models');
 await meters(page,'A Manager');
});

// #4159: the Engine answers its model list from a cache while it starts a refresh behind it. Refresh asks now and once
// more a few seconds later, so the second read brings the newer usage; it only reads, so a Manager can press it too.
test('Refresh asks the Engine again a few seconds later and shows the newer usage with no reload',async({page})=>{
 await signIn(page,'manager@example.com','/c/rs-learning/settings?section=models');
 await meters(page,'A Manager');
 const chatgpt=page.locator('#pv-d-sub-openai-codex-c0dex1');
 await expect(chatgpt.locator('#pv-d-sub-openai-codex-c0dex1-models')).toContainText('gpt-5.5');
 await expect(chatgpt.locator('#pv-d-sub-openai-codex-c0dex1-usage-read')).toHaveText(/^Last read /);
 const before=structuredClone(fake.settings.providerUsage);
 const newer={accounts:[
  {id:'codex:acct:1',label:'first@example.com',state:'ready',resets_at:null,windows:[{label:'Session',used_percent:41,resets_at:null,scope:'account'},{label:'Weekly',used_percent:12,resets_at:null,scope:'account'}]},
  {id:'codex:acct:2',label:'second@example.com',state:'unknown',resets_at:null,windows:[]}]};
 let refreshing=false;
 let clickedAt=0;
 let lateReads=0;
 fake.settings.onModelOptions=()=>{
  if(!refreshing||Date.now()-clickedAt<3500) return;
  lateReads++;
  fake.settings.providerUsage['openai-codex']=newer;
 };
 try {
  const refresh=chatgpt.getByRole('button',{name:'Refresh'});
  refreshing=true;
  clickedAt=Date.now();
  await refresh.click();
  await expect(refresh).toHaveText('Refreshing…');
  await expect(refresh).toBeDisabled();
  await expect(chatgpt.getByRole('meter',{name:/^Session 41% spent/})).toHaveAttribute('aria-valuenow','41',{timeout:30000});
  await expect(refresh).toHaveText('Refresh');
  await expect(chatgpt.locator('#pv-d-sub-openai-codex-c0dex1-usage-read')).toHaveText(/^Last read /);
  expect(lateReads).toBeGreaterThanOrEqual(1);
 } finally {
  fake.settings.onModelOptions=null;
  fake.settings.providerUsage=before;
 }
});

// Defined only when asked for (DELIVERY_SHOTS=1), as no test is skipped from inside it.
if(process.env.DELIVERY_SHOTS) test('the delivery screenshots',async({browser})=>{
 mkdirSync('design/compare/3707',{recursive:true});
 // A Viewer has no Settings › Models (lib/settings-sections.mjs), so the Roles that reach it are pictured.
 for(const [role,email] of [['admin','omar@example.com'],['manager','manager@example.com'],['contributor','reviewer@example.com']]) for(const width of [1440,390]) {
  const context=await browser.newContext({viewport:{width,height:width===390?844:900},colorScheme:'dark',hasTouch:width<768});
  const page=await context.newPage();
  await signIn(page,email,'/c/rs-learning/settings?section=models');
  await expect(page.locator('#pv-d-sub-openai-codex-c0dex1').getByRole('meter',{name:/^Session 93% spent/})).toBeVisible({timeout:30000});
  await page.locator('#pv-d-sub-openai-codex-c0dex1').getByRole('meter',{name:/^Session 93% spent/}).scrollIntoViewIfNeeded();
  await page.evaluate(()=>document.fonts.ready.then(()=>undefined));
  await page.screenshot({path:`design/compare/3707/settings-providers-meters-${role}-${width}.png`});
  await context.close();
 }
});
