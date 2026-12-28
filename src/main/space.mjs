// 主进程这边：按需起 space-worker，一问一答；面板关了 stop()。
import { child } from './child.mjs';
let w = null, n = 0, onProgress = () => {}; const wait = new Map();
function start() {
  const me = child(new URL('./space-worker.mjs', import.meta.url), 'Deskforgeon space'); w = me;
  me.on('message', (m) => { if (m.progress) { onProgress(m); return; } const c = wait.get(m.n); if (c) { wait.delete(m.n); const { n: _, ...r } = m; c(r); } });
  const dead = () => { if (me !== w) return; w = null; for (const c of wait.values()) c({ error: 'WORKER_EXIT' }); wait.clear(); }; me.on('error', dead); me.on('exit', dead);
}
export const askSpace = (op, a = {}) => new Promise((yes) => { if (!w) { if (op !== 'scan') { yes({ error: 'NO_SCAN' }); return; } start(); } const id = ++n; wait.set(id, yes); w.postMessage({ ...a, op, n: id }); });
export const onSpaceProgress = (f) => { onProgress = f; };
export const stopSpace = () => { const old = w; w = null; for (const c of wait.values()) c({ error: 'CANCELLED' }); wait.clear(); old?.terminate(); };
export const spacePid = () => w?.pid() ?? null;
