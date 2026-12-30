// The Company's Skills page (#2039, app/c/[slug]/[[...section]]/skills-list.tsx): every Skill each Agent holds, as the Engine
// lists it per profile (hermes_cli/web_routers/skills.py), named by its own SKILL.md, in one of four groups, found by a plain
// word and switched per Agent. gtmworks keeps no list of Skills or of their names: the page reads them from the Engine
// each time (lib/company-skills.mjs readSkillsPage).

import { compareNames } from './arabic-search.mjs';

// The groups, in the page's order: the Company's shared folder (its knowledge), what the team installed or wrote, what an
// Agent learned on its own (the Engine's learning graph), and what ships with the Engine.
// The words the Skills list shows (skills-list.tsx): the only ones of the page's catalogue it hands the browser.
export const listWordKeys=/** @type {const} */(['skillsNotRead','skillsSomeNotRead','skillsReadAgain','agentPicker','allAgents','searchLabel','searchPlaceholder','groupCompany','groupTeam',
 'groupLearned','groupBuiltin','onOf','alsoCalled','off','whyShared','whyNotOwn','whyNeeded','saved','turnedOff','turnedOn','turnedOffOpenKept','turnedOnOpenKept','undo','switchFailed','switchFor',
 'offAll','onSome','noSkillMatches','clearSearch']);
export const skillGroups=/** @type {const} */(['company','team','learned','builtin']);
// The groups open when the page opens with no search.
const openAtFirst=new Set(['company','team']);
const most=80;

/**
 * A one-key YAML scalar as the front matter writes it: plain (a ` #` comment cut), single-quoted (`''` is a quote),
 * double-quoted (its backslash escapes), or a block (`>` or `|`, with its chomping or indent sign) read from the more
 * indented lines below its key. Not a whole YAML reader: the page bundle carries no YAML library for one line.
 * @param {string} raw what follows `title:` @param {string[]} below the front matter's lines after it
 */
// YAML's one-character escapes in a double-quoted scalar; `\x`, `\u` and `\U` carry their code in hex.
/** @type {Record<string,string>} */
const yamlEscapes={0:'\0',a:'\x07',b:'\b',t:'\t','\t':'\t',n:'\n',v:'\v',f:'\f',r:'\r',e:'\x1b',N:'\n',_:'\xa0',L:'\u2028',P:'\u2029'};
// A hex escape's character; a code past Unicode's last is no character, and is dropped rather than stop the page.
/** @param {number} code */
const codePoint=code=>code<=0x10ffff?String.fromCodePoint(code):'';
const yamlScalar=(raw,below)=>{
 const value=raw.trim();
 if(value[0]==="'") { const quoted=/^'((?:[^']|'')*)'/.exec(value); return quoted?quoted[1].replaceAll("''","'"):''; }
 if(value[0]==='"') {
  const quoted=/^"((?:[^"\\]|\\.)*)"/.exec(value);
  return quoted?quoted[1].replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|.)/g,(_,sign)=>sign.length>1
   ?codePoint(Number.parseInt(sign.slice(1),16)):yamlEscapes[sign]??sign):'';
 }
 if(/^[>|][+-]?\d?[+-]?(?:\s+#.*)?$/.test(value)) {
  const block=[];
  for(const line of below) { if(line.trim()&&!/^[ \t]/.test(line)) break; block.push(line); }
  return block.join('\n');
 }
 return value.replace(/\s+#.*$/,'').trim();
};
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
  const lines=front?front[1].split('\n'):[];
  const at=lines.findIndex(line=>/^title:/.test(line));
  const title=at<0?'':yamlScalar(lines[at].slice('title:'.length),lines.slice(at+1));
  if(title.trim()) return oneLine(title);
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

/** @typedef {{name:string,title:string,description:string,provenance:string,shared:boolean,enabled:boolean,learned:boolean,needed?:true}} HeldSkill */
/** @typedef {{id:string,name:string,own:boolean,skills:HeldSkill[]|null}} AgentSkills */
/**
 * `as` holds, by Agent, the title and description of an Agent whose own SKILL.md of that name says other words than the
 * first holder's (two own profiles can each write their own Skill under one name). `needed` marks the one the Engine's
 * reviews load, which is switched on and never off (#5018).
 * @typedef {{name:string,title:string,description:string,group:typeof skillGroups[number],shared:boolean,needed?:true,on:Record<string,boolean>,as?:Record<string,{title:string,description:string}>}} PageSkill
 */
/** @typedef {{id:string,name:string,own:boolean,read:boolean}} PageAgent */

/** @param {string} text */
const firstLine=text=>text.split('\n')[0].trim();

/**
 * Every Skill once, by its raw name, with whether it is on for each Agent that holds it (an Agent that does not hold it
 * is left out), and the Agents with whether their Skills could be read now. Sorted by plain name inside each group.
 * @param {AgentSkills[]} agents @returns {{agents:PageAgent[],skills:PageSkill[]}}
 */
export function skillsModel(agents) {
 /** @type {Map<string,{first:HeldSkill,held:HeldSkill[],on:Record<string,boolean>,as:Record<string,{title:string,description:string}>}>} */
 const byName=new Map();
 for(const agent of agents) for(const skill of agent.skills||[]) {
  const found=byName.get(skill.name)||{first:skill,held:[],on:{},as:{}};
  found.held.push(skill); found.on[agent.id]=skill.enabled;
  if(skill.title!==found.first.title||firstLine(skill.description)!==firstLine(found.first.description)) found.as[agent.id]={title:skill.title,description:firstLine(skill.description)};
  byName.set(skill.name,found);
 }
 const skills=[...byName.values()].map(({first,held,on,as})=>({name:first.name,title:first.title,description:firstLine(first.description),group:skillGroup(held),shared:held.some(skill=>skill.shared),...first.needed?{needed:/** @type {const} */(true)}:{},on,...Object.keys(as).length?{as}:{}}));
 skills.sort((a,b)=>skillGroups.indexOf(a.group)-skillGroups.indexOf(b.group)||compareNames(a.title,b.title));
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

// Words compared without case, Arabic marks or repeated spaces, so "the brand" in Arabic finds the same word with a fatha in it.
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
  // With one Agent picked each Skill reads in its own words; with All agents any holder's words find it.
  const inGroup=mine.filter(skill=>skill.group===group).map(skill=>agent&&skill.as?.[agent]?{...skill,...skill.as[agent]}:skill)
   .sort((a,b)=>compareNames(a.title,b.title));
  const items=inGroup.flatMap(skill=>{
   if(!asked) return [{skill,raw:false}];
   const words=agent?[skill]:[skill,...Object.values(skill.as??{})];
   if([...words.flatMap(one=>[one.title,one.description]),labels[group]||''].some(text=>fold(text).includes(asked))) return [{skill,raw:false}];
   if(fold(skill.name).includes(asked)||fold(skill.name.replace(/[-_.]+/g,' ')).includes(asked)) return [{skill,raw:true}];
   return [];
  });
  return {group,items,count:items.length,on:agent?items.filter(({skill})=>skill.on[agent]).length:0,open:asked?true:openAtFirst.has(group)};
 }).filter(shown=>!asked||shown.items.length);
}
