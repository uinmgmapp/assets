// Reference data: models, categories, manufacturers, status labels, suppliers, sites, departments.
// Data another app owns (sites, departments, suppliers) is read-only here while that app is on.
import { sb } from './shared/supabase';
import { h, toast } from './shared/ui';
import { lang } from './shared/i18n';
import { sheet, field, card } from './shared/shell';
import { t2, t2s, type T2 } from './text2';
import { suppliersBasicView } from './shared/suppliers';
import { type OwnerKey } from './shared/supabase';
import { type Ctx, rpc, opt, nm, segTabs, refsOf, refName, ownerNote, type Ref2, type Model } from './ctx';

let sub = 'inventories';
export const openRefSub = (k: string) => { sub = k; };
const KINDS: { key: string; label: T2 }[] = [
  { key: 'inventories', label: 'inventories' }, { key: 'models', label: 'models' }, { key: 'category', label: 'categories' }, { key: 'manufacturer', label: 'manufacturers' },
  { key: 'status', label: 'statuses' }, { key: 'supplier', label: 'suppliers' }, { key: 'sites', label: 'sites' }, { key: 'units', label: 'units' }, { key: 'tags', label: 'assetTag' },
];

export function refdataView(c: Ctx) {
  const canEdit = c.may('refdata.edit');
  const tabs = segTabs(KINDS.map((k) => ({ key: k.key, label: t2(k.label) })), sub, (k) => { sub = k; c.rerender(); });
  const part = sub === 'models' ? modelsPart(c, canEdit) : sub === 'sites' ? sitesPart(c, canEdit) : sub === 'units' ? unitsPart(c, canEdit)
    : sub === 'inventories' && c.parts ? c.parts.inventories() : sub === 'tags' && c.parts ? c.parts.assetTag() : refPart(c, sub, canEdit);
  return [h('div', { class: 'segwrap' }, tabs), part];
}

const used = (r: { used: number }) => (r.used ? h('span', { class: 'xs mut' }, `${t2('inUse')} ${r.used}`) : null);
const offPill = (r: { active: boolean }) => (r.active ? null : h('span', { class: 'pill', style: 'margin-left:6px' }, t2('inactive')));

function refPart(c: Ctx, kind: string, canEdit: boolean) {
  // suppliers live in one shared list; Assets edits it only while neither Suppliers nor Procurement is on
  if (kind === 'supplier') return [suppliersBasicView({ owners: c.meta.owners as unknown as Record<OwnerKey, string>, app: 'assets', canEdit, root: document.getElementById('app')! })];
  const rows = refsOf(c, kind);
  const desc = (r: Ref2) => kind === 'status' ? t2s('t_' + String(r.extra?.type ?? '')) : kind === 'category' ? t2s('f_' + String(r.extra?.for ?? ''))
    : kind === 'supplier' ? [r.extra?.contact, r.extra?.phone, r.extra?.email].filter(Boolean).join(' · ') : '';
  return card(`${t2(KINDS.find((k) => k.key === kind)!.label)} (${rows.length})`, [
    rows.length ? h('ul', { class: 'list' }, rows.map((r) => h('li', { class: canEdit && !(kind === 'mtype' && r.extra?.system) ? 'r' : '', onclick: () => canEdit && refForm(c, kind, r) },
      kind === 'status' ? h('span', { class: 'pill ' + String(r.extra?.color ?? '') }, nm(r)) : h('span', null, nm(r)), offPill(r),
      h('span', { class: 'grow xs mut' }, desc(r)), used(r)))) : h('div', { class: 'empty' }, t2('nothing')),
  ], { acts: canEdit ? [h('button', { class: 'btn sm p', onclick: () => refForm(c, kind, null) }, '+ ' + t2('add'))] : [] });
}

