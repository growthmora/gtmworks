// One Mixture of Agents preset as one line (#3707, the Models slice): `p/m + p/m → p/m`, from one to `mostAdvisers`
// advisers, none twice, then the model that combines their answers. Read by the Settings card and by lib/moa-preset.mjs,
// so it holds nothing of the server's.
const pair=/^([a-z0-9][a-z0-9._-]{0,63})\/([^\s/][^\s]{0,199})$/;
export const mostAdvisers=6;
/** @typedef {{provider:string,model:string}} Slot */
/** @param {string} text @returns {Slot|null} */
const slotOf=text=>{ const found=pair.exec(text); return found?{provider:found[1],model:found[2]}:null; };
/** A line as its advisers and combiner, or null when it is not one. @param {unknown} value
 * @returns {{advisers:Slot[],aggregator:Slot}|null} */
export function moaPreset(value) {
 if(typeof value!=='string'||value.length>2000) return null;
 const parts=value.split(' → ');
 if(parts.length!==2) return null;
 const named=parts[0].split(' + ');
 const advisers=named.map(slotOf); const aggregator=slotOf(parts[1]);
 if(!aggregator||!named.length||named.length>mostAdvisers||new Set(named).size!==named.length||!advisers.every(Boolean)) return null;
 return {advisers:/** @type {Slot[]} */(advisers),aggregator};
}
/** @param {{advisers:Slot[],aggregator:Slot}} preset */
export const moaText=preset=>`${preset.advisers.map(one=>`${one.provider}/${one.model}`).join(' + ')} → ${preset.aggregator.provider}/${preset.aggregator.model}`;
