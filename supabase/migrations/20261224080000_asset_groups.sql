-- =====================================================================
-- Assets platform (repo uinmgmapp/assets, data in uinmgm-core).
-- One asset register, split into groups that each belong to a team:
-- IT assets to the IT team, building and facility assets to the GA team.
-- Each team sees and manages only its own group. Portal admins see all.
-- Anyone in the field app can still look up an asset by its QR code to
-- report a fault, and sees only its code and name.
-- People also see assets handed over to them.
-- =====================================================================

alter table people.access drop constraint access_platform_check;
alter table people.access add constraint access_platform_check
  check (platform in ('portal', 'field', 'assets', 'it', 'procurement', 'bizdev', 'admin'));

create table ops.asset_groups (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique check (code ~ '^[A-Z0-9]{2,10}$'),
  name       text not null,
  name_th    text,
  -- extra fields for this group: [{"key","label","label_th","kind":"text|number|date|choice|person","options":[]}]
  fields     jsonb not null default '[]'::jsonb check (jsonb_typeof(fields) = 'array'),
  types      text[] not null default '{}',          -- asset types offered in this group
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

insert into ops.asset_groups (code, name, name_th, types, fields) values
 ('IT', 'IT assets', 'ทรัพย์สินไอที',
  array['Laptop', 'Desktop', 'Monitor', 'Mobile phone', 'Tablet', 'Printer', 'Server', 'Network device', 'Storage', 'Software licence', 'Other'],
  '[{"key":"hostname","label":"Hostname","label_th":"ชื่อเครื่อง","kind":"text"},
    {"key":"os","label":"OS / version","label_th":"ระบบปฏิบัติการ","kind":"text"},
    {"key":"ip","label":"IP address","label_th":"ไอพีแอดเดรส","kind":"text"},
    {"key":"classification","label":"Data classification","label_th":"ชั้นความลับข้อมูล","kind":"choice","options":["Public","Internal","Confidential","Restricted"]},
    {"key":"encrypted","label":"Disk encrypted","label_th":"เข้ารหัสดิสก์","kind":"choice","options":["Yes","No","Not applicable"]},
    {"key":"purchased","label":"Purchase date","label_th":"วันที่ซื้อ","kind":"date"},
    {"key":"warranty_end","label":"Warranty end","label_th":"สิ้นสุดประกัน","kind":"date"},
    {"key":"eol","label":"End of vendor support","label_th":"สิ้นสุดการสนับสนุน","kind":"date"}]'),
 ('GA', 'Building and facility assets', 'ทรัพย์สินอาคารและสถานที่',
  array['Air conditioner', 'Generator', 'UPS', 'Electrical panel', 'Fire equipment', 'Lift', 'Pump', 'CCTV', 'Access control', 'Furniture', 'Vehicle', 'Other'],
  '[{"key":"floor","label":"Floor / room","label_th":"ชั้น / ห้อง","kind":"text"},
    {"key":"vendor","label":"Service vendor","label_th":"ผู้ให้บริการ","kind":"text"},
    {"key":"capacity","label":"Capacity / rating","label_th":"ขนาด / พิกัด","kind":"text"},
    {"key":"purchased","label":"Purchase date","label_th":"วันที่ซื้อ","kind":"date"},
    {"key":"warranty_end","label":"Warranty end","label_th":"สิ้นสุดประกัน","kind":"date"},
    {"key":"contract_end","label":"Service contract end","label_th":"สิ้นสุดสัญญาบริการ","kind":"date"}]');

create table ops.asset_group_members (
  group_id    uuid not null references ops.asset_groups(id) on delete cascade,
  employee_id uuid not null references people.employees(id) on delete cascade,
  role        text not null check (role in ('manager', 'staff')),
  primary key (group_id, employee_id)
);
create index on ops.asset_group_members (employee_id);

-- the register: assets gain a group, a type, a unit, who is responsible, who holds it, and group fields
alter table ops.assets
  add column group_id       uuid references ops.asset_groups(id),
  add column asset_type     text,
  add column unit_id        uuid references people.units(id) on delete set null,
  add column responsible_id uuid references people.employees(id) on delete set null,
  add column assigned_to    uuid references people.employees(id) on delete set null,
  add column details        jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  add column egrc_id        text unique;
update ops.assets set group_id = (select id from ops.asset_groups where code = 'GA') where group_id is null;
alter table ops.assets alter column group_id set not null;
create index on ops.assets (group_id);
create index on ops.assets (assigned_to);
create index on ops.assets (responsible_id);
create index on ops.assets (unit_id);

-- handovers: the person receiving the asset accepts it in the portal
create table ops.asset_handovers (
  id           uuid primary key,
  asset_id     uuid not null references ops.assets(id) on delete cascade,
  from_id      uuid references people.employees(id) on delete set null,
  to_id        uuid not null references people.employees(id) on delete cascade,
  note         text,
  by_id        uuid not null references people.employees(id),
  created_at   timestamptz not null default now(),
  status       text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  responded_at timestamptz,
  response     text
);
create index on ops.asset_handovers (asset_id, created_at desc);
create index on ops.asset_handovers (to_id) where status = 'pending';
create index on ops.asset_handovers (from_id);
create index on ops.asset_handovers (by_id);
create unique index asset_handovers_one_pending on ops.asset_handovers (asset_id) where status = 'pending';

-- counts: a group's assets (at one site, or all) checked against what is found
create table ops.asset_counts (
  id         uuid primary key default gen_random_uuid(),
  ref        text not null unique,
  group_id   uuid not null references ops.asset_groups(id),
  site_id    uuid references ops.sites(id) on delete set null,
  title      text not null,
  status     text not null default 'open' check (status in ('open', 'closed', 'cancelled')),
  scope      uuid[] not null,                         -- the assets expected, fixed when the count starts
  started_by uuid not null references people.employees(id),
  started_at timestamptz not null default now(),
  closed_by  uuid references people.employees(id),
  closed_at  timestamptz,
  close_note text
);
create index on ops.asset_counts (group_id, started_at desc);
create sequence ops.count_seq;

create table ops.asset_count_lines (
  count_id  uuid not null references ops.asset_counts(id) on delete cascade,
  asset_id  uuid not null references ops.assets(id) on delete cascade,
  found     boolean not null,
  condition text check (condition in ('Good', 'Damaged', 'Not working')),
  note      text,
  by_id     uuid not null references people.employees(id),
  at        timestamptz not null default now(),
  primary key (count_id, asset_id)
);
create index on ops.asset_count_lines (asset_id);

create trigger track after insert or update or delete on ops.asset_groups        for each row execute function audit.track();
create trigger track after insert or update or delete on ops.asset_handovers     for each row execute function audit.track();
create trigger track after insert or update or delete on ops.asset_counts        for each row execute function audit.track();

create or replace function audit.track_member() returns trigger language plpgsql security definer set search_path = '' as $$
declare j jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  perform audit.write('ops.asset_group_members', (j ->> 'group_id') || '/' || (j ->> 'employee_id'), lower(tg_op),
    case when tg_op = 'INSERT' then null else to_jsonb(old) end, case when tg_op = 'DELETE' then null else to_jsonb(new) end);
  return coalesce(new, old);
end $$;
create trigger track after insert or update or delete on ops.asset_group_members for each row execute function audit.track_member();

-- ---------- helpers ----------
create or replace function app.group_role(p_group uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when app.is_admin() then 'manager'
              else (select m.role from ops.asset_group_members m where m.group_id = p_group and m.employee_id = app.me()) end;
$$;
create or replace function app.in_group(p_group uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select app.group_role(p_group) is not null; $$;
create or replace function app.manages_group(p_group uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select coalesce(app.group_role(p_group) = 'manager', false); $$;

-- ---------- row rules ----------
drop policy read_assets on ops.assets;
-- also: field staff see an asset while they can see a work order on it, so job screens keep its name
create policy read_assets on ops.assets for select to authenticated using (
  app.in_group(group_id) or assigned_to = (select app.me())
  or exists (select 1 from ops.work_orders w where w.asset_id = assets.id));

-- assets are now added and changed in the Assets platform by the group's managers
drop function if exists public.admin_save_asset(jsonb);

revoke all on ops.asset_groups, ops.asset_group_members, ops.asset_handovers, ops.asset_counts, ops.asset_count_lines from anon, authenticated;
grant select on ops.asset_groups, ops.asset_group_members, ops.asset_handovers, ops.asset_counts, ops.asset_count_lines to authenticated;
alter table ops.asset_groups        enable row level security;
alter table ops.asset_group_members enable row level security;
alter table ops.asset_handovers     enable row level security;
alter table ops.asset_counts        enable row level security;
alter table ops.asset_count_lines   enable row level security;
create policy read_groups on ops.asset_groups for select to authenticated using (app.in_group(id));
create policy read_members on ops.asset_group_members for select to authenticated using (app.in_group(group_id));
create policy read_handovers on ops.asset_handovers for select to authenticated using (
  to_id = (select app.me()) or from_id = (select app.me())
  or exists (select 1 from ops.assets a where a.id = asset_id and app.in_group(a.group_id)));
create policy read_counts on ops.asset_counts for select to authenticated using (app.in_group(group_id));
create policy read_count_lines on ops.asset_count_lines for select to authenticated using (
  exists (select 1 from ops.asset_counts c where c.id = count_id and app.in_group(c.group_id)));

-- ---------- views ----------
create or replace view public.assets with (security_invoker = on) as
  select a.id, a.code, a.name, a.name_th, a.category, a.site_id, s.name as site_name, a.location, a.make, a.model,
         a.serial_no, a.installed_on, a.criticality, a.status, a.notes, a.updated_at,
         a.group_id, g.code as group_code, g.name as group_name, a.asset_type, a.unit_id, u.name as unit_name,
         a.responsible_id, r.full_name as responsible_name, a.assigned_to, h.full_name as assigned_name, a.details
  from ops.assets a join ops.asset_groups g on g.id = a.group_id
  left join ops.sites s on s.id = a.site_id left join people.units u on u.id = a.unit_id
  left join people.employees r on r.id = a.responsible_id left join people.employees h on h.id = a.assigned_to;
create view public.asset_groups with (security_invoker = on) as
  select g.id, g.code, g.name, g.name_th, g.fields, g.types, g.active, app.group_role(g.id) as my_role from ops.asset_groups g;
create view public.asset_group_members with (security_invoker = on) as
  select m.group_id, m.employee_id, e.full_name, e.email, m.role
  from ops.asset_group_members m join people.employees e on e.id = m.employee_id;
create view public.asset_handovers with (security_invoker = on) as
  select h.id, h.asset_id, a.code as asset_code, a.name as asset_name, h.from_id, f.full_name as from_name, h.to_id, t.full_name as to_name,
         h.note, h.by_id, b.full_name as by_name, h.created_at, h.status, h.responded_at, h.response
  from ops.asset_handovers h join ops.assets a on a.id = h.asset_id
  left join people.employees f on f.id = h.from_id join people.employees t on t.id = h.to_id join people.employees b on b.id = h.by_id;
create view public.asset_counts with (security_invoker = on) as
  select c.id, c.ref, c.group_id, g.name as group_name, c.site_id, s.name as site_name, c.title, c.status, cardinality(c.scope) as expected,
         (select count(*) from ops.asset_count_lines l where l.count_id = c.id and l.found) as found,
         (select count(*) from ops.asset_count_lines l where l.count_id = c.id) as checked,
         c.started_by, e.full_name as started_by_name, c.started_at, c.closed_at, c.close_note
  from ops.asset_counts c join ops.asset_groups g on g.id = c.group_id left join ops.sites s on s.id = c.site_id
  join people.employees e on e.id = c.started_by;
create view public.asset_count_lines with (security_invoker = on) as
  select l.count_id, l.asset_id, a.code as asset_code, a.name as asset_name, l.found, l.condition, l.note, e.full_name as by_name, l.at
  from ops.asset_count_lines l join ops.assets a on a.id = l.asset_id join people.employees e on e.id = l.by_id;
revoke all on public.asset_groups, public.asset_group_members, public.asset_handovers, public.asset_counts, public.asset_count_lines from anon;
grant select on public.asset_groups, public.asset_group_members, public.asset_handovers, public.asset_counts, public.asset_count_lines to authenticated;

-- ---------- functions ----------

-- QR lookup for the field app: code and name of any asset, details only for its own team.
create or replace function public.asset_lookup(p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a ops.assets; s ops.sites;
begin
  if app.me() is null then raise exception 'Not signed in.' using errcode = '42501'; end if;
  select * into a from ops.assets where upper(code) = upper(trim(p_code));
  if not found then return null; end if;
  select * into s from ops.sites where id = a.site_id;
  return jsonb_build_object('id', a.id, 'code', a.code, 'name', a.name, 'name_th', a.name_th, 'site_id', a.site_id,
    'site_name', s.name, 'mine', app.in_group(a.group_id) or coalesce(a.assigned_to = app.me(), false), 'status', a.status);
end $$;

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
  -- keep only the fields this group defines
  for f in select * from jsonb_array_elements(g.fields) loop
    v := (p->'details') -> (f->>'key');
    if v is not null and v <> 'null'::jsonb and v <> '""'::jsonb then d := d || jsonb_build_object(f->>'key', v); end if;
  end loop;
  insert into ops.assets (id, code, name, name_th, category, group_id, asset_type, site_id, unit_id, location, make, model, serial_no,
                          installed_on, criticality, status, notes, responsible_id, details)
  values (coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid()), upper(trim(p->>'code')), trim(p->>'name'), nullif(p->>'name_th', ''),
          coalesce(nullif(p->>'asset_type', ''), 'General'), g.id, nullif(p->>'asset_type', ''), nullif(p->>'site_id', '')::uuid,
          nullif(p->>'unit_id', '')::uuid, nullif(p->>'location', ''), nullif(p->>'make', ''), nullif(p->>'model', ''),
          nullif(p->>'serial_no', ''), nullif(p->>'installed_on', '')::date, coalesce(nullif(p->>'criticality', ''), 'medium'),
          coalesce(nullif(p->>'status', ''), 'active'), nullif(p->>'notes', ''), nullif(p->>'responsible_id', '')::uuid, d)
  on conflict (id) do update set code = excluded.code, name = excluded.name, name_th = excluded.name_th, category = excluded.category,
    group_id = excluded.group_id, asset_type = excluded.asset_type, site_id = excluded.site_id, unit_id = excluded.unit_id,
    location = excluded.location, make = excluded.make, model = excluded.model, serial_no = excluded.serial_no,
    installed_on = excluded.installed_on, criticality = excluded.criticality, status = excluded.status, notes = excluded.notes,
    responsible_id = excluded.responsible_id, details = excluded.details
  returning * into r;
  return to_jsonb(r);
end $$;

-- Hand an asset to someone; it is theirs once they accept.
create or replace function public.handover_start(p_id uuid, p_asset uuid, p_to uuid, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.me(); a ops.assets; h ops.asset_handovers;
begin
  select * into h from ops.asset_handovers where id = p_id;
  if found then return to_jsonb(h); end if;
  select * into a from ops.assets where id = p_asset for update;
  if not found or not app.in_group(a.group_id) then raise exception 'Asset not found.'; end if;
  if a.status = 'retired' then raise exception 'This asset is retired.'; end if;
  if not exists (select 1 from people.employees e where e.id = p_to and e.status = 'active') then raise exception 'Choose an active employee.'; end if;
  if p_to = a.assigned_to then raise exception 'This person already holds it.'; end if;
  if exists (select 1 from ops.asset_handovers x where x.asset_id = p_asset and x.status = 'pending') then
    raise exception 'A handover for this asset is already waiting.';
  end if;
  insert into ops.asset_handovers (id, asset_id, from_id, to_id, note, by_id)
  values (p_id, p_asset, a.assigned_to, p_to, left(p_note, 1000), me) returning * into h;
  return to_jsonb(h);
end $$;

create or replace function public.handover_respond(p_id uuid, p_accept boolean, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.me(); h ops.asset_handovers;
begin
  select * into h from ops.asset_handovers where id = p_id for update;
  if not found then raise exception 'Handover not found.'; end if;
  if h.to_id <> me then raise exception 'Only the person receiving it can answer.' using errcode = '42501'; end if;
  if h.status <> 'pending' then return to_jsonb(h); end if;
  update ops.asset_handovers set status = case when p_accept then 'accepted' else 'declined' end, responded_at = now(), response = left(p_note, 500)
   where id = p_id returning * into h;
  if p_accept then update ops.assets set assigned_to = h.to_id where id = h.asset_id; end if;
  return to_jsonb(h);
end $$;

create or replace function public.handover_cancel(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare h ops.asset_handovers;
begin
  select h2.* into h from ops.asset_handovers h2 join ops.assets a on a.id = h2.asset_id
   where h2.id = p_id and h2.status = 'pending' and (h2.by_id = app.me() or app.manages_group(a.group_id)) for update of h2;
  if not found then raise exception 'Only a waiting handover you started can be cancelled.'; end if;
  update ops.asset_handovers set status = 'cancelled', responded_at = now() where id = p_id returning * into h;
  return to_jsonb(h);
end $$;

-- Return to stock: a manager takes an asset back from its holder.
create or replace function public.asset_return(p_asset uuid, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a ops.assets;
begin
  select * into a from ops.assets where id = p_asset for update;
  if not found or not app.manages_group(a.group_id) then raise exception 'Only a manager of this group can do this.' using errcode = '42501'; end if;
  update ops.asset_handovers set status = 'cancelled', responded_at = now() where asset_id = p_asset and status = 'pending';
  insert into ops.asset_handovers (id, asset_id, from_id, to_id, note, by_id, status, responded_at)
  select gen_random_uuid(), a.id, a.assigned_to, app.me(), coalesce(left(p_note, 1000), 'Returned to stock'), app.me(), 'accepted', now()
   where a.assigned_to is not null;
  update ops.assets set assigned_to = null where id = p_asset returning * into a;
  return to_jsonb(a);
end $$;

-- Counts
create or replace function public.count_start(p_group uuid, p_site uuid, p_title text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c ops.asset_counts; ids uuid[];
begin
  if not app.manages_group(p_group) then raise exception 'Only a manager of this group can start a count.' using errcode = '42501'; end if;
  select array_agg(id) into ids from ops.assets where group_id = p_group and status <> 'retired' and (p_site is null or site_id = p_site);
  if ids is null then raise exception 'There are no assets to count here.'; end if;
  insert into ops.asset_counts (ref, group_id, site_id, title, scope, started_by)
  values ('CNT-' || lpad(nextval('ops.count_seq')::text, 4, '0'), p_group, p_site, coalesce(nullif(trim(p_title), ''), 'Asset count'), ids, app.me())
  returning * into c;
  return to_jsonb(c) - 'scope';
end $$;

-- Mark an asset found (or missing) in an open count. Safe to send again.
create or replace function public.count_mark(p_count uuid, p_asset_code text, p_found boolean default true,
  p_condition text default null, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c ops.asset_counts; a ops.assets;
begin
  select * into c from ops.asset_counts where id = p_count for share;
  if not found or not app.in_group(c.group_id) then raise exception 'Count not found.'; end if;
  if c.status <> 'open' then raise exception 'This count is closed.'; end if;
  select * into a from ops.assets where upper(code) = upper(trim(p_asset_code));
  if not found then raise exception 'No asset has the code %.', p_asset_code; end if;
  if not (a.id = any(c.scope)) then raise exception '% is not on this count''s list.', a.code; end if;
  insert into ops.asset_count_lines (count_id, asset_id, found, condition, note, by_id)
  values (p_count, a.id, coalesce(p_found, true), nullif(p_condition, ''), left(p_note, 500), app.me())
  on conflict (count_id, asset_id) do update set found = excluded.found, condition = excluded.condition, note = excluded.note,
    by_id = excluded.by_id, at = now();
  return jsonb_build_object('asset', a.code, 'name', a.name, 'found', coalesce(p_found, true));
end $$;

create or replace function public.count_close(p_count uuid, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c ops.asset_counts;
begin
  perform app.need_mfa();
  select * into c from ops.asset_counts where id = p_count for update;
  if not found or not app.manages_group(c.group_id) then raise exception 'Only a manager of this group can close a count.' using errcode = '42501'; end if;
  if c.status <> 'open' then raise exception 'This count is already %.', c.status; end if;
  update ops.asset_counts set status = 'closed', closed_by = app.me(), closed_at = now(), close_note = left(p_note, 1000)
   where id = p_count returning * into c;
  return jsonb_build_object('ref', c.ref, 'expected', cardinality(c.scope),
    'found', (select count(*) from ops.asset_count_lines l where l.count_id = c.id and l.found));
end $$;

-- Admin: groups and who is in them. Joining a group also opens the Assets platform for that person.
create or replace function public.admin_save_asset_group(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare g ops.asset_groups; f jsonb; keys text[] := '{}';
begin
  perform app.need_admin();
  for f in select * from jsonb_array_elements(coalesce(p->'fields', '[]'::jsonb)) loop
    if coalesce(f->>'key', '') !~ '^[a-z][a-z0-9_]{0,30}$' or coalesce(f->>'label', '') = '' then raise exception 'Every field needs a label.'; end if;
    if coalesce(f->>'kind', '') not in ('text', 'number', 'date', 'choice', 'person') then raise exception 'Unknown field type.'; end if;
    if (f->>'key') = any(keys) then raise exception 'Two fields share the key %.', f->>'key'; end if;
    keys := keys || (f->>'key');
  end loop;
  insert into ops.asset_groups (id, code, name, name_th, fields, types, active)
  values (coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid()), upper(trim(p->>'code')), trim(p->>'name'), nullif(p->>'name_th', ''),
          coalesce(p->'fields', '[]'::jsonb), coalesce(array(select jsonb_array_elements_text(p->'types')), '{}'),
          coalesce((p->>'active')::boolean, true))
  on conflict (id) do update set code = excluded.code, name = excluded.name, name_th = excluded.name_th, fields = excluded.fields,
    types = excluded.types, active = excluded.active
  returning * into g;
  return to_jsonb(g);
end $$;

create or replace function public.admin_set_group_member(p_group uuid, p_employee uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.need_admin();
begin
  if coalesce(p_role, '') = '' then
    delete from ops.asset_group_members where group_id = p_group and employee_id = p_employee;
    if not exists (select 1 from ops.asset_group_members where employee_id = p_employee) then
      delete from people.access where employee_id = p_employee and platform = 'assets';
    end if;
  else
    if p_role not in ('manager', 'staff') then raise exception 'Unknown role.'; end if;
    insert into ops.asset_group_members (group_id, employee_id, role) values (p_group, p_employee, p_role)
    on conflict (group_id, employee_id) do update set role = excluded.role;
    insert into people.access (employee_id, platform, role, granted_by) values (p_employee, 'assets', 'member', me)
    on conflict (employee_id, platform) do nothing;
  end if;
end $$;

revoke execute on function app.group_role(uuid), app.in_group(uuid), app.manages_group(uuid), audit.track_member() from public, anon;
grant execute on function app.group_role(uuid), app.in_group(uuid), app.manages_group(uuid) to authenticated;
revoke execute on function public.asset_lookup(text), public.asset_save(jsonb), public.handover_start(uuid, uuid, uuid, text),
  public.handover_respond(uuid, boolean, text), public.handover_cancel(uuid), public.asset_return(uuid, text),
  public.count_start(uuid, uuid, text), public.count_mark(uuid, text, boolean, text, text), public.count_close(uuid, text),
  public.admin_save_asset_group(jsonb), public.admin_set_group_member(uuid, uuid, text) from public, anon;
grant execute on function public.asset_lookup(text), public.asset_save(jsonb), public.handover_start(uuid, uuid, uuid, text),
  public.handover_respond(uuid, boolean, text), public.handover_cancel(uuid), public.asset_return(uuid, text),
  public.count_start(uuid, uuid, text), public.count_mark(uuid, text, boolean, text, text), public.count_close(uuid, text),
  public.admin_save_asset_group(jsonb), public.admin_set_group_member(uuid, uuid, text) to authenticated;
