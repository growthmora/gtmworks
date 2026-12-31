import '../../../log.css';
import '../../../numbers.css';
import { i18n } from '@/lib/i18n.mjs';
import { drawnFrom } from '@/lib/screen-read';
import Page from '@/app/page-frame';
import { Arriving } from '@/lib/later';
import { DashPlace, NumbersPlaceholder, PeriodSwitch } from './numbers-client';
import { NumbersBody } from './numbers-body';
import { NumbersHead } from './tiles';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { numbersScreen } from './screen-read';

// The Numbers page (#35, design-reference: renderDashboard). The figures and their charts by day and by channel (#4201)
// are read only from the Company's connected apps. "The Agents' work" (#3369) is the Agents' own: the Tasks they finished
// and stopped on from the board's read, and Conversations, tokens and the Engine's estimated cost from Settings' Usage
// read, with the link there. "Waiting on you" lists the reader's rows and the Cards of the Engine's
// board that wait on them; "What the agents did this week" lists the Tasks an Agent finished or stopped on that week on
// the board, the Routines that ran that week in the Engine (#3402) and an Agent's own acts in the log (#3284): the board's
// and the Routines' are read in the browser (numbers-board.tsx), as the
// sidebar's count and Waiting on you read them. The figures are read in the browser from the Company's Meta Ads and Odoo
// apps (tiles.tsx, #4198, #4199, #4200), each a tile the Company puts where it likes (#4202); with neither, the empty state stands in the charts' place and says no app reports
// figures here, never that none is connected (#3384). They are money, so an Administrator and a Manager alone are drawn
// them, and their own routes refuse anyone else.
// The page, its title and its period switch are drawn first; the figures follow, with the reference's placeholder in
// their place until they arrive (#172).
// What it is drawn from is its screen's read (screen-read.ts, #5790), which GET /api/screens/numbers answers too.
export default async function NumbersPage({params,searchParams}:{params:Promise<{slug:string}>,searchParams:Promise<{period?:string}>}) {
 const {t}=i18n(); const {slug}=await params;
 const {person,data,rest}=drawnFrom(await numbersScreen({slug,period:(await searchParams).period}));
 const manager=roleAtLeast(data.role,'manager');
 return <Page title={t('numbers')} holds={{scrolls:true}} actions={<PeriodSwitch slug={slug} period={data.period}/>}>
  <main className="numbers-page">
   <div className="dash" data-no-head={manager?undefined:true}>
    <DashPlace/>
    <Arriving key={data.period} meanwhile={<>{manager&&<NumbersHead/>}<NumbersPlaceholder/></>}
     part={rest.then(read=><NumbersBody slug={slug} person={person} {...data} read={read}/>)}/>
   </div>
  </main>
 </Page>;
}
