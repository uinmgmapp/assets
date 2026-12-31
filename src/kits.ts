// Pre-defined kits: a set of models, accessories, consumables and licenses given to one person in one step (e.g. a newcomer starter set).
import { h, toast, fmtDate, mount } from './shared/ui';
import { lang } from './shared/i18n';
import { sheet, field, card } from './shared/shell';
import { t2, t2s } from './text2';
import { type Ctx, rpc, opt, nm, personSelect } from './ctx';

type Line = { id?: string; kind: 'model' | 'accessory' | 'consumable' | 'license'; ref_id: string; qty: number; name?: string; left?: number };
type Kit = { id: string; name: string; name_th: string | null; is_default: boolean; active: boolean; lines: Line[] };
type Queue = { employee_id: string; name: string; added_at: string };

export function kitsView(c: Ctx) {
  const box = h('div', { class: 'empty' }, h('span', { class: 'spin sm' }));
  void fill(c, box);
  return box;
}

async function fill(c: Ctx, box: HTMLElement) {
  const d = await rpc<{ kits: Kit[]; queue: Queue[] }>('inv_kits').catch(() => null);
  box.className = '';
  const canEdit = c.may('kits.edit');
  const canGive = c.may('checkout') || c.groups.some((g) => g.my_role === 'manager');
  const def = d?.kits.find((k) => k.is_default && k.active);
  mount(box, 
    canEdit ? h('div', { class: 'filters' }, h('button', { class: 'btn p', onclick: () => kitForm(c, null) }, '+ ' + t2('newKit'))) : null,
    d?.queue.length ? card(t2('kitQueue'), h('ul', { class: 'list' }, d.queue.map((p) => h('li', null, h('span', { class: 'grow' }, p.name), h('span', { class: 'xs mut' }, fmtDate(p.added_at, lang)),
      canGive && def ? h('button', { class: 'btn sm p', onclick: () => giveKit(c, def, p.employee_id) }, `${t2('give')}: ${nm(def)}`) : null,
      canGive ? h('button', { class: 'btn sm', onclick: async () => { await rpc('inv_kit_queue_skip', { p_employee: p.employee_id }); c.rerender(); } }, t2('skip')) : null)))) : null,
    d?.kits.length ? d.kits.map((k) => card(nm(k), [
      h('div', { class: 'row', style: 'padding:0 14px' }, k.is_default ? h('span', { class: 'pill blu' }, t2('default')) : null, k.active ? null : h('span', { class: 'pill' }, t2('inactive'))),
      h('ul', { class: 'list' }, k.lines.map((l) => h('li', null, h('span', { class: 'pill' }, t2s(l.kind === 'model' ? 'asset' : l.kind)), h('span', { class: 'grow' }, l.name ?? '?'),
        h('span', { class: 'sm' }, `× ${l.qty}`), h('span', { class: `pill ${(l.left ?? 0) >= l.qty ? 'grn' : 'amb'}` }, `${t2('left')} ${l.left ?? 0}`)))),
    ], { acts: [canGive && k.active ? h('button', { class: 'btn sm', onclick: () => giveKit(c, k) }, t2('give')) : null,
      canEdit ? h('button', { class: 'btn sm', onclick: () => kitForm(c, k) }, t2('edit')) : null].filter(Boolean) as Node[] })) : card(t2('kits'), h('div', { class: 'empty' }, t2('nothing'))));
}

