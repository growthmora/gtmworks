// The Company's Skills page (#2039, app/c/[slug]/[[...section]]/skills-list.tsx): every Skill each Agent holds, as the Engine
// lists it per profile (hermes_cli/web_routers/skills.py), named by its own SKILL.md, in one of four groups, found by a plain
// word and switched per Agent. gtmworks keeps no list of Skills or of their names: the page reads them from the Engine
// each time (lib/company-skills.mjs readSkillsPage).

// The groups, in the page's order: the Company's shared folder (its knowledge), what the team installed or wrote, what an
// Agent learned on its own (the Engine's learning graph), and what ships with the Engine.
// The words the Skills list shows (skills-list.tsx): the only ones of the page's catalogue it hands the browser.
export const listWordKeys=/** @type {const} */(['skillsNotRead','agentPicker','allAgents','searchLabel','searchPlaceholder','groupCompany','groupTeam',
 'groupLearned','groupBuiltin','onOf','alsoCalled','on','off','whyShared','whyNotOwn','saved','turnedOff','turnedOn','undo','switchFailed','switchFor',
 'onAll','offAll','onSome','noSkillMatches','clearSearch']);
export const skillGroups=/** @type {const} */(['company','team','learned','builtin']);
// The groups open when the page opens with no search.
const openAtFirst=new Set(['company','team']);
const most=80;

/** @param {string} raw */
const yamlScalar=raw=>{ const value=raw.trim(); if(value[0]==='"'||value[0]==="'") { const end=value.indexOf(value[0],1); return end>1?value.slice(1,end):''; } return value.replace(/\s+#.*$/,'').trim(); };
/** @param {string} text */
const oneLine=text=>text.replace(/\s+/g,' ').trim().slice(0,most);

/**
 * A Skill's plain name from its own SKILL.md: its front matter's `title:`, else its first Markdown heading, else its name
 * with its hyphens as spaces and a capital first letter. The raw name is never the plain one unless the SKILL.md says it.
 * @param {string|null|undefined} content @param {string} name
 */
export function skillTitle(content,name) {
 if(typeof content==='string') {
  const text=content.replace(/^﻿/,'').replace(/\r\n?/g,'\n');
  const front=/^---[^\n]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text);
  const title=front&&/^title:(.*)$/m.exec(front[1]);
  if(title&&yamlScalar(title[1])) return oneLine(yamlScalar(title[1]));
  const body=front?text.slice(front[0].length):text;
  const heading=/^#{1,6}[ \t]+(.+?)[ \t#]*$/m.exec(body);
  const plain=heading&&heading[1].replace(/[*_`]+/g,'').trim();
  if(plain) return oneLine(plain);
 }
 const words=name.replace(/[-_.]+/g,' ').trim();
 return oneLine(words.charAt(0).toUpperCase()+words.slice(1));
}

/**
 * The group of a Skill from what the Engine says of it on each profile that holds it: the shared folder's (provenance
 * external) is the Company's knowledge, the Engine's own (bundled) is built in, one an Agent wrote by itself (its learning
 * graph says so) is learned, and any other, a hub install or a SKILL.md a person wrote, is the team's.
 * @param {{provenance:string,shared?:boolean,learned?:boolean}[]} held
 */
export function skillGroup(held) {
 if(held.some(skill=>skill.shared||skill.provenance==='external')) return 'company';
 if(held.some(skill=>skill.provenance==='bundled')) return 'builtin';
 if(held.some(skill=>!skill.learned)) return 'team';
 return 'learned';
}

/** @typedef {{name:string,title:string,description:string,provenance:string,shared:boolean,enabled:boolean,learned:boolean}} HeldSkill */
/** @typedef {{id:string,name:string,own:boolean,skills:HeldSkill[]|null}} AgentSkills */
/** @typedef {{name:string,title:string,description:string,group:typeof skillGroups[number],shared:boolean,on:Record<string,boolean>}} PageSkill */
/** @typedef {{id:string,name:string,own:boolean,read:boolean}} PageAgent */

/**
 * Every Skill once, by its raw name, with whether it is on for each Agent that holds it (an Agent that does not hold it
 * is left out), and the Agents with whether their Skills could be read now. Sorted by plain name inside each group.
 * @param {AgentSkills[]} agents @returns {{agents:PageAgent[],skills:PageSkill[]}}
 */
export function skillsModel(agents) {
 /** @type {Map<string,{first:HeldSkill,held:HeldSkill[],on:Record<string,boolean>}>} */
 const byName=new Map();
 for(const agent of agents) for(const skill of agent.skills||[]) {
  const found=byName.get(skill.name)||{first:skill,held:[],on:{}};
  found.held.push(skill); found.on[agent.id]=skill.enabled;
  byName.set(skill.name,found);
 }
 const skills=[...byName.values()].map(({first,held,on})=>({name:first.name,title:first.title,description:first.description.split('\n')[0].trim(),group:skillGroup(held),shared:held.some(skill=>skill.shared),on}));
 skills.sort((a,b)=>skillGroups.indexOf(a.group)-skillGroups.indexOf(b.group)||a.title.localeCompare(b.title));
 return {agents:agents.map(({id,name,own,skills:held})=>({id,name,own,read:held!==null})),skills};
}

/**
 * Who has a Skill on, among the Agents whose Skills were read: all of them, none, or some (an Agent that does not hold it
 * counts as off).
 * @param {PageSkill} skill @param {PageAgent[]} agents
 */
export function holders(skill,agents) {
 const total=agents.filter(agent=>agent.read).length;
 const on=agents.filter(agent=>agent.read&&skill.on[agent.id]===true).length;
 return {kind:on===0?'none':on===total?'all':'some',on,total};
}

// Words compared without case, Arabic marks or repeated spaces, so «البراند» finds «البرَاند».
/** @param {string} text */
const fold=text=>text.toLocaleLowerCase().normalize('NFKD').replace(/[\u0300-\u036f\u064b-\u0652\u0670\u0640]/g,'').replace(/\s+/g,' ').trim();

/**
 * The groups the page draws: with no search, all four with their counts, Company knowledge and the team's open; with a
 * search, only the groups with a hit, each open. With one Agent picked, only the Skills it holds, and `on` counts those on.
 * A Skill found by its raw name alone is marked `raw`, for the "Also called" line.
 * @param {{agents:PageAgent[],skills:PageSkill[]}} model
 * @param {{agent:string|null,query:string,labels:Record<string,string>}} shown
 */
export function shownGroups(model,{agent,query,labels}) {
 const asked=fold(query);
 const mine=model.skills.filter(skill=>!agent||Object.hasOwn(skill.on,agent));
 return skillGroups.map(group=>{
  const inGroup=mine.filter(skill=>skill.group===group);
  const items=inGroup.flatMap(skill=>{
   if(!asked) return [{skill,raw:false}];
   if([skill.title,skill.description,labels[group]||''].some(text=>fold(text).includes(asked))) return [{skill,raw:false}];
   if(fold(skill.name).includes(asked)||fold(skill.name.replace(/[-_.]+/g,' ')).includes(asked)) return [{skill,raw:true}];
   return [];
  });
  return {group,items,count:items.length,on:agent?items.filter(({skill})=>skill.on[agent]).length:0,open:asked?true:openAtFirst.has(group)};
 }).filter(shown=>!asked||shown.items.length);
}
