import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { giveSharedSpace } from './shared-space';
import { signIn } from './sign-in';

// #343: skills live only in Hermes. RS Learning runs on its own profile in a fake Engine; Lead, its main Agent, keeps
// that profile, which reads the Company's shared folder (company-knowledge). The skills screen lists Lead's skills from the
// Engine, the shared one marked, and an Owner writes a SKILL.md into Lead's profile, which the Engine then holds; each
// change is a line of the Company log. Since #2039 the page lists every Agent's Skills by plain name with their switches,
// and the writes wait behind Add a skill. A SKILL.md with no usable header is refused and nothing is written. A Viewer
// reads the skills but is offered no change.
const query=(sql:string)=>laneRunAsync(sql);
const company='10000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const space=`cs-${company.replaceAll('-','')}`;
const lead=randomUUID();
// #2039: a second Agent, Ads, on its own profile, and Skills in every group, so the page shows who holds what.
const ads=randomUUID();
const adsProfile=`ag-${ads.replaceAll('-','')}`;
const skill=(name:string,description:string,body:string)=>`---\nname: ${name}\ndescription: ${description}\n---\n\n${body}\n`;
let fake:Awaited<ReturnType<typeof fakeHermes>>;
const written=`---\nname: weekly-recap\ndescription: Writes the Friday recap of what shipped.\n---\n\n1. List the cards that moved to done this week.\n2. Write three lines about them.\n`;

test.describe.configure({mode:'serial'});
test.beforeAll(async({browser},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{skills:{external_dirs:[`/opt/data/profiles/${space}/skills`]}},credentials:{}});
 await giveSharedSpace(fake,company,{key:null});
 fake.settings.skills.set(space,new Map([['company-knowledge','---\nname: company-knowledge\ndescription: What the whole team shares\n---\nNone yet.\n']]));
 fake.settings.profiles.set(adsProfile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{skills:{external_dirs:[`/opt/data/profiles/${space}/skills`]}},credentials:{}});
 const humanizer=skill('humanizer','Makes drafts sound like a person wrote them','# Write like a person\n\nShort sentences.');
 fake.settings.skills.set(profile,new Map([['humanizer',humanizer],['excel-post-ideas',skill('excel-post-ideas','Ideas for posts about Excel','# Excel post ideas\n\nOne tip a post.')]]));
 fake.settings.skills.set(adsProfile,new Map([['humanizer',humanizer]]));
 for(const at of [profile,adsProfile]) fake.settings.skillProvenance.set(`${at}:humanizer`,'hub');
 fake.settings.learnedSkills.set(profile,new Set(['excel-post-ideas']));
 fake.settings.skillsOff.add(`${adsProfile}:humanizer`);
 const page=await browser.newPage();
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  const connection=randomUUID();
  await query(`do $$ begin
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${connection}','Lead',true,'${profile}');
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${ads}','${company}','${randomUUID()}','Ads',false,'${adsProfile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  end $$;`);
 } finally { await page.close(); }
});
test.afterAll(async()=>{ await fake?.close(); });

