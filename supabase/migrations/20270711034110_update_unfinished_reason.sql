-- #3411: an update whose migrations may have run before an Engine failed to start leaves the install on the new release's
-- files while the release from before serves. The updater now finishes it by itself (in the next quiet hour, or when
-- Update now is pressed), and the failed row says so with its own reason code, so the install owner's updates window
-- tells them it will finish rather than send them to the server.
alter table public.install_updates drop constraint install_updates_reason_check;
alter table public.install_updates add constraint install_updates_reason_check
 check(reason in ('space','interrupted','unfinished'));
