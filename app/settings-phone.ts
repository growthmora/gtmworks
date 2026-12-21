// Per-tab memory of a phone section opened from Settings' list, so Back steps to the list the way the browser's Back
// does rather than adding a second list entry (#3950).
const key='gw-settings-from-list';
export function markFromList(address:string) { try { sessionStorage.setItem(key,address); } catch { /* storage off: the address still moves to the list */ } }
export function tookFromList(address:string) {
 try {
  if(sessionStorage.getItem(key)!==address) return false;
  sessionStorage.removeItem(key);
  return true;
 } catch { return false; }
}
export function clearFromList() { try { sessionStorage.removeItem(key); } catch { /* storage off: nothing stored */ } }
