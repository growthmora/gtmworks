-- #3168, the cutover (ADR 0023): the request function the previous release's route calls is taken away now that this
-- release's app and worker answer, and its one call that answers the state with the attempt and generation is the only
-- way to record a request (20270710031680_update_attempt_identity.sql). A function only, never a table.
drop function public.request_install_update();