function refForm(c: Ctx, kind: string, r: Ref2 | null) {
  const name = h('input', { required: true, value: r?.name ?? '' }), nameTh = h('input', { value: r?.name_th ?? '' });
  const active = h('select', null, opt('true', t2('active'), r?.active !== false), opt('false', t2('inactive'), r?.active === false));
  const type = h('select', null, ['deployable', 'pending', 'undeployable', 'archived'].map((x) => opt(x, t2s('t_' + x), r?.extra?.type === x)));
  const color = h('select', null, [['amb', 'Amber'], ['red', 'Red']].map(([v, l]) => opt(v, l, r?.extra?.color === v)));
  const forWhat = h('select', null, ['asset', 'accessory', 'component', 'consumable', 'license'].map((x) => opt(x, t2s('f_' + x), r?.extra?.for === x)));
  const contact = h('input', { value: String(r?.extra?.contact ?? '') }), phone = h('input', { value: String(r?.extra?.phone ?? '') }), email = h('input', { type: 'email', value: String(r?.extra?.email ?? '') });
  const { close } = sheet(r ? `${t2('edit')} · ${nm(r)}` : t2('add'), [h('div', { class: 'fg' }, field(t2('name'), name), field(t2('nameTh'), nameTh),
    kind === 'status' ? field(t2('meaning'), type) : null, kind === 'status' ? field('Colour', color, { help: lang2('Used for statuses that cannot be used.', 'ใช้กับสถานะที่ใช้งานไม่ได้') }) : null,
    kind === 'category' ? field(t2('for'), forWhat) : null,
    kind === 'supplier' ? field(t2('contact'), contact) : null, kind === 'supplier' ? field(t2('phone'), phone) : null, kind === 'supplier' ? field(t2('email'), email) : null,
    r ? field(t2('status'), active) : null)],
  [r ? h('button', { type: 'button', class: 'btn', onclick: async () => {
    const x = await rpc<{ ok: boolean }>('inv_ref_delete', { p_id: r.id }); toast(x.ok ? t2('saved') : t2('setInactive')); close(); await c.reloadMeta(); c.rerender();
  } }, t2('remove')) : null, h('button', { type: 'submit', class: 'btn p' }, t2('save'))] as Node[], async () => {
    try {
      await rpc('inv_ref_save', { p: { id: r?.id ?? '', kind, name: name.value, name_th: nameTh.value, active: active.value === 'true',
        extra: kind === 'status' ? { type: type.value, color: color.value } : kind === 'category' ? { for: forWhat.value } : kind === 'supplier' ? { contact: contact.value, phone: phone.value, email: email.value } : {} } });
    } catch { return; }
    close(); toast(t2('saved')); await c.reloadMeta(); c.rerender();
  });
}

const lang2 = (en: string, th: string) => (lang === 'th' ? th : en);

function modelsPart(c: Ctx, canEdit: boolean) {
  const rows = c.meta.models;
  return card(`${t2('models')} (${rows.length})`, rows.length ? h('ul', { class: 'list' }, rows.map((m) => h('li', { class: canEdit ? 'r' : '', onclick: () => canEdit && modelForm(c, m) },
    h('span', null, nm(m), offPill(m)), h('span', { class: 'grow xs mut' }, [m.model_no, refName(c, m.manufacturer_id), refName(c, m.category_id)].filter(Boolean).join(' · ')), used(m))))
    : h('div', { class: 'empty' }, t2('nothing')), { acts: canEdit ? [h('button', { class: 'btn sm p', onclick: () => modelForm(c, null) }, '+ ' + t2('add'))] : [] });
}

function modelForm(c: Ctx, m: Model | null) {
  const f = {
    name: h('input', { required: true, value: m?.name ?? '' }), name_th: h('input', { value: m?.name_th ?? '' }), model_no: h('input', { value: m?.model_no ?? '' }),
    category_id: h('select', null, opt('', t2('none'), !m?.category_id), refsOf(c, 'category', 'asset').map((r) => opt(r.id, nm(r), r.id === m?.category_id))),
    manufacturer_id: h('select', null, opt('', t2('none'), !m?.manufacturer_id), refsOf(c, 'manufacturer').map((r) => opt(r.id, nm(r), r.id === m?.manufacturer_id))),
    notes: h('textarea', { rows: 2 }, m?.notes ?? ''), active: h('select', null, opt('true', t2('active'), m?.active !== false), opt('false', t2('inactive'), m?.active === false)),
  };
  const { close } = sheet(m ? `${t2('edit')} · ${m.name}` : `${t2('add')} · ${t2('model')}`, [h('div', { class: 'fg' }, field(t2('name'), f.name), field(t2('nameTh'), f.name_th),
    field(t2('modelNo'), f.model_no), field(t2('category'), f.category_id), field(t2('manufacturer'), f.manufacturer_id), m ? field(t2('status'), f.active) : null, field(t2('notes'), f.notes, { full: true }))],
  [m ? h('button', { type: 'button', class: 'btn', onclick: async () => {
    const x = await rpc<{ ok: boolean }>('inv_model_delete', { p_id: m.id }); toast(x.ok ? t2('saved') : t2('setInactive')); close(); await c.reloadMeta(); c.rerender();
  } }, t2('remove')) : null, h('button', { type: 'submit', class: 'btn p' }, t2('save'))] as Node[], async () => {
    const p: Record<string, unknown> = { id: m?.id ?? '' };
    for (const [k, el] of Object.entries(f)) p[k] = el.value;
    p.active = f.active.value === 'true';
    try { await rpc('inv_model_save', { p }); } catch { return; }
    close(); toast(t2('saved')); await c.reloadMeta(); c.rerender();
  });
}

