'use server';
import { withActionLog } from '@/lib/diagnostics.mjs';
import { supabase } from '@/lib/supabase';
import { actionAllowed } from '@/lib/route-permissions.mjs';
import { makeBusinessLine as make, editBusinessLine as edit } from '@/lib/business-lines.mjs';

// A Business line made by the signed-in Administrator (#1157, spec #1050), as the Company's shared Skills in its Engine
// (lib/business-lines.mjs). check_business_line checks the Role again, trims the name and description and refuses one
// that is empty, too long or looks like a secret; each line made is logged. Returns a message key, and the slug the line's
// Cards carry once it is made.
export const makeBusinessLine=withActionLog('makeBusinessLine',async function makeBusinessLine(company:string,name:string,description:string):Promise<{outcome:string,slug?:string}> {
 const db=await supabase();
 if(!await actionAllowed(db,'makeBusinessLine',company)) return {outcome:'businessLineNotAllowed'};
 return make(db,{company,name,description});
});

// A line's name and description edited by the signed-in Administrator (#1159): the same checks as a line made; the slug
// stays, so no Card moves, and the line's own Skill keeps the detail written in it. Each edit is logged.
export const editBusinessLine=withActionLog('editBusinessLine',async function editBusinessLine(company:string,slug:string,name:string,description:string):Promise<{outcome:string,slug?:string}> {
 const db=await supabase();
 if(!await actionAllowed(db,'editBusinessLine',company)) return {outcome:'businessLineNotAllowed'};
 return edit(db,{company,slug,name,description});
});
