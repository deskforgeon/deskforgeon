// 每一种屏幕组合（几块屏、分辨率、缩放、相对位置）各记一套卡片布局：接上、拔掉显示器，远程桌面换了分辨率，换回来时照原样还原。
const KEYS = ['weather', 'clock', 'sysinfo', 'fx', 'dates']; export const MAX_LAYOUTS = 8; const LOW = 38; // 收起的盒子只有标题栏高
const each = (s) => [...s.boxes.map((b) => [b.id, b]), ...s.notes.map((n) => [n.id, n]), ...KEYS.filter((k) => s[k]).map((k) => [k, s[k]])];
/** 不看任务栏（workArea）：任务栏自动隐藏、换位置不算换屏幕 */
export const keyOf = (displays) => displays.map((d) => `${d.bounds.x},${d.bounds.y},${d.bounds.width}x${d.bounds.height}@${d.scaleFactor}`).sort().join('|');
const snapshot = (s) => Object.fromEntries(each(s).filter(([, c]) => Number.isFinite(c.x)).map(([id, c]) => [id, { x: c.x, y: c.y, w: c.w, h: c.h }]));
const rect = (c) => ({ x: c.x, y: c.y, w: c.w, h: c.collapsed ? LOW : c.h });
const inter = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
/** 收进离它最近的那块屏 */
function clamp(r, displays) {
  const areas = displays.map((d) => ({ x: d.workArea.x, y: d.workArea.y, w: d.workArea.width, h: d.workArea.height })); const mid = (q) => [q.x + q.w / 2, q.y + q.h / 2], [cx, cy] = mid(r);
  const far = (q) => { const [x, y] = mid(q); return (x - cx) ** 2 + (y - cy) ** 2; }; const a = areas.sort((p, q) => inter(r, q) - inter(r, p) || far(p) - far(q))[0];
  const w = Math.min(r.w, a.w), h = Math.min(r.h, a.h); return { x: Math.min(Math.max(r.x, a.x), a.x + a.w - w), y: Math.min(Math.max(r.y, a.y), a.y + a.h - h), w, h };
}
/** 收进现在的屏幕后，会不会有原来不叠的卡片叠到一起。ids：现在显示的卡片 */
export function crowds(s, displays, ids) {
  const l = each(s).filter(([id, c]) => ids.includes(id) && Number.isFinite(c.x)).map(([, c]) => rect(c)), now = l.map((r) => clamp(r, displays));
  return l.some((a, i) => l.some((b, j) => j > i && !inter(a, b) && inter(now[i], now[j]) > 0));
}
/**
 * 屏幕可能变了：先把原来那套记下，再换到这种屏幕的。返回做了什么：
 * same 没变；first 第一次记；restored 见过这种屏幕，照原样还原；kept 没见过、但放得下，位置不动；arranged 没见过、会叠，按这块屏幕排整齐
 */
export function switchScreens(s, displays, { ids, arrange, now = Date.now() }) {
  const key = keyOf(displays); if (!displays.length || s.screenKey === key) return 'same'; const old = s.screenKey; s.screenKey = key; s.layouts ??= {}; if (!old) return 'first';
  s.layouts[old] = { at: now, cards: snapshot(s) }; const seen = s.layouts[key]; let did;
  if (seen) { for (const [id, c] of each(s)) if (Object.hasOwn(seen.cards, id)) Object.assign(c, seen.cards[id]); did = 'restored'; } else if (crowds(s, displays, ids)) { arrange(); did = 'arranged'; } else did = 'kept';
  delete s.layouts[key]; // 正用着的这套就在卡片自己身上
  for (const k of Object.keys(s.layouts).sort((a, b) => s.layouts[b].at - s.layouts[a].at).slice(MAX_LAYOUTS)) delete s.layouts[k];
  return did;
}
