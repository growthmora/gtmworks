import en from '@/lib/messages/results.en.json';
import { isMoney, type Measure } from '@/lib/results/figures.mjs';
// The figures' own words (lib/messages/results.en.json), kept out of the catalogue every page of gtmworks loads.
export type Word=keyof typeof en;
export const w=(key:Word,...values:(string|number)[])=>(en[key] as string).replace(/\{(\d+)\}/g,(_,at)=>String(values[Number(at)]??''));
/** A counted sentence: `<key>One` for one, `<key>Many` for any other count, the count its first value. */
export const wn=(key:string,count:number,...values:(string|number)[])=>w(`${key}${count===1?'One':'Many'}` as Word,number(count),...values);
export const locale='en-GB-u-nu-latn';
export const number=(value:number,digits=0)=>new Intl.NumberFormat(locale,{maximumFractionDigits:digits}).format(value);
/** A figure in full: “EGP 1,240”, “38”, “3.2×”. */
export function figureText(value:number|null,measure:Measure|'money',currency:string):string {
 if(value===null) return '—';
 if(measure==='return') return `${number(value,1)}×`;
 const text=number(value,measure==='costPerLead'&&value<100?1:0);
 return (measure==='money'||isMoney(measure))&&currency?`${currency} ${text}`:text;
}
export const channelName=(channel:string)=>{ const key=`channel_${channel}`; return key in en?w(key as Word):channel; };
export const dayText=(day:string,options:Intl.DateTimeFormatOptions={day:'numeric',month:'short'})=>new Intl.DateTimeFormat(locale,{...options,timeZone:'UTC'}).format(new Date(`${day}T12:00:00Z`));
