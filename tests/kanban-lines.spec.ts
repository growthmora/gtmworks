import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { lockedSkills } from '../lib/shared-skills.mjs';
import { businessLinesSkill } from '../lib/business-lines-skill.mjs';

// The board shows and filters by Business line (#1158, spec #1050), over the fake Engine: the Company's lines are the
// business-lines Skill of its shared space, and each Card's line is its Engine `tenant`. The board's line filter offers
// every line (one no Card holds too), Whole Company and each name that is not a line a Card carries, and keeps only the
// Cards of the value chosen; each Card shows its line on the board and in its details, an old name marked as not a line.
// A line made in Settings is in the filter at once. A Company with no lines shows no filter and no line. The Arabic words
// are «خط العمل», «كل خطوط العمل», «الشركة كلها» and «مش خط عمل», and the word Project is gone in both languages.
// New card (#1161) offers the lines and Whole company as a choice, never a typed name, starting on the line the board
// is filtered by; the server refuses a slug that is not one of the Company's lines.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const rs='10000000-0000-0000-0000-000000000001';
const rsProfile=`co-${rs.replaceAll('-','')}`;
const space=`cs-${rs.replaceAll('-','')}`;
const ads=randomUUID(), adsProfile=`ag-${ads.replaceAll('-','')}`;
const omar=`(select id from auth.users where email='omar@example.com')`;
const board='/c/rs-learning/work/board';
const lines=[{slug:'rs-learning',name:'RS Learning',description:'The online platform.'},{slug:'offline-courses',name:'Offline courses',description:'Workshops in Cairo.'}];
let fake:Awaited<ReturnType<typeof laneHermes>>;
const cards:Record<string,string>={};
const tenantOf=(title:string)=>fake.settings.kanban.tasks.find(found=>found.title===title)?.tenant??null;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 query(`do $$ begin
   insert into public.agent_profiles(agent_id,company_id) values ('${ads}','${rs}');
   insert into public.hermes_agents(id,company_id,name,speciality,is_default,profile) values ('${ads}','${rs}','Ads','Runs the ads.',false,'${adsProfile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${rs}','${rsProfile}',true)
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  end $$;`);
 fake.settings.profiles.set(rsProfile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.profiles.set(space,{soul:'',provider:'auto',model:'',key:null,config:{},credentials:{}});
 fake.settings.skills.set(space,new Map(lockedSkills.map(({name,content})=>[name,content])));
 setLines(lines);
 const put=(name:string,fields:Record<string,unknown>)=>{ cards[name]=fake.settings.kanban.task({status:'todo',assignee:adsProfile,...fields}).id; };
 put('platform',{title:'January platform offer',tenant:'rs-learning'});
 put('whole',{title:'Fix the Odoo invoices'});
 put('old',{title:'Spring launch ads',tenant:'Spring launch'});
});
test.afterAll(async()=>{ query(`update public.people set language='en' where id=${omar}`); await fake?.close(); });

function setLines(made:typeof lines) { fake.settings.skills.get(space)!.set('business-lines',businessLinesSkill(made)); }
const cardOn=(page:Page,id:string)=>page.locator(`#board-cols .kcard[data-card="${id}"]`);
const shownCards=(page:Page)=>page.locator('#board-cols .kcard');
const filterButton=(page:Page,name='Business line')=>page.getByRole('button',{name,exact:true});
const choose=async(page:Page,value:string|RegExp,menu='Business line')=>{
 await page.locator('#bf-line').click();
 await page.getByRole('menu',{name:menu}).getByRole('menuitemradio',{name:value,exact:true}).click();
};

