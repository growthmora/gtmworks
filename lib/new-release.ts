// What a page does when it is told that a newer build serves (app/page-open.tsx), before it loads itself: the Device app brings the
// build's files to the device and says that it is ready (#5796, device/release.ts). A page the server draws has nothing to bring.
let brings:((build:string)=>Promise<unknown>)|null=null;
export const bringsReleases=(bring:(build:string)=>Promise<unknown>)=>{ brings=bring; return ()=>{ if(brings===bring) brings=null; }; };
/** Resolves once the page may look for its quiet moment: a build that could not be brought is taken all the same, from the install. */
export const releaseComes=async(build:string):Promise<void>=>{ await brings?.(build).catch(()=>undefined); };
