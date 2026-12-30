import { notFound } from 'next/navigation';
import { i18n } from '@/lib/i18n.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { mustRead } from '@/lib/read-failed';
import { readBoard, refusal } from '@/lib/whiteboards/server.mjs';
import Page from '@/app/page-frame';
import { WorkTabs } from '@/app/work-tabs';
import { OpenBoard } from '../open-board';
import { whiteboardsReader } from '../reader';

// One whiteboard at its own address (#5050). A board the person may not read, one of another Company and one that does not
// exist are the same page: not found.
export default async function WhiteboardPage({ params }: { params: Promise<{ slug: string, board: string }> }) {
 const { slug, board } = await params; const { db, company, person, plan } = await whiteboardsReader(slug, `work/whiteboards/${board}`);
 if (!isUuid(board)) notFound();
 const read = await readBoard(db, board.toLowerCase());
 if ('error' in read) { if (refusal(read.error)?.status === 404) notFound(); mustRead({ data: null, error: read.error }, 'whiteboard'); notFound(); }
 if (read.answer.board.company !== company.id) notFound();
 return <Page title={i18n().t('workWhiteboards')} tabs={<WorkTabs slug={slug} plan={plan} />}><main className="wb-page"><OpenBoard key={board} company={company.id} slug={slug} person={person} first={read.answer} back={`/c/${slug}/work/whiteboards`} /></main></Page>;
}
