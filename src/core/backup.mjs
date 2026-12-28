// 布局、便签、设置的备份。自动：数据目录的 backups 里留最近几份；手动：导出成一个文件，换电脑、重装后再导入。只有我们自己的设置文件，不含桌面上的文件。
import path from 'node:path';
import fs from 'node:fs';
import { CATEGORIES } from './desktop.mjs';

export const KEEP = 10; const EVERY = 20 * 3600000; const NAME = /^state-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)(?:-\d+)?\.json$/; export const MAX_BYTES = 50 * 1024 * 1024;
const two = (n) => String(n).padStart(2, '0'); const stamp = (d) => `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
const bad = (code) => Object.assign(new Error(code), { code });
/** 新的在前 */
export function listBackups(dir) {
  let names = []; try { names = fs.readdirSync(dir); } catch { return []; }
  return names.filter((n) => NAME.test(n)).sort().reverse().map((n) => { const [, y, mo, d, h, mi, s] = NAME.exec(n); return { name: n, at: new Date(+y, mo - 1, +d, +h, +mi, +s).getTime() }; });
}
/** 存一份 data。force：不管上一份多新（升级前、恢复前）；否则离上一份不到 20 小时就不存。返回文件名或 null。写完整了才改成正式名字 */
export function saveBackup(dir, data, { now = new Date(), force = false } = {}) {
  const have = listBackups(dir); if (!force && have.length && Math.abs(now.getTime() - have[0].at) < EVERY) return null;
  fs.mkdirSync(dir, { recursive: true }); let name = `state-${stamp(now)}.json`; for (let i = 2; fs.existsSync(path.join(dir, name)); i++) name = `state-${stamp(now)}-${i}.json`;
  const tmp = path.join(dir, `${name}.tmp`), fd = fs.openSync(tmp, 'w'); try { fs.writeFileSync(fd, JSON.stringify(data)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); } fs.renameSync(tmp, path.join(dir, name));
  for (const b of listBackups(dir).slice(KEEP)) fs.rmSync(path.join(dir, b.name), { force: true }); return name;
}
/** 只认列得出来的名字，界面传不进别的路径 */
export function readBackup(dir, name, version) { if (!listBackups(dir).some((b) => b.name === name)) throw bad('GONE'); return checkState(JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')), version); }

export const toExport = (data, app, now = new Date()) => JSON.stringify({ app: 'deskforgeon', kind: 'backup', appVersion: app, at: now.toISOString(), state: data }, null, 1);
export function parseExport(text, version) {
  let x; try { x = JSON.parse(text); } catch { throw bad('BAD'); } if (x?.app !== 'deskforgeon' || x.kind !== 'backup') throw bad('BAD'); return checkState(x.state, version);
}
/** 样子对不对。错的、比本程序新的都不收，免得恢复完起不来。返回原样的数据 */
export function checkState(s, version) {
  const obj = (o) => !!o && typeof o === 'object' && !Array.isArray(o), str = (v) => typeof v === 'string', list = (l, f) => Array.isArray(l) && l.length <= 5000 && l.every((x) => obj(x) && f(x)); const pos = (c) => ['x', 'y', 'w', 'h'].every((k) => c[k] === undefined || Number.isFinite(c[k]));
  if (!obj(s) || !Number.isInteger(s.version) || s.version < 1) throw bad('BAD'); if (s.version > version) throw bad('NEWER');
  const ok = list(s.boxes, (b) => str(b.id) && [...CATEGORIES, 'folder'].includes(b.category) && (b.category !== 'folder' || str(b.folder)) && pos(b) && (b.groups === undefined || list(b.groups, (g) => str(g.id)))) && s.boxes.length > 0
    && list(s.notes, (n) => str(n.id) && str(n.text) && pos(n) && (n.items === undefined || list(n.items, (i) => str(i.text)))) && obj(s.weather) && pos(s.weather) && (s.weather.cities === undefined || list(s.weather.cities, (c) => str(c.name)))
    && obj(s.clock) && pos(s.clock) && (s.clock.zones === undefined || list(s.clock.zones, (z) => str(z.id)))
    && ['overrides', 'groupOf', 'layouts', 'sysinfo'].every((k) => s[k] === undefined || obj(s[k])) && (s.fx === undefined || (obj(s.fx) && list(s.fx.pairs, (p) => str(p.base) && str(p.quote)))) && (s.dates === undefined || (obj(s.dates) && list(s.dates.items, (i) => str(i.id) && str(i.name)) && (s.dates.sent === undefined || obj(s.dates.sent))))
    && new Set([...s.boxes, ...s.notes].map((c) => c.id)).size === s.boxes.length + s.notes.length;
  if (!ok) throw bad('BAD'); return s;
}
/** 恢复后还听这台电脑的：在线更新的档位和分批号、开机启动办过没有、提示说过没有 */
export const LOCAL = ['update', 'autostartInit', 'toldHide', 'toldPeek'];
export function restored(from, current) { const s = structuredClone(from); for (const k of LOCAL) if (current[k] !== undefined) s[k] = structuredClone(current[k]); else delete s[k]; return s; }
