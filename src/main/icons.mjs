// 图标线程的排队：一次一个；某个图标卡住（断开的网络盘等）超过 10 秒就换一个线程，不拖住其余的。
import { child } from './child.mjs';
let w = null, cur = null, n = 0; const queue = [];
function start() {
  const me = child(new URL('./icons-worker.mjs', import.meta.url), 'Deskforgeon icons'); w = me;
  me.on('message', (m) => { if (me === w && cur?.n === m.n) finish(m.error ? new Error(m.error) : null, m.value); });
  const dead = (e) => { if (me !== w) return; w = null; if (cur) finish(e instanceof Error ? e : new Error('WORKER_EXIT')); }; me.on('error', dead); me.on('exit', dead);
}
// 空闲 20 秒就让图标进程退出：取图标会把外壳插件加载进来，退出才全还回去；图标只在开机、桌面变化时才要（2026-12-19 用户嫌内存大）
let idle = null; const IDLE_MS = 20000;
function finish(err, value) { const c = cur; cur = null; clearTimeout(c.timer); if (err) c.no(err); else c.yes(value); next(); if (!cur && !queue.length) { clearTimeout(idle); idle = setTimeout(stopIdle, IDLE_MS); idle.unref?.(); } }
function stopIdle() { if (cur || queue.length || !w) return; const old = w; w = null; old.terminate(); }
export const iconWorkerAlive = () => !!w; export const stopIconWorker = stopIdle;
function next() {
  if (cur || !queue.length) return; clearTimeout(idle); cur = queue.shift(); if (!w) start();
  cur.timer = setTimeout(() => { const old = w; w = null; old?.terminate(); finish(new Error('TIMEOUT')); }, 10000);
  w.postMessage({ ...cur.msg, n: cur.n });
}
const ask = (msg) => new Promise((yes, no) => { queue.push({ msg, n: ++n, yes, no }); next(); });
export const shellName = (name) => ask({ op: 'name', name });
export const shellImage = (name, px, thumb) => ask({ op: 'image', name, px, thumb });
