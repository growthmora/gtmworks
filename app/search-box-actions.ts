'use server';
import { withActionLog } from '@/lib/diagnostics.mjs';
import { supabase } from '@/lib/supabase';
import { actionAllowed } from '@/lib/route-permissions.mjs';
import { membersToldApart } from '@/lib/same-name.mjs';

type BoxPerson={id:string,name:string,role:string};

// The one search box's people (#3701, CRITIQUE Fix 5): the Company's Members by name and Role, read as the person, as
// Settings › Members reads them (app/c/[slug]/settings/screen-read.ts), each opening their row there. Null when the read failed, so
// the box can tell "nobody" from "not read".
export const searchBoxPeople=withActionLog('searchBoxPeople',async function searchBoxPeople(company:string):Promise<BoxPerson[]|null> {
 const db=await supabase();
 if(!await actionAllowed(db,'searchBoxPeople',company)) return null;
 const {data,error}=await db.from('members').select('person_id,role,people(name,username)').eq('company_id',company).is('removed_at',null);
 if(error) return null;
 return membersToldApart(data??[]).flatMap(row=>{ const person=row.people as {name?:string|null}|{name?:string|null}[]|null; const name=(Array.isArray(person)?person[0]?.name:person?.name)??'';
  return name?[{id:String(row.person_id),name,role:String(row.role)}]:[]; });
});