function sitesPart(c: Ctx, canEdit: boolean) {
  const mine = c.meta.owners.sites === 'assets' && canEdit;
  return [ownerNote(c, 'sites'), card(`${t2('sites')} (${c.sites.length})`, c.sites.length ? h('ul', { class: 'list' }, c.sites.map((s) => h('li', { class: mine ? 'r' : '', onclick: () => mine && siteForm(c, s) },
    h('span', { class: 'ref' }, s.code), h('span', { class: 'grow' }, s.name)))) : h('div', { class: 'empty' }, t2('nothing')),
    { acts: mine ? [h('button', { class: 'btn sm p', onclick: () => siteForm(c, null) }, '+ ' + t2('add'))] : [] })];
}

async function siteForm(c: Ctx, s: { id: string; code: string; name: string } | null) {
  const full = s ? ((await sb.from('sites').select('*').eq('id', s.id).maybeSingle()).data as Record<string, string | null> | null) : null;
  const code = h('input', { value: s?.code ?? '', placeholder: 'SITE-001' }), name = h('input', { required: true, value: s?.name ?? '' }), nameTh = h('input', { value: full?.name_th ?? '' });
  const address = h('textarea', { rows: 2 }, full?.address ?? '');
  const { close } = sheet(s ? `${t2('edit')} · ${s.name}` : `${t2('add')} · ${t2('site')}`, [h('div', { class: 'fg' }, field(t2('code'), code), field(t2('name'), name), field(t2('nameTh'), nameTh),
    field(t2('address'), address, { full: true }))], [h('button', { type: 'submit', class: 'btn p' }, t2('save'))], async () => {
    try { await rpc('inv_site_save', { p: { id: s?.id ?? '', code: code.value, name: name.value, name_th: nameTh.value, address: address.value } }); } catch { return; }
    close(); toast(t2('saved')); await c.refresh();
  });
}

function unitsPart(c: Ctx, canEdit: boolean) {
  const mine = c.meta.owners.units === 'assets' && canEdit;
  return [ownerNote(c, 'units'), card(`${t2('units')} (${c.units.length})`, c.units.length ? h('ul', { class: 'list' }, c.units.map((u) => h('li', { class: mine ? 'r' : '', onclick: () => mine && unitForm(c, u) },
    h('span', { class: 'ref' }, u.code), h('span', { class: 'grow' }, u.name)))) : h('div', { class: 'empty' }, t2('nothing')),
    { acts: mine ? [h('button', { class: 'btn sm p', onclick: () => unitForm(c, null) }, '+ ' + t2('add'))] : [] })];
}

function unitForm(c: Ctx, u: { id: string; code: string; name: string } | null) {
  const code = h('input', { required: true, value: u?.code ?? '' }), name = h('input', { required: true, value: u?.name ?? '' });
  const { close } = sheet(u ? `${t2('edit')} · ${u.name}` : `${t2('add')} · ${t2('units')}`, [h('div', { class: 'fg' }, field(t2('code'), code), field(t2('name'), name))],
    [h('button', { type: 'submit', class: 'btn p' }, t2('save'))], async () => {
      try { await rpc('inv_unit_save', { p: { id: u?.id ?? '', code: code.value, name: name.value } }); } catch { return; }
      close(); toast(t2('saved')); await c.refresh();
    });
}
