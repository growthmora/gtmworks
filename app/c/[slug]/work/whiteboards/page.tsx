import { drawnFrom } from '@/lib/screen-read';
import { WhiteboardsView } from './screen';
import { whiteboardsScreen } from './screen-read';

// The whiteboards of a Company a person may see (#5050): their own, and those shared with it. A new one is private to its
// maker until they share it. What it is drawn from is its screen's read (screen-read.ts, #5789), which
// GET /api/screens/whiteboards answers too.
export default async function WhiteboardsPage({ params }: { params: Promise<{ slug: string }> }) {
 const { slug } = await params;
 return <WhiteboardsView slug={slug} {...drawnFrom(await whiteboardsScreen({ slug }))} />;
}
