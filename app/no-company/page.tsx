import { getI18n } from '@/lib/i18n-server';
import LanguageSettings from '@/app/language-settings';
import { redirect } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { outsideAssistantGrants, outsideAssistantUses } from '@/lib/outside-assistant.mjs';
import { AssistantsWithAccess, type OutsideAssistant } from '@/app/settings-assistants';
import '../settings.css';

export default async function NoCompany() {
 const {t}=await getI18n(); const db=await supabase(); const {data:{user}}=await db.auth.getUser(); if(!user) redirect('/sign-in');
 // A person with no readable Company still signs an Outside assistant in (ADR 0051), so this page keeps the one control
 // that ends it: the grants and their last use, with Revoke.
 const [grants, uses] = await Promise.all([outsideAssistantGrants(db), outsideAssistantUses(db, user.id)]);
 const assistants: OutsideAssistant[] | null = grants === null ? null : grants.map(grant => ({ id: grant.client.id, name: grant.client.name, granted_at: grant.granted_at, last_used_at: uses?.get(grant.client.id) || null }));
 return <main className="panel login"><div className="brand">gtm<span>works</span></div><h1>{t('noCompanyYet')}</h1><p>{t('youAreNotAMemberOfAnyCompany')}</p><LanguageSettings/>
  <div className="gw"><div className="sov sov-inline">{assistants === null ? <p role="alert">{t('settingsAssistantsUnread')}</p> : <AssistantsWithAccess assistants={assistants} usesUnread={uses === null}/>}</div></div>
 </main>;
}
