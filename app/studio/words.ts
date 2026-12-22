import en from '@/lib/messages/studio.en.json';
// The Studio's own words (lib/messages/studio.en.json), kept out of the catalogue every page of gtmworks loads.
export type Word=keyof typeof en;
export const w=(key:Word,...values:(string|number)[])=>(en[key] as string).replace(/\{(\d+)\}/g,(_,at)=>String(values[Number(at)]??''));
/** A counted sentence: `<key>One` for one, `<key>Many` for any other count, the count its first value. */
export const wn=(key:string,count:number,...values:(string|number)[])=>w(`${key}${count===1?'One':'Many'}` as Word,count,...values);
export const locale='en-GB-u-nu-latn';
