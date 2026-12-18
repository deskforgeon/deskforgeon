// 单独线程：每秒采一次系统信息发回主进程。采样一次几毫秒，放在这里不拖住主进程。
import { parentPort } from 'node:worker_threads';
import { sampler } from './sysinfo-native.mjs';
let s = null, timer = null;
const post = (m) => parentPort.postMessage(m);
parentPort.on('message', (m) => {
  if (m.op === 'start' && !s) {
    try { s = sampler(); post({ op: 'info', cpuName: s.cpuName, cores: s.cores, gpus: s.gpus }); } catch (e) { post({ op: 'error', error: String(e.message || e) }); return; }
    timer = setInterval(() => { try { post({ op: 'sample', ...s.sample() }); } catch (e) { post({ op: 'error', error: String(e.message || e) }); } }, m.every || 1000);
  }
  if (m.op === 'stop') { clearInterval(timer); try { s?.close(); } catch { /* 关不掉也要退出 */ } s = null; process.exit(0); }
});
