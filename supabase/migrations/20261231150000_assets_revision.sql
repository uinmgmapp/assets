-- Assets revision (cm20261231): reference data, richer assets, accessories, components, consumables, licenses, maintenance, kits, people, dashboard.
-- Applied to uinmgm-core on 2026-12-31 in four parts; this file records them in order.

-- Assets revision, part A: reference data, models, richer assets, links, files, history, rights, owner-app rule
create schema if not exists inv;
revoke all on schema inv from public, anon, authenticated;

create table if not exists inv.ref (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('category', 'manufacturer', 'status', 'supplier', 'mtype')),
  name text not null check (length(trim(name)) between 1 and 120),
  name_th text, extra jsonb not null default '{}'::jsonb, active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (kind, name));

create table if not exists inv.models (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120), name_th text, model_no text,
  category_id uuid references inv.ref(id), manufacturer_id uuid references inv.ref(id),
  notes text, active boolean not null default true, created_at timestamptz not null default now(),
  unique (name, model_no));

create table if not exists inv.links (
  a uuid not null references ops.assets(id) on delete cascade, b uuid not null references ops.assets(id) on delete cascade,
  note text, by_id uuid, at timestamptz not null default now(), primary key (a, b), check (a < b));

create table if not exists inv.files (
  id uuid primary key default gen_random_uuid(), asset_id uuid not null references ops.assets(id) on delete cascade,
  group_id uuid not null, path text not null unique, name text not null, size_b bigint, by_id uuid, at timestamptz not null default now());

create table if not exists inv.events (
  id bigint generated always as identity primary key, kind text not null, item_id uuid not null, action text not null,
  detail jsonb not null default '{}'::jsonb, by_id uuid, at timestamptz not null default now());
create index if not exists events_item on inv.events (item_id, at desc);

alter table inv.ref enable row level security;
alter table inv.models enable row level security;
alter table inv.links enable row level security;
alter table inv.files enable row level security;
alter table inv.events enable row level security;

alter table ops.assets
  add column if not exists model_id uuid references inv.models(id),
  add column if not exists status_id uuid references inv.ref(id),
  add column if not exists supplier_id uuid,
  add column if not exists order_no text,
  add column if not exists purchase_cost numeric(14, 2),
  add column if not exists currency text,
  add column if not exists purchase_date date,
  add column if not exists warranty_months integer check (warranty_months is null or warranty_months between 0 and 600),
  add column if not exists parent_id uuid references ops.assets(id) on delete set null,
  add column if not exists intake_id uuid;
create index if not exists assets_model on ops.assets (model_id);
create index if not exists assets_parent on ops.assets (parent_id);

insert into inv.ref (kind, name, name_th, extra) values
  ('status', 'Ready to deploy', 'พร้อมใช้งาน', '{"type":"deployable","color":"grn"}'),
  ('status', 'Pending', 'รอดำเนินการ', '{"type":"pending","color":"amb"}'),
  ('status', 'In repair', 'ส่งซ่อม', '{"type":"undeployable","color":"amb"}'),
  ('status', 'Broken', 'ชำรุด', '{"type":"undeployable","color":"red"}'),
  ('status', 'Archived', 'เก็บถาวร', '{"type":"archived","color":""}'),
  ('mtype', 'Maintenance', 'บำรุงรักษา', '{"system":true}'),
  ('mtype', 'Repair', 'ซ่อม', '{"system":true}'),
  ('mtype', 'Upgrade', 'อัปเกรด', '{"system":true}'),
  ('mtype', 'Calibration', 'สอบเทียบ', '{"system":true}'),
  ('mtype', 'Software support', 'ซัพพอร์ตซอฟต์แวร์', '{"system":true}'),
  ('mtype', 'Hardware support', 'ซัพพอร์ตฮาร์ดแวร์', '{"system":true}'),
  ('category', 'Laptop', 'โน้ตบุ๊ก', '{"for":"asset"}'),
  ('category', 'Desktop', 'คอมพิวเตอร์ตั้งโต๊ะ', '{"for":"asset"}'),
  ('category', 'Monitor', 'จอภาพ', '{"for":"asset"}'),
  ('category', 'Network', 'อุปกรณ์เครือข่าย', '{"for":"asset"}'),
  ('category', 'Furniture', 'เฟอร์นิเจอร์', '{"for":"asset"}'),
  ('category', 'Keyboard and mouse', 'คีย์บอร์ดและเมาส์', '{"for":"accessory"}'),
  ('category', 'Headset', 'หูฟัง', '{"for":"accessory"}'),
  ('category', 'Memory (RAM)', 'หน่วยความจำ (RAM)', '{"for":"component"}'),
  ('category', 'Storage drive', 'ไดรฟ์จัดเก็บข้อมูล', '{"for":"component"}'),
  ('category', 'Toner and ink', 'หมึกพิมพ์', '{"for":"consumable"}'),
  ('category', 'Batteries', 'แบตเตอรี่', '{"for":"consumable"}'),
  ('category', 'Office software', 'ซอฟต์แวร์สำนักงาน', '{"for":"license"}')
on conflict (kind, name) do nothing;

create or replace function app.inv_owner(p_what text) returns text language sql stable security definer set search_path = '' as $$
  select case p_what
    when 'sites' then case when 'facility' = any(app.licensed_apps()) then 'facility' when 'hr' = any(app.licensed_apps()) then 'hr' else 'assets' end
    when 'units' then case when 'hr' = any(app.licensed_apps()) then 'hr' else 'assets' end
    when 'people' then case when 'hr' = any(app.licensed_apps()) then 'hr' else 'admin' end
    when 'suppliers' then case when 'suppliers' = any(app.licensed_apps()) then 'suppliers' else 'assets' end
    when 'purchase' then case when 'procurement' = any(app.licensed_apps()) then 'procurement' else 'assets' end
    when 'stock' then case when 'facility' = any(app.licensed_apps()) then 'facility' else 'assets' end
    when 'pm' then case when 'facility' = any(app.licensed_apps()) or 'it' = any(app.licensed_apps()) then 'teams' else 'assets' end
  end;
$$;

-- see a group's things: a member, or the Assets "view all" right (Admin and "manage every group" included)
create or replace function app.inv_view(p_group uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select app.me() is not null and (app.in_group(p_group) or app.can('assets', 'inventory.view'));
$$;
-- change a group's things: its managers, or its members who hold the matching right
create or replace function app.inv_edit(p_group uuid, p_right text) returns boolean language sql stable security definer set search_path = '' as $$
  select app.me() is not null and (app.manages_group(p_group) or (app.in_group(p_group) and app.can('assets', p_right)));
$$;
create or replace function app.inv_need(p_group uuid, p_right text) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.inv_edit(p_group, p_right) then
    raise exception 'You need to manage this group, or be in it with the right for this in Roles & rights.' using errcode = '42501';
  end if;
end $$;
create or replace function app.inv_log(p_kind text, p_item uuid, p_action text, p_detail jsonb default '{}'::jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into inv.events (kind, item_id, action, detail, by_id) values (p_kind, p_item, p_action, coalesce(p_detail, '{}'::jsonb), app.me());
$$;
create or replace function app.inv_supplier_name(p_id uuid) returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select s.name from srm.suppliers s where s.id = p_id), (select r.name from inv.ref r where r.id = p_id and r.kind = 'supplier'));
$$;

-- people who only hold "view all" see every group's assets, read-only
drop policy if exists read_assets on ops.assets;
create policy read_assets on ops.assets for select using (app.in_group(group_id) or assigned_to = (select app.me())
  or app.fac_group(group_id) or exists (select 1 from ops.work_orders w where w.asset_id = assets.id) or (select app.can('assets', 'inventory.view')));
drop policy if exists read_groups on ops.asset_groups;
create policy read_groups on ops.asset_groups for select using (app.in_group(id) or app.fac_group(id)
  or exists (select 1 from ops.assets a where a.group_id = asset_groups.id and a.assigned_to = (select app.me())) or (select app.can('assets', 'inventory.view')));
drop policy if exists read_handovers on ops.asset_handovers;
create policy read_handovers on ops.asset_handovers for select using (to_id = (select app.me()) or from_id = (select app.me())
  or exists (select 1 from ops.assets a where a.id = asset_handovers.asset_id and app.inv_view(a.group_id)));
drop policy if exists read_members on ops.asset_group_members;
create policy read_members on ops.asset_group_members for select using (app.inv_view(group_id));

create or replace view public.asset_groups as
  select g.id, g.code, g.name, g.name_th, g.fields, g.types, g.active,
         coalesce(app.group_role(g.id), case when app.can('assets', 'inventory.view') then 'viewer' end) as my_role,
         g.type_info, g.number_format, g.yearly_reset
    from ops.asset_groups g;

create or replace view public.assets as
  select a.id, a.code, a.name, a.name_th, a.category, a.site_id, s.name as site_name, a.location, a.make, a.model, a.serial_no,
         a.installed_on, a.criticality, a.status, a.notes, a.updated_at, a.group_id, g.code as group_code, g.name as group_name,
         a.asset_type, a.unit_id, u.name as unit_name, a.responsible_id, app.person_name(a.responsible_id) as responsible_name,
         a.assigned_to, app.person_name(a.assigned_to) as assigned_name, a.details, a.holds_pd, a.accounting_no, a.photo_path,
         a.model_id, m.name as model_name, m.model_no, a.status_id, st.name as status_name, st.name_th as status_name_th,
         st.extra ->> 'type' as status_type, st.extra ->> 'color' as status_color, a.supplier_id, app.inv_supplier_name(a.supplier_id) as supplier_name,
         a.order_no, a.purchase_cost, a.currency, a.purchase_date, a.warranty_months,
         case when a.purchase_date is not null and a.warranty_months is not null then (a.purchase_date + make_interval(months => a.warranty_months))::date end as warranty_end,
         a.parent_id, p.code as parent_code, a.intake_id, m.category_id, c.name as category_name
    from ops.assets a
    join ops.asset_groups g on g.id = a.group_id
    left join ops.sites s on s.id = a.site_id
    left join people.units u on u.id = a.unit_id
    left join inv.models m on m.id = a.model_id
    left join inv.ref st on st.id = a.status_id
    left join inv.ref c on c.id = m.category_id
    left join ops.assets p on p.id = a.parent_id;

