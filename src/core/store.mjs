// 布局、便签、设置：一个 JSON 文件，写临时文件 → fsync → 换名。文件坏了不覆盖：另存一份，并告诉调用方。
import fs from 'node:fs';
import path from 'node:path';

export class Store {
  constructor(file, defaults) {
    this.file = file; this.timer = null; this.problem = null;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    let data = null;
    try { data = JSON.parse(fs.readFileSync(file, 'utf8')); if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('not an object'); }
    catch (e) {
      data = null;
      if (e.code !== 'ENOENT') { const bad = `${file}.bad-${Date.now()}`; fs.copyFileSync(file, bad); this.problem = { code: 'STATE_UNREADABLE', kept: bad, detail: String(e.message) }; }
    }
    this.data = { ...structuredClone(defaults), ...(data || {}) };
  }
  /** 整个换掉（从备份恢复）；缺的用缺省补 */
  replace(data, defaults) { this.data = { ...structuredClone(defaults), ...data }; this.problem = null; this.flush(); }
  /** 改动后 400 ms 内落盘；连续输入也最多拖 400 ms（不重置计时） */
  touch() { if (!this.timer) this.timer = setTimeout(() => { this.timer = null; this.flush(); }, 400); }
  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    const tmp = `${this.file}.tmp`; const fd = fs.openSync(tmp, 'w');
    try { fs.writeFileSync(fd, JSON.stringify(this.data, null, 1)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, this.file); // 自己的文件，覆盖是本意
  }
}
