// 清理：扫描 → 预览 → 用户勾选 → 逐个再查一遍再删 → 记录 → 核对。删了不能撤回，所以范围写死、宁可少删。
import path from 'node:path';
import crypto from 'node:crypto';
import { fs } from './fsx.mjs';

const DAY = 86400000;
const real = (p) => fs.promises.realpath(p);
const inside = (root, p) => { const r = path.relative(root, p); return r !== '' && r !== '..' && !r.startsWith('..' + path.sep) && !path.isAbsolute(r); };

/** Chromium 内核（浏览器、Electron 程序）每个配置文件夹里可以重新生成的缓存；同级的 Cookie、History、Login Data、Local Storage、Service Worker 不碰 */
const CHROMIUM = ['Cache', 'Code Cache', 'GPUCache', 'DawnGraphiteCache', 'DawnWebGPUCache'];
const SHARED = ['ShaderCache', 'GrShaderCache', 'GraphiteDawnCache']; // 浏览器几个配置文件夹共用的
const BROWSERS = [['chrome', ['chrome.exe'], [['Google', 'Chrome', 'User Data']]], ['edge', ['msedge.exe'], [['Microsoft', 'Edge', 'User Data']]], ['brave', ['brave.exe'], [['BraveSoftware', 'Brave-Browser', 'User Data'], ['BraveSoftware', 'Brave-Browser-Nightly', 'User Data']]], ['vivaldi', ['vivaldi.exe'], [['Vivaldi', 'User Data']]]];
const APPS = [['discord', 'chat', ['discord.exe'], 'discord', ['logs']], ['slack', 'chat', ['slack.exe'], 'Slack', ['logs']], ['obsidian', 'chat', ['obsidian.exe'], 'obsidian', []],
  ['vscode', 'dev', ['code.exe'], 'Code', ['CachedData', 'CachedExtensionVSIXs', 'logs']], ['cursor', 'dev', ['cursor.exe'], 'Cursor', ['CachedData', 'CachedExtensionVSIXs', 'logs']], ['trae', 'dev', ['trae.exe', 'trae cn.exe'], 'Trae', ['CachedData', 'CachedExtensionVSIXs', 'logs']]];
const subdirs = async (d) => { try { return (await fs.promises.readdir(d, { withFileTypes: true })).filter((e) => e.isDirectory() && !e.isSymbolicLink()).map((e) => e.name); } catch { return []; } };
const isDir = async (d) => { try { return (await fs.promises.lstat(d)).isDirectory(); } catch { return false; } };