-- ---------- rights and built-in roles ----------
insert into app.rights (platform, key, label, label_th, grp, sort) values
  ('assets', 'inventory.view', 'See every group''s assets and items (read-only)', 'ดูทรัพย์สินและรายการของทุกกลุ่ม (อ่านอย่างเดียว)', 'Inventory', 11),
  ('assets', 'checkout', 'Check assets and items out and in, and give kits (in their groups)', 'เบิกและคืนทรัพย์สินและรายการ และมอบชุดอุปกรณ์ (ในกลุ่มของตน)', 'Inventory', 12),
  ('assets', 'accessories.edit', 'Add and change accessories (in their groups)', 'เพิ่มและแก้ไขอุปกรณ์เสริม (ในกลุ่มของตน)', 'Items', 30),
  ('assets', 'components.edit', 'Add and change components (in their groups)', 'เพิ่มและแก้ไขชิ้นส่วน (ในกลุ่มของตน)', 'Items', 31),
  ('assets', 'consumables.edit', 'Add and change consumables (in their groups)', 'เพิ่มและแก้ไขวัสดุสิ้นเปลือง (ในกลุ่มของตน)', 'Items', 32),
  ('assets', 'licenses.edit', 'Add and change licenses and see license keys (in their groups)', 'เพิ่มและแก้ไขไลเซนส์ และดูคีย์ไลเซนส์ (ในกลุ่มของตน)', 'Items', 33),
  ('assets', 'maintenance.edit', 'Record and complete maintenance (in their groups)', 'บันทึกและปิดงานบำรุงรักษา (ในกลุ่มของตน)', 'Maintenance', 40),
  ('assets', 'kits.edit', 'Set up pre-defined kits', 'ตั้งค่าชุดอุปกรณ์สำเร็จรูป', 'Kits', 50),
  ('assets', 'people.view', 'See who holds what (People)', 'ดูว่าใครถือครองอะไร (บุคคล)', 'People', 60),
  ('assets', 'refdata.edit', 'Change reference data (models, categories, makers, statuses)', 'แก้ไขข้อมูลอ้างอิง (รุ่น หมวดหมู่ ผู้ผลิต สถานะ)', 'Settings', 22)
on conflict (platform, key) do update set label = excluded.label, label_th = excluded.label_th, grp = excluded.grp, sort = excluded.sort;

update people.roles set rights = jsonb_build_object('assets', to_jsonb(array['inventory.all', 'inventory.view', 'checkout', 'groups.edit', 'settings', 'refdata.edit',
    'accessories.edit', 'components.edit', 'consumables.edit', 'licenses.edit', 'maintenance.edit', 'kits.edit', 'people.view'])),
  defaults = jsonb_build_object('assets', to_jsonb(array['inventory.all', 'inventory.view', 'checkout', 'groups.edit', 'settings', 'refdata.edit',
    'accessories.edit', 'components.edit', 'consumables.edit', 'licenses.edit', 'maintenance.edit', 'kits.edit', 'people.view']))
 where id = 'assets.admin';
insert into people.roles (id, name, name_th, description, builtin, platform, rights, defaults) values
  ('assets.officer', 'Assets officer', 'เจ้าหน้าที่ทรัพย์สิน', 'Looks after the items and check-outs of the asset groups they are in.', true, 'assets',
   '{"assets":["checkout","accessories.edit","components.edit","consumables.edit","licenses.edit","maintenance.edit","people.view"]}',
   '{"assets":["checkout","accessories.edit","components.edit","consumables.edit","licenses.edit","maintenance.edit","people.view"]}'),
  ('assets.viewer', 'Assets viewer', 'ผู้ดูทรัพย์สิน', 'Sees every group''s assets, items and who holds them, without changing anything.', true, 'assets',
   '{"assets":["inventory.view","people.view"]}', '{"assets":["inventory.view","people.view"]}')
on conflict (id) do nothing;

-- ---------- meta: reference data, owners, settings ----------
create or replace function public.inv_meta() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := app.me();
begin
  if me is null then raise exception 'Not signed in.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'owners', jsonb_build_object('sites', app.inv_owner('sites'), 'units', app.inv_owner('units'), 'people', app.inv_owner('people'),
      'suppliers', app.inv_owner('suppliers'), 'purchase', app.inv_owner('purchase'), 'stock', app.inv_owner('stock'), 'pm', app.inv_owner('pm')),
    'refs', coalesce((select jsonb_agg(to_jsonb(r) || jsonb_build_object('used',
        case r.kind when 'status' then (select count(*) from ops.assets a where a.status_id = r.id)
          when 'mtype' then (select count(*) from inv.maintenance x where x.type_id = r.id)
          when 'supplier' then (select count(*) from ops.assets a where a.supplier_id = r.id)
          when 'manufacturer' then (select count(*) from inv.models m where m.manufacturer_id = r.id)
          else (select count(*) from inv.models m where m.category_id = r.id) end) order by r.kind, r.name) from inv.ref r), '[]'::jsonb),
    'models', coalesce((select jsonb_agg(to_jsonb(m) || jsonb_build_object('used', (select count(*) from ops.assets a where a.model_id = m.id)) order by m.name)
        from inv.models m), '[]'::jsonb),
    'suppliers', case when app.inv_owner('suppliers') = 'suppliers'
        then coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'code', s.code) order by s.name) from srm.suppliers s), '[]'::jsonb)
        else coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name) order by r.name) from inv.ref r where r.kind = 'supplier' and r.active), '[]'::jsonb) end,
    'settings', jsonb_build_object(
      'currency', coalesce((select value from app.settings where key = 'assets.currency'), '"THB"'::jsonb),
      'alerts', coalesce((select value from app.settings where key = 'assets.alerts'), '{"warranty_days":30,"license_days":30,"renew_days":30}'::jsonb),
      'kit_auto', coalesce((select value from app.settings where key = 'assets.kit_auto'), 'false'::jsonb)));
end $$;

create or replace function public.inv_ref_save(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r inv.ref; k text := p->>'kind'; x jsonb := coalesce(p->'extra', '{}'::jsonb); old inv.ref;
begin
  if not app.can('assets', 'refdata.edit') then raise exception 'You need the Assets "change reference data" right.' using errcode = '42501'; end if;
  if k not in ('category', 'manufacturer', 'status', 'supplier', 'mtype') then raise exception 'Unknown kind.'; end if;
  if k = 'supplier' and app.inv_owner('suppliers') <> 'assets' then raise exception 'Suppliers are kept in the Suppliers app while it is on.'; end if;
  if length(trim(coalesce(p->>'name', ''))) = 0 then raise exception 'Give it a name.'; end if;
  if nullif(p->>'id', '') is not null then
    select * into old from inv.ref where id = (p->>'id')::uuid;
    if old.kind = 'mtype' and coalesce((old.extra->>'system')::boolean, false) then raise exception 'Built-in maintenance types cannot be changed.'; end if;
  end if;
  if k = 'status' then
    if coalesce(x->>'type', '') not in ('deployable', 'pending', 'undeployable', 'archived') then raise exception 'Choose what the status means.'; end if;
    x := jsonb_build_object('type', x->>'type', 'color', case x->>'type' when 'deployable' then 'grn' when 'archived' then '' when 'pending' then 'amb' else coalesce(nullif(x->>'color', ''), 'amb') end);
  elsif k = 'category' then
    if coalesce(x->>'for', '') not in ('asset', 'accessory', 'component', 'consumable', 'license') then raise exception 'Choose what the category is for.'; end if;
    x := jsonb_build_object('for', x->>'for');
  elsif k = 'supplier' then
    x := jsonb_build_object('phone', left(coalesce(x->>'phone', ''), 40), 'email', left(coalesce(x->>'email', ''), 120), 'contact', left(coalesce(x->>'contact', ''), 120));
  else x := '{}'::jsonb;
  end if;
  insert into inv.ref (id, kind, name, name_th, extra, active)
  values (coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid()), k, trim(p->>'name'), nullif(trim(p->>'name_th'), ''), x, coalesce((p->>'active')::boolean, true))
  on conflict (id) do update set name = excluded.name, name_th = excluded.name_th, extra = excluded.extra, active = excluded.active
  returning * into r;
  return to_jsonb(r);
exception when unique_violation then raise exception 'That name is already in the list.';
end $$;

