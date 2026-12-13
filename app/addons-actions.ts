'use server';
import { withActionLog } from '@/lib/diagnostics.mjs';
import { supabase } from '@/lib/supabase';
import { actionAllowed } from '@/lib/route-permissions.mjs';
import { catalogueAddon, type AddonRow } from '@/lib/addons.mjs';

// The Add-ons page's acts (#1367, spec #1365, ADR 0045 item 3), each as the signed-in Administrator: the database checks
// the Role again and keeps to gtmworks's official catalogue (lib/addons.mjs). Nothing here reaches Docker: an install or
// an update the server must carry out is a request the updater on the host takes (ADR 0058). Each answers the page's
// rows as the database reads them after it, or a message key.
// `done` says the change was made, though its rows may not have been read again after it.
type Answer = { rows?: AddonRow[], outcome?: string, done?: boolean };
const known=(addon:string)=>!!catalogueAddon(addon);
const refusals=new Set(['addonNotAllowed','addonUnknown','addonNotOn','addonNotInstalled','addonStillOn','addonDataNotConfirmed']);

async function rowsOf(db:Awaited<ReturnType<typeof supabase>>,company:string):Promise<AddonRow[]|undefined> {
 const {data,error}=await db.rpc('company_addons',{c:company});
 return error||!Array.isArray(data)?undefined:data as AddonRow[];
}
// After a change the Company's navigation and its Plan board page follow it: the page draws itself again
// (app/settings-redraw.ts) and the sidebar's entries follow the rows answered (app/sidebar-addons.tsx, #3141). A
// revalidation here would reload the whole page at Settings' own address (#3035).
async function answered(db:Awaited<ReturnType<typeof supabase>>,company:string,error:{message?:string}|null):Promise<Answer> {
 if(error) return {outcome:refusals.has(error.message??'')?error.message:'addonActionFailed'};
 const rows=await rowsOf(db,company);
 return rows?{rows,done:true}:{outcome:'addonDoneUnread',done:true};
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

// The Company's data of a removed Add-on, deleted for good once the Company's name is typed again: the database records
// it for the Add-on, which deletes it itself within a few seconds, and writes it in the Activity log.
export const deleteAddonData=withActionLog('deleteAddonData',async function deleteAddonData(company:string,addon:string,typed:string):Promise<Answer> {
 const db=await supabase();
 if(!await actionAllowed(db,'deleteAddonData',company)) return {outcome:'addonNotAllowed'};
 if(!known(addon)) return {outcome:'addonUnknown'};
 const {error}=await db.rpc('delete_addon_data',{c:company,a:addon,typed});
 return answered(db,company,error);
});
