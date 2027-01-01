import { i18n } from '@/lib/i18n.mjs';
import Page from '@/app/page-frame';
import { WorkTabs } from '@/app/work-tabs';
import { OpenBoard } from '../open-board';
import type { WhiteboardScreen } from './screen-read';

/** One whiteboard, `board` in its address, drawn from its read, by its page and by the Device app (device/screens.tsx). */
export function WhiteboardView({ slug, board, person, data: { company, plan, first } }: { slug: string, board: string, person: string, data: WhiteboardScreen }) {
 return <Page title={i18n().t('workWhiteboards')} tabs={<WorkTabs slug={slug} plan={plan} />}><main className="wb-page"><OpenBoard key={board} company={company} slug={slug} person={person} first={first} back={`/c/${slug}/work/whiteboards`} /></main></Page>;
}
