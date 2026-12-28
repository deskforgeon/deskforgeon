// 空间分析：只读地看一个盘里每个文件夹占多少。大小按实际占用的簇算，和「磁盘可用空间」对得上；同一个文件的几个硬链接只算一次。
// 联接点、符号链接不跟；读不了的文件夹（要管理员）数出来，不当成 0。读目录由外面给（readDir），这里只管算。
import path from 'node:path';
import { fs } from './fsx.mjs';

/** readDir(目录) → [{ name, bytes, dir, skip, id, mtimeMs }]，读不了返回 null。id：同一个文件的编号，没有就不去重 */
export class Tree {
  constructor(root, { P = path, top = 200 } = {}) { this.P = P; this.root = root; this.limit = top; this.name = [root]; this.parent = [-1]; this.bytes = [0]; this.files = [0]; this.bad = [false]; this.top = []; this.unread = 0; this.total = 0; this.dirs = 1; this.seen = new Uint8Array(1 << 16); this.linked = new Set(); this.stack = [[0, root]]; }
  /** 见过没有：NTFS 的文件编号从 0 连续往上，用位图，一百万个文件 125 KB */
  #dup(id) {
    if (id == null || id > 2 ** 32) return false; const i = Math.floor(id / 8), m = 1 << (id % 8);
    if (i >= this.seen.length) { const b = new Uint8Array(Math.max(i + 1, this.seen.length * 2)); b.set(this.seen); this.seen = b; }
    if (this.seen[i] & m) return true; this.seen[i] |= m; return false;
  }
  #big(f) { const t = this.top; if (t.length >= this.limit && f.bytes <= t[t.length - 1].bytes) return; let i = t.length; while (i && t[i - 1].bytes < f.bytes) i--; t.splice(i, 0, f); if (t.length > this.limit) t.pop(); }
  /** 走一段，走 ms 毫秒就停；返回走完没有 */
  step(readDir, ms = 50) {
    const end = Date.now() + ms;
    while (this.stack.length) {
      const [n, dir] = this.stack.pop(); const es = readDir(dir); if (!es) { this.bad[n] = true; this.unread++; } else for (const e of es) {
        if (e.skip) continue; const p = this.P.join(dir, e.name);
        if (e.dir) { this.name.push(e.name); this.parent.push(n); this.bytes.push(0); this.files.push(0); this.bad.push(false); this.dirs++; this.stack.push([this.name.length - 1, p]); continue; }
        if (this.#dup(e.id)) { this.linked.add(e.id); continue; } this.bytes[n] += e.bytes; this.files[n]++; this.total += e.bytes; this.#big({ path: p, bytes: e.bytes, mtimeMs: e.mtimeMs, id: e.id });
      }
      if (Date.now() >= end) break;
    }
    if (this.stack.length) return false;
    for (let i = this.name.length - 1; i > 0; i--) { this.bytes[this.parent[i]] += this.bytes[i]; this.files[this.parent[i]] += this.files[i]; } // 孩子的编号总比父亲大
    this.seen = null; return true;
  }
  /** 路径 → 文件夹编号；不在这棵树里是 -1 */
  find(dir) {
    const rel = this.P.relative(this.root, dir); if (rel === '') return 0; if (rel.startsWith('..') || this.P.isAbsolute(rel)) return -1;
    let n = 0; for (const part of rel.split(this.P.sep)) { let hit = -1; for (let i = n + 1; i < this.name.length; i++) if (this.parent[i] === n && this.name[i] === part) { hit = i; break; } if (hit < 0) return -1; n = hit; } return n;
  }
  /** 一个文件夹里的东西，从大到小；文件现读，文件夹的大小从扫描结果里拿 */
  list(dir, readDir, max = 300) {
    const n = this.find(dir); if (n < 0) return null; const out = [];
    for (let i = n + 1; i < this.name.length; i++) if (this.parent[i] === n) out.push({ name: this.name[i], path: this.P.join(dir, this.name[i]), dir: true, bytes: this.bytes[i], files: this.files[i], unread: this.bad[i] });
    for (const e of readDir(dir) || []) if (!e.dir && !e.skip) out.push({ name: e.name, path: this.P.join(dir, e.name), dir: false, bytes: e.bytes, shared: this.shared(e.id) });
    out.sort((a, b) => b.bytes - a.bytes); const rest = out.slice(max);
    return { path: dir, parent: n ? this.P.dirname(dir) : null, bytes: this.bytes[n], files: this.files[n], items: out.slice(0, max), more: rest.length, moreBytes: rest.reduce((s, x) => s + x.bytes, 0) };
  }
  /** 同一个文件在这个盘上还有别的名字（硬链接）：移走这一个不腾空间 */
  shared(id) { return id != null && this.linked.has(id); }
  largest(n) { return this.top.slice(0, n).map(({ id, ...x }) => ({ ...x, shared: this.shared(id) })); }
  /** 移走了的从结果里减掉，不用重扫。有别的硬链接的文件传 bytes = 0 */
  forget(p, bytes = 0) {
    const n = this.find(p); let up, b, f; if (n > 0) { up = this.parent[n]; b = this.bytes[n]; f = this.files[n]; this.parent[n] = -2; } else { up = this.find(this.P.dirname(p)); b = bytes; f = 1; }
    for (; up >= 0; up = this.parent[up]) { this.bytes[up] = Math.max(0, this.bytes[up] - b); this.files[up] = Math.max(0, this.files[up] - f); }
    this.top = this.top.filter((x) => x.path !== p && !x.path.startsWith(p + this.P.sep));
  }
}

