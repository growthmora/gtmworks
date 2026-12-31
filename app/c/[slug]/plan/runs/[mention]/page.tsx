import { i18n } from '@/lib/i18n.mjs';
import Page from '@/app/page-frame';
import { namedTitle } from '@/lib/bidi';
import { drawnFrom } from '@/lib/screen-read';
import { PlanRun } from './plan-run';
import { planRunScreen } from './screen-read';

// The Run behind an Agent's comment on a Plan card (#1384, spec #1365): what the Agent a Member mentioned there did, read
// from its session in the Company's Engine each time the page opens (nothing of it is kept in gtmworks), with how it went
// and the way back to the card. Any active Member to whom the Agent is shown (public.plan_board_mention_read) and who reads
// both the board the Run was asked on and the card's board now, as the Add-on answers them through the gate, may open it:
// what the Agent wrote in its Run may tell of the board it read. Anyone else gets the missing page. What it is drawn from is
// its screen's read (screen-read.ts, #5789), which GET /api/screens/plan-run answers too.
export const dynamic='force-dynamic';
export default async function PlanRunPage({params}:{params:Promise<{slug:string,mention:string}>}) {
 const {slug,mention}=await params;
 const {data:run}=drawnFrom(await planRunScreen({slug,mention}));
 const {t}=i18n();
 return <Page title={t('planRunTitle',run.agent.name)} shown={namedTitle(t,'planRunTitle',run.agent.name)}><PlanRun slug={slug} run={run}/></Page>;
}
