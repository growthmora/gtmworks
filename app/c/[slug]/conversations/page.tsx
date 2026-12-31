import { drawnFrom } from '@/lib/screen-read';
import { conversationsScreen } from './screen-read';
import { ConversationsView } from './screen';

// All conversations (#673; design-reference-card: renderConvos): every Conversation of the signed-in person in this
// Company, newest message first, Current, Archived (?tab=archived) or both (?tab=both, #1495), a page at a time, filtered
// and ordered in the page (#1495). An Administrator also chooses Everyone or chosen people (#3902). What it is drawn from
// is its screen's read (screen-read.ts, #5781), which GET /api/screens/conversations answers too.
export default async function AllConversationsPage({params,searchParams}:{params:Promise<{slug:string}>,searchParams:Promise<{tab?:string}>}) {
 const {slug}=await params; const {tab}=await searchParams;
 const {person,data}=drawnFrom(await conversationsScreen({slug,tab}));
 return <ConversationsView slug={slug} person={person} data={data}/>;
}
