import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #2515: searching Connect apps for a service it lacks says what else reaches it. Lead keeps the Company's profile and
// has `google-workspace`; the Writer, an Agent only the Owner sees, has its own profile and `inbox-triage`. A search that
// matches no App lists the Skills whose name or description holds it, with the Agents that have each, read from the
// Engine now; a Viewer, who sees only Lead, is never shown the Writer's Skill. Every empty search offers "Your own tool
// (MCP)" (the Owner's to add), and one no Skill answers either says nothing reaches it today. The screen keeps and writes
// nothing: no request but a read is made.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const viewerId='20000000-0000-0000-0000-000000000004';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
const writer=randomUUID();
const writerProfile=`ag-${writer.replaceAll('-','')}`;
const skillMd=(name:string,description:string)=>`---\nname: ${name}\ndescription: ${description}\n---\n\nDo the thing.\n`;
const workspace='Gmail, Calendar, Drive, Docs, Sheets via gws CLI or Python';
let fake:Awaited<ReturnType<typeof fakeHermes>>;
test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({browser},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.bundledPlugin=true;
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.profiles.set(writerProfile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.skills.set(profile,new Map([['google-workspace',skillMd('google-workspace',workspace)]]));
 fake.settings.skills.set(writerProfile,new Map([['inbox-triage',skillMd('inbox-triage','Sorts the shared Gmail inbox into who answers what.')]]));
 query(`update public.people set language='en' where id in ('${omar}','${viewerId}')`);
 const page=await browser.newPage();
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  query(`do $$ begin
   insert into public.agent_profiles(agent_id,company_id) values ('${writer}','${company}');
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
    ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}'),
    ('${writer}','${company}','${randomUUID()}','Writer',false,'${writerProfile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  end $$;`);
 } finally { await page.close(); }
});
test.afterAll(async()=>{ await fake?.close(); });

const sheetOf=(page:Page)=>page.locator('dialog.apps-sheet');
// Every request the screen makes that is not a read: it keeps and writes nothing. What every page sends whatever its
// screen does is not the screen's: Next's own, the error monitoring, and the root layout's mark that a person moved to
// another page, which an automatic update waits on (lib/install-use.tsx,
// docs/adr/0020-update-now-through-an-updater-on-the-host.md, #2889, #2949).
const sentByEveryPage=(path:string)=>/^\/(_next|monitoring)\b/.test(path)||path==='/api/install-use';
const writes=(page:Page)=>{ const made:string[]=[]; page.on('request',request=>{ const path=new URL(request.url()).pathname; if(request.method()!=='GET'&&!sentByEveryPage(path)) made.push(`${request.method()} ${path}`); }); return made; };

async function searchFor(page:Page,words:string) {
 await page.goto('/c/rs-learning/home');
 await page.locator('#btn-apps').click();
 await expect(sheetOf(page).locator('#apps-q')).toBeFocused();
 await expect(sheetOf(page).locator('.app-card').first()).toBeVisible();
 await sheetOf(page).locator('#apps-q').fill(words);
}

