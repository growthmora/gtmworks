-- #4439: an alert reaches the Administrator's phone. The browsers a person allowed to show their notifications were the
-- Plan board Add-on's own rows (plan_board.push_subscriptions, #1377), which an install without the Add-on does not have
-- and which went with a Company's Plan board data. They are about a person, not about a board, so gtmworks keeps them: the
-- same switch and the same browsers, for the Plan board's notifications and for the Administrators' alerts.
-- The address the browser's push service gave (Web Push, RFC 8030) and the keys its messages are encrypted to (RFC 8291).
-- One browser is one person's in a Company: turned on again by another person, it is theirs from then on (`made_at`).
create table public.push_subscriptions (
 company_id uuid not null references public.companies(id) on delete cascade,
 person_id uuid not null references public.people(id) on delete cascade,
 endpoint text not null constraint push_subscriptions_endpoint_check check (endpoint ~ '^https://' and char_length(endpoint)<=2048),
 p256dh text not null constraint push_subscriptions_p256dh_check check (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
 auth text not null constraint push_subscriptions_auth_check check (auth ~ '^[A-Za-z0-9_-]{16,32}$'),
 made_at timestamptz not null default now(),
 primary key (company_id,endpoint)
);
comment on table public.push_subscriptions is 'The browsers a person allowed to show their notifications on their computer or phone, by the browser''s own push: the Plan board''s, and an Administrator''s alerts (#4439).';
create index push_subscriptions_person on public.push_subscriptions(person_id,company_id);
alter table public.push_subscriptions enable row level security;
-- gtmworks reaches it through the functions below only. The Add-on reads a person's browsers to send the Plan board's
-- notifications, and forgets one its push service says is gone: its own Company's alone, as with its other rows.
revoke all on table public.push_subscriptions from public,anon,authenticated,service_role;
grant select,delete on public.push_subscriptions to plan_board;
create policy push_subscriptions_plan_board on public.push_subscriptions for all to plan_board
 using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
 with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid);

-- The browsers already turned on stay on, read one Company at a time in its own transaction setting, as the Add-on's policies
-- ask. The Add-on's own next migration drops its table; an install without the Add-on has none.
do $$ declare one uuid; begin
 if to_regclass('plan_board.push_subscriptions') is null then return; end if;
 for one in select id from public.companies loop
  perform set_config('plan_board.company',one::text,true);
  insert into public.push_subscriptions(company_id,person_id,endpoint,p256dh,auth,made_at)
   select s.company_id,s.person_id,s.endpoint,s.p256dh,s.auth,s.made_at from plan_board.push_subscriptions s
    join public.people p on p.id=s.person_id where s.company_id=one on conflict do nothing;
 end loop;
 perform set_config('plan_board.company','',true);
end $$;

-- A browser turned on by the person signed in to it (`p`), asked by gtmworks's gate alone, which checked who they are, the
-- address and the keys (lib/push-devices.mjs). `renewing` is a page load's: it renews a browser that is already theirs, at
-- the address it had before (`previous`) when the browser made a new one, and never takes one from another person. Answers
-- whether the browser is theirs. The person's standing is held while it is written, so a deletion of their account
-- (delete_my_account) waits for this and then takes the row, or comes first and nothing is written.
create function public.keep_push_subscription(c uuid, p uuid, address text, browser_key text, browser_auth text, renewing boolean, previous text) returns boolean
 language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.members where company_id=c and person_id=p and removed_at is null for share;
 if not found then
  perform 1 from public.company_guests where company_id=c and person_id=p and removed_at is null for share;
  if not found then return false; end if;
 end if;
 if not renewing then
  insert into public.push_subscriptions(company_id,person_id,endpoint,p256dh,auth) values (c,p,address,browser_key,browser_auth)
   on conflict (company_id,endpoint) do update set person_id=excluded.person_id,p256dh=excluded.p256dh,auth=excluded.auth,made_at=now();
  return true;
 end if;
 -- When it was given to them stays: a reload gives nothing anew. Made again at a new address, it is given to them now.
 update public.push_subscriptions set p256dh=browser_key,auth=browser_auth where company_id=c and person_id=p and endpoint=address;
 if found then return true; end if;
 if previous is null or previous=address or exists(select 1 from public.push_subscriptions where company_id=c and endpoint=address) then return false; end if;
 update public.push_subscriptions set endpoint=address,p256dh=browser_key,auth=browser_auth,made_at=now() where company_id=c and person_id=p and endpoint=previous;
 return found;
