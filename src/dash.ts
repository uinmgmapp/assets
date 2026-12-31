// Dashboard: counts of each kind, assets by status and model, and what needs attention soon.
import { h, fmtDate, mount } from './shared/ui';
import { lang } from './shared/i18n';
import { card } from './shared/shell';
import { t2, t2s } from './text2';
import { type Ctx, rpc, kpi, pillColor } from './ctx';

type D = { counts: Record<string, number>; by_status: { name: string; name_th: string | null; key: string | null; color: string; n: number }[];
  by_model: { name: string | null; n: number }[]; warranty: { id: string; code: string; name: string; end: string }[];
  licenses: { id: string; name: string; expires_on: string | null; renew_on: string | null }[]; low: { id: string; kind: string; name: string; left: number; min: number }[];
  maint_open: number; maint_late: number; kit_queue: number };

export function dashView(c: Ctx, go: (tab: string) => void, extra: Node | null, statusText: (s: string) => string) {
  const box = h('div', { class: 'empty' }, h('span', { class: 'spin sm' }));
  void (async () => {
    const d = await rpc<D>('inv_dashboard').catch(() => null);
    box.className = '';
    if (!d) { mount(box, extra ?? ''); return; }
    const bars = (rows: { label: string; n: number; cls?: string }[]) => {
      const max = Math.max(1, ...rows.map((r) => r.n));
      return rows.length ? h('div', { class: 'bars' }, rows.map((r) => h('div', { class: 'barrow' }, h('span', { class: 'bl sm' }, r.label),
        h('span', { class: 'bt' }, h('span', { class: 'bf ' + (r.cls ?? ''), style: `width:${Math.round((r.n / max) * 100)}%` })), h('b', { class: 'sm' }, r.n)))) : h('div', { class: 'empty' }, t2('nothing'));
    };
    mount(box, 
      extra ?? '',
      h('div', { class: 'kpis' }, kpi(d.counts.assets, t2('register'), '', () => go('register')), kpi(d.counts.accessory, t2('accessories'), '', () => go('accessories')),
        kpi(d.counts.license, t2('licenses'), '', () => go('licenses')), kpi(d.counts.component, t2('components'), '', () => go('components')),
        kpi(d.counts.consumable, t2('consumables'), '', () => go('consumables'))),
      h('div', { class: 'dgrid' },
        card(t2('byStatus'), bars(d.by_status.map((s) => ({ label: s.key ? statusText(s.key) : (lang === 'th' && s.name_th ? s.name_th : s.name), n: s.n, cls: pillColor(s.color) })))),
        card(t2('byModel'), bars(d.by_model.map((m) => ({ label: m.name ?? t2('noModel'), n: m.n }))))),
      h('div', { class: 'dgrid' },
        card(t2('warrantyEnd'), d.warranty.length ? h('ul', { class: 'list' }, d.warranty.map((w) => h('li', { class: 'r', onclick: () => c.openAsset(w.id) },
          h('span', { class: 'ref' }, w.code), h('span', { class: 'grow' }, w.name), h('span', { class: 'pill amb' }, fmtDate(w.end, lang))))) : h('div', { class: 'empty' }, t2('nothing'))),
        card(t2('licEnd'), d.licenses.length ? h('ul', { class: 'list' }, d.licenses.map((l) => h('li', { class: 'r', onclick: () => go('licenses') }, h('span', { class: 'grow' }, l.name),
          l.expires_on ? h('span', { class: 'pill amb' }, `${t2('expires')} ${fmtDate(l.expires_on, lang)}`) : null,
          l.renew_on ? h('span', { class: 'pill' }, `${t2('renews')} ${fmtDate(l.renew_on, lang)}`) : null))) : h('div', { class: 'empty' }, t2('nothing'))),
        card(t2('lowStock'), d.low.length ? h('ul', { class: 'list' }, d.low.map((x) => h('li', { class: 'r', onclick: () => go(x.kind === 'accessory' ? 'accessories' : x.kind === 'component' ? 'components' : 'consumables') },
          h('span', { class: 'pill' }, t2s(x.kind)), h('span', { class: 'grow' }, x.name), h('span', { class: 'pill amb' }, `${t2('left')} ${x.left}`)))) : h('div', { class: 'empty' }, t2('nothing'))),
        card(t2('maintenance'), h('div', { class: 'kpis', style: 'padding:0 14px 12px' }, kpi(d.maint_open, t2('maintOpen'), d.maint_late ? 'amb' : '', () => go('maintenance')),
          d.maint_late ? kpi(d.maint_late, t2('maintLate'), 'amb', () => go('maintenance')) : null,
          d.kit_queue ? kpi(d.kit_queue, t2('kitQueue'), 'amb', () => go('kits')) : null))));
  })();
  return box;
}