create or replace function public.inv_ref_delete(p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r inv.ref;
begin
  if not app.can('assets', 'refdata.edit') then raise exception 'You need the Assets "change reference data" right.' using errcode = '42501'; end if;
  select * into r from inv.ref where id = p_id;
  if r.id is null then raise exception 'Not found.'; end if;
  if coalesce((r.extra->>'system')::boolean, false) then raise exception 'Built-in types cannot be removed.'; end if;
  if exists (select 1 from ops.assets a where a.status_id = p_id or a.supplier_id = p_id)
     or exists (select 1 from inv.models m where m.category_id = p_id or m.manufacturer_id = p_id)
     or exists (select 1 from inv.maintenance x where x.type_id = p_id)
     or exists (select 1 from inv.items i where i.category_id = p_id or i.manufacturer_id = p_id or i.supplier_id = p_id)
     or exists (select 1 from inv.licenses l where l.category_id = p_id or l.manufacturer_id = p_id or l.supplier_id = p_id) then
    update inv.ref set active = false where id = p_id;
    return jsonb_build_object('ok', false, 'msg', 'It is in use, so it was set to inactive instead.');
  end if;
  delete from inv.ref where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.inv_model_save(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r inv.models;
begin
  if not app.can('assets', 'refdata.edit') then raise exception 'You need the Assets "change reference data" right.' using errcode = '42501'; end if;
  if length(trim(coalesce(p->>'name', ''))) = 0 then raise exception 'Give the model a name.'; end if;
  insert into inv.models (id, name, name_th, model_no, category_id, manufacturer_id, notes, active)
  values (coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid()), trim(p->>'name'), nullif(trim(p->>'name_th'), ''), nullif(trim(p->>'model_no'), ''),
          nullif(p->>'category_id', '')::uuid, nullif(p->>'manufacturer_id', '')::uuid, nullif(trim(p->>'notes'), ''), coalesce((p->>'active')::boolean, true))
  on conflict (id) do update set name = excluded.name, name_th = excluded.name_th, model_no = excluded.model_no, category_id = excluded.category_id,
    manufacturer_id = excluded.manufacturer_id, notes = excluded.notes, active = excluded.active
  returning * into r;
  return to_jsonb(r);
exception when unique_violation then raise exception 'A model with this name and model number is already in the list.';
end $$;

create or replace function public.inv_model_delete(p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not app.can('assets', 'refdata.edit') then raise exception 'You need the Assets "change reference data" right.' using errcode = '42501'; end if;
  if exists (select 1 from ops.assets a where a.model_id = p_id) or exists (select 1 from inv.kit_lines k where k.ref_id = p_id) then
    update inv.models set active = false where id = p_id;
    return jsonb_build_object('ok', false, 'msg', 'Assets or kits use this model, so it was set to inactive instead.');
  end if;
  delete from inv.models where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

-- sites and departments: Assets keeps them only while their owner app is off
create or replace function public.inv_site_save(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r ops.sites;
begin
  if not app.can('assets', 'refdata.edit') then raise exception 'You need the Assets "change reference data" right.' using errcode = '42501'; end if;
  if app.inv_owner('sites') <> 'assets' then raise exception 'Sites are kept in the % app while it is on.', initcap(app.inv_owner('sites')); end if;
  if length(trim(coalesce(p->>'name', ''))) = 0 then raise exception 'Give the site a name.'; end if;
  insert into ops.sites (id, code, name, name_th, address, active)
  values (coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid()),
          coalesce(nullif(upper(trim(p->>'code')), ''), 'SITE-' || lpad((coalesce((select max(substring(code from '^SITE-(\d+)$')::int) from ops.sites), 0) + 1)::text, 3, '0')),
          trim(p->>'name'), nullif(trim(p->>'name_th'), ''), nullif(trim(p->>'address'), ''), coalesce((p->>'active')::boolean, true))
  on conflict (id) do update set code = excluded.code, name = excluded.name, name_th = excluded.name_th, address = excluded.address, active = excluded.active
  returning * into r;
  return to_jsonb(r) - 'gate_code';
exception when unique_violation then raise exception 'That site code is already used.';
end $$;

create or replace function public.inv_unit_save(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r people.units;
begin
  if not app.can('assets', 'refdata.edit') then raise exception 'You need the Assets "change reference data" right.' using errcode = '42501'; end if;
  if app.inv_owner('units') <> 'assets' then raise exception 'Departments are kept in the HR app while it is on.'; end if;
  if length(trim(coalesce(p->>'name', ''))) = 0 or length(trim(coalesce(p->>'code', ''))) = 0 then raise exception 'Give the department a code and a name.'; end if;
  insert into people.units (id, code, name, name_th, active)
  values (coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid()), upper(trim(p->>'code')), trim(p->>'name'), nullif(trim(p->>'name_th'), ''), coalesce((p->>'active')::boolean, true))
  on conflict (id) do update set code = excluded.code, name = excluded.name, name_th = excluded.name_th, active = excluded.active
  returning * into r;
  return to_jsonb(r);
exception when unique_violation then raise exception 'That department code is already used.';
end $$;


-- Assets revision, part C: accessories, components, consumables, licenses, maintenance, kits, people, dashboard, settings
create table if not exists inv.items (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('accessory', 'component', 'consumable')),
  group_id uuid not null references ops.asset_groups(id),
  name text not null check (length(trim(name)) between 1 and 160), name_th text,
  category_id uuid references inv.ref(id), manufacturer_id uuid references inv.ref(id), model_no text, item_no text,
  qty integer not null default 0 check (qty >= 0), min_qty integer not null default 0 check (min_qty >= 0),
  site_id uuid references ops.sites(id), location text, supplier_id uuid, order_no text,
  purchase_cost numeric(14, 2), currency text, purchase_date date, notes text, active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table if not exists inv.item_out (
  id uuid primary key default gen_random_uuid(), item_id uuid not null references inv.items(id) on delete cascade,
  qty integer not null check (qty > 0), person_id uuid references people.employees(id), asset_id uuid references ops.assets(id) on delete set null,
  note text, by_id uuid, at timestamptz not null default now(), returned_at timestamptz, returned_by uuid);
create index if not exists item_out_item on inv.item_out (item_id) where returned_at is null;
create index if not exists item_out_person on inv.item_out (person_id) where returned_at is null;

create table if not exists inv.licenses (
  id uuid primary key default gen_random_uuid(), group_id uuid not null references ops.asset_groups(id),
  name text not null check (length(trim(name)) between 1 and 160), category_id uuid references inv.ref(id), manufacturer_id uuid references inv.ref(id),
  product_key text, seats integer not null default 1 check (seats between 1 and 100000), licensed_to text, licensed_email text,
  supplier_id uuid, order_no text, purchase_cost numeric(14, 2), currency text, purchase_date date, expires_on date, renew_on date,
  reassignable boolean not null default true, notes text, active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table if not exists inv.license_seats (
  id uuid primary key default gen_random_uuid(), license_id uuid not null references inv.licenses(id) on delete cascade,
  person_id uuid references people.employees(id), asset_id uuid references ops.assets(id) on delete set null,
  note text, by_id uuid, at timestamptz not null default now(), returned_at timestamptz, returned_by uuid,
  check ((person_id is null) <> (asset_id is null)));
create index if not exists seats_license on inv.license_seats (license_id) where returned_at is null;

create table if not exists inv.maintenance (
  id uuid primary key default gen_random_uuid(), asset_id uuid not null references ops.assets(id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 200), type_id uuid references inv.ref(id), supplier_id uuid,
  start_on date not null default (now() at time zone 'Asia/Bangkok')::date, done_on date, cost numeric(14, 2), currency text,
  under_warranty boolean not null default false, repeat_months integer check (repeat_months is null or repeat_months between 1 and 120),
  notes text, status text not null default 'open' check (status in ('open', 'done')),
  by_id uuid, created_at timestamptz not null default now(), done_by uuid);
create index if not exists maint_asset on inv.maintenance (asset_id);

create table if not exists inv.kits (
  id uuid primary key default gen_random_uuid(), name text not null unique check (length(trim(name)) between 1 and 120), name_th text,
  is_default boolean not null default false, active boolean not null default true, created_at timestamptz not null default now());
create unique index if not exists kits_one_default on inv.kits (is_default) where is_default;
create table if not exists inv.kit_lines (
  id uuid primary key default gen_random_uuid(), kit_id uuid not null references inv.kits(id) on delete cascade,
  kind text not null check (kind in ('model', 'accessory', 'consumable', 'license')), ref_id uuid not null,
  qty integer not null default 1 check (qty between 1 and 50));
create table if not exists inv.kit_queue (
  employee_id uuid primary key references people.employees(id) on delete cascade, added_at timestamptz not null default now(),
  given_at timestamptz, given_by uuid);

alter table inv.items enable row level security;
alter table inv.item_out enable row level security;
alter table inv.licenses enable row level security;
alter table inv.license_seats enable row level security;
alter table inv.maintenance enable row level security;
alter table inv.kits enable row level security;
alter table inv.kit_lines enable row level security;
alter table inv.kit_queue enable row level security;

create or replace function app.inv_item_right(p_kind text) returns text language sql immutable set search_path = '' as $$
  select case p_kind when 'accessory' then 'accessories.edit' when 'component' then 'components.edit' when 'consumable' then 'consumables.edit' end;
$$;
create or replace function app.inv_left(p_item uuid) returns integer language sql stable security definer set search_path = '' as $$
  select i.qty - coalesce((select sum(o.qty) from inv.item_out o where o.item_id = p_item and (o.returned_at is null or i.kind = 'consumable')), 0)::int
    from inv.items i where i.id = p_item;
$$;



-- Assets revision, part B: asset save with order details, detail with tabs, links, check out/in, files
create or replace function public.asset_save(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := app.me(); r ops.assets; old ops.assets; g ops.asset_groups; d jsonb := '{}'::jsonb; f jsonb; v jsonb; c text; acc text;
  st inv.ref; stat text; po record; sup uuid; ono text; cost numeric; cur text; pdate date; intake uuid;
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
  acc := nullif(upper(trim(coalesce(p->>'accounting_no', ''))), '');
  if acc is not null and length(acc) > 40 then raise exception 'The accounting number has 40 characters at most.'; end if;
  -- status: a status label decides the base state (deployable/pending = in use, undeployable = out of service, archived = retired)
  stat := coalesce(nullif(p->>'status', ''), old.status, 'active');
  if nullif(p->>'status_id', '') is not null then
    select * into st from inv.ref where id = (p->>'status_id')::uuid and kind = 'status';
    if st.id is null then raise exception 'Choose a status.'; end if;
    stat := case st.extra->>'type' when 'undeployable' then 'out_of_service' when 'archived' then 'retired' else 'active' end;
  end if;
  -- order details: from a received purchase when one is linked, otherwise typed here
  intake := nullif(p->>'intake_id', '')::uuid;
  sup := nullif(p->>'supplier_id', '')::uuid; ono := nullif(trim(p->>'order_no'), ''); cost := nullif(p->>'purchase_cost', '')::numeric;
  cur := upper(coalesce(nullif(trim(p->>'currency'), ''), (select value #>> '{}' from app.settings where key = 'assets.currency'), 'THB'));
  pdate := nullif(p->>'purchase_date', '')::date;
  if intake is not null then
    select i.id, i.team, o.ref, o.supplier_id, ol.unit_price, rc.received_on into po
      from pc.asset_intake i join pc.order_lines ol on ol.id = i.order_line_id join pc.orders o on o.id = ol.order_id
      left join pc.receipts rc on rc.id = i.receipt_id where i.id = intake;
    if po.id is null then raise exception 'That purchase was not found.'; end if;
    sup := po.supplier_id; ono := po.ref; cost := po.unit_price; cur := 'THB'; pdate := po.received_on;
  end if;
  if cur !~ '^[A-Z]{3}$' then raise exception 'Use a 3-letter currency code like THB.'; end if;
  c := upper(trim(coalesce(p->>'code', '')));
  if c = '' and old.id is not null then c := old.code; end if;
  if c = '' then
    perform pg_advisory_xact_lock(hashtext('asset-code'));
    c := app.next_asset_code(g.id, nullif(p->>'asset_type', ''), nullif(p->>'unit_id', '')::uuid);
  end if;
  insert into ops.assets (id, code, name, name_th, category, group_id, asset_type, site_id, unit_id, location, make, model, serial_no,
                          installed_on, criticality, status, notes, responsible_id, details, holds_pd, accounting_no,
                          model_id, status_id, supplier_id, order_no, purchase_cost, currency, purchase_date, warranty_months, intake_id)
  values (coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid()), c, trim(p->>'name'), nullif(p->>'name_th', ''),
          coalesce(nullif(p->>'asset_type', ''), 'General'), g.id, nullif(p->>'asset_type', ''), nullif(p->>'site_id', '')::uuid,
          nullif(p->>'unit_id', '')::uuid, nullif(p->>'location', ''), nullif(p->>'make', ''), nullif(p->>'model', ''),
          nullif(p->>'serial_no', ''), nullif(p->>'installed_on', '')::date, coalesce(nullif(p->>'criticality', ''), 'medium'),
          stat, nullif(p->>'notes', ''), nullif(p->>'responsible_id', '')::uuid, d,
          coalesce((p->>'holds_pd')::boolean, false), acc,
          nullif(p->>'model_id', '')::uuid, nullif(p->>'status_id', '')::uuid, sup, ono, cost, cur, pdate,
          nullif(p->>'warranty_months', '')::int, intake)
  on conflict (id) do update set code = excluded.code, name = excluded.name, name_th = excluded.name_th, category = excluded.category,
    group_id = excluded.group_id, asset_type = excluded.asset_type, site_id = excluded.site_id, unit_id = excluded.unit_id,
    location = excluded.location, make = excluded.make, model = excluded.model, serial_no = excluded.serial_no,
    installed_on = excluded.installed_on, criticality = excluded.criticality, status = excluded.status, notes = excluded.notes,
    responsible_id = excluded.responsible_id, details = excluded.details, holds_pd = excluded.holds_pd, accounting_no = excluded.accounting_no,
    model_id = excluded.model_id, status_id = excluded.status_id, supplier_id = excluded.supplier_id, order_no = excluded.order_no,
    purchase_cost = excluded.purchase_cost, currency = excluded.currency, purchase_date = excluded.purchase_date,
    warranty_months = excluded.warranty_months, intake_id = excluded.intake_id
  returning * into r;
  if intake is not null and (old.intake_id is distinct from intake) then
    update pc.asset_intake set asset_ids = array(select distinct x from unnest(coalesce(asset_ids, '{}') || r.id) x) where id = intake;
  end if;
  perform app.inv_log('asset', r.id, case when old.id is null then 'created' else 'changed' end,
    case when old.id is not null and old.status_id is distinct from r.status_id then jsonb_build_object('status', (select name from inv.ref where id = r.status_id)) else '{}'::jsonb end);
  return to_jsonb(r);
end $$;

-- purchases received and waiting to be registered, for the add-asset form (Procurement on)
create or replace function public.inv_intake_open() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if app.me() is null then raise exception 'Not signed in.' using errcode = '42501'; end if;
  if app.inv_owner('purchase') <> 'procurement' then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'team', i.team, 'description', i.description, 'qty', i.qty,
      'registered', coalesce(array_length(i.asset_ids, 1), 0), 'order_ref', o.ref, 'supplier', app.inv_supplier_name(o.supplier_id),
      'unit_price', ol.unit_price, 'received_on', rc.received_on, 'site_id', i.site_id) order by i.created_at desc)
    from pc.asset_intake i join pc.order_lines ol on ol.id = i.order_line_id join pc.orders o on o.id = ol.order_id
    left join pc.receipts rc on rc.id = i.receipt_id
   where i.status <> 'done'), '[]'::jsonb);
end $$;

-- one asset with what its tabs show
create or replace function public.asset_detail(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a ops.assets; me uuid := app.me();
begin
  select * into a from ops.assets where id = p_id;
  if a.id is null or not (app.inv_view(a.group_id) or a.assigned_to = me) then raise exception 'Asset not found.'; end if;
  return jsonb_build_object(
    'asset', (select to_jsonb(v) from public.assets v where v.id = p_id),
    'can_edit', app.manages_group(a.group_id), 'can_checkout', app.inv_edit(a.group_id, 'checkout'),
    'can_maint', app.inv_edit(a.group_id, 'maintenance.edit'), 'can_files', app.in_group(a.group_id),
    'links', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'code', o.code, 'name', o.name, 'name_th', o.name_th, 'note', l.note, 'status', o.status))
        from inv.links l join ops.assets o on o.id = case when l.a = p_id then l.b else l.a end where l.a = p_id or l.b = p_id), '[]'::jsonb),
    'children', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'code', o.code, 'name', o.name)) from ops.assets o where o.parent_id = p_id), '[]'::jsonb),
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'path', f.path, 'name', f.name, 'size', f.size_b, 'by', app.person_name(f.by_id), 'by_me', f.by_id = me, 'at', f.at) order by f.at desc)
        from inv.files f where f.asset_id = p_id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('action', e.action, 'detail', e.detail, 'by', app.person_name(e.by_id), 'at', e.at) order by e.at desc)
        from (select * from inv.events e where e.item_id = p_id order by e.at desc limit 200) e), '[]'::jsonb),
    'handovers', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'from', app.person_name(h.from_id), 'to', app.person_name(h.to_id), 'status', h.status,
        'note', h.note, 'by', app.person_name(h.by_id), 'at', h.created_at) order by h.created_at desc) from ops.asset_handovers h where h.asset_id = p_id), '[]'::jsonb),
    'maintenance', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'title', m.title, 'type', t.name, 'type_th', t.name_th, 'status', m.status,
        'start_on', m.start_on, 'done_on', m.done_on, 'cost', m.cost, 'currency', m.currency, 'supplier', app.inv_supplier_name(m.supplier_id)) order by m.start_on desc)
        from inv.maintenance m left join inv.ref t on t.id = m.type_id where m.asset_id = p_id), '[]'::jsonb),
    'jobs', coalesce((select jsonb_agg(jsonb_build_object('ref', w.ref, 'title', w.title, 'status', w.status, 'team', w.team, 'due_on', w.due_on, 'completed_at', w.completed_at) order by w.created_at desc)
        from ops.work_orders w where w.asset_id = p_id), '[]'::jsonb),
    'attached', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('kind', i.kind, 'name', i.name, 'qty', o.qty, 'at', o.at) x from inv.item_out o join inv.items i on i.id = o.item_id
         where o.asset_id = p_id and o.returned_at is null
        union all
        select jsonb_build_object('kind', 'license', 'name', l.name, 'qty', 1, 'at', s.at) from inv.license_seats s join inv.licenses l on l.id = s.license_id
         where s.asset_id = p_id and s.returned_at is null) q), '[]'::jsonb));
