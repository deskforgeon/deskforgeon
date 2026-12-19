// 日子卡片：倒计时、每年（公历或农历）、每月、每周、正计时，可带时刻（日程，用户 2026-12-19）。只做日期计算，不碰界面和存盘。
// 日期一律用本地日历上的 'YYYY-MM-DD'；内部换成「从 1970-01-01 起的第几天」算差。
// 农历不用浏览器自带的 Intl（ICU 是近似算法，朔在午夜前后的年份会错一天，如 2027、2030 年的春节），用香港天文台对照表压出来的 lunar-data.mjs。
import { LUNAR, TERMS } from './lunar-data.mjs';

export const KINDS = ['once', 'yearly', 'monthly', 'weekly', 'since'];
export const LEADS = [0, 1, 3, 7, 14, 30];
/** 带时刻的提前几分钟提醒 */
export const REMINDS = [0, 5, 10, 15, 30, 60, 120];
export const VIEWS = ['list', 'week', 'month'];
/** 一周从哪天起：auto 按地区（中国、欧洲周一，美国周日……），0 周日、1 周一、6 周六 */
export const WEEK_STARTS = ['auto', '1', '0', '6'];
export const MAX_ITEMS = 50;
/** 第二历法：auto 按界面语言（中文显示农历，其他语言不显示） */
export const CAL2 = ['auto', 'none', 'chinese', 'islamic-umalqura', 'hebrew', 'persian'];
export const DATES = () => ({ show: true, items: [], notify: true, cal2: 'auto', sent: {}, locked: false, view: 'list', weekStart: 'auto', holidays: 'auto' });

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
// ---- 节气、传统节日 ----
/** 那天是第几个节气（0 小寒 … 23 冬至），不是给 null。香港天文台表，北京时间 */
export function solarTerm(iso) { const [y, m, d] = ymd(iso), k = y - TERMS.year; if (k < 0 || (k + 1) * 24 > TERMS.days.length) return null;
  for (const i of [(m - 1) * 2, (m - 1) * 2 + 1]) if (parseInt(TERMS.days[k * 24 + i], 36) === d) return i; return null; }
/** 农历传统节日（不是放假安排，放假看 holidays.mjs）：春节、元宵、端午、七夕、中元、中秋、重阳、腊八、除夕 */
const FEST = { '1-1': 'spring', '1-15': 'lantern', '5-5': 'dragon', '7-7': 'qixi', '7-15': 'ghost', '8-15': 'midautumn', '9-9': 'chongyang', '12-8': 'laba' };
export function lunarFestival(iso) { const x = toLunar(iso); if (!x) return null; if (!x.leap && FEST[`${x.m}-${x.d}`]) return FEST[`${x.m}-${x.d}`];
  const next = toLunar(isoOf(dayNum(iso) + 1)); return next && next.m === 1 && next.d === 1 && !next.leap ? 'eve' : null; }
export const lunarRange = () => { const a = lunarMonths(); return { from: isoOf(a[0].start), to: isoOf(a[a.length - 1].start + a[a.length - 1].len - 1) }; };

// ---- 下一次是哪天 ----
/** 公历每年：2 月 29 日的，平年按惯例过 2 月 28 日 */
const gregAt = (y, m, d) => iso3(y, m, Math.min(d, monthLen(y, m)));
/**
 * 一条日子相对今天：{ date 那天, days 还有几天（负数是已过）, n 第几个（岁数、周年、第几天）, out 超出农历表 }
 * once 一次性；yearly 每年（cal: gregory | chinese，y 可空）；monthly 每月 d 号（小月按月底）；weekly 每周 wd（0 周日 … 6 周六，可多选）；since 从 date 那天起算第几天（那天算第 1 天）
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
  if (it.kind === 'weekly') { const w = (t + 4) % 7; for (let k = 0; k < 7; k++) if (it.wd.includes((w + k) % 7)) return { date: isoOf(t + k), days: k, n: null }; }
  if (it.kind === 'yearly') for (let y = ty; y <= ty + 1; y++) { const date = gregAt(y, it.m, it.d); if (dayNum(date) >= t) return { date, days: dayNum(date) - t, n: it.y ? y - it.y : null }; }
  return { date: null, days: null, n: null, out: true };
}

/** 卡片上的顺序：快到的在前（今天、还有几天），然后正计时，最后是过去了的一次性倒计时（最近过去的在前） */
export function view(items, today) {
  const rows = items.map((it) => { const o = occurrence(it, today); const state = it.kind === 'since' ? (o.days > 0 ? 'future' : 'since') : o.out ? 'out' : o.days < 0 ? 'past' : o.days === 0 ? 'today' : it.lead && o.days <= it.lead ? 'soon' : 'normal'; return { id: it.id, name: it.name, kind: it.kind, cal: it.cal || 'gregory', m: it.m, d: it.d, leap: !!it.leap, wd: it.wd, time: it.time || null, ...o, state }; });
  const rank = (r) => (['today', 'soon', 'normal', 'future'].includes(r.state) ? 0 : r.state === 'since' ? 1 : 2);
  return rows.sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? a.days - b.days : rank(a) === 1 ? b.days - a.days : b.days - a.days) || byTime(a, b) || a.name.localeCompare(b.name));
}

/** 同一天：没有时刻的（整天）在前，然后按时刻 */
const byTime = (a, b) => (a.time ? 1 : 0) - (b.time ? 1 : 0) || String(a.time || '').localeCompare(String(b.time || ''));

/**
 * 日历视图用：from–to（含）之间每一天上有哪些事 → [{ date, id, name, kind, time, n }]，按日子、时刻排。
 * 正计时只标起始那天和每满 100 天（第 100、200……天）
 */
