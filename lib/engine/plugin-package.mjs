// gtmworks's plugin as the Engine loads it (#3206): the one contract that turns the plugin's source folder
// (lib/engine/gtmworks-plugin/) into its package, with no dependency but Node's own modules, so the app, the installer
// (which runs it in its node image, never on the host) and the tests read and write the same bytes.
//
// The revision is a digest of every file of the plugin but plugin.yaml (__pycache__ left out). The source's plugin.yaml
// states none: two pull requests that each change one plugin file would otherwise both write a new value into that one
// line, and every merge of them conflicted on it alone (#3175). The package is the source's files with plugin.yaml's
// description ending in `Revision <12 hex>.`, computed here from the files beside it: the Engine reports that
// description beside the plugin's toolset to a profile's Runs (GET /v1/toolsets), so the revision there is the one the
// running Engine loaded (lib/engine/plugin.mjs readOfferedPlugin), not only the one on a disk.
// lib/engine/plugin-package-write.mjs is its command line, kept apart: the browser suite's loader compiles the modules
// the app imports to CommonJS, which has no import.meta.
import { createHash } from 'node:crypto';
import { chmod, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

const manifest='plugin.yaml';
const descriptionLine=/^description: "(.*)"$/m;
// The revision as the end of the description states it.
const stated=/ Revision ([0-9a-f]{12})\.$/;

/** The plugin's files in a folder, by their path inside it, in one fixed order.
 * @param {string} folder @returns {Promise<{path:string,data:Buffer}[]>} */
export async function pluginFiles(folder) {
 const names=/** @type {string[]} */(await readdir(folder,{recursive:true}));
 const files=[];
 for(const name of names.map(one=>one.split('\\').join('/')).sort()) {
  if(name.split('/').includes('__pycache__')) continue;
  const data=await readFile(join(folder,name)).catch(failure=>failure?.code==='EISDIR'?null:Promise.reject(failure));
  if(data) files.push({path:name,data});
 }
 return files;
}

/** The plugin's revision: a digest of every file but plugin.yaml, which states it in the package.
 * @param {{path:string,data:Buffer}[]} files */
export function pluginRevision(files) {
 const hash=createHash('sha256');
 for(const file of files.filter(one=>one.path!==manifest)) hash.update(file.path).update('\0').update(file.data).update('\0');
 return hash.digest('hex').slice(0,12);
}

/** plugin.yaml as the package holds it: its description ending in `Revision <revision>.`, once. A manifest that already
 * states one (a release before #3206 kept it in the source) has it replaced, never a second one added.
 * @param {string} text @param {string} revision */
export function stampedManifest(text,revision) {
 const found=descriptionLine.exec(text);
 if(!found) throw new Error(`${manifest} has no one-line quoted description to state the revision in`);
 return text.replace(descriptionLine,()=>`description: "${found[1].replace(stated,'')} Revision ${revision}."`);
}

/** The revision a manifest states, or '' when it states none. @param {string} text */
export function statedRevision(text) {
 return stated.exec(descriptionLine.exec(text)?.[1]??'')?.[1]??'';
}

/** The package's files: the source's, plugin.yaml stated with the revision of the others.
 * @param {{path:string,data:Buffer}[]} files */
export function packagedFiles(files) {
 const revision=pluginRevision(files);
 return {revision,files:files.map(file=>file.path===manifest?{...file,data:Buffer.from(stampedManifest(file.data.toString('utf8'),revision))}:file)};
}

/** Writes the package of the source folder into the package folder and returns its revision. The folder itself is kept
 * and its files are written in place, then what the source no longer has goes: a running Engine bind-mounts that folder,
 * and a folder made anew would leave its mount on the old one. Every file is readable by the Engine's own user.
 * @param {string} source @param {string} target */
export async function writePackage(source,target) {
 if(resolve(source)===resolve(target)) throw new Error('the package is written beside its source, never over it');
 const {revision,files}=packagedFiles(await pluginFiles(source));
 if(!files.some(file=>file.path===manifest)) throw new Error(`${source} holds no ${manifest}`);
 await mkdir(target,{recursive:true});
 await chmod(target,0o755);
 const kept=new Set(files.map(file=>file.path));
 for(const file of files) {
  const at=join(target,file.path);
  await mkdir(dirname(at),{recursive:true});
  for(let folder=dirname(file.path);folder!=='.';folder=dirname(folder)) await chmod(join(target,folder),0o755);
  await writeFile(at,file.data);
  await chmod(at,0o644);
 }
 const held=/** @type {string[]} */(await readdir(target,{recursive:true})).map(one=>one.split('\\').join('/'));
 // Deepest first, so a folder emptied of what went is removed after its files.
 for(const name of held.sort((a,b)=>b.length-a.length)) {
  if(kept.has(name)||[...kept].some(path=>path.startsWith(`${name}/`))) continue;
  await rm(join(target,name),{recursive:true,force:true});
 }
 return revision;
}
