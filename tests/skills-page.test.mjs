import { test } from 'node:test';
import assert from 'node:assert/strict';
import { skillTitle, skillGroup, skillsModel, skillGroups, shownGroups, holders } from '../lib/skills-page.mjs';

// #2039: the Skills page names each Skill by its own SKILL.md (its title, else its first heading) and never by its raw
// name first, puts it in one of four groups, finds it by a plain word, and says who has it.
test('a Skill\'s plain name is its own SKILL.md\'s title, else its first heading, else its name in words', () => {
 assert.equal(skillTitle('---\nname: brand-voice\ntitle: "Brand voice"\ndescription: How we sound\n---\n# Ignored\n','brand-voice'),'Brand voice');
 assert.equal(skillTitle('---\nname: audience\ndescription: Who we sell to\n---\n\n# الجمهور\n\nNotes.\n','audience'),'الجمهور');
 assert.equal(skillTitle('---\nname: x\n---\n## **Social posts** ##\n','social-post-copy'),'Social posts','emphasis and closing hashes are not part of it');
 assert.equal(skillTitle('---\nname: social-post-copy\ndescription: d\n---\nNo heading here.\n','social-post-copy'),'Social post copy','a SKILL.md with neither reads its name as words');
 assert.equal(skillTitle(null,'test-driven_development'),'Test driven development','an unread SKILL.md too');
 assert.equal(skillTitle('# '+'x'.repeat(200),'long').length,80,'a title is one short line');
 assert.equal(skillTitle('---\r\nname: a\r\ntitle: Windows\r\n---\r\n','a'),'Windows');
 assert.equal(skillTitle("---\nname: a\ntitle: 'Customer''s voice'\n---\n",'a'),'Customer\'s voice','a quoted title keeps its doubled quote');
 assert.equal(skillTitle('---\nname: a\ntitle: "The \\"best\\" hook"\n---\n','a'),'The "best" hook','and its escaped one');
 assert.equal(skillTitle('---\nname: a\ntitle: "\\u0627\\u0644\\u062c\\u0645\\u0647\\u0648\\u0631 \\x41ds\\tnow"\n---\n','a'),'الجمهور Ads now','a character escape is the character it names');
 assert.equal(skillTitle('---\nname: a\ntitle: "Weekly\\Nreport \\U00110000"\n---\n','a'),'Weekly report','a line break escape is a space in one line, and a code past Unicode is dropped, not thrown');
 assert.equal(skillTitle('---\nname: a\ntitle: >\n  Weekly report\n  for the team\ndescription: d\n---\n','a'),'Weekly report for the team','a folded title is read from the lines below it');
 assert.equal(skillTitle('---\nname: a\ntitle: |-\n  Launch checklist\n---\n','a'),'Launch checklist','and a literal one');
 assert.equal(skillTitle('---\nname: a\ntitle: >\ndescription: d\n---\n# Heading\n','a'),'Heading','an empty block title falls back to the heading');
});

test('two Agents holding one Skill name with their own SKILL.md each show and find their own title', () => {
 const own=(id,title,description)=>({id,name:id,own:true,skills:[{name:'weekly-recap',title,description,provenance:'local',shared:false,enabled:true,learned:false}]});
 const model=skillsModel([own('lead','Weekly report','Monday numbers'),own('writer','Launch checklist','Before a launch')]);
 assert.equal(model.skills.length,1);
 const titles=agent=>shownGroups(model,{agent,query:'',labels}).flatMap(({items})=>items.map(({skill})=>[skill.title,skill.description]));
 assert.deepEqual(titles('lead'),[['Weekly report','Monday numbers']]);
 assert.deepEqual(titles('writer'),[['Launch checklist','Before a launch']]);
 const found=(agent,query)=>shownGroups(model,{agent,query,labels}).flatMap(({items})=>items.map(({skill})=>skill.title));
 assert.deepEqual(found('writer','launch checklist'),['Launch checklist'],'searched by the picked Agent\'s own title');
 assert.deepEqual(found('lead','launch checklist'),[],'not by another Agent\'s');
 assert.deepEqual(found(null,'launch checklist'),['Weekly report'],'with All agents, any holder\'s title finds it');
});

test('each Skill falls in one of the four groups, by where the Engine says it came from', () => {
 assert.deepEqual(skillGroups,['company','team','learned','builtin']);
 assert.equal(skillGroup([{provenance:'external',shared:true}]),'company');
 assert.equal(skillGroup([{provenance:'hub'}]),'team');
 assert.equal(skillGroup([{provenance:'agent',learned:false}]),'team','a SKILL.md a person wrote for an Agent');
 assert.equal(skillGroup([{provenance:'agent',learned:true}]),'learned');
 assert.equal(skillGroup([{provenance:'bundled'}]),'builtin');
 assert.equal(skillGroup([{provenance:'agent',learned:true},{provenance:'hub'}]),'team','a Skill one Agent learned and another was given is the team\'s');
});

