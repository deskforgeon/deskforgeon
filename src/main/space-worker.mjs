// 独立进程：扫一个盘、留着结果供一层层看；面板关了就退出，内存全还给系统。只读。
import path from 'node:path';
import fs from 'node:fs';
import { port } from './port.mjs';
import { Tree } from '../core/space.mjs';
import { reader, fsName } from './dirlist-native.mjs';
let tree = null, read = null, job = 0;
const ops = {
  async scan({ root }) {
    const me = ++job; tree = null; read = reader(fsName(path.parse(root).root) === 'NTFS'); const t = new Tree(root); let said = 0; const t0 = Date.now();
    while (!t.step(read)) { if (Date.now() - said > 300) { said = Date.now(); port.postMessage({ progress: true, bytes: t.total, dirs: t.dirs }); } await new Promise((r) => setImmediate(r)); if (me !== job) return { error: 'CANCELLED' }; }
    if (t.bad[0]) return { error: 'UNREADABLE' }; let disk = null; try { const s = fs.statfsSync(root); disk = { size: s.blocks * s.bsize, used: (s.blocks - s.bfree) * s.bsize }; } catch { /* 查不到就不显示 */ }
    tree = t; return { root, bytes: t.total, files: t.files[0], dirs: t.dirs, unread: t.unread, disk, ms: Date.now() - t0 };
  },
  cancel() { job++; return { ok: true }; },
  list({ dir }) { return tree?.list(dir, read) || { error: 'NO_SCAN' }; },
  top() { return tree ? { items: tree.largest(50).map((x) => ({ ...x, name: path.basename(x.path), dir: false })) } : { error: 'NO_SCAN' }; },
  forget({ items }) { if (tree) for (const x of items) tree.forget(x.path, x.bytes); return { ok: true }; },
};
port.on('message', async (m) => { let r; try { r = await ops[m.op](m); } catch (e) { r = { error: String(e?.message || e) }; } port.postMessage({ n: m.n, ...r }); });
