import { Suspense, use } from 'react';
import { CountPill } from './approvals-count-pill';

type Props={slug:string,company?:string,current?:boolean};

// The approvals entry beside Marketing board in the sidebar (app/shell.tsx): its own link to the Inbox, with the count
// of what waits on the reader. The count is a number when it was read with the page (app/c/[slug]/frame-read.ts reads it beside the
// sidebar's own reads, #789, #2392); a promise can still hand one that is on its way (#172), the pill holding its place,
// empty, until it arrives. The Company's board Cards that wait on the reader are added in the browser, from the board
// read (#841).
export default function ApprovalsCount({count,...props}:Props&{count:number|undefined|Promise<number|undefined>}) {
 if(count===undefined||typeof count==='number') return <Pill {...props} count={count}/>;
 return <Suspense fallback={<Pill {...props}/>}><Counted {...props} count={count}/></Suspense>;
}

function Counted({count,...props}:Props&{count:Promise<number|undefined>}) {
 return <Pill {...props} count={use(count)}/>;
}

function Pill({slug,company,current,count}:Props&{count?:number}) {
 return <CountPill key={slug} href={`/c/${slug}/approvals`} company={company} current={current} count={count}/>;
}
