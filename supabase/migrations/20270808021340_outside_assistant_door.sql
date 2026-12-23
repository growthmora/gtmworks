-- #2134: the database's API takes an Outside assistant's token from gtmworks's own /mcp alone (ADR 0051, item 1: what an
-- assistant does is its tools).
--
-- The token names the OAuth client it was issued to (`client_id`), which no person's own sign-in carries. The API asks
-- `check_outside_assistant` before every request (PostgREST's pre-request function, set on its own role here, so it
-- comes and goes with the database and needs no setting of the install). A request with such a token passes when it
-- carries the key this install made for itself, which only the web server's service client reads
-- (lib/outside-assistant-door.mjs) and only /mcp sends. Every other request is answered as before.
create table public.outside_assistant_door (
 only_row boolean primary key default true check (only_row),
 key text not null check (key ~ '^[0-9a-f]{64}$')
);
comment on table public.outside_assistant_door is 'The key /mcp shows the database''s API with an Outside assistant''s token (ADR 0051); one row, made here, read by the server alone.';
alter table public.outside_assistant_door enable row level security;
revoke all on table public.outside_assistant_door from public, anon, authenticated, service_role;
insert into public.outside_assistant_door(key) values (encode(extensions.gen_random_bytes(32), 'hex'));

create function public.outside_assistant_door_key() returns text
language sql stable security definer set search_path = '' as $$
 select key from public.outside_assistant_door;
$$;
revoke all on function public.outside_assistant_door_key() from public, anon, authenticated;
grant execute on function public.outside_assistant_door_key() to service_role;

create function public.check_outside_assistant() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
 if coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'client_id', '') = '' then return; end if;
 -- When the token's own session began, the first thing /mcp asks: an update applies this before its new server starts, and
 -- the earlier one, which sends no key, then answers its assistants "try again" and never "sign in again".
 if current_setting('request.path', true) = '/rpc/outside_assistant_started' then return; end if;
 if (nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-gtmworks-assistant-door')
  is distinct from (select key from public.outside_assistant_door) then
  raise exception 'outsideAssistantDoor' using errcode = '42501';
 end if;
end $$;
-- The API's own roles run it, each before the request it was asked for.
revoke all on function public.check_outside_assistant() from public;
grant execute on function public.check_outside_assistant() to anon, authenticated, service_role;

alter role authenticator set pgrst.db_pre_request = 'public.check_outside_assistant';
notify pgrst, 'reload config';
