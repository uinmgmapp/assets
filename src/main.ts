import './shared/fonts';
import './shared/styles.css';
import './app.css';
import QRCode from 'qrcode';
import { sb, whoami, errText, type Whoami, can, owners } from './shared/supabase';
import { requireSession, ensureMfa, signOut, notice } from './shared/auth';
import { h, mount, toast, fmtDate, fmtDateTime } from './shared/ui';
import { t, lang } from './shared/i18n';
import { shell, card, field, sheet } from './shared/shell';
import { navGroups } from './shared/nav';
import { icon } from './shared/icons';
import { tx, type TKey } from './text';
import { scanQr } from './shared/qrscan';
import { tagSvg, svgEl, tagDesign, shrinkLogo, TAG_DEF, setTagOrg, type TagDesign } from './tags';
import { t2, t2s } from './text2';
import { type Ctx, type Meta, segTabs } from './ctx';
import { openAssetDetail, checkoutForm, deployable, isOut, statusPillFor } from './detail';
import { dashView } from './dash';
import { itemsView } from './items';
import { licensesView } from './licenses';
import { maintView } from './maint';
import { kitsView } from './kits';
import { peopleView } from './people';
import { refdataView, openRefSub } from './refdata';

// ---------- types ----------
type GField = { key: string; label: string; label_th?: string; kind: 'text' | 'number' | 'date' | 'choice' | 'person'; options?: string[] };
type TypeInfo = { name: string; code: string; cls: string; pattern?: string; start_at?: number };
type Group = { id: string; code: string; name: string; name_th: string | null; fields: GField[]; types: string[]; active: boolean; my_role: 'manager' | 'staff' | null;
  type_info: TypeInfo[]; number_format: string; yearly_reset: boolean };
type Settings = { classes: string[]; handover: { on?: boolean; days?: number; policy_url?: string; statement?: string; statement_th?: string };
  label: TagDesign };
type Asset = {
  id: string; code: string; name: string; name_th: string | null; site_id: string | null; site_name: string | null; location: string | null;
  make: string | null; model: string | null; serial_no: string | null; installed_on: string | null; criticality: string; status: string; photo_path?: string | null;
  notes: string | null; updated_at: string; group_id: string; group_code: string; group_name: string; asset_type: string | null;
  unit_id: string | null; unit_name: string | null; responsible_id: string | null; responsible_name: string | null;
  assigned_to: string | null; assigned_name: string | null; details: Record<string, unknown>; holds_pd: boolean; accounting_no: string | null;
  model_id?: string | null; model_name?: string | null; model_no?: string | null; status_id?: string | null; status_name?: string | null; status_name_th?: string | null;
  status_type?: string | null; status_color?: string | null; supplier_id?: string | null; order_no?: string | null; purchase_cost?: number | null; currency?: string | null;
  purchase_date?: string | null; warranty_months?: number | null; parent_id?: string | null; parent_code?: string | null; intake_id?: string | null;
};
type Handover = { id: string; asset_id: string; asset_code: string; asset_name: string; from_id: string | null; from_name: string | null;
  to_id: string; to_name: string; note: string | null; by_name: string; created_at: string; status: string; response: string | null;
  statement: string | null; due_on: string | null };
type Count = { id: string; ref: string; group_id: string; group_name: string; site_id: string | null; site_name: string | null; title: string;
  status: string; expected: number; found: number; checked: number; started_by_name: string; started_at: string; closed_at: string | null };
type Line = { count_id: string; asset_id: string; asset_code: string; asset_name: string; found: boolean; condition: string | null; by_name: string; at: string; unexpected?: boolean; note?: string | null; wrong_location?: boolean };
type Person = { id: string; full_name: string; email: string; unit_name: string | null };
type Member = { group_id: string; employee_id: string; full_name: string; email: string; role: string };
type Ref = { id: string; code: string; name: string };

const TABS = ['dashboard', 'register', 'maintenance', 'accessories', 'licenses', 'components', 'consumables', 'kits', 'people', 'handovers', 'counts',
  'refdata', 'settings', 'team', 'mine'] as const;
const SIDE: readonly string[] = ['mine']; // opened from the left menu, not the tab bar
const NEW_TABS: readonly string[] = ['dashboard', 'register', 'maintenance', 'accessories', 'licenses', 'components', 'consumables', 'kits', 'people', 'refdata'];
const TAB_ICON: Record<string, string> = { maintenance: 'wrench', accessories: 'gift', licenses: 'idcard', components: 'gear', consumables: 'bag', kits: 'briefcase', refdata: 'list' };
const tabLabel = (k: string) => (k === 'team' ? tx('team') : NEW_TABS.includes(k) ? t2s(k) : tx(k as TKey));
type Tab = typeof TABS[number];

const root = document.getElementById('app')!;
let me: Whoami;
let groups: Group[] = [];
let gid = localStorage.getItem('assets-group') ?? '';
/** The page in the address: Self/Team in the menu opens the overview, shown as #team (old #dashboard links still work). */
const hashKey = () => { const k = location.hash.slice(1); return k === 'team' ? 'dashboard' : k; };
let tab: Tab = (TABS as readonly string[]).includes(hashKey()) ? hashKey() as Tab : 'dashboard';
let assets: Asset[] = [], handovers: Handover[] = [], counts: Count[] = [], mine: Asset[] = [], toMe: Handover[] = [];
let sites: Ref[] = [], units: Ref[] = [], people: Person[] = [], members: Member[] = [];
let filt = { q: '', site: '', type: '', status: 'live' };
let cfg: Settings = { classes: [], handover: {}, label: {} };
let meta: Meta = { owners: { sites: 'assets', units: 'assets', people: 'admin', suppliers: 'assets', purchase: 'assets', stock: 'assets', pm: 'assets' }, refs: [], models: [], suppliers: [],
  settings: { currency: 'THB', alerts: { warranty_days: 30, license_days: 30, renew_days: 30 }, kit_auto: false } };

