import { catalogPluginName, pluginCommit, pluginKeyName } from './agent-plugins.mjs';

// The plugin an Agent's box offers (#4564, ADR 0087), as gtmworks's plugin wrote it on the row of Hermes's connection card
// (gtmworks-plugin/plugin_box.py): read from the open card (turns/connections.mjs) and, once the Turn went on, from the tool's own
// answer in the session (sessions.mjs), as a Skill's is (skill-offers.mjs). The facts are the Engine's, from the plugin's name in
// Hermes's catalogue and its files at the pinned commit; nothing the Agent wrote is among them. `keys` names what the plugin needs
// and says whether the Agent has it: no value is ever here.

/** The tool that offers one. */
export const pluginTool='gtmworks_offer_plugin';
/** @typedef {{name:string,says:string,url:string,set:boolean}} PluginKey */
/** @typedef {{id:string,name:string,description:string,maintainer:string,tier:'official'|'verified'|'community',commit:string,tools:string[],skills:string[],servers:string[],check:{status:'passed'|'warnings'|'failed',found:string[]}|null,keys:PluginKey[]}} PluginOffer */
/** What became of an offer once its card (`card`, the Engine's id of it) closed: installed (`already`: before it was offered), or
 * why it is not: the check blocks it, or it did not run once installed and was switched off.
 * @typedef {PluginOffer&{card:string,installed:boolean,already?:true,why?:'blocked'|'broken'}} PluginOffered */

const text=(value,most)=>typeof value==='string'?value.slice(0,most):'';
const list=value=>(Array.isArray(value)?value:[]).filter(one=>typeof one==='string'&&one).slice(0,40).map(one=>one.slice(0,80));
const tiers=new Set(['official','verified','community']); const checks=new Set(['passed','warnings','failed']); const reasons=new Set(['blocked','broken']);
/** The address a plugin says its key is got at, when it is a web page's. @param {unknown} value */
const page=value=>{ try { const url=new URL(String(value)); return url.protocol==='https:'?url.href.slice(0,300):''; } catch { return ''; } };

/** The plugins on a card's rows, each with where its row stands: the card as an event sends it, or as the tool answers it.
 * @param {any} card @returns {PluginOffered[]} */
export function pluginsOffered(card) {
 const targets=card?.targets;
 return (Array.isArray(targets)?targets:[]).flatMap(row=>{
  if(row?.kind!=='plugin'||row.action!=='install'||typeof row.name!=='string'||!catalogPluginName.test(row.name)) return [];
  const installed=row.state==='connected';
  return [{id:row.name,name:text(row.display,80)||row.name,description:text(row.description,300),maintainer:text(row.maintainer,80),
   tier:tiers.has(row.tier)?row.tier:'community',commit:pluginCommit.test(row.sha)?row.sha:'',tools:list(row.tools),skills:list(row.skills),servers:list(row.servers),
   check:checks.has(row.scan?.status)?{status:row.scan.status,found:text(row.scan.summary,1000).split('\n').filter(Boolean)}:null,
   keys:(Array.isArray(row.keys)?row.keys:[]).filter(one=>typeof one?.name==='string'&&pluginKeyName.test(one.name)).slice(0,20).map(one=>({name:one.name,says:text(one.says,160),url:page(one.url),set:one.set===true})),
   card:text(card.op_id,120),installed,...(installed&&row.already_installed===true?{already:/** @type {const} */(true)}:{}),...(row.state==='failed'&&reasons.has(row.hint)?{why:row.hint}:{})}];
 });
}
/** An offer without what became of it, for the box that still waits. @param {PluginOffered} offered @returns {PluginOffer} */
export const pluginOffer=({id,name,description,maintainer,tier,commit,tools,skills,servers,check,keys})=>({id,name,description,maintainer,tier,commit,tools,skills,servers,check,keys});
