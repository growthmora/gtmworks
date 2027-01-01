import '@/app/log.css';
import '@/app/numbers.css';
import { i18n } from '@/lib/i18n.mjs';
import Page from '@/app/page-frame';
import { Arriving } from '@/lib/later';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { DashPlace, NumbersPlaceholder, PeriodSwitch } from './numbers-client';
import { NumbersBody } from './numbers-body';
import { NumbersHead as Head } from './tiles';
import type { NumbersHead, NumbersRest } from './screen-read';

/** Numbers drawn from its read, by its page and by the Device app (device/screens.tsx): the page, its title and its period switch
 * first; the figures follow, with the reference's placeholder in their place until they arrive (#172). */
export function NumbersView({slug,person,data,rest}:{slug:string,person:string,data:NumbersHead,rest:Promise<NumbersRest>}) {
 const {t}=i18n(), manager=roleAtLeast(data.role,'manager');
 return <Page title={t('numbers')} holds={{scrolls:true}} actions={<PeriodSwitch slug={slug} period={data.period}/>}>
  <main className="numbers-page">
   <div className="dash" data-no-head={manager?undefined:true}>
    <DashPlace/>
    <Arriving key={data.period} meanwhile={<>{manager&&<Head/>}<NumbersPlaceholder/></>}
     part={rest.then(read=><NumbersBody slug={slug} person={person} {...data} read={read}/>)}/>
   </div>
  </main>
 </Page>;
}
