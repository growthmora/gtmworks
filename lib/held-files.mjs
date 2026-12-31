import { ownReplyFile } from './reply-files.mjs';
import { sharedSpace } from './shared-skills.mjs';

// Whether a file an Agent named by its name alone, or by a path from the folder it works in, is really there (#4445, #5772):
// its folder's own listing says so. One reader for a private Conversation, a Team chat (lib/reply-message-files.ts) and a
// Card (lib/company-card.mjs); nothing here is kept.

/** @typedef {{state:string,entries:{name:string,isFolder:boolean}[]|null}} Listed */
/** @typedef {{list(folder:string,root:import('./engine/files.mjs').LibraryRoot,space?:string):Promise<Listed>}} FolderFiles */
/** @typedef {Map<string,Promise<Listed>>} Listings */

/** An Agent's folder listing asked once for each folder, the Company's shared one once for every Agent that shares `listings`.
 * @param {{profile:string,files:FolderFiles}} engine @param {Listings} [listings] @returns {FolderFiles['list']} */
export const listOnce=(engine,listings=new Map())=>(folder,root,space)=>{
 const place=`${root}:${space??engine.profile}:${folder}`;
 const listing=listings.get(place)??engine.files.list(folder,root,space); listings.set(place,listing);
 return listing;
};
// How long a page waits for a folder's listing: past it the words stay as written, and the next read asks again.
const listingWait=2000;
/** Of the full paths asked about (`beside`), those their folder holds now, by one listing for each folder. A
 * listing that fails or takes too long holds none, so the words stay as written; no path, no listing.
 * @param {readonly string[]} beside @param {FolderFiles} files
 * @param {{profile:string,company:string,refuses?:(path:string)=>boolean}} reader @returns {Promise<ReadonlySet<string>>} */
export async function heldFiles(beside,files,{profile,company,refuses}) {
 const folders=/** @type {Map<string,{at:NonNullable<ReturnType<typeof ownReplyFile>>,named:{path:string,name:string}[]}>} */(new Map());
 for(const path of new Set(beside)) {
  const at=refuses?.(path)?null:ownReplyFile(path,profile);
  if(!at||at.space&&at.space!==sharedSpace(company)) continue;
  const folder=path.slice(0,path.lastIndexOf('/'));
  const group=folders.get(folder)??{at,named:[]}; group.named.push({path,name:at.name}); folders.set(folder,group);
 }
 const held=/** @type {Set<string>} */(new Set());
 await Promise.all([...folders.values()].map(async({at,named})=>{
  let timer=/** @type {ReturnType<typeof setTimeout>|undefined} */(undefined);
  const late=/** @type {Promise<null>} */(new Promise(resolve=>{ timer=setTimeout(()=>resolve(null),listingWait); }));
  const listed=await Promise.race([files.list(at.folder,at.root,at.space).catch(()=>null),late]);
  clearTimeout(timer);
  if(listed?.state!=='found'||!listed.entries) return;
  const names=new Set(listed.entries.filter(entry=>!entry.isFolder).map(entry=>entry.name));
  for(const {path,name} of named) if(names.has(name)) held.add(path);
 }));
 return held;
}
