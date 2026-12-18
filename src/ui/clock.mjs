// 世界时间：只用系统自带的时区数据，不联网。夏令时由时区数据决定，不存固定偏移。城市名在 src/locales/ 的语言文件里。
import { cityName, cityNames } from './i18n.mjs';
export const CITIES = [['beijing', 'Asia/Shanghai'], ['hongkong', 'Asia/Hong_Kong'], ['taipei', 'Asia/Taipei'], ['tokyo', 'Asia/Tokyo'], ['seoul', 'Asia/Seoul'], ['singapore', 'Asia/Singapore'], ['kualalumpur', 'Asia/Kuala_Lumpur'], ['bangkok', 'Asia/Bangkok'], ['hanoi', 'Asia/Ho_Chi_Minh'], ['jakarta', 'Asia/Jakarta'], ['manila', 'Asia/Manila'], ['newdelhi', 'Asia/Kolkata'], ['dubai', 'Asia/Dubai'], ['riyadh', 'Asia/Riyadh'], ['istanbul', 'Europe/Istanbul'], ['moscow', 'Europe/Moscow'], ['cairo', 'Africa/Cairo'], ['johannesburg', 'Africa/Johannesburg'], ['lagos', 'Africa/Lagos'], ['athens', 'Europe/Athens'], ['berlin', 'Europe/Berlin'], ['paris', 'Europe/Paris'], ['madrid', 'Europe/Madrid'], ['rome', 'Europe/Rome'], ['zurich', 'Europe/Zurich'], ['amsterdam', 'Europe/Amsterdam'], ['stockholm', 'Europe/Stockholm'], ['london', 'Europe/London'], ['saopaulo', 'America/Sao_Paulo'], ['buenosaires', 'America/Argentina/Buenos_Aires'], ['newyork', 'America/New_York'], ['washington', 'America/New_York'], ['toronto', 'America/Toronto'], ['chicago', 'America/Chicago'], ['mexicocity', 'America/Mexico_City'], ['denver', 'America/Denver'], ['losangeles', 'America/Los_Angeles'], ['sanfrancisco', 'America/Los_Angeles'], ['seattle', 'America/Los_Angeles'], ['vancouver', 'America/Vancouver'], ['honolulu', 'Pacific/Honolulu'], ['sydney', 'Australia/Sydney'], ['melbourne', 'Australia/Melbourne'], ['auckland', 'Pacific/Auckland']]
  .map(([key, tz]) => ({ key, tz }));
const flat = (s) => s.normalize('NFD').replace(/[\u0300-\u036f\s]/g, '').toLowerCase();
export function findCities(text) { const q = flat(text); return q ? CITIES.filter((c) => cityNames(c.key).some((n) => flat(n).includes(q))).slice(0, 6) : []; }
/** 搜来的名字有时不是这门语言惯用的写法（简体界面搜到「倫敦」）。搜的正好是内置城市、第一条结果时区也对得上，就用内置的名字 */
export function tidyNames(list, text, lang) { const c = CITIES.find((x) => cityNames(x.key).some((n) => flat(n) === flat(text))); return c && list[0]?.tz === c.tz ? [{ ...list[0], name: cityName(c.key, lang) }, ...list.slice(1)] : list; }
export const validTz = (tz) => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return typeof tz === 'string' && tz.length > 0; } catch { return false; } };
/** 内置城市跟着界面语言走；搜来的用搜到的名字；tz 为 null 是本机 */
export const zoneName = (z, lang, local) => (z.tz === null ? local : (CITIES.some((c) => c.key === z.key) ? cityName(z.key, lang) : z.name));

function wall(tz, now) { // 那个时区墙上的钟，当成 UTC 毫秒
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz || undefined, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(now).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
}
/** time：HH:MM；day：和本机差几天（-1、0、1）；diff：和本机差多少分钟 */
export function clockAt(tz, now = Date.now(), localTz = null) {
  const a = wall(tz, now), b = wall(localTz, now); return { time: new Date(a).toISOString().slice(11, 16), hour: new Date(a).getUTCHours(), day: Math.floor(a / 864e5) - Math.floor(b / 864e5), diff: Math.round((a - b) / 60000) };
}
export const diffText = (min) => { const m = Math.abs(min); return `${min < 0 ? '−' : '+'}${Math.floor(m / 60)}${m % 60 ? ':' + String(m % 60).padStart(2, '0') : ''}`; };
