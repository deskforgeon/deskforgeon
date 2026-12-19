// 法定节假日（用户 2026-12-19：从设计上就不止中国，先做中国、美国、意大利）。只做日期计算，名字在语言文件 hol_<地区>_<编号>。
// 每个地区一个函数：year → [{ date, id, off（放假）, work（调休上班）, observed（周末的节日挪到工作日放） }]。
// 美国、意大利按法律里的规则算，任何一年都能算；中国每年由国务院办公厅发通知（放假和调休），只能逐年写进表，表外的年份不显示、界面上写明「数据截至」。
import { dayNum, isoOf, monthLen } from './dates.mjs';

export const REGIONS = ['auto', 'none', 'CN', 'US', 'IT'];
const iso3 = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const wd = (iso) => (dayNum(iso) + 4) % 7; // 0 周日
/** 某月第 n 个星期几（n = -1 是最后一个） */
function nth(y, m, w, n) {
  if (n > 0) { const first = iso3(y, m, 1); return isoOf(dayNum(first) + ((w - wd(first) + 7) % 7) + (n - 1) * 7); }
  const last = iso3(y, m, monthLen(y, m)); return isoOf(dayNum(last) - ((wd(last) - w + 7) % 7));
}
/** 西方教会的复活节（公历，Meeus/Jones/Butcher 算法） */
export function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1;
  return iso3(y, mo, da);
}

/**
 * 美国联邦假日：5 U.S.C. 6103。落在周六的提前到周五放、周日的挪到周一（联邦雇员的规则，Executive Order 11582）；
 * 六月节从 2021 年起。各州另有自己的假日，不算。
 */
function US(y) {
  const out = []; const fixed = (id, m, d, from = 0) => { if (y < from) return; const date = iso3(y, m, d); out.push({ date, id, off: true }); const w = wd(date);
    if (w === 6) out.push({ date: isoOf(dayNum(date) - 1), id, off: true, observed: true }); if (w === 0) out.push({ date: isoOf(dayNum(date) + 1), id, off: true, observed: true }); };
  const rule = (id, m, w, n) => out.push({ date: nth(y, m, w, n), id, off: true });
  fixed('newyear', 1, 1); rule('mlk', 1, 1, 3); rule('washington', 2, 1, 3); rule('memorial', 5, 1, -1); fixed('juneteenth', 6, 19, 2021); fixed('independence', 7, 4);
  rule('labor', 9, 1, 1); rule('columbus', 10, 1, 2); fixed('veterans', 11, 11); rule('thanksgiving', 11, 4, 4); fixed('christmas', 12, 25);
  // 下一年的元旦落在周六时，挪到这一年的 12 月 31 日
  if (wd(iso3(y + 1, 1, 1)) === 6) out.push({ date: iso3(y, 12, 31), id: 'newyear', off: true, observed: true });
  return out.filter((h) => h.date.startsWith(String(y)));
}

/**
 * 意大利全国性节假日：Legge 260/1949（及后来的修改）、DPR 792/1985；10 月 4 日圣方济各从 2026 年起是全国节日（Legge 151/2025）。
 * 落在周末不挪。复活节是星期日，复活节星期一放假。各城市的守护圣人节不算。
 */
function IT(y) {
  const f = (id, m, d) => ({ date: iso3(y, m, d), id, off: true }); const e = easter(y);
  const out = [f('capodanno', 1, 1), f('epifania', 1, 6), { date: e, id: 'pasqua', off: true }, { date: isoOf(dayNum(e) + 1), id: 'pasquetta', off: true }, f('liberazione', 4, 25), f('lavoro', 5, 1), f('repubblica', 6, 2),
    f('ferragosto', 8, 15), f('ognissanti', 11, 1), f('immacolata', 12, 8), f('natale', 12, 25), f('stefano', 12, 26)];
  if (y >= 2026) out.push(f('francesco', 10, 4));
  return out;
}

/**
 * 中国：国务院办公厅每年的《关于 XXXX 年部分节假日安排的通知》原文。新一年的通知一般 11 月发，发了再加一年。
 * 2026：2025-11-04 发（新华网受权发布）；2027：国办发明电〔2026〕10 号，2026-11-05 发（中国政府网）。
 * 每条：[编号, 放假起, 放假止, 调休上班日…]
 */
const CN_TABLE = {
  2026: [['newyear', '01-01', '01-03', '01-04'], ['spring', '02-15', '02-23', '02-14', '02-28'], ['qingming', '04-04', '04-06'], ['labor', '05-01', '05-05', '05-09'], ['dragon', '06-19', '06-21'], ['midautumn', '09-25', '09-27'], ['national', '10-01', '10-07', '09-20', '10-10']],
  2027: [['newyear', '01-01', '01-03'], ['spring', '02-05', '02-13', '01-31', '02-14'], ['qingming', '04-03', '04-05'], ['labor', '05-01', '05-05', '05-08'], ['dragon', '06-09', '06-09'], ['midautumn', '09-15', '09-15'], ['national', '10-01', '10-07', '09-26', '10-09']],
};
export const CN_YEARS = Object.keys(CN_TABLE).map(Number);
function CN(y) {
  const t = CN_TABLE[y]; if (!t) return []; const out = [];
  for (const [id, a, b, ...work] of t) { for (let k = dayNum(`${y}-${a}`); k <= dayNum(`${y}-${b}`); k++) out.push({ date: isoOf(k), id, off: true }); for (const w of work) out.push({ date: `${y}-${w}`, id, work: true }); }
  return out;
}

const FN = { CN, US, IT };
/** 能覆盖哪些年：null 是任何一年都能算 */
export const coverage = (region) => (region === 'CN' ? { from: Math.min(...CN_YEARS), to: Math.max(...CN_YEARS) } : null);
/** 地区按系统的国家或地区给（Electron app.getLocaleCountryCode），我们没有的地区不显示 */
export const resolve = (region, country) => (region === 'auto' ? (FN[String(country || '').toUpperCase()] ? String(country).toUpperCase() : 'none') : FN[region] ? region : 'none');
/** from–to（含）之间的节假日：Map 日子 → [{ id, off, work, observed }] */
export function holidays(region, from, to) {
  const m = new Map(); const fn = FN[region]; if (!fn) return m; const a = dayNum(from), b = dayNum(to);
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) for (const h of fn(y)) { const k = dayNum(h.date); if (k < a || k > b) continue; const { date, ...rest } = h; if (!m.has(date)) m.set(date, []); m.get(date).push(rest); }
  return new Map([...m].sort(([a], [b]) => (a < b ? -1 : 1)));
}
/** 语言文件里的名字键 */
export const holKey = (region, id) => `hol_${region}_${id}`;
