import { drawnFrom } from '@/lib/screen-read';
import { LogView } from './screen';
import { logScreen } from './screen-read';

// The Company's Activity log (#11, design-reference: renderLogPage): every change, newest first, filtered by who did it,
// by the kind of act and by the period it happened in (#3370), every choice kept in the address. Read with the signed-in
// person's session, so the database shows only their own Company's rows. What it is drawn from is its screen's read
// (screen-read.ts, #5790), which GET /api/screens/log answers too.
export default async function ActivityLogPage({params,searchParams}:{params:Promise<{slug:string}>,searchParams:Promise<Record<string,string|undefined>>}) {
 const {slug}=await params;
 return <LogView slug={slug} {...drawnFrom(await logScreen({slug,asked:await searchParams}))}/>;
}
