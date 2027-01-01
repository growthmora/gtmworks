import { i18n } from '@/lib/i18n.mjs';
import Page from '@/app/page-frame';
import Home from './home';
import type { HomeScreen } from './home-read';

/** Home drawn from its read, by its page and by the Device app (device/screens.tsx). */
export function HomeView({slug,data}:{slug:string,data:HomeScreen}) {
 return <Page title={i18n().t('home')}><main className="content"><Home slug={slug} home={data}/></main></Page>;
}
