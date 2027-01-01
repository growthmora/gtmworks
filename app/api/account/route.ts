import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { forgetOwnerMarks, markProfiles } from '@/lib/owner-marks.mjs';
import { logActionFailure } from '@/lib/diagnostics.mjs';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { compareNames } from '@/lib/arabic-search.mjs';

// A person's own account, for the Plan board's Account and Switch accounts pages (#2583): the email they signed in with and
// the Companies they belong to (GET), and the removal of the account (DELETE). The request runs as the signed-in person, so
// what is read is what their own session may read. Removing is a Member's removal for every Company the person is in
// (public.delete_my_account, one transaction): the database refuses it while the person is the last Administrator of a
// Company or the install's owner, and then nothing changes. The same transaction closes their sign-in (a banned identity,
// as a legacy role agent's is, since other rows still name it) and after it their sessions end, so the same email and
// password open nothing.
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
/** What the database says when the person is a Company's last Administrator (guard_member). */
const lastOwnerMessage = 'last owner cannot be removed or demoted';
/** What the database says when the person is the install's owner: `gtmworks install-owner` on the server hands it on first (#2685). */
const installOwnerMessage = 'install owner cannot be removed';

/** The Companies the person belongs to, by name, as their session reads them. */
async function companiesOf(db: Awaited<ReturnType<typeof supabase>>, person: string) {
 const { data: members, error } = await db.from('members').select('company_id,role,companies(slug,name)').eq('person_id', person).is('removed_at', null);
 if (error || !members) return null;
 const rows = members.map(row => {
  const company = Array.isArray(row.companies) ? row.companies[0] : row.companies;
  return { id: row.company_id as string, role: row.role as string, slug: String(company?.slug ?? ''), name: String(company?.name ?? '') };
 }).filter(row => row.slug);
 return rows.sort((a, b) => compareNames(a.name, b.name));
}

export async function GET() {
 try {
  const db = await supabase();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return reply({ error: 'signedOut' }, 401);
  const allowed = await routePermission(db, 'app/api/account/route.ts', 'GET', null, user.id);
  if (allowed !== 'allowed') return reply({ error: 'notAllowed' }, allowed === 'failed' ? 503 : 403);
  const companies = await companiesOf(db, user.id);
  if (!companies) return reply({ error: 'accountReadFailed' }, 500);
  // The Companies whose Plan board they are a Guest of count too: they switch to those boards as a Member does to theirs.
  const { data: guestOf, error: guestError } = await db.rpc('guest_companies');
  if (guestError) return reply({ error: 'accountReadFailed' }, 500);
  const guest = (Array.isArray(guestOf) ? guestOf : []).map((row: { slug: string; name: string }) => ({ slug: String(row.slug), name: String(row.name) }));
  const seen = new Set(companies.map(row => row.slug));
  const all = [...companies.map(({ slug, name }) => ({ slug, name })), ...guest.filter(row => !seen.has(row.slug))].sort((a, b) => compareNames(a.name, b.name));
  return reply({ email: user.email ?? '', companies: all });
 } catch { return reply({ error: 'accountReadFailed' }, 500); }
}

export async function DELETE(request: NextRequest) {
 try {
  const db = await supabase();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return reply({ error: 'signedOut' }, 401);
  const allowed = await routePermission(db, 'app/api/account/route.ts', 'DELETE', null, user.id);
  if (allowed !== 'allowed') return reply({ error: 'notAllowed' }, allowed === 'failed' ? 503 : 403);
  if (crossSiteWrite(request.headers)) return reply({ error: 'notAllowed' }, 403);
  const before = await companiesOf(db, user.id);
  if (!before) return reply({ error: 'accountDeleteFailed' }, 500);
  // The Agent profiles an Administrator's or a Manager's marks sit on are read now, while they can still read them: the removal below
  // takes the Company's Agents out of their sight.
  const profiles = new Map<string, string[] | null>();
  for (const company of before.filter(row => roleAtLeast(row.role, 'manager'))) profiles.set(company.id, await markProfiles(db, company.id));
  const { error } = await db.rpc('delete_my_account');
  if (error) {
   if (error.message?.includes(installOwnerMessage)) return reply({ error: 'installOwner' }, 409);
   if (!error.message?.includes(lastOwnerMessage)) { logActionFailure('deleteAccount', { code: error.code, message: 'delete_my_account refused' }); return reply({ error: 'accountDeleteFailed' }, 500); }
   // The Companies the person alone administers, named in the refusal so they know whom to make an Administrator first.
   // Read again now (#3155): a Company that named the person while the deletion waited on their lock was not in the list
   // read before it, and the refusal can be for that Company. If the read fails, the earlier list still names the ones it
   // knew.
   const current = await companiesOf(db, user.id) ?? before;
   const sole: string[] = [];
   for (const company of current.filter(row => roleAtLeast(row.role, 'owner'))) {
    const { count } = await db.from('members').select('person_id', { count: 'exact', head: true }).eq('company_id', company.id).eq('role', 'owner').is('removed_at', null);
    if ((count ?? 0) <= 1) sole.push(company.name);
   }
   return reply({ error: 'lastOwner', companies: sole }, 409);
  }
  // A person who was an Administrator or a Manager has every mark of theirs taken off the Agents' plugins, as a Member's removal does
  // (app/member-actions.ts): the removal is saved by now, so a cleanup that throws is logged and the removal still stands.
  for (const company of before.filter(row => roleAtLeast(row.role, 'manager'))) {
   try {
    const forgotten = await forgetOwnerMarks(db, { company: company.id, person: user.id, profiles: profiles.get(company.id) ?? null });
    if (forgotten.state !== 'forgotten') logActionFailure('deleteAccount', new Error(`Owner marks not taken off the Agents' plugins: ${forgotten.state}`));
   } catch (cleanupError) { logActionFailure('deleteAccount', cleanupError); }
  }
  // Their photo goes too (#3418), as their username and bio did: no Company draws it any more, and its file leaves the
  // bucket. The account is closed by now, so a failure is logged and the deletion still stands.
  try {
   const { data: photo, error: photoError } = await db.rpc('set_photo', { chosen_photo: null });
   if (photoError) logActionFailure('deleteAccount', photoError);
   else if (typeof photo === 'string' && photo) {
    const { error: removeError } = await db.storage.from('profile-photos').remove([photo]);
    if (removeError) logActionFailure('deleteAccount', removeError);
   }
  } catch (photoError) { logActionFailure('deleteAccount', photoError); }
  // Every session of theirs ends (this browser's included). The sign-in is closed by now, so a failed end is logged and
  // every refresh of a session is refused anyway.
  const ended = await db.auth.signOut({ scope: 'global' });
  if (ended.error) logActionFailure('deleteAccount', ended.error);
  return reply({ deleted: true });
 } catch { return reply({ error: 'accountDeleteFailed' }, 500); }
}
