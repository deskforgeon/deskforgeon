// 界面文字从 src/locales/ 的语言文件来。一个词这门语言没有就用英文，英文也没有就显示键名。
// 卡片和面板是沙盒窗口，语言文件由 preload 交过来（window.dfg.locales）；主进程和测试直接读目录。
const LOCALES = globalThis.dfg?.locales ?? (await import('../locales/index.mjs')).LOCALES;
export { LOCALES };

export const STR = Object.fromEntries(Object.entries(LOCALES).map(([k, v]) => [k, v.strings]));
/** 可选的语言，按英文名排序；name 是这门语言自己的写法 */
export const LANGS = Object.entries(LOCALES).map(([id, v]) => ({ id, name: v._meta.name, english: v._meta.english })).sort((a, b) => a.english.localeCompare(b.english));
const base = (x) => String(x || '').toLowerCase().split(/[-_]/)[0];
/** 系统或设置里的语言代码 → 我们有的那份：先找一模一样的，再找同一语种的（zh-TW 没有就用 zh-CN），都没有用英文 */
export function pickLang(want) {
  const w = String(want || '').replace('_', '-').toLowerCase(), ids = Object.keys(LOCALES);
  return ids.find((id) => id.toLowerCase() === w) || ids.find((id) => id.toLowerCase() === base(w)) || ids.find((id) => base(id) === base(w)) || 'en';
}
export const tr = (lang) => { const s = LOCALES[pickLang(lang)].strings; return (k, v = {}) => (s[k] ?? LOCALES.en.strings[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => v[n] ?? ''); };
/** 内置城市在这门语言里的名字 */
export const cityName = (key, lang) => LOCALES[pickLang(lang)].cities?.[key] ?? LOCALES.en.cities[key];
/** 一个城市在所有语言里的名字，搜索用 */
export const cityNames = (key) => [...new Set(Object.values(LOCALES).map((l) => l.cities?.[key]).filter(Boolean))];
/** 给 Intl 的日期、星期格式用 */
export const intlTag = (lang) => pickLang(lang);
export const size = (b) => { const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (b >= 1024 && i < 4) { b /= 1024; i++; } return `${i && b < 100 ? b.toFixed(1) : Math.round(b)} ${u[i]}`; };
