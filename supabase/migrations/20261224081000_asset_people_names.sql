-- Names of people on assets, handovers and counts must show for the team even
-- though the team cannot read the whole employee table.
create or replace function app.person_name(p_id uuid) returns text
language sql stable security definer set search_path = '' as $$ select full_name from people.employees where id = p_id; $$;
create or replace function app.person_email(p_id uuid) returns text
language sql stable security definer set search_path = '' as $$ select email from people.employees where id = p_id; $$;
revoke execute on function app.person_name(uuid), app.person_email(uuid) from public, anon;
grant execute on function app.person_name(uuid), app.person_email(uuid) to authenticated;

create or replace view public.assets with (security_invoker = on) as
  select a.id, a.code, a.name, a.name_th, a.category, a.site_id, s.name as site_name, a.location, a.make, a.model,
         a.serial_no, a.installed_on, a.criticality, a.status, a.notes, a.updated_at,
         a.group_id, g.code as group_code, g.name as group_name, a.asset_type, a.unit_id, u.name as unit_name,
         a.responsible_id, app.person_name(a.responsible_id) as responsible_name, a.assigned_to, app.person_name(a.assigned_to) as assigned_name, a.details
  from ops.assets a join ops.asset_groups g on g.id = a.group_id
  left join ops.sites s on s.id = a.site_id left join people.units u on u.id = a.unit_id;

-- a person holding an asset can see which group it is in
drop policy read_groups on ops.asset_groups;
create policy read_groups on ops.asset_groups for select to authenticated using (
  app.in_group(id) or exists (select 1 from ops.assets a where a.group_id = asset_groups.id and a.assigned_to = (select app.me())));

create or replace view public.asset_group_members with (security_invoker = on) as
  select m.group_id, m.employee_id, app.person_name(m.employee_id) as full_name, app.person_email(m.employee_id) as email, m.role
  from ops.asset_group_members m;
create or replace view public.asset_handovers with (security_invoker = on) as
  select h.id, h.asset_id, a.code as asset_code, a.name as asset_name, h.from_id, app.person_name(h.from_id) as from_name, h.to_id,
         app.person_name(h.to_id) as to_name, h.note, h.by_id, app.person_name(h.by_id) as by_name, h.created_at, h.status, h.responded_at, h.response
  from ops.asset_handovers h left join ops.assets a on a.id = h.asset_id;
create or replace view public.asset_counts with (security_invoker = on) as
  select c.id, c.ref, c.group_id, g.name as group_name, c.site_id, s.name as site_name, c.title, c.status, cardinality(c.scope) as expected,
         (select count(*) from ops.asset_count_lines l where l.count_id = c.id and l.found) as found,
         (select count(*) from ops.asset_count_lines l where l.count_id = c.id) as checked,
         c.started_by, app.person_name(c.started_by) as started_by_name, c.started_at, c.closed_at, c.close_note
  from ops.asset_counts c join ops.asset_groups g on g.id = c.group_id left join ops.sites s on s.id = c.site_id;
create or replace view public.asset_count_lines with (security_invoker = on) as
  select l.count_id, l.asset_id, a.code as asset_code, a.name as asset_name, l.found, l.condition, l.note, app.person_name(l.by_id) as by_name, l.at
  from ops.asset_count_lines l join ops.assets a on a.id = l.asset_id;

-- active people a group member can hand an asset to, or name as responsible
create or replace function public.asset_people() returns table (id uuid, full_name text, email text, unit_name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (app.is_admin() or exists (select 1 from ops.asset_group_members m where m.employee_id = app.me())) then
    raise exception 'Only asset teams can list people.' using errcode = '42501';
  end if;
  return query select e.id, e.full_name, e.email, u.name from people.employees e left join people.units u on u.id = e.unit_id
    where e.status = 'active' order by e.full_name;
end $$;
revoke execute on function public.asset_people() from public, anon;
grant execute on function public.asset_people() to authenticated;
