'use client';
import { useState, useTransition } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { locale } from '@/lib/i18n.mjs';
import { dateFormatter } from '@/lib/activity-log.mjs';
import { ReaderLine } from './agent-made';
import { revokeCompanyOutsideAssistant, revokeOutsideAssistant } from './outside-assistant-actions';
import { useSettingsRedraw } from './settings-redraw';
import { SettingsReadAgain } from './settings-read-again';
import { focusBack, whileSaving } from './while-saving';

// A revoked grant takes its row and its button with it: the keyboard goes on to the next row's Revoke, or the one before
// it, or else the section.
function afterRevoke(button: HTMLButtonElement) {
 const row = button.closest('.panel-row'), section = button.closest<HTMLElement>('section');
 const next = (row?.nextElementSibling ?? row?.previousElementSibling)?.querySelector('button') ?? section;
 return () => focusBack(next, row);
}

// The day of a grant or a last use, in the reader's own zone (#4660).
const day = (at: string | number, zone: string | undefined) => dateFormatter(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: zone }).format(new Date(at));

// The account page's Outside assistants (#2134, ADR 0051): each grant's name, when it was granted and when it last acted,
// with Revoke. The server read the grants from Supabase Auth and the last use from gtmworks's own row; a successful revoke
// reads the page again, so the row leaves at once. A Viewer sees no set-up line for an assistant they cannot write with
// (#3995), while a grant they already hold stays revocable.
export type OutsideAssistant = { id: string; name: string; granted_at: string; last_used_at: string | null };

export function AssistantsWithAccess({ assistants, usesUnread = false, canSetUp = true }: { assistants: OutsideAssistant[]; usesUnread?: boolean; canSetUp?: boolean }) {
 const { t } = useI18n();
 const redraw = useSettingsRedraw();
 const [pending, startTransition] = useTransition();
 const [error, setError] = useState('');
 const used = (assistant: OutsideAssistant) => assistant.last_used_at
  ? <ReaderLine at={assistant.last_used_at} words={date => t('settingsAssistantLastUsed', date)} format={day}/>
  : usesUnread ? t('settingsAssistantLastUsedUnknown') : t('settingsAssistantNeverUsed');
 if (!canSetUp && assistants.length === 0) return null;
 return <section className="dp-sec" aria-labelledby="sov-assistants" tabIndex={-1}>
  <h4 className="dp-label" id="sov-assistants">{t('settingsAssistants')}</h4>
  <div className="panel-card">
   {assistants.length === 0
    ? <p className="panel-empty">{t('settingsAssistantsNone')}</p>
    : assistants.map(assistant => <div className="panel-row" key={assistant.id}>
     <span className="panel-row__text">
      <span className="panel-row__t"><bdi>{assistant.name}</bdi></span>
      <span className="panel-row__d"><ReaderLine at={assistant.granted_at} words={date => t('settingsAssistantGranted', date)} format={day}/> · {used(assistant)}</span>
     </span>
     <button type="button" className="btn btn--secondary btn--sm" {...whileSaving(pending)} aria-label={t('settingsAssistantRevokeNamed', assistant.name)}
      onClick={event => { const goOn = afterRevoke(event.currentTarget); if (!pending) startTransition(async () => { setError(''); const failure = await revokeOutsideAssistant(assistant.id).catch(() => 'settingsAssistantFailed'); if (failure) setError(failure); else { goOn(); redraw.inPlace(); } }); }}>
      {t('settingsAssistantRevoke')}
     </button>
    </div>)}
   {error && <p className="set-err" role="alert">{t(error)}</p>}
  </div>
 </section>;
}

// An Administrator's list of their Company's Members' Outside assistants (#2140, ADR 0051): each assistant's name, the
// Member it acts for, when it was granted and when it last acted, with Revoke. Only the Members section of an
// Administrator draws it; the database function refuses anyone else, so a list that could not be read says so, never
// "none". A successful revoke reads the page again, so the row leaves at once.
export type CompanyAssistant = { person_id: string; person_name: string; client_id: string; assistant_name: string; granted_at: string; last_used_at: string | null };

export function CompanyAssistants({ company, assistants }: { company: string; assistants: CompanyAssistant[] | null }) {
 const { t } = useI18n();
 const redraw = useSettingsRedraw();
 const [pending, startTransition] = useTransition();
 const [error, setError] = useState('');
 const used = (assistant: CompanyAssistant) => assistant.last_used_at
  ? <ReaderLine at={assistant.last_used_at} words={date => t('settingsAssistantLastUsed', date)} format={day}/>
  : t('settingsAssistantNeverUsed');
 return <section className="dp-sec" aria-labelledby="sov-company-assistants" tabIndex={-1}>
  <h4 className="dp-label" id="sov-company-assistants">{t('settingsCompanyAssistants')}</h4>
  <div className="panel-card">
   {assistants === null
    ? <p className="panel-empty" role="alert">{t('settingsCompanyAssistantsUnread')} <SettingsReadAgain/></p>
    : assistants.length === 0
    ? <p className="panel-empty">{t('settingsCompanyAssistantsNone')}</p>
    : assistants.map(assistant => <div className="panel-row" key={`${assistant.person_id}:${assistant.client_id}`}>
     <span className="panel-row__text">
      <span className="panel-row__t"><bdi>{assistant.assistant_name}</bdi></span>
      <span className="panel-row__d">{t('settingsCompanyAssistantFor', assistant.person_name)} · <ReaderLine at={assistant.granted_at} words={date => t('settingsAssistantGranted', date)} format={day}/> · {used(assistant)}</span>
     </span>
     <button type="button" className="btn btn--secondary btn--sm" {...whileSaving(pending)} aria-label={t('settingsCompanyAssistantRevokeNamed', assistant.assistant_name, assistant.person_name)}
      onClick={event => { const goOn = afterRevoke(event.currentTarget); if (!pending) startTransition(async () => { setError(''); const failure = await revokeCompanyOutsideAssistant(company, assistant.person_id, assistant.client_id, assistant.granted_at).catch(() => 'settingsAssistantFailed'); if (failure) setError(failure); else { goOn(); redraw.inPlace(); } }); }}>
      {t('settingsAssistantRevoke')}
     </button>
    </div>)}
   {error && <p className="set-err" role="alert">{t(error)}</p>}
  </div>
 </section>;
}