end $$;

create or replace function public.asset_link(p_a uuid, p_b uuid, p_on boolean, p_note text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare ga uuid; gb uuid; x uuid := least(p_a, p_b); y uuid := greatest(p_a, p_b);
begin
  select group_id into ga from ops.assets where id = p_a;
  select group_id into gb from ops.assets where id = p_b;
  if ga is null or gb is null or p_a = p_b then raise exception 'Choose another asset.'; end if;
  perform app.inv_need(ga, 'checkout');
  if not app.inv_view(gb) then raise exception 'Asset not found.'; end if;
  if p_on then
    insert into inv.links (a, b, note, by_id) values (x, y, left(p_note, 300), app.me()) on conflict (a, b) do update set note = excluded.note;
  else
    delete from inv.links where a = x and b = y;
  end if;
  perform app.inv_log('asset', p_a, case when p_on then 'linked' else 'unlinked' end, jsonb_build_object('asset', (select code from ops.assets where id = p_b)));
  perform app.inv_log('asset', p_b, case when p_on then 'linked' else 'unlinked' end, jsonb_build_object('asset', (select code from ops.assets where id = p_a)));
  return jsonb_build_object('ok', true);
end $$;

-- hand-over to a person keeps its accept step; giving to a place or into another asset is immediate
create or replace function public.handover_start(p_id uuid, p_asset uuid, p_to uuid, p_note text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := app.me(); a ops.assets; h ops.asset_handovers; s jsonb; st inv.ref;
begin
  select * into h from ops.asset_handovers where id = p_id;
  if found then return to_jsonb(h); end if;
  select * into a from ops.assets where id = p_asset for update;
  if not found or not app.inv_view(a.group_id) then raise exception 'Asset not found.'; end if;
  perform app.inv_need(a.group_id, 'checkout');
  if a.status = 'retired' then raise exception 'This asset is retired.'; end if;
  if a.status_id is not null then
    select * into st from inv.ref where id = a.status_id;
    if st.extra->>'type' <> 'deployable' then raise exception 'Its status (%) does not allow check-out. Set a ready status first.', st.name; end if;
  elsif a.status <> 'active' then raise exception 'This asset is out of service.';
  end if;
  if a.parent_id is not null then raise exception 'It sits inside another asset. Check it in first.'; end if;
  if not exists (select 1 from people.employees e where e.id = p_to and e.status = 'active') then raise exception 'Choose an active employee.'; end if;
  if p_to = a.assigned_to then raise exception 'This person already holds it.'; end if;
  if exists (select 1 from ops.asset_handovers x where x.asset_id = p_asset and x.status = 'pending') then
    raise exception 'A handover for this asset is already waiting.';
  end if;
  s := coalesce((select value from app.settings where key = 'assets.handover'), '{}'::jsonb);
  if coalesce((s->>'on')::boolean, true) then
    insert into ops.asset_handovers (id, asset_id, from_id, to_id, note, by_id, statement, due_on)
    values (p_id, p_asset, a.assigned_to, p_to, left(p_note, 1000), me, s->>'statement',
            (now() at time zone 'Asia/Bangkok')::date + coalesce((s->>'days')::int, 7))
    returning * into h;
  else
    insert into ops.asset_handovers (id, asset_id, from_id, to_id, note, by_id, status, responded_at)
    values (p_id, p_asset, a.assigned_to, p_to, left(p_note, 1000), me, 'accepted', now())
    returning * into h;
    update ops.assets set assigned_to = p_to where id = p_asset;
  end if;
  return to_jsonb(h);
end $$;

create or replace function public.asset_return(p_asset uuid, p_note text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare a ops.assets;
begin
  select * into a from ops.assets where id = p_asset for update;
  if not found or not app.inv_edit(a.group_id, 'checkout') then raise exception 'Only a manager of this group, or someone in it with the check-out right, can do this.' using errcode = '42501'; end if;
  update ops.asset_handovers set status = 'cancelled', responded_at = now() where asset_id = p_asset and status = 'pending';
  insert into ops.asset_handovers (id, asset_id, from_id, to_id, note, by_id, status, responded_at)
  select gen_random_uuid(), a.id, a.assigned_to, app.me(), coalesce(left(p_note, 1000), 'Returned to stock'), app.me(), 'accepted', now()
   where a.assigned_to is not null;
  if a.parent_id is not null then perform app.inv_log('asset', a.id, 'checked_in', jsonb_build_object('from_asset', (select code from ops.assets where id = a.parent_id))); end if;
  update ops.assets set assigned_to = null, parent_id = null where id = p_asset returning * into a;
  return to_jsonb(a);
end $$;

create or replace function public.asset_place(p_asset uuid, p_kind text, p_site uuid, p_location text, p_parent uuid, p_note text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare a ops.assets; st inv.ref; par ops.assets;
begin
  select * into a from ops.assets where id = p_asset for update;
  if a.id is null then raise exception 'Asset not found.'; end if;
  perform app.inv_need(a.group_id, 'checkout');
  if a.status_id is not null then
    select * into st from inv.ref where id = a.status_id;
    if st.extra->>'type' <> 'deployable' then raise exception 'Its status (%) does not allow check-out. Set a ready status first.', st.name; end if;
  elsif a.status <> 'active' then raise exception 'This asset is out of service.';
  end if;
  if exists (select 1 from ops.asset_handovers x where x.asset_id = p_asset and x.status = 'pending') then raise exception 'A handover for this asset is waiting. Cancel it first.'; end if;
  if a.assigned_to is not null then raise exception 'Someone holds it. Check it in first.'; end if;
  if p_kind = 'place' then
    if p_site is null and coalesce(trim(p_location), '') = '' then raise exception 'Choose a site or type a location.'; end if;
    update ops.assets set site_id = coalesce(p_site, site_id), location = coalesce(nullif(trim(p_location), ''), location), parent_id = null where id = p_asset returning * into a;
    perform app.inv_log('asset', a.id, 'checked_out_place', jsonb_build_object('site', (select name from ops.sites where id = a.site_id), 'location', a.location, 'note', left(p_note, 300)));
  elsif p_kind = 'asset' then
    select * into par from ops.assets where id = p_parent;
    if par.id is null or par.id = a.id or not app.inv_view(par.group_id) then raise exception 'Choose another asset.'; end if;
    if par.parent_id = a.id then raise exception 'These two assets would sit inside each other.'; end if;
    update ops.assets set parent_id = par.id, site_id = par.site_id, location = par.location where id = p_asset returning * into a;
    perform app.inv_log('asset', a.id, 'checked_out_asset', jsonb_build_object('asset', par.code, 'note', left(p_note, 300)));
    perform app.inv_log('asset', par.id, 'got_asset', jsonb_build_object('asset', a.code));
  else raise exception 'Unknown check-out.';
  end if;
  return to_jsonb(a);
end $$;

create or replace function public.asset_file_add(p_asset uuid, p_path text, p_name text, p_size bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
declare a ops.assets; r inv.files;
begin
  select * into a from ops.assets where id = p_asset;
  if a.id is null or not app.in_group(a.group_id) then raise exception 'Only people in this asset group can add files.' using errcode = '42501'; end if;
  if p_path !~ ('^' || a.group_id::text || '/' || a.id::text || '/[A-Za-z0-9._-]{1,140}$') then raise exception 'Bad file path.'; end if;
  insert into inv.files (asset_id, group_id, path, name, size_b, by_id) values (a.id, a.group_id, p_path, left(p_name, 200), p_size, app.me()) returning * into r;
  perform app.inv_log('asset', a.id, 'file_added', jsonb_build_object('name', r.name));
  return to_jsonb(r);
end $$;

create or replace function public.asset_file_delete(p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r inv.files;
begin
  select * into r from inv.files where id = p_id;
  if r.id is null then raise exception 'Not found.'; end if;
  if not (app.manages_group(r.group_id) or r.by_id = app.me()) then raise exception 'Only the person who added it or a group manager can remove it.' using errcode = '42501'; end if;
  delete from inv.files where id = p_id;
  perform app.inv_log('asset', r.asset_id, 'file_removed', jsonb_build_object('name', r.name));
  return jsonb_build_object('path', r.path);
end $$;

insert into storage.buckets (id, name, public, file_size_limit) values ('asset-files', 'asset-files', false, 10485760) on conflict (id) do nothing;
drop policy if exists asset_files_read on storage.objects;
create policy asset_files_read on storage.objects for select to authenticated using (bucket_id = 'asset-files'
  and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$' and app.inv_view(((storage.foldername(name))[1])::uuid));
drop policy if exists asset_files_insert on storage.objects;
create policy asset_files_insert on storage.objects for insert to authenticated with check (bucket_id = 'asset-files'
  and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$' and app.in_group(((storage.foldername(name))[1])::uuid) and (select app.aal2()));
drop policy if exists asset_files_delete on storage.objects;
create policy asset_files_delete on storage.objects for delete to authenticated using (bucket_id = 'asset-files'
  and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$' and app.in_group(((storage.foldername(name))[1])::uuid) and (select app.aal2()));


-- ---------- accessories, components, consumables ----------
create or replace function public.inv_items(p_kind text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if app.me() is null then raise exception 'Not signed in.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'items', coalesce((select jsonb_agg(to_jsonb(i) || jsonb_build_object('left', app.inv_left(i.id), 'group_name', g.name,
        'category', c.name, 'manufacturer', mf.name, 'supplier', app.inv_supplier_name(i.supplier_id), 'site_name', s.name,
        'can_edit', app.inv_edit(i.group_id, app.inv_item_right(i.kind)), 'can_out', app.inv_edit(i.group_id, 'checkout')) order by i.name)
      from inv.items i join ops.asset_groups g on g.id = i.group_id left join inv.ref c on c.id = i.category_id left join inv.ref mf on mf.id = i.manufacturer_id
      left join ops.sites s on s.id = i.site_id where i.kind = p_kind and app.inv_view(i.group_id)), '[]'::jsonb),
    'facility_stock', case when p_kind = 'consumable' and app.inv_owner('stock') = 'facility' then
      coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'code', s.code, 'name', s.name, 'name_th', s.name_th, 'category', s.category, 'unit', s.unit,
        'on_hand', (select coalesce(sum(app.stock_on_hand(s.id, st.id)), 0) from ops.sites st), 'min_qty', s.min_qty) order by s.name)
        from ops.stock_items s where s.active), '[]'::jsonb) end);
end $$;

create or replace function public.inv_item_save(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r inv.items; old inv.items; k text := p->>'kind'; g uuid := nullif(p->>'group_id', '')::uuid; out_n int;
begin
  if k not in ('accessory', 'component', 'consumable') then raise exception 'Unknown kind.'; end if;
  if nullif(p->>'id', '') is not null then
    select * into old from inv.items where id = (p->>'id')::uuid for update;
    if old.id is not null then perform app.inv_need(old.group_id, app.inv_item_right(old.kind)); k := old.kind; end if;
  end if;
  if g is null then raise exception 'Choose an asset group.'; end if;
  perform app.inv_need(g, app.inv_item_right(k));
  if length(trim(coalesce(p->>'name', ''))) = 0 then raise exception 'Give it a name.'; end if;
  if old.id is not null then
    out_n := old.qty - app.inv_left(old.id);
    if coalesce((p->>'qty')::int, 0) < out_n then raise exception 'The total cannot be below the % already given out.', out_n; end if;
  end if;
  insert into inv.items (id, kind, group_id, name, name_th, category_id, manufacturer_id, model_no, item_no, qty, min_qty, site_id, location,
                         supplier_id, order_no, purchase_cost, currency, purchase_date, notes, active)
  values (coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid()), k, g, trim(p->>'name'), nullif(trim(p->>'name_th'), ''),
          nullif(p->>'category_id', '')::uuid, nullif(p->>'manufacturer_id', '')::uuid, nullif(trim(p->>'model_no'), ''), nullif(trim(p->>'item_no'), ''),
          coalesce((p->>'qty')::int, 0), coalesce((p->>'min_qty')::int, 0), nullif(p->>'site_id', '')::uuid, nullif(trim(p->>'location'), ''),
          nullif(p->>'supplier_id', '')::uuid, nullif(trim(p->>'order_no'), ''), nullif(p->>'purchase_cost', '')::numeric,
          upper(coalesce(nullif(trim(p->>'currency'), ''), (select value #>> '{}' from app.settings where key = 'assets.currency'), 'THB')),
          nullif(p->>'purchase_date', '')::date, nullif(trim(p->>'notes'), ''), coalesce((p->>'active')::boolean, true))
  on conflict (id) do update set group_id = excluded.group_id, name = excluded.name, name_th = excluded.name_th, category_id = excluded.category_id,
    manufacturer_id = excluded.manufacturer_id, model_no = excluded.model_no, item_no = excluded.item_no, qty = excluded.qty, min_qty = excluded.min_qty,
    site_id = excluded.site_id, location = excluded.location, supplier_id = excluded.supplier_id, order_no = excluded.order_no,
    purchase_cost = excluded.purchase_cost, currency = excluded.currency, purchase_date = excluded.purchase_date, notes = excluded.notes,
    active = excluded.active, updated_at = now()
  returning * into r;
  perform app.inv_log(k, r.id, case when old.id is null then 'created' else 'changed' end, jsonb_build_object('qty', r.qty));
  return to_jsonb(r);
end $$;

create or replace function public.inv_item_out(p_item uuid, p_qty integer, p_person uuid, p_asset uuid, p_note text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare i inv.items; r inv.item_out; ag uuid;
begin
  select * into i from inv.items where id = p_item for update;
  if i.id is null or not i.active then raise exception 'Item not found.'; end if;
  perform app.inv_need(i.group_id, 'checkout');
  if coalesce(p_qty, 0) < 1 then raise exception 'Give at least 1.'; end if;
  if (p_person is null) = (p_asset is null) then raise exception 'Choose a person or an asset.'; end if;
  if i.kind = 'consumable' and p_asset is not null then raise exception 'Consumables go to people only.'; end if;
  if i.kind = 'component' and p_person is not null then raise exception 'Components go into assets only.'; end if;
  if p_person is not null and not exists (select 1 from people.employees e where e.id = p_person and e.status = 'active') then raise exception 'Choose an active employee.'; end if;
  if p_asset is not null then
    select group_id into ag from ops.assets where id = p_asset;
    if ag is null or not app.inv_view(ag) then raise exception 'Asset not found.'; end if;
  end if;
  if app.inv_left(i.id) < p_qty then raise exception 'Only % left.', app.inv_left(i.id); end if;
  insert into inv.item_out (item_id, qty, person_id, asset_id, note, by_id, returned_at)
  values (i.id, p_qty, p_person, p_asset, left(p_note, 500), app.me(), null) returning * into r;
  perform app.inv_log(i.kind, i.id, 'checked_out', jsonb_build_object('qty', p_qty, 'to', coalesce(app.person_name(p_person), (select code from ops.assets where id = p_asset))));
  if p_asset is not null then perform app.inv_log('asset', p_asset, 'got_' || i.kind, jsonb_build_object('name', i.name, 'qty', p_qty)); end if;
  return to_jsonb(r);
end $$;

create or replace function public.inv_item_return(p_out uuid, p_note text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare o inv.item_out; i inv.items;
begin
  select * into o from inv.item_out where id = p_out for update;
  select * into i from inv.items where id = o.item_id;
  if o.id is null or o.returned_at is not null then raise exception 'Not found or already back.'; end if;
  if i.kind = 'consumable' then raise exception 'Consumables are used up and do not come back.'; end if;
  perform app.inv_need(i.group_id, 'checkout');
  update inv.item_out set returned_at = now(), returned_by = app.me(), note = coalesce(note || ' · ', '') || coalesce(left(p_note, 300), '') where id = p_out returning * into o;
  perform app.inv_log(i.kind, i.id, 'checked_in', jsonb_build_object('qty', o.qty, 'from', coalesce(app.person_name(o.person_id), (select code from ops.assets where id = o.asset_id))));
  return to_jsonb(o);
end $$;

create or replace function public.inv_item_detail(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare i inv.items;
begin
  select * into i from inv.items where id = p_id;
  if i.id is null or not app.inv_view(i.group_id) then raise exception 'Not found.'; end if;
  return jsonb_build_object('item', to_jsonb(i) || jsonb_build_object('left', app.inv_left(i.id)),
    'outs', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'qty', o.qty, 'person', app.person_name(o.person_id), 'asset', a.code, 'asset_name', a.name,
        'note', o.note, 'by', app.person_name(o.by_id), 'at', o.at, 'returned_at', o.returned_at) order by o.at desc)
      from inv.item_out o left join ops.assets a on a.id = o.asset_id where o.item_id = p_id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('action', e.action, 'detail', e.detail, 'by', app.person_name(e.by_id), 'at', e.at) order by e.at desc)
      from inv.events e where e.item_id = p_id), '[]'::jsonb));
end $$;

-- ---------- licenses ----------
create or replace function public.inv_licenses() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if app.me() is null then raise exception 'Not signed in.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg((to_jsonb(l) - 'product_key') || jsonb_build_object(
      'used', (select count(*) from inv.license_seats s where s.license_id = l.id and s.returned_at is null),
      'group_name', g.name, 'manufacturer', mf.name, 'category', c.name, 'supplier', app.inv_supplier_name(l.supplier_id),
      'has_key', l.product_key is not null, 'can_edit', app.inv_edit(l.group_id, 'licenses.edit'), 'can_out', app.inv_edit(l.group_id, 'checkout')) order by l.name)
    from inv.licenses l join ops.asset_groups g on g.id = l.group_id left join inv.ref mf on mf.id = l.manufacturer_id left join inv.ref c on c.id = l.category_id
   where app.inv_view(l.group_id)), '[]'::jsonb);
