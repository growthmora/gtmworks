import { supabase } from '@/lib/supabase';
import { approvalQueue } from '@/lib/approval-queue';
import { sidebarAgents } from '@/lib/sidebar-agents';
import type { ScreenRead } from '@/lib/screen-read';
import { screenReader } from '@/lib/screen-reader';
import { sectionBack, type Asked } from './section-read';

export type HomeScreen={
 company:{id:string,name:string},role:string,
 agents:{id:string,name:string}[],
 /** How many of the reader's own rows wait on them; null when they could not be read. The Tasks that wait are the browser's to read. */
 waiting:number|null,
};

/** All that Home is drawn from besides the Engine's board, which the browser reads (ADR 0030), with the values of its address. */
export async function homeScreen({slug,asked}:{slug:string,asked:Asked}):Promise<ScreenRead<HomeScreen>> {
 const [db,{reader,ends}]=await Promise.all([supabase(),screenReader(slug,sectionBack(slug,'home',asked))]);
 if(ends) return ends;
 const {user,company,role}=reader;
 const [agents,queue]=await Promise.all([sidebarAgents(db,company.id),approvalQueue(db,company.id,user.id,role)]);
 return {kind:'screen',person:user.id,data:{company:{id:company.id,name:company.name},role,
  agents:(agents as {id:string,name:string}[]).map(({id,name})=>({id,name})),waiting:queue.available?queue.waiting:null}};
}
