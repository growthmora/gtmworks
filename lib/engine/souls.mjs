import { failureCause } from './transport.mjs';
import { ownProfile } from './skills.mjs';
import { publishingRule } from '../agent-toolsets.mjs';
import { agentName, manage, query, reachable, stepState } from './wire.mjs';

// The section of the Agent's profile SOUL.md that gtmworks owned, between its two markers. Since #1056 the rule lives in
// the plugin's system prompt section (lib/engine/gtmworks-plugin/), no pass writes this section any more, and the first
// start after the update takes it out of every profile once (lib/profile-cleanup.mjs). The markers keep their old name,
// which every soul gtmworks wrote holds. Text outside the section is never changed.
const rulesStart='<!-- gtmworks:rules -->'; const rulesEnd='<!-- /gtmworks:rules -->';
const rulesSection=new RegExp(`\\n?${rulesStart}[\\s\\S]*?${rulesEnd}\\n?`);
// The same block without the newlines around it, so only the one line break gtmworks wrote before and after it goes.
const rulesBlock=new RegExp(`${rulesStart}[\\s\\S]*?${rulesEnd}`);
// The money rule as the section held it before #1056. An install that upgrades directly from before #929 still holds the
// team's lasting rules beside it (the old soulWithSection moved them out as ordinary text); they are kept that way.
const moneyRule=`## Publishing and spending\n${publishingRule}`;
/** @param {string} block */
function heldRules(block) {
 const inside=block.slice(rulesStart.length,block.length-rulesEnd.length).trim();
 const held=inside.startsWith(moneyRule)?inside.slice(moneyRule.length):inside;
 return held.trim();
}
/** @param {string} soul */
function soulWithoutSection(soul) {
 const found=soul.match(rulesBlock);
 if(!found) return soul;
 const before=soul.slice(0,found.index), after=soul.slice(found.index+found[0].length).replace(/^\n/,'');
 const held=heldRules(found[0]);
 if(held) {
  // The team's rules stay where the section was, as ordinary instructions, with one line between them and the text
  // around them.
  const lead=before&&!before.endsWith('\n')?'\n':'';
  return `${before}${lead}${held}\n${after}`;
 }
 // The line break gtmworks wrote before the block is kept when a person's text follows it, so the two texts stay on
 // their own lines; with nothing after the block, that line break was gtmworks's and goes.
 if(before&&after) return before+after;
 if(before) return before.replace(/\n$/,'');
 return after;
}
// SOUL.md has two owners in gtmworks: the Owner's standing instructions (#176) and, before #1056, gtmworks's section.
// One way writes it, and it reads the file again just before writing, keeps the part the other owner holds as it is then,
// and replaces only its own part (v0.23.0 hermes_cli/web_routers/profiles.py 1005-1038). The Engine itself has no
// version or compare-and-swap, so the write is still a read then a write. A profile the Engine does not have is missing.
/** @param {any} connection @param {string} profile @param {(soul:string)=>string|null} change */
async function writeSoul(connection,profile,change) {
 const at=`/api/profiles/${encodeURIComponent(profile)}/soul`;
 const before=await manage(connection,at);
 if(before.response.status===404) return {state:'missing'};
 if(!before.response.ok||typeof before.result?.content!=='string') return {state:stepState(before),...(before.response.status>=500?{cause:'errorAnswer'}:{})};
 const content=change(before.result.content);
 if(content===null) return {state:'failed'};
 if(content===before.result.content) return {state:'unchanged'};
 // shortcut: the Engine has no compare-and-swap, so this read then write is not atomic across the two owners of the
 // file. The section a write keeps is the one it re-read; #1056's first start writes it once, with the worker stopped.
 const written=await manage(connection,at,{method:'PUT',body:{content}});
 return {state:written.response.ok&&written.result?.ok===true?'written':stepState(written)};
}
// #1056: the section gtmworks kept in a profile, taken out once at the first start after the update, the rest of the text
// untouched. A soul with none is unchanged, so a later start writes nothing.
/** @param {any} connection @param {{profile:string}} change */
export async function removeSoulSection(connection,{profile}) {
 if(!ownProfile.test(profile)) return {state:'failed'};
 if(!reachable(connection)) return {state:'unreachable'};
 try { return await writeSoul(connection,profile,soulWithoutSection); } catch(error) { return {state:'unreachable',cause:failureCause(error)}; }
}
// #434: a soul moves from one default text to another only while it still holds that text outside gtmworks's section,
// which is kept; any other text is the Owner's own and stays as it is (unchanged).
/** @param {any} connection @param {{profile:string,from:string,to:string}} change */
export async function replaceSoulText(connection,{profile,from,to}) {
 if(!ownProfile.test(profile)) return {state:'failed'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  return await writeSoul(connection,profile,soul=>{ const at=soul.match(rulesSection)?.index??soul.length; return soul.slice(0,at).trim()===from?`${to}${soul.slice(at)}`:soul; });
 } catch(error) { return {state:'unreachable',cause:failureCause(error)}; }
}
// An Agent's standing instructions (#176) are the text of its own profile's SOUL.md outside the leftover section that the
// first start after #1056 takes out; the Owner edits only that text, and a section still there is kept as it stands when
// the save lands. The Engine loads at most context_file_max_chars when the profile sets a positive one, else its floor of
// 20,000 characters (v0.23.0 agent/prompt_builder.py 1033, 1043-1048, 1051-1054); a leftover section counts against that
// size until the cleanup removes it.
const instructionsFloor=20000;
const soulSection=soul=>soul.match(rulesSection)?.[0].replace(/^\n/,'').replace(/\n$/,'')||'';
const soulOutside=soul=>{const found=soul.match(rulesSection);return(found?soul.slice(0,found.index):soul).replace(/\n+$/,'');};
const instructionsLimit=config=>{const set=Number(config?.context_file_max_chars);return Number.isFinite(set)&&set>0?Math.floor(set):instructionsFloor;};
const noInstructions=(state,limit=instructionsFloor)=>({state,instructions:'',sectionChars:0,limit});
// The Owner's text as the Engine holds it, with the current section's size and the size the Engine loads.
/** @param {any} connection @param {string} name @returns {Promise<{state:'found',instructions:string,sectionChars:number,limit:number}|{state:'missing'|'refused'|'unreachable'|'failed',instructions:string,sectionChars:number,limit:number}>} */
export async function readAgentInstructions(connection,name) {
 if(!agentName.test(name)) return noInstructions('missing');
 if(!reachable(connection)) return noInstructions('unreachable');
 try {
  const at=`/api/profiles/${encodeURIComponent(name)}`;
  const [soul,config]=await Promise.all([manage(connection,`${at}/soul`),manage(connection,`/api/config${query(name)}`)]);
  if(soul.response.status===404) return noInstructions('missing');
  if(!soul.response.ok||typeof soul.result?.content!=='string') return noInstructions(stepState(soul));
  const content=soul.result.content;
  // A config that cannot be read leaves the Engine's own floor in place.
  return {state:'found',instructions:soulOutside(content),sectionChars:soulSection(content).length,limit:config.response.ok?instructionsLimit(config.result):instructionsFloor};
 } catch { return noInstructions('unreachable'); }
}
// The Owner's save replaces the text outside gtmworks's section and keeps the section as it is when the write lands. It
// refuses text that, with the section, is larger than the Engine loads. The same text is never written again.
/** @param {any} connection @param {{profile:string,instructions:string}} change
 * @returns {Promise<{state:'written',instructions:string,sectionChars:number,limit:number}|{state:'tooLong'|'missing'|'refused'|'unreachable'|'failed',instructions:null,sectionChars:number,limit:number}>} */
