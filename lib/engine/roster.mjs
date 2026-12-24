import { manage } from './wire.mjs';

// What gtmworks's plugin tells of many profiles in one answer (#4510, gtmworks-plugin/roster.py), where the Engine's own
// routes answer for one, or for every profile it has.
const most=100;
const profileName=/^[a-z0-9][a-z0-9_-]{0,63}$/;
/**
 * `what` of each profile named, by profile; one the Engine does not have, or could not read, is not in it. Null when the
 * plugin does not answer (one from before it): the Engine is then asked as before.
 * @param {any} connection @param {'abouts'|'projects'} what @param {string[]} profiles @returns {Promise<Record<string,any>|null>}
 */
export async function toldOf(connection,what,profiles) {
 const names=[...new Set(profiles)].filter(name=>profileName.test(name));
 const told={};
 for(let at=0;at<names.length;at+=most) {
  const {response,result}=await manage(connection,`/api/plugins/gtmworks/${what}?${new URLSearchParams(names.slice(at,at+most).map(name=>['profile',name]))}`);
  const page=response.ok?/** @type {any} */(result)?.[what]:null;
  if(!page||typeof page!=='object') return null;
  Object.assign(told,page);
 }
 return told;
}
