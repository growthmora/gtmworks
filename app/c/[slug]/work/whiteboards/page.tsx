import { i18n } from '@/lib/i18n.mjs';
import { drawnFrom } from '@/lib/screen-read';
import Page from '@/app/page-frame';
import { WorkTabs } from '@/app/work-tabs';
import { Boards } from './boards';
import { whiteboardsScreen } from './screen-read';

// The whiteboards of a Company a person may see (#5050): their own, and those shared with it. A new one is private to its
// maker until they share it. What it is drawn from is its screen's read (screen-read.ts, #5789), which
// GET /api/screens/whiteboards answers too.
export default async function WhiteboardsPage({ params }: { params: Promise<{ slug: string }> }) {
 const { slug } = await params; const { data: { company, plan, makes, first } } = drawnFrom(await whiteboardsScreen({ slug }));
 return <Page title={i18n().t('workWhiteboards')} tabs={<WorkTabs slug={slug} plan={plan} />}><Boards key={company} company={company} slug={slug} makes={makes} first={first} /></Page>;
}
