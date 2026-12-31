// Accessories, components and consumables: counted in bulk, given to people or put into assets.
import { h, toast, fmtDate, mount } from './shared/ui';
import { lang } from './shared/i18n';
import { sheet, field, card } from './shared/shell';
import { t2, t2s, type T2 } from './text2';
import { type Ctx, rpc, opt, nm, money, segTabs, assetPicker, personSelect, supplierSelect, refSelect, groupSelect, editGroups } from './ctx';

export type Kind = 'accessory' | 'component' | 'consumable';
type Item = { id: string; kind: Kind; group_id: string; group_name: string; name: string; name_th: string | null; category_id: string | null; category: string | null;
  manufacturer_id: string | null; manufacturer: string | null; model_no: string | null; item_no: string | null; qty: number; min_qty: number; left: number;
  site_id: string | null; site_name: string | null; location: string | null; supplier_id: string | null; supplier: string | null; order_no: string | null;
  purchase_cost: number | null; currency: string | null; purchase_date: string | null; notes: string | null; active: boolean; can_edit: boolean; can_out: boolean };
type Stock = { id: string; code: string; name: string; name_th: string | null; category: string | null; unit: string | null; on_hand: number; min_qty: number };

const RIGHT: Record<Kind, string> = { accessory: 'accessories.edit', component: 'components.edit', consumable: 'consumables.edit' };
const PAGE: Record<Kind, T2> = { accessory: 'accessories', component: 'components', consumable: 'consumables' };
let q = '', showOff = false;

export function itemsView(c: Ctx, kind: Kind) {
  const box = h('div', { class: 'empty' }, h('span', { class: 'spin sm' }));
  void fill(c, kind, box);
  return box;
}

async function fill(c: Ctx, kind: Kind, box: HTMLElement) {
  const data = await rpc<{ items: Item[]; facility_stock: Stock[] | null }>('inv_items', { p_kind: kind }).catch(() => null);
  box.className = '';
  const list = (data?.items ?? []).filter((i) => (showOff || i.active) && (!q || [i.name, i.name_th, i.category, i.manufacturer, i.model_no, i.item_no].some((v) => v && v.toLowerCase().includes(q.toLowerCase()))));
  const search = h('input', { type: 'search', placeholder: t2('search'), value: q });
  search.addEventListener('change', () => { q = search.value; c.rerender(); });
  const off = h('label', { class: 'row sm' }, h('input', { type: 'checkbox', checked: showOff, onchange: () => { showOff = !showOff; c.rerender(); } }), t2('inactive'));
  mount(box, 
    h('div', { class: 'filters' }, search, off, editGroups(c, RIGHT[kind]).length ? h('button', { class: 'btn p', onclick: () => itemForm(c, kind, null) }, '+ ' + t2(kind)) : null),
    kind === 'consumable' ? h('p', { class: 'xs mut' }, t2('consumedHelp')) : kind === 'component' ? h('p', { class: 'xs mut' }, t2('componentHelp')) : null,
    card(`${t2(PAGE[kind])} (${list.length})`, list.length ? h('div', { class: 'tw' }, h('table', { class: 't' },
      h('thead', null, h('tr', null, [t2('name'), t2('inventory'), t2('category'), t2('total'), t2('left'), t2('location'), ''].map((x) => h('th', null, x)))),
      h('tbody', null, list.map((i) => h('tr', { class: 'r', onclick: (e: Event) => { if ((e.target as HTMLElement).closest('button')) return; void itemDetail(c, i); } },
        h('td', null, h('div', null, nm(i), i.active ? null : h('span', { class: 'pill', style: 'margin-left:6px' }, t2('inactive'))), h('div', { class: 'xs mut' }, [i.manufacturer, i.model_no, i.item_no].filter(Boolean).join(' · '))),
        h('td', { class: 'sm' }, i.group_name), h('td', { class: 'sm' }, i.category ?? ''),
        h('td', { class: 'sm' }, i.qty), h('td', null, h('span', { class: `pill ${i.min_qty > 0 && i.left <= i.min_qty ? 'amb' : i.left > 0 ? 'grn' : ''}` }, i.left)),
        h('td', { class: 'sm' }, [i.site_name, i.location].filter(Boolean).join(' · ')),
        h('td', null, i.can_out && i.active && i.left > 0 ? h('button', { class: 'btn sm', onclick: () => giveOut(c, i) }, t2('giveOut')) : null)))))) : h('div', { class: 'empty' }, t2('nothing')), { flush: true }),
    data?.facility_stock ? card(t2('facilityStock'), [h('p', { class: 'xs mut', style: 'padding:0 14px' }, t2('facilityStockHelp')),
      data.facility_stock.length ? h('ul', { class: 'list' }, data.facility_stock.map((s) => h('li', null, h('span', { class: 'ref' }, s.code), h('span', { class: 'grow' }, nm(s)),
        h('span', { class: `pill ${s.min_qty > 0 && s.on_hand <= s.min_qty ? 'amb' : ''}` }, `${t2('onHand')} ${s.on_hand} ${s.unit ?? ''}`)))) : h('div', { class: 'empty' }, t2('nothing'))]) : null);
}

