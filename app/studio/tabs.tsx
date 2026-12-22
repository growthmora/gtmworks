import Link from '@/lib/link';
import { w } from './words';

// The Studio's pages, in its head (app/page-frame `tabs`), as the Work page draws its own.
export type StudioView='calendar'|'feed'|'pipeline'|'brand';
const tabs:[StudioView,string][]=[['calendar','studio'],['feed','studio?view=feed'],['pipeline','studio?view=pipeline'],['brand','studio/brand']];
export function StudioTabs({slug,at}:{slug:string,at:StudioView}) {
 return <nav className="work-tabs" aria-label={w('studioTabs')}>{tabs.map(([key,path])=><Link key={key} className="work-tab" href={`/c/${slug}/${path}`} aria-current={at===key?'page':undefined}>{w(`view_${key}`)}</Link>)}</nav>;
}
