-- =====================================================================
-- Asset settings moved from eGRC's Asset Management (user, Dec 24 06:03):
--   * number format per team group (eGRC's saved format was IT-{CODE}-{SEQ:3}),
--     restart each year, and per type: code, class, own format, start at;
--   * asset classes;
--   * handover rules (ask the receiver to confirm, days to answer, policy, statement);
--   * QR label options (organisation line, team band and colour).
-- The asset types follow eGRC's saved list, split between the IT and Applications and data groups.
-- No assets existed when the types were replaced.
-- =====================================================================

-- the audit trail keyed rows by id only, so a first save to app.settings (keyed by "key") failed
create or replace function audit.track() returns trigger
language plpgsql security definer set search_path = '' as $$
declare j jsonb; k text;
begin
  j := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  k := case when tg_table_name = 'access' then (j ->> 'employee_id') || '/' || (j ->> 'platform') else coalesce(j ->> 'id', j ->> 'key') end;
  perform audit.write(tg_table_schema || '.' || tg_table_name, k, lower(tg_op),
    case when tg_op = 'INSERT' then null else to_jsonb(old) end,
    case when tg_op = 'DELETE' then null else to_jsonb(new) end);
  return coalesce(new, old);
end $$;

alter table ops.asset_groups
  add column type_info     jsonb not null default '[]'::jsonb check (jsonb_typeof(type_info) = 'array'),
  add column number_format text not null default '{CODE}-{SEQ:4}',
  add column yearly_reset  boolean not null default false;

update ops.asset_groups set number_format = 'IT-{CODE}-{SEQ:3}', type_info = '[
  {"name":"Endpoint — laptop / desktop","code":"PC","cls":"Endpoint"},
  {"name":"Endpoint — mobile / tablet","code":"MOB","cls":"Endpoint"},
  {"name":"Device / endpoint","code":"DEV","cls":"Endpoint"},
  {"name":"Monitor","code":"MON","cls":"Endpoint"},
  {"name":"Printer","code":"PRN","cls":"Endpoint"},
  {"name":"Server","code":"SRV","cls":"Infrastructure"},
  {"name":"Network device","code":"NET","cls":"Infrastructure"},
  {"name":"Storage / backup media","code":"STO","cls":"Infrastructure"},
  {"name":"Cloud service / platform","code":"CLD","cls":"Infrastructure"},
  {"name":"Software licence","code":"LIC","cls":"Other"},
  {"name":"Other","code":"OTH","cls":"Other"}]' where code = 'IT';
update ops.asset_groups set number_format = 'IT-{CODE}-{SEQ:3}', type_info = '[
  {"name":"Application / SaaS","code":"APP","cls":"Information system"},
  {"name":"Database","code":"DB","cls":"Information system"},
  {"name":"File share / drive","code":"FS","cls":"Information system"},
  {"name":"Email / collaboration","code":"COL","cls":"Information system"},
  {"name":"Data warehouse / BI","code":"BI","cls":"Information system"},
  {"name":"Website or API","code":"WEB","cls":"Information system"},
  {"name":"Paper records","code":"PAP","cls":"Physical"},
  {"name":"Other","code":"OTH","cls":"Other"}]' where code = 'APP';
update ops.asset_groups set number_format = 'GA-{CODE}-{SEQ:3}', type_info = '[
  {"name":"Air conditioner","code":"AC","cls":"Physical"},
  {"name":"Generator","code":"GEN","cls":"Physical"},
  {"name":"UPS","code":"UPS","cls":"Physical"},
  {"name":"Electrical panel","code":"ELP","cls":"Physical"},
  {"name":"Fire equipment","code":"FIR","cls":"Physical"},
  {"name":"Lift","code":"LFT","cls":"Physical"},
  {"name":"Pump","code":"PMP","cls":"Physical"},
  {"name":"CCTV","code":"CCTV","cls":"Physical"},
  {"name":"Access control","code":"ACS","cls":"Physical"},
  {"name":"Furniture","code":"FUR","cls":"Physical"},
  {"name":"Vehicle","code":"VEH","cls":"Physical"},
  {"name":"Other","code":"OTH","cls":"Other"}]' where code = 'GA';
