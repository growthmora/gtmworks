import { cache } from 'react';
import type { supabase } from './supabase';
import { companyPageReads } from './company-page-reads';
import { companyAgents } from './shown-agents';
import { orderAgents } from './sidebar.mjs';

/** The Company's Agents as the sidebar lists them, the main one first, read once per request for it and Home (#3936): from
 * the Company's page reads (#3672), and on their own only when those failed. */
export const sidebarAgents=cache(async(db:Awaited<ReturnType<typeof supabase>>,company:string)=>{
 const reads=await companyPageReads(db,company);
 return reads?orderAgents(reads.agents):companyAgents(db,company);
});