end $$;

create or replace function public.inv_license_save(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r inv.licenses; old inv.licenses; g uuid := nullif(p->>'group_id', '')::uuid; used int := 0;
begin
  if nullif(p->>'id', '') is not null then
    select * into old from inv.licenses where id = (p->>'id')::uuid for update;
    if old.id is not null then perform app.inv_need(old.group_id, 'licenses.edit');
      used := (select count(*) from inv.license_seats s where s.license_id = old.id and s.returned_at is null); end if;
  end if;
  if g is null then raise exception 'Choose an asset group.'; end if;
  perform app.inv_need(g, 'licenses.edit');
  if length(trim(coalesce(p->>'name', ''))) = 0 then raise exception 'Give the license a name.'; end if;
  if coalesce((p->>'seats')::int, 1) < used then raise exception 'Seats cannot be below the % in use.', used; end if;
  insert into inv.licenses (id, group_id, name, category_id, manufacturer_id, product_key, seats, licensed_to, licensed_email, supplier_id, order_no,
                            purchase_cost, currency, purchase_date, expires_on, renew_on, reassignable, notes, active)
  values (coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid()), g, trim(p->>'name'), nullif(p->>'category_id', '')::uuid, nullif(p->>'manufacturer_id', '')::uuid,
          case when p ? 'product_key' then nullif(trim(p->>'product_key'), '') else old.product_key end,
          coalesce((p->>'seats')::int, 1), nullif(trim(p->>'licensed_to'), ''), nullif(trim(p->>'licensed_email'), ''),
          nullif(p->>'supplier_id', '')::uuid, nullif(trim(p->>'order_no'), ''), nullif(p->>'purchase_cost', '')::numeric,
          upper(coalesce(nullif(trim(p->>'currency'), ''), (select value #>> '{}' from app.settings where key = 'assets.currency'), 'THB')),
          nullif(p->>'purchase_date', '')::date, nullif(p->>'expires_on', '')::date, nullif(p->>'renew_on', '')::date,
          coalesce((p->>'reassignable')::boolean, true), nullif(trim(p->>'notes'), ''), coalesce((p->>'active')::boolean, true))
  on conflict (id) do update set group_id = excluded.group_id, name = excluded.name, category_id = excluded.category_id, manufacturer_id = excluded.manufacturer_id,
    product_key = excluded.product_key, seats = excluded.seats, licensed_to = excluded.licensed_to, licensed_email = excluded.licensed_email,
    supplier_id = excluded.supplier_id, order_no = excluded.order_no, purchase_cost = excluded.purchase_cost, currency = excluded.currency,
    purchase_date = excluded.purchase_date, expires_on = excluded.expires_on, renew_on = excluded.renew_on, reassignable = excluded.reassignable,
    notes = excluded.notes, active = excluded.active, updated_at = now()
  returning * into r;
  perform app.inv_log('license', r.id, case when old.id is null then 'created' else 'changed' end, jsonb_build_object('seats', r.seats));
  return to_jsonb(r) - 'product_key';
end $$;

create or replace function public.inv_license_detail(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare l inv.licenses;
begin
  select * into l from inv.licenses where id = p_id;
  if l.id is null or not app.inv_view(l.group_id) then raise exception 'Not found.'; end if;
  return jsonb_build_object(
    'license', (to_jsonb(l) - 'product_key') || jsonb_build_object('product_key', case when app.inv_edit(l.group_id, 'licenses.edit') then l.product_key end,
       'used', (select count(*) from inv.license_seats s where s.license_id = l.id and s.returned_at is null)),
    'seats', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'person', app.person_name(s.person_id), 'asset', a.code, 'asset_name', a.name,
        'note', s.note, 'by', app.person_name(s.by_id), 'at', s.at, 'returned_at', s.returned_at) order by s.at desc)
      from inv.license_seats s left join ops.assets a on a.id = s.asset_id where s.license_id = p_id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('action', e.action, 'detail', e.detail, 'by', app.person_name(e.by_id), 'at', e.at) order by e.at desc)
      from inv.events e where e.item_id = p_id), '[]'::jsonb));
