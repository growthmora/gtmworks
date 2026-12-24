import type { ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';

// What an act on many Tasks left as it was, in one line under the board's head: the Tasks by name, the first few of them, and
// how many more. `sentence` is the line with a null character where the names go.
const named=8;
export function LeftLine({sentence,titles,className='work-error'}:{sentence:string,titles:string[],className?:string}) {
 const {t}=useI18n(); const [before,after]=sentence.split('\u0000');
 const names:ReactNode[]=titles.slice(0,named).map((title,n)=><span key={n}>{n>0&&t('boardNamesJoin')}“<bdi>{title}</bdi>”</span>);
 return <p role="alert" className={className}>{before}{names}{titles.length>named&&t('boardNamesMore',titles.length-named)}{after}</p>;
}
