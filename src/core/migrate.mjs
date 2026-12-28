// 旧版本的设置升到当前版本。只补新东西，不丢便签、位置、归属。返回有没有改。
import { presetGroups } from './groups.mjs';
import { arrange, untouched } from './layout.mjs';
export const VERSION = 16;
import { FX } from './fx.mjs';
import { DATES } from './dates.mjs';
export const SYSINFO = () => ({ show: true, gpu: null, net: null });
/** 更新：缺省自动（用户 2026-12-18）；bucket 是分批推送抽的号，只存在本机，不发给任何人 */
export const UPDATE = () => ({ mode: 'auto', bucket: Math.floor(Math.random() * 100), last: null });
export function migrate(s, area) {
  const from = s.version;
  if (s.version < 2) { s.version = 2; s.hideIcons = true; } // 0.1.0 缺省不隐藏；用户 2026-12-17：收纳盒应当替换原来的桌面
  if (s.version < 3) { // 0.2.0：分组、多个城市
    for (const b of s.boxes) { b.groups ??= presetGroups(b.category); b.active ??= null; }
    const { city, data, ...w } = s.weather; s.weather = { ...w, cities: w.cities ?? (city ? [{ id: 'c1', ...city, data: data || null, error: null }] : []), active: w.active ?? (city ? 'c1' : null) }; s.version = 3;
  }
  if (s.version < 4) { if (untouched(s)) arrange(s, area); s.version = 4; } // 0.2.1：卡片统一大小，正好三排（用户 2026-12-17）
  if (s.version < 5) { if (s.lang === 'zh') s.lang = 'zh-CN'; s.version = 5; } // 0.3.1：语言代码按 BCP 47，好让各国的人在 GitHub 上加语言文件
  if (s.version < 6) { // 0.4.0：系统信息卡片（用户 2026-12-18）。放在全新排列时它该在的位置；用户挪过卡片的话可能压在别的上面，能拖开
    const c = { ...SYSINFO() }; const copy = { ...s, boxes: s.boxes.map((b) => ({ ...b })), weather: s.weather && { ...s.weather }, clock: s.clock && { ...s.clock }, notes: s.notes.map((n) => ({ ...n })), sysinfo: c }; arrange(copy, area || { x: 0, y: 0, width: 1920, height: 1040 }); s.sysinfo = c; s.version = 6;
  }
  if (s.version < 7) { s.update ??= UPDATE(); s.version = 7; } // 0.5.0：在线更新
  if (s.version < 8) { for (const x of [...s.boxes, ...s.notes, s.weather, s.clock, s.sysinfo]) if (x) x.locked ??= false; s.version = 8; } // 0.5.1：卡片可以锁定（缺省不锁）
  if (s.version < 9) { // 0.6.0：汇率卡片（用户 2026-12-18）。放法同第 6 版
    const c = FX(); const copy = { ...s, boxes: s.boxes.map((b) => ({ ...b })), weather: s.weather && { ...s.weather }, clock: s.clock && { ...s.clock }, sysinfo: s.sysinfo && { ...s.sysinfo }, notes: s.notes.map((n) => ({ ...n })), fx: c }; arrange(copy, area || { x: 0, y: 0, width: 1920, height: 1040 }); s.fx = c; s.version = 9;
  }
  if (s.version < 10) { // 0.6.0：文档盒的 Markdown 并进文本，加电子书、其他（用户 2026-12-18）。原来拖进 Markdown 组的转到文本组
    for (const b of s.boxes) { if (b.category !== 'docs') continue; const had = b.groups.some((g) => g.id === 'markdown'); b.groups = b.groups.filter((g) => g.id !== 'markdown'); if (had && !b.groups.some((g) => g.id === 'text')) b.groups.push({ id: 'text', title: null });
      for (const id of ['ebook', 'docother']) if (!b.groups.some((g) => g.id === id)) b.groups.push({ id, title: null }); if (b.active === 'markdown') b.active = 'text'; }
    for (const [f, g] of Object.entries(s.groupOf || {})) if (g === 'markdown') s.groupOf[f] = 'text'; s.version = 10;
  }
  if (s.version < 11) { // 0.7.0：日子卡片（用户 2026-12-19）。放法同第 6 版
    const c = DATES(); const copy = { ...s, boxes: s.boxes.map((b) => ({ ...b })), weather: s.weather && { ...s.weather }, clock: s.clock && { ...s.clock }, sysinfo: s.sysinfo && { ...s.sysinfo }, fx: s.fx && { ...s.fx }, notes: s.notes.map((n) => ({ ...n })), dates: c }; arrange(copy, area || { x: 0, y: 0, width: 1920, height: 1040 }); s.dates = c; s.version = 11;
  }
  if (s.version < 12) { // 0.7.0：日子卡片加周、月视图，节假日，一周从哪天起（用户 2026-12-19）
    const c = DATES(); for (const k of ['view', 'weekStart', 'holidays']) if (s.dates[k] === undefined) s.dates[k] = c[k]; s.version = 12;
  }
  if (s.version < 13) { for (const n of s.notes) { n.kind ??= 'text'; n.items ??= []; } s.version = 13; } // 0.7.0：便签可以是待办清单（用户 2026-12-19）；文件夹盒子是新的盒子种类，旧设置不用改
  if (s.version < 14) { s.autostartInit ??= true; s.version = 14; } // 开机启动缺省开（用户 2026-12-19）只给新装的：已经在用的人，开着关着都照旧
  if (s.version < 15) { for (const b of s.boxes) b.hideEmpty ??= false; s.version = 15; } // 空着的盒子可以不显示（用户 2026-12-22），缺省照旧显示
  if (s.version < 16) { s.screenKey ??= null; s.layouts ??= {}; s.dblHide ??= true; s.version = 16; } // 0.9.0：每种屏幕各记一套布局；双击桌面空白处隐藏卡片（缺省开，第一次用时说明）
  return s.version !== from;
}
/** 开机启动缺省开：新装的第一次启动时打开一次，之后只听用户的（关了就一直关着）。set 打开并返回实际是否开着；没开成下次启动再试 */
export function defaultAutostart(s, set) {
  if (s.autostartInit) return false;
  if (set(true)) s.autostartInit = true;
  return s.autostartInit === true;
}