/** 能清理的范围只有这些，都在当前用户自己的 AppData 里，不用管理员。只写核实过目录结构的软件；没装的不列。on：缺省勾不勾 */
export async function targets({ localAppData: L, appData: R, temp }) {
  const list = []; const add = async (id, group, dirs, o = {}) => { const ds = []; for (const d of dirs) if (await isDir(d)) ds.push(d); if (ds.length) list.push({ id, group, dirs: ds, minAgeMs: 0, on: true, ...o }); };
  const t = temp || (L && path.join(L, 'Temp')); if (t) await add('temp', 'windows', [t], { minAgeMs: 7 * DAY });
  if (L) {
    await add('crash', 'windows', [path.join(L, 'CrashDumps')], { minAgeMs: 7 * DAY });
    await add('shader', 'windows', [['D3DSCache'], ...['DxCache', 'DxcCache', 'VkCache', 'OglCache', 'DX9Cache'].map((x) => ['AMD', x]), ['NVIDIA', 'DXCache'], ['NVIDIA', 'GLCache']].map((x) => path.join(L, ...x)));
    for (const [id, process, bases] of BROWSERS) {
      const dirs = []; for (const rel of bases) { const base = path.join(L, ...rel); for (const n of await subdirs(base)) if (/^(Default|Profile \d+)$/.test(n)) dirs.push(...CHROMIUM.map((c) => path.join(base, n, c))); dirs.push(...SHARED.map((c) => path.join(base, c))); }
      await add(id, 'browsers', dirs, { process });
    }
    const ff = path.join(L, 'Mozilla', 'Firefox', 'Profiles'); await add('firefox', 'browsers', (await subdirs(ff)).flatMap((n) => ['cache2', 'startupCache'].map((c) => path.join(ff, n, c))), { process: ['firefox.exe'] });
  }
  if (R) {
    // 微信 4：只有运行日志、崩溃报告、内置浏览器的缓存。聊天记录、图片、收到的文件在「文档」里的 xwechat_files，不在这里，不碰
    const wx = path.join(R, 'Tencent', 'xwechat'), pr = path.join(wx, 'radium', 'web', 'profiles');
    await add('wechat', 'chat', [path.join(wx, 'log'), path.join(wx, 'crashinfo'), ...(await subdirs(pr)).flatMap((n) => CHROMIUM.map((c) => path.join(pr, n, c)))], { process: ['weixin.exe', 'wechat.exe', 'wechatappex.exe'] });
    for (const [id, group, process, dir, more] of APPS) await add(id, group, [...CHROMIUM, ...more].map((c) => path.join(R, dir, c)), { process });
  }
  // 包管理器的下载缓存：删了以后要重新下载，缺省不勾
  if (L) await add('packages', 'dev', [path.join(L, 'npm-cache', '_cacache'), path.join(L, 'npm-cache', '_logs'), path.join(L, 'pip', 'cache')], { on: false });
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

/** 删掉它磁盘能多出多少：按实际占用的簇算，不按标称大小（稀疏、压缩、只在云上的文件占得少）；还有别的硬链接指着的，删了不释放 */
export const onDisk = (s) => (s.nlink > 1 ? 0 : s.blocks == null ? s.size : s.blocks * 512);
const openApp = (t, running) => !!t.process?.some((p) => running.has(p));

export async function scan(list, { now = Date.now(), running = new Set() } = {}) {
  const out = { id: crypto.randomUUID(), targets: [] };
  for (const t of list) {
    const r = { id: t.id, group: t.group, on: t.on, dirs: t.dirs, files: [], bytes: 0, recent: 0, problems: [], blocked: openApp(t, running) ? 'APP_RUNNING' : null, process: t.process };
    for (const d of t.dirs) {
      let st; try { st = await fs.promises.lstat(d); } catch { continue; }
      if (!st.isDirectory()) { r.problems.push({ dir: d, code: 'ROOT_IS_LINK' }); continue; }
      const root = await real(d);
      await walk(root, async (p) => {
        let s; try { s = await fs.promises.lstat(p); } catch { return; }
        if (now - newest(s) < t.minAgeMs) { r.recent++; return; }
        const b = onDisk(s); r.files.push({ p, root, size: s.size, bytes: b, mtimeMs: s.mtimeMs }); r.bytes += b;
      }, r.problems);
    }
    out.targets.push(r);
  }
  return out;
}

/** 各个盘现在的可用空间：{ 盘: 字节 } */
export async function freeSpace(files, statfs = (p) => fs.promises.statfs(p)) {
  const out = {}; for (const r of new Set(files.map((f) => path.parse(f).root))) try { const s = await statfs(r); out[r] = s.bavail * s.bsize; } catch { /* 查不到就不写这个盘 */ } return out;
}

/** 清空回收站：和扫描时不一样了就不清（可能刚放了东西进去）；清完再查一次，少了多少算多少 */
async function emptyBin({ seen, query, empty }) {
  const r = { asked: seen.count, removed: 0, bytes: 0, code: null }; try {
    const now = await query(); if (now.count !== seen.count || now.bytes !== seen.bytes) { r.code = 'CHANGED'; return r; }
    try { await empty(); } catch { r.code = 'FAILED'; } const left = await query(); r.removed = Math.max(0, now.count - left.count); r.bytes = Math.max(0, now.bytes - left.bytes); if (left.count) r.code ||= 'IN_USE';
  } catch { r.code = 'FAILED'; } return r;
}

/** 只删这次扫描列出的、勾了的那几类；删之前每个文件再查一遍。记录只写数目和原因代码，不写文件名和路径。recycle：{ seen 扫描时看到的, query, empty, roots 各个盘 }，用户勾了回收站、又确认过才传 */
export async function clean(scanned, ids, { journalFile, running = new Set(), onProgress, unlink = (p) => fs.promises.unlink(p), statfs, recycle = null }) {
  const chosen = scanned.targets.filter((t) => ids.includes(t.id));
  const unknown = ids.filter((i) => !scanned.targets.some((t) => t.id === i)); if (unknown.length) throw new Error(`UNKNOWN_TARGET ${unknown.join(',')}`);
  await fs.promises.mkdir(path.dirname(journalFile), { recursive: true });
  const j = await fs.promises.open(journalFile, 'a'); const log = (o) => j.write(JSON.stringify({ t: new Date().toISOString(), ...o }) + '\n');
  const report = { planned: 0, deleted: 0, freed: 0, notDeleted: {}, mismatches: 0, skippedTargets: [] };
  const miss = (code) => { report.notDeleted[code] = (report.notDeleted[code] || 0) + 1; };
  const done = []; let disk = [];
  try {
    const todo = [];
    for (const t of chosen) {
      if (openApp(t, running)) { report.skippedTargets.push({ id: t.id, code: 'APP_RUNNING' }); await log({ kind: 'skip', target: t.id, code: 'APP_RUNNING' }); continue; }
      todo.push(...t.files); await log({ kind: 'intent', target: t.id, files: t.files.length, bytes: t.bytes });
    }
    report.planned = todo.length; await j.sync(); // 先把要做什么落盘，再动手
    const at = [...todo.map((f) => f.p), ...(recycle?.roots || [])], before = await freeSpace(at, statfs); let n = 0;
    for (const f of todo) {
      if (onProgress && ++n % 200 === 0) onProgress(n, report.planned);
      let code = null;
      try {
        const s = await fs.promises.lstat(f.p);
        if (!s.isFile()) code = 'NOT_A_FILE';
        else if (s.size !== f.size || s.mtimeMs !== f.mtimeMs) code = 'CHANGED';
        else if (!inside(f.root, path.join(await real(path.dirname(f.p)), path.basename(f.p)))) code = 'OUTSIDE';
        else await unlink(f.p);
      } catch (e) { code = e.code === 'ENOENT' ? 'ALREADY_GONE' : ['EBUSY', 'EPERM', 'EACCES'].includes(e.code) ? 'IN_USE' : e.code || 'FAILED'; }
      if (code) miss(code); else done.push(f);
    }
    // 核对看实况：说删了的，必须真的不在了，才算释放
    for (const f of done) {
      let gone = false; try { await fs.promises.lstat(f.p); } catch (e) { gone = e.code === 'ENOENT'; }
      if (gone) { report.deleted++; report.freed += f.bytes; } else report.mismatches++;
    }
    if (recycle) { report.recycle = await emptyBin(recycle); report.freed += report.recycle.bytes; }
    const after = await freeSpace(at, statfs); disk = Object.keys(before).filter((r) => r in after).map((r) => ({ root: r, before: before[r], after: after[r] }));
    await log({ kind: 'report', ...report, diskDelta: disk.reduce((s, d) => s + d.after - d.before, 0) }); await j.sync();
  } finally { await j.close(); }
  return { ...report, disk };
}

/** 0.8.0 及更早的清理记录里写了文件路径，和「记录只写数目」不符：把旧记录里的路径去掉，数目和原因留着。返回改了几份 */
export async function scrubLogs(dir) {
  let names; try { names = await fs.promises.readdir(dir); } catch { return 0; } let n = 0;
  for (const name of names.filter((x) => /^clean-\d{4}-\d\d-\d\d\.jsonl$/.test(x))) {
    const f = path.join(dir, name); let dirty = false;
    const lines = (await fs.promises.readFile(f, 'utf8')).split('\n').filter(Boolean).map((l) => {
      let o; try { o = JSON.parse(l); } catch { dirty = true; return JSON.stringify({ kind: 'unreadable' }); } // 写到一半断掉的一行：里面也可能有路径
      if (Array.isArray(o.files)) { dirty = true; o.bytes = o.files.reduce((s, x) => s + (x[1] || 0), 0); o.files = o.files.length; }
      if ('p' in o) { dirty = true; delete o.p; } return JSON.stringify(o);
    });
    if (dirty) { await fs.promises.writeFile(f + '.tmp', lines.join('\n') + '\n'); await fs.promises.rename(f + '.tmp', f); n++; }
  }
  return n;
}