end $$;
revoke all on function public.keep_push_subscription(uuid,uuid,text,text,text,boolean,text) from public,anon,authenticated;
grant execute on function public.keep_push_subscription(uuid,uuid,text,text,text,boolean,text) to service_role;

-- A person's browser forgotten: turned off by them, gone at its push service (`browser_key`, only the subscription sent to),
-- or left by them, named by the push that reached it (`made`, microseconds, only that registration). Answers whether a row went.
create function public.drop_push_subscription(c uuid, p uuid, address text, made bigint default null, browser_key text default null) returns boolean
 language plpgsql security definer set search_path='' as $$
begin
 delete from public.push_subscriptions s where s.company_id=c and s.person_id=p and s.endpoint=address
  and (made is null or (extract(epoch from s.made_at)*1000000)::bigint=made) and (browser_key is null or s.p256dh=browser_key);
 return found;
end $$;
revoke all on function public.drop_push_subscription(uuid,uuid,text,bigint,text) from public,anon,authenticated;
grant execute on function public.drop_push_subscription(uuid,uuid,text,bigint,text) to service_role;

-- Whether the person asking turned notifications on in any browser for a Company: the bell tells an Administrator with none.
create function public.has_push_subscription(c uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.push_subscriptions where company_id=c and person_id=auth.uid());
$$;
revoke all on function public.has_push_subscription(uuid) from public,anon,service_role;
grant execute on function public.has_push_subscription(uuid) to authenticated;

-- An alert is sent to the Administrators' browsers once: `sent_at` is when the worker was done sending it, whether or not
-- anyone had a browser on. The ones open before this began are not sent now.
alter table public.company_alerts add column sent_at timestamptz;
update public.company_alerts set sent_at=now();
-- The open alerts still to send, each with the browsers its Company's Administrators have on now: who is one is asked each
-- time, so a person who stopped being one is sent nothing.
create function public.company_alerts_to_send() returns table(id uuid, company_id uuid, slug text, company text, kind text, subject text, reason text, names text[], raised_at timestamptz, browsers jsonb)
 language sql stable security definer set search_path='' as $$
 select a.id,a.company_id,c.slug,c.name,a.kind,a.subject,a.reason,a.names,a.raised_at,
  coalesce((select jsonb_agg(jsonb_build_object('person',s.person_id,'endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth,
     'made',(extract(epoch from s.made_at)*1000000)::bigint::text) order by s.person_id,s.endpoint)
   from public.push_subscriptions s join public.members m on m.company_id=s.company_id and m.person_id=s.person_id
   where s.company_id=a.company_id and m.removed_at is null and m.role='owner'),'[]'::jsonb)
 from public.company_alerts a join public.companies c on c.id=a.company_id
 where a.ended_at is null and a.sent_at is null order by a.raised_at,a.id;
$$;
revoke all on function public.company_alerts_to_send() from public,anon,authenticated;
grant execute on function public.company_alerts_to_send() to service_role;
create function public.company_alert_sent(alert uuid) returns void language sql security definer set search_path='' as $$
 update public.company_alerts set sent_at=now() where id=alert and sent_at is null;
$$;
revoke all on function public.company_alert_sent(uuid) from public,anon,authenticated;
grant execute on function public.company_alert_sent(uuid) to service_role;

-- Deleting one's account forgets one's browsers here: the row of public.people stays, so nothing else would.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
 if me is null then raise exception 'not signed in' using errcode = '28000'; end if;
 perform 1 from auth.users where id = me for no key update;
 update public.members set removed_at = now() where person_id = me and removed_at is null;
 update public.company_guests set removed_at = now() where person_id = me and removed_at is null;
 if exists(select 1 from public.install_owner where person_id = me) then raise exception 'install owner cannot be removed' using errcode = 'P0001'; end if;
 delete from public.screen_notes where person_id = me;
 delete from public.push_subscriptions where person_id = me;
 update public.people set username = null, bio = null where id = me;
 update auth.users set banned_until = '2999-12-31 00:00:00+00' where id = me;
 insert into public.addon_person_erasures(person_id, addon, companies)
  select me, a.addon, array(select company_id from public.members where person_id = me
   union select company_id from public.company_guests where person_id = me order by 1)
  from public.install_addons a
  on conflict (addon, person_id) where erased_at is null do nothing;
end $$;
