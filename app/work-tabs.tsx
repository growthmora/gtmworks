'use client';
import { usePathname } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';

// The Work page's two tabs (#3701; design-reference-layout: Work › Plan and Work › Kanban): the Plan board, where the
// Company has its Add-on on, and the Kanban board. Each is a link to its own address, so back, reload and a shared link
// keep the tab; the one shown is marked. The rail's Work opens the first (app/c/[slug]/[[...section]]: /work).
export function WorkTabs({slug,plan}:{slug:string,plan:boolean}) {
 const {t}=useI18n(); const pathname=usePathname();
 const onPlan=pathname.startsWith(`/c/${slug}/plan`);
 const tabs=[...plan?[[`/c/${slug}/plan`,'workPlan',onPlan] as const]:[],[`/c/${slug}/work/kanban`,'workKanban',!onPlan] as const];
 return <nav className="work-tabs" aria-label={t('workTabs')}>
  {tabs.map(([href,label,current])=><Link key={href} className="work-tab" href={href} aria-current={current?'page':undefined}>{t(label)}</Link>)}
 </nav>;
}