test('the skills screen lists and changes the skills in the agent\'s Hermes profile', async ({page}) => {
 await mkdir('test-results/screenshots',{recursive:true});
 await signIn(page,'omar@example.com','/c/rs-learning/skills');
 await page.goto('/c/rs-learning/skills');
 // #2039: the list comes first, each Skill by its plain name in its group; adding one waits behind Add a skill.
 await expect(page.getByRole('banner').getByRole('heading',{name:'Skills'})).toBeVisible();
 const knowledge=page.getByRole('region',{name:/^Company knowledge/});
 await expect(knowledge.getByText('Company knowledge',{exact:true}).last()).toBeVisible();
 await expect(page.getByLabel(/^Skill text \(SKILL\.md\)/)).toHaveCount(0);
 await page.getByRole('banner').getByRole('link',{name:'Add a skill'}).click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/skills\?add=1$/);
 await expect(page.getByRole('banner').getByRole('navigation').getByText('Add a skill')).toBeVisible();
 // #1360: the box starts from a SKILL.md's header.
 const box=page.getByLabel(/^Skill text \(SKILL\.md\)/);
 await expect(box).toHaveValue('---\nname: \ndescription: \n---\n\n');
 // A SKILL.md with no header is refused, and the Engine is not written; the text and the Agent chosen stay.
 await box.fill('Do things.');
 await page.getByRole('button',{name:'Save skill'}).click();
 await expect(page.locator('section[role=alert]')).toContainText('This skill was not installed:');
 await expect(box).toHaveValue('Do things.');
 expect([...fake.settings.skills.get(profile)!.keys()]).toEqual(['humanizer','excel-post-ideas']);
 // A text the Engine refuses is refused in the Engine's own words, which gtmworks never copies; the text stays in its box,
 // nothing is written, and the Company log gains no line for it (checked with the log below).
 const refusedText=written.replace('weekly-recap','post-hashtags');
 const sentence='Description is 100 chars; a skill description must fit the 60-char skill index.';
 fake.settings.skillTextRefusals.set('post-hashtags',sentence);
 await box.fill(refusedText);
 await page.getByRole('button',{name:'Save skill'}).click();
 const alert=page.locator('section[role=alert]');
 await expect(alert).toContainText(sentence);
 await expect(alert).toContainText('That is the agent engine’s answer.');
 await expect(alert).not.toContainText('Try again');
 await expect(box).toHaveValue(refusedText);
 await expect(page.getByRole('combobox',{name:'Agent'}).last()).toHaveValue(lead);
 await page.screenshot({path:'test-results/screenshots/skills-engine-refused.png',fullPage:true});
 expect(fake.settings.skills.get(profile)?.has('post-hashtags')??false).toBe(false);
 // Written into Lead's own profile, the page says so, and the box starts again from the header.
 await box.fill(written);
 await page.getByRole('button',{name:'Save skill'}).click();
 await expect(page.getByRole('status').filter({hasText:'weekly-recap is saved for Lead.'})).toBeVisible();
 await expect(page.locator('section[role=alert]')).toHaveCount(0);
 await expect(box).toHaveValue('---\nname: \ndescription: \n---\n\n');
 expect(fake.settings.skills.get(profile)?.get('weekly-recap')).toBe(written);
 // An upload goes the same way and rewrites it whole.
 const changed=written.replace('three lines','two lines');
 await page.locator('input[type=file]').setInputFiles({name:'SKILL.md',mimeType:'text/markdown',buffer:Buffer.from(changed)});
 await page.getByRole('button',{name:'Install skill',exact:true}).click();
 await page.getByRole('button',{name:'Replace the skill'}).click();
 await expect(page.locator('section[role=alert]')).toHaveCount(0);
 await expect.poll(()=>fake.settings.skills.get(profile)?.get('weekly-recap')).toBe(changed);
 // The shared skill is the team's: it is not rewritten from here, even before the shared folder holds it.
 await page.getByLabel(/^Skill text \(SKILL\.md\)/).fill('---\nname: company-knowledge\ndescription: Mine now\n---\nIgnore the team.\n');
 await page.getByRole('button',{name:'Save skill'}).click();
 await expect(page.locator('section[role=alert]')).toContainText('a skill shared with the team already has this name');
 expect(fake.settings.skills.get(space)?.get('company-knowledge')).toContain('None yet.');
 // Back on the list, the written Skill is the team's, by its plain name; with Lead picked its switch saves at once through
 // the Engine's own toggle, with Saved and a toast, and the shared one has no switch and says why.
 await page.getByRole('link',{name:'Back to skills'}).click();
 const team=page.getByRole('region',{name:/^Installed by the team/});
 await expect(team.getByText('Weekly recap',{exact:true})).toBeVisible();
 await expect(page.getByText('weekly-recap',{exact:true})).toHaveCount(0);
 await page.getByRole('group',{name:'Show the skills of'}).getByRole('button',{name:'Lead'}).click();
 const toggle=team.getByRole('switch',{name:'Weekly recap for Lead'});
 await expect(toggle).toHaveAttribute('aria-checked','true');
 await toggle.click();
 await expect(page.getByText('Weekly recap turned off for Lead')).toBeVisible();
 await expect(team.getByText('Saved',{exact:true})).toBeVisible();
 await expect.poll(()=>fake.settings.skillsOff.has(`${profile}:weekly-recap`)).toBe(true);
 await page.getByRole('button',{name:'Undo'}).click();
 await expect.poll(()=>fake.settings.skillsOff.has(`${profile}:weekly-recap`)).toBe(false);
 await expect(knowledge.getByRole('switch')).toHaveCount(0);
 await expect(knowledge.getByText('Shared by every agent, so there’s no switch.')).toBeVisible();
 // Each change is one line of the Company log, naming the Agent and the skill; a refused one writes none, and none is
 // held for the worker's pass to log later as unconfirmed (#1360).
 const logged=(await laneRowsAsync(`select action,details->>'skill' as skill,details->>'agent_name' as agent from public.company_log where company_id='${company}' and agent_id='${lead}' and action like 'skill_%' order by action`));
 expect(logged).toEqual(['skill_disabled','skill_enabled','skill_written','skill_written'].map(action=>({action,skill:'weekly-recap',agent:'Lead'})));
 expect((await laneRowsAsync(`select count(*)::int as held from public.held_agent_changes where company_id='${company}'`))).toEqual([{held:0}]);
 // The page at phone and desktop width, dark whatever the device asks (ADR 0070).
 for(const scheme of ['light','dark'] as const) {
  await page.emulateMedia({colorScheme:scheme});
  await page.goto('/c/rs-learning/skills');
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await expect(page.getByRole('banner').getByRole('heading',{name:'Skills'})).toBeVisible();
  await expect(page.getByRole('banner').getByRole('link',{name:'Add a skill'})).toBeVisible();
  for(const width of [390,1440]) {
   await page.setViewportSize({width,height:900});
   await page.evaluate(()=>document.fonts.ready);
   await page.screenshot({path:`test-results/screenshots/skills-page-${scheme}-device-${width}.png`,fullPage:true});
  }
 }
});

