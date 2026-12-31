// People: who holds which assets, accessories, licenses and consumables (moved here from Admin > Users Management).
import { h, fmtDate, mount } from './shared/ui';
import { lang } from './shared/i18n';
import { sheet, card } from './shared/shell';
import { t2, t2s } from './text2';
import { type Ctx, rpc, nm } from './ctx';

type Row = { id: string; full_name: string; email: string; unit: string | null; status: string; assets: number; accessories: number; consumables: number; licenses: number; waiting: number };
let q = '', onlyHolders = true;

export function peopleView(c: Ctx) {
  const box = h('div', { class: 'empty' }, h('span', { class: 'spin sm' }));
  void fill(c, box);
  return box;
}

async function fill(c: Ctx, box: HTMLElement) {
  const all = await rpc<Row[]>('inv_people').catch(() => [] as Row[]);
  box.className = '';
  const list = all.filter((p) => (!onlyHolders || p.assets + p.accessories + p.licenses + p.waiting > 0)
    && (!q || [p.full_name, p.email, p.unit].some((v) => v && v.toLowerCase().includes(q.toLowerCase()))));
  const search = h('input', { type: 'search', placeholder: t2('search'), value: q });
  search.addEventListener('change', () => { q = search.value; c.rerender(); });
  const cnt = (n: number, l: string) => h('div', { class: 'pc' }, h('b', null, n), h('span', { class: 'xs mut' }, l));
  mount(box, 
    h('p', { class: 'xs mut' }, t2('peopleHelp')),
    h('div', { class: 'filters' }, search, h('label', { class: 'row sm' }, h('input', { type: 'checkbox', checked: onlyHolders, onchange: () => { onlyHolders = !onlyHolders; c.rerender(); } }),
      lang === 'th' ? 'เฉพาะผู้ที่ถือครองอยู่' : 'Only people holding something')),
    card(`${t2('people')} (${list.length})`, list.length ? h('ul', { class: 'list' }, list.map((p) => h('li', { class: 'r', onclick: () => person(c, p) },
      h('div', { class: 'grow' }, h('div', null, p.full_name, p.status !== 'active' ? h('span', { class: 'pill amb', style: 'margin-left:6px' }, p.status) : null),
        h('div', { class: 'xs mut' }, [p.email, p.unit].filter(Boolean).join(' · '))),
      h('div', { class: 'pcs' }, cnt(p.assets, t2('asset')), cnt(p.accessories, t2('accessory')), cnt(p.licenses, t2('license')), cnt(p.consumables, t2('consumable'))),
      p.waiting ? h('span', { class: 'pill amb' }, `${t2('waiting')} ${p.waiting}`) : null))) : h('div', { class: 'empty' }, t2('nothing')), { flush: true }));
}

async function person(c: Ctx, p: Row) {
  type D = { assets: { id: string; code: string; name: string; name_th: string | null; model: string | null; group_name: string }[]; waiting: { code: string; name: string; since: string }[];
    items: { kind: string; name: string; qty: number; at: string }[]; consumables: { name: string; qty: number; at: string }[]; licenses: { name: string; at: string; expires_on: string | null }[] };
  const d = await rpc<D>('inv_person', { p_id: p.id }).catch(() => null);
  if (!d) return;
  const sec = (title: string, rows: Node[]) => [h('div', { class: 'dsec' }, `${title} (${rows.length})`), rows.length ? h('ul', { class: 'list' }, rows) : h('div', { class: 'mut sm' }, t2('nothing'))];
  const { close } = sheet(p.full_name, [
    ...sec(t2('register'), d.assets.map((a) => h('li', { class: 'r', onclick: () => { close(); c.openAsset(a.id); } }, h('span', { class: 'ref' }, a.code), h('span', { class: 'grow' }, nm(a)),
      h('span', { class: 'xs mut' }, [a.model, a.group_name].filter(Boolean).join(' · '))))),
    d.waiting.length ? sec(t2('waiting'), d.waiting.map((w) => h('li', null, h('span', { class: 'ref' }, w.code), h('span', { class: 'grow' }, w.name), h('span', { class: 'xs mut' }, fmtDate(w.since, lang))))) : [],
    ...sec(`${t2('accessories')} / ${t2('components')}`, d.items.map((i) => h('li', null, h('span', { class: 'pill' }, t2s(i.kind)), h('span', { class: 'grow' }, i.name), `× ${i.qty}`))),
    ...sec(t2('licenses'), d.licenses.map((l) => h('li', null, h('span', { class: 'grow' }, l.name), l.expires_on ? h('span', { class: 'xs mut' }, `${t2('expires')} ${fmtDate(l.expires_on, lang)}`) : null))),
    ...sec(t2('usedRecently'), d.consumables.slice(0, 30).map((x) => h('li', null, h('span', { class: 'grow' }, x.name), `× ${x.qty}`, h('span', { class: 'xs mut' }, fmtDate(x.at, lang))))),
  ].flat() as Node[], []);
}