const grp = () => groups.find((g) => g.id === gid);
const isManager = () => grp()?.my_role === 'manager';
const isAdmin = () => Boolean(me.access.admin);
// Admin > Users Management > Roles & rights (Admin has every right)
const may = (r: string) => isAdmin() || can(me, 'assets', r);
// asset counts are a Standard feature: the Free plan leaves them out
const countsOn = () => !me.plan_off?.includes('assets.counts');
const gname = (g: Group) => (lang === 'th' && g.name_th ? g.name_th : g.name);
const aname = (a: { name: string; name_th?: string | null }) => (lang === 'th' && a.name_th ? a.name_th : a.name);
const flabel = (f: GField) => (lang === 'th' && f.label_th ? f.label_th : f.label);
const opt = (v: string, label: string, sel = false) => h('option', { value: v, selected: sel || undefined }, label);
const qrUrl = (code: string) => `${location.origin}/field/#asset=${encodeURIComponent(code)}`;
const codeFrom = (raw: string) => { const m = raw.match(/[#&?]asset=([^&]+)/); return decodeURIComponent(m ? m[1] : raw).trim().toUpperCase(); };
const toEgrc = (a: Asset) => a.criticality === 'critical' || a.holds_pd;
const statusPill = (s: string) => h('span', { class: `pill ${s === 'active' ? 'grn' : s === 'retired' ? '' : 'amb'}` }, tx(s as TKey) ?? s);
const hoPill = (s: string) => h('span', { class: `pill ${s === 'pending' ? 'amb' : s === 'accepted' ? 'grn' : ''}` }, tx((s === 'pending' ? 'waiting' : s) as TKey));

async function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb.rpc(fn, args);
  if (error) { toast(errText(error), 'err'); throw error; }
  return data as T;
}

// ---------- loading ----------
async function start() {
  await requireSession(root);
  try { me = await whoami(); } catch (e) { notice(root, tx('title'), errText(e)); return; }
  if (!me.employee) { notice(root, tx('title'), t('notLinked'), h('button', { class: 'go', onclick: signOut }, t('signOut'))); return; }
  await Promise.all([loadAll(), sb.rpc('org_profile').then(({ data }) => setTagOrg((data as { name?: string } | null)?.name))]);
  if (!groups.some((g) => g.my_role)) tab = may('groups.edit') ? 'register' : 'mine';
  // Search opens an asset with #open=<id>
  const oid = /^#open=([0-9a-f-]{36})$/.exec(location.hash)?.[1];
  let oa: Asset | undefined;
  if (oid) {
    const { data } = await sb.from('assets').select('*').eq('id', oid).maybeSingle();
    const a = data as Asset | null;
    if (a && groups.some((g) => g.id === a.group_id)) { if (gid !== a.group_id) { gid = a.group_id as string; await loadGroup(); } tab = 'register'; oa = assets.find((x) => x.id === a.id) ?? a; }
    else if (a) { tab = 'mine'; oa = a; }
    history.replaceState(null, '', '#' + tab);
  }
  render();
  if (oa) ctx().openAsset(oa.id);
}

async function loadAll() {
  const myId = me.employee!.id;
  const [g, s, u, m, tm, st] = await Promise.all([
    sb.from('asset_groups').select('*').order('code'),
    sb.from('sites').select('id, code, name').order('code'),
    sb.from('units').select('id, code, name').order('name'),
    sb.from('assets').select('*').eq('assigned_to', myId).order('code'),
    sb.from('asset_handovers').select('*').eq('to_id', myId).eq('status', 'pending').order('created_at', { ascending: false }),
    sb.rpc('assets_settings'),
  ]);
  if (st.data) cfg = st.data as Settings;
  await loadMeta();
  groups = ((g.data ?? []) as Group[]).filter((x) => x.my_role);
  sites = (s.data ?? []) as Ref[]; units = (u.data ?? []) as Ref[];
  mine = (m.data ?? []) as Asset[]; toMe = (tm.data ?? []) as Handover[];
  if (!grp()) gid = groups[0]?.id ?? '';
  if (gid) await loadGroup();
  if (groups.some((x) => x.my_role) && !people.length) {
    const { data } = await sb.rpc('asset_people');
    people = (data ?? []) as Person[];
  }
}

async function loadMeta() {
  const { data } = await sb.rpc('inv_meta');
  if (data) meta = data as Meta;
}

/** What the revised screens (dashboard, items, licenses, maintenance, kits, people, reference data) need from here. */
function ctx(): Ctx {
  return {
    me, groups, people, sites, units, meta, may,
    refresh, reloadMeta: loadMeta, rerender: render,
    parts: { inventories: inventoriesPart, assetTag: assetTagPart },
    extras: (a: Asset) => {
      const mgr = groups.find((x) => x.id === a.group_id)?.my_role === 'manager';
      const pic = photoBlock(a.photo_path ?? null, aname(a), mgr && a.status !== 'retired' ? {
        change: async (f) => { await savePhoto(a, f); },
        remove: async () => { await rpc('asset_set_photo', { p_asset: a.id, p_path: null }); void sb.storage.from('asset-photos').remove([a.photo_path!]); },
      } : null, async () => { toast(tx('saved')); await refresh(); });
      return [pic, h('div', { class: 'row', style: 'margin:6px 0' }, tagPair(a), h('button', { type: 'button', class: 'btn sm', onclick: () => printLabels([a]) }, tx('print')))];
    },
    openAsset: (id: string) => void openAssetDetail(ctx(), id, (s) => tx(s as TKey) ?? s),
    editAsset: (id?: string) => { const a = id ? assets.find((x) => x.id === id) : undefined; if (id && !a) { void (async () => {
      const { data } = await sb.from('assets').select('*').eq('id', id).maybeSingle(); if (data) editAsset(data as Asset); })(); } else editAsset(a); },
  };
}

async function loadGroup() {
  localStorage.setItem('assets-group', gid);
  const [a, c, mb] = await Promise.all([
    sb.from('assets').select('*').eq('group_id', gid).order('code').limit(10000),
    sb.from('asset_counts').select('*').eq('group_id', gid).order('started_at', { ascending: false }).limit(100),
    sb.from('asset_group_members').select('*').eq('group_id', gid).order('full_name'),
  ]);
  assets = (a.data ?? []) as Asset[];
  counts = (c.data ?? []) as Count[];
  members = (mb.data ?? []) as Member[];
  // handovers for this group's assets (the view has no group column, so keep the ones for assets in this group)
  const ids = new Set(assets.map((x) => x.id));
  const { data } = await sb.from('asset_handovers').select('*').order('created_at', { ascending: false }).limit(500);
  handovers = ((data ?? []) as Handover[]).filter((x) => ids.has(x.asset_id));
}

// ---------- layout ----------
function render() {
  const g = grp();
  // Inventory is there once Assets is on, for people who may set up groups, even before the first group exists (user 12-31)
  const anyGroup = groups.length > 0, anyMgr = groups.some((x) => x.my_role === 'manager');
  const tabs = TABS.filter((k) => (k === 'team' ? false : k === 'mine' ? true : k === 'settings' ? isManager() || may('settings') || may('groups.edit')
    : k === 'register' ? Boolean(g) || may('groups.edit') : k === 'counts' ? Boolean(g) && countsOn() : k === 'handovers' ? Boolean(g)
    : k === 'people' ? may('people.view') || may('inventory.view') || anyMgr
    : k === 'kits' ? anyGroup || may('kits.edit') : k === 'refdata' ? anyGroup || may('refdata.edit') || may('groups.edit') : anyGroup));
  const goTab = (k: Tab) => { tab = k; history.replaceState(null, '', '#' + k); render(); };
  if (!tabs.includes(tab)) tab = tabs[0];
  const acts: Node[] = [];
  if (tab === 'register' && isManager()) acts.push(h('button', { class: 'btn p', onclick: () => editAsset() }, '+ ' + tx('add')));
  const groupTab = tab === 'register' || tab === 'handovers' || tab === 'counts' || tab === 'settings';

  if (tab === 'counts' && isManager()) acts.push(h('button', { class: 'btn p', onclick: () => newCount() }, '+ ' + tx('newCount')));
    const view = shell({
    // the menu starts with this app's own Dashboard; assets handed to you open from its banner (user 01-01: no separate Dashboard / My work entries)
    root, active: 'assets',
    brand: tx('title'), groups: navGroups(me, '../'),
    title: tabLabel(tab), crumb: tx('title') + (g && groupTab ? ' · ' + gname(g) : ''),
    user: me.employee?.email ?? '', acts, onLang: render, tab,
    tabs: tabs.filter((k) => !SIDE.includes(k)).map((k) => ({ key: k, label: tabLabel(k), icon: TAB_ICON[k], onclick: () => goTab(k) })),
  });
  const sw = groups.length > 1 && groupTab
    ? h('div', { class: 'gsw' }, h('span', { class: 'xs mut' }, t2('inventory') + ':'), groups.map((x) => h('button', { class: `btn sm ${x.id === gid ? 'p' : ''}`, onclick: async () => { gid = x.id; await loadGroup(); render(); } }, gname(x))))
    : null;
  const c = ctx();
  const go = (k: string) => goTab(k as Tab);
  mount(view, sw, tab === 'dashboard' ? dashView(c, go, toMe.length ? h('div', { class: 'banner warn row' }, h('span', { class: 'grow' }, `${tx('toYou')} (${toMe.length})`),
      h('button', { class: 'btn sm', onclick: () => goTab('mine') }, tx('mine'))) : null, (s) => tx(s as TKey) ?? s)
    : tab === 'maintenance' ? maintView(c) : tab === 'accessories' ? itemsView(c, 'accessory') : tab === 'components' ? itemsView(c, 'component')
    : tab === 'consumables' ? itemsView(c, 'consumable') : tab === 'licenses' ? licensesView(c) : tab === 'kits' ? kitsView(c) : tab === 'people' ? peopleView(c)
    : tab === 'refdata' ? refdataView(c)
    : tab === 'register' ? registerView() : tab === 'handovers' ? handoversView() : tab === 'counts' ? countsView()
    : tab === 'mine' ? mineView() : tab === 'settings' ? settingsView() : teamView());
}

// ---------- dashboard: every group you are in ----------
function dashboardView() {
  const box = h('div', { class: 'empty' }, h('span', { class: 'spin sm', role: 'status', 'aria-label': '…' }));
  fillDashboard(box);
  return box;
}

async function fillDashboard(box: HTMLElement) {
  const ids = groups.map((g) => g.id);
  const [a, c] = await Promise.all([
    sb.from('assets').select('id, group_id, status, assigned_to, criticality, holds_pd').in('group_id', ids).limit(20000),
    sb.from('asset_counts').select('id, group_id, status').in('group_id', ids).eq('status', 'open'),
  ]);
  const all = (a.data ?? []) as Pick<Asset, 'id' | 'group_id' | 'status' | 'assigned_to' | 'criticality' | 'holds_pd'>[];
  const { data: ho } = await sb.from('asset_handovers').select('asset_id').eq('status', 'pending').limit(5000);
  const waiting = new Set(((ho ?? []) as { asset_id: string }[]).map((x) => x.asset_id));
  const k = (v: number, l: string, tone = '') => h('div', { class: `kpi ${tone}` }, h('div', { class: 'v' }, v), h('div', { class: 'l' }, l));
  box.className = '';
  mount(box,
    toMe.length ? h('div', { class: 'banner warn row' }, h('span', { class: 'grow' }, `${tx('toYou')} (${toMe.length})`),
      h('button', { class: 'btn sm', onclick: () => { tab = 'mine'; history.replaceState(null, '', '#mine'); render(); } }, tx('mine'))) : null,
    groups.length ? groups.map((g) => {
      const ga = all.filter((x) => x.group_id === g.id), live = ga.filter((x) => x.status !== 'retired');
      const cnt = ((c.data ?? []) as { group_id: string }[]).filter((x) => x.group_id === g.id).length;
      const hw = ga.filter((x) => waiting.has(x.id)).length, key = live.filter((x) => x.criticality === 'critical' || x.holds_pd).length;
      return card(gname(g), h('div', { class: 'kpis' },
        k(live.length, tx('total')), k(live.filter((x) => x.assigned_to).length, tx('heldOut'), 'grn'),
        k(live.filter((x) => !x.assigned_to).length, tx('inStock')), k(live.filter((x) => x.status === 'out_of_service').length, tx('out_of_service'), 'amb'),
        k(hw, tx('pendingN'), hw ? 'amb' : ''), k(cnt, tx('openCounts'), cnt ? 'amb' : ''), k(key, tx('inEgrc'))),
        { acts: [h('button', { class: 'btn sm', onclick: async () => { gid = g.id; tab = 'register'; history.replaceState(null, '', '#register'); await loadGroup(); render(); } }, tx('register'))] });
    }) : h('div', { class: 'banner info' }, may('groups.edit') ? tx('noGroups') : tx('noAccess')),
    card(tx('yourAssets'), h('div', { class: 'kpis' }, k(mine.length, tx('yourAssets')), k(toMe.length, tx('toYou'), toMe.length ? 'amb' : ''))));
}

// ---------- register ----------
function registerView() {
  const g0 = grp();
  if (!g0) return card(tx('register'), h('div', { class: 'empty' }, h('p', null, may('groups.edit') ? tx('noGroups') : tx('noGroupsAsk')),
    may('groups.edit') ? h('button', { class: 'btn p', onclick: () => { openRefSub('inventories'); tab = 'refdata'; history.replaceState(null, '', '#refdata'); render(); editGroup(); } }, '+ ' + t2('newInv')) : null));
  const g = g0;
  const q = filt.q.toLowerCase();
  const list = assets.filter((a) =>
    (!q || [a.code, a.name, a.name_th, a.serial_no, a.accounting_no, a.assigned_name, a.model].some((v) => v && v.toLowerCase().includes(q)))
    && (!filt.site || a.site_id === filt.site) && (!filt.type || a.asset_type === filt.type)
    && (filt.status === '' || (filt.status === 'live' ? a.status !== 'retired' : a.status === filt.status)));
  const soon = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10), today = new Date().toISOString().slice(0, 10);
  const warranty = assets.filter((a) => { const w = a.details?.warranty_end as string | undefined; return a.status !== 'retired' && w && w >= today && w <= soon; }).length;
  const kpi = (v: number, l: string, cls = '') => h('div', { class: 'kpi ' + cls }, h('div', { class: 'v' }, v), h('div', { class: 'l' }, l));
  const search = h('input', { type: 'search', placeholder: tx('search'), value: filt.q });
  search.addEventListener('input', () => { filt.q = search.value; const pos = search.selectionStart; render(); const s2 = document.querySelector<HTMLInputElement>('.filters input'); s2?.focus(); s2?.setSelectionRange(pos, pos); });
  const sel = (key: 'site' | 'type' | 'status', first: string, items: [string, string][]) => {
    const s = h('select', { onchange: () => { filt[key] = s.value; render(); } }, opt('', first, filt[key] === ''), items.map(([v, l]) => opt(v, l, filt[key] === v)));
    return s;
  };
  return [
    isManager() ? null : h('div', { class: 'banner info' }, tx('readOnly')),
    h('div', { class: 'kpis' },
      kpi(assets.filter((a) => a.status !== 'retired').length, tx('total')),
      kpi(assets.filter((a) => a.assigned_to && a.status !== 'retired').length, tx('heldOut')),
      kpi(handovers.filter((x) => x.status === 'pending').length, tx('pendingN'), handovers.some((x) => x.status === 'pending') ? 'amb' : ''),
      warranty ? kpi(warranty, tx('warrantySoon'), 'amb') : null),
    h('div', { class: 'filters' }, search,
      sel('site', tx('allSites'), sites.filter((s) => assets.some((a) => a.site_id === s.id)).map((s) => [s.id, `${s.code} · ${s.name}`])),
      sel('type', tx('allTypes'), [...new Set(assets.map((a) => a.asset_type).filter(Boolean) as string[])].sort().map((x) => [x, x])),
      sel('status', tx('allStatus'), [['live', `${tx('active')} + ${tx('out_of_service')}`], ['active', tx('active')], ['out_of_service', tx('out_of_service')], ['retired', tx('retired')]])),
    card(`${gname(g)} (${list.length})`, list.length ? h('div', { class: 'tw' }, h('table', { class: 't' },
      h('thead', null, h('tr', null, [tx('name'), tx('assetTag'), t2('model'), tx('status'), tx('holder'), ''].map((x) => h('th', null, x)))),
      h('tbody', null, list.map((a) => {
        const canOut = g.my_role === 'manager' || (g.my_role === 'staff' && may('checkout'));
        const waiting = handovers.some((x) => x.asset_id === a.id && x.status === 'pending');
        return h('tr', { class: 'r', onclick: (e: Event) => { if ((e.target as HTMLElement).closest('button')) return; ctx().openAsset(a.id); } },
          h('td', null, h('div', null, aname(a)), h('div', { class: 'mut xs' }, [a.serial_no, a.site_name, a.location].filter(Boolean).join(' · '))),
          h('td', null, h('span', { class: 'ref' }, a.code)),
          h('td', { class: 'sm' }, [a.model_name, a.model_no].filter(Boolean).join(' · ') || [a.make, a.model].filter(Boolean).join(' ')),
          h('td', null, statusPillFor(a, (x) => tx(x as TKey) ?? x), toEgrc(a) ? [' ', h('span', { class: 'pill blu' }, tx('inEgrc'))] : null),
          h('td', { class: 'sm' }, a.assigned_name ?? (a.parent_code ? `${t2('sitsIn')} ${a.parent_code}` : waiting ? h('span', { class: 'pill amb' }, tx('waiting')) : h('span', { class: 'mut' }, tx('inStock')))),
          h('td', null, !canOut ? null : isOut(a) || waiting
            ? h('button', { class: 'btn sm', onclick: async () => { await rpc('asset_return', { p_asset: a.id, p_note: null }); toast(tx('saved')); await refresh(); } }, t2('checkin'))
            : deployable(a) ? h('button', { class: 'btn sm p', onclick: () => checkoutForm(ctx(), a, () => void refresh()) }, t2('checkout')) : null));
      })))) : h('div', { class: 'empty' }, tx('nothing')), {
      flush: true, acts: list.length ? [h('button', { class: 'btn sm', onclick: () => printLabels(list) }, `${tx('printAll')} (${list.length})`)] : [],
    }),
  ];
}

/** One sticker, drawn as an element. */
function tagFig(no: string, asset: boolean, a?: Asset, d: TagDesign = cfg.label) {
  return h('figure', { class: 'tagfig' }, svgEl(tagSvg(no, asset, d, a?.group_code ?? '')), h('figcaption', { class: 'xs mut' }, asset ? tx('assetTag') : tx('accTag')));
}

/** Both stickers of an asset: the asset tag, then the accounting tag when it has an accounting number. */
function tagPair(a: Asset) {
  return h('div', { class: 'tagpair' }, tagFig(a.code, true, a),
    a.accounting_no ? tagFig(a.accounting_no, false, a) : h('div', { class: 'tagnone sm mut' }, tx('noAccNo')));
}

async function printLabels(list: Asset[]) {
  const box = h('div', { class: 'labels print-only' }, list.flatMap((a) => [
    h('div', { class: 'tagprint' }, svgEl(tagSvg(a.code, true, cfg.label, a.group_code))),
    a.accounting_no ? h('div', { class: 'tagprint' }, svgEl(tagSvg(a.accounting_no, false, cfg.label, a.group_code))) : null,
  ]).filter(Boolean) as Node[]);
  document.body.appendChild(box);
  document.body.classList.add('printing-labels');
  window.addEventListener('afterprint', () => { box.remove(); document.body.classList.remove('printing-labels'); }, { once: true });
  window.print();
}

function showAsset(a: Asset) {
  const g = groups.find((x) => x.id === a.group_id);
  const row = (l: string, v: unknown) => (v === null || v === undefined || v === '' ? null : h('div', { class: 'fl' }, h('label', null, l), h('div', null, String(v))));
  const hist = handovers.filter((x) => x.asset_id === a.id);
  const pend = hist.find((x) => x.status === 'pending');
  const same = a.accounting_no ? assets.filter((x) => x.id !== a.id && x.accounting_no && x.accounting_no.toUpperCase() === a.accounting_no!.toUpperCase()) : [];
  const mgr = g?.my_role === 'manager';
  // picture at the top left, as on the HR employee profile; group managers change or remove it here at once
  const pic = photoBlock(a.photo_path ?? null, aname(a), mgr && a.status !== 'retired' ? {
    change: async (f) => { await savePhoto(a, f); },
    remove: async () => { await rpc('asset_set_photo', { p_asset: a.id, p_path: null }); void sb.storage.from('asset-photos').remove([a.photo_path!]); },
  } : null, async () => { close(); toast(tx('saved')); await refresh(); const fresh = assets.find((x) => x.id === a.id); if (fresh) showAsset(fresh); });
  const { close } = sheet(`${a.code} · ${aname(a)}`, [
    pic,
    h('div', { class: 'row' }, statusPill(a.status), h('span', { class: 'pill' }, a.group_name), a.asset_type ? h('span', { class: 'pill' }, a.asset_type) : null),
    pend ? h('div', { class: 'banner warn' }, `${tx('waiting')}: ${tx('handTo')} ${pend.to_name}`) : null,
    toEgrc(a) ? h('div', { class: 'banner info' }, tx('egrcSent')) : null,
    h('div', { class: 'fg' },
      row(tx('holder'), a.assigned_name ?? tx('inStock')), row(tx('responsible'), a.responsible_name),
      row(tx('site'), a.site_name), row(tx('location'), a.location), row(tx('unit'), a.unit_name),
      row(tx('make'), a.make), row(tx('model'), a.model), row(tx('serial'), a.serial_no), row(tx('accNo'), a.accounting_no),
      row(tx('installed'), a.installed_on ? fmtDate(a.installed_on, lang) : null), row(tx('criticality'), tx(a.criticality as TKey)), row(tx('holdsPd'), a.holds_pd ? tx('yes') : tx('no')),
      (g?.fields ?? []).map((f) => { const v = a.details?.[f.key]; return row(flabel(f), f.kind === 'date' && v ? fmtDate(String(v), lang)
        : f.kind === 'person' && v ? people.find((p) => p.id === v)?.full_name ?? '' : v); }),
      row(tx('notes'), a.notes)),
    h('div', { class: 'dsec' }, tx('history')),
    hist.length ? h('ul', { class: 'list' }, hist.map((x) => h('li', null, h('div', { class: 'grow' },
      h('div', { class: 'sm' }, `${x.from_name ?? tx('inStock')} → ${x.to_name}`),
      h('div', { class: 'xs mut' }, [fmtDateTime(x.created_at, lang), x.by_name, x.note].filter(Boolean).join(' · '))), hoPill(x.status)))) : h('div', { class: 'mut sm' }, tx('nothing')),
    h('div', { class: 'dsec' }, tx('tags')), tagPair(a),
    same.length ? h('div', { class: 'banner warn' }, `${tx('sameAcc')}: ${same.map((x) => x.code).join(', ')}`) : null,
  ] as Node[], [
    h('button', { type: 'button', class: 'btn', onclick: () => printLabels([a]) }, tx('print')),
    mgr && a.status !== 'retired' && !pend ? h('button', { type: 'button', class: 'btn', onclick: () => { close(); handOver(a); } }, tx('handOver')) : null,
    mgr && pend ? h('button', { type: 'button', class: 'btn', onclick: async () => { await rpc('handover_cancel', { p_id: pend.id }); close(); await refresh(); } }, tx('cancel') + ' · ' + tx('handOver')) : null,
    mgr && a.assigned_to ? h('button', { type: 'button', class: 'btn', onclick: async () => { await rpc('asset_return', { p_asset: a.id, p_note: null }); close(); toast(tx('saved')); await refresh(); } }, tx('returnStock')) : null,
    mgr ? h('button', { type: 'button', class: 'btn p', onclick: () => { close(); editAsset(a); } }, tx('edit')) : null,
  ] as Node[]);
}

function inputFor(f: GField, v: unknown): HTMLInputElement | HTMLSelectElement {
  const val = v === undefined || v === null ? '' : String(v);
  if (f.kind === 'choice') return h('select', null, opt('', '—', !val), (f.options ?? []).map((o) => opt(o, o, o === val)));
  if (f.kind === 'person') return h('select', null, opt('', '—', !val), people.map((p) => opt(p.id, p.full_name, p.id === val)));
  return h('input', { type: f.kind === 'number' ? 'number' : f.kind === 'date' ? 'date' : 'text', step: f.kind === 'number' ? 'any' : undefined, value: val });
}

function editAsset(a?: Asset) {
  const g = a ? groups.find((x) => x.id === a.group_id)! : grp()!;
  const pOpts = (sel?: string | null) => [opt('', tx('none'), !sel), ...people.map((p) => opt(p.id, p.full_name, p.id === sel))];
  const f = {
    code: h('input', { value: a?.code ?? '', required: Boolean(a), pattern: '[A-Za-z0-9._\\-]{2,40}', autocapitalize: 'characters' }),
    name: h('input', { value: a?.name ?? '', required: true }), name_th: h('input', { value: a?.name_th ?? '' }),
    asset_type: h('select', null, opt('', '—', !a?.asset_type), [...new Set([...g.types, ...(a?.asset_type ? [a.asset_type] : [])])].map((x) => opt(x, x, x === a?.asset_type))),
    site_id: h('select', null, opt('', tx('none'), !a?.site_id), sites.map((s) => opt(s.id, `${s.code} · ${s.name}`, s.id === a?.site_id))),
    location: h('input', { value: a?.location ?? '' }),
    unit_id: h('select', null, opt('', tx('none'), !a?.unit_id), units.map((u) => opt(u.id, u.name, u.id === a?.unit_id))),
    responsible_id: h('select', null, pOpts(a?.responsible_id)),
    make: h('input', { value: a?.make ?? '' }), model: h('input', { value: a?.model ?? '' }), serial_no: h('input', { value: a?.serial_no ?? '' }),
    accounting_no: h('input', { value: a?.accounting_no ?? '', maxlength: '40', autocapitalize: 'characters' }),
    installed_on: h('input', { type: 'date', value: a?.installed_on ?? '' }),
    criticality: h('select', null, ['low', 'medium', 'high', 'critical'].map((c) => opt(c, tx(c as TKey), c === (a?.criticality ?? 'medium')))),
    holds_pd: h('select', null, opt('false', tx('no'), !a?.holds_pd), opt('true', tx('yes'), Boolean(a?.holds_pd))),
    status: h('select', null, ['active', 'out_of_service', 'retired'].map((c) => opt(c, tx(c as TKey), c === (a?.status ?? 'active')))),
    notes: h('textarea', { rows: 2 }, a?.notes ?? ''),
    model_id: h('select', null, opt('', t2('none'), !a?.model_id), meta.models.filter((m) => m.active || m.id === a?.model_id).map((m) => opt(m.id, [m.name, m.model_no].filter(Boolean).join(' · '), m.id === a?.model_id))),
    status_id: h('select', null, opt('', '—', !a?.status_id), meta.refs.filter((r) => r.kind === 'status' && (r.active || r.id === a?.status_id))
      .map((r) => opt(r.id, `${lang === 'th' && r.name_th ? r.name_th : r.name} (${t2s('t_' + String(r.extra?.type))})`, r.id === a?.status_id))),
    supplier_id: h('select', null, opt('', t2('none'), !a?.supplier_id), meta.suppliers.map((x) => opt(x.id, x.code ? `${x.code} · ${x.name}` : x.name, x.id === a?.supplier_id))),
    order_no: h('input', { value: a?.order_no ?? '' }),
    purchase_cost: h('input', { type: 'number', step: '0.01', min: '0', value: a?.purchase_cost ?? '' }),
    currency: h('input', { maxlength: '3', value: a?.currency ?? meta.settings.currency }),
    purchase_date: h('input', { type: 'date', value: a?.purchase_date ?? '' }),
    warranty_months: h('input', { type: 'number', min: '0', max: '600', value: a?.warranty_months ?? '' }),
    intake_id: h('select', null, opt('', t2('noPurchase'), !a?.intake_id), a?.intake_id ? opt(a.intake_id, `${a.order_no ?? ''} (${t2('fromProc')})`, true) : null),
  };
  // a status label, when chosen, decides in use / out of service / retired
  if (!a && !f.status_id.value) { const ready = meta.refs.find((r) => r.kind === 'status' && r.active && r.extra?.type === 'deployable'); if (ready) f.status_id.value = ready.id; }
  const orderBits = [f.supplier_id, f.order_no, f.purchase_cost, f.currency, f.purchase_date];
  const lockOrder = () => { const on = Boolean(f.intake_id.value); for (const el of orderBits) el.disabled = on; };
  if (meta.owners.purchase === 'procurement') void sb.rpc('inv_intake_open').then(({ data }) => {
    for (const i of (data ?? []) as { id: string; order_ref: string; description: string; supplier: string | null; qty: number; registered: number }[])
      if (i.id !== a?.intake_id) f.intake_id.append(opt(i.id, `${i.order_ref} · ${i.description} (${i.registered}/${i.qty})${i.supplier ? ' · ' + i.supplier : ''}`));
  });
  f.intake_id.addEventListener('change', lockOrder); lockOrder();
  // the picture waits for Save here, so a new asset can have one too
  let newPhoto: File | null = null, dropPhoto = false;
  const pic = photoBlock(a?.photo_path ?? null, a ? aname(a) : '', {
    change: async (f) => { newPhoto = f; dropPhoto = false; },
    remove: async () => { newPhoto = null; dropPhoto = true; },
  }, null);
  const extra = g.fields.map((gf) => [gf, inputFor(gf, a?.details?.[gf.key])] as const);
  if (!a) {
    const suggest = async () => {
      const { data } = await sb.rpc('asset_next_code', { p_group: g.id, p_type: f.asset_type.value || null, p_unit: f.unit_id.value || null });
      if (data) f.code.placeholder = `${tx('autoNo')} ${data}`;
    };
    f.asset_type.addEventListener('change', suggest); f.unit_id.addEventListener('change', suggest); suggest();
  }
  const { close } = sheet(a ? `${tx('edit')} · ${a.code}` : `${tx('add')} · ${gname(g)}`, [
    pic,
    h('div', { class: 'fg' }, field(tx('code'), f.code), field(tx('type'), f.asset_type), field(tx('name'), f.name), field(tx('nameTh'), f.name_th),
      field(tx('site'), f.site_id), field(tx('location'), f.location), field(tx('unit'), f.unit_id), field(tx('responsible'), f.responsible_id),
      field(t2('model'), f.model_id), field(tx('serial'), f.serial_no), field(tx('accNo'), f.accounting_no, { help: tx('accHelp') }), field(tx('installed'), f.installed_on),
      field(tx('criticality'), f.criticality), field(tx('holdsPd'), f.holds_pd),
      meta.refs.some((r) => r.kind === 'status') ? field(tx('status'), f.status_id) : field(tx('status'), f.status),
      a?.make || a?.model ? field(tx('make'), f.make) : null, a?.make || a?.model ? field(`${tx('model')} (text)`, f.model) : null),
    h('div', { class: 'dsec' }, t2('orderInfo')),
    h('div', { class: 'fg' },
      meta.owners.purchase === 'procurement' ? field(t2('fromPurchase'), f.intake_id, { full: true, help: t2('fromPurchaseHelp') }) : null,
      field(t2('supplier'), f.supplier_id), field(t2('orderNo'), f.order_no), field(t2('cost'), f.purchase_cost), field(t2('currency'), f.currency),
      field(t2('purchaseDate'), f.purchase_date), field(t2('warrantyMonths'), f.warranty_months)),
    extra.length ? h('div', { class: 'dsec' }, tx('groupFields')) : null,
    extra.length ? h('div', { class: 'fg' }, extra.map(([gf, el]) => field(flabel(gf), el))) : null,
    h('div', { class: 'fg' }, field(tx('notes'), f.notes, { full: true })),
  ] as Node[], [h('button', { type: 'submit', class: 'btn p' }, tx('save'))], async () => {
    const p: Record<string, unknown> = { id: a?.id ?? '', group_id: g.id };
    for (const [k, el] of Object.entries(f)) p[k] = el.value.trim();
    p.holds_pd = f.holds_pd.value === 'true';
    p.currency = String(p.currency).toUpperCase();
    if (!f.status_id.value) delete p.status_id;
    const details: Record<string, unknown> = {};
    for (const [gf, el] of extra) if (el.value !== '') details[gf.key] = gf.kind === 'number' ? Number(el.value) : el.value.trim();
    p.details = details;
    const saved = await rpc<{ id: string; group_id: string; photo_path: string | null }>('asset_save', { p });
    if (newPhoto) {
      try { await savePhoto({ id: saved.id, group_id: g.id, photo_path: a?.photo_path ?? null }, newPhoto); } catch { return; }
    } else if (dropPhoto && a?.photo_path) {
      await rpc('asset_set_photo', { p_asset: a.id, p_path: null });
      void sb.storage.from('asset-photos').remove([a.photo_path]);
    }
    close(); toast(tx('saved')); await refresh();
  });
}

/** Uploads a picture for an asset (shrunk to a JPEG), points the asset at it and removes the old one. */
async function savePhoto(a: { id: string; group_id: string; photo_path?: string | null }, file: File) {
  // a smaller JPEG keeps the picture quick to open on phones during counts
  const blob = await shrinkPhoto(file).catch(() => null);
  if (!blob) { toast(tx('badPic'), 'err'); throw new Error('bad picture'); }
  const path = `${a.group_id}/${a.id}-${Date.now()}.jpg`;
  const { error } = await sb.storage.from('asset-photos').upload(path, blob, { contentType: 'image/jpeg' });
  if (error) { toast(errText(error), 'err'); throw error; }
  await rpc('asset_set_photo', { p_asset: a.id, p_path: path });
  if (a.photo_path) void sb.storage.from('asset-photos').remove([a.photo_path]);
}

/** The picture block at the top left of an asset: the picture, a label and hint, and Change / Remove for managers.
 *  With `done`, each change is saved at once and `done` runs after; without it the caller saves later. */
function photoBlock(path: string | null, alt: string, edit: { change: (f: File) => Promise<void>; remove: () => Promise<void> } | null, done: (() => Promise<void>) | null) {
  const box = h('div', { class: 'aphoto' });
  const file = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp' }) as HTMLInputElement;
  let has = Boolean(path);
  const frame = h('div', { class: 'aph' }, icon('box'));
  if (path) void sb.storage.from('asset-photos').createSignedUrl(path, 600).then(({ data }) => {
    if (data?.signedUrl) frame.replaceChildren(h('img', { src: data.signedUrl, alt }));
  });
  const buttons = h('div', { class: 'row' });
  const drawButtons = () => buttons.replaceChildren(...(edit ? [
    h('button', { type: 'button', class: 'btn sm', onclick: () => file.click() }, has ? tx('photoChange') : tx('photoAdd')),
    has ? h('button', { type: 'button', class: 'btn sm ghost', onclick: async () => {
      try { await edit.remove(); } catch { return; }
      has = false; frame.replaceChildren(icon('box')); drawButtons(); if (done) await done();
    } }, tx('photoRemove')) : null,
  ].filter(Boolean) as Node[] : []));
  file.addEventListener('change', async () => {
    const f = file.files?.[0]; file.value = '';
    if (!f) return;
    try { await edit!.change(f); } catch { return; }
    has = true; frame.replaceChildren(h('img', { src: URL.createObjectURL(f), alt })); drawButtons(); if (done) await done();
  });
  drawButtons();
  box.append(frame, h('div', null, h('div', { class: 'sm b' }, tx('photo')), h('div', { class: 'xs mut' }, tx('photoHelp')), buttons), file);
  return box;
}

/** Shrinks a photo to at most 1280 pixels on its longer side, as a JPEG. */
async function shrinkPhoto(file: File): Promise<Blob> {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 1280 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return await new Promise<Blob>((ok, bad) => c.toBlob((b) => (b ? ok(b) : bad(new Error('no picture'))), 'image/jpeg', 0.82));
}

function handOver(a: Asset) {
  const to = h('select', { required: true }, opt('', '—', true), people.filter((p) => p.id !== a.assigned_to).map((p) => opt(p.id, `${p.full_name}${p.unit_name ? ' · ' + p.unit_name : ''}`)));
  const note = h('textarea', { rows: 2 });
  const { close } = sheet(`${tx('handOver')} · ${a.code}`, [
    h('div', { class: 'mut sm' }, `${tx('holder')}: ${a.assigned_name ?? tx('inStock')}`),
    h('div', { class: 'fg' }, field(tx('handTo'), to, { full: true }), field(tx('note'), note, { full: true })),
  ], [h('button', { type: 'submit', class: 'btn p' }, tx('handOver'))], async () => {
    await rpc('handover_start', { p_id: crypto.randomUUID(), p_asset: a.id, p_to: to.value, p_note: note.value.trim() || null });
    close(); toast(tx('handSent')); await refresh();
  });
}

// ---------- handovers ----------
function handoversView() {
  const pend = handovers.filter((x) => x.status === 'pending'), done = handovers.filter((x) => x.status !== 'pending').slice(0, 100);
  const line = (x: Handover) => h('li', null,
    h('div', { class: 'grow' }, h('div', null, h('span', { class: 'ref' }, x.asset_code), ' ', x.asset_name),
      h('div', { class: 'xs mut' }, `${x.from_name ?? tx('inStock')} → ${x.to_name} · ${fmtDateTime(x.created_at, lang)} · ${tx('by')} ${x.by_name}${x.note ? ' · ' + x.note : ''}${x.response ? ' · ' + x.response : ''}`)),
    x.status === 'pending' && x.due_on ? h('span', { class: `pill ${late(x) ? 'red' : ''}` }, `${late(x) ? tx('late') : tx('answerBy')} ${fmtDate(x.due_on, lang)}`) : null,
    hoPill(x.status),
    x.status === 'pending' && isManager() ? h('button', { class: 'btn sm', onclick: async () => { await rpc('handover_cancel', { p_id: x.id }); await refresh(); } }, tx('cancel')) : null);
  return [
    card(`${tx('waiting')} (${pend.length})`, pend.length ? h('ul', { class: 'list' }, pend.map(line)) : h('div', { class: 'empty' }, tx('nothing')), { flush: true }),
    card(tx('history'), done.length ? h('ul', { class: 'list' }, done.map(line)) : h('div', { class: 'empty' }, tx('nothing')), { flush: true }),
  ];
}

const late = (x: Handover) => Boolean(x.due_on && x.due_on < new Date().toISOString().slice(0, 10));

function acceptHandover(x: Handover) {
  const H = cfg.handover ?? {};
  const text = (lang === 'th' && H.statement_th ? H.statement_th : null) ?? x.statement ?? H.statement ?? '';
  const pol = /^https:\/\//.test(H.policy_url ?? '') ? H.policy_url! : '';
  const { close } = sheet(`${tx('accept')} · ${x.asset_code}`, [
    h('div', null, h('span', { class: 'ref' }, x.asset_code), ' ', x.asset_name),
    x.due_on ? h('div', { class: 'xs mut' }, `${tx('answerBy')} ${fmtDate(x.due_on, lang)}`) : null,
    text ? h('div', { class: 'banner info' }, text) : null,
    pol ? h('a', { href: pol, target: '_blank', rel: 'noopener noreferrer' }, tx('readPolicy')) : null,
  ] as Node[], [h('button', { type: 'submit', class: 'btn p' }, tx('iConfirm'))], async () => {
    await rpc('handover_respond', { p_id: x.id, p_accept: true, p_note: null });
    close(); toast(tx('accepted')); await refresh();
  });
}

// ---------- my assets ----------
function mineView() {
  return [
    groups.some((g) => g.my_role) ? null : h('div', { class: 'banner info' }, tx('noAccess')),
    toMe.length ? card(`${tx('toYou')} (${toMe.length})`, h('ul', { class: 'list' }, toMe.map((x) => h('li', null,
      h('div', { class: 'grow' }, h('div', null, h('span', { class: 'ref' }, x.asset_code), ' ', x.asset_name),
        h('div', { class: 'xs mut' }, `${tx('from')} ${x.from_name ?? tx('inStock')} · ${tx('by')} ${x.by_name} · ${fmtDateTime(x.created_at, lang)}${x.note ? ' · ' + x.note : ''}`)),
      h('button', { class: 'btn sm p', onclick: () => acceptHandover(x) }, tx('accept')),
      h('button', { class: 'btn sm', onclick: () => declineHandover(x) }, tx('decline'))))), { flush: true }) : null,
    card(`${tx('yourAssets')} (${mine.length})`, mine.length ? h('ul', { class: 'list' }, mine.map((a) => h('li', null,
      h('div', { class: 'grow' }, h('div', null, h('span', { class: 'ref' }, a.code), ' ', aname(a)),
        h('div', { class: 'xs mut' }, [a.group_name, a.asset_type, a.make, a.model, a.serial_no].filter(Boolean).join(' · '))), statusPill(a.status)))) :
      h('div', { class: 'empty' }, tx('nothing')), { flush: true }),
  ];
}

function declineHandover(x: Handover) {
  const note = h('textarea', { rows: 2, required: true });
  const { close } = sheet(`${tx('decline')} · ${x.asset_code}`, [field(tx('note'), note, { full: true })],
    [h('button', { type: 'submit', class: 'btn d' }, tx('decline'))], async () => {
      await rpc('handover_respond', { p_id: x.id, p_accept: false, p_note: note.value.trim() });
      close(); await refresh();
    });
}

// ---------- counts ----------
function countsView() {
  return card(`${tx('counts')} (${counts.length})`, counts.length ? h('ul', { class: 'list' }, counts.map((c) => h('li', { class: 'r', onclick: () => openCount(c) },
    h('div', { class: 'grow' }, h('div', null, h('span', { class: 'ref' }, c.ref), ' ', c.title),
      h('div', { class: 'xs mut' }, [c.site_name ?? tx('allSites'), fmtDateTime(c.started_at, lang), c.started_by_name].join(' · '))),
    h('span', { class: 'mono sm' }, `${c.found}/${c.expected}`),
    h('span', { class: `pill ${c.status === 'open' ? 'amb' : 'grn'}` }, tx(c.status === 'open' ? 'open' : 'closed'))))) :
    h('div', { class: 'empty' }, tx('nothing')), { flush: true });
}

function newCount() {
  const g = grp()!;
  const site = h('select', null, opt('', tx('allSites'), true), sites.filter((s) => assets.some((a) => a.site_id === s.id)).map((s) => opt(s.id, `${s.code} · ${s.name}`)));
  const title = h('input', { value: `${gname(g)} ${new Date().toLocaleDateString(lang === 'th' ? 'th-TH' : 'en-GB', { month: 'short', year: 'numeric' })}` });
  const { close } = sheet(tx('newCount'), [h('div', { class: 'fg' }, field(tx('countTitle'), title, { full: true }), field(tx('site'), site, { full: true }))],
    [h('button', { type: 'submit', class: 'btn p' }, tx('newCount'))], async () => {
      const c = await rpc<Count>('count_start', { p_group: g.id, p_site: site.value || null, p_title: title.value });
      close(); await refresh(); const full = counts.find((x) => x.id === c.id); if (full) openCount(full);
    });
}

async function openCount(c: Count) {
  const { data } = await sb.from('asset_count_lines').select('*').eq('count_id', c.id);
  const lines = new Map(((data ?? []) as Line[]).map((l) => [l.asset_id, l]));
  // the assets the count expects are the group's assets at that site when it started; show what the team can see
  const scope = assets.filter((a) => (c.site_id ? a.site_id === c.site_id : true) && (a.status !== 'retired' || lines.has(a.id)));
  const open = c.status === 'open';
  const list = h('ul', { class: 'list' });
  const summary = h('div', { class: 'row' });
  const draw = () => {
    const all = [...lines.values()], extra = all.filter((l) => l.unexpected).length;
    const found = all.filter((l) => l.found && !l.unexpected).length, missing = all.filter((l) => !l.found).length;
    summary.replaceChildren(h('span', { class: 'pill grn' }, `${tx('found')} ${found}`), h('span', { class: 'pill red' }, `${tx('missing')} ${missing}`),
      h('span', { class: 'pill' }, `${tx('notChecked')} ${Math.max(0, c.expected - found - missing)}`), extra ? h('span', { class: 'pill amb' }, `${tx('notOnList')} ${extra}`) : '');
    list.replaceChildren(...scope.map((a) => {
      const l = lines.get(a.id);
      return h('li', { class: l ? 'cline done' : 'cline' },
        h('div', { class: 'grow' }, h('div', null, h('span', { class: 'ref' }, a.code), ' ', aname(a)),
          h('div', { class: 'xs mut' }, l ? `${l.found ? tx('found') : tx('missing')}${l.condition ? ' · ' + l.condition : ''} · ${l.by_name}` : [a.location, a.assigned_name].filter(Boolean).join(' · ')),
          l?.note ? h('div', { class: 'xs' }, l.note) : null),
        l?.wrong_location ? h('span', { class: 'pill amb' }, tx('wrongLoc')) : null,
        open ? h('button', { class: `btn sm ${l?.found ? 'p' : ''}`, onclick: () => mark(a.code, true) }, tx('mark')) : null,
        open ? h('button', { class: `btn sm ${l && !l.found ? 'd' : ''}`, onclick: () => mark(a.code, false) }, tx('markMissing')) : null);
    }));
  };
  const cond = h('select', null, opt('', tx('condition'), true), [['Good', 'good'], ['Damaged', 'damaged'], ['Not working', 'notWorking']].map(([v, k]) => opt(v, tx(k as TKey))));
  const mark = async (raw: string, found: boolean) => {
    const hit = assets.find((x) => x.code.toUpperCase() === raw.toUpperCase()) ?? assets.find((x) => (x.accounting_no ?? '').toUpperCase() === raw.toUpperCase());
    const code = hit?.code ?? raw;
    try {
      await rpc('count_mark', { p_count: c.id, p_asset_code: code, p_found: found, p_condition: cond.value || null, p_note: null });
      const a = assets.find((x) => x.code.toUpperCase() === code.toUpperCase());
      if (a) lines.set(a.id, { count_id: c.id, asset_id: a.id, asset_code: a.code, asset_name: a.name, found, condition: cond.value || null, by_name: me.employee!.full_name, at: new Date().toISOString() });
      toast(`${code} · ${found ? tx('found') : tx('missing')}`); draw();
    } catch { /* toast shown */ }
  };
  const codeIn = h('input', { placeholder: tx('typeCode'), autocapitalize: 'characters' });
  const codeForm = h('form', { class: 'row', onsubmit: (e: Event) => { e.preventDefault(); const v = codeFrom(codeIn.value); if (v) { codeIn.value = ''; mark(v, true); } } },
    codeIn, cond, h('button', { type: 'submit', class: 'btn p' }, tx('mark')), h('button', { type: 'button', class: 'btn', onclick: () => scan((v) => mark(v, true)) }, tx('scan')));
  draw();
  const { close } = sheet(`${c.ref} · ${c.title}`, [
    h('div', { class: 'mut sm' }, `${c.site_name ?? tx('allSites')} · ${tx('expected')} ${c.expected}`), summary,
    open ? codeForm : null, list,
  ] as Node[], [
    open && isManager() ? h('button', { type: 'button', class: 'btn p', onclick: () => { close(); closeCount(c); } }, tx('closeCount')) : null,
  ] as Node[]);
  if (open) codeIn.focus();
}

function closeCount(c: Count) {
  const note = h('textarea', { rows: 2 });
  const { close } = sheet(`${tx('closeCount')} · ${c.ref}`, [h('div', { class: 'mut sm' }, tx('mfa')), field(tx('closeNote'), note, { full: true })],
    [h('button', { type: 'submit', class: 'btn p' }, tx('closeCount'))], async () => {
      if (!(await ensureMfa(root, render))) return;
      const r = await rpc<{ ref: string; expected: number; found: number }>('count_close', { p_count: c.id, p_note: note.value.trim() || null });
      close(); toast(`${tx('countDone')}: ${r.found}/${r.expected}`); await refresh();
    });
}

/** Reads a QR code with the camera, where the browser can. */
async function scan(onCode: (code: string) => void) {
  let raw: string | null;
  try { raw = await scanQr(tx('close')); }
  catch (e) { const n = (e as { name?: string })?.name ?? ''; toast(n === 'NotAllowedError' ? t('cameraBlocked') : tx('scanUnsupported'), 'err'); return; }
  if (raw) onCode(codeFrom(raw));
}

// ---------- teams and fields (admin) ----------
function teamView() {
  const box = h('div', { class: 'empty' }, h('span', { class: 'spin sm', role: 'status', 'aria-label': '…' }));
  fillTeam(box);
  return box;
}

async function fillTeam(box: HTMLElement) {
  box.className = '';
  const { data } = await sb.from('asset_groups').select('*').order('code');
  const all = (data ?? []) as Group[];
  const { data: mm } = await sb.from('asset_group_members').select('*').order('full_name');
  const mem = (mm ?? []) as Member[];
  if (!people.length) { const { data: pp } = await sb.rpc('asset_people'); people = (pp ?? []) as Person[]; }
  mount(box, h('div', { class: 'banner info' }, tx('managerHelp')), all.map((g) => {
    const gm = mem.filter((m) => m.group_id === g.id);
    const who = h('select', null, opt('', '—', true), people.filter((p) => !gm.some((m) => m.employee_id === p.id)).map((p) => opt(p.id, `${p.full_name} · ${p.email}`)));
    const role = h('select', null, opt('manager', tx('manager')), opt('staff', tx('staff'), true));
    return card(`${g.code} · ${gname(g)}${g.active ? '' : ' · ' + tx('retired')}`, [
      gm.length ? h('ul', { class: 'list' }, gm.map((m) => h('li', null, h('div', { class: 'grow' }, h('div', null, m.full_name), h('div', { class: 'xs mut' }, m.email)),
        h('span', { class: `pill ${m.role === 'manager' ? 'acc' : ''}` }, tx(m.role as TKey)),
        h('button', { class: 'btn sm', onclick: async () => { await rpc('admin_set_group_member', { p_group: g.id, p_employee: m.employee_id, p_role: m.role === 'manager' ? 'staff' : 'manager' }); render(); } },
          m.role === 'manager' ? tx('staff') : tx('manager')),
        h('button', { class: 'btn sm d', onclick: async () => { await rpc('admin_set_group_member', { p_group: g.id, p_employee: m.employee_id, p_role: '' }); render(); } }, tx('remove'))))) :
        h('div', { class: 'empty' }, tx('nothing')),
      h('form', { class: 'row', onsubmit: async (e: Event) => { e.preventDefault(); if (!who.value) return;
        await rpc('admin_set_group_member', { p_group: g.id, p_employee: who.value, p_role: role.value }); toast(tx('saved')); await loadAll(); render(); } },
        who, role, h('button', { type: 'submit', class: 'btn sm p' }, tx('addPerson'))),
    ] as Node[]);
  }));
}

/** Add an inventory or change its code, name and status (Reference data > Inventories). Extra fields stay as they are. */
function editGroup(g?: Group) {
  // the code is part of every asset number, so it is set once when the inventory is added
  const code = h('input', { value: g?.code ?? '', required: true, pattern: '[A-Za-z0-9]{2,8}', autocapitalize: 'characters', disabled: g ? true : undefined });
  const name = h('input', { value: g?.name ?? '', required: true }), name_th = h('input', { value: g?.name_th ?? '' });
  const active = h('select', null, opt('true', tx('active'), g?.active !== false), opt('false', tx('retired'), g?.active === false));
  const { close } = sheet(g ? `${t2('edit')} · ${g.code}` : t2('newInv'), [
    h('div', { class: 'fg' }, field(tx('groupCode'), code), field(tx('status'), active), field(tx('name'), name), field(tx('nameTh'), name_th)),
    h('div', { class: 'mut sm' }, t2('invHelp')),
  ], [...(g ? [h('button', { type: 'button', class: 'btn d', onclick: () => { close(); deleteGroup(g); } }, t2('delete'))] : []),
    h('button', { type: 'submit', class: 'btn p' }, tx('save'))], async () => {
    try {
      await rpc('admin_save_asset_group', { p: { id: g?.id ?? '', code: code.value, name: name.value, name_th: name_th.value, active: active.value === 'true', fields: g?.fields ?? [] } });
    } catch { return; }
    close(); toast(tx('saved')); await loadAll(); render();
  });
}

/** Delete an inventory. The server refuses while it still holds assets (retired ones too), counts, items, licenses or files. */
function deleteGroup(g: Group) {
  const th = lang === 'th';
  const msg = h('div', { class: 'sm' });
  const { close } = sheet(`${t2('delete')} · ${g.code}`, [
    h('p', null, th ? `ลบคลังทรัพย์สิน ${g.code} · ${gname(g)} ใช่ไหม รายชื่อผู้ดูแลจะถูกลบไปด้วย ลบได้เฉพาะคลังที่ยังไม่มีข้อมูล และกู้คืนไม่ได้`
      : `Delete the inventory ${g.code} · ${gname(g)}? Its list of people goes with it. Only an inventory with nothing in it can be deleted, and this can't be undone.`), msg,
  ], [h('button', { type: 'submit', class: 'btn d' }, t2('delete'))], async () => {
    if (!(await ensureMfa(root, render))) return;
    let r: { ok: boolean; assets?: number; counts?: number; items?: number; licenses?: number; files?: number };
    try { r = await rpc('admin_delete_asset_group', { p_id: g.id }); } catch { return; }
    if (!r.ok) {
      const parts = ([['assets', 'ทรัพย์สิน', 'assets'], ['items', 'อุปกรณ์เสริมและวัสดุ', 'accessories, components or consumables'], ['licenses', 'ไลเซนส์', 'licenses'],
        ['counts', 'การตรวจนับ', 'counts'], ['files', 'ไฟล์', 'files']] as const).filter(([k]) => (r[k] ?? 0) > 0).map(([k, t, e]) => `${r[k]} ${th ? t : e}`);
      msg.className = 'banner bad';
      msg.textContent = th ? `ยังลบไม่ได้ เพราะคลังนี้ยังมี ${parts.join(', ')} ย้ายออกหรือเปลี่ยนสถานะเป็น "ปลดระวาง" แทน`
        : `This inventory still holds ${parts.join(', ')}, so it can't be deleted. Move them out first, or set the inventory to Retired instead.`;
      return;
    }
    close(); toast(th ? 'ลบแล้ว' : 'Deleted'); if (gid === g.id) gid = ''; await loadAll(); render();
  });
}

/** Extra fields of one inventory, under Reference data > Asset tag. */
function fieldsCard(g: Group) {
  const rows = h('div');
  const addRow = (f?: GField) => {
    const label = h('input', { value: f?.label ?? '', placeholder: tx('fieldLabel') }), labelTh = h('input', { value: f?.label_th ?? '', placeholder: tx('fieldLabelTh') });
    const kind = h('select', null, (['text', 'number', 'date', 'choice', 'person'] as const).map((k) => opt(k, tx(('k' + k[0].toUpperCase() + k.slice(1)) as TKey), k === (f?.kind ?? 'text'))));
    const options = h('input', { value: (f?.options ?? []).join(', '), placeholder: tx('options') });
    const r = h('div', { class: 'fieldrow' }, label, labelTh, kind, options, h('button', { type: 'button', class: 'btn sm d', onclick: () => r.remove() }, '✕'));
    (r as HTMLElement & { read?: () => GField | null }).read = () => {
      if (!label.value.trim()) return null;
      const key = f?.key ?? (label.value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'f_$1').slice(0, 30) || 'f_' + Math.random().toString(36).slice(2, 7));
      return { key, label: label.value.trim(), label_th: labelTh.value.trim() || undefined, kind: kind.value as GField['kind'],
        options: kind.value === 'choice' ? options.value.split(',').map((x) => x.trim()).filter(Boolean) : undefined };
    };
    rows.appendChild(r);
  };
  (g.fields ?? []).forEach(addRow);
  return card(`${gname(g)} · ${tx('fields')}`, h('form', { onsubmit: async (e: Event) => {
    e.preventDefault();
    const fields = [...rows.children].map((r) => (r as HTMLElement & { read: () => GField | null }).read()).filter(Boolean);
    try { await rpc('admin_save_asset_group', { p: { id: g.id, code: g.code, name: g.name, name_th: g.name_th ?? '', active: g.active, fields } }); } catch { return; }
    toast(tx('saved')); await refresh();
  } }, h('div', { class: 'mut sm' }, t2('fieldsHelp')), rows,
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn sm', onclick: () => addRow() }, '+ ' + tx('addField')),
      h('button', { type: 'submit', class: 'btn p' }, tx('save')))));
}

