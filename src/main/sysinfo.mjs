// 系统信息卡片的主进程一侧：卡片显示时才开始采样，不显示就停；把原始读数归成卡片要的样子。
import { sampler } from './sysinfo-native.mjs';
// 采样就在主进程里做（2026-12-19 量过：采样本身只多 14 MB、每次几毫秒；放进线程要多 12 MB 的 Node 环境，放进独立进程多 25 MB 左右）。
// 下面这个对象模仿原来线程的收发，免得改动 want() 里的逻辑
function local() {
  const on = {}; let s = null, timer = null, closed = false; const emit = (ev, x) => setImmediate(() => !closed || ev === 'exit' ? on[ev]?.(x) : null);
  return {
    on(ev, f) { on[ev] = f; return this; },
    postMessage(m) {
      if (closed) return;
      if (m.op === 'start' && !s) {
        try { s = sampler(); emit('message', { op: 'info', cpuName: s.cpuName, cores: s.cores, gpus: s.gpus }); } catch (e) { emit('message', { op: 'error', error: String(e.message || e) }); return; }
        timer = setInterval(() => { try { emit('message', { op: 'sample', ...s.sample() }); } catch (e) { emit('message', { op: 'error', error: String(e.message || e) }); } }, m.every || 1000); timer.unref?.();
      }
      if (m.op === 'stop') this.terminate();
    },
    terminate() { if (closed) return; clearInterval(timer); try { s?.close(); } catch { /* 关不掉也算停了 */ } s = null; closed = true; emit('exit', 0); },
  };
}
import { gpuLoad, byLuid, pickGpu, pickNet, ring } from '../core/sysinfo.mjs';

/** settings()：{ gpu, net }，用户在卡片设置里选的；onView(view)：每秒一次 */
export function sysinfo({ settings, onView }) {
  let w = null, info = null, view = null, error = null, n = 0; const totals = {}, hist = {};
  const build = (x) => {
    const { gpu: wantGpu, net: wantNet } = settings(); const load = gpuLoad(x.engine), ded = byLuid(x.ded), shr = byLuid(x.shr);
    const g = pickGpu(info.gpus, wantGpu); const rx = Object.fromEntries(x.rx.map((i) => [i.name, i.value])), tx = Object.fromEntries(x.tx.map((i) => [i.name, i.value]));
    for (const k of Object.keys(rx)) { totals[k] = (totals[k] || 0) + (rx[k] || 0) + (tx[k] || 0); hist[k] ??= { rx: [], tx: [] }; ring(hist[k].rx, rx[k] || 0); ring(hist[k].tx, tx[k] || 0); }
    const net = pickNet(totals, wantNet);
    return { n: ++n, at: x.at, error: null,
      cpu: { name: info.cpuName, pct: x.cpu === null ? null : Math.min(100, Math.max(0, x.cpu)), ghz: x.mhz === null ? null : x.mhz / 1000 },
      gpu: g ? { luid: g.luid, name: g.name, pct: load[g.luid] ?? null, used: ded[g.luid] ?? null, total: g.dedicated || null, shared: shr[g.luid] ?? null, temp: x.temps[g.luid] ?? null } : null,
      gpus: info.gpus.map(({ luid, name }) => ({ luid, name })),
      mem: { used: x.memTotal - x.memFree, total: x.memTotal },
      net: net ? { name: net, rx: rx[net] ?? null, tx: tx[net] ?? null, hist: hist[net] } : null, nets: Object.keys(totals).sort() };
  };
  const fail = (e) => { error = e; view = { ...(view || {}), n: ++n, at: Date.now(), error: e }; onView(view); };
  return {
    want(on) {
      if (on && !w) {
        const me = local(); w = me; error = null;
        me.on('message', (m) => { if (me !== w) return; if (m.op === 'info') info = m; else if (m.op === 'error') fail(m.error); else if (m.op === 'sample' && info) { error = null; view = build(m); onView(view); } });
        const dead = (e) => { if (me !== w) return; w = null; fail(e instanceof Error ? e.message : 'WORKER_EXIT'); }; me.on('error', dead); me.on('exit', (code) => { if (code) dead(new Error(`WORKER_EXIT ${code}`)); else if (me === w) w = null; });
        me.postMessage({ op: 'start', every: 1000 });
      } else if (!on && w) { const old = w; w = null; old.terminate(); }
    },
    view: () => view, running: () => !!w, error: () => error,
  };
}
