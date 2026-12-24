import { test, expect, freshSeed, laneRunAsync, laneRowsAsync } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { signIn } from './sign-in';

// The Models slice of #3707: Settings › Tools says what every Agent makes videos with, from the backends the Engine's own
// picker says the Company can use now (docs/engine-probes/models.md M3), and an Administrator applies one to every Agent's
// profile, each Agent written one Activity log row. A backend appears once its key is given; the Nous row never does.
// Nothing about it is stored in gtmworks, and no other Role reads or changes it.
const company='10000000-0000-0000-0000-000000000001';
const hex=company.replaceAll('-','');
const co=`co-${hex}`; const writer='ag-e9370000000000000000000000000002';
const [lead,writing]=['e9370000-0000-0000-0000-000000000001','e9370000-0000-0000-0000-000000000002'];
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 const profile=()=>({soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},env:{}});
 await giveSharedSpace(fake,company,profile());
 fake.settings.profiles.set(co,profile()); fake.settings.profiles.set(writer,profile());
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
   ('${lead}','${company}','e9370000-0000-0000-0000-000000000011','Lead',true,'${co}'),
   ('${writing}','${company}','e9370000-0000-0000-0000-000000000012','Writer',false,'${writer}');
  insert into public.agent_profiles(agent_id,company_id) values ('${writing}','${company}');
  insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) values ('${company}','${co}',true,true);
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });
const videoOf=(profile:string)=>fake.settings.profiles.get(profile)?.config?.video_gen?.provider??null;

test('an Administrator applies what every Agent makes videos with, from the backends the Engine can use now, and each Agent written is logged',async({page})=>{
 // With no key and a Nous sign-in, nothing is offered: the Nous row is the Engine's but never gtmworks's.
 fake.settings.defaultCredentials.nous='test-nous-token';
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=tools');
 const media=page.getByRole('region',{name:'Images and video'});
 await expect(media.getByText('No video backend can run now. Give one of the video keys below.')).toBeVisible();
 await expect(page.getByRole('combobox',{name:'Videos are made with'})).toHaveCount(0);
 // A key given makes its backend ready on every Agent's profile, and the list offers it.
 for(const profile of [co,writer]) fake.settings.profiles.get(profile)!.env={FAL_KEY:'fal-test-key',OPENROUTER_API_KEY:'or-test-key'};
 await page.reload();
 const uses=page.getByRole('combobox',{name:'Videos are made with'});
 // Nothing was picked for any Agent yet, and the list says so instead of reading as the first backend.
 await expect(uses.getByRole('option')).toHaveText(['Nothing yet','FAL','OpenRouter']);
 await expect(uses).toHaveValue('');
 await uses.selectOption({label:'OpenRouter'});
 await expect(page.getByText('Video backend applied to every agent.')).toBeVisible();
 await expect.poll(()=>[videoOf(co),videoOf(writer)]).toEqual(['openrouter','openrouter']);
 await expect.poll(async()=>(await laneRowsAsync<{agent:string,new:string}>(`select agent_id::text as agent,details->>'new' as new
  from public.company_log where company_id='${company}' and action='agent_setting_changed' and details->>'setting'='video_provider' order by agent_id`)))
  .toEqual([{agent:lead,new:'OpenRouter'},{agent:writing,new:'OpenRouter'}]);
 // An Agent whose profile cannot use the backend is named, not written.
 fake.settings.profiles.get(writer)!.env={FAL_KEY:'fal-test-key'};
 fake.settings.profiles.get(writer)!.config.video_gen={provider:'fal'};
 await page.reload();
 await expect(page.getByText('Making videos another way than OpenRouter on 1 of the two agents.')).toBeVisible();
 await page.getByRole('combobox',{name:'Videos are made with'}).selectOption({label:'OpenRouter'});
 await expect(page.getByRole('alert').filter({hasText:'The company cannot use it on Writer now'})).toBeVisible();
 expect(videoOf(writer)).toBe('fal');
});

test('a Manager is offered no video backend picker, and the route refuses their read and their apply',async({page})=>{
 await signIn(page,'manager@example.com','/c/rs-learning/settings?section=tools');
 await expect(page.getByRole('combobox',{name:'Videos are made with'})).toHaveCount(0);
 expect((await page.request.get(`/api/settings-parts?company=${company}&part=videoBackend`)).status()).toBe(403);
 expect((await page.request.post('/api/video-provider',{data:{company,value:'FAL'}})).status()).toBe(403);
 expect(videoOf(co)).toBe('openrouter');
});
