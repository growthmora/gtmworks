-- #3500, the cutover of #3489 (ADR 0023): the previous release's sidebar_view(c) and set_sidebar_view(c, chosen) are
-- taken away now that this release's app answers. They were kept only for that release
-- (20270715034890_sidebar_view_revision.sql); this release reads with sidebar_view_kept(c) and writes with
-- set_sidebar_view(c, chosen, revision) alone (app/api/sidebar/view/route.ts). Until now a Member could still call the
-- 2-argument set_sidebar_view straight through PostgREST and write without a revision, replacing another browser's
-- newer view; now every write names the revision it was built on. Functions only, never a table.
drop function public.sidebar_view(uuid);
drop function public.set_sidebar_view(uuid,jsonb);
