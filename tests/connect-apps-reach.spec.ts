import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import type { Request } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { openApps, signIn } from './sign-in';

// #2515: searching Connect apps for a service it lacks says what else reaches it. Lead keeps the Company's profile and
// has `google-workspace`; the Writer, an Agent only the Owner sees, has its own profile and `inbox-triage`. A search that
// matches no App lists the Skills whose name or description holds it, with the Agents that have each, read from the
// Engine now; a Viewer, who sees only Lead, is never shown the Writer's Skill. Every empty search offers "Your own tool
// (MCP)" (the Owner's to add), and one no Skill answers either says nothing reaches it today. The screen keeps and writes
// nothing: no request but a read is made.
const query=(sql:string)=>laneRunAsync(sql);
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
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.profiles.set(writerProfile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.skills.set(profile,new Map([['google-workspace',skillMd('google-workspace',workspace)]]));
 fake.settings.skills.set(writerProfile,new Map([['inbox-triage',skillMd('inbox-triage','Sorts the shared Gmail inbox into who answers what.')]]));
 await query(`update public.people set language='en' where id in ('${omar}','${viewerId}')`);
 const page=await browser.newPage();
 try {
  await signIn(page,'omar@example.com','/c/pq-learning/home');
  await query(`do $$ begin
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
// screen does is not the screen's: Next's own, the error monitoring, the root layout's mark that a person moved to
// another page, which an automatic update waits on (lib/install-use.tsx,
// docs/adr/0058-update-now-through-an-updater-on-the-host.md, #2889, #2949), and the strip of tabs' own list, which a new
// browser sends once its first page stands (app/chat-tabs-store.ts, #5795, #5870): an empty one, as nothing here opens a tab.
const sentByEveryPage=(path:string,request:Request)=>/^\/(_next|monitoring)\b/.test(path)||path==='/api/install-use'||path==='/api/open-tabs'&&request.postDataJSON()?.tabs?.length===0;
const writes=(page:Page)=>{ const made:string[]=[]; page.on('request',request=>{ const path=new URL(request.url()).pathname; if(request.method()!=='GET'&&!sentByEveryPage(path,request)) made.push(`${request.method()} ${path}`); }); return made; };

async function searchFor(page:Page,words:string) {
 await page.goto('/c/pq-learning/home');
 await openApps(page);
 await expect(sheetOf(page).locator('#apps-q')).toBeFocused();
 await expect(sheetOf(page).locator('.app-card').first()).toBeVisible();
 await sheetOf(page).locator('#apps-q').fill(words);
}

test('a search no App answers lists the Skills that reach it with their Agents',async({page},testInfo)=>{
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 // Counted from after the sign-in, which is itself a write.
 const made=writes(page);
 await searchFor(page,'gmail');
 const sheet=sheetOf(page);
 const reach=sheet.locator('#apps-reach');
 await expect(sheet.locator('.tpl-empty b')).toHaveText('No app matches “gmail”');
 await expect(reach.getByRole('heading',{name:'Your Agents’ Skills that may reach it'})).toBeVisible();
 const skills=reach.locator('.apps-reach__skill');
 await expect(skills).toHaveCount(2);
 await expect(skills.nth(0)).toContainText('google-workspace');
 await expect(skills.nth(0)).toContainText(workspace);
 await expect(skills.nth(0).locator('a')).toHaveText(['google-workspace','Lead']);
 await expect(skills.nth(1)).toContainText('inbox-triage');
 await expect(skills.nth(1).locator('a')).toHaveText(['inbox-triage','Writer']);
 await expect(skills.nth(0).locator('a').first()).toHaveAttribute('href',`/c/pq-learning/agents/${lead}/learning#set-h-skills`);
 await expect(skills.nth(1).locator('a').first()).toHaveAttribute('href',`/c/pq-learning/agents/${writer}/learning#set-h-skills`);
 await expect(reach).toContainText('If it has an MCP server:');
 await expect(reach.locator('#apps-reach-none')).toHaveCount(0);
 // The same words a part of the name or the description holds, in the case typed.
 await sheet.locator('#apps-q').fill('SHEETS');
 await expect(skills).toHaveText([/google-workspace/]);
 await expect(reach).toBeVisible();
 await testInfo.attach('reach',{body:await page.screenshot(),contentType:'image/png'});
 expect(made,'a search and its Skills are only read').toEqual([]);
 // A Skill's link leaves the sheet for the page of an Agent that has it, at its Skills.
 await skills.nth(0).locator('a').first().click();
 await expect(page).toHaveURL(new RegExp(`/c/pq-learning/agents/${lead}/learning`));
 await expect(sheetOf(page)).toHaveCount(0);
 // That page is another screen and reads who sees the Agent by a Server Action, which posts to the page it is on
 // (app/agent-seers-section.tsx, #3486); nothing else is sent on the way there.
 expect(made.filter(write=>write!=='POST /c/pq-learning/settings'),'a Skill\'s link sends no write but the Agent\'s page\'s own read').toEqual([]);
});

test('a search no App and no Skill answers says nothing reaches it today, and Your own tool (MCP) opens from every empty search',async({page})=>{
 await signIn(page,'omar@example.com','/c/pq-learning/home');
 await searchFor(page,'whatsapp');
 const sheet=sheetOf(page);
 await expect(sheet.locator('#apps-reach-none')).toHaveText('No Agent’s Skill reaches it either.');
 await expect(sheet.locator('.apps-reach__skill')).toHaveCount(0);
 await expect(sheet.locator('#apps-reach-own-line')).toContainText('Add your own tool');
 await sheet.locator('#apps-reach-own').click();
 await expect(sheet.locator('#own-name')).toBeVisible();
});

test('a Viewer is never shown a Skill of an Agent they do not see, and has no button to add a tool',async({browser})=>{
 const context=await browser.newContext(); const viewer=await context.newPage();
 try {
  await signIn(viewer,'viewer@example.com','/c/pq-learning/home');
  await searchFor(viewer,'gmail');
  const reach=sheetOf(viewer).locator('#apps-reach');
  await expect(reach.locator('.apps-reach__skill code')).toHaveText(['google-workspace']);
  await expect(reach).not.toContainText('inbox-triage');
  await expect(reach).not.toContainText('Writer');
  await expect(reach).toContainText('If it has an MCP server, an Administrator can add it.');
  await expect(reach.locator('#apps-reach-own')).toHaveCount(0);
 } finally { await context.close(); }
});
