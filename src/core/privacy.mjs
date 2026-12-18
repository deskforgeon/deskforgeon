// 隐私痕迹清理。只清当前用户自己的记录：不提权，不碰系统级记录（USB 插入记录不做，用户 2026-12-18），不碰密码。
// 流程同 cleanup.mjs：扫描 → 预览 → 勾选 → 删之前逐条再查 → 删 → 逐条核对确实不在了。
// 清理记录里只写数目和原因，不写文件名、网址、命令：留下「清了什么」的清单就违背了初衷。
import path from 'node:path';
import crypto from 'node:crypto';
import { fs } from './fsx.mjs';

const EXP = 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer';
const BROWSERS = [['chrome', 'chrome.exe', ['Google', 'Chrome', 'User Data']], ['edge', 'msedge.exe', ['Microsoft', 'Edge', 'User Data']], ['brave', 'brave.exe', ['BraveSoftware', 'Brave-Browser', 'User Data']]];
const HISTORY = ['History', 'History-journal', 'Visited Links', 'Top Sites', 'Top Sites-journal', 'Shortcuts', 'Shortcuts-journal', 'Network Action Predictor', 'Network Action Predictor-journal'];
const COOKIES = ['Network/Cookies', 'Network/Cookies-journal', 'Cookies', 'Cookies-journal'];
const real = (p) => fs.promises.realpath(p);
const inside = (root, p) => { const r = path.relative(root, p); return r !== '' && r !== '..' && !r.startsWith('..' + path.sep) && !path.isAbsolute(r); };
const notIni = (n) => n.toLowerCase() !== 'desktop.ini';
const bookkeeping = (name) => /^MRUList(Ex)?$/i.test(name); // 列表的排序值：一起删，但不算一条记录

/** regRoot：自检时把所有注册表路径挪到一个沙盒键下面 */
export async function privacyTargets({ appData, localAppData, regRoot = '', sql = null }) {
  const k = (p) => (regRoot ? `${regRoot}\\${p}` : p); const R = path.join(appData, 'Microsoft', 'Windows', 'Recent');
  const list = [
    { id: 'recent', group: 'windows', on: true, items: [{ kind: 'files', dir: R, match: notIni }, { kind: 'files', dir: path.join(R, 'AutomaticDestinations'), match: notIni }, { kind: 'files', dir: path.join(R, 'CustomDestinations'), match: notIni }, { kind: 'reg', key: k(`${EXP}\\RecentDocs`), deep: true }] },
    { id: 'run', group: 'windows', on: true, items: [{ kind: 'reg', key: k(`${EXP}\\RunMRU`) }] },
    { id: 'typed', group: 'windows', on: true, items: [{ kind: 'reg', key: k(`${EXP}\\TypedPaths`) }] },
    { id: 'search', group: 'windows', on: true, items: [{ kind: 'reg', key: k(`${EXP}\\WordWheelQuery`), deep: true }] },
    { id: 'timeline', group: 'windows', on: true, items: [{ kind: 'files', dir: path.join(localAppData, 'ConnectedDevicesPlatform'), depth: 1, match: (n) => /^ActivitiesCache\.db(-wal|-shm)?$/i.test(n) }] },
    { id: 'thumbs', group: 'windows', on: false, items: [{ kind: 'files', dir: path.join(localAppData, 'Microsoft', 'Windows', 'Explorer'), match: (n) => /^(thumbcache|iconcache)_.+\.db$/i.test(n) }] },
    { id: 'clipboard', group: 'windows', on: true, items: [{ kind: 'action', action: 'clipboard' }] },
    { id: 'dns', group: 'windows', on: true, items: [{ kind: 'action', action: 'dns' }] },
  ];
  for (const [b, proc, rel] of BROWSERS) {
    const base = path.join(localAppData, ...rel); let es; try { es = await fs.promises.readdir(base, { withFileTypes: true }); } catch { continue; } // 没装
    const profiles = es.filter((e) => e.isDirectory() && /^(Default|Profile \d+)$/.test(e.name)).map((e) => path.join(base, e.name)); if (!profiles.length) continue;
    const files = (names) => profiles.map((dir) => ({ kind: 'files', dir, names }));
    list.push({ id: `${b}:history`, group: b, on: true, process: proc, items: files(HISTORY) }, { id: `${b}:cookies`, group: b, on: false, process: proc, items: files(COOKIES) });
    if (sql) list.push({ id: `${b}:forms`, group: b, on: false, process: proc, items: profiles.map((p) => ({ kind: 'sql', file: path.join(p, 'Web Data'), table: 'autofill' })) });
  }
  return list;
}

async function listFiles(it, bad) {
  const out = []; let root;
  try { const st = await fs.promises.lstat(it.dir); if (!st.isDirectory()) return out; root = await real(it.dir); } catch (e) { if (e.code !== 'ENOENT') bad(); return out; }
  const add = async (p) => { let s; try { s = await fs.promises.lstat(p); } catch (e) { if (e.code !== 'ENOENT') bad(); return; } if (s.isFile()) out.push({ kind: 'file', p, root, size: s.size, mtimeMs: s.mtimeMs }); };
  if (it.names) { for (const n of it.names) await add(path.join(root, ...n.split('/'))); return out; }
  const dirs = [root];
  if (it.depth) try { for (const e of await fs.promises.readdir(root, { withFileTypes: true })) if (e.isDirectory() && !e.isSymbolicLink()) dirs.push(path.join(root, e.name)); } catch { bad(); }
  for (const d of dirs) { let es; try { es = await fs.promises.readdir(d, { withFileTypes: true }); } catch { bad(); continue; } for (const e of es) if (e.isFile() && it.match(e.name)) await add(path.join(d, e.name)); }
  return out;
}
function regValues(reg, key, deep) { const out = reg.values(key).map((v) => ({ kind: 'reg', key, name: v.name, hash: v.hash })); if (deep) for (const s of reg.keys(key)) out.push(...regValues(reg, `${key}\\${s}`, true)); return out; }
const weight = (e) => (e.kind === 'reg' && bookkeeping(e.name) ? 0 : e.kind === 'sql' ? e.rows : 1);

