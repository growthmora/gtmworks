import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { signIn } from './sign-in';
import { lockedSkills } from '../lib/shared-skills.mjs';
import { businessLinesSkill, lineSkillName, linesOf, lineSkill } from '../lib/business-lines-skill.mjs';

// An Administrator makes a Business line (#1157, spec #1050) in Settings → Business lines, over a fake Engine: the shared
// space then holds the business-lines Skill with the line and the line's own Skill, and the line is in the Activity log
// under their name. A Manager, a Contributor and a Viewer read the lines with no way to change them, and the server
// refuses the change from each. Every refusal reads in both languages. An Administrator edits a line (#1159), and removes
// one after being told how many Cards carry it, refused while an open one does (#1160).
const rsLearning='10000000-0000-0000-0000-000000000001';
const profile=`co-${rsLearning.replaceAll('-','')}`;
const space=`cs-${rsLearning.replaceAll('-','')}`;
// The lane's own database, read and written without blocking the fake Engine in this process (#2659).
const query=(sql:string)=>laneRunAsync(sql);
const rows=(sql:string)=>laneRowsAsync(sql);
const omar=`(select id from auth.users where email='omar@example.com')`;
let fake:Awaited<ReturnType<typeof fakeHermes>>;
const skill=(name:string)=>fake.settings.skills.get(space)?.get(name);
// The business-lines Skill as written, without the instance each line made was given (#3482).
const withoutInstances=(content:string|undefined)=>content?.replace(/,"instance":"[0-9a-f-]+"/g,'');
const logged=()=>rows(`select details,actor_id from public.company_log where company_id='${rsLearning}' and action='business_line_made' order by id`);
// The Administrator's requests to make and to edit a line, kept to send again with another Role's session.
let action:{url:string,headers:Record<string,string>};
let editAction:{url:string,headers:Record<string,string>};
let removeAction:{url:string,headers:Record<string,string>};
let countAction:{url:string,headers:Record<string,string>};

test.describe.configure({mode:'serial'});
test.beforeAll(async({browser},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await giveSharedSpace(fake,rsLearning,{key:null});
 fake.settings.skills.set(space,new Map(lockedSkills.map(({name,content})=>[name,content])));
 for(const {name} of lockedSkills) fake.settings.skillLocks.add(`${space}:${name}`);
 const page=await browser.newPage();
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  await query(`do $$ begin
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${randomUUID()}','${rsLearning}','${randomUUID()}','Lead',true,'${profile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${rsLearning}'
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  end $$;`);
 } finally { await page.close(); }
});
test.afterAll(async()=>{ await query(`update public.people set language='en' where id=${omar}`); await fake?.close(); });

const section=(page:Page,name='Settings')=>page.getByRole('dialog',{name});
// Add does nothing until the page has hydrated: the form is filled and sent again until its request leaves, then the
// toast or the error under the form answers.
const add=async(page:Page,name:string,description:string,answer:string)=>{
 const overlay=page.locator('.sov');
 let sent=false; const seen=(request:{headers:()=>Record<string,string>})=>{ if(request.headers()['next-action']) sent=true; };
 page.on('request',seen);
 try {
  await expect(async()=>{
   if(!sent) {
    await overlay.locator('#bl-name').fill(name);
    await overlay.locator('#bl-description').fill(description);
    await overlay.locator('#bl-add').click();
   }
   await expect(page.locator('.toast, #bl-err').filter({hasText:answer})).toBeVisible({timeout:3000});
  }).toPass({timeout:30000});
 } finally { page.off('request',seen); }
};