/** Reference data > Inventories: every inventory, with New inventory for people who may set them up. */
function inventoriesPart(): Node {
  const box = h('div', null, h('div', { class: 'empty' }, h('span', { class: 'spin sm' })));
  void sb.from('asset_groups').select('*').order('code').then(({ data }) => {
    const all = (data ?? []) as Group[];
    const canEdit = may('groups.edit');
    mount(box, h('div', { class: 'banner info' }, t2('invHelp')),
      card(`${t2('inventories')} (${all.length})`, all.length ? h('ul', { class: 'list' }, all.map((g) => h('li', { class: canEdit ? 'r' : '', onclick: () => canEdit && editGroup(g) },
        h('span', { class: 'ref' }, g.code), h('span', { class: 'grow' }, gname(g)), g.active ? null : h('span', { class: 'pill' }, tx('retired')))))
        : h('div', { class: 'empty' }, tx('nothing')),
      { flush: true, acts: canEdit ? [h('button', { class: 'btn sm p', onclick: () => editGroup() }, '+ ' + t2('newInv'))] : [] }));
  });
  return box;
}

let tagGid = '';
/** Reference data > Asset tag: per inventory its numbering and types and its extra fields, then the sticker design shared by all. */
function assetTagPart(): Node {
  const box = h('div', null, h('div', { class: 'empty' }, h('span', { class: 'spin sm' })));
  void sb.from('asset_groups').select('*').order('code').then(({ data }) => {
    const all = ((data ?? []) as Group[]).filter((g) => g.active);
    const mine = all.filter((g) => may('groups.edit') || groups.find((x) => x.id === g.id)?.my_role === 'manager');
    if (!mine.some((g) => g.id === tagGid)) tagGid = (grp() && mine.some((g) => g.id === grp()!.id) ? grp()!.id : mine[0]?.id) ?? '';
    const g = mine.find((x) => x.id === tagGid);
    const isMgr = Boolean(g && groups.find((x) => x.id === g.id)?.my_role === 'manager');
    const pick = h('select', { onchange: (e: Event) => { tagGid = (e.target as HTMLSelectElement).value; render(); } }, mine.map((x) => opt(x.id, `${x.code} · ${gname(x)}`, x.id === tagGid)));
    mount(box,
      mine.length ? h('div', { class: 'filters' }, h('label', { class: 'sm mut' }, t2('pickInv')), pick) : h('div', { class: 'banner info' }, t2('noInv')),
      g && isMgr ? groupSettings(g) : null,
      g && may('groups.edit') ? fieldsCard(g) : null,
      may('settings') ? labelSettings() : null);
  });
  return box;
}