test('the board offers every line, Whole company and a name that is not a line, and shows only the Cards of the value chosen',async({page})=>{
 await signIn(page,'omar@example.com',board);
 await expect(cardOn(page,cards.platform)).toBeVisible();
 // Each Card shows its line on its tile: a line by its name, Whole company, an old name marked as not a line.
 await expect(cardOn(page,cards.platform).locator('.card-line')).toHaveText('RS Learning');
 await expect(cardOn(page,cards.whole).locator('.card-line')).toHaveText('Whole company');
 await expect(cardOn(page,cards.old).locator('.card-line')).toHaveText('Spring launchnot a line');
 await expect(page.getByRole('article',{name:/^January platform offer.*Business line: RS Learning/})).toBeVisible();
 const all=await shownCards(page).count();
 await filterButton(page).click();
 await expect(page.getByRole('menu',{name:'Business line'}).getByRole('menuitemradio')).toHaveText(['All lines','RS Learning','Offline courses','Whole company','Spring launchnot a line']);
 await page.getByRole('menu',{name:'Business line'}).getByRole('menuitemradio',{name:'RS Learning'}).click();
 await expect(shownCards(page)).toHaveCount(1);
 await expect(cardOn(page,cards.platform)).toBeVisible();
 await expect(filterButton(page,'Business line: RS Learning')).toBeFocused();
 // A Card made while a line is chosen is made in it: its tenant is the line's slug.
 await page.getByRole('button',{name:'New card'}).click();
 const dialog=page.getByRole('dialog',{name:'New card'});
 await expect(dialog.getByRole('button',{name:'Business line: RS Learning'})).toBeVisible();
 await expect(dialog.locator('input[type="text"], textarea')).toHaveCount(2);
 await dialog.getByPlaceholder('Title').fill('Platform reel');
 await dialog.getByRole('button',{name:'Add card'}).click();
 await expect(dialog).toHaveCount(0);
 await expect(shownCards(page)).toHaveCount(2);
 expect(tenantOf('Platform reel')).toBe('rs-learning');
 await choose(page,'Whole company');
 await expect(shownCards(page)).toHaveCount(1);
 await expect(cardOn(page,cards.whole)).toBeVisible();
 await choose(page,/^Spring launch\s*not a line$/);
 await expect(shownCards(page)).toHaveCount(1);
 await expect(cardOn(page,cards.old)).toBeVisible();
 await expect(filterButton(page,'Business line: Spring launch (not a line)')).toBeVisible();
 // A line no Card holds yet filters to nothing.
 await choose(page,'Offline courses');
 await expect(shownCards(page)).toHaveCount(0);
 await expect(page.getByText('No cards match').first()).toBeVisible();
 await page.getByRole('button',{name:'Clear filters'}).click();
 await expect(shownCards(page)).toHaveCount(all+1);
 await expect(page.locator('.work-root')).not.toContainText(/project/i);
 for(const width of [1440,390]) { await page.setViewportSize({width,height:900}); await page.screenshot({path:`test-results/screenshots/board-lines-${width}.png`}); }
 await page.setViewportSize({width:1280,height:720});
});

test('Card details name the Card\'s line, Whole company, or the name marked as not a line',async({page})=>{
 await signIn(page,'omar@example.com',board);
 for(const [id,said] of [[cards.platform,'Business line:RS Learning'],[cards.whole,'Business line:Whole company'],[cards.old,'Business line:Spring launchnot a line']]) {
  await page.goto(`${board}?card=${id}`);
  const details=page.getByRole('dialog').getByRole('complementary',{name:'Card details'});
  await expect(details).toContainText(said);
  await expect(details).not.toContainText('Project');
 }
});

test('a line made in Settings is in the board\'s filter at once',async({page})=>{
 setLines(lines.slice(0,1));
 await signIn(page,'omar@example.com',board);
 await filterButton(page).click();
 await expect(page.getByRole('menu',{name:'Business line'}).getByRole('menuitemradio')).toHaveText(['All lines','RS Learning','Whole company','Spring launchnot a line']);
 await page.keyboard.press('Escape');
 await page.goto('/c/rs-learning/settings?section=lines');
 const overlay=page.locator('.sov');
 await expect(async()=>{
  await overlay.locator('#bl-name').fill('Offline courses');
  await overlay.locator('#bl-description').fill('Workshops in Cairo.');
  await overlay.locator('#bl-add').click();
  await expect(overlay.locator('#bl-offline-courses')).toBeVisible({timeout:3000});
 }).toPass({timeout:30000});
 await page.goto(board);
 await filterButton(page).click();
 await expect(page.getByRole('menu',{name:'Business line'}).getByRole('menuitemradio')).toHaveText(['All lines','RS Learning','Offline courses','Whole company','Spring launchnot a line']);
 await page.keyboard.press('Escape');
 // And in New card, where a Card is made under it.
 await page.getByRole('button',{name:'New card'}).click();
 const dialog=page.getByRole('dialog',{name:'New card'});
 await dialog.getByRole('button',{name:'Business line: Whole company'}).click();
 await expect(dialog.getByRole('menu',{name:'Business line'}).getByRole('menuitemradio')).toHaveText(['RS Learning','Offline courses','Whole company']);
 await dialog.getByRole('menuitemradio',{name:'Offline courses'}).click();
 await dialog.getByPlaceholder('Title').fill('Workshop poster');
 await dialog.getByRole('button',{name:'Add card'}).click();
 await expect(dialog).toHaveCount(0);
 expect(tenantOf('Workshop poster')).toBe('offline-courses');
 setLines(lines);
});

