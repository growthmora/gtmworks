import '../../../log.css';
import { Suspense, type ComponentProps } from 'react';
import { i18n } from '@/lib/i18n.mjs';
import { drawnFrom } from '@/lib/screen-read';
import Page from '@/app/page-frame';
import { LogBoard } from './log-board';
import { LogLoading } from './parts';
import { logScreen, type LogRest } from './screen-read';

// The Company's Activity log (#11, design-reference: renderLogPage): every change, newest first, filtered by who did it,
// by the kind of act and by the period it happened in (#3370), every choice kept in the address. Read with the signed-in
// person's session, so the database shows only their own Company's rows. The page and its head are drawn first, and the
// filters and rows follow with their loading frame in their place (#3385), as Numbers does (#172). What it is drawn from is
// its screen's read (screen-read.ts, #5790), which GET /api/screens/log answers too.
export default async function ActivityLogPage({params,searchParams}:{params:Promise<{slug:string}>,searchParams:Promise<Record<string,string|undefined>>}) {
 const {t}=i18n(); const {slug}=await params;
 const {person,data,rest}=drawnFrom(await logScreen({slug,asked:await searchParams}));
 return <Page title={t('activityLog')} holds={{scrolls:true}}>
  <main className="log-page">
   <div className="lgp">
    <Suspense fallback={<LogLoading t={t}/>}><Rows rest={rest} slug={slug} me={person} {...data}/></Suspense>
   </div>
  </main>
 </Page>;
}
const Rows=async({rest,...shown}:{rest:Promise<LogRest>}&Omit<ComponentProps<typeof LogBoard>,'log'>)=><LogBoard {...shown} log={await rest}/>;