function itemForm(c: Ctx, kind: Kind, i: Item | null) {
  const f = {
    group_id: groupSelect(c, RIGHT[kind], i?.group_id), name: h('input', { required: true, value: i?.name ?? '' }), name_th: h('input', { value: i?.name_th ?? '' }),
    category_id: refSelect(c, 'category', kind, i?.category_id), manufacturer_id: refSelect(c, 'manufacturer', undefined, i?.manufacturer_id),
    model_no: h('input', { value: i?.model_no ?? '' }), item_no: h('input', { value: i?.item_no ?? '' }),
    qty: h('input', { type: 'number', min: '0', required: true, value: i?.qty ?? 1 }), min_qty: h('input', { type: 'number', min: '0', value: i?.min_qty ?? 0 }),
    site_id: h('select', null, opt('', t2('none'), !i?.site_id), c.sites.map((s) => opt(s.id, `${s.code} · ${s.name}`, s.id === i?.site_id))), location: h('input', { value: i?.location ?? '' }),
    supplier_id: supplierSelect(c, i?.supplier_id), order_no: h('input', { value: i?.order_no ?? '' }),
    purchase_cost: h('input', { type: 'number', step: '0.01', min: '0', value: i?.purchase_cost ?? '' }), currency: h('input', { maxlength: '3', value: i?.currency ?? c.meta.settings.currency }),
    purchase_date: h('input', { type: 'date', value: i?.purchase_date ?? '' }), notes: h('textarea', { rows: 2 }, i?.notes ?? ''),
    active: h('select', null, opt('true', t2('active'), i?.active !== false), opt('false', t2('inactive'), i?.active === false)),
  };
  const { close } = sheet(i ? `${t2('edit')} · ${nm(i)}` : `${t2('add')} · ${t2(kind)}`, [
    h('div', { class: 'fg' }, field(t2('inventory'), f.group_id), field(t2('category'), f.category_id), field(t2('name'), f.name), field(t2('nameTh'), f.name_th),
      field(t2('manufacturer'), f.manufacturer_id), field(t2('modelNo'), f.model_no), field(t2('itemNo'), f.item_no), field(t2('qty'), f.qty),
      field(t2('minQty'), f.min_qty), field(t2('site'), f.site_id), field(t2('location'), f.location), i ? field(t2('status'), f.active) : null),
    h('div', { class: 'dsec' }, t2('orderInfo')),
    h('div', { class: 'fg' }, field(t2('supplier'), f.supplier_id), field(t2('orderNo'), f.order_no), field(t2('cost'), f.purchase_cost), field(t2('currency'), f.currency),
      field(t2('purchaseDate'), f.purchase_date), field(t2('notes'), f.notes, { full: true })),
  ] as Node[], [h('button', { type: 'submit', class: 'btn p' }, t2('save'))], async () => {
    const p: Record<string, unknown> = { id: i?.id ?? '', kind };
    for (const [k, el] of Object.entries(f)) p[k] = el.value;
    p.active = f.active.value === 'true'; p.currency = String(p.currency).toUpperCase();
    try { await rpc('inv_item_save', { p }); } catch { return; }
    close(); toast(t2('saved')); c.rerender();
  });
}