update ops.asset_groups set types = array(select t->>'name' from jsonb_array_elements(type_info) t);

-- platform-wide settings
insert into app.settings (key, value) values
 ('assets.classes', '["Information system","Infrastructure","Endpoint","Physical","Other"]'),
 ('assets.handover', jsonb_build_object('on', true, 'days', 7, 'policy_url', '',
   'statement', 'I have received the assets listed here in working order. I have read the Acceptable Use Policy and will follow it. I will report loss, damage or misuse at once, and return the assets when I am asked or when I leave.',
   'statement_th', 'ข้าพเจ้าได้รับทรัพย์สินตามรายการนี้ในสภาพใช้งานได้ ได้อ่านนโยบายการใช้งานที่ยอมรับได้แล้วและจะปฏิบัติตาม จะแจ้งทันทีหากทรัพย์สินสูญหาย เสียหาย หรือถูกใช้ในทางที่ผิด และจะส่งคืนเมื่อได้รับแจ้งหรือเมื่อลาออก')),
 ('assets.label', '{"org_text":"","band":true,"band_color":"#000000"}')
on conflict (key) do nothing;

alter table ops.asset_handovers add column statement text, add column due_on date;

create or replace function public.assets_settings() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'classes', coalesce((select value from app.settings where key = 'assets.classes'), '[]'::jsonb),
    'handover', coalesce((select value from app.settings where key = 'assets.handover'), '{}'::jsonb),
    'label', coalesce((select value from app.settings where key = 'assets.label'), '{}'::jsonb))
  where app.me() is not null;
$$;

