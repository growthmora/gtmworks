import { test, expect, freshSeed, type Page, type Locator } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #1639: every chevron that leads on points where reading goes, as the reference swaps chevron for chevronRight when
// the page is not right to left (design-reference/app.js, FLIP): right in the English interface, left in the Arabic
// one. The places: a folder row of an Agent's Library and the Library's breadcrumb, the projects' folder picker's open
// button and breadcrumb, the sidebar's "All conversations" and the look window's "All settings". Each is read as the
// page draws it: the way the icon's path is drawn, turned by every transform the page puts on it and its ancestors.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const main=`co-${company.replaceAll('-','')}`;
const agent=randomUUID();
const profile=`ag-${agent.replaceAll('-','')}`;
const work=`/opt/data/work/${profile}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.use({viewport:{width:1440,height:900}});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.bundledPlugin=true;
 for(const one of [main,profile]) fake.settings.profiles.set(one,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.files.set(work,[{name:'tidewater',isFolder:true},{name:'brief.md',size:4,mtime:1763500000}]);
 fake.settings.files.set(`${work}/tidewater`,[{name:'launch',isFolder:true}]);
 fake.settings.files.set(`${work}/tidewater/launch`,[]);
 query(`do $$ begin
  update public.people set language='en' where id='${omar}';
  update public.companies set conversation_socket=true where id='${company}';
  insert into public.agent_profiles(agent_id,company_id) values ('${agent}','${company}');
  insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Mira','Social',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${main}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{
 query(`update public.people set language='en' where id='${omar}'`);
 await fake?.close();
});

/** Which way the chevron points as drawn: its path's first stroke, turned by every horizontal flip on it and above it. */
const pointing=(icon:Locator)=>icon.evaluate(svg=>{
 const drawn=/^M[\d.]+ [\d.]+l(-?[\d.]+)/.exec(svg.querySelector('path')?.getAttribute('d')??'');
 if(!drawn) throw new Error('not a chevron');
 let way=Number(drawn[1])<0?-1:1;
 for(let at:Element|null=svg;at;at=at.parentElement){
  const transform=getComputedStyle(at).transform;
  if(transform&&transform!=='none'&&new DOMMatrix(transform).a<0) way=-way;
 }
 return way<0?'left':'right';
});

async function everyArrow(page:Page,dir:'ltr'|'rtl') {
 const forward=dir==='ltr'?'right':'left';
 await expect(page.locator('html')).toHaveAttribute('dir',dir);
 // The sidebar's "All conversations".
 expect(await pointing(page.locator('.sb-all .gw-icon').last())).toBe(forward);

 // The Agent's Library: a folder row, then that folder opened and its breadcrumb.
 const details=page.locator('.details');
 await details.locator('#dp-tab-files').click();
 const library=details.locator('.dp-library');
 const folder=library.locator('li.lib-file',{hasText:'tidewater'});
 await expect(folder.locator('.lib-chev')).toBeVisible({timeout:20000});
 expect(await pointing(folder.locator('.lib-chev'))).toBe(forward);
 await folder.getByRole('button').first().click();
 await expect(library.locator('.lib-crumbs__cur')).toContainText('tidewater');
 expect(await pointing(library.locator('.lib-crumbs .gw-icon'))).toBe(forward);

 // The projects' folder picker: a folder's open button, then that folder opened and its breadcrumb.
 await page.locator('.prj-sec .prj-add').click();
 const picker=page.locator('dialog.pk-dlg');
 await picker.locator('.pk-agent',{hasText:'Mira'}).click();
 const open=picker.locator('.pk-li',{hasText:'tidewater'}).locator('.pk-open');
 await expect(open).toBeVisible({timeout:20000});
 expect(await pointing(open.locator('.gw-icon'))).toBe(forward);
 await open.click();
 await expect(picker.locator('.pk-crumb[aria-current="location"]')).toHaveText('tidewater');
 expect(await pointing(picker.locator('.pk-crumbs .gw-icon'))).toBe(forward);
 await page.keyboard.press('Escape');
 await expect(picker).toHaveCount(0);

 // The look window's "All settings", from the Look row in the Agent's Settings.
 await page.goto(`/c/rs-learning/settings?agent=${agent}`);
 await page.locator('#set-look .lk-hit').click();
 const all=page.locator('.lk-all .gw-icon');
 await expect(all).toBeVisible();
 expect(await pointing(all)).toBe(forward);
}

test('every forward chevron points right in English and left in Arabic',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/rs-learning/chat/${agent}`);
 await everyArrow(page,'ltr');
 query(`update public.people set language='ar' where id='${omar}'`);
 await page.goto(`/c/rs-learning/chat/${agent}`);
 await everyArrow(page,'rtl');
});