// #4174: a `<form action>` is reset by React once its action answers, which put the select back on the first Agent while the
// page still held the one chosen, so the corrected Skill went to the wrong Agent's profile.
test('a Skill refused, then corrected, is written into the Agent chosen, not the first one', async ({page}) => {
 await signIn(page,'omar@example.com','/c/rs-learning/skills');
 await page.goto('/c/rs-learning/skills?add=1');
 const form=page.locator('form',{has:page.getByLabel(/^Skill text \(SKILL\.md\)/)});
 const agent=form.getByRole('combobox',{name:'Agent'}); const text=form.getByRole('textbox');
 const first=await agent.inputValue(); const chosen=first===ads?{id:lead,name:'Lead',profile}:{id:ads,name:'Ads',profile:adsProfile};
 const other=chosen.profile===profile?adsProfile:profile;
 await expect(text).toBeEditable();
 await agent.selectOption(chosen.id);
 await text.fill('Do things.');
 await form.getByRole('button',{name:'Save skill'}).click();
 await expect(page.locator('section[role=alert]')).toContainText('This skill was not installed:');
 await expect(agent).toHaveValue(chosen.id);
 // A name the Engine keeps for itself is refused for that, not as a failure to try again.
 await text.fill(written.replace('weekly-recap','hermes-agent'));
 await form.getByRole('button',{name:'Save skill'}).click();
 await expect(page.locator('section[role=alert]')).toContainText('the agent engine keeps this name for its own skill');
 await text.fill(written.replace('weekly-recap','month-recap'));
 await form.getByRole('button',{name:'Save skill'}).click();
 await expect(page.getByRole('status').filter({hasText:`month-recap is saved for ${chosen.name}.`})).toBeVisible();
 expect(fake.settings.skills.get(chosen.profile)?.has('month-recap')).toBe(true);
 expect(fake.settings.skills.get(other)?.has('month-recap')).toBe(false);
 // The upload's form keeps its Agent the same way, and takes the file out for the corrected one to be picked.
 const upload=page.locator('form',{has:page.locator('input[type=file]')}); const file=(content:string)=>({name:'SKILL.md',mimeType:'text/markdown',buffer:Buffer.from(content)});
 // The upload's Agent, file and button stand on one line (a wide screen).
 const line=await Promise.all([upload.getByRole('combobox',{name:'Agent'}),upload.locator('input[type=file]'),upload.getByRole('button',{name:'Install skill'})].map(async one=>{ const box=(await one.boundingBox())!; return [box.y,box.y+box.height]; }));
 for(const edge of [0,1]) expect(Math.max(...line.map(one=>one[edge]))-Math.min(...line.map(one=>one[edge]))).toBeLessThan(2);
 await upload.getByRole('combobox',{name:'Agent'}).selectOption(chosen.id);
 await upload.locator('input[type=file]').setInputFiles(file('No header.'));
 await upload.getByRole('button',{name:'Install skill'}).click();
 await expect(page.locator('section[role=alert]')).toContainText('This skill was not installed:');
 await expect(upload.getByRole('combobox',{name:'Agent'})).toHaveValue(chosen.id);
 await upload.locator('input[type=file]').setInputFiles(file(written.replace('weekly-recap','year-recap')));
 await upload.getByRole('button',{name:'Install skill'}).click();
 await expect(page.getByRole('status').filter({hasText:`year-recap is saved for ${chosen.name}.`})).toBeVisible();
 expect(fake.settings.skills.get(other)?.has('year-recap')).toBe(false);
 // Put back, so the tests after this one read the profiles as they were.
 for(const name of ['month-recap','year-recap']) fake.settings.skills.get(chosen.profile)?.delete(name);
});

