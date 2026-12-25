import { i18n } from '@/lib/i18n.mjs';
import { canCreateCard } from '@/lib/card-permissions.mjs';
import Page from '@/app/page-frame';
import { WorkTabs } from '@/app/work-tabs';
import { listBoards } from '@/lib/whiteboards/server.mjs';
import { Boards, type Listed } from './boards';
import { whiteboardsReader } from './reader';

// The whiteboards of a Company a person may see (#5050): their own, and those shared with it. A new one is private to its
// maker until they share it.
export default async function WhiteboardsPage({ params }: { params: Promise<{ slug: string }> }) {
 const { slug } = await params; const { db, company, role, plan } = await whiteboardsReader(slug, 'work/whiteboards');
 const { data, error } = await listBoards(db, company.id);
 return <Page title={i18n().t('workWhiteboards')} tabs={<WorkTabs slug={slug} plan={plan} />}><Boards key={company.id} company={company.id} slug={slug} makes={canCreateCard({ role })} first={error ? null : data as Listed[]} /></Page>;
}