create or replace function public.assets_settings_save(p_key text, p_value jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.need_admin(); v jsonb;
begin
  if p_key = 'assets.classes' then
    if jsonb_typeof(p_value) <> 'array' then raise exception 'Classes must be a list.'; end if;
    select jsonb_agg(distinct x) into v from (select trim(x) x from jsonb_array_elements_text(p_value) x where trim(x) <> ''
                                              union select 'Other') s;
  elsif p_key = 'assets.handover' then
    if coalesce((p_value->>'days')::int, 0) not between 1 and 90 then raise exception 'Days to answer must be 1 to 90.'; end if;
    if coalesce(p_value->>'policy_url', '') <> '' and p_value->>'policy_url' !~ '^https://' then raise exception 'The policy link must start with https://'; end if;
    if coalesce(trim(p_value->>'statement'), '') = '' then raise exception 'Write what people confirm.'; end if;
    v := jsonb_build_object('on', coalesce((p_value->>'on')::boolean, true), 'days', (p_value->>'days')::int,
      'policy_url', coalesce(p_value->>'policy_url', ''), 'statement', trim(p_value->>'statement'),
      'statement_th', coalesce(trim(p_value->>'statement_th'), ''));
  elsif p_key = 'assets.label' then
    if coalesce(p_value->>'band_color', '#000000') !~ '^#[0-9a-fA-F]{6}$' then raise exception 'Choose a colour like #000000.'; end if;
    v := jsonb_build_object('org_text', left(coalesce(trim(p_value->>'org_text'), ''), 40), 'band', coalesce((p_value->>'band')::boolean, true),
      'band_color', coalesce(p_value->>'band_color', '#000000'));
  else
    raise exception 'Unknown setting.';
  end if;
  insert into app.settings (key, value, updated_by) values (p_key, v, me)
  on conflict (key) do update set value = excluded.value, updated_by = me, updated_at = now();
  return public.assets_settings();
end $$;

-- ---------- numbering ----------
create or replace function app.re_escape(t text) returns text
language sql immutable set search_path = '' as $$ select regexp_replace(t, '([.^$*+?()\[\]{}|\\-])', '\\\1', 'g'); $$;

-- the next asset number for a group and type, like eGRC: {CODE} {CLASS} {YYYY} {YY} {DEPT} {SEQ:n}
create or replace function app.next_asset_code(p_group uuid, p_type text, p_unit uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare g ops.asset_groups; ti jsonb; fmt text; y text := to_char(now() at time zone 'Asia/Bangkok', 'YYYY');
  dept text; digits int; pre text; suf text; rx_pre text; rx_suf text; mx int; nxt int; parts text[];
begin
  select * into g from ops.asset_groups where id = p_group;
  select t into ti from jsonb_array_elements(g.type_info) t where t->>'name' = p_type limit 1;
  fmt := coalesce(nullif(ti->>'pattern', ''), g.number_format, '{CODE}-{SEQ:4}');
  select upper(coalesce(nullif(u.doc_code, ''), nullif(u.code, ''), 'GEN')) into dept from people.units u where u.id = p_unit;
  fmt := replace(replace(replace(fmt, '{CODE}', coalesce(ti->>'code', 'OTH')), '{CLASS}', upper(left(coalesce(ti->>'cls', 'Other'), 3))),
                 '{DEPT}', coalesce(dept, 'GEN'));
  digits := coalesce((regexp_match(fmt, '\{SEQ:(\d+)\}'))[1]::int, 3);
  fmt := regexp_replace(fmt, '\{SEQ(:\d+)?\}', '§');
  if position('§' in fmt) = 0 then fmt := fmt || '§'; end if;
  parts := string_to_array(fmt, '§');
  pre := parts[1]; suf := coalesce(parts[2], '');
  rx_pre := app.re_escape(pre); rx_suf := app.re_escape(suf);
  if g.yearly_reset then
    rx_pre := replace(replace(rx_pre, '\{YYYY\}', y), '\{YY\}', right(y, 2)); rx_suf := replace(replace(rx_suf, '\{YYYY\}', y), '\{YY\}', right(y, 2));
  else
    rx_pre := replace(replace(rx_pre, '\{YYYY\}', '\d{4}'), '\{YY\}', '\d{2}'); rx_suf := replace(replace(rx_suf, '\{YYYY\}', '\d{4}'), '\{YY\}', '\d{2}');
  end if;
  pre := replace(replace(pre, '{YYYY}', y), '{YY}', right(y, 2)); suf := replace(replace(suf, '{YYYY}', y), '{YY}', right(y, 2));
  select max((regexp_match(a.code, '^' || rx_pre || '(\d+)' || rx_suf || '$', 'i'))[1]::int) into mx from ops.assets a;
  nxt := greatest(coalesce(mx, 0) + 1, coalesce(nullif(ti->>'start_at', '')::int, 1));
  return upper(pre || lpad(nxt::text, digits, '0') || suf);
end $$;

create or replace function public.asset_next_code(p_group uuid, p_type text, p_unit uuid default null) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.in_group(p_group) then raise exception 'Asset group not found.' using errcode = '42501'; end if;
  return app.next_asset_code(p_group, p_type, p_unit);
end $$;

-- asset_save numbers the asset when the code is left blank
create or replace function public.asset_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.me(); r ops.assets; old ops.assets; g ops.asset_groups; d jsonb := '{}'::jsonb; f jsonb; v jsonb; c text;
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
  c := upper(trim(coalesce(p->>'code', '')));
  if c = '' and old.id is not null then c := old.code; end if;
  if c = '' then
    perform pg_advisory_xact_lock(hashtext('asset-code'));
    c := app.next_asset_code(g.id, nullif(p->>'asset_type', ''), nullif(p->>'unit_id', '')::uuid);
  end if;
  insert into ops.assets (id, code, name, name_th, category, group_id, asset_type, site_id, unit_id, location, make, model, serial_no,
                          installed_on, criticality, status, notes, responsible_id, details, holds_pd)
  values (coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid()), c, trim(p->>'name'), nullif(p->>'name_th', ''),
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

-- group managers keep their own types, numbering and extra fields; admins also name the group
create or replace function public.asset_group_settings_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare g ops.asset_groups; ti jsonb := '[]'::jsonb; t jsonb; names text[] := '{}'; codes text[] := '{}'; f jsonb; keys text[] := '{}'; fmt text;
begin
  select * into g from ops.asset_groups where id = (p->>'id')::uuid for update;
  if not found or not app.manages_group(g.id) then raise exception 'Only a manager of this group can change its settings.' using errcode = '42501'; end if;
  if not (p ? 'type_info') then p := p || jsonb_build_object('type_info', g.type_info); end if;
  fmt := coalesce(nullif(trim(p->>'number_format'), ''), g.number_format);
  if fmt !~ '\{SEQ(:\d)?\}' then raise exception 'The number format needs {SEQ} or {SEQ:n}, for example IT-{CODE}-{SEQ:3}.'; end if;
  if coalesce((p->>'yearly_reset')::boolean, false) and fmt !~ '\{YY(YY)?\}' and not exists (
       select 1 from jsonb_array_elements(coalesce(p->'type_info', '[]'::jsonb)) x where x->>'pattern' ~ '\{YY(YY)?\}') then
    raise exception 'Restarting each year needs {YYYY} or {YY} in the format.';
  end if;
  for t in select * from jsonb_array_elements(p->'type_info') loop
    if coalesce(trim(t->>'name'), '') = '' then continue; end if;
    if trim(t->>'name') = any(names) then raise exception 'Two types share the name %.', t->>'name'; end if;
    if upper(coalesce(trim(t->>'code'), '')) !~ '^[A-Z0-9]{1,6}$' then raise exception 'Give % a short code of letters or digits.', t->>'name'; end if;
    if coalesce(t->>'pattern', '') <> '' and t->>'pattern' !~ '\{SEQ(:\d)?\}' then raise exception 'The own format for % needs {SEQ}.', t->>'name'; end if;
    names := names || trim(t->>'name'); codes := codes || upper(trim(t->>'code'));
    ti := ti || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('name', trim(t->>'name'), 'code', upper(trim(t->>'code')),
      'cls', coalesce(nullif(t->>'cls', ''), 'Other'), 'pattern', nullif(trim(t->>'pattern'), ''), 'start_at', nullif(t->>'start_at', '')::int)));
  end loop;
  if not ('Other' = any(names)) then ti := ti || '[{"name":"Other","code":"OTH","cls":"Other"}]'::jsonb; names := names || 'Other'::text; end if;
  if exists (select 1 from ops.assets a where a.group_id = g.id and a.asset_type is not null and not (a.asset_type = any(names))) then
    raise exception 'Types in use cannot be removed: %.', (select string_agg(distinct a.asset_type, ', ') from ops.assets a where a.group_id = g.id and not (a.asset_type = any(names)));
  end if;
  if p ? 'fields' then
    for f in select * from jsonb_array_elements(p->'fields') loop
      if coalesce(f->>'key', '') !~ '^[a-z][a-z0-9_]{0,30}$' or coalesce(f->>'label', '') = '' then raise exception 'Every field needs a label.'; end if;
      if coalesce(f->>'kind', '') not in ('text', 'number', 'date', 'choice', 'person') then raise exception 'Unknown field type.'; end if;
      if (f->>'key') = any(keys) then raise exception 'Two fields share the key %.', f->>'key'; end if;
      keys := keys || (f->>'key');
    end loop;
  end if;
  update ops.asset_groups set type_info = ti, types = names, number_format = fmt,
    yearly_reset = coalesce((p->>'yearly_reset')::boolean, false), fields = coalesce(p->'fields', fields),
    name = case when app.is_admin() and coalesce(trim(p->>'name'), '') <> '' then trim(p->>'name') else name end,
    name_th = case when app.is_admin() and p ? 'name_th' then nullif(trim(p->>'name_th'), '') else name_th end,
    active = case when app.is_admin() and p ? 'active' then (p->>'active')::boolean else active end
   where id = g.id returning * into g;
  return to_jsonb(g);