export async function writeAgentInstructions(connection,{profile,instructions}) {
 if(!ownProfile.test(profile)||typeof instructions!=='string') return {state:'failed',instructions:null,sectionChars:0,limit:instructionsFloor};
 if(!reachable(connection)) return {state:'unreachable',instructions:null,sectionChars:0,limit:instructionsFloor};
 try {
  const config=await manage(connection,`/api/config${query(profile)}`);
  const limit=config.response.ok?instructionsLimit(config.result):instructionsFloor;
  let sectionChars=0, kept=null, tooLong=false;
  const result=await writeSoul(connection,profile,soul=>{
   const found=soul.match(rulesSection);
   sectionChars=soulSection(soul).length;
   if(instructions.length+sectionChars>limit) { tooLong=true; return null; }
   kept=instructions;
   return found?`${instructions}${instructions?'\n':''}${soul.slice(found.index).replace(/^\n/,'')}`:instructions;
  });
  if(tooLong) return {state:'tooLong',instructions:null,sectionChars,limit};
  if(result.state!=='written'&&result.state!=='unchanged') return {state:result.state,instructions:null,sectionChars,limit};
  return {state:'written',instructions:kept??'',sectionChars,limit};
 } catch { return {state:'unreachable',instructions:null,sectionChars:0,limit:instructionsFloor}; }
}