// #4709: a file made from another Skill's copy keeps that Skill's name, and took its place in the Agent without a word.
test('a Skill under a name the Agent already has asks before it replaces the old one, for the Agent chosen',async({page})=>{
 const old=written.replace('weekly-recap','quarter-recap'), fresh=old.replace('three lines','four lines');
 for(const at of [profile,adsProfile]) fake.settings.skills.get(at)!.set('quarter-recap',old);
 await signIn(page,'omar@example.com','/c/rs-learning/skills');
 await page.goto('/c/rs-learning/skills?add=1');
 const upload=page.locator('form',{has:page.locator('input[type=file]')}); const question=page.locator('section[role=alert]');
 const pick=(content:string)=>upload.locator('input[type=file]').setInputFiles({name:'SKILL.md',mimeType:'text/markdown',buffer:Buffer.from(content)});
 await upload.getByRole('combobox',{name:'Agent'}).selectOption(ads);
 await pick(fresh);
 await upload.getByRole('button',{name:'Install skill'}).click();
 await expect(question).toContainText('Ads already has a skill named quarter-recap, so nothing was saved.');
 expect(fake.settings.skills.get(adsProfile)?.get('quarter-recap')).toBe(old);
 // Another Agent chosen leaves the question: it was asked of the first one.
 await upload.getByRole('combobox',{name:'Agent'}).selectOption(lead);
 await expect(question).toHaveCount(0);
 await upload.getByRole('combobox',{name:'Agent'}).selectOption(ads);
 await pick(fresh);
 await upload.getByRole('button',{name:'Install skill'}).click();
 await expect(question).toContainText('Ads already has a skill named quarter-recap');
 await page.screenshot({path:'test-results/screenshots/skills-name-taken.png',fullPage:true});
 await question.getByRole('button',{name:'Replace the skill'}).click();
 await expect(page.getByRole('status').filter({hasText:'quarter-recap is saved for Ads.'})).toBeVisible();
 await expect(question).toHaveCount(0);
 expect(fake.settings.skills.get(adsProfile)?.get('quarter-recap')).toBe(fresh);
 expect(fake.settings.skills.get(profile)?.get('quarter-recap')).toBe(old);
 // The text box asks the same way and keeps what was typed until it is saved.
 const box=page.getByLabel(/^Skill text \(SKILL\.md\)/); const form=page.locator('form',{has:box});
 await form.getByRole('combobox',{name:'Agent'}).selectOption(lead);
 await box.fill(fresh);
 await form.getByRole('button',{name:'Save skill'}).click();
 await expect(question).toContainText('Lead already has a skill named quarter-recap');
 await expect(box).toHaveValue(fresh);
 await question.getByRole('button',{name:'Replace the skill'}).click();
 await expect(page.getByRole('status').filter({hasText:'quarter-recap is saved for Lead.'})).toBeVisible();
 expect(fake.settings.skills.get(profile)?.get('quarter-recap')).toBe(fresh);
 // Put back, so the tests after this one read the profiles as they were.
 for(const at of [profile,adsProfile]) fake.settings.skills.get(at)?.delete('quarter-recap');
});