test('an Administrator adds a line: the Engine holds the business-lines Skill with it and its own Skill, the list shows it, and the log names who made it',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=lines');
 const overlay=section(page);
 await expect(overlay.getByRole('heading',{name:'Business lines',exact:true})).toBeVisible();
 await expect(overlay.locator('#sov-h-info')).toHaveText('The parts of the company\'s business. Every task sits under one line or under the whole company, and every agent reads the lines.');
 await expect(overlay.locator('#bl-none')).toHaveText('No business lines yet. Every task is work for the whole company.');
 await expect(overlay.locator('.ro-note')).toHaveCount(0);

 const [request]=await Promise.all([page.waitForRequest(sent=>!!sent.headers()['next-action']),add(page,'  RS Learning ',' The online platform: courses on demand. ','“RS Learning” is added. Every agent reads it from its next job.')]);
 action={url:request.url(),headers:request.headers()};
 const row=overlay.locator('#bl-rs-learning');
 await expect(row.locator('.panel-row__t')).toHaveText('RS Learning');
 await expect(row).toContainText('The online platform: courses on demand.');
 await expect(row).toContainText('Its tasks carry rs-learning');
 await expect(overlay.locator('#bl-name')).toHaveValue('');
 const line=linesAbove[0];
 expect(withoutInstances(skill('business-lines'))).toBe(businessLinesSkill([line]));
 expect(linesOf(skill('business-lines')!)[0].instance).toMatch(/^[0-9a-f-]{36}$/);
 expect(skill('line-rs-learning')).toBe(lineSkill(line));
 expect(fake.settings.skillLocks.has(`${space}:line-rs-learning`)).toBe(false);

 // A name whose slug another line holds is numbered, and says so; the same name again is refused.
 await add(page,'RS-Learning!','The same platform, by mistake.','“RS-Learning!” is added. Another line already has its short name, so its tasks carry rs-learning-2.');
 await expect(overlay.locator('#bl-rs-learning-2')).toContainText('Its tasks carry rs-learning-2');
 await add(page,'rs learning','Again.','A line with this name already exists.');
 // Empty, too long, or holding a secret: refused with the text kept to put right.
 await add(page,'Courses','   ','Give the line a name and a short description.');
 await expect(overlay.locator('#bl-name')).toHaveValue('Courses');
 await add(page,'x'.repeat(41),'Offline and live courses.','Keep the name within 40 characters and the description within 160.');
 await add(page,'Courses','Our key sk-proj-abcdefghijklmnopqrstuvwxyz0123456789','This looks like a password, key or token. Every agent reads the lines, so keep secrets out of them.');
 expect(linesOf(skill('business-lines')!).map(made=>made.slug)).toEqual(['rs-learning','rs-learning-2']);
 const made=await logged();
 expect(made.map(entry=>entry.details)).toEqual([{slug:'rs-learning',name:'RS Learning'},{slug:'rs-learning-2',name:'RS-Learning!'}]);
 expect(new Set(made.map(entry=>entry.actor_id))).toEqual(new Set([(await rows(`select id from auth.users where email='omar@example.com'`))[0].id]));

 await page.goto('/c/rs-learning/log');
 await expect(page.locator('.lgp-body .lg-row').filter({hasText:'added the business line “RS Learning”'})).toHaveCount(1);
 await expect(page.locator('.lgp-body .lg-row').filter({hasText:'added the business line'})).toHaveCount(2);
});

test('in Arabic an Administrator adds a line with an Arabic name, and every answer is in Egyptian Arabic',async({page})=>{
 await query(`update public.people set language='ar' where id=${omar}`);
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=lines');
 const overlay=section(page,'الإعدادات');
 await expect(overlay.getByRole('heading',{name:'خطوط العمل',exact:true})).toBeVisible();
 await expect(overlay.locator('#bl-rs-learning')).toContainText('مهامه بتشيل rs-learning');
 await expect(overlay.getByLabel('الاسم',{exact:true})).toBeVisible();
 await expect(overlay.getByLabel('وصف قصير')).toBeVisible();
 await add(page,'الكورسات الأوفلاين واللايف','ورش في القاهرة ودورات لايف.','«الكورسات الأوفلاين واللايف» اتضاف. كل الوكلاء هيقروه من الشغلانة الجاية.');
 await expect(overlay.locator('#bl-line')).toContainText('مهامه بتشيل line');
 await add(page,'دورات','','اكتب اسم للخط ووصف قصير.');
 await add(page,'دورات',`وصف ${'و'.repeat(160)}`,'خلّي الاسم في حدود 40 حرف والوصف في حدود 160.');
 await add(page,'دورات','sk-proj-abcdefghijklmnopqrstuvwxyz0123456789','ده شكله باسورد أو مفتاح أو توكن. كل الوكلاء بيقروا خطوط العمل، فمتحطش فيها أسرار.');
 await add(page,'الكورسات  الأوفلاين واللايف','تاني.','فيه خط عمل بالاسم ده بالفعل.');
 expect(linesOf(skill('business-lines')!).map(made=>made.name)).toEqual(['RS Learning','RS-Learning!','الكورسات الأوفلاين واللايف']);
 await query(`update public.people set language='en' where id=${omar}`);
});