const agents=[
 {id:'lead',name:'Lead',own:true,skills:[
  {name:'brand-voice',title:'صوت البراند',description:'How the brand sounds',provenance:'external',shared:true,enabled:true,learned:false},
  {name:'humanizer',title:'Write like a person',description:'Makes text sound human',provenance:'hub',shared:false,enabled:true,learned:false},
  {name:'excel-post-ideas',title:'Excel post ideas',description:'Ideas for posts',provenance:'agent',shared:false,enabled:false,learned:true},
  {name:'claude-code',title:'Claude code',description:'Delegates coding',provenance:'bundled',shared:false,enabled:true,learned:false}]},
 {id:'ads',name:'Ads',own:true,skills:[
  {name:'brand-voice',title:'صوت البراند',description:'How the brand sounds',provenance:'external',shared:true,enabled:true,learned:false},
  {name:'humanizer',title:'Write like a person',description:'Makes text sound human',provenance:'hub',shared:false,enabled:false,learned:false}]},
 {id:'coder',name:'Coder',own:true,skills:null},
];

test('the page holds every Skill once, with its state on each Agent that holds it', () => {
 const model=skillsModel(agents);
 assert.deepEqual(model.agents.map(({id,read})=>[id,read]),[['lead',true],['ads',true],['coder',false]]);
 const humanizer=model.skills.find(skill=>skill.name==='humanizer');
 assert.deepEqual(humanizer,{name:'humanizer',title:'Write like a person',description:'Makes text sound human',group:'team',shared:false,on:{lead:true,ads:false}});
 assert.equal(model.skills.length,4);
 assert.deepEqual(holders(humanizer,model.agents),{kind:'some',on:1,total:2},'an Agent whose Skills were not read is not counted');
 assert.deepEqual(holders(model.skills.find(skill=>skill.name==='brand-voice'),model.agents),{kind:'all',on:2,total:2});
 assert.deepEqual(holders(model.skills.find(skill=>skill.name==='excel-post-ideas'),model.agents),{kind:'none',on:0,total:2});
});

const labels={company:'Company knowledge',team:'Installed by the team',learned:'Learned by the agent itself',builtin:'Built into gtmworks'};

test('with no search the four groups show with their counts, Company knowledge and the team\'s open; one Agent shows its own Skills and how many are on', () => {
 const model=skillsModel(agents);
 const all=shownGroups(model,{agent:null,query:'',labels});
 assert.deepEqual(all.map(({group,count,open})=>[group,count,open]),[['company',1,true],['team',1,true],['learned',1,false],['builtin',1,false]]);
 const ads=shownGroups(model,{agent:'ads',query:'',labels});
 assert.deepEqual(ads.map(({group,count,on})=>[group,count,on]),[['company',1,1],['team',1,0],['learned',0,0],['builtin',0,0]]);
});

test('a search finds a Skill by its plain name, description, group or raw name, opens every group with a hit and hides the rest', () => {
 const model=skillsModel(agents);
 const by=query=>shownGroups(model,{agent:null,query,labels}).map(({group,open,items})=>[group,open,items.map(({skill,raw})=>[skill.name,raw])]);
 assert.deepEqual(by('person'),[['team',true,[['humanizer',false]]]],'its plain name');
 assert.deepEqual(by('IDEAS for'),[['learned',true,[['excel-post-ideas',false]]]],'its description, in any case');
 assert.deepEqual(by('البراند'),[['company',true,[['brand-voice',false]]]],'an Arabic word');
 assert.deepEqual(by('built into'),[['builtin',true,[['claude-code',false]]]],'its group');
 assert.deepEqual(by('humanizer'),[['team',true,[['humanizer',true]]]],'its raw name alone: shown as "Also called"');
 assert.deepEqual(by('claude code'),[['builtin',true,[['claude-code',false]]]],'the raw name in words matches the plain name first');
 assert.deepEqual(by('nothing like it'),[]);
 assert.deepEqual(by('مفيش زيها'),[],'an Arabic word no Skill has finds none: only the marks are folded away, never the letters');
 assert.deepEqual(by('البرَاند'),by('البراند'),'a mark typed in the search is folded away');
 assert.deepEqual(shownGroups(model,{agent:'ads',query:'ideas',labels}),[],'only the picked Agent\'s Skills are searched');
});
