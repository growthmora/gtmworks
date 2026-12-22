-- #99206: what Today draws from gtmworks, in one read named by the Company's address (lab): its Brand, its posts and its
-- figures. The page the app opens on asks for it beside the sign-in check, before the Company's id is known, so it waits
-- for one round of reads and not two (#3672). Nothing for a person who is no Member: each part says so itself.
create or replace function public.today_read(s text) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('company',c.id,'brand',public.brand_read(c.id),'posts',public.posts_read(c.id),'results',public.results_read(c.id,null))
 from public.companies c where c.slug=s;
$$;
revoke all on function public.today_read(text) from public, anon, authenticated, service_role;
grant execute on function public.today_read(text) to authenticated;