end $$;

create or replace function public.inv_license_seat(p_license uuid, p_person uuid, p_asset uuid, p_note text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare l inv.licenses; r inv.license_seats; ag uuid;
begin
  select * into l from inv.licenses where id = p_license for update;
  if l.id is null or not l.active then raise exception 'License not found.'; end if;
  perform app.inv_need(l.group_id, 'checkout');
  if (p_person is null) = (p_asset is null) then raise exception 'Choose a person or an asset.'; end if;
  if p_person is not null and not exists (select 1 from people.employees e where e.id = p_person and e.status = 'active') then raise exception 'Choose an active employee.'; end if;
  if p_asset is not null then select group_id into ag from ops.assets where id = p_asset; if ag is null or not app.inv_view(ag) then raise exception 'Asset not found.'; end if; end if;
  if (select count(*) from inv.license_seats s where s.license_id = l.id and s.returned_at is null) >= l.seats then raise exception 'All % seats are in use.', l.seats; end if;
  insert into inv.license_seats (license_id, person_id, asset_id, note, by_id) values (l.id, p_person, p_asset, left(p_note, 500), app.me()) returning * into r;
  perform app.inv_log('license', l.id, 'checked_out', jsonb_build_object('to', coalesce(app.person_name(p_person), (select code from ops.assets where id = p_asset))));
  if p_asset is not null then perform app.inv_log('asset', p_asset, 'got_license', jsonb_build_object('name', l.name)); end if;
  return to_jsonb(r);
end $$;

create or replace function public.inv_seat_return(p_seat uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s inv.license_seats; l inv.licenses;
begin
  select * into s from inv.license_seats where id = p_seat for update;
  select * into l from inv.licenses where id = s.license_id;
  if s.id is null or s.returned_at is not null then raise exception 'Not found or already back.'; end if;
  perform app.inv_need(l.group_id, 'checkout');
  if not l.reassignable then raise exception 'This license cannot be moved to someone else once given.'; end if;
  update inv.license_seats set returned_at = now(), returned_by = app.me() where id = p_seat returning * into s;
  perform app.inv_log('license', l.id, 'checked_in', jsonb_build_object('from', coalesce(app.person_name(s.person_id), (select code from ops.assets where id = s.asset_id))));
  return to_jsonb(s);
end $$;

-- ---------- maintenance ----------
create or replace function public.inv_maint_list() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if app.me() is null then raise exception 'Not signed in.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'records', coalesce((select jsonb_agg(to_jsonb(m) || jsonb_build_object('asset_code', a.code, 'asset_name', a.name, 'asset_name_th', a.name_th, 'group_id', a.group_id,
        'type', t.name, 'type_th', t.name_th, 'supplier', app.inv_supplier_name(m.supplier_id), 'can_edit', app.inv_edit(a.group_id, 'maintenance.edit'))
        order by (m.status = 'done'), m.start_on desc)
      from inv.maintenance m join ops.assets a on a.id = m.asset_id left join inv.ref t on t.id = m.type_id where app.inv_view(a.group_id)), '[]'::jsonb),
    'jobs', coalesce((select jsonb_agg(jsonb_build_object('ref', w.ref, 'title', w.title, 'status', w.status, 'team', w.team, 'due_on', w.due_on,
        'asset_code', a.code, 'asset_name', a.name, 'completed_at', w.completed_at) order by w.due_on nulls last)
      from ops.work_orders w join ops.assets a on a.id = w.asset_id where app.inv_view(a.group_id) and w.status in ('open', 'in_progress', 'on_hold')), '[]'::jsonb));
end $$;

