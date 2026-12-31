// Maintenance: records for assets (repairs, upgrades, calibration...), built-in and own types, and jobs from Facility and IT.
import { h, toast, fmtDate, mount } from './shared/ui';
import { lang } from './shared/i18n';
import { sheet, field, card } from './shared/shell';
import { t2, t2s } from './text2';
import { type Ctx, rpc, opt, nm, money, segTabs, assetPicker, supplierSelect, refsOf, editGroups, canIn } from './ctx';

type Rec = { id: string; asset_id: string; asset_code: string; asset_name: string; asset_name_th: string | null; group_id: string; title: string; type_id: string | null;
  type: string | null; type_th: string | null; supplier_id: string | null; supplier: string | null; start_on: string; done_on: string | null; cost: number | null; currency: string | null;
  under_warranty: boolean; repeat_months: number | null; notes: string | null; status: string; can_edit: boolean };
type Job = { ref: string; title: string; status: string; team: string; due_on: string | null; asset_code: string; asset_name: string };

let sub = 'list';
let q = '', st = 'open';

export function maintView(c: Ctx) {
  const box = h('div', { class: 'empty' }, h('span', { class: 'spin sm' }));
  void fill(c, box);
  return box;
}

async function fill(c: Ctx, box: HTMLElement) {
  const data = sub === 'list' ? await rpc<{ records: Rec[]; jobs: Job[] }>('inv_maint_list').catch(() => null) : null;
  box.className = '';
  const tabs = segTabs([{ key: 'list', label: t2('list') }, { key: 'types', label: t2('types') }], sub, (k) => { sub = k; c.rerender(); });
  if (sub === 'types') { mount(box, tabs, typesView(c)); return; }
  const recs = (data?.records ?? []).filter((r) => (st === '' || r.status === st)
    && (!q || [r.asset_code, r.asset_name, r.title, r.type, r.supplier].some((v) => v && v.toLowerCase().includes(q.toLowerCase()))));
  const search = h('input', { type: 'search', placeholder: t2('search'), value: q });
  search.addEventListener('change', () => { q = search.value; c.rerender(); });
  const stSel = h('select', { onchange: () => { st = stSel.value; c.rerender(); } }, opt('open', t2('open'), st === 'open'), opt('done', t2('done'), st === 'done'), opt('', t2('all'), st === ''));
  const today = new Date().toISOString().slice(0, 10);
  mount(box, tabs,
    h('div', { class: 'filters' }, search, stSel,
      editGroups(c, 'maintenance.edit').length ? h('button', { class: 'btn p', onclick: () => maintForm(c, null, null, () => c.rerender()) }, '+ ' + t2('newMaint')) : null),
    card(`${t2('maintenance')} (${recs.length})`, recs.length ? h('div', { class: 'tw' }, h('table', { class: 't' },
      h('thead', null, h('tr', null, ['Asset', t2('mTitle'), t2('mType'), t2('status'), t2('cost'), t2('startOn'), t2('doneOn'), ''].map((x) => h('th', null, x)))),
      h('tbody', null, recs.map((r) => h('tr', null,
        h('td', null, h('button', { class: 'btn ghost sm', onclick: () => c.openAsset(r.asset_id) }, h('span', { class: 'ref' }, r.asset_code)), h('div', { class: 'xs mut' }, nm({ name: r.asset_name, name_th: r.asset_name_th }))),
        h('td', null, h('button', { class: 'btn ghost sm', style: 'text-align:left', onclick: () => r.can_edit && maintForm(c, r, null, () => c.rerender()) }, r.title)),
        h('td', { class: 'sm' }, lang === 'th' && r.type_th ? r.type_th : r.type ?? ''),
        h('td', null, h('span', { class: `pill ${r.status === 'done' ? 'grn' : r.start_on < today ? 'red' : 'amb'}` }, t2s(r.status))),
        h('td', { class: 'sm' }, money(r.cost, r.currency)), h('td', { class: 'sm' }, fmtDate(r.start_on, lang)),
        h('td', { class: 'sm' }, r.done_on ? fmtDate(r.done_on, lang) : ''),
        h('td', null, r.status === 'open' && r.can_edit ? h('button', { class: 'btn sm grnb', onclick: () => maintDone(r.id, () => c.rerender()) }, t2('complete')) : null)))))) : h('div', { class: 'empty' }, t2('nothing')), { flush: true }),
    data?.jobs.length ? card(t2('otherTeams'), [h('p', { class: 'xs mut', style: 'padding:0 14px' }, t2('otherHelp')), h('ul', { class: 'list' }, data.jobs.map((j) => h('li', null,
      h('span', { class: 'ref' }, j.ref), h('span', { class: 'grow sm' }, `${j.title} · ${j.asset_code}`), h('span', { class: 'pill' }, j.team.toUpperCase()),
      j.due_on ? h('span', { class: 'xs mut' }, fmtDate(j.due_on, lang)) : null)))]) : null);
}

