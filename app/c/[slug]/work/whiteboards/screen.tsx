import { i18n } from '@/lib/i18n.mjs';
import Page from '@/app/page-frame';
import { WorkTabs } from '@/app/work-tabs';
import { Boards } from './boards';
import type { WhiteboardsScreen } from './screen-read';

/** The list of whiteboards drawn from its read, by its page and by the Device app (device/screens.tsx). */
export function WhiteboardsView({ slug, data: { company, plan, makes, first } }: { slug: string, data: WhiteboardsScreen }) {
 return <Page title={i18n().t('workWhiteboards')} tabs={<WorkTabs slug={slug} plan={plan} />}><Boards key={company} company={company} slug={slug} makes={makes} first={first} /></Page>;
}
