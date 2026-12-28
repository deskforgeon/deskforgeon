// 主进程这边：按需起 shell-worker，一问一答。菜单开着时可以等很久（用户在看菜单），其余的 30 秒没回就算失败。
import { child } from './child.mjs';
let w = null, n = 0; const wait = new Map();
function start() {
  const me = child(new URL('./shell-worker.mjs', import.meta.url), 'Deskforgeon shell'); w = me;
  me.on('message', (m) => { const c = wait.get(m.n); if (!c) return; wait.delete(m.n); clearTimeout(c.timer); if (m.error) c.no(new Error(m.error)); else c.yes(m); });
  const dead = (e) => { if (me !== w) return; w = null; for (const c of wait.values()) { clearTimeout(c.timer); c.no(e instanceof Error ? e : new Error('WORKER_EXIT')); } wait.clear(); }; me.on('error', dead); me.on('exit', dead);
}
const ask = (msg, ms = 30000) => new Promise((yes, no) => { if (!w) start(); const id = ++n; const c = { yes, no, timer: ms ? setTimeout(() => { wait.delete(id); no(new Error('TIMEOUT')); }, ms) : null }; wait.set(id, c); w.postMessage({ ...msg, n: id }); });
export const shellPid = () => w?.pid() ?? null;
/** 先起好进程（要它的 pid 好放行前台），再弹菜单 */
export async function shellMenu(paths, owner, shift, allow) { if (!w) start(); for (let i = 0; i < 40 && !w.pid(); i++) await new Promise((r) => setTimeout(r, 25)); allow(w.pid()); return ask({ op: 'menu', paths, owner, shift }, 0); }
export const shellVerb = (paths, owner, verb) => ask({ op: 'verb', paths, owner, verb });
export const shellProbe = (paths, owner) => ask({ op: 'probe', paths, owner });
export const shellPaste = (o) => ask({ op: 'paste', ...o }, 0); // 复制大文件可能很久；Windows 自己有进度条
export const recycleQuery = () => ask({ op: 'recycleQuery' });
export const recycleEmpty = () => ask({ op: 'recycleEmpty' }, 0); // 东西多时要很久
export const shellWindows = () => ask({ op: 'windows' });
export const shellClose = () => ask({ op: 'close' });
export const stopShell = () => { const old = w; w = null; old?.terminate(); };