// The lines the two tests that add them leave, so a test after them also runs alone (`flaky-repeat`, #2694, #2721): when
// the Engine's business-lines Skill holds no line, no test above ran, and the lines and their own Skills are written
// in the Engine as those tests leave them (not their log rows, which no test below reads); after them, nothing is
// written and the test reads what they left.
const linesAbove=[
 {slug:'rs-learning',name:'RS Learning',description:'The online platform: courses on demand.'},
 {slug:'rs-learning-2',name:'RS-Learning!',description:'The same platform, by mistake.'},
 {slug:'line',name:'الكورسات الأوفلاين واللايف',description:'ورش في القاهرة ودورات لايف.'},
];
const putBackLinesAbove=()=>{
 if(linesOf(skill('business-lines')!).length) return;
 const skills=fake.settings.skills.get(space)!;
 skills.set('business-lines',businessLinesSkill(linesAbove));
 for(const line of linesAbove) skills.set(lineSkillName(line.slug),lineSkill(line));
};


// Save does nothing until the page has hydrated: the row's form is opened, filled and sent again until its request
// leaves, then the toast or the error in the row answers.
const edit=async(page:Page,slug:string,name:string,description:string,answer:string)=>{
 const row=page.locator(`.sov #bl-${slug}`);
 let sent=false; const seen=(request:{headers:()=>Record<string,string>})=>{ if(request.headers()['next-action']) sent=true; };
 page.on('request',seen);
 try {
  await expect(async()=>{
   if(!sent) {
    if(!await row.locator(`#bl-${slug}-form`).isVisible()) await row.locator(`#bl-${slug}-edit`).click();
    await row.locator(`#bl-${slug}-name`).fill(name);
    await row.locator(`#bl-${slug}-description`).fill(description);
    await row.locator(`#bl-${slug}-save`).click();
   }
   await expect(page.locator(`.toast, #bl-${slug}-err`).filter({hasText:answer})).toBeVisible({timeout:3000});
  }).toPass({timeout:30000});
 } finally { page.off('request',seen); }
};

