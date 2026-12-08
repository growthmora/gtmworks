// The one order an Agent's Library shows (#1609): newest first, a folder by the newest file it holds, and an entry
// with no time last, A to Z.
export function libraryOrder<T extends {name:string,isFolder:boolean,time?:string|null,latest?:string|null}>(entries:T[]):T[];
