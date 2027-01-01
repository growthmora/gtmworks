import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { appByKey, appConfig } from '../lib/app-catalogue.mjs';
import { appOrigin } from './lane.mjs';
import appsEn from '../lib/messages/apps.en.json';
import { readsAlone } from './reads-in';
import { messages } from '../lib/i18n.mjs';

// #2514, #4130: one place on an Agent's own page says everything it can use. Its Tools tab holds its Apps with their
// states (the ones Connect apps computes), the Engine's own toolsets for its profile On then Off, and its standing
// permissions; its Learning tab holds its Skills. Writer has a profile of its own with Canva connected and Notion turned
// off; Lead's has Canva only. Every row is read from the Engine, and nothing switches a toolset. A read that fails says so
// in its group alone.
const query=(sql:string)=>laneRunAsync(sql);
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID(); const writer=randomUUID(); const editor=randomUUID();
const own=`ag-${writer.replaceAll('-','')}`;
// Editor's page is opened by no other case, so no earlier good read of its tools stands in for one that fails.
const editorProfile=`ag-${editor.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof fakeHermes>>;
const installed=(key:string)=>({url:`https://mcp.${key}.example/mcp`,auth:'oauth',...appConfig(appByKey(key)!,`${appOrigin}/api/apps/callback/${key}`).mcp_servers[key]});
const use=(key:string)=>(appsEn as Record<string,string>)[`use.${key}`];

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({browser},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 for(const name of [profile,own,editorProfile]) fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.profiles.get(profile)!.config.mcp_servers={canva:installed('canva')};
 fake.settings.appTokens.add(`${profile}:canva`);
 fake.settings.profiles.get(own)!.config.mcp_servers={canva:installed('canva'),notion:{...installed('notion'),enabled:false}};
 fake.settings.appTokens.add(`${own}:canva`);
 await query(`update public.people set language='en' where id in ('${omar}','20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000004')`);
 const page=await browser.newPage();
 try {
  await signIn(page,'omar@example.com','/c/pq-learning/home');
  await query(`do $$ begin
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
   insert into public.agent_profiles(agent_id,company_id,tools_confirmed) select '${writer}',id,true from public.companies where id='${company}';
   insert into public.agent_profiles(agent_id,company_id,tools_confirmed) select '${editor}',id,true from public.companies where id='${company}';
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${editor}','${company}','${randomUUID()}','Editor',false,'${editorProfile}');
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${writer}','${company}','${randomUUID()}','Writer',false,'${own}');
   insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','20000000-0000-0000-0000-000000000002','${writer}'),('${company}','20000000-0000-0000-0000-000000000004','${writer}');
  end $$;`);
 } finally { await page.close(); }
});
test.afterAll(async()=>{ await fake?.close(); });
test.afterEach(()=>{ fake.settings.toolsetsFail.clear(); });

const agentPage=(agent:string,tab='tools')=>`/c/pq-learning/agents/${agent}/${tab}`;
const panel=(page:Page)=>page.locator('#agp');
const appRows=(page:Page)=>panel(page).locator('.dp-tools .panel-row');
const toolRows=(page:Page)=>panel(page).locator('section[aria-labelledby="set-h-settingsTools"] .set-toolset');
// What the Engine lists and the install gives every Agent (lib/agent-toolsets.mjs), On first, then Off, as the fake words them.
const on=['web','terminal','file','code_execution','vision','video','image_gen','video_gen','x_search','skills','todo','kanban','memory','session_search','connections','clarify','delegation','cronjob','computer_use'];
const off=['browser','tts'];
// What would switch an App or a toolset, or add an App: an edit or a delete of an App or a tool, a write to the tools routes, or a
// new App server. The app and its worker also write settings, POST reads and test an App's connection, which change none of them.
const writes=()=>fake.settings.managementRequests.filter(request=>{
 const path=(request.path??'').split('?')[0];
 if(request.method==='GET') return false;
 return /^\/api\/tools\b/.test(path)||(/^\/api\/mcp\b/.test(path)&&(request.method!=='POST'||path==='/api/mcp/servers'));
}).length;

