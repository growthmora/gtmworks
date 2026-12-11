import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #2518: Settings › Tools' keys is grouped by what the Agents can do, from the tools the Engine's own keys list says each
// key is used by (lib/tool-key-groups.mjs). Each group says how many of its keys are set; each key reads as what it is
// for, in the Engine's words (a keyless tier included), its variable name under it; setting and clearing work as before.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const owner='20000000-0000-0000-0000-000000000001';
const hex=company.replaceAll('-','');
const space=`cs-${hex}`; const co=`co-${hex}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;
// Rows of the pinned release's keys list (hermes_cli/config_defaults.py), its words, links and tools as it writes them.
const tool=(env:string,description:string,url:string,tools:string[])=>({env,provider:'',label:'',primary:false,password:true,category:'tool',description,url,tools});
const rows=[
 tool('EXA_API_KEY','Exa API key for AI-native web search and contents','https://exa.ai/',['web_search','web_extract']),
 tool('KEENABLE_API_KEY','Keenable API key for fast independent-index web search and page fetch (optional — keyless free tier works without it)','https://keenable.ai',['web_search','web_extract']),
 tool('BROWSERBASE_API_KEY','Browserbase API key for cloud browser (optional — local browser works without this)','https://browserbase.com/',['browser_exec']),
 tool('MEM0_API_KEY','Mem0 Platform API key for semantic persistent memory','https://app.mem0.ai',['mem0_search']),
 tool('GITHUB_TOKEN','GitHub token for Skills Hub (higher API rate limits, skill publish)','https://github.com/settings/tokens',[]),
];

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 // FAL_KEY is the fake's own row, with its image and video tools.
 fake.settings.envRows=[...fake.settings.envRows,...rows];
 const profile=()=>({soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},env:{}});
 fake.settings.profiles.set(space,profile());
 fake.settings.profiles.set(co,profile());
 query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
   ('e9250000-0000-0000-0000-000000000001','${company}','e9250000-0000-0000-0000-000000000011','Lead',true,'${co}');
  insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) values ('${company}','${co}',true,true);
  insert into public.company_shared_spaces(company_id,folder) values ('${company}','/opt/data/profiles/${space}/skills');
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

const groupsOf=(page:Page)=>page.locator('#tk-list > section').evaluateAll(sections=>sections.map(section=>[
 section.querySelector('h4')!.textContent,section.querySelector('.set-hint')!.textContent,[...section.querySelectorAll('li')].map(row=>row.querySelector('code')!.textContent)]));

for(const [width,height] of [[390,844],[1440,900]]) test(`at ${width}, the keys are grouped by what the Agents can do, in English and in Arabic`,async({page})=>{
 await page.setViewportSize({width,height});
 query(`update public.people set language='en' where id='${owner}'`);
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=tools');
 await expect(page.locator('#tk-list')).toBeVisible();
 expect(await groupsOf(page)).toEqual([
  ['Web search','0 of 2 set',['EXA_API_KEY','KEENABLE_API_KEY']],
  ['Browser','0 of 1 set',['BROWSERBASE_API_KEY']],
  ['Images and video','0 of 1 set',['FAL_KEY']],
  ['Memory','0 of 1 set',['MEM0_API_KEY']],
  // Firecrawl's row names no tool in this Engine, as Mistral's or GitHub's does in the pinned one.
  ['Other','0 of 2 set',['FIRECRAWL_API_KEY','GITHUB_TOKEN']],
 ]);
 // A keyless tier is said in the key's own row, in the Engine's words; a speech key stays Settings › Voice's.
 await expect(page.locator('#tk-keenable-api-key .panel-row__t')).toHaveText(rows[1].description);
 await expect(page.locator('#tk-browserbase-api-key .panel-row__t')).toContainText('local browser works without this');
 await expect(page.locator('#tk-elevenlabs-api-key')).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
 await page.screenshot({path:test.info().outputPath(`tool-keys-en-${width}.png`)});

 query(`update public.people set language='ar' where id='${owner}'`);
 await page.reload();
 await expect(page.locator('#tk-list')).toBeVisible();
 expect((await groupsOf(page)).map(([title,set])=>[title,set])).toEqual([
  ['البحث في النت','0 من 2 متحطوط'],['المتصفح','0 من 1 متحطوط'],['الصور والفيديو','0 من 1 متحطوط'],['الذاكرة','0 من 1 متحطوط'],['حاجات تانية','0 من 2 متحطوط']]);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
 await page.screenshot({path:test.info().outputPath(`tool-keys-ar-${width}.png`)});
 query(`update public.people set language='en' where id='${owner}'`);
});

test('setting a key and clearing it work as before, and its group counts it',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=tools');
 const row=page.locator('#tk-exa-api-key');
 await expect(async()=>{
  if(!await row.locator('#tk-exa-api-key-value').count()) await row.getByRole('button',{name:'Give a key'}).click();
  await expect(row.locator('#tk-exa-api-key-value')).toBeVisible({timeout:2000});
 }).toPass({timeout:30000});
 await row.locator('#tk-exa-api-key-value').fill('exa-playwright-never-drawn-0123456789');
 await row.getByRole('button',{name:'Save key'}).click();
 await expect(row.locator('#tk-exa-api-key-state')).toHaveText('A key is set');
 await expect(page.locator('#tk-group-web-set')).toHaveText('1 of 2 set');
 expect(fake.settings.profiles.get(space)!.env?.EXA_API_KEY).toBe('exa-playwright-never-drawn-0123456789');
 expect(await page.content()).not.toContain('exa-playwright-never-drawn-0123456789');

 await row.getByRole('button',{name:'Remove the EXA_API_KEY key'}).click();
 await expect(row.locator('#tk-exa-api-key-state')).toHaveText('No key yet');
 await expect(page.locator('#tk-group-web-set')).toHaveText('0 of 2 set');
 expect(fake.settings.profiles.get(space)!.env?.EXA_API_KEY).toBeUndefined();
});