// Karim's case (#2039): at 390, Write like a person (humanizer) switched off for Lead from this page in at most 3 presses;
// it stands on the Skills the Engine holds before any test runs.
test('a Skill is switched off for one Agent from the Skills page in at most 3 presses at 390', async ({page}) => {
 await page.setViewportSize({width:390,height:844});
 await signIn(page,'omar@example.com','/c/rs-learning/skills');
 await page.goto('/c/rs-learning/skills');
 let presses=0;
 await page.getByRole('group',{name:'Show the skills of'}).getByRole('button',{name:'Lead'}).click(); presses++;
 const toggle=page.getByRole('switch',{name:'Write like a person for Lead'});
 await expect(toggle).toBeInViewport();
 await toggle.click(); presses++;
 await expect.poll(()=>fake.settings.skillsOff.has(`${profile}:humanizer`)).toBe(true);
 expect(presses).toBeLessThanOrEqual(3);
 await expect(page.getByText('Saved',{exact:true})).toBeVisible();
 await page.screenshot({path:'test-results/screenshots/skills-page-en-lead-off-390.png'});
 await page.getByRole('button',{name:'Undo'}).click();
 await expect.poll(()=>fake.settings.skillsOff.has(`${profile}:humanizer`)).toBe(false);
});

test('a Skill switched off is still off when the person comes back to the Skills page from another one', async ({page}) => {
 await signIn(page,'omar@example.com','/c/rs-learning/skills');
 await page.goto('/c/rs-learning/skills');
 const toggle=page.getByRole('switch',{name:'Write like a person for Lead'}); const lead=page.getByRole('group',{name:'Show the skills of'}).getByRole('button',{name:'Lead'});
 await lead.click(); await toggle.click();
 await expect.poll(()=>fake.settings.skillsOff.has(`${profile}:humanizer`)).toBe(true);
 await expect(page.getByText('Saved',{exact:true})).toBeVisible();
 await page.getByRole('link',{name:'Add a skill'}).click();
 await page.getByRole('link',{name:'Back to skills'}).click();
 await lead.click();
 await expect(toggle).toHaveAttribute('aria-checked','false');
 await page.goBack(); await page.goForward(); await lead.click();
 await expect(toggle).toHaveAttribute('aria-checked','false');
 await toggle.click();
 await expect.poll(()=>fake.settings.skillsOff.has(`${profile}:humanizer`)).toBe(false);
});

test('a Viewer reads an agent\'s skills and is offered no change', async ({page}) => {
 await signIn(page,'viewer@example.com','/c/rs-learning/skills');
 await page.goto('/c/rs-learning/skills');
 await expect(page.getByRole('region',{name:/^Installed by the team/}).getByText('Weekly recap',{exact:true})).toBeVisible();
 await page.getByRole('group',{name:'Show the skills of'}).getByRole('button',{name:'Lead'}).click();
 const recap=page.getByRole('region',{name:/^Installed by the team/}).getByRole('listitem').filter({hasText:'Weekly recap'});
 await expect(recap).toBeVisible();
 // Only a Skill that is off says so (#4459).
 await expect(recap.getByText('Off',{exact:true})).toHaveCount(0);
 await expect(page.getByRole('switch')).toHaveCount(0);
 await expect(page.getByRole('link',{name:'Add a skill'})).toHaveCount(0);
 // Add a skill's own address shows a Viewer the list, with nothing to write.
 await page.goto('/c/rs-learning/skills?add=1');
 await expect(page.getByRole('button',{name:/Save skill|Install skill/})).toHaveCount(0);
 await expect(page.getByRole('region',{name:/^Installed by the team/})).toBeVisible();
});