export function between(items, from, to) {
  const a = dayNum(from), b = dayNum(to), out = []; if (b < a || b - a > 400) return out; const [fy] = ymd(from), [ly] = ymd(to);
  const add = (it, date, n = null) => { const k = dayNum(date); if (k >= a && k <= b) out.push({ date, id: it.id, name: it.name, kind: it.kind, time: it.time || null, n }); };
  for (const it of items) {
    if (it.kind === 'once') add(it, it.date);
    else if (it.kind === 'since') { const s = dayNum(it.date); add(it, it.date, 1); for (let k = Math.max(100, Math.ceil((a - s + 1) / 100) * 100); s + k - 1 <= b; k += 100) add(it, isoOf(s + k - 1), k); }
    else if (it.kind === 'weekly') { for (let k = a; k <= b; k++) if (it.wd.includes((k + 4) % 7)) add(it, isoOf(k)); }
    else if (it.kind === 'monthly') { for (let y = fy; y <= ly; y++) for (let m = 1; m <= 12; m++) add(it, gregAt(y, m, it.d)); }
    else if (it.kind === 'yearly' && it.cal === 'chinese') { for (let y = fy - 1; y <= ly; y++) { const date = lunarDate(y, it.m, it.d, it.leap); if (date) add(it, date, it.y ? y - it.y : null); } }
    else if (it.kind === 'yearly') { for (let y = fy; y <= ly; y++) add(it, gregAt(y, it.m, it.d), it.y ? y - it.y : null); }
  }
  return out.sort((x, y) => dayNum(x.date) - dayNum(y.date) || byTime(x, y) || x.name.localeCompare(y.name));
}
/** 'HH:MM' → 当天第几分钟 */
export const minutes = (hm) => { const [h, m] = String(hm).split(':').map(Number); return h * 60 + m; };
export const validTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

export function yearProgress(today) { const [y] = ymd(today); const a = dayNum(iso3(y, 1, 1)), b = dayNum(iso3(y + 1, 1, 1)); return { year: y, pct: Math.floor(((dayNum(today) - a + 1) / (b - a)) * 100) }; }

/**
 * 该发的通知：整天的，当天一次；设了提前几天的，进入提前期后一次（错过了提前那天，只要还没到日子，开机后补一次）。过去了的不补。
 * 带时刻的（日程）：当天到了「时刻 − 提前几分钟」发一次，过了开始时刻 10 分钟还没发（电脑关着、睡着）就不补了；提前几天的照上面
 * now：当天第几分钟（0–1439）
 */
export const LATE = 10;
export function due(items, today, sent = {}, now = 0) {
  const out = []; for (const it of items) { if (it.notify === false || it.kind === 'since') continue; const o = occurrence(it, today); if (o.out || o.days === null || o.days < 0) continue;
    let type = null; if (o.days === 0 && it.time) { const at = minutes(it.time); if (now >= at - (it.remind || 0) && now <= at + LATE) type = 'at'; } else if (o.days === 0) type = 'today'; else if (it.lead && o.days <= it.lead) type = 'lead';
    if (!type) continue; const key = `${it.id}:${o.date}:${type}`; if (!sent[key]) out.push({ key, id: it.id, name: it.name, type, days: o.days, n: o.n, kind: it.kind, time: it.time || null }); }
  return out;
}
/** 记下已发的；只留 60 天内的，免得越存越多 */
export function pruneSent(sent, today) { const t = dayNum(today), out = {}; for (const [k, v] of Object.entries(sent || {})) if (validIso(v) && t - dayNum(v) <= 60) out[k] = v; return out; }

/** 检查、规整界面送来的一条；不合法抛 BAD_ARG */
export function clean(x, today) {
  const bad = () => { throw new Error('BAD_ARG'); }; const int = (v, a, b) => { const n = Number(v); if (!Number.isInteger(n) || n < a || n > b) bad(); return n; };
  const name = String(x?.name ?? '').trim().slice(0, 60); if (!name) bad(); if (!KINDS.includes(x.kind)) bad();
  const it = { id: typeof x.id === 'string' && /^[\w-]{1,40}$/.test(x.id) ? x.id : null, name, kind: x.kind, lead: LEADS.includes(Number(x.lead)) ? Number(x.lead) : 0, notify: x.notify !== false };
  if (x.kind !== 'since' && x.time !== undefined && x.time !== null && x.time !== '') { if (!validTime(x.time)) bad(); it.time = x.time; it.remind = REMINDS.includes(Number(x.remind)) ? Number(x.remind) : 0; }
  if (x.kind === 'once' || x.kind === 'since') { if (!validIso(x.date)) bad(); it.date = x.date; }
  if (x.kind === 'monthly') it.d = int(x.d, 1, 31);
  if (x.kind === 'weekly') { if (!Array.isArray(x.wd)) bad(); it.wd = [...new Set(x.wd.map((v) => int(v, 0, 6)))].sort(); if (!it.wd.length) bad(); it.lead = 0; }
  if (x.kind === 'yearly') { it.cal = x.cal === 'chinese' ? 'chinese' : 'gregory'; it.m = int(x.m, 1, 12); const [ty] = ymd(today);
    if (it.cal === 'chinese') { it.d = int(x.d, 1, 30); it.leap = !!x.leap; } else { it.d = int(x.d, 1, monthLen(2024, it.m)); } // 2024 是闰年：2 月可以填 29
    it.y = x.y === null || x.y === undefined || x.y === '' ? null : int(x.y, 1900, ty); }
  if (x.kind === 'since') it.lead = 0;
  return it;
}
