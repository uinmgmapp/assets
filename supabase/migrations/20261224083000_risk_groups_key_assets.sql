-- =====================================================================
-- What eGRC receives from the Assets platform (user's "Yes, set it up", Dec 24):
--   * risk groups: named bundles of asset types per team (for risk assessment),
--     with counts, read only in eGRC's Asset groups;
--   * only the individual assets marked critical or holding personal data,
--     read only in eGRC's Asset register; others are removed there;
--   * for leavers: how many assets they still hold.
-- A third team group, Applications and data, holds applications and data stores (IT).
-- =====================================================================

alter table ops.assets drop constraint assets_criticality_check;
alter table ops.assets add constraint assets_criticality_check check (criticality in ('low', 'medium', 'high', 'critical'));
alter table ops.assets add column holds_pd boolean not null default false;

insert into ops.asset_groups (code, name, name_th, types, fields) values
 ('APP', 'Applications and data', 'แอปพลิเคชันและข้อมูล',
  array['Business application', 'SaaS service', 'Database', 'File share', 'Data store', 'Website or API', 'Other'],
  '[{"key":"hosting","label":"Hosting","label_th":"การโฮสต์","kind":"choice","options":["On-premises","Private cloud","Public cloud (IaaS/PaaS)","SaaS","Hybrid","Third-party managed"]},
    {"key":"vendor","label":"Vendor / provider","label_th":"ผู้ให้บริการ","kind":"text"},
    {"key":"environment","label":"Environment","label_th":"สภาพแวดล้อม","kind":"choice","options":["Production","Test","Development","DR"]},
    {"key":"internet_facing","label":"Internet-facing","label_th":"เปิดสู่อินเทอร์เน็ต","kind":"choice","options":["Yes","No"]},
    {"key":"data_location","label":"Data location (country)","label_th":"ประเทศที่เก็บข้อมูล","kind":"text"},
    {"key":"url","label":"Address (URL)","label_th":"ที่อยู่ (URL)","kind":"text"},
    {"key":"classification","label":"Data classification","label_th":"ชั้นความลับข้อมูล","kind":"choice","options":["Public","Internal","Confidential","Restricted"]},
    {"key":"business_owner","label":"Business owner","label_th":"เจ้าของด้านธุรกิจ","kind":"person"},
    {"key":"contract_end","label":"Contract or licence end","label_th":"สิ้นสุดสัญญาหรือไลเซนส์","kind":"date"}]');
-- the IT team looks after it
insert into ops.asset_group_members (group_id, employee_id, role)
select (select id from ops.asset_groups where code = 'APP'), m.employee_id, m.role
  from ops.asset_group_members m where m.group_id = (select id from ops.asset_groups where code = 'IT')
on conflict do nothing;

-- ---------- risk groups ----------
create table ops.risk_groups (
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null references ops.asset_groups(id),
  code        text not null unique check (code ~ '^[A-Z0-9-]{2,20}$'),
  name        text not null,
  name_th     text,
  description text,
  types       text[] not null default '{}',
  owner_id    uuid references people.employees(id) on delete set null,
  unit_id     uuid references people.units(id) on delete set null,
  active      boolean not null default true,
  egrc_id     text unique,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index on ops.risk_groups (group_id);
create index on ops.risk_groups (owner_id);
create index on ops.risk_groups (unit_id);
create index on ops.assets (group_id, asset_type);

create or replace function app.risk_group_defaults() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.egrc_id is null then new.egrc_id := 'c' || replace(new.id::text, '-', ''); end if;
  new.updated_at := now();
  return new;
end $$;
create trigger risk_group_defaults before insert or update on ops.risk_groups for each row execute function app.risk_group_defaults();
create trigger track after insert or update or delete on ops.risk_groups for each row execute function audit.track();

insert into ops.risk_groups (group_id, code, name, name_th, types) values
 ((select id from ops.asset_groups where code = 'IT'), 'IT-EUD', 'End-user devices', 'อุปกรณ์ผู้ใช้งาน', array['Laptop', 'Desktop', 'Monitor', 'Mobile phone', 'Tablet', 'Printer']),
 ((select id from ops.asset_groups where code = 'IT'), 'IT-INFRA', 'Servers and network', 'เซิร์ฟเวอร์และเครือข่าย', array['Server', 'Network device', 'Storage']),
 ((select id from ops.asset_groups where code = 'IT'), 'IT-LIC', 'Software licences', 'ไลเซนส์ซอฟต์แวร์', array['Software licence']),
 ((select id from ops.asset_groups where code = 'GA'), 'GA-ME', 'Building M&E', 'ระบบงานอาคาร (M&E)', array['Air conditioner', 'Generator', 'UPS', 'Electrical panel', 'Lift', 'Pump']),
 ((select id from ops.asset_groups where code = 'GA'), 'GA-SAFE', 'Safety and security', 'ความปลอดภัยและรักษาความปลอดภัย', array['Fire equipment', 'CCTV', 'Access control']),
 ((select id from ops.asset_groups where code = 'GA'), 'GA-FURN', 'Furniture and vehicles', 'เฟอร์นิเจอร์และยานพาหนะ', array['Furniture', 'Vehicle']),
 ((select id from ops.asset_groups where code = 'APP'), 'APP-BIZ', 'Business applications', 'แอปพลิเคชันธุรกิจ', array['Business application', 'SaaS service', 'Website or API']),
 ((select id from ops.asset_groups where code = 'APP'), 'APP-DATA', 'Databases and data stores', 'ฐานข้อมูลและที่เก็บข้อมูล', array['Database', 'File share', 'Data store']);

revoke all on ops.risk_groups from anon, authenticated;
grant select on ops.risk_groups to authenticated;
alter table ops.risk_groups enable row level security;
create policy read_risk_groups on ops.risk_groups for select to authenticated using (app.in_group(group_id));

create view public.risk_groups with (security_invoker = on) as
  select r.id, r.group_id, g.name as group_name, r.code, r.name, r.name_th, r.description, r.types,
         r.owner_id, app.person_name(r.owner_id) as owner_name, r.unit_id, u.name as unit_name, r.active, r.updated_at,
         (select count(*) from ops.assets a where a.group_id = r.group_id and a.asset_type = any(r.types) and a.status <> 'retired') as asset_count
  from ops.risk_groups r join ops.asset_groups g on g.id = r.group_id left join people.units u on u.id = r.unit_id;
revoke all on public.risk_groups from anon;
grant select on public.risk_groups to authenticated;

create or replace function public.risk_group_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare g ops.asset_groups; old ops.risk_groups; r ops.risk_groups; t text[];
begin
  select * into g from ops.asset_groups where id = (p->>'group_id')::uuid;
  if not found or not app.manages_group(g.id) then raise exception 'Only a manager of this group can change its risk groups.' using errcode = '42501'; end if;
  if nullif(p->>'id', '') is not null then
    select * into old from ops.risk_groups where id = (p->>'id')::uuid for update;
    if found and not app.manages_group(old.group_id) then raise exception 'This risk group belongs to another team.' using errcode = '42501'; end if;
  end if;
  select coalesce(array_agg(x), '{}') into t from jsonb_array_elements_text(coalesce(p->'types', '[]'::jsonb)) x where x = any(g.types);
  insert into ops.risk_groups (id, group_id, code, name, name_th, description, types, owner_id, unit_id, active)
  values (coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid()), g.id, upper(trim(p->>'code')), trim(p->>'name'), nullif(trim(p->>'name_th'), ''),
          nullif(trim(p->>'description'), ''), t, nullif(p->>'owner_id', '')::uuid, nullif(p->>'unit_id', '')::uuid, coalesce((p->>'active')::boolean, true))
  on conflict (id) do update set group_id = excluded.group_id, code = excluded.code, name = excluded.name, name_th = excluded.name_th,
    description = excluded.description, types = excluded.types, owner_id = excluded.owner_id, unit_id = excluded.unit_id, active = excluded.active
  returning * into r;
  return to_jsonb(r);
end $$;
revoke execute on function public.risk_group_save(jsonb), app.risk_group_defaults() from public, anon;
grant execute on function public.risk_group_save(jsonb) to authenticated;

-- asset_save takes the personal data flag
create or replace function public.asset_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.me(); r ops.assets; old ops.assets; g ops.asset_groups; d jsonb := '{}'::jsonb; f jsonb; v jsonb;
begin
  if me is null then raise exception 'Not signed in.' using errcode = '42501'; end if;
  select * into g from ops.asset_groups where id = (p->>'group_id')::uuid and active;
  if not found then raise exception 'Choose an asset group.'; end if;
  if not app.manages_group(g.id) then raise exception 'Only a manager of % can add or change its assets.', g.name using errcode = '42501'; end if;
  if nullif(p->>'id', '') is not null then
    select * into old from ops.assets where id = (p->>'id')::uuid for update;
    if found and not app.manages_group(old.group_id) then raise exception 'This asset belongs to another team.' using errcode = '42501'; end if;
  end if;
  for f in select * from jsonb_array_elements(g.fields) loop
    v := (p->'details') -> (f->>'key');
    if v is not null and v <> 'null'::jsonb and v <> '""'::jsonb then d := d || jsonb_build_object(f->>'key', v); end if;
  end loop;
  insert into ops.assets (id, code, name, name_th, category, group_id, asset_type, site_id, unit_id, location, make, model, serial_no,
                          installed_on, criticality, status, notes, responsible_id, details, holds_pd)
  values (coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid()), upper(trim(p->>'code')), trim(p->>'name'), nullif(p->>'name_th', ''),
          coalesce(nullif(p->>'asset_type', ''), 'General'), g.id, nullif(p->>'asset_type', ''), nullif(p->>'site_id', '')::uuid,
          nullif(p->>'unit_id', '')::uuid, nullif(p->>'location', ''), nullif(p->>'make', ''), nullif(p->>'model', ''),
          nullif(p->>'serial_no', ''), nullif(p->>'installed_on', '')::date, coalesce(nullif(p->>'criticality', ''), 'medium'),
          coalesce(nullif(p->>'status', ''), 'active'), nullif(p->>'notes', ''), nullif(p->>'responsible_id', '')::uuid, d,
          coalesce((p->>'holds_pd')::boolean, false))
  on conflict (id) do update set code = excluded.code, name = excluded.name, name_th = excluded.name_th, category = excluded.category,
    group_id = excluded.group_id, asset_type = excluded.asset_type, site_id = excluded.site_id, unit_id = excluded.unit_id,
    location = excluded.location, make = excluded.make, model = excluded.model, serial_no = excluded.serial_no,
    installed_on = excluded.installed_on, criticality = excluded.criticality, status = excluded.status, notes = excluded.notes,
    responsible_id = excluded.responsible_id, details = excluded.details, holds_pd = excluded.holds_pd
  returning * into r;
  return to_jsonb(r);
