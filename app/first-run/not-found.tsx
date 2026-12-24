import { i18n } from '@/lib/i18n.mjs';
import { Auth } from '@/components/paperclip/Auth';
import { Button } from '@/components/paperclip/ui/button';
import Link from '@/lib/link';

// First run closes for good once it is done (setup_is_open), and its page is then not found. Whoever opens the setup link
// again, or sent the form after another tab did, is told that and given the way in: the root opens their Company when
// they are signed in here, else the sign-in page.
export default function SetupDone() {
 const {t}=i18n();
 return <Auth wordmark={<div className="brand">gtm<span>works</span></div>} title={t('setUpGtmworks')}><div className="mt-6 space-y-4">
  <p role="status">{t('setupDone')}</p><Button asChild className="w-full max-md:min-h-11"><Link href="/">{t('signIn')}</Link></Button>
 </div></Auth>;
}