// ---------- settings ----------
let setSub: 'general' | 'permission' = 'general';
function settingsView() {
  // Settings: General and, for people who set up inventories, Permission (who looks after each inventory; was the Teams menu)
  const general = isManager() || may('settings');
  if (!general) setSub = 'permission';
  if (!may('groups.edit')) setSub = 'general';
  const tabsEl = may('groups.edit') && general ? h('div', { class: 'segwrap' }, segTabs([{ key: 'general', label: t2('general') }, { key: 'permission', label: t2('permission') }],
    setSub, (k) => { setSub = k as 'general' | 'permission'; render(); })) : null;
  if (setSub === 'permission') return [tabsEl, teamView()];
  const g = grp();
  const out: Node[] = tabsEl ? [tabsEl] : [];
  if (may('settings')) out.push(generalSettings());
  if (may('settings')) out.push(handoverSettings(), classSettings());
  out.push(ownersCard());
  return out;
}

/** Currency, alert days and the new-staff kit reminder. */
function generalSettings() {
  const st = meta.settings;
  const cur = h('input', { value: st.currency, maxlength: '3', style: 'text-transform:uppercase' });
  const w = h('input', { type: 'number', min: '0', max: '365', value: st.alerts.warranty_days });
  const l = h('input', { type: 'number', min: '0', max: '365', value: st.alerts.license_days });
  const r = h('input', { type: 'number', min: '0', max: '365', value: st.alerts.renew_days });
  const kit = h('input', { type: 'checkbox', checked: Boolean(st.kit_auto) });
  const save = async () => {
    try {
      await rpc('assets_settings_save', { p_key: 'assets.currency', p_value: cur.value.toUpperCase() });
      await rpc('assets_settings_save', { p_key: 'assets.alerts', p_value: { warranty_days: Number(w.value), license_days: Number(l.value), renew_days: Number(r.value) } });
      await rpc('assets_settings_save', { p_key: 'assets.kit_auto', p_value: kit.checked });
    } catch { return; }
    toast(tx('saved')); await loadMeta(); render();
  };
  return card(t2('general'), h('div', { class: 'fg', style: 'padding:0 14px 12px' }, field(t2('defCurrency'), cur), h('div'),
    field(t2('warrantyDays'), w), field(t2('licDays'), l), field(t2('renewDays'), r), h('div'),
    h('label', { class: 'row sm full' }, kit, t2('kitAuto')), h('p', { class: 'xs mut full' }, t2('kitAutoHelp'))),
    { acts: [h('button', { class: 'btn sm p', onclick: save }, tx('save'))] });
}