test('in Arabic the filter, its values and a Card\'s line read in Egyptian Arabic, with no word for Project',async({page})=>{
 query(`update public.people set language='ar' where id=${omar}`);
 await signIn(page,'omar@example.com',board);
 await expect(cardOn(page,cards.whole).locator('.card-line')).toHaveText('الشركة كلها');
 await expect(cardOn(page,cards.old).locator('.card-line')).toHaveText('Spring launchمش خط عمل');
 await filterButton(page,'خط العمل').click();
 await expect(page.getByRole('menu',{name:'خط العمل'}).getByRole('menuitemradio')).toHaveText(['كل خطوط العمل','RS Learning','Offline courses','الشركة كلها','Spring launchمش خط عمل']);
 await page.getByRole('menu',{name:'خط العمل'}).getByRole('menuitemradio',{name:'الشركة كلها'}).click();
 await expect(filterButton(page,'خط العمل: الشركة كلها')).toBeFocused();
 await page.getByRole('button',{name:'بطاقة جديدة'}).click();
 const dialog=page.getByRole('dialog',{name:'بطاقة جديدة'});
 await dialog.getByRole('button',{name:'خط العمل: الشركة كلها'}).click();
 await expect(dialog.getByRole('menu',{name:'خط العمل'}).getByRole('menuitemradio')).toHaveText(['RS Learning','Offline courses','الشركة كلها']);
 await expect(dialog).not.toContainText('مشروع');
 await page.keyboard.press('Escape');
 await page.keyboard.press('Escape');
 await expect(dialog).toHaveCount(0);
 await expect(page.locator('.work-root')).not.toContainText('مشروع');
 await page.goto(`${board}?card=${cards.platform}`);
 await expect(page.getByRole('dialog').getByRole('complementary',{name:'تفاصيل البطاقة'})).toContainText('خط العمل:RS Learning');
 await page.goto('/c/rs-learning/work/list');
 await expect(page.getByRole('combobox',{name:'خط العمل'})).toBeVisible();
 await expect(page.locator('.work-root')).not.toContainText('مشروع');
 query(`update public.people set language='en' where id=${omar}`);
});

test('a Company with no lines shows no line filter and no line on its Cards',async({page})=>{
 setLines([]);
 try {
  await signIn(page,'omar@example.com',board);
  await expect(cardOn(page,cards.old)).toBeVisible();
  await expect(page.locator('#bf-line')).toHaveCount(0);
  await expect(page.locator('#board-cols .card-line')).toHaveCount(0);
  await page.getByRole('button',{name:'New card'}).click();
  const dialog=page.getByRole('dialog',{name:'New card'});
  await expect(dialog.getByRole('button',{name:/^Assignee/})).toBeVisible();
  await expect(dialog.locator('#nc-line')).toHaveCount(0);
  await expect(dialog.locator('input[type="text"], textarea')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await page.goto(`${board}?card=${cards.old}`);
  const details=page.getByRole('dialog').getByRole('complementary',{name:'Card details'});
  await expect(details.getByRole('button',{name:'Assignee: Ads'})).toBeVisible();
  await expect(details).not.toContainText('Business line');
  await expect(details).not.toContainText('Spring launch');
  await page.goto('/c/rs-learning/work/list');
  await expect(page.locator('.table tbody tr').first()).toBeVisible();
  await expect(page.getByRole('combobox',{name:'Business line'})).toHaveCount(0);
 } finally { setLines(lines); }
});

test('a Card made straight on the server carries a line\'s slug or no tenant; a name that is not a line is refused',async({page})=>{
 await signIn(page,'omar@example.com',board);
 const make=(title:string,line?:unknown)=>page.request.post('/api/board/cards',{data:{company:rs,key:randomUUID(),title,description:'',assignee:'',publishOn:'',...line===undefined?{}:{line}}});
 expect((await make('Course ad','offline-courses')).status()).toBe(200);
 expect(tenantOf('Course ad')).toBe('offline-courses');
 expect((await make('Shared Page post')).status()).toBe(200);
 expect(tenantOf('Shared Page post')).toBeNull();
 const before=fake.settings.kanban.tasks.length;
 for(const line of ['Spring launch','RS Learning','no-such-line']) {
  const refused=await make(`Typed ${line}`,line);
  expect(refused.status()).toBe(400);
  expect(await refused.json()).toEqual({error:'cardLineInvalid'});
 }
 // The old typed Project field is refused too, never made under Whole Company.
 const typed=await page.request.post('/api/board/cards',{data:{company:rs,key:randomUUID(),title:'Typed project',description:'',assignee:'',publishOn:'',project:'Spring launch'}});
 expect(typed.status()).toBe(400);
 expect(fake.settings.kanban.tasks.length).toBe(before);
});
