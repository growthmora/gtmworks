-- #4439: the browsers people allowed to show their notifications are gtmworks's own rows now (public.push_subscriptions,
-- supabase/migrations/20270814044390_alert_devices.sql), as an Administrator's alerts reach them in a Company without the
-- Plan board. That migration took every row here with it before this version of the Add-on started; the push reads them there.
drop table plan_board.push_subscriptions;