test('an Administrator edits a line: business-lines is rewritten, the slug stays, the line\'s own Skill keeps Lead\'s detail, and the log names the rename',async({page})=>{
 putBackLinesAbove();
 // The line keeps its instance through every edit (#3482).
 const made=linesOf(skill('business-lines')!)[0].instance;
 const detail='\n## Prices\n\nEvery course is 1,500 EGP.\n';
 fake.settings.skills.get(space)!.set('line-rs-learning',`${skill('line-rs-learning')}${detail}`);
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=lines');
 const overlay=section(page);
 const row=overlay.locator('#bl-rs-learning');
 await expect(row.locator('#bl-rs-learning-edit')).toHaveAccessibleName('Edit RS Learning');

 const [request]=await Promise.all([page.waitForRequest(sent=>!!sent.headers()['next-action']),
  edit(page,'rs-learning',' RS Platform ','Courses on demand, for working accountants.','“RS Platform” is saved. Its tasks still carry rs-learning, so none of them moves.')]);
 editAction={url:request.url(),headers:request.headers()};
 await expect(row.locator('.panel-row__t')).toHaveText('RS Platform');
 await expect(row).toContainText('Courses on demand, for working accountants.');
 await expect(row).toContainText('Its tasks carry rs-learning');
 await expect(row.locator('#bl-rs-learning-form')).toHaveCount(0);
 const line={slug:'rs-learning',name:'RS Platform',description:'Courses on demand, for working accountants.'};
 const lines=linesOf(skill('business-lines')!);
 expect(lines.map(one=>one.slug)).toEqual(['rs-learning','rs-learning-2','line']);
 expect(lines[0]).toEqual({...line,...(made?{instance:made}:{})});
 expect(skill('line-rs-learning')).toBe(`${lineSkill(line)}${detail}`);
 expect(fake.settings.skills.get(space)!.has('line-rs-platform')).toBe(false);
 expect(fake.settings.skillLocks.has(`${space}:line-rs-learning`)).toBe(false);

 // The same refusals as making a line, with the text kept to put right; a name another line has is refused.
 await edit(page,'rs-learning','RS Platform','   ','Give the line a name and a short description.');
 await expect(row.locator('#bl-rs-learning-name')).toHaveValue('RS Platform');
 await edit(page,'rs-learning','x'.repeat(41),'Platform.','Keep the name within 40 characters and the description within 160.');
 await edit(page,'rs-learning','RS Platform','Our key sk-proj-abcdefghijklmnopqrstuvwxyz0123456789','This looks like a password, key or token. Every agent reads the lines, so keep secrets out of them.');
 await edit(page,'rs-learning','rs-learning!','Platform.','A line with this name already exists.');
 await edit(page,'rs-learning','RS Platform','Courses on demand, for working accountants.','Nothing changed.');
 expect(linesOf(skill('business-lines')!)[0]).toEqual({...line,...(made?{instance:made}:{})});

 // Another Administrator changes the line while this form is open (#1437): the save is refused, the words stay in the
 // fields, the line as it is now shows under them, and nothing is written or logged. Sent again, it lands over it.
 await expect(row.locator('#bl-rs-learning-form')).toHaveCount(0);
 await row.locator('#bl-rs-learning-edit').click();
 const all=skill('business-lines')!;
 const theirs={...linesOf(all)[0],description:'Courses and live rounds.'};
 fake.settings.skills.get(space)!.set('business-lines',businessLinesSkill(linesOf(all).map(one=>one.slug==='rs-learning'?theirs:one)));
 await edit(page,'rs-learning','RS Courses','Live rounds.','Someone changed this line while you were editing. Your words are still here, and the line as it is now is below: check it, then save again.');
 await expect(row.locator('#bl-rs-learning-name')).toHaveValue('RS Courses');
 await expect(row.locator('#bl-rs-learning-description')).toHaveValue('Live rounds.');
 await expect(row.locator('#bl-rs-learning-now')).toContainText('Courses and live rounds.');
 expect(linesOf(skill('business-lines')!)[0]).toEqual(theirs);
 expect(await rows(`select id from public.company_log where company_id='${rsLearning}' and action='business_line_edited'`)).toHaveLength(1);
 // An edit that does not say what it opened, as from a tab of the build before, is refused too.
 const unsaid=await page.request.post(editAction.url,{headers:editAction.headers,data:JSON.stringify([rsLearning,'rs-learning','RS Courses','Live rounds.'])});
 expect(await unsaid.text()).toContain('businessLineFailed');
 expect(linesOf(skill('business-lines')!)[0]).toEqual(theirs);
 fake.settings.skills.get(space)!.set('business-lines',all);
 await row.locator('#bl-rs-learning-cancel').click();
 const edits=await rows(`select details,actor_id from public.company_log where company_id='${rsLearning}' and action='business_line_edited' order by id`);
 expect(edits.map(entry=>entry.details)).toEqual([{slug:'rs-learning',old_name:'RS Learning',name:'RS Platform'}]);
 expect(edits[0].actor_id).toBe((await rows(`select id from auth.users where email='omar@example.com'`))[0].id);

 await page.goto('/c/rs-learning/log');
 const logged=page.locator('.lgp-body .lg-row').filter({hasText:'edited the business line “RS Platform”'});
 await expect(logged).toHaveCount(1);
 await expect(logged).toContainText('RS Learning');
 await expect(logged).toContainText('RS Platform');
 // In Arabic the rename reads in «سجل النشاط».
 await query(`update public.people set language='ar' where id=${omar}`);
 try {
  await page.goto('/c/rs-learning/log');
  await expect(page.getByRole('heading',{name:'سجل النشاط'}).first()).toBeVisible();
  await expect(page.locator('.lgp-body .lg-row').filter({hasText:'عدّل خط العمل «RS Platform»'})).toHaveCount(1);
 } finally { await query(`update public.people set language='en' where id=${omar}`); }
});

// The row's Remove opens its panel, and the count read for it answers, once the page has hydrated: it is clicked again
// until the panel shows, then the panel's answer is waited for.
const openRemoval=async(page:Page,slug:string,answer:string)=>{
 const row=page.locator(`.sov #bl-${slug}`);
 await expect(async()=>{
  if(!await row.locator(`#bl-${slug}-removal`).isVisible()) await row.locator(`#bl-${slug}-remove`).click();
  await expect(row.locator(`#bl-${slug}-removal`)).toContainText(answer,{timeout:3000});
 }).toPass({timeout:30000});
};
const removed=()=>rows(`select details,actor_id from public.company_log where company_id='${rsLearning}' and action='business_line_removed' order by id`);

