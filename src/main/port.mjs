// 子程序和主进程说话的口子：在 Electron 的独立进程（utilityProcess）里用 process.parentPort，在线程里用 worker_threads。
// 图标放进独立进程（2026-12-19）：取图标会把外壳插件加载进来，线程停了也不卸载，主进程白白多占几十 MB；进程退出就全还给系统
import { parentPort as threadPort } from 'node:worker_threads';
const pp = process.parentPort;
export const port = pp ? { on: (ev, f) => pp.on(ev, (e) => f(e.data)), postMessage: (m) => pp.postMessage(m) } : threadPort;