create or replace function public.inv_maint_save(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r inv.maintenance; old inv.maintenance; a ops.assets;
begin
  if nullif(p->>'id', '') is not null then select * into old from inv.maintenance where id = (p->>'id')::uuid for update; end if;
  select * into a from ops.assets where id = coalesce(old.asset_id, nullif(p->>'asset_id', '')::uuid);
  if a.id is null then raise exception 'Choose an asset.'; end if;
  perform app.inv_need(a.group_id, 'maintenance.edit');
  if length(trim(coalesce(p->>'title', ''))) = 0 then raise exception 'Give it a title.'; end if;
  if nullif(p->>'type_id', '') is not null and not exists (select 1 from inv.ref where id = (p->>'type_id')::uuid and kind = 'mtype') then raise exception 'Choose a type.'; end if;
  insert into inv.maintenance (id, asset_id, title, type_id, supplier_id, start_on, cost, currency, under_warranty, repeat_months, notes, by_id)
  values (coalesce(old.id, gen_random_uuid()), a.id, trim(p->>'title'), nullif(p->>'type_id', '')::uuid, nullif(p->>'supplier_id', '')::uuid,
          coalesce(nullif(p->>'start_on', '')::date, (now() at time zone 'Asia/Bangkok')::date), nullif(p->>'cost', '')::numeric,
          upper(coalesce(nullif(trim(p->>'currency'), ''), (select value #>> '{}' from app.settings where key = 'assets.currency'), 'THB')),
          coalesce((p->>'under_warranty')::boolean, false), nullif(p->>'repeat_months', '')::int, nullif(trim(p->>'notes'), ''), app.me())
  on conflict (id) do update set title = excluded.title, type_id = excluded.type_id, supplier_id = excluded.supplier_id, start_on = excluded.start_on,
    cost = excluded.cost, currency = excluded.currency, under_warranty = excluded.under_warranty, repeat_months = excluded.repeat_months, notes = excluded.notes
  returning * into r;
  perform app.inv_log('asset', a.id, case when old.id is null then 'maint_added' else 'maint_changed' end, jsonb_build_object('title', r.title));
  return to_jsonb(r);
end $$;

-- completing a repeating record makes the next one
create or replace function public.inv_maint_done(p_id uuid, p_done_on date, p_cost numeric, p_note text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare m inv.maintenance; a ops.assets; nxt inv.maintenance;
begin
  select * into m from inv.maintenance where id = p_id for update;
  if m.id is null or m.status = 'done' then raise exception 'Not found or already done.'; end if;
  select * into a from ops.assets where id = m.asset_id;
  perform app.inv_need(a.group_id, 'maintenance.edit');
  if coalesce(p_done_on, (now() at time zone 'Asia/Bangkok')::date) < m.start_on then raise exception 'The finish date is before the start date.'; end if;
  update inv.maintenance set status = 'done', done_on = coalesce(p_done_on, (now() at time zone 'Asia/Bangkok')::date), cost = coalesce(p_cost, cost),
    notes = case when coalesce(trim(p_note), '') = '' then notes else coalesce(notes || E'\n', '') || trim(p_note) end, done_by = app.me()
   where id = p_id returning * into m;
  if m.repeat_months is not null then
    insert into inv.maintenance (asset_id, title, type_id, supplier_id, start_on, currency, under_warranty, repeat_months, by_id)
    values (m.asset_id, m.title, m.type_id, m.supplier_id, (m.done_on + make_interval(months => m.repeat_months))::date, m.currency, m.under_warranty, m.repeat_months, app.me())
    returning * into nxt;
  end if;
  perform app.inv_log('asset', a.id, 'maint_done', jsonb_build_object('title', m.title));
  return jsonb_build_object('done', to_jsonb(m), 'next', to_jsonb(nxt));
end $$;

create or replace function public.inv_maint_delete(p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare m inv.maintenance; a ops.assets;
begin
  select * into m from inv.maintenance where id = p_id;
  if m.id is null then raise exception 'Not found.'; end if;
  select * into a from ops.assets where id = m.asset_id;
  perform app.inv_need(a.group_id, 'maintenance.edit');
  delete from inv.maintenance where id = p_id;
  perform app.inv_log('asset', a.id, 'maint_removed', jsonb_build_object('title', m.title));
  return jsonb_build_object('ok', true);
end $$;

-- ---------- kits ----------
create or replace function public.inv_kits() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if app.me() is null then raise exception 'Not signed in.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'kits', coalesce((select jsonb_agg(to_jsonb(k) || jsonb_build_object('lines', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'kind', l.kind, 'ref_id', l.ref_id, 'qty', l.qty,
        'name', case l.kind when 'model' then (select name from inv.models where id = l.ref_id) when 'license' then (select name from inv.licenses where id = l.ref_id)
                 else (select name from inv.items where id = l.ref_id) end,
        'left', case l.kind when 'model' then (select count(*) from ops.assets a left join inv.ref st on st.id = a.status_id where a.model_id = l.ref_id and a.assigned_to is null
                   and a.parent_id is null and a.status = 'active' and coalesce(st.extra->>'type', 'deployable') = 'deployable'
                   and not exists (select 1 from ops.asset_handovers h where h.asset_id = a.id and h.status = 'pending'))
                 when 'license' then (select l2.seats - (select count(*) from inv.license_seats s where s.license_id = l2.id and s.returned_at is null) from inv.licenses l2 where l2.id = l.ref_id)
                 else app.inv_left(l.ref_id) end)) from inv.kit_lines l where l.kit_id = k.id), '[]'::jsonb)) order by k.is_default desc, k.name) from inv.kits k), '[]'::jsonb),
    'queue', coalesce((select jsonb_agg(jsonb_build_object('employee_id', q.employee_id, 'name', app.person_name(q.employee_id), 'added_at', q.added_at) order by q.added_at)
        from inv.kit_queue q where q.given_at is null), '[]'::jsonb));
end $$;

create or replace function public.inv_kit_save(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare k inv.kits; l jsonb;
begin
  if not app.can('assets', 'kits.edit') then raise exception 'You need the Assets "set up pre-defined kits" right.' using errcode = '42501'; end if;
  if length(trim(coalesce(p->>'name', ''))) = 0 then raise exception 'Give the kit a name.'; end if;
  if coalesce((p->>'is_default')::boolean, false) then update inv.kits set is_default = false where is_default and id <> coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid()); end if;
  insert into inv.kits (id, name, name_th, is_default, active)
  values (coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid()), trim(p->>'name'), nullif(trim(p->>'name_th'), ''), coalesce((p->>'is_default')::boolean, false), coalesce((p->>'active')::boolean, true))
  on conflict (id) do update set name = excluded.name, name_th = excluded.name_th, is_default = excluded.is_default, active = excluded.active
  returning * into k;
  delete from inv.kit_lines where kit_id = k.id;
  for l in select * from jsonb_array_elements(coalesce(p->'lines', '[]'::jsonb)) loop
    if l->>'kind' not in ('model', 'accessory', 'consumable', 'license') then raise exception 'Unknown kit line.'; end if;
    if (l->>'kind' = 'model' and not exists (select 1 from inv.models where id = (l->>'ref_id')::uuid))
       or (l->>'kind' = 'license' and not exists (select 1 from inv.licenses where id = (l->>'ref_id')::uuid))
       or (l->>'kind' in ('accessory', 'consumable') and not exists (select 1 from inv.items where id = (l->>'ref_id')::uuid and kind = l->>'kind')) then
      raise exception 'A kit line points to something that is not there.'; end if;
    insert into inv.kit_lines (kit_id, kind, ref_id, qty) values (k.id, l->>'kind', (l->>'ref_id')::uuid, greatest(1, least(50, coalesce((l->>'qty')::int, 1))));
  end loop;
  return to_jsonb(k);
exception when unique_violation then raise exception 'A kit with this name is already there.';
end $$;

create or replace function public.inv_kit_delete(p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not app.can('assets', 'kits.edit') then raise exception 'You need the Assets "set up pre-defined kits" right.' using errcode = '42501'; end if;
  delete from inv.kits where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

-- gives what it can in one go; what is short or outside the giver's groups is listed back, nothing is half-given per line
create or replace function public.inv_kit_give(p_kit uuid, p_person uuid, p_note text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare k inv.kits; l inv.kit_lines; given jsonb := '[]'::jsonb; short jsonb := '[]'::jsonb; n int; a record; it inv.items; li inv.licenses; nm text;
begin
  select * into k from inv.kits where id = p_kit and active;
  if k.id is null then raise exception 'Kit not found.'; end if;
  if not exists (select 1 from people.employees e where e.id = p_person and e.status = 'active') then raise exception 'Choose an active employee.'; end if;
  if not app.can('assets', 'checkout') and not exists (select 1 from ops.asset_groups g where app.manages_group(g.id)) then
    raise exception 'You need the Assets check-out right.' using errcode = '42501'; end if;
  for l in select * from inv.kit_lines where kit_id = k.id loop
    if l.kind = 'model' then
      nm := (select name from inv.models where id = l.ref_id); n := 0;
      for a in select x.id, x.code from ops.assets x left join inv.ref st on st.id = x.status_id
                where x.model_id = l.ref_id and x.assigned_to is null and x.parent_id is null and x.status = 'active'
                  and coalesce(st.extra->>'type', 'deployable') = 'deployable' and app.inv_edit(x.group_id, 'checkout')
                  and not exists (select 1 from ops.asset_handovers h where h.asset_id = x.id and h.status = 'pending')
                order by x.code limit l.qty loop
        perform public.handover_start(gen_random_uuid(), a.id, p_person, coalesce(p_note, k.name));
        given := given || jsonb_build_array(jsonb_build_object('kind', 'asset', 'name', nm, 'code', a.code)); n := n + 1;
      end loop;
      if n < l.qty then short := short || jsonb_build_array(jsonb_build_object('kind', 'model', 'name', nm, 'missing', l.qty - n)); end if;
    elsif l.kind = 'license' then
      select * into li from inv.licenses where id = l.ref_id;
      if li.id is not null and li.active and app.inv_edit(li.group_id, 'checkout')
         and li.seats - (select count(*) from inv.license_seats s where s.license_id = li.id and s.returned_at is null) >= 1 then
        perform public.inv_license_seat(li.id, p_person, null, coalesce(p_note, k.name));
        given := given || jsonb_build_array(jsonb_build_object('kind', 'license', 'name', li.name));
      else short := short || jsonb_build_array(jsonb_build_object('kind', 'license', 'name', coalesce(li.name, '?'), 'missing', 1)); end if;
    else
      select * into it from inv.items where id = l.ref_id;
      if it.id is not null and it.active and app.inv_edit(it.group_id, 'checkout') and app.inv_left(it.id) >= l.qty then
        perform public.inv_item_out(it.id, l.qty, p_person, null, coalesce(p_note, k.name));
        given := given || jsonb_build_array(jsonb_build_object('kind', it.kind, 'name', it.name, 'qty', l.qty));
      else short := short || jsonb_build_array(jsonb_build_object('kind', l.kind, 'name', coalesce(it.name, '?'), 'missing', l.qty)); end if;
    end if;
  end loop;
  update inv.kit_queue set given_at = now(), given_by = app.me() where employee_id = p_person and given_at is null;
  return jsonb_build_object('given', given, 'short', short);
end $$;

-- new staff wait in a list for their default kit when the setting is on (someone gives it in one click)
create or replace function app.inv_kit_queue_add() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'active' and (tg_op = 'INSERT' or old.status is distinct from 'active')
     and coalesce((select (value #>> '{}')::boolean from app.settings where key = 'assets.kit_auto'), false)
     and exists (select 1 from inv.kits where is_default and active) then
    insert into inv.kit_queue (employee_id) values (new.id) on conflict (employee_id) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists inv_kit_queue on people.employees;
create trigger inv_kit_queue after insert or update of status on people.employees for each row execute function app.inv_kit_queue_add();

create or replace function public.inv_kit_queue_skip(p_employee uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not (app.can('assets', 'checkout') or app.can('assets', 'kits.edit')) then raise exception 'You need the Assets check-out right.' using errcode = '42501'; end if;
  update inv.kit_queue set given_at = now(), given_by = app.me() where employee_id = p_employee and given_at is null;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- people: who holds what ----------
create or replace function public.inv_people() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (app.can('assets', 'people.view') or app.can('assets', 'inventory.view') or exists (select 1 from ops.asset_groups g where app.manages_group(g.id))) then
    raise exception 'You need the Assets "see who holds what" right.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x order by x->>'full_name') from (
    select jsonb_build_object('id', e.id, 'full_name', e.full_name, 'email', e.email, 'unit', u.name, 'status', e.status,
      'assets', (select count(*) from ops.assets a where a.assigned_to = e.id),
      'accessories', (select coalesce(sum(o.qty), 0) from inv.item_out o join inv.items i on i.id = o.item_id where o.person_id = e.id and o.returned_at is null and i.kind = 'accessory'),
      'consumables', (select coalesce(sum(o.qty), 0) from inv.item_out o join inv.items i on i.id = o.item_id where o.person_id = e.id and i.kind = 'consumable'),
      'licenses', (select count(*) from inv.license_seats s where s.person_id = e.id and s.returned_at is null),
      'waiting', (select count(*) from ops.asset_handovers h where h.to_id = e.id and h.status = 'pending')) x
    from people.employees e left join people.units u on u.id = e.unit_id where e.status in ('active', 'left', 'leaving')) q
   where (x->>'status') = 'active' or (x->>'assets')::int + (x->>'accessories')::int + (x->>'licenses')::int > 0), '[]'::jsonb);
end $$;

create or replace function public.inv_person(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (app.can('assets', 'people.view') or app.can('assets', 'inventory.view') or p_id = app.me() or exists (select 1 from ops.asset_groups g where app.manages_group(g.id))) then
    raise exception 'You need the Assets "see who holds what" right.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'assets', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'code', a.code, 'name', a.name, 'name_th', a.name_th, 'model', m.name, 'group_name', g.name) order by a.code)
      from ops.assets a join ops.asset_groups g on g.id = a.group_id left join inv.models m on m.id = a.model_id where a.assigned_to = p_id), '[]'::jsonb),
    'waiting', coalesce((select jsonb_agg(jsonb_build_object('code', a.code, 'name', a.name, 'since', h.created_at)) from ops.asset_handovers h join ops.assets a on a.id = h.asset_id
      where h.to_id = p_id and h.status = 'pending'), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'kind', i.kind, 'name', i.name, 'qty', o.qty, 'at', o.at) order by o.at desc)
      from inv.item_out o join inv.items i on i.id = o.item_id where o.person_id = p_id and (o.returned_at is null and i.kind <> 'consumable')), '[]'::jsonb),
    'consumables', coalesce((select jsonb_agg(jsonb_build_object('name', i.name, 'qty', o.qty, 'at', o.at) order by o.at desc)
      from inv.item_out o join inv.items i on i.id = o.item_id where o.person_id = p_id and i.kind = 'consumable'), '[]'::jsonb),
    'licenses', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', l.name, 'at', s.at, 'expires_on', l.expires_on))
      from inv.license_seats s join inv.licenses l on l.id = s.license_id where s.person_id = p_id and s.returned_at is null), '[]'::jsonb));