test('an Administrator removes a line: told how many Cards carry it, refused while an open one does, and with none open the line and its own Skill leave',async({page})=>{
 putBackLinesAbove();
 const open=fake.settings.kanban.create({title:'Spring promo',tenant:'rs-learning-2',assignee:profile});
 const old=fake.settings.kanban.create({title:'Old webinar',tenant:'rs-learning-2',assignee:profile}); old.status='archived';
 const own=skill('line-rs-learning-2');
 await signIn(page,'omar@example.com','/c/rs-learning/settings?section=lines');
 const overlay=section(page);
 const row=overlay.locator('#bl-rs-learning-2');
 await expect(row.locator('#bl-rs-learning-2-remove')).toHaveAccessibleName('Remove RS-Learning!');

 // An open Card carries it: the count says so, and no removal is offered.
 const [counted]=await Promise.all([page.waitForRequest(sent=>!!sent.headers()['next-action']),
  openRemoval(page,'rs-learning-2','One open task carries this line, so it can’t be removed. Move it under another line or archive it first.')]);
 countAction={url:counted.url(),headers:counted.headers()};
 await expect(row.locator('#bl-rs-learning-2-remove-go')).toHaveCount(0);
 await row.locator('#bl-rs-learning-2-remove-cancel').click();
 await expect(row.locator('#bl-rs-learning-2-removal')).toHaveCount(0);

 // Archived, it leaves an archived Card, which keeps the slug; an open Card made meanwhile makes the server refuse, with
 // how many.
 open.status='archived';
 await openRemoval(page,'rs-learning-2','Two archived tasks carry this line. They keep its short name and show it marked as not a line.');
 const late=fake.settings.kanban.create({title:'Late promo',tenant:'rs-learning-2',assignee:profile});
 const [request]=await Promise.all([page.waitForRequest(sent=>!!sent.headers()['next-action']),row.locator('#bl-rs-learning-2-remove-go').click()]);
 removeAction={url:request.url(),headers:request.headers()};
 await expect(row.locator('#bl-rs-learning-2-remove-err')).toHaveText('Not removed: one open task carries this line. Move it under another line or archive it first.');
 await expect(row.locator('#bl-rs-learning-2-remove-go')).toHaveCount(0);
 expect(skill('line-rs-learning-2')).toBe(own);
 expect(linesOf(skill('business-lines')!).map(line=>line.slug)).toEqual(['rs-learning','rs-learning-2','line']);
 expect(await removed()).toEqual([]);

 // With no open Card the line leaves the list, business-lines and its own Skill, and the removal is logged.
 late.status='archived';
 await row.locator('#bl-rs-learning-2-remove-cancel').click();
 await openRemoval(page,'rs-learning-2','3 archived tasks carry this line.');
 await row.locator('#bl-rs-learning-2-remove-go').click();
 await expect(page.locator('.toast').filter({hasText:'“RS-Learning!” is removed. No agent reads it from its next job.'})).toBeVisible();
 await expect(overlay.locator('#bl-rs-learning-2')).toHaveCount(0);
 await expect(overlay.locator('#bl-list .panel-row')).toHaveCount(2);
 expect(skill('line-rs-learning-2')).toBeUndefined();
 expect(linesOf(skill('business-lines')!).map(line=>line.slug)).toEqual(['rs-learning','line']);
 expect(fake.settings.skillLocks.has(`${space}:business-lines`)).toBe(true);
 const entries=await removed();
 expect(entries.map(entry=>entry.details)).toEqual([{slug:'rs-learning-2',name:'RS-Learning!'}]);
 expect(entries[0].actor_id).toBe((await rows(`select id from auth.users where email='omar@example.com'`))[0].id);
 expect(fake.settings.kanban.tasks.filter(task=>task.tenant==='rs-learning-2').map(task=>task.status)).toEqual(['archived','archived','archived']);

 // An archived Card of the removed line shows its old name, marked as not a line.
 await page.goto('/c/rs-learning/work/kanban');
 await page.getByRole('checkbox',{name:/Show archived/}).check();
 const archived=page.getByRole('list',{name:'Archived tasks'}).getByRole('listitem').filter({hasText:'Old webinar'});
 await expect(archived).toContainText('rs-learning-2');
 await expect(archived).toContainText('not a line');

 await page.goto('/c/rs-learning/log');
 const logRow=page.locator('.lgp-body .lg-row').filter({hasText:'removed the business line “RS-Learning!”'});
 await expect(logRow).toHaveCount(1);
 await expect(logRow).toContainText('rs-learning-2');
 await query(`update public.people set language='ar' where id=${omar}`);
 try {
  await page.goto('/c/rs-learning/log');
  await expect(page.locator('.lgp-body .lg-row').filter({hasText:'شال خط العمل «RS-Learning!»'})).toHaveCount(1);
 } finally { await query(`update public.people set language='en' where id=${omar}`); }
});

