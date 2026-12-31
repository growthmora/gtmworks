import type { supabase } from './supabase';

/** The tabs a person has open in a Company as the install keeps them (#5795, public.open_tabs): addresses in their order, and the
 * revision of that list, null while none were ever kept. */
export type InstallTabs={revision:string|null,tabs:string[]};
type Db=Awaited<ReturnType<typeof supabase>>;

/** The signed-in person's; undefined when they could not be read. */
export const openTabsKept=(db:Db,company:string):Promise<InstallTabs|undefined>=>Promise.resolve(db.rpc('open_tabs_kept',{c:company}))
 .then(({data,error})=>error||!data?undefined:data as InstallTabs,()=>undefined);
