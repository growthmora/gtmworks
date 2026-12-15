-- #3474: the image a run started an Add-on from, as the install's compose file pinned it (its service's image:). The run
-- that starts it writes it with working (scripts/get.sh addon_requests) or before its start (scripts/install.sh
-- addons_again), and writes its outcome only while the row still names that image, so an older run's done never covers
-- a newer release's failed. Null before a run recorded one.
alter table public.install_addons add column pinned text check (pinned ~ '^[^[:space:]]+$');
comment on column public.install_addons.pinned is 'The image the last run that started this Add-on pinned: its outcome is written only while this is it (#3474).';