/** Which app keeps each kind of shared data right now. */
function ownersCard() {
  const rows = (['sites', 'units', 'people', 'suppliers', 'purchase', 'stock', 'pm'] as const).map((k) =>
    h('li', null, h('span', { class: 'grow' }, t2s('w_' + k)), h('span', { class: `pill ${meta.owners[k] === 'assets' ? 'grn' : 'blu'}` }, t2s('o_' + meta.owners[k]))));
  return card(t2('appOwner'), h('ul', { class: 'list' }, rows));
}

function groupSettings(g: Group) {
  const fmt = h('input', { value: g.number_format, required: true });
  const yr = h('select', null, opt('false', tx('no'), !g.yearly_reset), opt('true', tx('yes'), g.yearly_reset));
  const rows = h('div');
  const classes = cfg.classes.length ? cfg.classes : ['Other'];
  const addRow = (t?: TypeInfo) => {
    const name = h('input', { value: t?.name ?? '', placeholder: tx('name') });
    const code = h('input', { value: t?.code ?? '', placeholder: tx('code'), maxlength: '6', autocapitalize: 'characters' });
    const cls = h('select', null, [...new Set([...classes, ...(t?.cls ? [t.cls] : [])])].map((c) => opt(c, c, c === (t?.cls ?? 'Other'))));
    const pat = h('input', { value: t?.pattern ?? '', placeholder: tx('ownFormat') });
    const st = h('input', { type: 'number', min: '1', value: t?.start_at ? String(t.start_at) : '', placeholder: tx('startAt') });
    const inUse = Boolean(t && assets.some((a) => a.asset_type === t.name));
    const r = h('div', { class: 'typerow' }, name, code, cls, pat, st,
      inUse ? h('span', { class: 'pill', title: tx('typeInUse') }, tx('inUse')) : h('button', { type: 'button', class: 'btn sm d', onclick: () => r.remove() }, '✕'));
    (r as HTMLElement & { read?: () => TypeInfo | null }).read = () => name.value.trim()
      ? { name: name.value.trim(), code: code.value.trim().toUpperCase(), cls: cls.value, pattern: pat.value.trim() || undefined, start_at: st.value ? Number(st.value) : undefined }
      : null;
    rows.appendChild(r);
  };
  g.type_info.forEach(addRow);
  const form = h('form', { onsubmit: async (e: Event) => {
    e.preventDefault();
    const type_info = [...rows.children].map((r) => (r as HTMLElement & { read: () => TypeInfo | null }).read()).filter(Boolean);
    await rpc('asset_group_settings_save', { p: { id: g.id, number_format: fmt.value.trim(), yearly_reset: yr.value === 'true', type_info } });
    toast(tx('saved')); await refresh();
  } },
    h('div', { class: 'mut sm' }, tx('numberHelp')),
    h('div', { class: 'fg' }, field(tx('numberFormat'), fmt), field(tx('yearlyReset'), yr)),
    h('div', { class: 'dsec' }, tx('assetTypes')),
    h('div', { class: 'typerow head xs mut' }, h('span', null, tx('name')), h('span', null, tx('code')), h('span', null, tx('assetClass')),
      h('span', null, tx('ownFormat')), h('span', null, tx('startAt')), h('span')),
    rows,
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn sm', onclick: () => addRow() }, '+ ' + tx('addType')),
      h('button', { type: 'submit', class: 'btn p' }, tx('save'))));
  return card(`${gname(g)} · ${tx('numbering')}`, form);
}

