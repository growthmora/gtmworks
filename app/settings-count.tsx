'use client';
import { useI18n } from '@/lib/i18n-client';

// The count under a box with a limit (#1927), as "How it works" showed it since #176: "{count} / {limit}" in the
// reader's numbers, the caller passing the count its own limit counts. Over the limit it takes the danger colour, and a
// screen reader hears it only once the box is near its limit, so typing far from it says nothing on every key.
export function SetCount({id,count,limit}:{id:string,count:number,limit:number}) {
 const {locale}=useI18n();
 const format=(value:number)=>new Intl.NumberFormat(locale).format(value);
 const over=count>limit;
 return <span className={`set-count num${over?' is-over':''}`} id={id} aria-live={over||count>=limit*9/10?'polite':'off'}>{`${format(count)} / ${format(limit)}`}</span>;
}
