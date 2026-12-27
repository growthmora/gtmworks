import Link from '@/lib/link';
import { named } from '@/lib/bidi';
import { TabName } from '@/app/tab-name';
import { i18n } from '@/lib/i18n.mjs';
import { redirect } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { outsideAssistantGrants, outsideAssistantUses } from '@/lib/outside-assistant.mjs';
import { AssistantsWithAccess, type OutsideAssistant } from '@/app/settings-assistants';
import { SettingsReadAgain } from '@/app/settings-read-again';
import { SignOutHere } from './sign-out';
import '../settings.css';

export default async function NoCompany({searchParams}:{searchParams:Promise<{removed?:string}>}) {
 const {t}=i18n(); const {removed}=await searchParams; const db=await supabase(); const {data:{user}}=await db.auth.getUser(); if(!user) redirect('/sign-in');
 // A person with no readable Company still signs an Outside assistant in (ADR 0051), so this page keeps the one control
 // that ends it: the grants and their last use, with Revoke.
 const [grants, uses] = await Promise.all([outsideAssistantGrants(db), outsideAssistantUses(db, user.id)]);
 const assistants: OutsideAssistant[] | null = grants === null ? null : grants.map(grant => ({ id: grant.client.id, name: grant.client.name, granted_at: grant.granted_at, last_used_at: uses?.get(grant.client.id) || null }));
 const removedName=typeof removed==='string'&&removed.trim()?removed.trim():await db.rpc('removed_company',{target_slug:null}).then(({data,error})=>!error&&typeof data==='string'&&data?data:null,()=>null);
 return <main className="panel login"><TabName name={removedName?t('removedFromCompany',removedName):t('noCompanyYet')}/><div className="brand">gtm<span>works</span></div>
  {removedName?<><h1>{named(t,'removedFromCompany',removedName)}</h1><p>{t('removedFromCompanyHint')}</p></>:<><h1>{t('noCompanyYet')}</h1><p>{t('youAreNotAMemberOfAnyCompany')}</p></>}
  <div className="gw"><div className="sov sov-inline"><p className="no-company-act"><SignOutHere/><Link className="link-btn" href="/">{t('home')}</Link></p>{assistants === null ? <p role="alert">{t('settingsAssistantsUnread')} <SettingsReadAgain/></p> : <AssistantsWithAccess assistants={assistants} usesUnread={uses === null} canSetUp={false}/>}</div></div>
 </main>;
}