function handoverSettings() {
  const H = cfg.handover ?? {};
  const on = h('select', null, opt('true', tx('yes'), H.on !== false), opt('false', tx('no'), H.on === false));
  const days = h('input', { type: 'number', min: '1', max: '90', value: String(H.days ?? 7), required: true });
  const url = h('input', { type: 'url', value: H.policy_url ?? '', placeholder: 'https://' });
  const st = h('textarea', { rows: 3, required: true }, H.statement ?? '');
  const stTh = h('textarea', { rows: 3 }, H.statement_th ?? '');
  // while Document Center is on, the policy is picked from its registered documents
  const pick = h('div', { class: 'fl full' });
  void owners().then(async (o) => {
    if (o.documents !== 'documents') return;
    const { data } = await sb.rpc('dc_library');
    const docs = ((data ?? []) as { id: string; no: string; title: string; title_th: string | null }[]);
    const base = new URL('../documents/', location.href).href;
    const cur = /#open=([0-9a-f-]{36})$/.exec(H.policy_url ?? '')?.[1];
    const sel = h('select', { onchange: (e: Event) => { const v = (e.target as HTMLSelectElement).value; url.value = v ? `${base}#open=${v}` : ''; } },
      opt('', t2('none'), !cur), docs.map((d) => opt(d.id, `${d.no} · ${lang === 'th' && d.title_th ? d.title_th : d.title}`, d.id === cur)));
    pick.append(h('label', null, lang === 'th' ? 'เอกสารนโยบายจากศูนย์เอกสาร' : 'Policy from Document Center'), sel);
  });
  return card(tx('hoRules'), h('form', { onsubmit: async (e: Event) => {
    e.preventDefault();
    const r = await rpc<Settings>('assets_settings_save', { p_key: 'assets.handover', p_value: { on: on.value === 'true', days: Number(days.value),
      policy_url: url.value.trim(), statement: st.value.trim(), statement_th: stTh.value.trim() } });
    cfg = r; toast(tx('saved'));
  } },
    h('div', { class: 'fg' }, field(tx('hoAsk'), on), field(tx('hoDays'), days), pick, field(tx('policyLink'), url, { full: true }),
      field(tx('statement'), st, { full: true }), field(tx('statementTh'), stTh, { full: true })),
    h('div', { class: 'mut sm' }, tx('hoHelp')),
    h('button', { type: 'submit', class: 'btn p' }, tx('save'))));
}

