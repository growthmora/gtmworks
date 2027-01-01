import '@/app/log.css';
import { Suspense, use, type ComponentProps } from 'react';
import { i18n } from '@/lib/i18n.mjs';
import Page from '@/app/page-frame';
import { LogBoard } from './log-board';
import { LogLoading } from './parts';
import type { LogHead, LogRest } from './screen-read';

/** The Activity log drawn from its read, by its page and by the Device app (device/screens.tsx): the page and its head first, and the
 * filters and rows follow with their loading frame in their place (#3385), as Numbers does (#172). */
export function LogView({slug,person,data,rest}:{slug:string,person:string,data:LogHead,rest:Promise<LogRest>}) {
 const {t}=i18n();
 return <Page title={t('activityLog')} holds={{scrolls:true}}>
  <main className="log-page">
   <div className="lgp">
    <Suspense fallback={<LogLoading t={t}/>}><Rows rest={rest} slug={slug} me={person} {...data}/></Suspense>
   </div>
  </main>
 </Page>;
}
const Rows=({rest,...shown}:{rest:Promise<LogRest>}&Omit<ComponentProps<typeof LogBoard>,'log'>)=><LogBoard {...shown} log={use(rest)}/>;