end $$;

-- ---------- dashboard ----------
create or replace function public.inv_dashboard() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare al jsonb := coalesce((select value from app.settings where key = 'assets.alerts'), '{"warranty_days":30,"license_days":30,"renew_days":30}'::jsonb);
  today date := (now() at time zone 'Asia/Bangkok')::date;
begin
  if app.me() is null then raise exception 'Not signed in.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'counts', jsonb_build_object(
      'assets', (select count(*) from ops.assets a where app.inv_view(a.group_id) and a.status <> 'retired'),
      'accessory', (select coalesce(sum(qty), 0) from inv.items i where i.kind = 'accessory' and i.active and app.inv_view(i.group_id)),
      'license', (select coalesce(sum(seats), 0) from inv.licenses l where l.active and app.inv_view(l.group_id)),
      'component', (select coalesce(sum(qty), 0) from inv.items i where i.kind = 'component' and i.active and app.inv_view(i.group_id)),
      'consumable', (select coalesce(sum(app.inv_left(i.id)), 0) from inv.items i where i.kind = 'consumable' and i.active and app.inv_view(i.group_id))),
    'by_status', coalesce((select jsonb_agg(jsonb_build_object('name', coalesce(st.name, case a.status when 'active' then 'In use' when 'out_of_service' then 'Out of service' else 'Retired' end),
        'name_th', st.name_th, 'color', coalesce(st.extra->>'color', case a.status when 'active' then 'grn' when 'out_of_service' then 'amb' else '' end), 'n', a.n) order by a.n desc)
      from (select status_id, status, count(*) n from ops.assets where app.inv_view(group_id) group by 1, 2) a left join inv.ref st on st.id = a.status_id), '[]'::jsonb),
    'by_model', coalesce((select jsonb_agg(jsonb_build_object('name', coalesce(m.name, '—'), 'n', a.n) order by a.n desc)
      from (select model_id, count(*) n from ops.assets where app.inv_view(group_id) and status <> 'retired' group by 1 order by 2 desc limit 10) a left join inv.models m on m.id = a.model_id), '[]'::jsonb),
    'warranty', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'code', a.code, 'name', a.name, 'end', e) order by e) from (
        select a.*, (a.purchase_date + make_interval(months => a.warranty_months))::date e from ops.assets a
         where app.inv_view(a.group_id) and a.status <> 'retired' and a.purchase_date is not null and a.warranty_months is not null) a
       where a.e between today and today + coalesce((al->>'warranty_days')::int, 30)), '[]'::jsonb),
    'licenses', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'expires_on', l.expires_on, 'renew_on', l.renew_on) order by least(l.expires_on, l.renew_on))
      from inv.licenses l where l.active and app.inv_view(l.group_id)
       and (l.expires_on between today - 30 and today + coalesce((al->>'license_days')::int, 30) or l.renew_on between today - 30 and today + coalesce((al->>'renew_days')::int, 30))), '[]'::jsonb),
    'low', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'kind', i.kind, 'name', i.name, 'left', app.inv_left(i.id), 'min', i.min_qty))
      from inv.items i where i.active and i.min_qty > 0 and app.inv_view(i.group_id) and app.inv_left(i.id) <= i.min_qty), '[]'::jsonb),
    'maint_open', (select count(*) from inv.maintenance m join ops.assets a on a.id = m.asset_id where m.status = 'open' and app.inv_view(a.group_id)),
    'maint_late', (select count(*) from inv.maintenance m join ops.assets a on a.id = m.asset_id where m.status = 'open' and m.start_on < today and app.inv_view(a.group_id)),
    'kit_queue', (select count(*) from inv.kit_queue q where q.given_at is null));
end $$;

-- ---------- settings ----------
create or replace function public.assets_settings() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'classes', coalesce((select value from app.settings where key = 'assets.classes'), '[]'::jsonb),
    'handover', coalesce((select value from app.settings where key = 'assets.handover'), '{}'::jsonb),
    'label', coalesce((select value from app.settings where key = 'assets.label'), '{}'::jsonb),
    'currency', coalesce((select value from app.settings where key = 'assets.currency'), '"THB"'::jsonb),
    'alerts', coalesce((select value from app.settings where key = 'assets.alerts'), '{"warranty_days":30,"license_days":30,"renew_days":30}'::jsonb),
    'kit_auto', coalesce((select value from app.settings where key = 'assets.kit_auto'), 'false'::jsonb))
  where app.me() is not null;
$$;

create or replace function public.assets_settings_save(p_key text, p_value jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := app.me(); v jsonb; b text;
begin
  if not app.can('assets', 'settings') then raise exception 'You need the Assets "change asset settings" right.' using errcode = '42501'; end if;
  if p_key = 'assets.classes' then
    if jsonb_typeof(p_value) <> 'array' then raise exception 'Classes must be a list.'; end if;
    select jsonb_agg(distinct x) into v from (select trim(x) x from jsonb_array_elements_text(p_value) x where trim(x) <> '' union select 'Other') s;
  elsif p_key = 'assets.handover' then
    if coalesce((p_value->>'days')::int, 0) not between 1 and 90 then raise exception 'Days to answer must be 1 to 90.'; end if;
    if coalesce(p_value->>'policy_url', '') <> '' and p_value->>'policy_url' !~ '^https://' then raise exception 'The policy link must start with https://'; end if;
    if coalesce(trim(p_value->>'statement'), '') = '' then raise exception 'Write what people confirm.'; end if;
    v := jsonb_build_object('on', coalesce((p_value->>'on')::boolean, true), 'days', (p_value->>'days')::int,
      'policy_url', coalesce(p_value->>'policy_url', ''), 'statement', trim(p_value->>'statement'), 'statement_th', coalesce(trim(p_value->>'statement_th'), ''));
  elsif p_key = 'assets.label' then
    foreach b in array array['band_color', 'acc_color'] loop
      if coalesce(p_value->>b, '#000000') !~ '^#[0-9a-fA-F]{6}$' then raise exception 'Choose a colour like #000000.'; end if;
    end loop;
    if coalesce(p_value->>'logo_img', '') <> '' and (p_value->>'logo_img' !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$' or length(p_value->>'logo_img') > 92000) then
      raise exception 'The logo picture could not be used. Choose a PNG, JPG or SVG file.'; end if;
    if length(coalesce(p_value->>'band_text', '')) > 10 or length(coalesce(p_value->>'acc_text', '')) > 10 then raise exception 'The text on a band has 10 characters at most.'; end if;
    v := jsonb_build_object('logo', coalesce((p_value->>'logo')::boolean, true), 'logo_img', coalesce(p_value->>'logo_img', ''),
      'org', coalesce((p_value->>'org')::boolean, true), 'org_text', left(coalesce(trim(p_value->>'org_text'), ''), 40), 'qr', coalesce((p_value->>'qr')::boolean, true),
      'band', coalesce((p_value->>'band')::boolean, true), 'band_text', coalesce(trim(p_value->>'band_text'), ''), 'band_color', coalesce(p_value->>'band_color', '#000000'),
      'acc_band', coalesce((p_value->>'acc_band')::boolean, false), 'acc_text', coalesce(trim(p_value->>'acc_text'), 'ACC'), 'acc_color', coalesce(p_value->>'acc_color', '#000000'));
  elsif p_key = 'assets.currency' then
    if coalesce(p_value #>> '{}', '') !~ '^[A-Z]{3}$' then raise exception 'Use a 3-letter currency code like THB.'; end if;
    v := p_value;
  elsif p_key = 'assets.alerts' then
    foreach b in array array['warranty_days', 'license_days', 'renew_days'] loop
      if coalesce((p_value->>b)::int, -1) not between 0 and 365 then raise exception 'Alert days must be 0 to 365.'; end if;
    end loop;
    v := jsonb_build_object('warranty_days', (p_value->>'warranty_days')::int, 'license_days', (p_value->>'license_days')::int, 'renew_days', (p_value->>'renew_days')::int);
  elsif p_key = 'assets.kit_auto' then
    if jsonb_typeof(p_value) <> 'boolean' then raise exception 'Choose on or off.'; end if;
    v := p_value;
  else
    raise exception 'Unknown setting.';
  end if;
  insert into app.settings (key, value, updated_by) values (p_key, v, me)
  on conflict (key) do update set value = excluded.value, updated_by = me, updated_at = now();
  return public.assets_settings();
end $$;

-- the RPCs above are for signed-in staff only
do $$ declare f record; begin
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and (p.proname like 'inv\_%' or p.proname in ('asset_detail', 'asset_link', 'asset_place', 'asset_file_add', 'asset_file_delete'))
  loop execute format('revoke all on function %s from public, anon', f.sig); execute format('grant execute on function %s to authenticated', f.sig); end loop;
end $$;
