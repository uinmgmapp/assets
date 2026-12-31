// Licenses: seats, expiry and renewal, given to a person or an asset. Keys show only to people who may edit them.
import { h, toast, fmtDate, mount } from './shared/ui';
import { lang } from './shared/i18n';
import { sheet, field, card } from './shared/shell';
import { t2 } from './text2';
import { type Ctx, rpc, opt, money, segTabs, assetPicker, personSelect, supplierSelect, refSelect, groupSelect, editGroups } from './ctx';

type Lic = { id: string; group_id: string; group_name: string; name: string; category_id: string | null; category: string | null; manufacturer_id: string | null; manufacturer: string | null;
  seats: number; used: number; licensed_to: string | null; licensed_email: string | null; supplier_id: string | null; supplier: string | null; order_no: string | null;
  purchase_cost: number | null; currency: string | null; purchase_date: string | null; expires_on: string | null; renew_on: string | null; reassignable: boolean;
  notes: string | null; active: boolean; has_key: boolean; can_edit: boolean; can_out: boolean };
let q = '';

export function licensesView(c: Ctx) {
  const box = h('div', { class: 'empty' }, h('span', { class: 'spin sm' }));
  void fill(c, box);
  return box;
}

async function fill(c: Ctx, box: HTMLElement) {
  const all = await rpc<Lic[]>('inv_licenses').catch(() => [] as Lic[]);
  box.className = '';
  const today = new Date().toISOString().slice(0, 10), soon = new Date(Date.now() + c.meta.settings.alerts.license_days * 864e5).toISOString().slice(0, 10);
  const list = all.filter((l) => !q || [l.name, l.manufacturer, l.licensed_to, l.category].some((v) => v && v.toLowerCase().includes(q.toLowerCase())));
  const search = h('input', { type: 'search', placeholder: t2('search'), value: q });
  search.addEventListener('change', () => { q = search.value; c.rerender(); });
  mount(box, 
    h('div', { class: 'filters' }, search, editGroups(c, 'licenses.edit').length ? h('button', { class: 'btn p', onclick: () => licForm(c, null) }, '+ ' + t2('license')) : null),
    card(`${t2('licenses')} (${list.length})`, list.length ? h('div', { class: 'tw' }, h('table', { class: 't' },
      h('thead', null, h('tr', null, [t2('name'), t2('inventory'), t2('seats'), t2('expiresOn'), t2('renewOn'), ''].map((x) => h('th', null, x)))),
      h('tbody', null, list.map((l) => h('tr', { class: 'r', onclick: (e: Event) => { if ((e.target as HTMLElement).closest('button')) return; void licDetail(c, l); } },
        h('td', null, h('div', null, l.name, l.active ? null : h('span', { class: 'pill', style: 'margin-left:6px' }, t2('inactive'))), h('div', { class: 'xs mut' }, [l.manufacturer, l.category, l.licensed_to].filter(Boolean).join(' · '))),
        h('td', { class: 'sm' }, l.group_name),
        h('td', null, h('span', { class: `pill ${l.used >= l.seats ? 'amb' : 'grn'}` }, `${l.used} / ${l.seats}`)),
        h('td', null, l.expires_on ? h('span', { class: `pill ${l.expires_on < today ? 'red' : l.expires_on <= soon ? 'amb' : ''}` }, fmtDate(l.expires_on, lang)) : ''),
        h('td', { class: 'sm' }, l.renew_on ? fmtDate(l.renew_on, lang) : ''),
        h('td', null, l.can_out && l.active && l.used < l.seats ? h('button', { class: 'btn sm', onclick: () => seatForm(c, l) }, t2('seatTo')) : null)))))) : h('div', { class: 'empty' }, t2('nothing')), { flush: true }));
}

function licForm(c: Ctx, l: Lic | null) {
  const f = {
    group_id: groupSelect(c, 'licenses.edit', l?.group_id), name: h('input', { required: true, value: l?.name ?? '' }),
    category_id: refSelect(c, 'category', 'license', l?.category_id), manufacturer_id: refSelect(c, 'manufacturer', undefined, l?.manufacturer_id),
    seats: h('input', { type: 'number', min: '1', required: true, value: l?.seats ?? 1 }), product_key: h('textarea', { rows: 2, autocomplete: 'off', placeholder: l?.has_key ? t2('keyKeep') : '' }),
    licensed_to: h('input', { value: l?.licensed_to ?? '' }), licensed_email: h('input', { type: 'email', value: l?.licensed_email ?? '' }),
    expires_on: h('input', { type: 'date', value: l?.expires_on ?? '' }), renew_on: h('input', { type: 'date', value: l?.renew_on ?? '' }),
    reassignable: h('select', null, opt('true', lang === 'th' ? 'ได้' : 'Yes', l?.reassignable !== false), opt('false', lang === 'th' ? 'ไม่ได้' : 'No', l?.reassignable === false)),
    supplier_id: supplierSelect(c, l?.supplier_id), order_no: h('input', { value: l?.order_no ?? '' }),
    purchase_cost: h('input', { type: 'number', step: '0.01', min: '0', value: l?.purchase_cost ?? '' }), currency: h('input', { maxlength: '3', value: l?.currency ?? c.meta.settings.currency }),
    purchase_date: h('input', { type: 'date', value: l?.purchase_date ?? '' }), notes: h('textarea', { rows: 2 }, l?.notes ?? ''),
    active: h('select', null, opt('true', t2('active'), l?.active !== false), opt('false', t2('inactive'), l?.active === false)),
  };
  const { close } = sheet(l ? `${t2('edit')} · ${l.name}` : `${t2('add')} · ${t2('license')}`, [
    h('div', { class: 'fg' }, field(t2('inventory'), f.group_id), field(t2('category'), f.category_id), field(t2('name'), f.name, { full: true }),
      field(t2('manufacturer'), f.manufacturer_id), field(t2('seats'), f.seats), field(t2('productKey'), f.product_key, { full: true }),
      field(t2('licensedTo'), f.licensed_to), field(t2('licensedEmail'), f.licensed_email), field(t2('expiresOn'), f.expires_on), field(t2('renewOn'), f.renew_on),
      field(t2('reassignable'), f.reassignable), l ? field(t2('status'), f.active) : null),
    h('div', { class: 'dsec' }, t2('orderInfo')),
    h('div', { class: 'fg' }, field(t2('supplier'), f.supplier_id), field(t2('orderNo'), f.order_no), field(t2('cost'), f.purchase_cost), field(t2('currency'), f.currency),
      field(t2('purchaseDate'), f.purchase_date), field(t2('notes'), f.notes, { full: true })),
  ] as Node[], [h('button', { type: 'submit', class: 'btn p' }, t2('save'))], async () => {
    const p: Record<string, unknown> = { id: l?.id ?? '' };
    for (const [k, el] of Object.entries(f)) if (k !== 'product_key') p[k] = el.value;
    if (f.product_key.value.trim() || !l) p.product_key = f.product_key.value;
    p.active = f.active.value === 'true'; p.reassignable = f.reassignable.value === 'true'; p.currency = String(p.currency).toUpperCase();
    try { await rpc('inv_license_save', { p }); } catch { return; }
    close(); toast(t2('saved')); c.rerender();
  });
}

