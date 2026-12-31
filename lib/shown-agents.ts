import type { supabase } from './supabase';
import { mustRead } from './read-failed';
import { orderAgents } from './sidebar.mjs';

type Db=Awaited<ReturnType<typeof supabase>>;
type ShownAgent={id:string,connection_id:string,name:string,is_default:boolean,requested_by:string|null,requester_opened_at:string|null};
/** The Company's Agents the reader is shown (row-level security), the main Agent first. A read that failed throws
 * (lib/read-failed), so it is never taken for a Company with no Agent (#5801). */
export async function companyAgents(db:Db,company:string):Promise<ShownAgent[]> {
 return orderAgents(mustRead(await db.from('hermes_agents').select('id,connection_id,name,is_default,requested_by,requester_opened_at').eq('company_id',company).order('name'),'the Agents')??[]);
}