function labelSettings() {
  return card(tx('design'), [labelSettingsPair(cfg.label), h('div', { class: 'tagacts' }, h('button', { class: 'btn sm', onclick: () => editDesign() }, tx('changeDesign')))]);
}

function editDesign() {
  const s = tagDesign(cfg.label);
  let logoImg = s.logo_img;
  const yn = (v: boolean) => h('select', null, opt('true', tx('yes'), v), opt('false', tx('no'), !v));
  const f = {
    logo: yn(s.logo), org: yn(s.org), org_text: h('input', { value: s.org_text, maxlength: '40' }), qr: yn(s.qr),
    band: yn(s.band), band_text: h('input', { value: s.band_text, maxlength: '10' }), band_color: h('input', { type: 'color', value: s.band_color }),
    acc_band: yn(s.acc_band), acc_text: h('input', { value: s.acc_text, maxlength: '10' }), acc_color: h('input', { type: 'color', value: s.acc_color }),
  };
  const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/svg+xml' });
  const err = h('div', { class: 'err sm' });
  const read = (): TagDesign => ({ logo: f.logo.value === 'true', logo_img: logoImg, org: f.org.value === 'true', org_text: f.org_text.value.trim(), qr: f.qr.value === 'true',
    band: f.band.value === 'true', band_text: f.band_text.value.trim(), band_color: f.band_color.value,
    acc_band: f.acc_band.value === 'true', acc_text: f.acc_text.value.trim(), acc_color: f.acc_color.value });
  const preview = h('div', { class: 'tagsticky' });
  const show = (el: HTMLElement, on: boolean) => { (el.closest('.fl') as HTMLElement | null)?.classList.toggle('hide', !on); };
  const draw = () => {
    const d = read();
    preview.replaceChildren(labelSettingsPair(d));
    show(file, d.logo!); show(f.org_text, d.org!); show(f.band_text, d.band!); show(f.band_color, d.band!); show(f.acc_text, d.acc_band!); show(f.acc_color, d.acc_band!);
  };
  file.addEventListener('change', async () => {
    const x = file.files?.[0]; if (!x) return; err.textContent = '';
    try { logoImg = await shrinkLogo(x); draw(); } catch (e) { file.value = ''; err.textContent = (e as Error).message === 'big' ? tx('bigPic') : tx('badPic'); }
  });
  const { close } = sheet(tx('design'), [
    preview,
    h('div', { class: 'dsec' }, tx('bothTags')),
    h('div', { class: 'fg' }, field(tx('showLogo'), f.logo),
      field(tx('logoPic'), h('div', { class: 'row' }, file, h('button', { type: 'button', class: 'btn sm', onclick: () => { logoImg = ''; file.value = ''; draw(); } }, tx('stdLogo'))), { help: tx('logoHelp') }),
      field(tx('showOrg'), f.org), field(tx('orgName'), f.org_text, { help: tx('orgHelp') }), field(tx('showQr'), f.qr, { help: tx('qrHelp') })),
    h('div', { class: 'dsec' }, tx('assetTag')),
    h('div', { class: 'fg' }, field(tx('showBand'), f.band), field(tx('bandText'), f.band_text, { help: tx('bandTeam') }), field(tx('bandColour'), f.band_color)),
    h('div', { class: 'dsec' }, tx('accTag')),
    h('div', { class: 'fg' }, field(tx('showBand'), f.acc_band), field(tx('bandText'), f.acc_text, { help: tx('bandHelp') }), field(tx('bandColour'), f.acc_color)),
    h('div', { class: 'mut sm' }, tx('designNote')), err,
  ] as Node[], [
    h('button', { type: 'button', class: 'btn', onclick: () => {
      logoImg = ''; file.value = '';
      for (const [k, el] of Object.entries(f)) el.value = String((TAG_DEF as Record<string, unknown>)[k]);
      draw();
    } }, tx('stdDesign')),
    h('button', { type: 'submit', class: 'btn p' }, tx('save')),
  ], async () => {
    const d = read();
    if (d.acc_band && !d.acc_text) { err.textContent = tx('needBandText'); return; }
    try { cfg = await rpc<Settings>('assets_settings_save', { p_key: 'assets.label', p_value: d }); close(); toast(tx('saved')); render(); } catch { /* shown */ }
  });
  for (const el of Object.values(f)) { el.addEventListener('input', draw); el.addEventListener('change', draw); }
  draw();
}

