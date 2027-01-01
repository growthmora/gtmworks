import { readFileSync } from 'node:fs';

// The plugin's tools, read from its own manifest (plugin.yaml, its `provides_tools` list): the Plan board's, which are a
// mention's (#1384, lib/engine/gtmworks-plugin/plan.py, gtmworks_plan_*) and a board member's (#3421, board.py, and #5563, board_manage.py, plan_*),
// the others every Agent is offered, and the main Agent's own. The install checks (scripts/check-install-*.mjs) and the
// plugin's tests read the lists here, so a Plan board tool added to the manifest is in every check with no second edit
// (#3539); a tool the plugin registers that these lists leave out fails tests/plugin-plan-tools.test.mjs.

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

// The tools every Agent's profile is offered beside the Plan board's: the whiteboards' (#5051, whiteboards.py), the question left for a person (#5559, questions.py), the reader of a ZIP a person attached (#3534, zips.py),
// a voice note and a reaction (#4567, voice_note.py, reactions.py), the hearing of a recording (#4782, recordings.py), and the offers of a Skill (#4563, skill_box.py) and a plugin (#4564, plugin_box.py),
// the Company's saved sign-ins, Hermes's own tool under its own name (#5402, vault.py), its figures (#5940, figure_tool.py), and what Agents changed outside (#5939, outward.py). A tool is
// every Agent's only when it is named here, so one offered to them by mistake is refused; tests/plugin-plan-tools.test.mjs
// holds this list and the manifest to what the plugin registers, before the merge (#4728).
const besideTheBoards=['whiteboard_list','whiteboard_read','whiteboard_make','whiteboard_change','gtmworks_question','gtmworks_figures','gtmworks_read_zip','gtmworks_voice_note','gtmworks_listen','gtmworks_react','gtmworks_offer_skill','gtmworks_offer_plugin','browser_vault','gtmworks_outward_acts'];
/** @param {string} tool */
const isEveryAgentTool=tool=>isPlanBoardTool(tool)||besideTheBoards.includes(tool);
/** The plugin's tools every Agent's profile is offered, in the manifest's order. The install checks and
 * tests/fake-hermes.mjs read it to say another Agent is offered none of the main Agent's own.
 * @type {readonly string[]} */
export const everyAgentTools=Object.freeze(providedTools(manifest).filter(isEveryAgentTool));
/** The main Agent's own tools: the rest of the manifest, which no other Agent is offered.
 * @type {readonly string[]} */
export const mainAgentTools=Object.freeze(providedTools(manifest).filter(tool=>!isEveryAgentTool(tool)));