async function kitForm(c: Ctx, k: Kit | null) {
  const [items, lics] = await Promise.all([
    Promise.all((['accessory', 'consumable'] as const).map((kind) => rpc<{ items: { id: string; name: string; kind: string; active: boolean }[] }>('inv_items', { p_kind: kind }).then((x) => x.items).catch(() => []))),
    rpc<{ id: string; name: string; active: boolean }[]>('inv_licenses').catch(() => []),
  ]);
  const choices: Record<Line['kind'], { id: string; name: string }[]> = {
    model: c.meta.models.filter((m) => m.active).map((m) => ({ id: m.id, name: [m.name, m.model_no].filter(Boolean).join(' · ') })),
    accessory: items[0].filter((i) => i.active), consumable: items[1].filter((i) => i.active), license: lics.filter((l) => l.active),
  };
  let lines: Line[] = (k?.lines ?? []).map((l) => ({ kind: l.kind, ref_id: l.ref_id, qty: l.qty }));
  const name = h('input', { required: true, value: k?.name ?? '' }), nameTh = h('input', { value: k?.name_th ?? '' });
  const isDef = h('input', { type: 'checkbox', checked: Boolean(k?.is_default) });
  const active = h('input', { type: 'checkbox', checked: k?.active !== false });
  const linesBox = h('div');
  const drawLines = () => linesBox.replaceChildren(h('ul', { class: 'list' }, lines.map((l, ix) => {
    const kind = h('select', { onchange: () => { l.kind = kind.value as Line['kind']; l.ref_id = choices[l.kind][0]?.id ?? ''; drawLines(); } },
      (['model', 'accessory', 'consumable', 'license'] as const).map((x) => opt(x, t2s(x === 'model' ? 'model' : x), x === l.kind)));
    const ref = h('select', { onchange: () => { l.ref_id = ref.value; } }, choices[l.kind].map((x) => opt(x.id, x.name, x.id === l.ref_id)));
    if (!l.ref_id && choices[l.kind][0]) l.ref_id = choices[l.kind][0].id;
    const qty = h('input', { type: 'number', min: '1', max: '50', value: l.qty, style: 'width:70px', onchange: () => { l.qty = Number(qty.value) || 1; } });
    return h('li', null, kind, h('span', { class: 'grow' }, ref), qty, h('button', { type: 'button', class: 'btn sm', onclick: () => { lines.splice(ix, 1); drawLines(); } }, '✕'));
  })), h('button', { type: 'button', class: 'btn sm', onclick: () => { lines.push({ kind: 'model', ref_id: '', qty: 1 }); drawLines(); } }, '+ ' + t2('addLine')));
  drawLines();
  const { close } = sheet(k ? `${t2('edit')} · ${nm(k)}` : t2('newKit'), [
    h('div', { class: 'fg' }, field(t2('name'), name), field(t2('nameTh'), nameTh)),
    h('label', { class: 'row sm' }, isDef, t2('default')), h('p', { class: 'xs mut' }, t2('defaultHelp')),
    h('label', { class: 'row sm' }, active, t2('active')),
    h('div', { class: 'dsec' }, t2('lines')), linesBox,
  ], [k ? h('button', { type: 'button', class: 'btn', onclick: async () => { await rpc('inv_kit_delete', { p_id: k.id }); close(); c.rerender(); } }, t2('remove')) : null,
    h('button', { type: 'submit', class: 'btn p' }, t2('save'))] as Node[], async () => {
    try {
      await rpc('inv_kit_save', { p: { id: k?.id ?? '', name: name.value, name_th: nameTh.value, is_default: isDef.checked, active: active.checked,
        lines: lines.filter((l) => l.ref_id).map((l) => ({ kind: l.kind, ref_id: l.ref_id, qty: l.qty })) } });
    } catch { return; }
    close(); toast(t2('saved')); c.rerender();
  });
}

function giveKit(c: Ctx, k: Kit, personId?: string) {
  const who = personSelect(c, personId ?? null, true);
  const { close } = sheet(`${t2('give')} · ${nm(k)}`, [field(t2('person'), who),
    h('ul', { class: 'list' }, k.lines.map((l) => h('li', null, h('span', { class: 'grow' }, l.name ?? '?'), `× ${l.qty}`)))],
  [h('button', { type: 'submit', class: 'btn p' }, t2('give'))], async () => {
    let r: { given: unknown[]; short: { name: string; missing: number }[] };
    try { r = await rpc('inv_kit_give', { p_kit: k.id, p_person: who.value }); } catch { return; }
    close();
    toast(r.short.length ? `${t2('kitGiven')} ${t2('short')} ${r.short.map((s) => `${s.name} × ${s.missing}`).join(', ')}` : t2('kitGiven'), r.short.length ? 'err' : 'ok');
    await c.refresh();
  });
}
