import { i18n } from '@/lib/i18n.mjs';
import { planBoardPrefix } from '@/lib/plan-board-last.mjs';
import Page from '@/app/page-frame';
import { WorkTabs } from '@/app/work-tabs';
import { PlanBoardFrame } from './plan-frame';
import type { PlanScreen } from './screen-read';

/** Every page of the Plan board offers it to a phone as a web app of its own (#1397): its manifest, in place of gtmworks's, and its
 * name; installed, it opens on the Company's boards, full screen as an iPhone's too. */
export const planBoardApp=(slug:string)=>({manifest:`/api/plan-board/manifest?company=${encodeURIComponent(slug)}`,appleWebApp:{capable:true,title:i18n().t('planBoard'),statusBarStyle:'default'} as const});

/** The Plan board's place drawn from its read, by its page and by the Device app (device/screens.tsx). */
export function PlanView({slug,person,data:{page,reader,choices}}:{slug:string,person:string,data:PlanScreen}) {
 const {t}=i18n();
 const frame={title:t('planBoard'),frame:`/c/${slug}/plan`,addon:planBoardPrefix(slug),page};
 // The frame with nothing of the Company around it: a Guest's, or a public board's read signed out. A Guest is a person
 // with notifications, so the app's bell is drawn over their pages; a public visitor has none. Signed out, a comment's
 // address on a public board offers sign-in over its card (#5010).
 if(reader!=='member') return <div className="h-dvh"><PlanBoardFrame {...frame} alone signedOut={!person} soloBell={reader==='guest'?{slug,plan:'plan',person}:undefined}/></div>;
 // The Plan board is the Work page's first tab (#3701), beside the Kanban board.
 return <Page title={t('planBoard')} holds={{board:true,card:page.startsWith('/c/')}} tabs={<WorkTabs slug={slug} plan/>}>
  <PlanBoardFrame {...frame} choices={choices??undefined}/>
 </Page>;
}