test('a search no App answers lists the Skills that reach it with their Agents, in English, in both themes',async({page},testInfo)=>{
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 // Counted from after the sign-in, which is itself a write.
 const made=writes(page);
 await searchFor(page,'gmail');
 const sheet=sheetOf(page);
 const reach=sheet.locator('#apps-reach');
 await expect(sheet.locator('.tpl-empty b')).toHaveText('No app matches “gmail”');
 await expect(reach.getByRole('heading',{name:'These Skills your Agents already have may reach it:'})).toBeVisible();
 const skills=reach.locator('.apps-reach__skill');
 await expect(skills).toHaveCount(2);
 await expect(skills.nth(0)).toContainText('google-workspace');
 await expect(skills.nth(0)).toContainText(workspace);
 await expect(skills.nth(0).locator('a')).toHaveText(['google-workspace','Lead']);
 await expect(skills.nth(1)).toContainText('inbox-triage');
 await expect(skills.nth(1).locator('a')).toHaveText(['inbox-triage','Writer']);
 await expect(skills.nth(0).locator('a').first()).toHaveAttribute('href',`/c/rs-learning/settings?agent=${lead}#set-h-skills`);
 await expect(skills.nth(1).locator('a').first()).toHaveAttribute('href',`/c/rs-learning/settings?agent=${writer}#set-h-skills`);
 await expect(reach).toContainText('If it has an MCP server, it can be added as “Your own tool (MCP)”.');
 await expect(reach.locator('#apps-reach-none')).toHaveCount(0);
 // The same words a part of the name or the description holds, in the case typed.
 await sheet.locator('#apps-q').fill('SHEETS');
 await expect(skills).toHaveText([/google-workspace/]);
 for(const theme of ['light','dark'] as const) {
  await page.emulateMedia({colorScheme:theme});
  await expect(reach).toBeVisible();
  await testInfo.attach(`reach-${theme}`,{body:await page.screenshot(),contentType:'image/png'});
 }
 // A Skill's link leaves the sheet for the page of an Agent that has it, at its Skills.
 await skills.nth(0).locator('a').first().click();
 await expect(page).toHaveURL(new RegExp(`/c/rs-learning/settings\\?agent=${lead}`));
 await expect(sheetOf(page)).toHaveCount(0);
 expect(made,'a search and its Skills are only read').toEqual([]);
});

test('a search no App and no Skill answers says nothing reaches it today, and Your own tool (MCP) opens from every empty search',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 await searchFor(page,'whatsapp');
 const sheet=sheetOf(page);
 await expect(sheet.locator('#apps-reach-none')).toHaveText('Nothing in gtmworks reaches “whatsapp” today.');
 await expect(sheet.locator('.apps-reach__skill')).toHaveCount(0);
 await expect(sheet.locator('#apps-reach-own-line')).toContainText('Your own tool (MCP)');
 await sheet.locator('#apps-reach-own').click();
 await expect(sheet.locator('#own-name')).toBeVisible();
});

test('the same in Egyptian Arabic, in both themes',async({page},testInfo)=>{
 query(`update public.people set language='ar' where id='${omar}'`);
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  await searchFor(page,'gmail');
  const sheet=sheetOf(page);
  const reach=sheet.locator('#apps-reach');
  await expect(sheet.locator('.tpl-empty b')).toHaveText('مفيش تطبيق فيه «gmail»');
  await expect(reach.getByRole('heading',{name:'المهارات دي عند وكلائك دلوقتي، وممكن توصّل له:'})).toBeVisible();
  await expect(reach.locator('.apps-reach__skill code')).toHaveText(['google-workspace','inbox-triage']);
  await expect(reach).toContainText('لو ليه سيرفر MCP، ممكن تضيفه كـ«أداة بتاعتك (MCP)».');
  await expect(reach.locator('#apps-reach-own')).toHaveText('ضيف أداة بتاعتك');
  await sheet.locator('#apps-q').fill('whatsapp');
  await expect(sheet.locator('#apps-reach-none')).toHaveText('مفيش حاجة في gtmworks بتوصّل لـ«whatsapp» دلوقتي.');
  await sheet.locator('#apps-q').fill('gmail');
  for(const theme of ['light','dark'] as const) {
   await page.emulateMedia({colorScheme:theme});
   await expect(reach).toBeVisible();
   await testInfo.attach(`reach-ar-${theme}`,{body:await page.screenshot(),contentType:'image/png'});
  }
 } finally { query(`update public.people set language='en' where id='${omar}'`); }
});

test('a Viewer is never shown a Skill of an Agent they do not see, and has no button to add a tool',async({browser})=>{
 const context=await browser.newContext(); const viewer=await context.newPage();
 try {
  await signIn(viewer,'viewer@example.com','/c/rs-learning/home');
  await searchFor(viewer,'gmail');
  const reach=sheetOf(viewer).locator('#apps-reach');
  await expect(reach.locator('.apps-reach__skill code')).toHaveText(['google-workspace']);
  await expect(reach).not.toContainText('inbox-triage');
  await expect(reach).not.toContainText('Writer');
  await expect(reach).toContainText('An Administrator adds it.');
  await expect(reach.locator('#apps-reach-own')).toHaveCount(0);
 } finally { await context.close(); }
});
