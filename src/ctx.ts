// What the revised Assets screens share: who is signed in, reference data, people, and small helpers.
import { sb, errText, type Whoami } from './shared/supabase';
import { h, toast } from './shared/ui';
import { lang } from './shared/i18n';
import { t2, t2s } from './text2';

export type Ref2 = { id: string; kind: string; name: string; name_th: string | null; extra: Record<string, unknown>; active: boolean; used: number };
export type Model = { id: string; name: string; name_th: string | null; model_no: string | null; category_id: string | null; manufacturer_id: string | null;
  notes: string | null; active: boolean; used: number };
export type Meta = {
  owners: Record<'sites' | 'units' | 'people' | 'suppliers' | 'purchase' | 'stock' | 'pm', string>;
  refs: Ref2[]; models: Model[]; suppliers: { id: string; name: string; code?: string }[];
  settings: { currency: string; alerts: { warranty_days: number; license_days: number; renew_days: number }; kit_auto: boolean };
};
export type GroupLite = { id: string; code: string; name: string; name_th: string | null; my_role: string | null };
export type Person = { id: string; full_name: string; email: string; unit_name: string | null };
export type Ref = { id: string; code: string; name: string };

export type Ctx = {
  me: Whoami; groups: GroupLite[]; people: Person[]; sites: Ref[]; units: Ref[]; meta: Meta;
  may: (r: string) => boolean;
  refresh: () => Promise<void>; reloadMeta: () => Promise<void>; rerender: () => void;
  openAsset: (id: string) => void; editAsset: (id?: string) => void;
  /** picture and asset tags for the detail view (kept in main, where the picture and tag code lives) */
  extras?: (a: any) => Node[];
  /** Reference data > Inventories and Asset tag (group, numbering, fields and sticker code lives in main) */
  parts?: { inventories: () => Node; assetTag: () => Node };
};

export async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await sb.rpc(fn, args);
  if (error) { toast(errText(error), 'err'); throw error; }
  return data as T;
}

export const opt = (v: string, label: string, sel = false) => h('option', { value: v, selected: sel || undefined }, label);
export const nm = (x: { name: string; name_th?: string | null } | null | undefined) => (x ? (lang === 'th' && x.name_th ? x.name_th : x.name) : '');
export const refsOf = (c: Ctx, kind: string, forWhat?: string) => c.meta.refs.filter((r) => r.kind === kind && (!forWhat || r.extra?.for === forWhat));
export const refName = (c: Ctx, id: string | null | undefined) => nm(c.meta.refs.find((r) => r.id === id));
export const supplierName = (c: Ctx, id: string | null | undefined) => c.meta.suppliers.find((s) => s.id === id)?.name ?? '';
export const gName = (c: Ctx, id: string) => nm(c.groups.find((g) => g.id === id));
/** groups where someone may change things of this kind: managers, or members holding the right */
export const editGroups = (c: Ctx, right: string) => c.groups.filter((g) => g.my_role === 'manager' || (g.my_role === 'staff' && c.may(right)));
export const canIn = (c: Ctx, gid: string, right: string) => editGroups(c, right).some((g) => g.id === gid);

export const money = (n: number | string | null | undefined, cur?: string | null) =>
  n === null || n === undefined || n === '' ? '' : `${Number(n).toLocaleString(lang === 'th' ? 'th-TH' : 'en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur ?? ''}`.trim();

export const ownerNote = (c: Ctx, what: keyof Meta['owners']) => {
  const o = c.meta.owners[what];
  return o === 'assets' ? null : h('div', { class: 'banner info' }, t2('ownedBy').replace('{APP}', t2s('o_' + o)));
};

/** Select options for groups the person may change things in. */
export const groupSelect = (c: Ctx, right: string, sel?: string) =>
  h('select', { required: true }, editGroups(c, right).map((g) => opt(g.id, nm(g), g.id === sel)));

export const supplierSelect = (c: Ctx, sel?: string | null) =>
  h('select', null, opt('', t2('none'), !sel), c.meta.suppliers.map((s) => opt(s.id, s.code ? `${s.code} · ${s.name}` : s.name, s.id === sel)));

export const refSelect = (c: Ctx, kind: string, forWhat: string | undefined, sel?: string | null) =>
  h('select', null, opt('', t2('none'), !sel), refsOf(c, kind, forWhat).filter((r) => r.active || r.id === sel).map((r) => opt(r.id, nm(r), r.id === sel)));

export const personSelect = (c: Ctx, sel?: string | null, required = false) =>
  h('select', { required: required || undefined }, opt('', '—', !sel), c.people.map((p) => opt(p.id, p.full_name, p.id === sel)));

export const pillColor = (color?: string | null) => (color === 'grn' ? 'grn' : color === 'amb' ? 'amb' : color === 'red' ? 'red' : '');

/** In-page tabs inside a sheet or a page (the same look as Patrols). */
export function segTabs(keys: { key: string; label: string }[], on: string, pick: (k: string) => void) {
  return h('div', { class: 'seg' }, keys.map((k) => h('button', { type: 'button', class: k.key === on ? 'on' : '', onclick: () => pick(k.key) }, k.label)));
}

/** A searchable asset picker: type, then choose from the matches. */
export function assetPicker(onPick: (a: { id: string; code: string; name: string }) => void, exclude?: string) {
  const box = h('div', { class: 'apick' });
  const inp = h('input', { type: 'search', placeholder: t2('typeToFind') });
  const list = h('ul', { class: 'list' });
  let timer = 0;
  inp.addEventListener('input', () => {
    clearTimeout(timer);
    timer = window.setTimeout(async () => {
      const q = inp.value.trim();
      if (q.length < 2) { list.replaceChildren(); return; }
      const { data } = await sb.from('assets').select('id, code, name').or(`code.ilike.%${q.replace(/[%,()]/g, '')}%,name.ilike.%${q.replace(/[%,()]/g, '')}%`).limit(12);
      list.replaceChildren(...((data ?? []) as { id: string; code: string; name: string }[]).filter((a) => a.id !== exclude).map((a) =>
        h('li', { class: 'r', onclick: () => { onPick(a); inp.value = `${a.code} · ${a.name}`; list.replaceChildren(); } }, h('span', { class: 'ref' }, a.code), ' ', a.name)));
    }, 250);
  });
  box.append(inp, list);
  return box;
}

export const kpi = (v: number | string, l: string, cls = '', onclick?: () => void) =>
  h(onclick ? 'button' : 'div', { class: 'kpi ' + cls, onclick, type: onclick ? 'button' : undefined }, h('div', { class: 'v' }, v), h('div', { class: 'l' }, l));
