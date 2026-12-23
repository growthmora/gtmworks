'use client';
import { useI18n } from '@/lib/i18n-client';
import { Button } from '@/components/paperclip/ui/button';

/** What a link's own check came to when the server did not answer it: a dropped connection or the server's own trouble says
 * nothing of the link, so the page never tells its holder that it was used and offers to ask again. */
export const linkUnread=(response:Response)=>response.status>=500;
export function LinkUnchecked({again}:{again:()=>void}) {
 const {t}=useI18n();
 return <div className="mt-6 space-y-4"><p role="alert">{t('linkNotChecked')}</p><Button type="button" className="w-full max-md:min-h-11" onClick={again}>{t('tryAgain')}</Button></div>;
}
