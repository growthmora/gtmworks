import type { supabase } from './supabase';
import { compareNames } from './arabic-search.mjs';
import { mustRead } from './read-failed';

type Db=Awaited<ReturnType<typeof supabase>>;
// The people who left a Company, by name (spec #695). Row-level security hides a removed membership and its person, but what
// they wrote stays, so a list of it names them and a filter by person offers them. A read that
// failed throws (lib/read-failed), so it is never taken for a Company nobody left (#5801).
export async function formerMembers(db:Db,company:string):Promise<{id:string,name:string}[]> {
 const rows=mustRead(await db.rpc('former_member_names',{c:company}),'the people who left');
 return ((rows??[]) as {person_id:string,name:string}[]).map(({person_id,name})=>({id:person_id,name})).sort((a,b)=>compareNames(a.name,b.name));
}
