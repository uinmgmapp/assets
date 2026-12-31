// One asset, opened from the list: Details, Life cycle, Maintenance, Linked assets, Files, History.
import { sb, errText } from './shared/supabase';
import { h, toast, fmtDate, fmtDateTime, mount } from './shared/ui';
import { lang } from './shared/i18n';
import { sheet, field } from './shared/shell';
import { t2, t2s } from './text2';
import { type Ctx, rpc, opt, nm, money, segTabs, assetPicker, personSelect, pillColor } from './ctx';
import { maintForm, maintDone } from './maint';

type Detail = {
  asset: Record<string, any>; can_edit: boolean; can_checkout: boolean; can_maint: boolean; can_files: boolean;
  links: { id: string; code: string; name: string; name_th: string | null; note: string | null; status: string }[];
  children: { id: string; code: string; name: string }[];
  files: { id: string; path: string; name: string; size: number | null; by: string; by_me: boolean; at: string }[];
  events: { action: string; detail: Record<string, any>; by: string | null; at: string }[];
  handovers: { id: string; from: string | null; to: string; status: string; note: string | null; by: string; at: string }[];
  maintenance: { id: string; title: string; type: string | null; type_th: string | null; status: string; start_on: string; done_on: string | null; cost: number | null; currency: string | null; supplier: string | null }[];
  jobs: { ref: string; title: string; status: string; team: string; due_on: string | null; completed_at: string | null }[];
  attached: { kind: string; name: string; qty: number; at: string }[];
};

export const deployable = (a: { status: string; status_type?: string | null; assigned_to?: string | null; parent_id?: string | null }) =>
  a.status !== 'retired' && (a.status_type ? a.status_type === 'deployable' : a.status === 'active');
export const isOut = (a: { assigned_to?: string | null; parent_id?: string | null }) => Boolean(a.assigned_to || a.parent_id);

export function statusPillFor(a: { status: string; status_name?: string | null; status_name_th?: string | null; status_color?: string | null }, fallback: (s: string) => string) {
  if (a.status_name) return h('span', { class: 'pill ' + pillColor(a.status_color) }, lang === 'th' && a.status_name_th ? a.status_name_th : a.status_name);
  return h('span', { class: `pill ${a.status === 'active' ? 'grn' : a.status === 'retired' ? '' : 'amb'}` }, fallback(a.status));
}

