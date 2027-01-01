import { i18n } from '@/lib/i18n.mjs';
import { namedTitle } from '@/lib/bidi';
import Page from '@/app/page-frame';
import { PlanRun } from './plan-run';
import type { PlanRunScreen } from './screen-read';

/** The Run behind an Agent's comment drawn from its read, by its page and by the Device app (device/screens.tsx). */
export function PlanRunView({slug,data:run}:{slug:string,data:PlanRunScreen}) {
 const {t}=i18n();
 return <Page title={t('planRunTitle',run.agent.name)} shown={namedTitle(t,'planRunTitle',run.agent.name)}><PlanRun slug={slug} run={run}/></Page>;
}
