// How the Engine names a Routine, and the print of what it runs (#5427, ADR 0100): one shape for the plugin's answer, a tool's call and the page's press.
/** @param {unknown} value @returns {value is string} */
export const isRoutineId=value=>typeof value==='string'&&/^[0-9a-f]{6,64}$/.test(value);
/** @param {unknown} value @returns {value is string} */
export const isPrint=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
