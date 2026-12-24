import { join } from 'node:path';
import { pluginFiles, pluginRevision } from './plugin-package.mjs';
import { engineRequest, onProfile } from './transport.mjs';
import { mainAgentToolset } from '../agent-toolsets.mjs';

// The app may be newer than the plugin a Company's Engine loaded (#4491, spec #4489): the pages update while Agents work,
// and each Company's Engine when its Agents have finished. What that Engine's plugin lacks is answered as `older`, a state
// of its own beside `refused` and `unreachable`, so a person is told in one line that it needs the newer version of their
// Agents, never that a read failed.
//
// Told from what the Engine answers, in one place for every call. For a route its plugin does not have, the pinned
// Engine's dashboard answers 404 `{"detail":"Not Found"}`, whatever the method, and its gateway 404 `404: Not Found`
// (measured on v0.23.0); the plugin's own 404s say what is missing in other words. The same answer from an Engine that
// loaded this release's own plugin, or none, is a fault and stays one, so the revision the Engine loaded is read then: it
// is a fingerprint, which says "another release's", never "older" by itself.

// Read from the app's own folder, where the image keeps lib/ whole (Dockerfile) and a checkout runs from.
const folder=join(process.cwd(),'lib','engine','gtmworks-plugin');
/** The plugin's files as this release ships them, by their path inside the plugin's folder.
 * @returns {Promise<{path:string,data:Buffer}[]>} */
export async function releasePlugin() {
 return pluginFiles(folder);
}

const dashboard='/api/plugins/gtmworks/', gateway='/gtmworks/';
/** The answers found to be an earlier plugin's, asked of by `isOlder`. @type {WeakSet<object>} */
const older=/** @type {any} */(globalThis)[Symbol.for('gtmworks.olderAnswers')]??=new WeakSet();
/** Whether this answer is an Engine's whose plugin, of an earlier release, lacks the route. @param {object} response */
export const isOlder=response=>older.has(response);

// The revision an Engine loaded, kept a short while: a plugin changes only with its Engine's start.
const keptFor=5000;
/** @type {Map<string,{at:number,read:Promise<{revision:string|null}|null>}>} */
const loaded=new Map();
/** Forgets what each Engine loaded (tests). */
export function forgetOlderPlugins() { loaded.clear(); }

/** The plugin an Engine loaded, as it states its revision to a profile's Runs (null for one that states none, or no
 * plugin). Null when the Engine did not answer. @param {any} connection @param {number} [kept] the oldest answer to take (ms) */
export function loadedPlugin(connection,kept=keptFor) {
 const key=connection.address;
 const known=loaded.get(key);
 if(known&&Date.now()-known.at<kept) return known.read;
 const read=readLoaded(connection);
 loaded.set(key,{at:Date.now(),read});
 read.then(found=>{ if(!found&&loaded.get(key)?.read===read) loaded.delete(key); });
 return read;
}
// Asked of the root profile, which the Engine's own key always opens: every profile of an Engine loads the one plugin.
/** @param {any} connection @returns {Promise<{revision:string|null}|null>} */
async function readLoaded(connection) {
 try {
  const response=await engineRequest(connection,{path:onProfile('default','/v1/toolsets')});
  const result=response.ok?await response.json():null;
  if(!Array.isArray(result?.data)) return null;
  const toolset=result.data.find((/** @type {any} */ one)=>one?.name===mainAgentToolset);
  return {revision:/ Revision ([0-9a-f]{12})\./.exec(typeof toolset?.description==='string'?toolset.description:'')?.[1]??null};
 } catch { return null; }
}

/** Whether the Engine runs the plugin of another release than this app's; false for one that offers none, states no
 * revision, or did not answer. @param {any} connection @param {number} [kept] */
export async function ranEarlier(connection,kept) {
 const found=await loadedPlugin(connection,kept);
 return !!found?.revision&&found.revision!==pluginRevision(await releasePlugin());
}

/** Marks an answer that says the running plugin lacks the route it was asked for, or does not know what it was sent. Asked for every answer to the plugin
 * (wire.mjs `manage`, and each driver that reads its own response).
 * @template {{status:number}} T @param {any} connection @param {string} path @param {T} response @param {any} result @returns {Promise<T>} */
export async function markOlder(connection,path,response,result) {
 // An earlier plugin's route that does not know what this app sends refuses it as malformed (a list of what is wrong, which the
 // plugin's own refusals never are): the app checked it first, so it is the plugin that is behind.
 const unknown=response.status===422&&path.startsWith(dashboard)&&Array.isArray(result?.detail);
 const lacking=unknown||response.status===404&&(path.startsWith(dashboard)?result?.detail==='Not Found':path.startsWith(gateway)&&result===null);
 // This release's own plugin has the route, so a kept answer that says it is loaded is read anew: the Engine changed since.
 if(lacking&&(await ranEarlier(connection)||await ranEarlier(connection,250))) older.add(response);
 return response;
}

/**
 * Whether the running plugin has a route, for a write that stores something before it asks the plugin: one the plugin does
 * not know is refused as `older` before anything is stored. An Engine on this release's plugin has every route, and is
 * asked nothing more; another's dashboard routes are in the Engine's own list of what it serves (`/openapi.json`), and a
 * gateway route answers 405 to a GET where it is and 404 where it is not. An Engine that does not answer is no older one:
 * the write goes on, and says so itself.
 * @param {any} connection @param {'GET'|'POST'|'PUT'|'DELETE'} method @param {string} path the plugin's own, as `/webhooks` or `/gtmworks/routine-looks/on`
 * @returns {Promise<boolean>}
 */
export async function pluginKnows(connection,method,path) {
 try {
  if(!await ranEarlier(connection)) return true;
  if(path.startsWith(gateway)) return (await engineRequest(connection,{path})).status!==404;
  const listed=await engineRequest(connection,{listener:'management',path:'/openapi.json'});
  const paths=listed.ok?/** @type {any} */(await listed.json()).paths:null;
  return !paths||!!paths[`${dashboard.slice(0,-1)}${path}`]?.[method.toLowerCase()];
 } catch { return true; }
}
