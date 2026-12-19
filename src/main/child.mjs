// 起一个独立的 Node 进程跑 file（Electron 的 utilityProcess），接口和 Worker 一样：on('message'|'exit'|'error')、postMessage、terminate
import { utilityProcess } from 'electron';
import { fileURLToPath } from 'node:url';
export function child(url, name) {
  const p = utilityProcess.fork(fileURLToPath(url), [], { serviceName: name, stdio: 'ignore' }); let dead = false;
  return {
    on(ev, f) { if (ev === 'message') p.on('message', f); else if (ev === 'exit') p.on('exit', (code) => { dead = true; f(code); }); else if (ev === 'error') p.on('error', (type, where) => f(new Error(`${type} ${where || ''}`.trim()))); return this; },
    postMessage: (m) => { if (!dead) p.postMessage(m); },
    terminate: () => { if (!dead) p.kill(); },
    unref() { return this; },
    pid: () => p.pid,
  };
}
