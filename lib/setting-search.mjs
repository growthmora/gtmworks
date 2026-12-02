// Whether an Engine setting holds the words searched for, in its key or its description, letter case aside (#1211). An
// empty search keeps every setting. Its own module, with no import, so the Advanced settings tab's browser code takes it
// without the Engine driver beside it (lib/agent-advanced-settings.mjs reads on the server).
/** @param {{key:string,description:string}} setting @param {string} query */
export function matchesSetting(setting,query) {
 const wanted=String(query??'').trim().toLowerCase();
 if(!wanted) return true;
 return setting.key.toLowerCase().includes(wanted)||setting.description.toLowerCase().includes(wanted);
}
