-- #5691: a Routine's alert says which fault it is (#4440): its run failed, its result was not sent, or the Engine paused it.
-- Alerts already raised keep their reason; the worker's next pass gives an open one its own without raising it again.
alter table public.company_alerts drop constraint company_alerts_reason_check,
 add constraint company_alerts_reason_check check (reason in ('quota','signed_out','key_refused','disconnected','failed','unsent','stopped','used','changed'));