// #3482: a line removed and made again at the same slug in another tab is a new line. The edit and the removal opened on
// the old one are refused as gone, and the new line and its own Skill stay as they were made.
test('an edit and a removal opened on a line made again at its slug in another tab answer that the line is gone, and the new line is unchanged',async({page})=>{
 const old={slug:'webinars',name:'Webinars',description:'Live sessions.',instance:randomUUID()};
 const skills=fake.settings.skills.get(space)!; const before=skill('business-lines')!;
 skills.set('business-lines',businessLinesSkill([...linesOf(skill('business-lines')!).filter(line=>line.slug!==old.slug),old]));
 skills.set(lineSkillName(old.slug),lineSkill(old));
 const editing=page; const removing=await page.context().newPage(); const other=await page.context().newPage();
 try {
  await signIn(editing,'omar@example.com','/c/rs-learning/settings?section=lines');
  const editRow=editing.locator('.sov #bl-webinars');
  await expect(async()=>{
   if(!await editRow.locator('#bl-webinars-form').isVisible()) await editRow.locator('#bl-webinars-edit').click();
   await expect(editRow.locator('#bl-webinars-form')).toBeVisible({timeout:3000});
  }).toPass({timeout:30000});
  await editRow.locator('#bl-webinars-name').fill('Webinars and talks');
  await removing.goto('/c/rs-learning/settings?section=lines');
  await openRemoval(removing,'webinars','No task carries this line.');

  // Another tab removes the line and makes it again under the same name, so at the same slug.
  await other.goto('/c/rs-learning/settings?section=lines');
  await openRemoval(other,'webinars','No task carries this line.');
  await other.locator('.sov #bl-webinars-remove-go').click();
  await expect(other.locator('.toast').filter({hasText:'“Webinars” is removed.'})).toBeVisible();
  // Made again with the same name and description, so the old edit's opened text matches the new line.
  await add(other,'Webinars','Live sessions.','“Webinars” is added.');
  const made=linesOf(skill('business-lines')!).find(line=>line.slug==='webinars')!;
  expect(made).toMatchObject({name:'Webinars',description:'Live sessions.'});
  expect(made.instance).toBeTruthy(); expect(made.instance).not.toBe(old.instance);
  const list=skill('business-lines'); const own=skill('line-webinars');

  await editRow.locator('#bl-webinars-save').click();
  await expect(editing.locator('.toast').filter({hasText:'This line isn’t there any more.'})).toBeVisible();
  await removing.locator('.sov #bl-webinars-remove-go').click();
  await expect(removing.locator('.toast').filter({hasText:'This line isn’t there any more.'})).toBeVisible();
  expect(skill('business-lines')).toBe(list);
  expect(skill('line-webinars')).toBe(own);
  expect((await removed()).filter(entry=>(entry.details as {slug:string}).slug==='webinars')).toHaveLength(1);
  // The edit's tab reads the list again: the new line is its own row, closed.
  await expect(editRow.locator('#bl-webinars-form')).toHaveCount(0);
  await expect(editRow).toContainText('Live sessions.');
 } finally {
  // The tests below read the list as it was before this one.
  await removing.close(); await other.close();
  skills.set('business-lines',before); skills.delete(lineSkillName(old.slug));
 }
});

test('in Arabic the removal tells the count and the refusal in Egyptian Arabic',async({page})=>{
 const open=fake.settings.kanban.create({title:'ورشة مايو',tenant:'line',assignee:profile});
 await query(`update public.people set language='ar' where id=${omar}`);
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/settings?section=lines');
  const row=section(page,'الإعدادات').locator('#bl-line');
  await expect(row.locator('#bl-line-remove')).toHaveText('شيل');
  await openRemoval(page,'line','فيه مهمة واحدة مفتوحة تحت الخط ده، فمينفعش يتشال. انقلها لخط تاني أو أرشفها الأول.');
  await expect(row.locator('#bl-line-remove-go')).toHaveCount(0);
  // Sent as the confirmation would be, naming the line's instance (#3482).
  const instance=linesOf(skill('business-lines')!).find(line=>line.slug==='line')?.instance;
  const refused=await page.request.post(removeAction.url,{headers:removeAction.headers,data:JSON.stringify([rsLearning,'line',instance])});
  expect(await refused.text()).toContain('businessLineInUse');
  expect(linesOf(skill('business-lines')!).map(line=>line.slug)).toEqual(['rs-learning','line']);
 } finally { open.status='archived'; await query(`update public.people set language='en' where id=${omar}`); }
});

