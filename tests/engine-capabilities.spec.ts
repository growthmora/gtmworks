import { test, expect, freshSeed, laneRunAsync, laneRowsAsync } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { signIn } from './sign-in';

// Settings › Everything the Engine can do (#3707; design-reference-layout/app/r7-hermes.js): every capability of the
// Engine with where it lives in gtmworks. A search narrows the list, a row opens its home, a held row names its decision
// and a row shown in part names what finishes it. A Viewer, who works in no Settings page of the Company, has none.
const company='10000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
// The main Agent, on the Company's own profile, unless the lane already has one.
let lead='';
let made=false;
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 const id=randomUUID();
 await laneRunAsync(`insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile)
   select '${id}','${company}',gen_random_uuid(),'Lead',true,'${profile}'
   where not exists(select 1 from public.hermes_agents where company_id='${company}' and is_default)`);
 lead=(await laneRowsAsync<{id:string}>(`select id from public.hermes_agents where company_id='${company}' and is_default`))[0].id;
 made=lead===id;
});
test.afterAll(async()=>{ if(made) await laneRunAsync(`delete from public.hermes_agents where id='${lead}'`); });

test('a Manager finds a capability, reads where it lives, and opens its home',async({page})=>{
 await signIn(page,'manager@example.com','/c/rs-learning/settings?section=capabilities');
 const overlay=page.getByRole('main',{name:'Settings'});
 await expect(overlay.getByRole('heading',{name:'Everything the Engine can do'})).toBeVisible();
 await expect(overlay.getByRole('status').filter({hasText:/of 102$/})).toHaveText('102 of 102');
 for(const heading of ['Memory and learning','Skills','Scheduled work','Conversations and in-chat controls','Models and providers','Tools','Voice','Surfaces and operations'])
  await expect(overlay.getByRole('heading',{level:4,name:heading})).toBeVisible();
 // A held row names its decision and points at the Agent's Tools tab, where every held row is listed.
 const browser=overlay.getByRole('listitem').filter({has:page.getByText('Browser toolset',{exact:true})});
 await expect(browser).toContainText('Held off');
 await expect(browser).toContainText('ADR 0042: Not offered: gtmworks has its own surface for it.');
 await expect(browser.getByRole('link',{name:'See why Browser toolset is held'})).toHaveAttribute('href',`/c/rs-learning/agents/${lead}/tools#held-browser`);
 // A row the closing slice held names its decision, and the newly shown rows open where they live.
 const routing=overlay.getByRole('listitem').filter({has:page.getByText('Sub-agent backends and routing',{exact:true})});
 await expect(routing).toContainText('Held off');
 await expect(routing).toContainText('ADR 0074: Waiting on the Engine: no working management route in the pinned release yet.');
 await expect(routing.getByRole('link',{name:'See why Sub-agent backends and routing is held'})).toHaveAttribute('href',`/c/rs-learning/agents/${lead}/tools#held-subAgentRouting`);
 const quick=overlay.getByRole('listitem').filter({has:page.getByText('Quick commands',{exact:true})});
 await expect(quick).toContainText('Shown');
 await expect(quick.getByRole('link',{name:'Open Quick commands'})).toHaveAttribute('href',`/c/rs-learning/agents/${lead}/settings#set-h-quick`);
 // The tools' keys are an Administrator's alone: a Manager reads where Web search lives, with no way in.
 const web=overlay.getByRole('listitem').filter({has:page.getByText('Web search and extract',{exact:true})});
 await expect(web).toContainText("Where: Tools' keys");
 await expect(web.getByRole('link')).toHaveCount(0);
 // The search keeps the rows that hold every word typed.
 await overlay.getByRole('searchbox',{name:'Find a capability'}).fill('archive idle');
 await expect(overlay.getByRole('status').filter({hasText:/of 102$/})).toHaveText('1 of 102');
 await overlay.getByRole('link',{name:'Open Archive idle conversations'}).click();
 await expect(page).toHaveURL(`/c/rs-learning/agents/${lead}/settings#set-h-conversations`);
 await expect(page.getByRole('heading',{name:'Conversations'})).toBeVisible();
});

test('a search that finds nothing says so; a Viewer is not offered the page',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=capabilities');
 const overlay=page.getByRole('main',{name:'Settings'});
 await overlay.getByRole('searchbox',{name:'Find a capability'}).fill('zebra');
 await expect(overlay.getByText('No capability matches “zebra”.')).toBeVisible();
 await page.context().clearCookies();
 await signIn(page,'viewer@example.com','/c/rs-learning/settings?section=capabilities');
 await expect(page.getByRole('main',{name:'Settings'}).getByRole('heading',{name:'Everything the Engine can do'})).toHaveCount(0);
});