const W = path.win32; const low = (p) => W.resolve(p).toLowerCase();
const at = (root, p) => { const r = W.relative(root, p); return r === '' || (r !== '..' && !r.startsWith('..\\') && !W.isAbsolute(r)); };
const SYS = /^(\$.*|system volume information|recovery|boot|efi|bootmgr|bootnxt|windowsapps|wpsystem|documents and settings|perflogs|msocache|config\.msi|users|windows|program files( \(x86\))?|programdata|(pagefile|hiberfil|swapfile)\.sys|dumpstack\.log.*)$/;
/**
 * 能不能移到回收站：null 能；SYSTEM 系统或程序的；APPDATA 软件的数据（清理页管能清的那部分）；FOLDER 整个「文档」「桌面」这类文件夹、或里面装着上面这些的；OTHER 别的用户的；OWN 本软件自己的
 * env：{ home, users, system: [系统、程序目录], known: [文档、桌面……], own: [本软件的程序和数据目录] }
 */
export function protectedBy(p, env) {
  const x = low(p), root = W.parse(x).root; if (x === root) return 'SYSTEM';
  if (SYS.test(W.relative(root, x).split('\\')[0]) && !at(low(env.users), x)) return 'SYSTEM';
  const home = low(env.home); if ((env.system || []).some((d) => at(low(d), x))) return 'SYSTEM'; if ((env.own || []).some((d) => at(low(d), x) || at(x, low(d)))) return 'OWN';
  if (at(low(env.users), x) && !at(home, x)) return at(x, home) ? 'FOLDER' : 'OTHER'; if (at(W.join(home, 'appdata'), x)) return 'APPDATA'; if (/^ntuser\./.test(W.relative(home, x))) return 'SYSTEM';
  if (at(x, home) || [...(env.system || []), ...(env.known || [])].some((d) => at(x, low(d)))) return 'FOLDER'; return null;
}

const INSTALLER = /\.(exe|msi|msix|msixbundle|appx|appxbundle|iso|img|zip|rar|7z|cab)$/i;
/** 「下载」里放了一个月以上的安装包、压缩包。只看这一层，不进子文件夹；是不是还要用，程序不知道，所以只列出来、一个都不替用户勾 */
export async function oldInstallers(dir, { now = Date.now(), days = 30 } = {}) {
  const out = []; for (const e of await fs.promises.readdir(dir, { withFileTypes: true })) {
    if (!e.isFile() || !INSTALLER.test(e.name)) continue; const p = path.join(dir, e.name); let s; try { s = await fs.promises.lstat(p); } catch { continue; }
    const t = Math.max(s.mtimeMs, s.birthtimeMs, s.ctimeMs); if (now - t >= days * 86400000) out.push({ name: e.name, path: p, dir: false, bytes: s.blocks == null ? s.size : s.blocks * 512, mtimeMs: t });
  }
  return out.sort((a, b) => b.bytes - a.bytes);
}
