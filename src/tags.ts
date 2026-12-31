// Asset tag stickers, drawn as eGRC drew them (600 × 305): logo and company name on the left, a coloured band
// with text, then the QR code with the number under it. The asset tag carries the asset number; the accounting
// tag the accounting number. The QR code holds only the number, like the stickers already on devices.
import QRCode from 'qrcode';

export type TagDesign = {
  logo?: boolean; logo_img?: string; org?: boolean; org_text?: string; qr?: boolean;
  band?: boolean; band_text?: string; band_color?: string; acc_band?: boolean; acc_text?: string; acc_color?: string;
};
export const TAG_DEF: Required<TagDesign> = {
  logo: true, logo_img: '', org: true, org_text: '', qr: true,
  band: true, band_text: '', band_color: '#000000', acc_band: false, acc_text: 'ACC', acc_color: '#000000',
};
let ORG_NAME = 'COMPANY NAME'; // replaced by the company name in Admin > Organization > Profile, in capitals
export const setTagOrg = (name: string | null | undefined) => { if (name && name.trim()) ORG_NAME = name.trim().toUpperCase(); };
const LOGO_OK = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const COL_OK = /^#[0-9a-fA-F]{6}$/;
// sample logo until the company uploads its own: a circle with the word Logo (user 12-31)
const STD_LOGO = '<circle cx="122" cy="110" r="84" fill="none" stroke="#000" stroke-width="8"/><text x="122" y="126" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="700" font-size="46">Logo</text>';

export function tagDesign(o?: TagDesign | null): Required<TagDesign> {
  const d = { ...TAG_DEF, ...(o ?? {}) } as Required<TagDesign>;
  if (!LOGO_OK.test(d.logo_img)) d.logo_img = '';
  if (!COL_OK.test(d.band_color)) d.band_color = TAG_DEF.band_color;
  if (!COL_OK.test(d.acc_color)) d.acc_color = TAG_DEF.acc_color;
  return d;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const ink = (c: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? '#000' : '#fff'; };
// a text wider than its space is squeezed to fit; .56 em is a wide average for these fonts
const txt = (s: string, x: number, y: number, size: number, max: number) =>
  `<text x="${x}" y="${y}" text-anchor="middle" font-family="'Times New Roman',Times,Tinos,serif" font-size="${size}"${s.length * size * 0.56 > max ? ` textLength="${max}" lengthAdjust="spacingAndGlyphs"` : ''}>${esc(s)}</text>`;
function qrPath(text: string, x: number, y: number, size: number) {
  const q = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const n = q.modules.size; let p = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.modules.get(r, c)) p += `M${c} ${r}h1v1h-1z`;
  return `<path transform="translate(${x} ${y}) scale(${size / n})" shape-rendering="crispEdges" d="${p}"/>`;
}

/** The sticker as SVG markup. `asset` is the asset tag; otherwise the accounting tag. `team` fills a blank band text. */
export function tagSvg(no: string, asset: boolean, design?: TagDesign | null, team = ''): string {
  const d = tagDesign(design);
  const org = d.org ? (d.org_text || ORG_NAME) : '';
  const logo = d.logo, left = logo || !!org;
  const band = asset ? d.band : d.acc_band;
  const bt = (asset ? (d.band_text || team) : d.acc_text).slice(0, 10);
  const bc = asset ? d.band_color : d.acc_color;
  const x0 = left ? 245 : 0, x1 = x0 + (band ? 91 : 0);
  const mid = left ? (band ? 467 : 436) : (x1 + 600) / 2;
  const max = left ? (band ? 240 : 300) : Math.min(560 - x1, 480);
  const num = left && band ? 37 : 44;
  const L = band && bt ? Math.min(/[\u0e00-\u0e7f]/.test(bt) ? 54 : 84, 280 / (bt.length * 0.74)) : 0;
  const art = logo ? (d.logo_img
    ? `<image href="${d.logo_img}" x="22" y="${org ? 22 : 35}" width="200" height="${org ? 168 : 235}" preserveAspectRatio="xMidYMid meet"/>`
    : org ? STD_LOGO : `<g transform="translate(0 45)">${STD_LOGO}</g>`) : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 305" class="tagsvg" role="img" aria-label="${esc(no)}" fill="#000">`
    + `<rect width="600" height="305" fill="#fff"/>${art}${org ? txt(org, 122, logo ? 254 : 163, 31, 200) : ''}`
    + (band ? `<path fill="${bc}" d="M${x0} 0h91v305h-91z"/>${bt ? `<text transform="translate(${x0 + 45.5 + L * 0.35} 152) rotate(-90)" text-anchor="middle" fill="${ink(bc)}" font-family="Arial,Helvetica,sans-serif" font-weight="700" font-size="${+L.toFixed(1)}">${esc(bt)}</text>` : ''}` : '')
    + (d.qr ? qrPath(no, mid - 78, asset ? 54 : 51, 157) + txt(no, mid, asset ? 254 : 257, num, max) : txt(no, mid, 170, num * 1.25, max))
    + '</svg>';
}

/** SVG markup as an element (parsed, so no inline styles are needed). */
export function svgEl(markup: string): SVGSVGElement {
  return new DOMParser().parseFromString(markup, 'image/svg+xml').documentElement as unknown as SVGSVGElement;
}

/** An uploaded logo is redrawn as a small picture, so nothing else in the file is kept and the setting stays small. */
export async function shrinkLogo(file: File): Promise<string> {
  const u = URL.createObjectURL(file);
  try {
    const i = new Image(); i.src = u;
    await i.decode().catch(() => { throw new Error('bad'); });
    const w = i.naturalWidth || 600, hh = i.naturalHeight || 500;
    for (const m of [600, 420, 300, 200]) {
      const k = Math.min(m / w, (m * 0.84) / hh, /svg/.test(file.type) ? 99 : 1);
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(hh * k));
      const x = c.getContext('2d')!; x.drawImage(i, 0, 0, c.width, c.height);
      const p = c.toDataURL('image/png'); if (p.length <= 90000) return p;
      x.globalCompositeOperation = 'destination-over'; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
      const j = c.toDataURL('image/jpeg', 0.88); if (j.length <= 90000) return j;
    }
    throw new Error('big');
  } finally { URL.revokeObjectURL(u); }
}
