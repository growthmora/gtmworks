import { readFileSync } from 'node:fs';

// The Plan board tools every Agent's profile is offered, read from the plugin's own manifest (plugin.yaml, its
// `provides_tools` list): a mention's (#1384, lib/engine/gtmworks-plugin/plan.py, gtmworks_plan_*) and a board
// member's (#3421, board.py, plan_*). The install checks (scripts/check-install-*.mjs) and the plugin's tests read the
// list here, so a tool added to the plugin's manifest is in every check with no second edit (#3539); a tool plan.py or
// board.py registers that the manifest leaves out fails tests/plugin-plan-tools.test.mjs.

/** The names a plugin.yaml's `provides_tools` block lists, in order.
 * @param {string} manifest @returns {string[]} */
const providedTools=manifest=>{
 const lines=manifest.split('\n');
 const start=lines.findIndex(line=>/^provides_tools:\s*$/.test(line));
 if(start<0) return [];
 const tools=[];
 for(const line of lines.slice(start+1)) {
  const item=/^\s+-\s+(\S+)\s*$/.exec(line);
  if(!item) break;
  tools.push(item[1]);
 }
 return tools;
};

/** Whether a tool is one of the Plan board's: a mention's `gtmworks_plan_*` or a board member's `plan_*`.
 * @param {string} tool */
const isPlanBoardTool=tool=>/^(gtmworks_)?plan_/.test(tool);

const manifest=readFileSync(new URL('gtmworks-plugin/plugin.yaml',import.meta.url),'utf8');
/** @type {readonly string[]} */
export const planBoardTools=Object.freeze(providedTools(manifest).filter(isPlanBoardTool));