export async function openAssetDetail(c: Ctx, id: string, fallback: (s: string) => string, tab = 'details') {
  let d: Detail;
  try { d = await rpc<Detail>('asset_detail', { p_id: id }); } catch { return; }
  const a = d.asset;
  let on = tab;
  const body = h('div');
  const reopen = (k = on) => { close(); void openAssetDetail(c, id, fallback, k); };
  const row = (l: string, v: unknown) => (v === null || v === undefined || v === '' ? null : h('div', { class: 'fl' }, h('label', null, l), h('div', null, String(v))));
  const evText = (e: Detail['events'][number]) => {
    const x = e.detail ?? {};
    const what = [x.asset, x.name, x.title, x.site, x.location, x.status, x.to, x.from, x.from_asset].filter(Boolean).join(' · ');
    return `${t2s('ev_' + e.action)}${what ? ': ' + what : ''}`;
  };
  const draw = () => {
    const tabs = segTabs([
      { key: 'details', label: t2('details') }, { key: 'life', label: t2('lifecycle') },
      { key: 'maint', label: `${t2('maintenance')}${d.maintenance.filter((m) => m.status === 'open').length ? ` (${d.maintenance.filter((m) => m.status === 'open').length})` : ''}` },
      { key: 'links', label: t2('linked') }, { key: 'files', label: t2('files') }, { key: 'hist', label: t2('history') },
    ], on, (k) => { on = k; draw(); });
    let part: unknown;
    if (on === 'details') {
      part = [
        ...(c.extras?.(a) ?? []),
        h('div', { class: 'row' }, statusPillFor(a as any, fallback), h('span', { class: 'pill' }, a.group_name), a.category_name ? h('span', { class: 'pill' }, a.category_name) : null,
          a.assigned_name ? h('span', { class: 'pill blu' }, `${t2('holder')}: ${a.assigned_name}`) : a.parent_code ? h('span', { class: 'pill blu' }, `${t2('sitsIn')} ${a.parent_code}`) : null),
        h('div', { class: 'dsec' }, t2('info')),
        h('div', { class: 'fg' }, row(t2('model'), [a.model_name, a.model_no].filter(Boolean).join(' · ')), row('Serial', a.serial_no),
          row(t2('site'), a.site_name), row(t2('location'), a.location), row(lang === 'th' ? 'หน่วยงาน' : 'Department', a.unit_name),
          row(lang === 'th' ? 'ผู้รับผิดชอบ' : 'Responsible', a.responsible_name), row(lang === 'th' ? 'ยี่ห้อ' : 'Make', a.make), row(lang === 'th' ? 'รุ่น (ข้อความ)' : 'Model (text)', a.model),
          row(lang === 'th' ? 'เลขทะเบียนบัญชี' : 'Accounting number', a.accounting_no), row(t2('notes'), a.notes)),
        h('div', { class: 'dsec' }, t2('orderInfo'), a.intake_id ? h('span', { class: 'pill blu', style: 'margin-left:8px' }, t2('fromProc')) : null),
        h('div', { class: 'fg' }, row(t2('supplier'), a.supplier_name), row(t2('orderNo'), a.order_no), row(t2('cost'), money(a.purchase_cost, a.currency)),
          row(t2('purchaseDate'), a.purchase_date ? fmtDate(a.purchase_date, lang) : null), row(t2('warrantyMonths'), a.warranty_months),
          row(t2('warrantyEnds'), a.warranty_end ? fmtDate(a.warranty_end, lang) : null)),
        d.attached.length ? [h('div', { class: 'dsec' }, t2('attached')), h('ul', { class: 'list' }, d.attached.map((x) =>
          h('li', null, h('span', { class: 'pill' }, t2s(x.kind)), h('span', { class: 'grow' }, x.name), x.qty > 1 ? `× ${x.qty}` : null)))] : null,
      ];
    } else if (on === 'life') {
      const pend = d.handovers.find((x) => x.status === 'pending');
      part = [
        pend ? h('div', { class: 'banner warn' }, `${t2('waitingAccept')}: ${pend.to}`) : null,
        d.handovers.length || d.events.some((e) => e.action.startsWith('checked')) ? h('ul', { class: 'list' }, [
          ...d.handovers.map((x) => ({ at: x.at, el: h('li', null, h('div', { class: 'grow' }, h('div', { class: 'sm' }, `${t2('handover')}: ${x.from ?? t2('inStock')} → ${x.to}`),
            h('div', { class: 'xs mut' }, [fmtDateTime(x.at, lang), x.by, x.note].filter(Boolean).join(' · '))), h('span', { class: 'pill' }, x.status)) })),
          ...d.events.filter((e) => e.action.startsWith('checked') || e.action === 'got_asset').map((e) => ({ at: e.at, el: h('li', null, h('div', { class: 'grow' },
            h('div', { class: 'sm' }, evText(e)), h('div', { class: 'xs mut' }, [fmtDateTime(e.at, lang), e.by].filter(Boolean).join(' · ')))) })),
        ].sort((p, q) => q.at.localeCompare(p.at)).map((x) => x.el)) : h('div', { class: 'empty' }, t2('nothing')),
      ];
    } else if (on === 'maint') {
      part = [
        d.can_maint ? h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn sm p', onclick: () => maintForm(c, null, { id: a.id, code: a.code, name: a.name }, () => reopen('maint')) }, '+ ' + t2('newMaint'))) : null,
        d.maintenance.length ? h('ul', { class: 'list' }, d.maintenance.map((m) => h('li', null, h('div', { class: 'grow' },
          h('div', { class: 'sm' }, m.title, ' ', h('span', { class: 'pill' }, lang === 'th' && m.type_th ? m.type_th : m.type ?? '')),
          h('div', { class: 'xs mut' }, [`${t2('startOn')} ${fmtDate(m.start_on, lang)}`, m.done_on ? `${t2('doneOn')} ${fmtDate(m.done_on, lang)}` : null, money(m.cost, m.currency), m.supplier].filter(Boolean).join(' · '))),
          m.status === 'open' && d.can_maint ? h('button', { type: 'button', class: 'btn sm', onclick: () => maintDone(m.id, () => reopen('maint')) }, t2('complete'))
            : h('span', { class: `pill ${m.status === 'done' ? 'grn' : 'amb'}` }, t2s(m.status))))) : h('div', { class: 'empty' }, t2('nothing')),
        d.jobs.length ? [h('div', { class: 'dsec' }, t2('jobs')), h('ul', { class: 'list' }, d.jobs.map((j) => h('li', null, h('span', { class: 'ref' }, j.ref),
          h('span', { class: 'grow sm' }, j.title), h('span', { class: 'pill' }, j.team.toUpperCase()), h('span', { class: 'pill' }, j.status))))] : null,
      ];
    } else if (on === 'links') {
      let pick: { id: string } | null = null;
      const note = h('input', { placeholder: t2('linkNote') });
      part = [
        d.children.length ? [h('div', { class: 'dsec' }, t2('inside')), h('ul', { class: 'list' }, d.children.map((x) =>
          h('li', { class: 'r', onclick: () => { close(); c.openAsset(x.id); } }, h('span', { class: 'ref' }, x.code), ' ', x.name)))] : null,
        a.parent_code ? h('div', { class: 'banner info' }, `${t2('sitsIn')} ${a.parent_code}`) : null,
        h('div', { class: 'dsec' }, t2('linked')),
        d.links.length ? h('ul', { class: 'list' }, d.links.map((x) => h('li', null,
          h('span', { class: 'grow r', onclick: () => { close(); c.openAsset(x.id); } }, h('span', { class: 'ref' }, x.code), ' ', nm(x), x.note ? h('span', { class: 'xs mut' }, ' · ' + x.note) : null),
          d.can_checkout ? h('button', { type: 'button', class: 'btn sm', onclick: async () => { await rpc('asset_link', { p_a: a.id, p_b: x.id, p_on: false }); reopen('links'); } }, t2('unlink')) : null)))
          : h('div', { class: 'mut sm' }, t2('nothing')),
        d.can_checkout ? h('div', { class: 'fg', style: 'margin-top:10px' }, field(t2('link'), assetPicker((x) => { pick = x; }, a.id)), field(t2('linkNote'), note),
          h('div', { class: 'full' }, h('button', { type: 'button', class: 'btn sm p', onclick: async () => {
            if (!pick) { toast(t2('pickAsset'), 'err'); return; }
            await rpc('asset_link', { p_a: a.id, p_b: pick.id, p_on: true, p_note: note.value || null }); reopen('links');
          } }, t2('link')))) : null,
      ];
    } else if (on === 'files') {
      const file = h('input', { type: 'file' }) as HTMLInputElement;
      file.addEventListener('change', async () => {
        const f = file.files?.[0]; if (!f) return;
        if (f.size > 10 * 1024 * 1024) { toast(t2('fileHelp'), 'err'); return; }
        const safe = f.name.replace(/[^A-Za-z0-9._-]+/g, '_').slice(-100) || 'file';
        const path = `${a.group_id}/${a.id}/${Date.now()}-${safe}`;
        const { error } = await sb.storage.from('asset-files').upload(path, f, { contentType: f.type || 'application/octet-stream' });
        if (error) { toast(errText(error), 'err'); return; }
        try { await rpc('asset_file_add', { p_asset: a.id, p_path: path, p_name: f.name, p_size: f.size }); } catch { void sb.storage.from('asset-files').remove([path]); return; }
        toast(t2('saved')); reopen('files');
      });
      part = [
        d.can_files ? h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn sm p', onclick: () => file.click() }, '+ ' + t2('addFile')), h('span', { class: 'xs mut' }, t2('fileHelp'))) : null,
        d.files.length ? h('ul', { class: 'list' }, d.files.map((f) => h('li', null,
          h('button', { type: 'button', class: 'btn ghost sm grow', style: 'text-align:left', onclick: async () => {
            const { data } = await sb.storage.from('asset-files').createSignedUrl(f.path, 120, { download: f.name });
            if (data?.signedUrl) window.open(data.signedUrl, '_blank', 'noopener');
          } }, f.name), h('span', { class: 'xs mut' }, [f.size ? `${Math.max(1, Math.round(f.size / 1024))} KB` : null, f.by, fmtDate(f.at, lang)].filter(Boolean).join(' · ')),
          d.can_edit || f.by_me ? h('button', { type: 'button', class: 'btn sm', onclick: async () => {
            const r = await rpc<{ path: string }>('asset_file_delete', { p_id: f.id }); void sb.storage.from('asset-files').remove([r.path]); reopen('files');
          } }, t2('remove')) : null))) : h('div', { class: 'empty' }, t2('nothing')),
      ];
    } else {
      part = d.events.length ? h('ul', { class: 'list' }, d.events.map((e) => h('li', null, h('div', { class: 'grow' }, h('div', { class: 'sm' }, evText(e)),
        h('div', { class: 'xs mut' }, [fmtDateTime(e.at, lang), e.by].filter(Boolean).join(' · ')))))) : h('div', { class: 'empty' }, t2('nothing'));
    }
    mount(body, tabs, part as never);
  };
  draw();
  const pend = d.handovers.some((x) => x.status === 'pending');
  const { close } = sheet(`${a.code} · ${nm(a as any)}`, [body], [
    d.can_checkout && !isOut(a) && !pend && deployable(a as any) ? h('button', { type: 'button', class: 'btn', onclick: () => { close(); checkoutForm(c, a as any, () => c.refresh()); } }, t2('checkout')) : null,
    d.can_checkout && (isOut(a) || pend) ? h('button', { type: 'button', class: 'btn', onclick: async () => { await rpc('asset_return', { p_asset: a.id, p_note: null }); toast(t2('saved')); close(); await c.refresh(); } }, t2('checkin')) : null,
    d.can_edit ? h('button', { type: 'button', class: 'btn p', onclick: () => { close(); c.editAsset(a.id); } }, t2('edit')) : null,
  ] as Node[]);
}

