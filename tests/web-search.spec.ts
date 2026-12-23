import { test, expect, freshSeed, laneRunAsync, laneRowsAsync } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { signIn } from './sign-in';

// The Tools and safety slice of #3707 (design-reference-layout/app/settings-engine.js "Web search uses"): Settings › Tools
// says what every Agent searches the web with, from the backends the Engine's own picker says the Company can use now,
// and an Administrator applies one to every Agent's profile, each Agent written one Activity log row. A backend appears
// once its key is given; nothing about it is stored in gtmworks, and no other Role reads or changes it.
const company='10000000-0000-0000-0000-000000000001';
const hex=company.replaceAll('-','');
const co=`co-${hex}`; const writer='ag-e9260000000000000000000000000002';
const [lead,writing]=['e9260000-0000-0000-0000-000000000001','e9260000-0000-0000-0000-000000000002'];
let fake:Awaited<ReturnType<typeof laneHermes>>;
// The pinned release's web search keys (hermes_cli/config_defaults.py), so Settings › Tools draws its Web search group.
const tool=(env:string,description:string,url:string)=>({env,provider:'',label:'',primary:false,password:true,category:'tool',description,url,tools:['web_search','web_extract']});
const webKeys=[
 tool('EXA_API_KEY','Exa API key for AI-native web search and contents','https://exa.ai/'),
 tool('TAVILY_API_KEY','Tavily API key for AI-native web search and extract (optional — keyless works when Tavily is selected)','https://app.tavily.com/home'),
];

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.envRows=[...fake.settings.envRows,...webKeys];
 const profile=()=>({soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},env:{}});
 await giveSharedSpace(fake,company,profile());
 fake.settings.profiles.set(co,profile()); fake.settings.profiles.set(writer,profile());
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
   ('${lead}','${company}','e9260000-0000-0000-0000-000000000011','Lead',true,'${co}'),
   ('${writing}','${company}','e9260000-0000-0000-0000-000000000012','Writer',false,'${writer}');
  insert into public.agent_profiles(agent_id,company_id) values ('${writing}','${company}');
  insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) values ('${company}','${co}',true,true);
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });
const searchOf=(profile:string)=>fake.settings.profiles.get(profile)?.config?.web?.search_backend??null;

test('an Administrator applies what every Agent searches with, from the backends the Engine can use now, and each Agent written is logged',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=tools');
 const uses=page.getByRole('combobox',{name:'Web search uses'});
 // An Engine none of whose keyless backends answers falls back to Firecrawl, which nothing makes ready: the picker names it
 // as not offered, so the Administrator sees a search would fail until one is picked (docs/engine-probes/tools-safety.md T3).
 fake.settings.searchDefault='firecrawl';
 await page.reload();
 await expect(uses).toHaveValue('firecrawl');
 await expect(uses.getByRole('option',{name:'firecrawl (not offered now)'})).toBeDisabled();
 // A fresh Engine searches with a keyless backend; a backend without its key is not offered.
 fake.settings.searchDefault='keenable';
 await page.reload();
 await expect(uses).toHaveValue('keenable');
 await expect(uses.getByRole('option')).toHaveText(['Exa · Free (keyless)','Keenable · Free (keyless)']);
 // A key given makes its backend ready on every Agent's profile, and the list offers it.
 for(const profile of [co,writer]) fake.settings.profiles.get(profile)!.env={TAVILY_API_KEY:'tvly-test-key'};
 await page.reload();
 await expect(page.getByRole('combobox',{name:'Web search uses'}).getByRole('option')).toHaveText(['Exa · Free (keyless)','Keenable · Free (keyless)','Tavily']);
 await page.getByRole('combobox',{name:'Web search uses'}).selectOption({label:'Tavily'});
 await expect(page.getByText('Web search applied to every agent.')).toBeVisible();
 await expect.poll(()=>[searchOf(co),searchOf(writer)]).toEqual(['tavily','tavily']);
 await expect.poll(async()=>(await laneRowsAsync<{agent:string,old:string,new:string}>(`select agent_id::text as agent,details->>'old' as old,details->>'new' as new
  from public.company_log where company_id='${company}' and action='agent_setting_changed' and details->>'setting'='web_search' order by agent_id`)))
  .toEqual([{agent:lead,old:'keenable',new:'tavily'},{agent:writing,old:'keenable',new:'tavily'}]);
 // An Agent whose profile cannot use the backend is named, not written.
 fake.settings.profiles.get(writer)!.env={};
 fake.settings.profiles.get(writer)!.config.web={search_backend:'exa'};
 await page.reload();
 await expect(page.getByText('Searching another way than Tavily on 1 of the two agents.')).toBeVisible();
 await page.getByRole('combobox',{name:'Web search uses'}).selectOption({label:'Tavily'});
 await expect(page.getByRole('alert').filter({hasText:'The company cannot use it on Writer now'})).toBeVisible();
 expect(searchOf(writer)).toBe('exa');
 // An Engine whose keys list names no web key still searches with a keyless backend: the picker is a Web search group of its own.
 const keyed=fake.settings.envRows;
 fake.settings.envRows=keyed.filter(row=>!webKeys.some(key=>key.env===row.env));
 await page.reload();
 await expect(page.getByRole('region',{name:'Web search'}).getByRole('combobox',{name:'Web search uses'})).toBeVisible();
 fake.settings.envRows=keyed;
});

test('a Manager is offered no web search picker, and the route refuses their read and their apply',async({page})=>{
 await signIn(page,'manager@example.com','/c/rs-learning/settings?section=tools');
 await expect(page.getByRole('combobox',{name:'Web search uses'})).toHaveCount(0);
 expect((await page.request.get(`/api/settings-parts?company=${company}&part=webSearch`)).status()).toBe(403);
 expect((await page.request.post('/api/web-search',{data:{company,value:'exa'}})).status()).toBe(403);
 expect(searchOf(co)).toBe('tavily');
});
