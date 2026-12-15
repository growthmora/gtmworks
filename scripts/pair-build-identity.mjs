// What a build of the app is, read from its own `.next` folder (#3502, the isolated pair handoff proof): its identity
// (Next's deploymentId, a fresh one per build, lib/build-identity.mjs, #3525), its build id, its
// Server Actions' ids, the scripts and stylesheets under /_next/static, and a hash of the Server Actions' encryption key
// (never the key itself). Two builds compare by these alone: the proof does not assume that a build of the same source
// gives the same ids, it reads them.
//   node scripts/pair-build-identity.mjs <.next folder>             prints one build's identity as JSON
//   node scripts/pair-build-identity.mjs <.next folder> <.next folder>   prints what the two share and what differs
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Every file under a folder, relative to it. @param {string} root @returns {string[]} */
function filesUnder(root) {
 const out=[];
 const walk=(/** @type {string} */ dir)=>{
  let names=[];
  try { names=readdirSync(dir); } catch { return; }
  for(const name of names) {
   const path=join(dir,name);
   if(statSync(path).isDirectory()) walk(path); else out.push(relative(root,path));
  }
 };
 walk(root);
 return out.sort();
}

/** A build's identity from what its `.next` folder holds, wherever it is read: the local CLI reads a folder, the proof
 * reads a running container's. @param {string} buildId the folder's BUILD_ID @param {string} manifestText its
 * server/server-reference-manifest.json @param {string[]} staticFiles its files under static/, relative to it
 * @param {string} [serverFilesText] its required-server-files.json, whose config names the build's deploymentId */
export function identityFrom(buildId,manifestText,staticFiles,serverFilesText='{}') {
 const manifest=JSON.parse(manifestText);
 const actions=Object.keys(manifest.node??{}).concat(Object.keys(manifest.edge??{})).sort();
 const key=typeof manifest.encryptionKey==='string'?createHash('sha256').update(manifest.encryptionKey).digest('hex').slice(0,16):null;
 const statics=staticFiles.filter(file=>/\.(js|css)$/.test(file)).map(file=>`/_next/static/${file}`).sort();
 let identity=null;
 try { const id=JSON.parse(serverFilesText)?.config?.deploymentId; identity=typeof id==='string'&&id?id:null; } catch { identity=null; }
 return {identity,buildId:buildId.trim(),actions,actionKeyHash:key,statics};
}

/** @param {string} next the build's `.next` folder */
export function buildIdentity(next) {
 const serverFiles=(()=>{ try { return readFileSync(join(next,'required-server-files.json'),'utf8'); } catch { return '{}'; } })();
 return identityFrom(readFileSync(join(next,'BUILD_ID'),'utf8'),readFileSync(join(next,'server/server-reference-manifest.json'),'utf8'),filesUnder(join(next,'static')),serverFiles);
}

/** What two builds share and what differs. @param {ReturnType<typeof buildIdentity>} a @param {ReturnType<typeof buildIdentity>} b */
export function compareBuilds(a,b) {
 const share=(/** @type {string[]} */ x,/** @type {string[]} */ y)=>{ const other=new Set(y); return x.filter(item=>other.has(item)).length; };
 return {
  sameIdentity:Boolean(a.identity)&&a.identity===b.identity,
  sameBuildId:a.buildId===b.buildId,
  actions:{a:a.actions.length,b:b.actions.length,shared:share(a.actions,b.actions)},
  sameActionKey:a.actionKeyHash===b.actionKeyHash,
  statics:{a:a.statics.length,b:b.statics.length,shared:share(a.statics,b.statics),onlyA:a.statics.filter(file=>!b.statics.includes(file)).length},
 };
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
 const [first,second]=process.argv.slice(2);
 if(!first) { console.error('usage: node scripts/pair-build-identity.mjs <.next> [<.next>]'); process.exit(2); }
 const a=buildIdentity(first);
 console.log(JSON.stringify(second?compareBuilds(a,buildIdentity(second)):a));
}