for(const view of [{role:'Manager',email:'manager@example.com'},{role:'Contributor',email:'reviewer@example.com'},{role:'Viewer',email:'viewer@example.com'}]) {
 test(`a ${view.role} reads the lines with no way to add, edit or remove one, and the server refuses each change`,async({page})=>{
  const before={skill:skill('business-lines'),own:skill('line-rs-learning'),line:skill('line-line'),logged:(await logged()).length,edits:(await rows(`select id from public.company_log where company_id='${rsLearning}' and action='business_line_edited'`)).length,removals:(await removed()).length};
  await signIn(page,view.email,'/c/rs-learning/settings?section=lines');
  const overlay=section(page);
  await expect(overlay.getByRole('heading',{name:'Business lines',exact:true})).toBeVisible();
  await expect(overlay.locator('.ro-note')).toHaveText('Only an Administrator adds, edits or removes a business line. You see them read only.');
  await expect(overlay.locator('#bl-list .panel-row')).toHaveCount(2);
  await expect(overlay.locator('#bl-rs-learning .panel-row__t')).toHaveText('RS Platform');
  await expect(overlay.locator('#bl-rs-learning')).toContainText('Its tasks carry rs-learning');
  await expect(overlay.locator('#bl-line .panel-row__t')).toHaveText('الكورسات الأوفلاين واللايف');
  await expect(overlay.locator('#bl-new, #bl-name, #bl-add')).toHaveCount(0);
  const refused=await page.request.post(action.url,{headers:action.headers,data:JSON.stringify([rsLearning,'Taken over','By someone who may not.'])});
  expect(await refused.text()).toContain('businessLineNotAllowed');
  const editRefused=await page.request.post(editAction.url,{headers:editAction.headers,data:JSON.stringify([rsLearning,'rs-learning',{name:'RS Platform',description:'Courses on demand, for working accountants.'},'Taken over','By someone who may not.'])});
  expect(await editRefused.text()).toContain('businessLineNotAllowed');
  for(const sent of [removeAction,countAction]) {
   const removeRefused=await page.request.post(sent.url,{headers:sent.headers,data:JSON.stringify([rsLearning,'line'])});
   expect(await removeRefused.text()).toContain('businessLineNotAllowed');
  }
  await expect(overlay.locator('#bl-rs-learning-edit, #bl-rs-learning-form, #bl-rs-learning-remove, #bl-rs-learning-removal')).toHaveCount(0);
  expect(skill('business-lines')).toBe(before.skill);
  expect(skill('line-rs-learning')).toBe(before.own);
  expect((await logged()).length).toBe(before.logged);
  expect((await rows(`select id from public.company_log where company_id='${rsLearning}' and action='business_line_edited'`)).length).toBe(before.edits);
  expect(skill('line-line')).toBe(before.line);
  expect((await removed()).length).toBe(before.removals);
 });
}

test('in Arabic a Viewer reads the lines under «خطوط العمل», read only',async({page})=>{
 const viewer=`(select id from auth.users where email='viewer@example.com')`;
 await query(`update public.people set language='ar' where id=${viewer}`);
 try {
  await signIn(page,'viewer@example.com','/c/rs-learning/settings?section=lines');
  const overlay=section(page,'الإعدادات');
  await expect(overlay.getByRole('heading',{name:'خطوط العمل',exact:true})).toBeVisible();
  await expect(overlay.locator('.ro-note')).toHaveText('الأدمن بس هو اللي بيضيف أو بيعدّل أو بيشيل خط عمل. انت شايفها قراءة بس.');
  await expect(overlay.locator('#bl-rs-learning')).toContainText('مهامه بتشيل rs-learning');
  await expect(overlay.locator('#bl-new')).toHaveCount(0);
 } finally { await query(`update public.people set language='en' where id=${viewer}`); }
});
