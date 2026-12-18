// 汇率：欧洲央行（ECB）每日参考汇率（用户 2026-12-18：先用每日参考价，不做实时；要看 7 天、30 天、半年、1 年的走势）。
// ECB 给的是 1 欧元兑各币种；别的币对由两个数相除算出（界面上说明是换算的）。数据只供参考，ECB 不建议用于交易。
// 直连 ECB 的数据接口，不建中转（和天气一样）。第一次取一年（全部币种约 430 KB），之后只取上次之后的几天（几 KB）；没有新数据时接口回 200 和空内容。
export const SOURCE = {
  api: 'https://data-api.ecb.europa.eu/service/data/EXR/D..EUR.SP00.A',
  link: 'https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html',
};
export const RANGES = { '7': 7, '30': 30, '182': 182, '365': 365 }; // 天数，按日历往回数
export const KEEP_DAYS = 400; export const MAX_PAIRS = 8;
export const PAIRS = () => [{ id: 'p1', base: 'USD', quote: 'CNY' }, { id: 'p2', base: 'EUR', quote: 'CNY' }]; // 用户 2026-12-18 定的缺省
export const FX = () => ({ show: true, pairs: PAIRS(), range: '30', locked: false });
const DAY = 864e5; const iso = (ms) => new Date(ms).toISOString().slice(0, 10);

/** ECB 数据接口的 csvdata（detail=dataonly）→ { 日期: { 币种: 数 } }。表头不对、数不对就抛错，不收半截数据 */
export function parseCsv(text) {
  const out = {}; if (!text.trim()) return out;
  const lines = text.trim().split(/\r?\n/); const head = lines[0].split(','); const ci = head.indexOf('CURRENCY'), di = head.indexOf('TIME_PERIOD'), vi = head.indexOf('OBS_VALUE'), ki = head.indexOf('CURRENCY_DENOM');
  if (ci < 0 || di < 0 || vi < 0 || ki < 0) throw new Error('BAD_DATA');
  for (const l of lines.slice(1)) {
    const f = l.split(','); if (f[ki] !== 'EUR') continue; if (f[vi] === '' || f[vi] === 'NaN') continue; // 个别币种某天没报价
    const v = Number(f[vi]), d = f[di]; if (!/^[A-Z]{3}$/.test(f[ci]) || !/^\d{4}-\d{2}-\d{2}$/.test(d) || !(v > 0)) throw new Error('BAD_DATA');
    (out[d] ??= {})[f[ci]] = v;
  }
  return out;
}
/** 并进已有的历史，只留最近 KEEP_DAYS 天 */
export function merge(hist, add, now = Date.now()) {
  const all = { ...(hist || {}), ...add }; const from = iso(now - KEEP_DAYS * DAY);
  return Object.fromEntries(Object.keys(all).filter((d) => d >= from).sort().map((d) => [d, all[d]]));
}
export const latestDate = (hist) => Object.keys(hist || {}).sort().pop() || null;
/** 下一次从哪天取起：有历史就从最后一天的下一天，没有（或太旧）就取一年 */
export function startFrom(hist, now = Date.now()) {
  const last = latestDate(hist), yearAgo = iso(now - 370 * DAY);
  return last && last > yearAgo ? iso(Date.parse(last) + DAY) : yearAgo;
}
export const fxUrl = (base, start) => `${base}?${new URLSearchParams({ startPeriod: start, format: 'csvdata', detail: 'dataonly' })}`;
/** 取一次：返回 { hist, added, error }。失败不动旧数据 */
export async function refresh(fetchFn, hist, { now = Date.now(), base = SOURCE.api } = {}) {
  try {
    const r = await fetchFn(fxUrl(base, startFrom(hist, now)), { headers: { accept: 'text/csv' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const add = parseCsv(await r.text()); return { hist: merge(hist, add, now), added: Object.keys(add).length, error: null };
  } catch (e) { return { hist: hist || {}, added: 0, error: String(e?.message || e) }; }
}
/** 1 base = ? quote（某一天的 ECB 报价里，欧元本身算 1） */
export function cross(day, base, quote) {
  const r = (c) => (c === 'EUR' ? 1 : day?.[c]); const a = r(base), b = r(quote);
  return a > 0 && b > 0 ? b / a : null;
}
/** 能选的币种：最近一天有报价的，加上欧元 */
export const currencies = (hist) => ['EUR', ...Object.keys(hist?.[latestDate(hist)] || {})].sort();
/** 一个币对在某个区间里的数：[{ d, v }]，从旧到新 */
export function series(hist, base, quote, days) {
  const last = latestDate(hist); if (!last) return []; const from = iso(Date.parse(last) - days * DAY);
  return Object.keys(hist).filter((d) => d > from).sort().map((d) => ({ d, v: cross(hist[d], base, quote) })).filter((p) => p.v !== null);
}
/** 卡片要的：每个币对的最新值、比上一个报价日的涨跌、区间内的走势与高低 */
export function view(hist, pairs, range) {
  const days = RANGES[range] || 30;
  return pairs.map((p) => {
    const s = series(hist, p.base, p.quote, days); const all = series(hist, p.base, p.quote, 10); const now = all.at(-1), prev = all.at(-2);
    const vals = s.map((x) => x.v);
    return { id: p.id, base: p.base, quote: p.quote, derived: p.base !== 'EUR', date: now?.d ?? null, value: now?.v ?? null, change: now && prev ? (now.v / prev.v - 1) * 100 : null, points: s, min: vals.length ? Math.min(...vals) : null, max: vals.length ? Math.max(...vals) : null };
  });
}
/** 走势线的点（按区间内的高低缩放，不从 0 起：汇率一天变化很小，从 0 起就是一条直线） */
export function line(values, w, h, pad = 2) {
  if (values.length < 2) return ''; const lo = Math.min(...values), hi = Math.max(...values), span = hi - lo || 1, step = w / (values.length - 1);
  return values.map((v, i) => `${(i * step).toFixed(1)},${(pad + (1 - (v - lo) / span) * (h - 2 * pad)).toFixed(1)}`).join(' ');
}
/** 位数：大于 100 的两位，大于 1 的四位，更小的六位（日元兑人民币这类） */
export const digits = (v) => (v >= 100 ? 2 : v >= 1 ? 4 : 6);
