'use client';
import { useI18n } from '@/lib/i18n-client';
import { activeSince } from '@/lib/member-activity.mjs';

// What Settings › Members says under a Member's Role (#3704): when they were last active in the Company and how many Plan
// boards they are on. `boards` is null while the Plan board is off for the Company (or this install has none): then no count is
// drawn, as there is no board to count. The time is a few words from the clock of whoever reads it, so the page may draw it
// a minute differently on the server and in the browser (suppressHydrationWarning).
export type MemberMetaData={last_active_at?:string|null,boards?:number|null};
export function MemberMeta({member}:{member:MemberMetaData}) {
 const {t}=useI18n();
 const since=activeSince(member.last_active_at);
 return <span className="ta-meta">
  <span suppressHydrationWarning>{t('membersLastActive',since.key==='membersActiveMinutes'||since.key==='membersActiveHours'||since.key==='membersActiveDays'?t(since.key,String(since.count)):t(since.key))}</span>
  {typeof member.boards==='number'&&<> · <span>{t('membersBoards',String(member.boards))}</span></>}
 </span>;
}
