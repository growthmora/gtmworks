// Settings › Tools' keys grouped by what the Agents can do (#2518): web search, a browser, images and video, voice and
// memory. The keys and the tools each one is used by are the Engine's own list (lib/engine/tool-keys.mjs); which of those
// tools belongs to which group is this screen's logic only, so a key the Engine adds lands under the group of the tools
// it names, and one whose tools match none (or that names none) under Other. Nothing here names a key.
// The tool names are the pinned release's (hermes_cli/config_defaults.py, the `tools` of each tool's key).

/** @typedef {'web'|'browser'|'media'|'voice'|'memory'|'other'} ToolKeyGroup */
/** @type {ToolKeyGroup[]} */
export const toolKeyGroups=['web','browser','media','voice','memory','other'];

// The memory providers' own tools: unlike the others they share no prefix, each named after its provider.
const memoryTools=new Set(['honcho_context','hindsight_recall','supermemory_search','mem0_search','retaindb_search','brv_query','viking_search']);
/** @type {[ToolKeyGroup,(tool:string)=>boolean][]} */
const rules=[
 ['web',tool=>/^web_/.test(tool)],
 ['browser',tool=>/^browser_/.test(tool)],
 ['media',tool=>/^(image|video)_/.test(tool)],
 ['voice',tool=>/(^|_)tts$|^tts_|transcription/.test(tool)],
 ['memory',tool=>memoryTools.has(tool)],
];

/** @param {string[]} tools @returns {ToolKeyGroup} */
export function toolKeyGroup(tools) {
 for(const [group,matches] of rules) if(tools.some(matches)) return group;
 return 'other';
}

// The Engine's keys, in its order within each group, under the groups in toolKeyGroups' order; a group with no key is
// left out. `set` is how many of the group's keys the Company holds.
/** @template {{tools:string[],set:boolean}} K @param {K[]} keys @returns {{group:ToolKeyGroup,keys:K[],set:number}[]} */
export function groupToolKeys(keys) {
 /** @type {Map<ToolKeyGroup,K[]>} */
 const by=new Map(toolKeyGroups.map(group=>[group,[]]));
 for(const key of keys) by.get(toolKeyGroup(key.tools))?.push(key);
 return toolKeyGroups.flatMap(group=>{ const held=by.get(group)??[]; return held.length?[{group,keys:held,set:held.filter(one=>one.set).length}]:[]; });
}
