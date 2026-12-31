import { supabase } from '@/lib/supabase';
import { companyReader, removedHref } from '@/lib/company-reader';
import { canCreateCard } from '@/lib/card-permissions.mjs';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { catalogueAddon } from '@/lib/addons.mjs';
import type { ScreenRead } from '@/lib/screen-read';

type BoardScreen={
 company:string,name:string,
 /** New task is open over the board (/work/new, #836); the board gives it to a writer alone. */
 creating:boolean,
 writer:boolean,manager:boolean,admin:boolean,
 /** Where the Plan board opens; null while the Company has not its Add-on on, and when that could not be read. */
 plan:string|null,
};

/** The addresses this read answers for, under the Company's own: the Kanban board, New task, and the board's old ones. */
export const boardPath=(path:string)=>['work/kanban','work/new','work/board','projects'].includes(path)||path.startsWith('work/board/');

/** All that the Kanban board and New task are drawn from, with the values of their address. The columns and Tasks are not
 * here: they are the Engine's, which the browser reads after (ADR 0030). */
export async function boardScreen({slug,path,card,board}:{slug:string,path:string,card?:unknown,board?:unknown}):Promise<ScreenRead<BoardScreen>> {
 const kanban=`/c/${slug}/work/kanban`;
 const withKept=(to:string,values:Record<string,unknown>)=>{ const kept=new URLSearchParams(Object.entries(values).filter((entry):entry is [string,string]=>typeof entry[1]==='string'&&!!entry[1])).toString(); return kept?`${to}?${kept}`:to; };
 // The Projects page is gone (#1034, #1165): where a Task's work goes is its Business line, the Engine's tenant, so an
 // old address of the page opens the board.
 if(path==='projects') return {kind:'go',to:kanban};
 // The Marketing board became the Kanban board at work/kanban (#2154): an old link keeps the Task it had open.
 if(path==='work/board') return {kind:'go',to:withKept(kanban,{card})};
 const [db,reader]=await Promise.all([supabase(),companyReader(slug)]);
 // Signing in returns to the page asked for, with the Task open over the board and the board itself (#5171).
 if(!reader) return {kind:'go',to:`/sign-in?next=${encodeURIComponent(withKept(`/c/${slug}/${path}`,{card,board}))}`};
 const {user,company,role}=reader;
 if(reader.removed) return {kind:'go',to:removedHref(reader.removed)};
 if(!company) return {kind:'missing'};
 // An old Task's own address (/work/board/<number>) leads to the board.
 if(path.startsWith('work/board/')) return {kind:'go',to:kanban};
 if(path!=='work/kanban'&&path!=='work/new') return {kind:'missing'};
 // With the Plan board Add-on on for the Company (public.addons_on, as the sidebar reads it), the board says that work
 // for a Member goes there, with a link (#2984).
 const plan=await db.rpc('addons_on',{c:company.id}).then(({data})=>Array.isArray(data)&&data.includes('plan-board')?`/c/${slug}/${catalogueAddon('plan-board')?.path??'plan'}`:null,()=>null);
 return {kind:'screen',person:user.id,data:{company:company.id,name:company.name,creating:path==='work/new',writer:canCreateCard({role}),manager:roleAtLeast(role,'manager'),admin:roleAtLeast(role,'owner'),plan}};
}
