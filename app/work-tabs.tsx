'use client';
import { usePathname } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';
import { openWork } from '@/lib/plan-board-open';

/** Work's own places, where each goes and its icon in the rail's list (app/work-list.tsx): Plan while the Company has it on. */
export const workPlaces=(slug:string,plan:boolean)=>[
 ...plan?[{key:'plan',label:'workPlan',icon:'calendar',link:{href:`/c/${slug}/work`,open:openWork(slug),opening:`/c/${slug}/plan`}} as const]:[],
 {key:'kanban',label:'workKanban',icon:'board',link:{href:`/c/${slug}/work/kanban`}} as const,
 {key:'whiteboards',label:'workWhiteboards',icon:'branch',link:{href:`/c/${slug}/work/whiteboards`}} as const,
];

// The Work page's tabs (#3701; design-reference-layout: Work › Plan and Work › Kanban): the Plan board, where the
// Company has its Add-on on, the Kanban board, and the whiteboards (#5050), for every Member. Each is a link to its own address, so back, reload and a shared link
// keep the tab; the one shown is marked. The Plan tab opens the board the person viewed last, as the rail's Work does
// (#4547, lib/plan-board-open; app/c/[slug]/[[...section]]: /work).
export function WorkTabs({slug,plan}:{slug:string,plan:boolean}) {
 const {t}=useI18n(); const pathname=usePathname();
 const onPlan=pathname.startsWith(`/c/${slug}/plan`), onBoards=pathname.startsWith(`/c/${slug}/work/whiteboards`);
 const shown=onPlan?'plan':onBoards?'whiteboards':'kanban';
 return <nav className="work-tabs" aria-label={t('workTabs')}>
  {workPlaces(slug,plan).map(({key,label,link})=><Link key={key} className="work-tab" {...link} aria-current={key===shown?'page':undefined}>{t(label)}</Link>)}
 </nav>;
}
