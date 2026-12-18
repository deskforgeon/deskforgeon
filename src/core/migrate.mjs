// 旧版本的设置升到当前版本。只补新东西，不丢便签、位置、归属。返回有没有改。
import { presetGroups } from './groups.mjs';
import { arrange, untouched } from './layout.mjs';
export const VERSION = 5;
export function migrate(s, area) {
  const from = s.version;
  if (s.version < 2) { s.version = 2; s.hideIcons = true; } // 0.1.0 缺省不隐藏；用户 2026-12-17：收纳盒应当替换原来的桌面
  if (s.version < 3) { // 0.2.0：分组、多个城市
    for (const b of s.boxes) { b.groups ??= presetGroups(b.category); b.active ??= null; }
    const { city, data, ...w } = s.weather; s.weather = { ...w, cities: w.cities ?? (city ? [{ id: 'c1', ...city, data: data || null, error: null }] : []), active: w.active ?? (city ? 'c1' : null) }; s.version = 3;
  }
  if (s.version < 4) { if (untouched(s)) arrange(s, area); s.version = 4; } // 0.2.1：卡片统一大小，正好三排（用户 2026-12-17）
  if (s.version < 5) { if (s.lang === 'zh') s.lang = 'zh-CN'; s.version = 5; } // 0.3.1：语言代码按 BCP 47，好让各国的人在 GitHub 上加语言文件
  return s.version !== from;
}
