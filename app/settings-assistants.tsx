'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { revokeOutsideAssistant } from './outside-assistant-actions';

// The account page's Outside assistants (#2134, ADR 0051): each grant's name, when it was granted and when it last acted,
// with Revoke. The server read the grants from Supabase Auth and the last use from gtmworks's own row; a successful revoke
// reads the page again, so the row leaves at once.
export type OutsideAssistant = { id: string; name: string; granted_at: string; last_used_at: string | null };

export function AssistantsWithAccess({ assistants, usesUnread = false }: { assistants: OutsideAssistant[]; usesUnread?: boolean }) {
 const { t, locale } = useI18n();
 const router = useRouter();
 const [pending, startTransition] = useTransition();
 const [error, setError] = useState('');
 const day = (value: string) => new Date(value).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' });
 const used = (assistant: OutsideAssistant) => assistant.last_used_at
  ? t('settingsAssistantLastUsed', day(assistant.last_used_at))
  : usesUnread ? t('settingsAssistantLastUsedUnknown') : t('settingsAssistantNeverUsed');
 return <section className="dp-sec" aria-labelledby="sov-assistants">
  <h4 className="dp-label" id="sov-assistants">{t('settingsAssistants')}</h4>
  <div className="panel-card">
   {assistants.length === 0
    ? <p className="panel-empty">{t('settingsAssistantsNone')}</p>
    : assistants.map(assistant => <div className="panel-row" key={assistant.id}>
     <span className="panel-row__text">
      <span className="panel-row__t"><bdi>{assistant.name}</bdi></span>
      <span className="panel-row__d">{t('settingsAssistantGranted', day(assistant.granted_at))} · {used(assistant)}</span>
     </span>
     <button type="button" className="btn btn--secondary btn--sm" disabled={pending} aria-label={t('settingsAssistantRevokeNamed', assistant.name)}
      onClick={() => startTransition(async () => { setError(''); const failure = await revokeOutsideAssistant(assistant.id); if (failure) setError(failure); else router.refresh(); })}>
      {t('settingsAssistantRevoke')}
     </button>
    </div>)}
   {error && <p className="set-err" role="alert">{t(error)}</p>}
  </div>
 </section>;
}
