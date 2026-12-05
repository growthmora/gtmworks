'use server';
import { revalidatePath } from 'next/cache';
import { withActionLog } from '@/lib/diagnostics.mjs';
import { supabase } from '@/lib/supabase';
import { actionAllowed } from '@/lib/route-permissions.mjs';
import { catalogueAddon } from '@/lib/addons.mjs';

// The Add-ons page's acts (#1367, spec #1365, ADR 0045 item 3), each as the signed-in Administrator: the database checks
// the Role again and keeps to gtmworks's official catalogue (lib/addons.mjs). Nothing here reaches Docker: an install or
// an update the server must carry out is a request the updater on the host takes (ADR 0020). Each answers the page's
// rows as the database reads them after it, or a message key.
export type AddonRow = { addon: string, on: boolean, removed: boolean, version: string|null, state: 'idle'|'requested'|'working'|'done'|'current'|'failed', changedAt: string|null };
type Answer = { rows?: AddonRow[], outcome?: string, deleted?: number };
const known=(addon:string)=>!!catalogueAddon(addon);
const refusals=new Set(['addonNotAllowed','addonUnknown','addonNotOn','addonNotInstalled','addonStillOn','addonDataNotConfirmed']);

async function rowsOf(db:Awaited<ReturnType<typeof supabase>>,company:string):Promise<AddonRow[]|undefined> {
 const {data,error}=await db.rpc('company_addons',{c:company});
 return error||!Array.isArray(data)?undefined:data as AddonRow[];
}
// After a change the Company's navigation and its Plan board page follow it.
async function answered(db:Awaited<ReturnType<typeof supabase>>,company:string,error:{message?:string}|null,extra:Answer={}):Promise<Answer> {
 if(error) return {outcome:refusals.has(error.message??'')?error.message:'addonActionFailed'};
 revalidatePath('/c/[slug]','layout');
 return {...extra,rows:await rowsOf(db,company)};
}

export const readAddons=withActionLog('readAddons',async function readAddons(company:string):Promise<Answer> {
 const db=await supabase();
 if(!await actionAllowed(db,'readAddons',company)) return {outcome:'addonNotAllowed'};
 const rows=await rowsOf(db,company);
 return rows?{rows}:{outcome:'addonActionFailed'};
});

export const installAddon=withActionLog('installAddon',async function installAddon(company:string,addon:string):Promise<Answer> {
 const db=await supabase();
 if(!await actionAllowed(db,'installAddon',company)) return {outcome:'addonNotAllowed'};
 if(!known(addon)) return {outcome:'addonUnknown'};
 const {error}=await db.rpc('install_addon',{c:company,a:addon});
 return answered(db,company,error);
});

export const updateAddon=withActionLog('updateAddon',async function updateAddon(company:string,addon:string):Promise<Answer> {
 const db=await supabase();
 if(!await actionAllowed(db,'updateAddon',company)) return {outcome:'addonNotAllowed'};
 if(!known(addon)) return {outcome:'addonUnknown'};
 const {error}=await db.rpc('update_addon',{c:company,a:addon});
 return answered(db,company,error);
});

export const removeAddon=withActionLog('removeAddon',async function removeAddon(company:string,addon:string):Promise<Answer> {
 const db=await supabase();
 if(!await actionAllowed(db,'removeAddon',company)) return {outcome:'addonNotAllowed'};
 if(!known(addon)) return {outcome:'addonUnknown'};
 const {error}=await db.rpc('remove_addon',{c:company,a:addon});
 return answered(db,company,error);
});

// The Company's data of a removed Add-on, deleted for good once the Company's name is typed again; written in the
// Activity log by the database.
export const deleteAddonData=withActionLog('deleteAddonData',async function deleteAddonData(company:string,addon:string,typed:string):Promise<Answer> {
 const db=await supabase();
 if(!await actionAllowed(db,'deleteAddonData',company)) return {outcome:'addonNotAllowed'};
 if(!known(addon)) return {outcome:'addonUnknown'};
 const {data,error}=await db.rpc('delete_addon_data',{c:company,a:addon,typed});
 return answered(db,company,error,{deleted:typeof data==='number'?data:0});
});
