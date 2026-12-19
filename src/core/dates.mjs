// 日子卡片：倒计时、每年（公历或农历）、每月、正计时。只做日期计算，不碰界面和存盘。
// 日期一律用本地日历上的 'YYYY-MM-DD'；内部换成「从 1970-01-01 起的第几天」算差。
// 农历不用浏览器自带的 Intl（ICU 是近似算法，朔在午夜前后的年份会错一天，如 2027、2030 年的春节），用香港天文台对照表压出来的 lunar-data.mjs。
import { LUNAR } from './lunar-data.mjs';

export const KINDS = ['once', 'yearly', 'monthly', 'since'];
export const LEADS = [0, 1, 3, 7, 14, 30];
export const MAX_ITEMS = 50;
/** 第二历法：auto 按界面语言（中文显示农历，其他语言不显示） */
export const CAL2 = ['auto', 'none', 'chinese', 'islamic-umalqura', 'hebrew', 'persian'];
export const DATES = () => ({ show: true, items: [], notify: true, cal2: 'auto', sent: {}, locked: false });

const DAY = 86400000;
export const dayNum = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / DAY); };
export const isoOf = (n) => new Date(n * DAY).toISOString().slice(0, 10);
export const localIso = (t = new Date()) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
const ymd = (iso) => iso.split('-').map(Number);
const iso3 = (y, m, d) => `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
export const monthLen = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export const validIso = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && isoOf(dayNum(s)) === s;

// ---- 农历 ----
let months = null; // [{ start（第几天）, len, y（农历年，按正月所在的公历年记）, m, leap }]
export function lunarMonths() {
  if (months) return months; months = []; let start = dayNum(LUNAR.start), bit = 0;
  const bits = [...LUNAR.lens].map((c) => parseInt(c, 16).toString(2).padStart(4, '0')).join('');
  for (let i = 0; i < LUNAR.leaps.length; i++) { const y = LUNAR.year + i, leap = parseInt(LUNAR.leaps[i], 16);
    for (let m = 1; m <= 12; m++) for (const lp of leap === m ? [false, true] : [false]) { if (bit >= LUNAR.count) return months; const len = bits[bit++] === '1' ? 30 : 29; months.push({ start, len, y, m, leap: lp }); start += len; } }
  return months;
}
const findMonth = (n) => { const a = lunarMonths(); let lo = 0, hi = a.length - 1; if (!a.length || n < a[0].start || n >= a[hi].start + a[hi].len) return null; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (a[mid].start <= n) lo = mid; else hi = mid - 1; } return a[lo]; };
/** 公历 → 农历 { y, m, d, leap }；超出表的范围给 null */
export function toLunar(iso) { const n = dayNum(iso), x = findMonth(n); return x && { y: x.y, m: x.m, d: n - x.start + 1, leap: x.leap }; }
/** 农历某年某月某日落在哪天。按惯例：闰月出生的，那年没有这个闰月就过同名的普通月；小月没有三十就过廿九 */
export function lunarDate(y, m, d, leap = false) {
  const a = lunarMonths(); const pick = (lp) => a.find((x) => x.y === y && x.m === m && x.leap === lp); const x = (leap && pick(true)) || pick(false); if (!x) return null;
  return isoOf(x.start + Math.min(d, x.len) - 1);
}
export const lunarRange = () => { const a = lunarMonths(); return { from: isoOf(a[0].start), to: isoOf(a[a.length - 1].start + a[a.length - 1].len - 1) }; };

// ---- 下一次是哪天 ----
/** 公历每年：2 月 29 日的，平年按惯例过 2 月 28 日 */
const gregAt = (y, m, d) => iso3(y, m, Math.min(d, monthLen(y, m)));
/**
 * 一条日子相对今天：{ date 那天, days 还有几天（负数是已过）, n 第几个（岁数、周年、第几天）, out 超出农历表 }
 * once 一次性；yearly 每年（cal: gregory | chinese，y 可空）；monthly 每月 d 号（小月按月底）；since 从 date 那天起算第几天（那天算第 1 天）
 */
export function occurrence(it, today) {
  const t = dayNum(today), [ty] = ymd(today);
  if (it.kind === 'once') { const n = dayNum(it.date); return { date: it.date, days: n - t, n: null }; }
  if (it.kind === 'since') { const n = dayNum(it.date); return { date: it.date, days: n - t, n: t - n + 1 }; }
  if (it.kind === 'monthly') { const [, tm] = ymd(today); for (let k = 0; k < 2; k++) { const y = ty + Math.floor((tm - 1 + k) / 12), m = ((tm - 1 + k) % 12) + 1, date = gregAt(y, m, it.d); if (dayNum(date) >= t) return { date, days: dayNum(date) - t, n: null }; } }
  if (it.kind === 'yearly' && it.cal === 'chinese') {
    const now = toLunar(today); if (!now) return { date: null, days: null, n: null, out: true };
    for (let y = now.y - 1; y <= now.y + 1; y++) { const date = lunarDate(y, it.m, it.d, it.leap); if (date && dayNum(date) >= t) return { date, days: dayNum(date) - t, n: it.y ? y - it.y : null }; }
    return { date: null, days: null, n: null, out: true };
  }
  if (it.kind === 'yearly') for (let y = ty; y <= ty + 1; y++) { const date = gregAt(y, it.m, it.d); if (dayNum(date) >= t) return { date, days: dayNum(date) - t, n: it.y ? y - it.y : null }; }
  return { date: null, days: null, n: null, out: true };
}

/** 卡片上的顺序：快到的在前（今天、还有几天），然后正计时，最后是过去了的一次性倒计时（最近过去的在前） */
export function view(items, today) {
  const rows = items.map((it) => { const o = occurrence(it, today); const state = it.kind === 'since' ? (o.days > 0 ? 'future' : 'since') : o.out ? 'out' : o.days < 0 ? 'past' : o.days === 0 ? 'today' : it.lead && o.days <= it.lead ? 'soon' : 'normal'; return { id: it.id, name: it.name, kind: it.kind, cal: it.cal || 'gregory', m: it.m, d: it.d, leap: !!it.leap, ...o, state }; });
  const rank = (r) => (['today', 'soon', 'normal', 'future'].includes(r.state) ? 0 : r.state === 'since' ? 1 : 2);
  return rows.sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? a.days - b.days : rank(a) === 1 ? b.days - a.days : b.days - a.days) || a.name.localeCompare(b.name));
}

export function yearProgress(today) { const [y] = ymd(today); const a = dayNum(iso3(y, 1, 1)), b = dayNum(iso3(y + 1, 1, 1)); return { year: y, pct: Math.floor(((dayNum(today) - a + 1) / (b - a)) * 100) }; }

/** 该发的通知：当天一次；设了提前几天的，进入提前期后一次（错过了提前那天，只要还没到日子，开机后补一次）。过去了的不补 */
export function due(items, today, sent = {}) {
  const out = []; for (const it of items) { if (it.notify === false || it.kind === 'since') continue; const o = occurrence(it, today); if (o.out || o.days === null || o.days < 0) continue;
    const type = o.days === 0 ? 'today' : it.lead && o.days <= it.lead ? 'lead' : null; if (!type) continue; const key = `${it.id}:${o.date}:${type}`; if (!sent[key]) out.push({ key, id: it.id, name: it.name, type, days: o.days, n: o.n, kind: it.kind }); }
  return out;
}
/** 记下已发的；只留 60 天内的，免得越存越多 */
export function pruneSent(sent, today) { const t = dayNum(today), out = {}; for (const [k, v] of Object.entries(sent || {})) if (validIso(v) && t - dayNum(v) <= 60) out[k] = v; return out; }

/** 检查、规整界面送来的一条；不合法抛 BAD_ARG */
export function clean(x, today) {
  const bad = () => { throw new Error('BAD_ARG'); }; const int = (v, a, b) => { const n = Number(v); if (!Number.isInteger(n) || n < a || n > b) bad(); return n; };
  const name = String(x?.name ?? '').trim().slice(0, 60); if (!name) bad(); if (!KINDS.includes(x.kind)) bad();
  const it = { id: typeof x.id === 'string' && /^[\w-]{1,40}$/.test(x.id) ? x.id : null, name, kind: x.kind, lead: LEADS.includes(Number(x.lead)) ? Number(x.lead) : 0, notify: x.notify !== false };
  if (x.kind === 'once' || x.kind === 'since') { if (!validIso(x.date)) bad(); it.date = x.date; }
  if (x.kind === 'monthly') it.d = int(x.d, 1, 31);
  if (x.kind === 'yearly') { it.cal = x.cal === 'chinese' ? 'chinese' : 'gregory'; it.m = int(x.m, 1, 12); const [ty] = ymd(today);
    if (it.cal === 'chinese') { it.d = int(x.d, 1, 30); it.leap = !!x.leap; } else { it.d = int(x.d, 1, monthLen(2024, it.m)); } // 2024 是闰年：2 月可以填 29
    it.y = x.y === null || x.y === undefined || x.y === '' ? null : int(x.y, 1900, ty); }
  if (x.kind === 'since') it.lead = 0;
  return it;
}