end $$;

-- the register view gains the flag (new column at the end)
create or replace view public.assets with (security_invoker = on) as
  select a.id, a.code, a.name, a.name_th, a.category, a.site_id, s.name as site_name, a.location, a.make, a.model,
         a.serial_no, a.installed_on, a.criticality, a.status, a.notes, a.updated_at,
         a.group_id, g.code as group_code, g.name as group_name, a.asset_type, a.unit_id, u.name as unit_name,
         a.responsible_id, app.person_name(a.responsible_id) as responsible_name, a.assigned_to, app.person_name(a.assigned_to) as assigned_name, a.details,
         a.holds_pd
  from ops.assets a join ops.asset_groups g on g.id = a.group_id
  left join ops.sites s on s.id = a.site_id left join people.units u on u.id = a.unit_id;

-- ---------- what eGRC receives ----------
create or replace function app.asset_to_egrc(a ops.assets) returns boolean
language sql immutable set search_path = '' as $$ select a.criticality = 'critical' or a.holds_pd; $$;

create or replace function outbox.person(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('core', e.id, 'email', e.email) from people.employees e where e.id = p_id;
$$;

create or replace function outbox.asset_record(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not app.asset_to_egrc(a) then
      jsonb_build_object('kind', 'asset', 'id', a.egrc_id, 'core_at', app.iso(a.updated_at), 'remove', true)
    else jsonb_build_object('kind', 'asset', 'id', a.egrc_id, 'core_at', app.iso(a.updated_at),
    'fields', jsonb_build_object(
      'ref', a.code, 'name', a.name, 'type', coalesce(a.asset_type, ''),
      'status', case a.status when 'out_of_service' then 'Under repair' when 'retired' then 'Retired' else 'Active' end,
      'criticality', initcap(a.criticality), 'holdsPd', case when a.holds_pd then 'Yes' else 'No' end,
      'unit', coalesce(u.name, ''), 'manufacturer', coalesce(a.make, ''), 'model', coalesce(a.model, ''),
      'serial', coalesce(a.serial_no, ''), 'os', coalesce(a.details ->> 'os', ''),
      'purchased', coalesce(a.details ->> 'purchased', a.installed_on::text, ''),
      'warrantyEnd', coalesce(a.details ->> 'warranty_end', a.details ->> 'contract_end', ''), 'eol', coalesce(a.details ->> 'eol', ''),
      'site', coalesce(s.egrc_id, ''), 'siteArea', concat_ws(' · ', nullif(a.details ->> 'floor', ''), nullif(a.location, '')),
      'classification', coalesce(a.details ->> 'classification', ''),
      'hosts', concat_ws(E'\n', nullif(a.details ->> 'hostname', ''), nullif(a.details ->> 'ip', ''), nullif(a.details ->> 'url', '')),
      'hosting', coalesce(a.details ->> 'hosting', ''), 'environment', coalesce(a.details ->> 'environment', ''),
      'internetFacing', coalesce(a.details ->> 'internet_facing', ''), 'location', coalesce(a.details ->> 'data_location', ''),
      'description', coalesce(a.notes, ''), 'coreGroup', g.name),
    'people', jsonb_build_object('techOwner', outbox.person(a.responsible_id), 'assignedTo', outbox.person(a.assigned_to),
      'owner', outbox.person(nullif(a.details ->> 'business_owner', '')::uuid)))
    end
  from ops.assets a join ops.asset_groups g on g.id = a.group_id
  left join people.units u on u.id = a.unit_id left join ops.sites s on s.id = a.site_id
  where a.id = p_id;
$$;

-- counts change with every asset, so the time sent is now
create or replace function outbox.risk_group_record(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not r.active then
      jsonb_build_object('kind', 'agroup', 'id', r.egrc_id, 'core_at', app.iso(clock_timestamp()), 'remove', true)
    else jsonb_build_object('kind', 'agroup', 'id', r.egrc_id, 'core_at', app.iso(clock_timestamp()),
    'fields', jsonb_build_object('ref', r.code, 'name', r.name, 'description', coalesce(r.description, ''), 'unit', coalesce(u.name, ''),
      'coreGroup', g.name, 'coreTypes', array_to_string(r.types, ', '),
      'assetCount', x.n, 'critCount', x.crit, 'highCount', x.high, 'pdCount', x.pd,
      'assets', coalesce(x.ids, '[]'::jsonb)),
    'people', jsonb_build_object('owner', outbox.person(r.owner_id)))
    end
  from ops.risk_groups r join ops.asset_groups g on g.id = r.group_id left join people.units u on u.id = r.unit_id
  cross join lateral (select count(*) as n, count(*) filter (where a.criticality = 'critical') as crit,
      count(*) filter (where a.criticality = 'high') as high, count(*) filter (where a.holds_pd) as pd,
      jsonb_agg(a.egrc_id order by a.code) filter (where app.asset_to_egrc(a)) as ids
    from ops.assets a where a.group_id = r.group_id and a.asset_type = any(r.types) and a.status <> 'retired') x
  where r.id = p_id;
$$;

-- what a leaver still holds
create or replace function outbox.holding_record(p_emp uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('kind', 'holding', 'id', e.id, 'core_at', app.iso(clock_timestamp()),
    'fields', jsonb_build_object('assetsHeld', x.n, 'assetsHeldList', coalesce(x.list, '')),
    'people', jsonb_build_object('who', jsonb_build_object('core', e.id, 'email', e.email, 'eid', e.employee_no)))
  from people.employees e
  cross join lateral (select count(*) as n, string_agg(a.code || ' ' || a.name, '; ' order by a.code) as list
    from ops.assets a where a.assigned_to = e.id and a.status <> 'retired') x
  where e.id = p_emp;
$$;

create or replace function outbox.on_asset() returns trigger
language plpgsql security definer set search_path = '' as $$
declare recs jsonb;
begin
  select jsonb_build_array(outbox.asset_record(new.id)) || coalesce(jsonb_agg(outbox.risk_group_record(r.id)), '[]'::jsonb) into recs
    from ops.risk_groups r
   where (r.group_id = new.group_id and new.asset_type = any(r.types))
      or (tg_op = 'UPDATE' and r.group_id = old.group_id and old.asset_type = any(r.types));
  if tg_op = 'UPDATE' and old.assigned_to is distinct from new.assigned_to and old.assigned_to is not null
     and exists (select 1 from people.employees e where e.id = old.assigned_to and e.status = 'left') then
    recs := recs || jsonb_build_array(outbox.holding_record(old.assigned_to));
  end if;
  perform outbox.push_master(recs);
  return null;
end $$;

create or replace function outbox.on_risk_group() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform outbox.push_master(jsonb_build_array(outbox.risk_group_record(new.id)));
  return null;
end $$;
create trigger to_egrc after insert or update on ops.risk_groups for each row execute function outbox.on_risk_group();

create or replace function outbox.on_leaver_assets() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'left' and old.status <> 'left' then
    perform outbox.push_master(jsonb_build_array(outbox.holding_record(new.id)));
  end if;
  return null;
end $$;
create trigger leaver_assets_to_egrc after update on people.employees for each row execute function outbox.on_leaver_assets();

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
  for recs in select jsonb_agg(outbox.asset_record(id) order by code)
                from (select id, code, (row_number() over (order by code) - 1) / 200 as b from ops.assets) x group by b loop
    perform outbox.push_master(recs);
  end loop;
  select coalesce(jsonb_agg(outbox.risk_group_record(id) order by code), '[]'::jsonb) into recs from ops.risk_groups;
  perform outbox.push_master(recs);
  select coalesce(jsonb_agg(outbox.holding_record(id)), '[]'::jsonb) into recs from people.employees where status = 'left';
  perform outbox.push_master(recs);
  return (select count(*) from people.units) + (select count(*) from ops.sites) + (select count(*) from ops.assets)
       + (select count(*) from ops.risk_groups);
end $$;

revoke execute on function app.asset_to_egrc(ops.assets), outbox.person(uuid), outbox.asset_record(uuid), outbox.risk_group_record(uuid),
  outbox.holding_record(uuid), outbox.on_asset(), outbox.on_risk_group(), outbox.on_leaver_assets(), outbox.push_all_master()
  from public, anon, authenticated;