function giveOut(c: Ctx, i: Item) {
  let to = i.kind === 'component' ? 'asset' : 'person';
  let asset: { id: string } | null = null;
  const who = personSelect(c, null);
  const qty = h('input', { type: 'number', min: '1', max: String(i.left), value: '1' });
  const note = h('input', {});
  const box = h('div');
  const draw = () => mount(box, 
    i.kind === 'accessory' ? segTabs([{ key: 'person', label: t2('toPerson') }, { key: 'asset', label: t2('toAsset') }], to, (k) => { to = k; draw(); }) : null as unknown as Node,
    h('div', { class: 'fg' }, to === 'person' ? field(t2('person'), who) : field(t2('pickAsset'), assetPicker((x) => { asset = x; })),
      field(`${t2('qty')} (${t2('left')} ${i.left})`, qty), field(t2('notes'), note, { full: true })));
  draw();
  const { close } = sheet(`${t2('giveOut')} · ${nm(i)}`, [box], [h('button', { type: 'submit', class: 'btn p' }, t2('giveOut'))], async () => {
    if (to === 'person' && !who.value) { toast(t2('person'), 'err'); return; }
    if (to === 'asset' && !asset) { toast(t2('pickAsset'), 'err'); return; }
    try {
      await rpc('inv_item_out', { p_item: i.id, p_qty: Number(qty.value), p_person: to === 'person' ? who.value : null,
        p_asset: to === 'asset' ? (asset as { id: string } | null)?.id : null, p_note: note.value || null });
    } catch { return; }
    close(); toast(t2('saved')); c.rerender();
  });
}

async function itemDetail(c: Ctx, i: Item) {
  type Out = { id: string; qty: number; person: string | null; asset: string | null; asset_name: string | null; note: string | null; by: string; at: string; returned_at: string | null };
  const d = await rpc<{ outs: Out[] }>('inv_item_detail', { p_id: i.id }).catch(() => null);
  if (!d) return;
  const open = d.outs.filter((o) => !o.returned_at || i.kind === 'consumable');
  const row = (l: string, v: unknown) => (v === null || v === undefined || v === '' ? null : h('div', { class: 'fl' }, h('label', null, l), h('div', null, String(v))));
  const { close } = sheet(nm(i), [
    h('div', { class: 'row' }, h('span', { class: 'pill' }, i.group_name), i.category ? h('span', { class: 'pill' }, i.category) : null,
      h('span', { class: 'pill grn' }, `${t2('left')} ${i.left} / ${i.qty}`)),
    h('div', { class: 'fg' }, row(t2('manufacturer'), i.manufacturer), row(t2('modelNo'), i.model_no), row(t2('itemNo'), i.item_no),
      row(t2('location'), [i.site_name, i.location].filter(Boolean).join(' · ')), row(t2('supplier'), i.supplier), row(t2('orderNo'), i.order_no),
      row(t2('cost'), money(i.purchase_cost, i.currency)), row(t2('purchaseDate'), i.purchase_date ? fmtDate(i.purchase_date, lang) : null), row(t2('notes'), i.notes)),
    h('div', { class: 'dsec' }, i.kind === 'consumable' ? t2('usedUp') : t2('outNow')),
    open.length ? h('ul', { class: 'list' }, open.map((o) => h('li', null, h('div', { class: 'grow' }, h('div', { class: 'sm' }, `${o.person ?? `${o.asset} · ${o.asset_name}`} × ${o.qty}`),
      h('div', { class: 'xs mut' }, [fmtDate(o.at, lang), o.by, o.note].filter(Boolean).join(' · '))),
      i.kind !== 'consumable' && i.can_out ? h('button', { type: 'button', class: 'btn sm', onclick: async () => { await rpc('inv_item_return', { p_out: o.id }); close(); toast(t2('saved')); c.rerender(); } }, t2('giveBack')) : null)))
      : h('div', { class: 'mut sm' }, t2('nothing')),
  ] as Node[], [
    i.can_out && i.active && i.left > 0 ? h('button', { type: 'button', class: 'btn', onclick: () => { close(); giveOut(c, i); } }, t2('giveOut')) : null,
    i.can_edit ? h('button', { type: 'button', class: 'btn p', onclick: () => { close(); itemForm(c, i.kind, i); } }, t2('edit')) : null,
  ] as Node[]);
  void t2s;
}
