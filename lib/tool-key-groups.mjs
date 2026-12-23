// Settings › Tools' keys grouped by what the Agents can do (#2518): web search, a browser, images and video, voice and
// memory. The keys and the tools each one is used by are the Engine's own list (lib/engine/tool-keys.mjs); which of those
// tools belongs to which group is this screen's logic only, so a key the Engine adds lands under the group of the tools
// it names, and one whose tools match none (or that names none) under Other. Nothing here names a key: a row's name, its
// maker's, is read out of the Engine's own sentence for it (#4465).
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
function toolKeyGroup(tools) {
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

// Who a key is from (#4465), as its row's name: the Engine's sentence for a key opens with its maker ("Exa API key for …",
// "Brave Search API subscription token …", "Picovoice AccessKey …"), so the name is what stands before the word that says it
// is a key. A sentence of another shape gives none, and the row is named from the variable's own words, never the variable.
const makerWords=/^(?!(?:an?|the|your|for|optional|api)\b)(.{1,40}?)\s+(?:API|AccessKey|access key|subscription|key|token)\b/i;
/** @param {string} name */
const wordsOf=name=>(name.replace(/_(?:API_KEY|ACCESS_KEY|KEY|TOKEN)$/,'')||name).split('_').filter(Boolean).map(word=>word[0].toUpperCase()+word.slice(1).toLowerCase()).join(' ');
/** @param {{name:string,description:string}} key */
const makerOf=key=>makerWords.exec(key.description.trim())?.[1]??wordsOf(key.name);

// Each key's row name, by its variable: its maker's, and where two keys share a maker the variable's own words, so no two
// rows read the same.
/** @param {{name:string,description:string}[]} keys @returns {Record<string,string>} */
export function toolKeyNames(keys) {
 const makers=keys.map(makerOf);
 return Object.fromEntries(keys.map((key,at)=>[key.name,makers.filter(maker=>maker===makers[at]).length>1?wordsOf(key.name):makers[at]]));
}
