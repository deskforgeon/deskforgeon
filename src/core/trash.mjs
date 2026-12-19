// 收纳盒里按 Delete（或右键「删除」）：把桌面上的文件、文件夹移到回收站，能从回收站找回来。
// 照删除的流程：用户选中 → 列出名字请用户确认 → 每项再核一次（确认期间变过、没了的不删）→ 移到回收站 → 核对原处确实没了才算删了 → 记录。
// 记录只写数目和原因代码，不写名字和路径。只动当前用户自己桌面上的东西：公用桌面（所有账户共用）要管理员权限，不提权，跳过。
import path from 'node:path';
import { fs } from './fsx.mjs';

/** 原因代码：SHELL 此电脑、回收站这类不是文件的图标；NOT_OWN 不在自己的桌面上；GONE 确认时已经没了；CHANGED 确认期间改过；FAILED 回收站不收；NOT_GONE 移过之后原处还在 */
export const REASONS = ['SHELL', 'NOT_OWN', 'GONE', 'CHANGED', 'FAILED', 'NOT_GONE'];
const mark = (s) => `${s.isDirectory() ? 'd' : 'f'}:${s.size}:${s.mtimeMs}`;
const within = (dir, file) => { const r = path.relative(dir, file); return !!r && !r.startsWith('..') && !path.isAbsolute(r) && !r.includes(path.sep); };

/**
 * items：[{ file, name, shell? }]；own：自己的桌面目录，或 (item) => 这一项该在的目录（文件夹盒子的项目在它的文件夹里）；confirm(names) → true/false；trash(file) 移到回收站（失败就抛）
 * 返回 { cancelled } 或 { asked, deleted, skipped: { 原因: 个数 } }
 */
export async function trashItems(items, { own, confirm, trash, journalFile, now = () => new Date() }) {
  const skipped = {}; const skip = (r) => { skipped[r] = (skipped[r] || 0) + 1; };
  const lstat = (f) => fs.promises.lstat(f).then(mark, () => null);
  const picked = [];
  for (const it of items) {
    if (it.shell) { skip('SHELL'); continue; }
    const dir = typeof own === 'function' ? own(it) : own; if (!dir || !within(dir, it.file)) { skip('NOT_OWN'); continue; }
    const m = await lstat(it.file); if (!m) { skip('GONE'); continue; }
    picked.push({ ...it, m });
  }
  let deleted = 0;
  if (picked.length) {
    if (!(await confirm(picked.map((p) => p.name)))) return { cancelled: true };
    for (const p of picked) {
      const m = await lstat(p.file); if (!m) { skip('GONE'); continue; } if (m !== p.m) { skip('CHANGED'); continue; }
      try { await trash(p.file); } catch { skip('FAILED'); continue; }
      if (await lstat(p.file)) skip('NOT_GONE'); else deleted++;
    }
  }
  const r = { asked: picked.length, deleted, skipped };
  if (journalFile) { await fs.promises.mkdir(path.dirname(journalFile), { recursive: true }); await fs.promises.appendFile(journalFile, JSON.stringify({ t: now().toISOString(), action: 'trash', ...r }) + '\n'); }
  return r;
}
