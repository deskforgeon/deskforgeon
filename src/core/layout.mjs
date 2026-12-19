// 卡片的缺省大小和排列：所有卡片一样大，从右往左一列列排，每列最多三张。
// 高 302 = 标题 36 + 三排图标 3×85 + 边框和留白；宽 424 正好五个图标（图标一排 85、一格 78+2，见 ui/style.css 与 card.mjs 的 ROW）。
export const CARD = { w: 424, h: 302, gap: 14, edge: 20, minW: 290 };
const all = (s) => [...s.boxes, s.weather, s.clock, s.sysinfo, s.fx, s.dates, ...s.notes].filter(Boolean); // sysinfo 从设置第 6 版起才有，fx 从第 9 版，dates 从第 11 版
export function arrange(s, area) {
  const box = (id) => s.boxes.find((b) => b.id === id); const first = [box('folders'), box('images'), s.weather?.show && s.weather, box('apps'), box('docs'), box('other'), s.notes[0], s.clock?.show && s.clock, s.sysinfo?.show && s.sysinfo, s.fx?.show && s.fx, s.dates?.show && s.dates].filter(Boolean);
  const list = [...first, ...all(s).filter((c) => !first.includes(c))]; const { gap, edge } = CARD; const h = Math.min(CARD.h, area.height - 2 * edge);
  const rows = Math.max(1, Math.min(3, Math.floor((area.height - edge) / (h + gap)))); const maxCols = Math.max(1, Math.floor((area.width - 2 * edge + gap) / (CARD.minW + gap))); const cols = Math.min(maxCols, Math.ceil(list.length / rows));
  const w = Math.min(CARD.w, Math.floor((area.width - 2 * edge + gap) / cols) - gap); // 屏幕小就一起变窄，仍然一样大
  list.forEach((c, i) => { const k = Math.min(i, rows * cols - 1), over = i - k; // 放不下的叠在最后一格上，错开一点
    const col = Math.floor(k / rows), row = k % rows; Object.assign(c, { x: area.x + area.width - edge - (col + 1) * w - col * gap + over * 28, y: area.y + edge + row * (h + gap) + over * 28, w, h }); });
}
/** 大小都还是旧版缺省（用户没调过）才重排；调过的不动 */
export const untouched = (s) => all(s).every((c) => (c.w === 300 || c.w === 340) && c.h === 210);
