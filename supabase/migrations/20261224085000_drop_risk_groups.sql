-- The user said delete (Dec 24 06:00): asset groups for risk assessment live only in eGRC now.
drop view if exists public.risk_groups;
drop function if exists public.risk_group_save(jsonb);
drop function if exists outbox.on_risk_group();
drop function if exists outbox.risk_group_record(uuid);
drop table if exists ops.risk_groups;
drop function if exists app.risk_group_defaults();
