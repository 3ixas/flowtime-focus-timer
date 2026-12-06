-- One scheduled Alert of each kind per person, held by the database: two
-- windows asking at once can't both schedule one (and send twice).
drop index public.alerts_scheduled;
create unique index alerts_one_scheduled on public.alerts (user_id, kind) where status = 'scheduled';
