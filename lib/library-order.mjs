// The one order an Agent's Library shows (#1609): newest first, at the root and inside every folder, folders and files
// together. A file sorts by its own time and a folder by the newest file it holds (`latest`, lib/agent-files.mjs). An
// entry with neither goes last, and the name breaks a tie, A to Z. ISO times compare as strings, so the same list always
// reads in one order. It imports only the order of names, so the Library's screen (a client component) and its service both load it.
import { compareNames } from './arabic-search.mjs';
/** @param {{name:string,isFolder:boolean,time?:string|null,latest?:string|null}[]} entries */
export function libraryOrder(entries) {
 const when=/** @param {{isFolder:boolean,time?:string|null,latest?:string|null}} entry */ entry=>/** @type {string} */((entry.isFolder?entry.latest:entry.time)??'');
 return [...entries].sort((one,other)=>when(other).localeCompare(when(one))||compareNames(one.name,other.name));
}
