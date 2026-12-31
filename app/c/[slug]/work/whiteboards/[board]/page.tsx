import { drawnFrom } from '@/lib/screen-read';
import { WhiteboardView } from './screen';
import { whiteboardScreen } from './screen-read';

// One whiteboard at its own address (#5050). What it is drawn from is its screen's read (screen-read.ts, #5789), which
// GET /api/screens/whiteboard answers too.
export default async function WhiteboardPage({ params }: { params: Promise<{ slug: string, board: string }> }) {
 const { slug, board } = await params;
 return <WhiteboardView slug={slug} board={board} {...drawnFrom(await whiteboardScreen({ slug, board }))} />;
}
