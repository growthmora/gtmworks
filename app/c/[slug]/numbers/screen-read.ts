import { i18n } from '@/lib/i18n.mjs';
import { supabase } from '@/lib/supabase';
import { approvalQueue, type WaitingItem } from '@/lib/approval-queue';
import { feedSince, parsePeriod, type Period } from '@/lib/numbers.mjs';
import type { LogRow } from '@/lib/activity-log.mjs';
import { entryOf, logColumns, logPeople } from '@/lib/activity-log-read';
import type { LogEntryData } from '@/lib/log-entry';
import { layoutOf, readNumbersLayout, type KeptLayout } from '@/lib/numbers-tiles.mjs';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { pageReadAt } from '@/lib/settings-sections.mjs';
import type { ScreenInParts } from '@/lib/screen-read';
import { screenReader } from '@/lib/screen-reader';

export type NumbersHead={company:string,period:Period,role:string};
export type NumbersRest={
 /** When this was read: a later read has the parts the browser reads read again. */
 readAt:number,
 /** The Agents' own acts of the week from the log, how many more there are than these, and whether it could not be read. */
 week:{logged:LogEntryData[],unlisted:number,unread:boolean},
 waiting:{items:WaitingItem[],unread:boolean},
 /** The Company's layout of the figures, which are money: null for a Role that is not shown them. */
 layout:KeptLayout|null,
};

/** All that Numbers is drawn from besides what the browser reads of the Engine and the apps, with the values of its address. */
export async function numbersScreen({slug,period:asked}:{slug:string,period?:string}):Promise<ScreenInParts<NumbersHead,NumbersRest>> {
 const period=parsePeriod(asked);
 const [db,{reader,ends}]=await Promise.all([supabase(),screenReader(slug,`/c/${slug}/numbers${period==='30'?'?period=30':''}`)]);
 if(ends) return ends;
 const {user,company,role}=reader;
 return {kind:'screen',person:user.id,data:{company:company.id,period,role},rest:numbersRest({db,person:user.id,company:company.id,role})};
}

async function numbersRest({db,person,company,role}:{db:Awaited<ReturnType<typeof supabase>>,person:string,company:string,role:string}):Promise<NumbersRest> {
 const [{data,error,count},{items,available},layout,people]=await Promise.all([
  db.from('company_log').select(logColumns,{count:'exact'}).eq('company_id',company).eq('actor_kind','agent').gte('created_at',feedSince()).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(500),
  // The sidebar counts the same read (app/c/[slug]/layout.tsx).
  approvalQueue(db,company,person,role),
  // Unread, the first layout is drawn, older than any answer a change is given.
  roleAtLeast(role,'manager')?readNumbersLayout(db,company).then(kept=>kept??{...layoutOf(),revision:-1}):null,
  logPeople(db,company),
 ]);
 const rows=(data||[]) as LogRow[]; const {t}=i18n();
 return {readAt:pageReadAt(),week:{logged:rows.map(row=>entryOf(row,people,t)),unlisted:Math.max(0,(count??0)-rows.length),unread:!!error},waiting:{items,unread:!available},layout};
}