function labelSettingsPair(d: TagDesign) {
  const sample = assets.find((a) => a.accounting_no) ?? assets[0];
  return h('div', { class: 'tagpair' },
    h('figure', { class: 'tagfig' }, svgEl(tagSvg(sample?.code ?? 'IT-CO2-0039', true, d, sample?.group_code ?? grp()?.code ?? 'IT')), h('figcaption', { class: 'xs mut' }, tx('assetTag'))),
    h('figure', { class: 'tagfig' }, svgEl(tagSvg(sample?.accounting_no ?? 'B01-22-0009', false, d)), h('figcaption', { class: 'xs mut' }, tx('accTag'))));
}

function classSettings() {
  const list = h('textarea', { rows: 5 }, cfg.classes.join('\n'));
  return card(tx('assetClasses'), h('form', { onsubmit: async (e: Event) => {
    e.preventDefault();
    cfg = await rpc<Settings>('assets_settings_save', { p_key: 'assets.classes', p_value: list.value.split('\n').map((x) => x.trim()).filter(Boolean) });
    toast(tx('saved')); render();
  } }, h('div', { class: 'mut sm' }, tx('classHelp')), field(tx('assetClasses'), list, { full: true }), h('button', { type: 'submit', class: 'btn p' }, tx('save'))));
}

async function refresh() { await loadAll(); render(); }

sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') location.reload(); });
start().catch((e) => mount(root, h('div', { class: 'auth' }, h('div', { class: 'box' }, errText(e)))));
