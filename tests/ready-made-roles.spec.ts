import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { dialogExit, recordDialogExit, dialogRecords } from './dialog-exit';
import { roleTemplates } from '../lib/role-templates.mjs';

// #14, the ready-made gallery. Lead is RS Learning's main Agent on the Company's own profile in a fake Hermes. The Owner
// opens the gallery from "New agent", finds roles, and adds one: Lead gets the role's message as a Turn on the new
// Conversation's Engine session (#883, #1511). Making the Agent from that message is the Engine plugin's tool (#884), not
// gtmworks's: the old Conversation record's closer that carried out create_agent and request_agent from a reply is gone,
// so these cases stop at the message Lead gets. No other Member sees the link or the gallery, even at its address (#1012).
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
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${connection}','Lead',true,'${profile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) select id,'${profile}',true,true from public.companies where id='${company}'
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false,skills_shared=true;
  end $$;`);
 } finally { await page.close(); }
});
test.afterAll(async()=>{ await fake?.close(); });

// The words of each of the person's messages on a Conversation's Engine session (#883), each a Turn on the Engine's chat
// socket (#1511).
const sentIn=(conversation:string)=>{
 const session=String(JSON.parse(query(`select hermes_session_id from public.conversations where id='${conversation}'`))[0]?.hermes_session_id);
 return (fake.settings.sessions.get(session)?.messages??[]).filter(message=>message.role==='user').map(message=>message.content);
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
 // #2983: a card names only Apps on Connect apps, as Connect apps names them, and the writer leaves its drafts for the
 // person to publish, never in WordPress.
 await expect(card('SEO content writer').locator('.tpl__line')).toHaveText('Writes long-form articles on keywords people search for, and leaves each one as a draft for you to publish.');
 await expect(card('SEO content writer').locator('.tpl__hand')).toHaveText('It leaves each article as a draft, and you publish it.');
 await expect(card('SEO content writer').locator('.tpl__none')).toHaveText('No tools');
 await expect(card('Meta ads manager').locator('.tpl__apps')).toHaveText('Meta Ads · Google Analytics');
 await expect(card('Numbers analyst').locator('.tpl__apps')).toHaveText('Meta Ads');
 await expect(card('Website coding agent').locator('.tpl__none')).toHaveText('No tools');
 await expect(card('Ad critic').locator('.tpl__none')).toHaveText('No tools');
 await expect(gallery(page).locator('.tpl').filter({hasText:'WordPress'})).toHaveCount(0);
 await expect(gallery(page).locator('.tpl .tool-tile')).toHaveCount(3);
 await expect(search).toHaveAttribute('placeholder','Search by role or tool, e.g. Meta Ads');

 // Search reads roles, lines and apps in either language; a category narrows the list.
 await search.fill('wordpress');
 await expect(gallery(page).locator('.tpl-empty b')).toHaveText('No ready-made agent matches “wordpress”');
 await search.fill('meta ads');
 await expect(roles(page)).toHaveText(['Meta ads manager','Numbers analyst']);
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
  // #2983: the writer's card in Arabic says it leaves each article a draft for the person to publish, and shows no tool.
  const writer=arabic.locator('.tpl').filter({has:page.getByRole('heading',{name:'كاتب محتوى SEO'})});
  await expect(writer.locator('.tpl__line')).toHaveText('بيكتب مقالات طويلة على كلمات ليها بحث، ويسيب كل مقال مسودة عشان انت تنشره.');
  await expect(writer.locator('.tpl__hand')).toHaveText('بيسيب كل مقال مسودة، وانت اللي تنشره.');
  await expect(writer.locator('.tool-tile')).toHaveCount(0);
  await expect(arabic.locator('.tpl').filter({hasText:'WordPress'})).toHaveCount(0);
  await expect(arabic.locator('.tpl .tool-tile')).toHaveCount(3);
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
    insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${itsLead}','${rs}','${connection}','Lead',true,'co-${rs.replaceAll('-','')}');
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

// Only an Administrator adds an Agent (#1012): a Manager, a Contributor and a Viewer get Lead's ordinary chat at either
// address, with no hint line, no link and no gallery.
for(const [role,email] of [['Manager','manager@example.com'],['Contributor','reviewer@example.com'],['Viewer','viewer@example.com']]) {
 test(`a ${role} sees no gallery link and no gallery, even at its address`,async({page})=>{
  await signIn(page,email,'/c/rs-learning/home');
  for(const path of ['/c/rs-learning/chat?new=agent','/c/rs-learning/chat?new=ready']) {
   await page.goto(path);
   await expect(page.locator('.chat #btn-details')).toHaveAccessibleName(/Lead/);
   await expect(page.locator('.new-hint__alt')).toHaveCount(0);
   await expect(page.locator('.tpl, .modal')).toHaveCount(0);
   await expect(page.getByRole('dialog')).toHaveCount(0);
   await expect(page.getByText('Ask for it')).toHaveCount(0);
  }
 });
}