/** Check out to a person (they accept), a place, or into another asset. */
export function checkoutForm(c: Ctx, a: { id: string; code: string; name: string; status: string; status_type?: string | null }, done: () => void) {
  let kind = 'person';
  let parent: { id: string } | null = null;
  const who = personSelect(c, null, true);
  const site = h('select', null, opt('', t2('none'), true), c.sites.map((s) => opt(s.id, `${s.code} · ${s.name}`)));
  const loc = h('input', {});
  const note = h('input', {});
  const box = h('div');
  const draw = () => box.replaceChildren(
    segTabs([{ key: 'person', label: t2('toPerson') }, { key: 'place', label: t2('toPlace') }, { key: 'asset', label: t2('toAsset') }], kind, (k) => { kind = k; draw(); }),
    kind === 'person' ? h('div', null, field(t2('person'), who), h('p', { class: 'xs mut' }, t2('checkoutHelp')))
      : kind === 'place' ? h('div', { class: 'fg' }, field(t2('site'), site), field(t2('location'), loc))
      : field(t2('pickAsset'), assetPicker((x) => { parent = x; }, a.id)),
    field(t2('notes'), note));
  draw();
  const { close } = sheet(`${t2('checkout')} · ${a.code}`, [box], [h('button', { type: 'submit', class: 'btn p' }, t2('checkout'))], async () => {
    try {
      if (kind === 'person') {
        if (!who.value) { toast(t2('person'), 'err'); return; }
        await rpc('handover_start', { p_id: crypto.randomUUID(), p_asset: a.id, p_to: who.value, p_note: note.value || null });
      } else if (kind === 'place') {
        await rpc('asset_place', { p_asset: a.id, p_kind: 'place', p_site: site.value || null, p_location: loc.value || null, p_parent: null, p_note: note.value || null });
      } else {
        if (!parent) { toast(t2('pickAsset'), 'err'); return; }
        await rpc('asset_place', { p_asset: a.id, p_kind: 'asset', p_site: null, p_location: null, p_parent: (parent as { id: string }).id, p_note: note.value || null });
      }
    } catch { return; }
    close(); toast(t2('saved')); done();
  });
}
