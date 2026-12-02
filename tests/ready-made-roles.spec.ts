import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { dialogExit, recordDialogExit, dialogRecords } from './dialog-exit';
import { roleTemplates } from '../lib/role-templates.mjs';

// #14, the ready-made gallery. Lead is RS Learning's main Agent on the Company's own profile in a fake Hermes. The Owner
// opens the gallery from "New agent", finds roles, and adds one: Lead gets the role's message as a Run on the new
// Conversation's Engine session (#883). Making the Agent from that message is the Engine plugin's tool (#884), not
// gtmworks's: the old Conversation record's closer that carried out create_agent and request_agent from a reply is gone,
// so these cases stop at the message Lead gets. A Viewer sees neither the link nor the gallery, even at its address.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
// The driver reaches the management listener on port 9119 beside the Hermes address, as in the install; each lane's
// fake takes a loopback address of its own, so lanes (and company-sign-in.spec.ts on 127.0.0.1) never share the port.
let fake:Awaited<ReturnType<typeof fakeHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({browser},testInfo)=>{
 // A retry or a repeat starts again from the seed: the Lead the first try inserted would refuse this one's (#526).
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 query(`update public.people set language='en' where id='${omar}'`);
 const page=await browser.newPage();
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  // The Company's own Connection, saved through the Owner's route (its key encrypted), then given Lead as the worker does.
  const connection=randomUUID();
  query(`do $$ begin
   insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${lead}','${company}','${connection}','Lead','General',true,'${profile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) select id,'${profile}',true,true from public.companies where id='${company}'
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false,skills_shared=true;
  end $$;`);
 } finally { await page.close(); }
});
test.afterAll(async()=>{ await fake?.close(); });

// The words each Run of a Conversation's Engine session was sent (#883).
const sentIn=(conversation:string)=>{
 const session=JSON.parse(query(`select hermes_session_id from public.conversations where id='${conversation}'`))[0]?.hermes_session_id;
 return fake.settings.runs.filter(run=>run.sessionId===session).map(run=>run.input);
};
// Signing in returns to the page without its query, so the page is opened after.
async function open(page:Page,email:string,path:string) { await signIn(page,email,'/c/rs-learning/home'); await page.goto(path); }
const conversationOf=(page:Page)=>new URL(page.url()).pathname.split('/').pop()!;
const gallery=(page:Page)=>page.getByRole('dialog',{name:'Ready-made agents for RS Learning'});
const roles=(page:Page)=>gallery(page).locator('.tpl__role');
// What Lead gets from a pick (#993): the role's words, then its instructions with the Company's name, as the new Agent's
// first instructions.
const instructionsOf=(id:keyof typeof roleTemplates)=>roleTemplates[id].instructions.replaceAll('{company}','RS Learning');
const pickOf=(words:string,id:keyof typeof roleTemplates,frame='Make it with these first instructions, as they are:')=>`${words}\n\n${frame}\n\n${instructionsOf(id)}`;

