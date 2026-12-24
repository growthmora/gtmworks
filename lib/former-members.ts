import type { supabase } from './supabase';
import { compareNames } from '@/lib/arabic-search.mjs';

type Db=Awaited<ReturnType<typeof supabase>>;
// The people who left a Company, by name (spec #695). Row-level security hides a removed membership and its person, but what
// they wrote stays, so a list of it names them and a filter by person offers them. None when it could not be read.
export async function formerMembers(db:Db,company:string):Promise<{id:string,name:string}[]> {
 const {data}=await db.rpc('former_member_names',{c:company});
 return ((data??[]) as {person_id:string,name:string}[]).map(({person_id,name})=>({id:person_id,name})).sort((a,b)=>compareNames(a.name,b.name));
}
