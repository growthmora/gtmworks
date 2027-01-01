import { goneAddressTo } from '@/addons/plan-board/contract.mjs';
import { companyReader, removedHref } from '@/lib/company-reader';
import { companyByAddress, planBoardGuestReads, planBoardOn, planBoardPublic, planBoardRuns } from '@/lib/plan-board-gate.mjs';
import { ReadFailed } from '@/lib/read-failed';
import type { ScreenRead } from '@/lib/screen-read';
import { supabase } from '@/lib/supabase';

export type PlanScreen={
 /** The Add-on's page the address names, below its own: its path and its query. */
 page:string,
 /** Whose page it is: a Member's, inside the Shell; a Guest's (#1371) or a public board's visitor's (#1370), the Add-on's
  * page alone. A visitor who is signed out has no id: the read's `person` is empty, as the gate names them to the Add-on. */
 reader:'member'|'guest'|'visitor',
 /** A Member's own choices, which the page inside takes (#3704); null for any other. */
 choices:{reduceMotion:boolean,suggestions:boolean}|null,
};

/** The pages of the Plan board's root a Guest opens through the frame, one path segment each (#1390, #1389, #1395, #1867). */
const guestPages=new Set(['search','views','cards','activity']);

/** All that the Plan board's place is drawn from (#5789), with the values of its address: the segments after /plan, and the query. */
export async function planScreen({slug,path,query}:{slug:string,path:string[],query:string}):Promise<ScreenRead<PlanScreen>> {
 const page=`${path.map(segment=>`/${encodeURIComponent(segment)}`).join('')}${query?`?${query}`:''}`;
 // A board's own address or a Plan card's (#1644), which may be a public board's or one of a Guest's.
 const opened=path.length===2&&(path[0]==='b'||path[0]==='c')?`${path[0]}/${path[1]}`:null;
 const reader=await companyReader(slug);
 let unread=false;
 if(reader&&!reader.company&&planBoardRuns()) {
  const db=await supabase();
  const guestOf=await companyByAddress(db,slug);
  unread=guestOf===undefined;
  if(guestOf?.guest&&await planBoardOn(db,guestOf.id)) {
   // Their boards' list, their search (#1390), which finds only what is on their boards, their Company views (#1389),
   // which show only their boards, their own pages (#1395, #1867): Your cards and Your activity, each of only
   // the boards they are on, as the Add-on judges, and a board they are on or a Plan card of one; any other address is
   // the missing page, as inside.
   // A page that left the Plan board (#3420) leads a Guest, who has no Settings, to the board's Home.
   const goneHome=path.length===1?goneAddressTo(slug,path[0],{guest:true}):null;
   if(goneHome) return {kind:'go',to:goneHome};
   const theirs=path.length===0||(path.length===1&&guestPages.has(path[0]))||(opened!==null&&await planBoardGuestReads(db,slug,reader.user.id,opened));
   if(theirs===null) throw new ReadFailed('the Guest\'s board');
   return theirs?{kind:'screen',person:reader.user.id,data:{page,reader:'guest',choices:null},alone:true}:{kind:'missing'};
  }
 }
 // A page that left the Plan board (#3420), the Drawer, the Planner or a Personal Settings page, leads to the board's Home
 // or to gtmworks's Settings, so an old link never shows an error (addons/plan-board/contract.mjs goneAddresses).
 const goneTo=path.length===1?goneAddressTo(slug,path[0]):null;
 if(goneTo&&reader?.company) return {kind:'go',to:goneTo};
 const visited=!reader?.company&&opened!==null&&await planBoardPublic(await supabase(),slug,opened);
 if(visited) return {kind:'screen',person:reader?.user.id??'',data:{page,reader:'visitor',choices:null},alone:true};
 // Signed out, a board the Add-on could not tell of leads to sign-in as a private one does, which comes back to ask again.
 if(!reader) return {kind:'go',to:`/sign-in?next=${encodeURIComponent(`/c/${slug}/plan${page}`)}`};
 // A removed Member opening the Plan board's root is told so; a board or card address that is not public stays the
 // missing page for a non-member, as it is for any visitor (#1370).
 if(reader.removed&&path.length===0) return {kind:'go',to:removedHref(reader.removed)};
 if(unread||visited===null) throw new ReadFailed('whether the page is open to one who is no Member');
 if(!reader.company||!planBoardRuns()||!await planBoardOn(await supabase(),reader.company.id)) return {kind:'missing'};
 return {kind:'screen',person:reader.user.id,data:{page,reader:'member',choices:{reduceMotion:reader.person?.reduceMotion===true,suggestions:reader.person?.showSuggestions!==false}}};
}
