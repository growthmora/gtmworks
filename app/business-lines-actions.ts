'use server';
import { withActionLog } from '@/lib/diagnostics.mjs';
import { supabase } from '@/lib/supabase';
import { actionAllowed } from '@/lib/route-permissions.mjs';
import { makeBusinessLine as make, editBusinessLine as edit, countBusinessLineCards as count, removeBusinessLine as remove, type BusinessLine } from '@/lib/business-lines.mjs';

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
// stays, so no Card moves, and the line's own Skill keeps the detail written in it. Each edit is logged. The edit says the
// name and description its form opened: a line another Administrator changed since is refused, with the line as it is
// now (#1437), and the line's instance it opened, so a line made again at the slug meanwhile is gone to it (#3482).
export const editBusinessLine=withActionLog('editBusinessLine',async function editBusinessLine(company:string,slug:string,opened:{instance?:string,name:string,description:string},name:string,description:string):Promise<{outcome:string,slug?:string,line?:BusinessLine}> {
 const db=await supabase();
 if(!await actionAllowed(db,'editBusinessLine',company)) return {outcome:'businessLineNotAllowed'};
 return edit(db,{company,slug,opened,name,description});
});

// How many Cards carry a line, open and archived, told to the signed-in Administrator before they confirm its removal
// (#1160). check_business_line_removal checks the Role again.
export const countBusinessLineCards=withActionLog('countBusinessLineCards',async function countBusinessLineCards(company:string,slug:string):Promise<{outcome:string,open?:number,archived?:number}> {
 const db=await supabase();
 if(!await actionAllowed(db,'countBusinessLineCards',company)) return {outcome:'businessLineNotAllowed'};
 return count(db,{company,slug});
});

// A line removed by the signed-in Administrator (#1160): refused while an open Card carries it, with how many do; else
// its own Skill and its place in business-lines leave the Company's shared space, and the removal is logged. Archived
// Cards keep the slug and show it as a name that is not a line. The removal names the instance its confirmation opened,
// so a line made again at the slug meanwhile is not removed (#3482).
export const removeBusinessLine=withActionLog('removeBusinessLine',async function removeBusinessLine(company:string,slug:string,instance?:string):Promise<{outcome:string,slug?:string,open?:number,archived?:number}> {
 const db=await supabase();
 if(!await actionAllowed(db,'removeBusinessLine',company)) return {outcome:'businessLineNotAllowed'};
 return remove(db,{company,slug,instance});
});