function seatForm(c: Ctx, l: Lic) {
  let to = 'person';
  let asset: { id: string } | null = null;
  const who = personSelect(c, null);
  const note = h('input', {});
  const box = h('div');
  const draw = () => mount(box, segTabs([{ key: 'person', label: t2('toPerson') }, { key: 'asset', label: t2('toAsset') }], to, (k) => { to = k; draw(); }),
    to === 'person' ? field(t2('person'), who) : field(t2('pickAsset'), assetPicker((x) => { asset = x; })), field(t2('notes'), note));
  draw();
  const { close } = sheet(`${t2('seatTo')} · ${l.name}`, [box], [h('button', { type: 'submit', class: 'btn p' }, t2('seatTo'))], async () => {
    if (to === 'person' && !who.value) { toast(t2('person'), 'err'); return; }
    if (to === 'asset' && !asset) { toast(t2('pickAsset'), 'err'); return; }
    try { await rpc('inv_license_seat', { p_license: l.id, p_person: to === 'person' ? who.value : null, p_asset: to === 'asset' ? (asset as { id: string } | null)?.id : null, p_note: note.value || null }); } catch { return; }
    close(); toast(t2('saved')); c.rerender();
  });
}

async function licDetail(c: Ctx, l: Lic) {
  type Seat = { id: string; person: string | null; asset: string | null; asset_name: string | null; note: string | null; by: string; at: string; returned_at: string | null };
  const d = await rpc<{ license: Lic & { product_key: string | null }; seats: Seat[] }>('inv_license_detail', { p_id: l.id }).catch(() => null);
  if (!d) return;
  const row = (k: string, v: unknown) => (v === null || v === undefined || v === '' ? null : h('div', { class: 'fl' }, h('label', null, k), h('div', null, String(v))));
  const open = d.seats.filter((s) => !s.returned_at);
  const { close } = sheet(l.name, [
    h('div', { class: 'row' }, h('span', { class: 'pill' }, l.group_name), h('span', { class: `pill ${l.used >= l.seats ? 'amb' : 'grn'}` }, `${l.used} / ${l.seats} ${t2('seatsUsed')}`)),
    h('div', { class: 'fg' }, row(t2('manufacturer'), l.manufacturer), row(t2('category'), l.category), row(t2('licensedTo'), l.licensed_to), row(t2('licensedEmail'), l.licensed_email),
      row(t2('expiresOn'), l.expires_on ? fmtDate(l.expires_on, lang) : null), row(t2('renewOn'), l.renew_on ? fmtDate(l.renew_on, lang) : null),
      row(t2('supplier'), l.supplier), row(t2('orderNo'), l.order_no), row(t2('cost'), money(l.purchase_cost, l.currency)), row(t2('notes'), l.notes)),
    l.has_key ? h('div', { class: 'fl' }, h('label', null, t2('productKey')), d.license.product_key ? h('code', { class: 'sm', style: 'word-break:break-all' }, d.license.product_key) : h('div', { class: 'xs mut' }, t2('keyHidden'))) : null,
    h('div', { class: 'dsec' }, t2('outNow')),
    open.length ? h('ul', { class: 'list' }, open.map((s) => h('li', null, h('div', { class: 'grow' }, h('div', { class: 'sm' }, s.person ?? `${s.asset} · ${s.asset_name}`),
      h('div', { class: 'xs mut' }, [fmtDate(s.at, lang), s.by, s.note].filter(Boolean).join(' · '))),
      l.can_out && l.reassignable ? h('button', { type: 'button', class: 'btn sm', onclick: async () => { await rpc('inv_seat_return', { p_seat: s.id }); close(); toast(t2('saved')); c.rerender(); } }, t2('giveBack')) : null)))
      : h('div', { class: 'mut sm' }, t2('nothing')),
  ] as Node[], [
    l.can_out && l.active && l.used < l.seats ? h('button', { type: 'button', class: 'btn', onclick: () => { close(); seatForm(c, l); } }, t2('seatTo')) : null,
    l.can_edit ? h('button', { type: 'button', class: 'btn p', onclick: () => { close(); licForm(c, l); } }, t2('edit')) : null,
  ] as Node[]);
}
