-- #3410: a main build ships the Plan board Add-on of its own commit, and its image names which build it is: the version
-- the updater writes is what the install printed (scripts/install.sh addon_up), X.Y.Z and for a main build the build
-- after it, as 0.4.0 (main a1b2c3d). Nothing else is accepted.
alter table public.install_addons drop constraint install_addons_version_check;
alter table public.install_addons add constraint install_addons_version_check
 check (version ~ '^[0-9]+\.[0-9]+\.[0-9]+( \(main [0-9a-f]{7}\))?$');