test('the Owner finds a ready-made role and adds it: Lead gets the role\'s message and its instructions',async({page})=>{
 test.setTimeout(120000);
 await open(page,'omar@example.com','/c/rs-learning/chat?new=agent');
 // The gallery's page holds no role's instructions: the server adds them to the message a pick sends.
 const html=await (await page.request.get('/c/rs-learning/chat?new=ready')).text();
 expect(html).toContain('SEO content writer');
 for(const role of Object.values(roleTemplates)) expect(html).not.toContain(role.instructions.split('\n\n')[1].slice(0,60));
 const link=page.locator('.new-hint').getByRole('link',{name:'or pick a ready-made one'});
 await link.click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/chat\?new=ready$/);
 const search=gallery(page).getByRole('searchbox',{name:'Search ready-made agents'});
 await expect(search).toBeFocused();
 await expect(gallery(page).locator('.modal__sub')).toHaveText('Pick a role and add it to the team in a minute. This list is private to the RS Learning workspace. Nobody outside the team can see it.');
 await expect(roles(page)).toHaveText(['Meta ads manager','Ad critic','SEO content writer','Numbers analyst','Website coding agent']);
 const chips=gallery(page).getByRole('group',{name:'Categories'}).getByRole('button');
 await expect(chips).toHaveText(['All5','Ads2','Content1','Numbers1','Code1']);
 const card=(role:string)=>gallery(page).locator('.tpl').filter({has:page.getByRole('heading',{name:role})});
 await expect(card('SEO content writer').locator('.tpl__cat')).toHaveText('Content · Works with the whole team');
 await expect(card('SEO content writer').locator('.tpl__hand')).toHaveText('It leaves the article as a draft, and you publish it.');
 await expect(card('SEO content writer').locator('.tpl__apps')).toHaveText('Google Search Console · WordPress');
 await expect(card('Ad critic').locator('.tpl__none')).toHaveText('No tools');

 // Search reads roles, lines and apps in either language; a category narrows the list.
 await search.fill('wordpress');
 await expect(roles(page)).toHaveText(['SEO content writer']);
 await search.fill('محلل');
 await expect(roles(page)).toHaveText(['Numbers analyst']);
 await search.fill('zzz');
 await expect(gallery(page).locator('.tpl-empty b')).toHaveText('No ready-made agent matches “zzz”');
 await gallery(page).getByRole('button',{name:'Clear search'}).click();
 await expect(search).toHaveValue('');
 await chips.filter({hasText:'Ads'}).click();
 await expect(chips.filter({hasText:'Ads'})).toHaveAttribute('aria-pressed','true');
 await expect(roles(page)).toHaveText(['Meta ads manager','Ad critic']);

 // Escape leaves for Lead's chat, ready to type, once the gallery's exit has run (#130; design-reference: closeModal):
 // while it runs the dialog and its scrim stay at the old address (tests/dialog-exit.ts reads the exit, #526, #725).
 // With no delay and the leave's own length, the exit starts at once and has run when the dialog goes.
 await recordDialogExit(page,{part:'.gw.modal',shown:'.gw.modal',alongside:['[data-slot="dialog-overlay"]']});
 await page.keyboard.press('Escape');
 await expect(page).toHaveURL(/\/c\/rs-learning\/chat\?new=agent$/);
 await expect(page.getByRole('dialog')).toHaveCount(0);
 expect(await dialogRecords(page)).toEqual([['closing',dialogExit,'/c/rs-learning/chat?new=ready',true],['gone','/c/rs-learning/chat?new=ready']]);
 await expect(page.getByRole('textbox',{name:'Message'})).toBeFocused();

 await link.click();
 await gallery(page).getByRole('button',{name:'Add SEO content writer'}).click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/);
 const picked=conversationOf(page);
 const asked='Make me a “SEO content writer” agent like the ready-made one';
 await expect(page.locator('.msg[data-author=person]')).toContainText(asked);
 await expect(page.locator('.msg[data-author=agent]:not([data-live])')).toContainText(`Reply to: ${asked}`,{timeout:30000});
 expect(sentIn(picked)).toEqual([pickOf(asked,'writer')]);
});

test('in Arabic the link and the gallery speak Arabic, and the pick names the role in English too',async({page})=>{
 test.setTimeout(120000);
 query(`update public.people set language='ar' where id='${omar}'`);
 try {
  await open(page,'omar@example.com','/c/rs-learning/chat?new=agent');
  await page.locator('.new-hint').getByRole('link',{name:'أو اختار من الجاهزين'}).click();
  const arabic=page.getByRole('dialog',{name:'وكلاء جاهزين لـ RS Learning'});
  await expect(arabic.locator('.tpl__role').first()).toHaveText('مدير إعلانات Meta');
  await arabic.getByRole('button',{name:'ضيف مدير إعلانات Meta'}).click();
  await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/);
  const arabicAsk='اعملي وكيل «مدير إعلانات Meta» زي اللي في الجاهزين (Meta ads manager)';
  await expect(page.locator('.msg[data-author=person]')).toContainText(arabicAsk);
  await expect.poll(()=>sentIn(conversationOf(page)),{timeout:30000}).toEqual([pickOf(arabicAsk,'meta','واعمله بالتعليمات دي كأول تعليمات ليه، زي ما هي:')]);
 } finally { query(`update public.people set language='en' where id='${omar}'`); }
});

test('a Company worked alone hears the alone wording: no team, and the coder hands its merge to the Owner',async({page})=>{
 // R&S Consultations, where Omar is the only Member, worked alone, with a Lead of its own (never called here).
 const [rs,connection,itsLead]=['10000000-0000-0000-0000-000000000002',randomUUID(),randomUUID()];
 query(`do $$ begin
    insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('${itsLead}','${rs}','${connection}','Lead','General',true,'co-${rs.replaceAll('-','')}');
  update public.companies set work_mode='alone' where id='${rs}';
 end $$;`);
 try {
  await open(page,'omar@example.com','/c/rs-consultations/chat?new=ready');
  const alone=page.getByRole('dialog',{name:'Ready-made agents for R&S Consultations'});
  await expect(alone.locator('.modal__sub')).toHaveText('Pick a role and Lead makes it right away, in the chat. This list is private to your workspace. Nobody outside it can see it.');
  await expect(alone.locator('.tpl__cat').first()).toHaveText('Ads');
  await expect(alone.locator('.tpl').filter({hasText:'Website coding agent'}).locator('.tpl__hand')).toHaveText('It opens the pull request and stops; you review and merge.');
  // "Start from scratch" goes back to Lead's chat, ready to type.
  await alone.locator('.modal__foot').getByRole('button',{name:'Start from scratch'}).click();
  await expect(page).toHaveURL(/\/c\/rs-consultations\/chat\?new=agent$/);
  await expect(page.getByRole('textbox',{name:'Message'})).toBeFocused();
 } finally { query(`update public.companies set work_mode='team' where id='${rs}'`); }
});

