import Link from '@/lib/link';
import { w } from './words';

// The Studio's pages, in its head (app/page-frame `tabs`), as the Work page draws its own.
export function StudioTabs({slug,at}:{slug:string,at:'brand'}) {
 return <nav className="work-tabs" aria-label={w('studioTabs')}><Link className="work-tab" href={`/c/${slug}/studio/brand`} aria-current={at==='brand'?'page':undefined}>{w('brand')}</Link></nav>;
}