test('Writer\'s page lists its Apps with their states, the Engine\'s tools On then Off, and its Skills, with no Soon and nothing to switch',async({page})=>{
 await signIn(page,'manager@example.com',agentPage(writer));
 const tools=panel(page);
 await expect(tools.getByRole('heading',{name:'Connected tools'})).toBeVisible();
 await expect(tools.getByText('Soon',{exact:true})).toHaveCount(0);
 // Its Apps, each with its own state and a link to its own page.
 await expect.poll(()=>appRows(page).evaluateAll(rows=>rows.map(row=>[row.querySelector('.panel-row__t')!.textContent,row.querySelector('.panel-row__d')!.textContent,row.querySelector('.panel-row__meta')!.textContent])))
  .toEqual([['Canva',use('canva'),'Connected'],['Notion',use('notion'),'Turned off for it']]);
 await expect(appRows(page).getByRole('link',{name:'Canva'})).toHaveAttribute('href',/\/c\/pq-learning\/settings\?section=apps&app=canva$/);
 await expect(appRows(page).getByRole('link',{name:'Notion'})).toHaveAttribute('href',/\/c\/pq-learning\/settings\?section=apps&app=notion$/);
 // The Engine's own tools, On first and then Off.
 await expect(toolRows(page)).toHaveCount(on.length+off.length);
 expect(await toolRows(page).evaluateAll(rows=>rows.map(row=>[row.getAttribute('data-toolset'),row.getAttribute('data-on'),row.querySelector('.panel-row__meta')?.textContent??null]))).toEqual([
  ...on.map(name=>[name,'true',null]),...off.map(name=>[name,'false','Off'])]);
 // Its Skills are on its Learning tab, where they belong.
 await page.goto(agentPage(writer,'learning'));
 await expect(page.locator('#agp').locator('#set-h-skills')).toBeVisible();
 // A view: no button or switch in the Apps or the Tools, and nothing was written to the Engine by drawing it.
 await page.goto(agentPage(writer));
 await expect(panel(page).locator('.dp-tools, section[aria-labelledby="set-h-settingsTools"]').locator('button, [role="switch"], input')).toHaveCount(0);
 const before=writes();
 await page.goto(agentPage(lead));
 await expect.poll(()=>appRows(page).locator('.panel-row__t').allTextContents()).toEqual(['Canva']);
 expect(writes(),'nothing written to the Engine').toBe(before);
});

test('a Viewer reads the same rows, and an App is no link to a page they cannot open',async({page})=>{
 await signIn(page,'viewer@example.com',agentPage(writer));
 await expect.poll(()=>appRows(page).locator('.panel-row__t').allTextContents()).toEqual(['Canva','Notion']);
 await expect(appRows(page).getByRole('link')).toHaveCount(0);
 await expect(panel(page).locator('.dp-tools button, section[aria-labelledby="set-h-settingsTools"] button')).toHaveCount(0);
 await expect(toolRows(page)).toHaveCount(on.length+off.length);
});