for(const [role,email] of [['Viewer','viewer@example.com']]) {
 test(`a ${role} sees no gallery link and no gallery, even at its address`,async({page})=>{
  await signIn(page,email,'/c/rs-learning/home');
  for(const path of ['/c/rs-learning/chat?new=agent','/c/rs-learning/chat?new=ready']) {
   await page.goto(path);
   await expect(page.locator('.chat #btn-details')).toHaveAccessibleName(/Lead/);
   await expect(page.locator('.new-hint__alt')).toHaveCount(0);
   await expect(page.locator('.tpl, .modal')).toHaveCount(0);
   await expect(page.getByRole('dialog')).toHaveCount(0);
  }
 });
}

// #189: a Manager or a Contributor opens the same gallery from the hint line and asks Lead for a role: the gallery says
// "Ask for it" and names the Owner, and the pick sends Lead the role's message, making no Agent. The request Lead kept
// for the Owner (#17) was the old Conversation record's request_agent, gone with it (#883; spec #926 removes requests).
const asked='Make me a “Numbers analyst” agent like the ready-made one';
const ownerName='عمر';
const agentsCount=()=>JSON.parse(query(`select count(*)::int as n from public.hermes_agents where company_id='${company}'`))[0].n;
for(const [role,email] of [['Manager','manager@example.com'],['Contributor','reviewer@example.com']]) {
 test(`a ${role} asks from the ready-made gallery: Lead gets the role's message, and no Agent is made`,async({page})=>{
  test.setTimeout(120000);
  const before=agentsCount();
  {
   await signIn(page,email,'/c/rs-learning/home');
   await page.goto('/c/rs-learning/chat?new=agent');
   // Every Member who may write gets the hint line and its link; the Viewer above gets neither.
   await expect(page.locator('.new-hint__t')).toHaveText(`Need an agent for a job? Tell ${ownerName}: only an Administrator adds one.`);
   const link=page.locator('.new-hint').getByRole('link',{name:'or pick a ready-made one'});
   await link.click();
   await expect(page).toHaveURL(/\/c\/rs-learning\/chat\?new=ready$/);
   const gallery=page.getByRole('dialog',{name:'Ready-made agents for RS Learning'});
   await expect(gallery.locator('.modal__sub')).toHaveText(`Pick a role and ask Lead. It prepares a proposal, and the agent is only created when ${ownerName} approves. This list is private to the RS Learning workspace.`);
   await expect(gallery.getByRole('button',{name:'Ask for SEO content writer'})).toHaveText('Ask for it');
   await expect(gallery.getByRole('button',{name:'Add SEO content writer'})).toHaveCount(0);
   await expect(gallery.locator('.modal__foot').getByRole('button',{name:'Ask Lead'})).toBeVisible();
   await expect(gallery.locator('.modal__foot').getByRole('button',{name:'Start from scratch'})).toHaveCount(0);

   await gallery.getByRole('button',{name:'Ask for Numbers analyst'}).click();
   await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/);
   const talked=conversationOf(page);
   await expect(page.locator('.msg[data-author=person]')).toContainText(asked);
   await expect(page.locator('.msg[data-author=agent]:not([data-live])')).toContainText(`Reply to: ${asked}`,{timeout:30000});
   expect(sentIn(talked)).toEqual([pickOf(asked,'numbers')]);
   expect(agentsCount()).toBe(before);
  }
 });
}

test('"Ask Lead" in the gallery foot closes it and puts the focus in Lead\'s composer, with the hint line shown',async({page})=>{
 await signIn(page,'reviewer@example.com','/c/rs-learning/home');
 await page.goto('/c/rs-learning/chat?new=ready');
 const gallery=page.getByRole('dialog',{name:'Ready-made agents for RS Learning'});
 await gallery.getByRole('button',{name:'Ask Lead'}).click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/chat\?new=agent$/);
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await expect(page.locator('.new-hint__t')).toHaveText(`Need an agent for a job? Tell ${ownerName}: only an Administrator adds one.`);
 await expect(page.locator('.new-hint__alt')).toHaveText('or pick a ready-made one');
 await expect(page.getByRole('textbox',{name:'Message'})).toBeFocused();
 // The same in an empty search.
 await page.locator('.new-hint').getByRole('link',{name:'or pick a ready-made one'}).click();
 await page.getByRole('searchbox',{name:'Search ready-made agents'}).fill('zzz');
 await expect(page.getByRole('dialog',{name:'Ready-made agents for RS Learning'}).locator('.tpl-empty b')).toHaveText('No ready-made agent matches “zzz”');
 await page.getByRole('dialog',{name:'Ready-made agents for RS Learning'}).getByRole('button',{name:'Ask Lead'}).first().click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/chat\?new=agent$/);
 await expect(page.getByRole('textbox',{name:'Message'})).toBeFocused();
});
