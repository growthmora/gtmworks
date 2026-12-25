'use client';
import { usePathname } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';
import { openWork } from '@/lib/plan-board-open';

// The Work page's tabs (#3701; design-reference-layout: Work › Plan and Work › Kanban): the Plan board, where the
// Company has its Add-on on, the Kanban board, and the whiteboards (#5050), for every Member. Each is a link to its own address, so back, reload and a shared link
// keep the tab; the one shown is marked. The Plan tab opens the board the person viewed last, as the rail's Work does
// (#4547, lib/plan-board-open; app/c/[slug]/[[...section]]: /work).
export function WorkTabs({slug,plan}:{slug:string,plan:boolean}) {
 const {t}=useI18n(); const pathname=usePathname();
 const onPlan=pathname.startsWith(`/c/${slug}/plan`), onBoards=pathname.startsWith(`/c/${slug}/work/whiteboards`);
 const tabs=[...plan?[[`/c/${slug}/work`,'workPlan',onPlan] as const]:[],[`/c/${slug}/work/kanban`,'workKanban',!onPlan&&!onBoards] as const,[`/c/${slug}/work/whiteboards`,'workWhiteboards',onBoards] as const];
 return <nav className="work-tabs" aria-label={t('workTabs')}>
  {tabs.map(([href,label,current])=><Link key={href} className="work-tab" href={href} {...label==='workPlan'?{open:openWork(slug),opening:`/c/${slug}/plan`}:{}} aria-current={current?'page':undefined}>{t(label)}</Link>)}
 </nav>;
}