end $$;

-- new groups made by admins get a code-based format
create or replace function public.admin_save_asset_group(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare g ops.asset_groups;
begin
  perform app.need_admin();
  if nullif(p->>'id', '') is null then
    if upper(coalesce(trim(p->>'code'), '')) !~ '^[A-Z0-9]{2,8}$' then raise exception 'Give the group a short code, like IT or GA.'; end if;
    insert into ops.asset_groups (code, name, name_th, number_format, type_info, types)
    values (upper(trim(p->>'code')), trim(p->>'name'), nullif(trim(p->>'name_th'), ''), upper(trim(p->>'code')) || '-{CODE}-{SEQ:3}',
            '[{"name":"Other","code":"OTH","cls":"Other"}]', array['Other'])
    returning * into g;
    if p ? 'fields' or p ? 'type_info' then return public.asset_group_settings_save(p || jsonb_build_object('id', g.id)); end if;
    return to_jsonb(g);
  end if;
  return public.asset_group_settings_save(p);
end $$;

create or replace view public.asset_groups with (security_invoker = on) as
  select g.id, g.code, g.name, g.name_th, g.fields, g.types, g.active, app.group_role(g.id) as my_role,
         g.type_info, g.number_format, g.yearly_reset
  from ops.asset_groups g;

-- ---------- handovers follow the settings ----------
create or replace function public.handover_start(p_id uuid, p_asset uuid, p_to uuid, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.me(); a ops.assets; h ops.asset_handovers; s jsonb;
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
  s := coalesce((select value from app.settings where key = 'assets.handover'), '{}'::jsonb);
  if coalesce((s->>'on')::boolean, true) then
    insert into ops.asset_handovers (id, asset_id, from_id, to_id, note, by_id, statement, due_on)
    values (p_id, p_asset, a.assigned_to, p_to, left(p_note, 1000), me, s->>'statement',
            (now() at time zone 'Asia/Bangkok')::date + coalesce((s->>'days')::int, 7))
    returning * into h;
  else
    -- confirmation switched off: the asset is theirs at once
    insert into ops.asset_handovers (id, asset_id, from_id, to_id, note, by_id, status, responded_at)
    values (p_id, p_asset, a.assigned_to, p_to, left(p_note, 1000), me, 'accepted', now())
    returning * into h;
    update ops.assets set assigned_to = p_to where id = p_asset;
  end if;
  return to_jsonb(h);
end $$;

create or replace view public.asset_handovers with (security_invoker = on) as
  select h.id, h.asset_id, a.code as asset_code, a.name as asset_name, h.from_id, app.person_name(h.from_id) as from_name, h.to_id,
         app.person_name(h.to_id) as to_name, h.note, h.by_id, app.person_name(h.by_id) as by_name, h.created_at, h.status, h.responded_at, h.response,
         h.statement, h.due_on
  from ops.asset_handovers h left join ops.assets a on a.id = h.asset_id;

revoke execute on function app.re_escape(text), app.next_asset_code(uuid, text, uuid) from public, anon, authenticated;
revoke execute on function public.assets_settings(), public.assets_settings_save(text, jsonb), public.asset_next_code(uuid, text, uuid),
  public.asset_group_settings_save(jsonb) from public, anon;
grant execute on function public.assets_settings(), public.assets_settings_save(text, jsonb), public.asset_next_code(uuid, text, uuid),
  public.asset_group_settings_save(jsonb) to authenticated;
