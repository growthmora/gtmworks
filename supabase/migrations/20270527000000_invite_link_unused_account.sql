-- #966: ending an email invitation (#953) leaves the Auth account it made: email not confirmed, no password, never signed
-- in. An Invite link's create-account step meets that email as taken, and the person has no way in with it. The server
-- now asks whether the email's account is such an unused shell and, when it is, takes it over (sets the typed password and
-- confirms the email through Auth's own admin call) instead of refusing. Nothing is deleted. Any other account keeps its
-- refusal and its sign-in path. Only the server's role calls either function; the test is never made from a client value.

-- The account counts as unused only when every one of these holds: the email is not confirmed, it has no password, it has
-- never signed in, it belongs to no Company (no Member row, active or removed), and it has no identity but its email one.
create function public.invite_link_unused_account(account_email text) returns uuid
 language sql stable security definer
 set search_path to ''
as $$
 select u.id from auth.users u
 where lower(u.email)=lower(btrim(account_email))
  and u.email_confirmed_at is null and coalesce(u.encrypted_password,'')='' and u.last_sign_in_at is null
  and u.phone_confirmed_at is null and u.deleted_at is null and not u.is_sso_user and not u.is_anonymous
  and not exists(select 1 from public.members m where m.person_id=u.id)
  and not exists(select 1 from auth.identities i where i.user_id=u.id and i.provider<>'email')
 limit 1;
$$;

-- When the link's claim fails after the takeover, the account goes back to unused: no password, email not confirmed, and
-- not marked verified in its metadata as Auth's confirm marks it. The ended invitation's emailed token, which the takeover
-- cleared, stays cleared: that invitation is over. It touches only an account that is still in no Company and has never
-- signed in, so no account anyone uses is changed. It answers whether it put the account back.
create function public.invite_link_release_account(person uuid) returns boolean
 language sql security definer
 set search_path to ''
as $$
 with released as (update auth.users u set encrypted_password='',email_confirmed_at=null,
  raw_user_meta_data=case when u.raw_user_meta_data->'email_verified'='true'::jsonb then u.raw_user_meta_data-'email_verified' else u.raw_user_meta_data end
 where u.id=person and u.last_sign_in_at is null
  and not exists(select 1 from public.members m where m.person_id=u.id)
  and not exists(select 1 from auth.identities i where i.user_id=u.id and i.provider<>'email')
  returning 1)
 select exists(select 1 from released);
$$;

revoke all on function public.invite_link_unused_account(text) from public, anon, authenticated;
revoke all on function public.invite_link_release_account(uuid) from public, anon, authenticated;
grant execute on function public.invite_link_unused_account(text) to service_role;
grant execute on function public.invite_link_release_account(uuid) to service_role;
