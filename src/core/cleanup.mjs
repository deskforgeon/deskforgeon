// 清理：扫描 → 预览 → 用户勾选 → 逐个再查一遍再删 → 记录 → 核对。删了不能撤回，所以范围写死、宁可少删。
import path from 'node:path';
import crypto from 'node:crypto';
import { fs } from './fsx.mjs';

const DAY = 86400000;
const real = (p) => fs.promises.realpath(p);
const inside = (root, p) => { const r = path.relative(root, p); return r !== '' && r !== '..' && !r.startsWith('..' + path.sep) && !path.isAbsolute(r); };

/** 能清理的范围只有这些。浏览器只碰缓存目录，不碰 Cookie、历史、密码。 */
export async function targets({ localAppData, temp }) {
  const list = [];
  const t = temp || (localAppData && path.join(localAppData, 'Temp'));
  if (t) list.push({ id: 'temp', dirs: [t], minAgeMs: 7 * DAY });
  if (!localAppData) return list;
  list.push({ id: 'crash', dirs: [path.join(localAppData, 'CrashDumps')], minAgeMs: 7 * DAY });
  for (const [id, proc, ...rel] of [['chrome', 'chrome.exe', 'Google', 'Chrome', 'User Data'], ['edge', 'msedge.exe', 'Microsoft', 'Edge', 'User Data']]) {
    const base = path.join(localAppData, ...rel); let es = [];
    try { es = await fs.promises.readdir(base, { withFileTypes: true }); } catch { continue; } // 没装这个浏览器
    const dirs = es.filter((e) => e.isDirectory() && /^(Default|Profile \d+)$/.test(e.name)).flatMap((e) => ['Cache/Cache_Data', 'Code Cache', 'GPUCache'].map((c) => path.join(base, e.name, ...c.split('/'))));
    if (dirs.length) list.push({ id, dirs, minAgeMs: 0, process: proc });
  }
  return list;
}

async function walk(dir, visit, problems) {
  let es; try { es = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { if (e.code !== 'ENOENT') problems.push({ dir, code: e.code }); return; }
  for (const e of es) {
    const p = path.join(dir, e.name);
    if (e.isSymbolicLink()) continue; // 符号链接、联接点都不跟
    if (e.isDirectory()) await walk(p, visit, problems); else if (e.isFile()) await visit(p);
  }
}
/** 解压出来的文件会保留很老的修改时间，所以看三个时间里最新的 */
const newest = (s) => Math.max(s.mtimeMs, s.ctimeMs, s.birthtimeMs);

export async function scan(list, { now = Date.now(), running = new Set() } = {}) {
  const out = { id: crypto.randomUUID(), targets: [] };
  for (const t of list) {
    const r = { id: t.id, files: [], bytes: 0, recent: 0, problems: [], blocked: t.process && running.has(t.process.toLowerCase()) ? 'APP_RUNNING' : null, process: t.process };
    for (const d of t.dirs) {
      let st; try { st = await fs.promises.lstat(d); } catch { continue; }
      if (!st.isDirectory()) { r.problems.push({ dir: d, code: 'ROOT_IS_LINK' }); continue; }
      const root = await real(d);
      await walk(root, async (p) => {
        let s; try { s = await fs.promises.lstat(p); } catch { return; }
        if (now - newest(s) < t.minAgeMs) { r.recent++; return; }
        r.files.push({ p, root, size: s.size, mtimeMs: s.mtimeMs }); r.bytes += s.size;
      }, r.problems);
    }
    out.targets.push(r);
  }
  return out;
}

/** 只删这次扫描列出的、勾了的那几类；删之前每个文件再查一遍 */
export async function clean(scanned, ids, { journalFile, running = new Set(), onProgress, unlink = (p) => fs.promises.unlink(p) }) {
  const chosen = scanned.targets.filter((t) => ids.includes(t.id));
  const unknown = ids.filter((i) => !scanned.targets.some((t) => t.id === i)); if (unknown.length) throw new Error(`UNKNOWN_TARGET ${unknown.join(',')}`);
  await fs.promises.mkdir(path.dirname(journalFile), { recursive: true });
  const j = await fs.promises.open(journalFile, 'a'); const log = (o) => j.write(JSON.stringify({ t: new Date().toISOString(), ...o }) + '\n');
  const report = { planned: 0, deleted: 0, freed: 0, notDeleted: {}, mismatches: 0, skippedTargets: [] };
  const miss = (code) => { report.notDeleted[code] = (report.notDeleted[code] || 0) + 1; };
  const done = [];
  try {
    for (const t of chosen) {
      if (t.process && running.has(t.process.toLowerCase())) { report.skippedTargets.push({ id: t.id, code: 'APP_RUNNING' }); await log({ kind: 'skip', target: t.id, code: 'APP_RUNNING' }); continue; }
      report.planned += t.files.length;
      await log({ kind: 'intent', target: t.id, files: t.files.map((f) => [f.p, f.size]) });
    }
    await j.sync(); // 先把要删什么落盘，再动手
    let n = 0;
    for (const t of chosen) {
      if (report.skippedTargets.some((s) => s.id === t.id)) continue;
      for (const f of t.files) {
        if (onProgress && ++n % 200 === 0) onProgress(n, report.planned);
        let code = null;
        try {
          const s = await fs.promises.lstat(f.p);
          if (!s.isFile()) code = 'NOT_A_FILE';
          else if (s.size !== f.size || s.mtimeMs !== f.mtimeMs) code = 'CHANGED';
          else if (!inside(f.root, path.join(await real(path.dirname(f.p)), path.basename(f.p)))) code = 'OUTSIDE';
          else await unlink(f.p);
        } catch (e) { code = e.code === 'ENOENT' ? 'ALREADY_GONE' : ['EBUSY', 'EPERM', 'EACCES'].includes(e.code) ? 'IN_USE' : e.code || 'FAILED'; }
        if (code) { miss(code); await log({ kind: 'not-deleted', p: f.p, code }); } else done.push(f);
      }
    }
    // 核对看实况：说删了的，必须真的不在了，才算释放
    for (const f of done) {
      let gone = false; try { await fs.promises.lstat(f.p); } catch (e) { gone = e.code === 'ENOENT'; }
      if (gone) { report.deleted++; report.freed += f.size; } else { report.mismatches++; await log({ kind: 'mismatch', p: f.p }); }
    }
    await log({ kind: 'report', ...report }); await j.sync();
  } finally { await j.close(); }
  return report;
}