test('a toolsets read the Engine fails says so in its own group, and the Apps and the Skills still draw; so does an Apps read that fails',async({page})=>{
 fake.settings.toolsetsFail.add(editorProfile);
 await signIn(page,'omar@example.com',agentPage(editor));
 const view=panel(page);
 await expect(view.locator('section[aria-labelledby="set-h-settingsTools"] .panel-empty')).toHaveText(`${messages.settingsAgentToolsUnread} ${messages.tryAgain}`); await expect(view.locator('section[aria-labelledby="set-h-settingsTools"] .panel-empty').getByRole('button',{name:'Try again'})).toBeVisible();
 await expect(toolRows(page)).toHaveCount(0);
 await expect.poll(()=>appRows(page).locator('.panel-row__t').allTextContents()).toEqual([]);
 await expect(view.locator('.dp-tools .panel-empty')).toHaveText('No connected tools.');
 await page.goto(agentPage(editor,'learning'));
 await expect(page.locator('#agp').locator('#set-h-skills')).toBeVisible();
 fake.settings.toolsetsFail.clear();
 // The Apps' own read fails alone: the tools and the Skills draw.
 await readsAlone(page);
 await page.route('**/api/company-apps?*agent=*',route=>route.request().url().includes('&test=')?route.continue():route.fulfill({status:500,json:{error:'appsFailed'}}));
 await page.goto(agentPage(writer));
 await expect(panel(page).locator('.dp-tools .panel-empty')).toHaveText(`${messages.agentToolsUnreadable} ${messages.tryAgain}`); await expect(panel(page).locator('.dp-tools .panel-empty').getByRole('button',{name:'Try again'})).toBeVisible();
 await expect(toolRows(page)).toHaveCount(on.length+off.length);
 await page.goto(agentPage(writer,'learning'));
 await expect(page.locator('#agp').locator('#set-h-skills')).toBeVisible();
});

// The page at the two widths, in the one dark theme whatever the person's device asks for (ADR 0070): the same rows, and
// nothing wider than the screen.
const [heading,apps,tools,connected,off_]=['Connected tools','Connected tools','Tools','Connected','Off'];
for(const width of [390,1440] as const)
 test(`${width}: the Apps and the Engine's tools read in one place, dark whatever the device asks, and fit the screen`,async({browser})=>{
  const context=await browser.newContext({viewport:{width,height:width===390?844:900},colorScheme:'light',...(width===390?{hasTouch:true,isMobile:true}:{})});
  const page=await context.newPage();
  try {
   await signIn(page,'manager@example.com',agentPage(writer));
   const view=panel(page);
   await expect(view.getByRole('heading',{name:heading})).toBeVisible();
   await expect(page.locator('html')).toHaveAttribute('dir','ltr');
   const appsHead=view.locator('.dp-tools .dp-label');
   await expect(appsHead).toHaveText(apps);
   await expect(view.locator('section[aria-labelledby="set-h-settingsTools"] .dp-label')).toHaveText(tools);
   await expect(appRows(page).first().locator('.panel-row__meta')).toHaveText(connected);
   await expect(toolRows(page)).toHaveCount(on.length+off.length);
   await expect(toolRows(page).last().locator('.panel-row__meta')).toHaveText(off_);
   await expect(appRows(page).first()).toBeVisible();
   // Each App links to its own page, and the tools read On first and then Off, at every width.
   await expect(appRows(page).first().getByRole('link')).toHaveAttribute('href',/\/c\/pq-learning\/settings\?section=apps&app=canva$/);
   await expect(toolRows(page).first()).toHaveAttribute('data-on','true');
   await expect(toolRows(page).last()).toHaveAttribute('data-on','false');
   await view.locator('section[aria-labelledby="set-h-settingsTools"]').scrollIntoViewIfNeeded();
   // The page is dark though the device asks for light, and no row is wider than the screen.
   const luminance=await view.evaluate(group=>{
    // The first background that paints, from the group up: the page's own surface, whichever element holds it.
    for(let element:Element|null=group;element;element=element.parentElement) {
     const [r,g,b,a=1]=(getComputedStyle(element).backgroundColor.match(/[\d.]+/g)||[]).map(Number);
     if(a>0.9) return (r+g+b)/3;
    }
    return -1;
   });
   expect(luminance).toBeGreaterThanOrEqual(0);
   expect(luminance).toBeLessThan(80);
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
   const overflow=await view.locator('.panel-row').evaluateAll((rows,limit)=>rows.filter(row=>row.getBoundingClientRect().right>limit+1||row.getBoundingClientRect().left<-1).length,width);
   expect(overflow).toBe(0);
  } finally {
   await context.close();
  }
 });