function typesView(c: Ctx) {
  const all = refsOf(c, 'mtype');
  const sys = all.filter((r) => r.extra?.system), own = all.filter((r) => !r.extra?.system);
  const canEdit = c.may('refdata.edit');
  const name = h('input', { placeholder: t2('name') }), nameTh = h('input', { placeholder: t2('nameTh') });
  return [
    card(t2('sysTypes'), [h('p', { class: 'xs mut', style: 'padding:0 14px' }, t2('sysHelp')), h('div', { class: 'row', style: 'padding:0 14px 12px;flex-wrap:wrap' }, sys.map((r) => h('span', { class: 'pill' }, nm(r))))]),
    card(t2('ownTypes'), [
      own.length ? h('ul', { class: 'list' }, own.map((r) => h('li', null, h('span', { class: 'grow' }, nm(r), r.active ? null : h('span', { class: 'pill', style: 'margin-left:6px' }, t2('inactive'))),
        h('span', { class: 'xs mut' }, r.used ? `${t2('inUse')} ${r.used}` : ''),
        canEdit ? h('button', { class: 'btn sm', onclick: async () => { const x = await rpc<{ ok: boolean; msg?: string }>('inv_ref_delete', { p_id: r.id }); if (!x.ok) toast(t2('setInactive')); await c.reloadMeta(); c.rerender(); } }, t2('remove')) : null)))
        : h('div', { class: 'empty' }, t2('nothing')),
      canEdit ? h('div', { class: 'filters', style: 'padding:10px 14px' }, name, nameTh, h('button', { class: 'btn p', onclick: async () => {
        if (!name.value.trim()) return;
        await rpc('inv_ref_save', { p: { kind: 'mtype', name: name.value, name_th: nameTh.value } }); await c.reloadMeta(); c.rerender();
      } }, '+ ' + t2('add'))) : null].filter(Boolean) as Node[]),
  ];
}

export function maintForm(c: Ctx, r: Rec | null, asset: { id: string; code: string; name: string } | null, done: () => void) {
  let assetId = r?.asset_id ?? asset?.id ?? '';
  const f = {
    title: h('input', { required: true, value: r?.title ?? '' }),
    type_id: h('select', null, opt('', '—', !r?.type_id), refsOf(c, 'mtype').filter((x) => x.active || x.id === r?.type_id).map((x) => opt(x.id, nm(x), x.id === r?.type_id))),
    supplier_id: supplierSelect(c, r?.supplier_id),
    start_on: h('input', { type: 'date', value: r?.start_on ?? new Date().toISOString().slice(0, 10) }),
    cost: h('input', { type: 'number', step: '0.01', min: '0', value: r?.cost ?? '' }),
    currency: h('input', { value: r?.currency ?? c.meta.settings.currency, maxlength: '3', style: 'text-transform:uppercase' }),
    under_warranty: h('select', null, opt('false', lang === 'th' ? 'ไม่ใช่' : 'No', !r?.under_warranty), opt('true', lang === 'th' ? 'ใช่' : 'Yes', Boolean(r?.under_warranty))),
    repeat_months: h('input', { type: 'number', min: '1', max: '120', value: r?.repeat_months ?? '' }),
    notes: h('textarea', { rows: 2 }, r?.notes ?? ''),
  };
  const head = r ? h('div', { class: 'banner info' }, `${r.asset_code} · ${r.asset_name}`) : asset ? h('div', { class: 'banner info' }, `${asset.code} · ${asset.name}`)
    : field('Asset', assetPicker((x) => { assetId = x.id; }));
  const { close } = sheet(r ? `${t2('edit')} · ${r.title}` : t2('newMaint'), [head,
    h('div', { class: 'fg' }, field(t2('mTitle'), f.title, { full: true }), field(t2('mType'), f.type_id), field(t2('supplier'), f.supplier_id),
      field(t2('startOn'), f.start_on), field(t2('underWarranty'), f.under_warranty), field(t2('cost'), f.cost), field(t2('currency'), f.currency),
      field(t2('repeat'), f.repeat_months, { help: t2('repeatHelp') }), field(t2('notes'), f.notes, { full: true }))],
  [r && r.can_edit ? h('button', { type: 'button', class: 'btn', onclick: async () => { await rpc('inv_maint_delete', { p_id: r.id }); close(); toast(t2('saved')); done(); } }, t2('removeMaint')) : null,
   h('button', { type: 'submit', class: 'btn p' }, t2('save'))] as Node[], async () => {
    if (!assetId) { toast(t2('pickAsset'), 'err'); return; }
    try {
      await rpc('inv_maint_save', { p: { id: r?.id ?? '', asset_id: assetId, title: f.title.value, type_id: f.type_id.value, supplier_id: f.supplier_id.value,
        start_on: f.start_on.value, cost: f.cost.value, currency: f.currency.value.toUpperCase(), under_warranty: f.under_warranty.value === 'true',
        repeat_months: f.repeat_months.value, notes: f.notes.value } });
    } catch { return; }
    close(); toast(t2('saved')); done();
  });
  void canIn;
}

export function maintDone(id: string, done: () => void) {
  const on = h('input', { type: 'date', value: new Date().toISOString().slice(0, 10) });
  const cost = h('input', { type: 'number', step: '0.01', min: '0' });
  const note = h('textarea', { rows: 2 });
  const { close } = sheet(t2('completeIt'), [h('div', { class: 'fg' }, field(t2('doneOn'), on), field(t2('cost'), cost), field(t2('notes'), note, { full: true }))],
    [h('button', { type: 'submit', class: 'btn p' }, t2('complete'))], async () => {
      try { await rpc('inv_maint_done', { p_id: id, p_done_on: on.value || null, p_cost: cost.value === '' ? null : Number(cost.value), p_note: note.value || null }); } catch { return; }
      close(); toast(t2('saved')); done();
    });
}
