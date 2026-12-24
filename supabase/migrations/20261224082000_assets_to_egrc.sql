-- Each asset is sent to eGRC's Asset register ('systems') when it is added or changed,
-- the same signed way as units and sites, and again in the nightly resend.
create or replace function app.asset_defaults() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.egrc_id is null then new.egrc_id := 'c' || replace(new.id::text, '-', ''); end if;
  return new;
end $$;
create trigger asset_defaults before insert or update on ops.assets for each row execute function app.asset_defaults();
update ops.assets set egrc_id = 'c' || replace(id::text, '-', '') where egrc_id is null;

create or replace function outbox.asset_record(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('kind', 'asset', 'id', a.egrc_id, 'core_at', app.iso(a.updated_at),
    'fields', jsonb_build_object(
      'ref', a.code, 'name', a.name, 'type', coalesce(a.asset_type, ''),
      'status', case a.status when 'out_of_service' then 'Under repair' when 'retired' then 'Retired' else 'Active' end,
      'unit', coalesce(u.name, ''), 'manufacturer', coalesce(a.make, ''), 'model', coalesce(a.model, ''),
      'serial', coalesce(a.serial_no, ''), 'os', coalesce(a.details ->> 'os', ''),
      'purchased', coalesce(a.details ->> 'purchased', a.installed_on::text, ''),
      'warrantyEnd', coalesce(a.details ->> 'warranty_end', ''), 'eol', coalesce(a.details ->> 'eol', ''),
      'site', coalesce(s.egrc_id, ''), 'siteArea', concat_ws(' · ', nullif(a.details ->> 'floor', ''), nullif(a.location, '')),
      'classification', coalesce(a.details ->> 'classification', ''),
      'hosts', concat_ws(E'\n', nullif(a.details ->> 'hostname', ''), nullif(a.details ->> 'ip', '')),
      'coreGroup', g.name),
    'people', jsonb_build_object(
      'techOwner', jsonb_build_object('core', r.id, 'email', r.email),
      'assignedTo', jsonb_build_object('core', h.id, 'email', h.email)))
  from ops.assets a join ops.asset_groups g on g.id = a.group_id
  left join people.units u on u.id = a.unit_id left join ops.sites s on s.id = a.site_id
  left join people.employees r on r.id = a.responsible_id left join people.employees h on h.id = a.assigned_to
  where a.id = p_id;
$$;

create or replace function outbox.on_asset() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform outbox.push_master(jsonb_build_array(outbox.asset_record(new.id)));
  return null;
end $$;
create trigger to_egrc after insert or update on ops.assets for each row execute function outbox.on_asset();

-- the nightly resend and Admin's "send again" include assets
create or replace function outbox.push_all_master() returns integer
language plpgsql security definer set search_path = '' as $$
declare recs jsonb;
begin
  with recursive tree as (
    select u.id, 0 as depth from people.units u where u.parent_id is null
    union all select c.id, t.depth + 1 from people.units c join tree t on c.parent_id = t.id where t.depth < 20)
  select coalesce(jsonb_agg(outbox.unit_record(id) order by depth), '[]'::jsonb) into recs from tree;
  perform outbox.push_master(recs);
  select coalesce(jsonb_agg(outbox.site_record(id) order by code), '[]'::jsonb) into recs from ops.sites;
  perform outbox.push_master(recs);
  for recs in select jsonb_agg(outbox.asset_record(id) order by code) from (select id, code, (row_number() over (order by code) - 1) / 200 as b from ops.assets) x group by b loop
    perform outbox.push_master(recs);
  end loop;
  return (select count(*) from people.units) + (select count(*) from ops.sites) + (select count(*) from ops.assets);
end $$;

revoke execute on function app.asset_defaults(), outbox.asset_record(uuid), outbox.on_asset(), outbox.push_all_master() from public, anon, authenticated;
