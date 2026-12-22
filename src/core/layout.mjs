// 卡片的缺省大小和排列：所有卡片一样大，从右往左一列列排，每列最多三张；屏幕放不下就每列多放、再矮成两排图标（grid）。
// 高 302 = 标题 36 + 三排图标 3×85 + 边框和留白；宽 424 正好五个图标（图标一排 85、一格 78+2，见 ui/style.css 与 card.mjs 的 ROW）。
export const CARD = { w: 424, h: 302, gap: 14, edge: 20, minW: 290 };
const all = (s) => [...s.boxes, s.weather, s.clock, s.sysinfo, s.fx, s.dates, ...s.notes].filter(Boolean); // sysinfo 从设置第 6 版起才有，fx 从第 9 版，dates 从第 11 版
export function arrange(s, area, skip = new Set()) { // skip：现在不显示的卡片（空着不显示的盒子），不占格子、位置不动
  const box = (id) => s.boxes.find((b) => b.id === id); const first = [box('folders'), box('images'), s.weather?.show && s.weather, box('apps'), box('docs'), box('other'), s.notes[0], s.clock?.show && s.clock, s.sysinfo?.show && s.sysinfo, s.fx?.show && s.fx, s.dates?.show && s.dates].filter(Boolean);
  const list = [...first, ...all(s).filter((c) => !first.includes(c))].filter((c) => !skip.has(c)); const { w, h, rows, cols } = grid(list.length, area);
  list.forEach((c, i) => { const k = Math.min(i, rows * cols - 1), over = i - k; // 最小的一档也放不下时，多出来的叠在最后一格上，错开一点
    const col = Math.floor(k / rows), row = k % rows; Object.assign(c, { x: area.x + area.width - CARD.edge - (col + 1) * w - col * CARD.gap + over * 28, y: area.y + CARD.edge + row * (h + CARD.gap) + over * 28, w, h }); });
}
/** 盒子露出几排整图标就是多高：三排是缺省，屏幕放不下全部卡片时降到两排（用户 2026-12-21：换到小屏幕的电脑上卡片叠在一起） */
export const heightFor = (iconRows) => CARD.h - (3 - iconRows) * 85;
/**
 * n 张卡片在这块屏幕上怎么排：一样大、互不重叠，能大就大。依次试：三排图标、每列最多三张 → 三排图标、每列不限 → 两排图标、每列不限；
 * 宽度不小于 minW。都放不下才退回最小的一档、多出来的叠着。
 */
export function grid(n, area) {
  const { gap, edge, minW } = CARD; const fit = (h, maxRows) => { const rows = Math.max(1, Math.min(maxRows, Math.floor((area.height - 2 * edge + gap) / (h + gap)), n));
    const cols = Math.ceil(n / rows), w = Math.min(CARD.w, Math.floor((area.width - 2 * edge + gap) / cols) - gap); return { w, h, rows, cols, ok: w >= minW }; };
  for (const [iconRows, maxRows] of [[3, 3], [3, Infinity], [2, Infinity]]) { const g = fit(Math.min(heightFor(iconRows), area.height - 2 * edge), maxRows); if (g.ok) return g; }
  const h = Math.min(heightFor(2), area.height - 2 * edge), rows = Math.max(1, Math.floor((area.height - 2 * edge + gap) / (h + gap))), cols = Math.max(1, Math.floor((area.width - 2 * edge + gap) / (minW + gap)));
  return { w: Math.min(CARD.w, Math.floor((area.width - 2 * edge + gap) / cols) - gap), h, rows, cols, ok: false };
}
/** 大小都还是旧版缺省（用户没调过）才重排；调过的不动 */
export const untouched = (s) => all(s).every((c) => (c.w === 300 || c.w === 340) && c.h === 210);
