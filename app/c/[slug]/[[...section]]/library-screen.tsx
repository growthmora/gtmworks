import { i18n } from '@/lib/i18n.mjs';
import Page from '@/app/page-frame';
import Library from './library';

/** The Library drawn from its read, by its page and by the Device app (device/screens.tsx). */
export function LibraryView({slug,data}:{slug:string,data:{company:string}}) {
 const {t}=i18n();
 return <Page title={t('library')}><main className="content"><Library key={data.company} slug={slug}/></main></Page>;
}
