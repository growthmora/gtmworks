// An Agent's thinking level (#179), as the Engine's own source states it: `hermes_constants.py` 1073 accepts
// `minimal`…`ultra` and treats `none` (also `false`/`disabled`) as thinking off, so the eight choices are `none` plus
// those seven. A profile with no value reads as `medium` (#179). The four the reference words keep its words and the line
// under the control (design-reference/app.js 198-203); the other four show the level's name and no line. Labels are
// message keys in both catalogues, never the raw config value.
export const effortLevels=Object.freeze(['none','minimal','low','medium','high','xhigh','max','ultra']);
/** The level an absent value reads as (the page's own reading, #179). */
export const effortDefault='medium';
/** The Company's default level for a new Agent (#3986): the three levels Settings › Providers offers. */
export const companyEfforts=Object.freeze(['low','medium','high']);
/** A Company's default level, the reference's Medium when it is not one of the three choices. @param {unknown} value */
export const companyEffortOf=value=>typeof value==='string'&&companyEfforts.includes(value)?value:effortDefault;
const labels={none:'settingsEffortNone',minimal:'settingsEffortMinimal',low:'settingsEffortLow',medium:'settingsEffortMedium',
 high:'settingsEffortHigh',xhigh:'settingsEffortXhigh',max:'settingsEffortMax',ultra:'settingsEffortUltra'};
const hints={low:'settingsEffortLowHint',medium:'settingsEffortMediumHint',high:'settingsEffortHighHint',max:'settingsEffortMaxHint'};
/** @param {unknown} level */
export const effortLabelKey=level=>typeof level==='string'&&Object.hasOwn(labels,level)?labels[level]:'settingsEffortUnknown';
/** The line under the control: only the four the reference words have one. @param {unknown} level */
export const effortHintKey=level=>typeof level==='string'&&Object.hasOwn(hints,level)?hints[level]:null;
/** The value as one of the Engine's own levels, or null when it is none of them. @param {unknown} value */
export const knownEffort=value=>typeof value==='string'&&effortLevels.includes(value)?value:null;
/** The thinking levels a model takes (#5604), from what the Engine's model list says of it (hermes_cli/inventory.py
 * _apply_capabilities, v1.1.0): none for a model without reasoning, the ones it declares, or every one the Engine knows, without
 * `none` where its thinking cannot be turned off. @param {any} capabilities @returns {string[]} */
export function levelsOf(capabilities) {
 if(capabilities?.reasoning===false) return [];
 const declared=Array.isArray(capabilities?.reasoning_efforts)?effortLevels.filter(level=>capabilities.reasoning_efforts.includes(level)):[];
 if(declared.length) return declared;
 return effortLevels.filter(level=>level!=='none'||capabilities?.can_disable_reasoning!==false);
}
/** The level to keep as a Conversation moves to a model that takes `levels` (#5604): the same one, else the nearest it takes, the
 * lower of two as near; null for a model without reasoning. @param {string} level @param {readonly string[]} levels */
export function nearestLevel(level,levels) {
 if(!levels.length||levels.includes(level)) return levels.length?level:null;
 const at=effortLevels.indexOf(level); const far=(/** @type {string} */ one)=>Math.abs(effortLevels.indexOf(one)-at);
 // Thinking is turned off by a person alone, never as the nearest level.
 const thinking=levels.filter(one=>one!=='none');
 return [...thinking.length?thinking:levels].sort((a,b)=>far(a)-far(b)||effortLevels.indexOf(a)-effortLevels.indexOf(b))[0];
}
