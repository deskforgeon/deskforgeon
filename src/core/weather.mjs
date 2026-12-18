// 天气。数据源是可换的：open-meteo 的免费接口只许非商业使用，只用于开发；发布前必须换（scripts/release-check.mjs 拦着）。
export const PROVIDER = { id: 'open-meteo-free', commercialUse: false, attribution: 'Weather data by Open-Meteo.com (CC BY 4.0)', link: 'https://open-meteo.com/' };
const KIND = [[0, 'clear'], [2, 'partly'], [3, 'cloudy'], [48, 'fog'], [57, 'drizzle'], [67, 'rain'], [77, 'snow'], [82, 'rain'], [86, 'snow'], [99, 'storm']];
export const kindOf = (code) => (Number.isFinite(code) ? (KIND.find(([max]) => code <= max) || [0, 'unknown'])[1] : 'unknown');

async function getJson(fetchFn, url) {
  const r = await fetchFn(url, { signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
export async function searchCity(fetchFn, name, lang) {
  const q = new URLSearchParams({ name, count: '6', language: String(lang || 'en').toLowerCase().split('-')[0], format: 'json' });
  const d = await getJson(fetchFn, `https://geocoding-api.open-meteo.com/v1/search?${q}`);
  return (d.results || []).map((x) => ({ name: x.name, region: [x.admin1, x.country].filter(Boolean).join(', '), lat: Number(x.latitude.toFixed(2)), lon: Number(x.longitude.toFixed(2)), tz: x.timezone || null }));
}
const num = (x) => typeof x === 'number' && Number.isFinite(x);
/** 源给的数据先查一遍再用：缺字段、不是数、几天的数组长短不齐，都算失败（BAD_DATA），不拿它盖掉手上的好数据。
 *  某一天的天气码可以缺（显示「未知」），温度、湿度、风不能缺 */
export function checkForecast(d) {
  const c = d?.current, y = d?.daily, n = Array.isArray(y?.time) ? y.time.length : 0;
  const ok = c && num(c.temperature_2m) && num(c.weather_code) && num(c.relative_humidity_2m) && num(c.wind_speed_10m) && n >= 4
    && y.time.every((t) => typeof t === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t))
    && ['temperature_2m_max', 'temperature_2m_min'].every((k) => Array.isArray(y[k]) && y[k].length === n && y[k].every(num))
    && Array.isArray(y.weather_code) && y.weather_code.length === n && y.weather_code.every((x) => x === null || num(x));
  if (!ok) throw new Error('BAD_DATA');
  return d;
}
/** 同一个城市同时只发一个请求：定时刷新、加城市、点重试撞在一起时，后来的等前一个的结果 */
export function singleFlight() {
  const busy = new Map();
  return (key, f) => { if (busy.has(key)) return busy.get(key); const p = Promise.resolve().then(f).finally(() => busy.delete(key)); busy.set(key, p); return p; };
}
export async function forecast(fetchFn, { lat, lon }) {
  const q = new URLSearchParams({ latitude: lat, longitude: lon, current: 'temperature_2m,weather_code,relative_humidity_2m,wind_speed_10m', daily: 'weather_code,temperature_2m_max,temperature_2m_min', timezone: 'auto', forecast_days: '4' });
  const d = checkForecast(await getJson(fetchFn, `https://api.open-meteo.com/v1/forecast?${q}`));
  const c = d.current, y = d.daily;
  return { at: Date.now(), temp: c.temperature_2m, kind: kindOf(c.weather_code), humidity: c.relative_humidity_2m, wind: c.wind_speed_10m, days: y.time.map((t, i) => ({ date: t, kind: kindOf(y.weather_code[i]), max: y.temperature_2m_max[i], min: y.temperature_2m_min[i] })) };
}
/** 失败不清掉上次的数据，但带上错误，界面要显示是旧的 */
export async function refresh(fetchFn, city, previous) {
  try { return { data: await forecast(fetchFn, city), error: null }; } catch (e) { return { data: previous || null, error: String(e?.message || e) }; }
}
