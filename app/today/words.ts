import en from '@/lib/messages/today.en.json';
// Today's words (lab), its own catalogue, so no other page loads them.
export type Word=keyof typeof en;
export const w=(key:Word,...values:(string|number)[])=>(en[key] as string).replace(/\{(\d+)\}/g,(_,at)=>String(values[Number(at)]??''));
export const locale='en-GB-u-nu-latn';
/** A count's words: `<key>One` for one, `<key>None` for none where there is one, else `<key>Many`. */
export const wn=(key:string,count:number,...values:(string|number)[])=>w(`${key}${count===1?'One':count===0&&`${key}None` in en?'None':'Many'}` as Word,count,...values);
