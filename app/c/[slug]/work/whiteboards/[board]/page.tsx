import { i18n } from '@/lib/i18n.mjs';
import { drawnFrom } from '@/lib/screen-read';
import Page from '@/app/page-frame';
import { WorkTabs } from '@/app/work-tabs';
import { OpenBoard } from '../open-board';
import { whiteboardScreen } from './screen-read';

// One whiteboard at its own address (#5050). What it is drawn from is its screen's read (screen-read.ts, #5789), which
// GET /api/screens/whiteboard answers too.
export default async function WhiteboardPage({ params }: { params: Promise<{ slug: string, board: string }> }) {
 const { slug, board } = await params; const { person, data: { company, plan, first } } = drawnFrom(await whiteboardScreen({ slug, board }));
 return <Page title={i18n().t('workWhiteboards')} tabs={<WorkTabs slug={slug} plan={plan} />}><main className="wb-page"><OpenBoard key={board} company={company} slug={slug} person={person} first={first} back={`/c/${slug}/work/whiteboards`} /></main></Page>;
}
