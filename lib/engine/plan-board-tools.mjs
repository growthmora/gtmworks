import { readFileSync } from 'node:fs';

// The Plan board tools every Agent's profile is offered, read from the plugin's own manifest (plugin.yaml, its
// `provides_tools` list): a mention's (#1384, lib/engine/gtmworks-plugin/plan.py, gtmworks_plan_*) and a board
// member's (#3421, board.py, plan_*). The install checks (scripts/check-install-*.mjs) and the plugin's tests read the
// list here, so a tool added to the plugin's manifest is in every check with no second edit (#3539); a tool plan.py or
// board.py registers that the manifest leaves out fails tests/plugin-plan-tools.test.mjs.

/** The names a plugin.yaml's `provides_tools` block lists, in order. The block is read in the one shape plugin.yaml
 * writes it, a `  - name` line per tool; any other line inside it is refused, so a list never reads shorter than written.
 * @param {string} manifest @returns {string[]} */
const providedTools=manifest=>{
 const lines=manifest.split('\n');
 const start=lines.findIndex(line=>/^provides_tools:\s*$/.test(line));
 if(start<0) throw new Error('plugin.yaml names no provides_tools');
 const tools=[];
 for(const line of lines.slice(start+1)) {
  if(!line.trim()) continue;
  if(!/^\s/.test(line)) break;
  const item=/^\s+-\s+([A-Za-z0-9_]+)\s*$/.exec(line);
  if(!item) throw new Error(`plugin.yaml's provides_tools holds a line that is not a plain tool name: ${line}`);
  tools.push(item[1]);
 }
 return tools;
};

/** Whether a tool is one of the Plan board's: a mention's `gtmworks_plan_*` or a board member's `plan_*`.
 * @param {string} tool */
const isPlanBoardTool=tool=>/^(gtmworks_)?plan_/.test(tool);

// Read from the checkout's root, as the install checks and tests/fake-hermes.mjs read the plugin's files: Playwright loads
// the fake as CommonJS, where import.meta is not there.
const manifest=readFileSync('lib/engine/gtmworks-plugin/plugin.yaml','utf8');
/** @type {readonly string[]} */
export const planBoardTools=Object.freeze(providedTools(manifest).filter(isPlanBoardTool));

// The reader of a ZIP a person attached to their message (#3534, zips.py): a tool every Agent's profile is offered beside
// the Plan board's, none of the main Agent's own.
const zipReader='gtmworks_read_zip';
// The Studio's (lab, studio.py): any Agent writes the Company's posts.
/** @type {readonly string[]} */
export const studioTools=Object.freeze(providedTools(manifest).filter(tool=>tool.startsWith('studio_')));
/** The plugin's tools every Agent's profile is offered: the Plan board's, the Studio's and the ZIP reader, in the manifest's order. The
 * install checks and tests/fake-hermes.mjs read it to say another Agent is offered none of the main Agent's own.
 * @type {readonly string[]} */
export const everyAgentTools=Object.freeze(providedTools(manifest).filter(tool=>isPlanBoardTool(tool)||tool.startsWith('studio_')||tool===zipReader));
