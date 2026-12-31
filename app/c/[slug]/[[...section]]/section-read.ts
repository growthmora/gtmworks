import { supabase } from '@/lib/supabase';
import { mustRead } from '@/lib/read-failed';
import { movedSections, sections } from '@/lib/navigation';
import { settingsHref } from '@/lib/settings-sections.mjs';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { planBoardLast, planBoardRuns } from '@/lib/plan-board-gate.mjs';
import { planAddress } from '@/lib/plan-board-last.mjs';
import { givenOnce, type ScreenRead } from '@/lib/screen-read';
import { screenReader } from '@/lib/screen-reader';

// Signing in returns to the page asked for, with Settings' own state (section, agent, period), the Task open over the board
// (card) and the board itself (#5171) kept, so a link to Settings, Subscription and models or to a Task opens there; other
// query values (one-time notices) are not carried.
const kept=['section','agent','period','card','board','routine','app','tab'] as const;
export type Asked={[name in typeof kept[number]]?:string};
/** Those values of an address, as its page takes them. */
export const askedOf=(address:URLSearchParams):Asked=>Object.fromEntries(kept.map(name=>[name,givenOnce(address,name)]));
/** A section's own address, as signing in returns to it. */
export function sectionBack(slug:string,section:string,asked:Asked) {
 const state=new URLSearchParams(kept.flatMap(name=>typeof asked[name]==='string'?[[name,asked[name]]]:[])).toString();
 return `/c/${slug}/${section}${state?`?${state}`:''}`;
}

/** Whether the Plan board's Add-on is on for the Company, as the sidebar reads it (public.addons_on); one not read is not offered. */
export const planBoardOffered=(db:Awaited<ReturnType<typeof supabase>>,company:string):Promise<boolean>=>
 Promise.resolve(db.rpc('addons_on',{c:company})).then(({data,error})=>!error&&Array.isArray(data)&&data.includes('plan-board'),()=>false);

/** Where a section's address leads: on to the place that has it now, "not found", or its own screen, which `section` names
 * with the Company and the reader's Role there. */
export async function sectionScreen({slug,section,asked}:{slug:string,section:string,asked:Asked}):Promise<ScreenRead<{section:string,company:{id:string,name:string},role:string}>> {
 // The Projects page is gone (#1034, #1165): where a Task's work goes is its Business line, the Engine's tenant, so an
 // old address of the page opens the board.
 if(section==='projects') return {kind:'go',to:`/c/${slug}/work/kanban`};
 // The Marketing board became the Kanban board at work/kanban (#2154): an old link, an old Task's own address
 // (/work/board/<number>) among them, keeps the Task it had open.
 if(/^work\/board(?:\/|$)/.test(section)) return {kind:'go',to:`/c/${slug}/work/kanban${asked.card?`?${new URLSearchParams({card:asked.card})}`:''}`};
 const [db,{reader,ends}]=await Promise.all([supabase(),screenReader(slug,sectionBack(slug,section,asked))]);
 if(ends) return ends;
 const {user,company,role}=reader;
 // Usage is the Owner's and the Managers' (#32), checked here as the database checks each read. Its page is Settings ›
 // Usage (#900, ADR 0030): this address opens it on the last 30 days it always showed, waiting on no Engine read.
 if(section==='usage') return roleAtLeast(role,'manager')?{kind:'go',to:settingsHref(slug,'usage',{period:'30'})}:{kind:'missing'};
 // An old section with a newer place (#1335) sends an old bookmark on to it; what the reader may see there is that
 // place's to say. The other old sections are gone, so their addresses are not found below.
 const moved=movedSections(slug); if(Object.hasOwn(moved,section)) return {kind:'go',to:moved[section]};
 // The app opens on Chats (#3701; design-reference-layout: the first screen): the main Agent's Team chat, as the rail's
 // Chats does, or a new chat while the Company has no Agent. `/c/<slug>` and every landing after a sign-in come here.
 // proxy.ts sends a person on before this page is drawn (lib/chats-home.mjs, #4510); this answers when it could not.
 if(section==='chats') {
  const agents=mustRead(await db.from('hermes_agents').select('id,is_default').eq('company_id',company.id).order('name'),'the Agents');
  const main=(agents??[]).find(agent=>agent.is_default)??agents?.[0];
  return {kind:'go',to:main?`/c/${slug}/team/${main.id}`:`/c/${slug}/chat`};
 }
 // Work (#3701): the Plan board where the Company has its Add-on on, on the board this person viewed last or on its Home
 // while they have none (#4547), else the Kanban board, its two tabs.
 if(section==='work') {
  const plan=await planBoardOffered(db,company.id);
  return {kind:'go',to:plan&&planBoardRuns()?planAddress(slug,await planBoardLast(db,{slug,person:user.id})):`/c/${slug}/work/kanban`};
 }
 if(!Object.hasOwn(sections,section)) return {kind:'missing'};
 return {kind:'screen',person:user.id,data:{section,company:{id:company.id,name:company.name},role}};
}