/** reg：{ values, keys, hash, del }；sql：sqlitex.mjs 的；浏览器开着时不读它的文件 */
export async function privacyScan(list, { reg, sql = null, running = new Set() }) {
  const out = { id: crypto.randomUUID(), targets: [] };
  for (const t of list) {
    const r = { id: t.id, group: t.group, on: t.on, process: t.process, blocked: t.process && running.has(t.process.toLowerCase()) ? 'APP_RUNNING' : null, entries: [], records: 0, bytes: 0, problems: 0, action: false };
    const bad = () => { r.problems++; };
    for (const it of t.items) {
      try {
        if (it.kind === 'files') for (const f of await listFiles(it, bad)) { r.entries.push(f); r.bytes += f.size; }
        else if (it.kind === 'reg') r.entries.push(...regValues(reg, it.key, it.deep));
        else if (it.kind === 'sql') { if (!sql || r.blocked) continue; try { await fs.promises.lstat(it.file); } catch { continue; } const rows = sql.rows(it.file, it.table); if (rows) r.entries.push({ kind: 'sql', file: it.file, table: it.table, rows }); }
        else if (it.kind === 'action') { r.entries.push({ kind: 'action', action: it.action }); r.action = true; }
      } catch (e) { if (e.code !== 'ENOENT') bad(); }
    }
    r.unit = r.entries.length && r.entries.every((e) => e.kind === 'file') && t.id !== 'recent' ? 'files' : 'records'; // 浏览历史这类按文件数，不冒充成「条」
    r.records = r.entries.reduce((s, e) => s + (e.kind === 'action' ? 0 : weight(e)), 0);
    out.targets.push(r);
  }
  return out;
}

const codeOf = (e) => (e.code === 'ENOENT' ? 'ALREADY_GONE' : ['EBUSY', 'EPERM', 'EACCES'].includes(e.code) || /locked|busy/i.test(e.message || '') ? 'IN_USE' : e.code || 'FAILED');
async function gone(p) { try { await fs.promises.lstat(p); return false; } catch (e) { return e.code === 'ENOENT'; } }

export async function privacyClean(scanned, ids, { journalFile, reg, sql = null, actions = {}, running = new Set(), unlink = (p) => fs.promises.unlink(p) }) {
  const unknown = ids.filter((i) => !scanned.targets.some((t) => t.id === i)); if (unknown.length) throw new Error(`UNKNOWN_TARGET ${unknown.join(',')}`);
  const chosen = scanned.targets.filter((t) => ids.includes(t.id));
  await fs.promises.mkdir(path.dirname(journalFile), { recursive: true });
  const j = await fs.promises.open(journalFile, 'a'); const log = (o) => j.write(JSON.stringify({ t: new Date().toISOString(), ...o }) + '\n');
  const report = { targets: [], skipped: [] };
  try {
    for (const t of chosen) {
      if (t.process && running.has(t.process.toLowerCase())) { report.skipped.push(t.id); await log({ kind: 'skip', target: t.id, code: 'APP_RUNNING' }); continue; }
      await log({ kind: 'intent', target: t.id, records: t.records, entries: t.entries.length });
    }
    await j.sync(); // 先落盘要删多少，再动手
    for (const t of chosen) {
      if (report.skipped.includes(t.id)) continue;
      const tr = { id: t.id, action: t.action, unit: t.unit, done: 0, notDone: {}, mismatches: 0 };
      for (const e of t.entries) {
        let code = null, check = null;
        try {
          if (e.kind === 'file') {
            const s = await fs.promises.lstat(e.p);
            if (!s.isFile()) code = 'NOT_A_FILE'; else if (s.size !== e.size || s.mtimeMs !== e.mtimeMs) code = 'CHANGED'; else if (!inside(e.root, path.join(await real(path.dirname(e.p)), path.basename(e.p)))) code = 'OUTSIDE';
            else { await unlink(e.p); check = () => gone(e.p); }
          } else if (e.kind === 'reg') {
            const h = reg.hash(e.key, e.name); if (h === null) code = 'ALREADY_GONE'; else if (h !== e.hash) code = 'CHANGED'; else { reg.del(e.key, e.name); check = () => reg.hash(e.key, e.name) === null; }
          } else if (e.kind === 'sql') {
            await fs.promises.lstat(e.file); sql.clear(e.file, e.table); check = () => sql.rows(e.file, e.table) === 0;
          } else if (e.kind === 'action') { const r = await actions[e.action](); if (r?.ok) check = () => true; else code = r?.detail || 'FAILED'; }
        } catch (x) { code = codeOf(x); }
        const w = e.kind === 'action' ? 1 : weight(e);
        if (code) tr.notDone[code] = (tr.notDone[code] || 0) + Math.max(w, 1);
        else if (await check()) tr.done += w; else tr.mismatches += Math.max(w, 1); // 说删了但还在：不算
      }
      report.targets.push(tr); await log({ kind: 'result', target: t.id, done: tr.done, notDone: tr.notDone, mismatches: tr.mismatches });
    }
    await j.sync();
  } finally { await j.close(); }
  return report;
}
