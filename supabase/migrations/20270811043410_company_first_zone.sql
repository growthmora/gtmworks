-- #4341: the time zone of the browser that made a Company, held only until the worker has made the Company's main profile
-- in its Engine and given it there (lib/first-zone.mjs), then cleared. From then on the zone is that profile's own.
alter table public.companies add column first_zone text
 constraint companies_first_zone_check check (first_zone ~ '^[A-Za-z0-9_+/-]{1,64}$');
