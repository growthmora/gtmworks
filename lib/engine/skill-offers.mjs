import { hubIdentifier, hubSkillName } from './skill-hub.mjs';

// The Skill an Agent's box offers (#4563, ADR 0083), as gtmworks's plugin wrote it on the row of Hermes's connection card
// (gtmworks-plugin/skill_box.py): read from the open card (turns/connections.mjs) and, once the Turn went on, from the tool's
// own answer in the session (sessions.mjs), so gtmworks keeps nothing of it. The facts are the Engine's, resolved from the
// Skill's id in the hub; nothing the Agent wrote is among them.

/** The tool that offers one. */
export const skillTool='gtmworks_offer_skill';
/** @typedef {{id:string,name:string,description:string,source:'official'|'verified'|'community',check:{status:'passed'|'warnings'|'failed',found:string[]}|null}} SkillOffer */
/** What became of an offer once its card (`card`, the Engine's id of it) closed: installed (`already`: before it was offered), or why it cannot be.
 * @typedef {SkillOffer&{card:string,installed:boolean,already?:true,why?:'blocked'|'shared'}} SkillOffered */

const text=(value,most)=>typeof value==='string'?value.slice(0,most):'';
const sources=new Set(['official','verified','community']); const checks=new Set(['passed','warnings','failed']); const reasons=new Set(['blocked','shared']);

/** The Skills on a card's rows, each with where its row stands: the card as an event sends it, or as the tool answers it.
 * @param {any} card @returns {SkillOffered[]} */
export function skillsOffered(card) {
 const targets=card?.targets;
 return (Array.isArray(targets)?targets:[]).flatMap(row=>{
  if(row?.kind!=='skill'||row.action!=='install'||typeof row.name!=='string'||!hubIdentifier.test(row.name)) return [];
  const installed=row.state==='connected';
  const name=[installed?row.skill:null,row.display].find(one=>typeof one==='string'&&hubSkillName.test(one))??row.name.split('/').at(-1);
  return [{id:row.name,name,description:text(row.description,300),source:sources.has(row.tier)?row.tier:'community',
   check:checks.has(row.scan?.status)?{status:row.scan.status,found:text(row.scan.summary,1000).split('\n').filter(Boolean)}:null,
   card:text(card.op_id,120),installed,...(installed&&row.already_installed===true?{already:/** @type {const} */(true)}:{}),...(row.state==='failed'&&reasons.has(row.hint)?{why:row.hint}:{})}];
 });
}
