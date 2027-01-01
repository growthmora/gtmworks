import { redirect } from 'next/navigation';
import { Auth } from '@/components/paperclip/Auth';
import { named } from '@/lib/bidi';
import { i18n } from '@/lib/i18n.mjs';
import { signedInUser, supabase } from '@/lib/supabase';
import { outsideAssistantRoles } from '@/lib/outside-assistant.mjs';
import { decideOutsideAssistant } from './actions';
import { SettingsReadAgain } from '@/app/settings-read-again';

// The consent screen Supabase Auth sends a person to (#2134, ADR 0051): it names the Outside assistant that asks, says it
// acts as the person with their Role in every Company they belong to, and approves or denies through Auth's own calls.
// A person already signed in comes straight here; a signed-out one signs in and comes back to this same request.
const wordmark = <div className="brand">gtm<span>works</span></div>;

export default async function Consent({ searchParams }: { searchParams: Promise<{ authorization_id?: string; failed?: string }> }) {
 const { t } = i18n();
 const { authorization_id: asked, failed } = await searchParams;
 const authorizationId = asked || '';
 const consent = `/oauth/consent?authorization_id=${encodeURIComponent(authorizationId)}`;
 const { data: { user } } = await signedInUser();
 if (!user) redirect(`/sign-in?next=${encodeURIComponent(consent)}`);
 if (!authorizationId) return <Message title={t('consentInvalidTitle')} body={t('consentInvalid')} />;
 const db = await supabase();
 const { data, error } = await db.auth.oauth.getAuthorizationDetails(authorizationId);
 if (error || !data) return <Message title={t('consentInvalidTitle')} body={t('consentInvalid')} />;
 // Auth answers with the client's redirect URL when this person already consented to these scopes: send them on.
 if (!('authorization_id' in data)) redirect(data.redirect_url);
 const [{ data: person }, roles] = await Promise.all([
  db.from('people').select('name').eq('id', user.id).single(),
  outsideAssistantRoles(db, user.id),
 ]);
 const name = person?.name || user.email || '';
 const redirectHost = hostOf(data.redirect_uri);
 const clientSite = hostOf(data.client.uri);
 // Each Role is said once, over every Company the person holds it in; a Company keeps a line of its own, whatever its name holds.
 const byRole = new Map<string, string[]>();
 for (const { role, company } of roles ?? []) byRole.set(role, [...byRole.get(role) ?? [], company]);
 return <Auth wordmark={wordmark} title={t('consentTitle', data.client.name)} description={named(t, 'consentBody', data.client.name, name)}>
  <div className="mt-6 space-y-4">
   {roles === null
    ? <p role="alert"><span>{t('consentRolesUnread')}</span> <SettingsReadAgain/></p>
    : roles.length === 0
     ? <p>{t('consentNoRoles')}</p>
     : <ul className="space-y-3 text-sm">{[...byRole].map(([role, companies]) => <li key={role}>{t(role)}
       <ul className="mt-1 space-y-1 text-muted-foreground">{companies.map((company, index) => <li key={index}><bdi>{company}</bdi></li>)}</ul></li>)}</ul>}
   {(redirectHost || clientSite) && <div className="space-y-1 text-sm text-muted-foreground">
    {redirectHost && <p>{t('consentSendsBackTo', redirectHost)}</p>}
    {clientSite && <p>{t('consentClientSite', clientSite)}</p>}
   </div>}
   {failed && <p role="alert">{t('consentFailed')}</p>}
   <form action={decideOutsideAssistant} className="consent-act flex gap-2">
    <input type="hidden" name="authorization_id" value={authorizationId}/>
    <button className="btn btn--primary" name="decision" value="approve">{t('approve')}</button>
    <button className="btn btn--secondary" name="decision" value="deny">{t('deny')}</button>
   </form>
  </div>
 </Auth>;
}

const hostOf = (value: string) => { try { return new URL(value).host; } catch { return ''; } };

function Message({ title, body }: { title: string; body: string }) {
 return <Auth wordmark={wordmark} title={title} description={body}><></></Auth>;
}
