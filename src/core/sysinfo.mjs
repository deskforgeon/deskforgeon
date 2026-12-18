// 系统信息卡片的纯逻辑：把 Windows 性能计数器的原始读数归成卡片上显示的几项。不碰系统，Linux 上能测。
// 读数来源和任务管理器一样（见 main/sysinfo-native.mjs）；读不到的项是 null，界面显示「—」，不拿别的数顶替。

/** GPU Engine 计数器的实例名：pid_123_luid_0x00000000_0x0001268D_phys_0_eng_0_engtype_3D */
const ENGINE = /luid_(0x[0-9a-f]+_0x[0-9a-f]+)_phys_(\d+)_eng_(\d+)_engtype_(.*)$/i;
export const luidKey = (high, low) => `0x${(high >>> 0).toString(16).padStart(8, '0')}_0x${(low >>> 0).toString(16).padStart(8, '0')}`;

/** 每块显卡的占用 = 各引擎（3D、复制、视频编码……）各自把所有进程加起来，取最忙的那个；和任务管理器的算法相同。返回 { luid: 百分比 } */
export function gpuLoad(items) {
  const eng = new Map();
  for (const { name, value } of items) { const m = ENGINE.exec(name); if (!m || !Number.isFinite(value)) continue; const k = `${m[1].toLowerCase()}|${m[2]}|${m[3]}`; eng.set(k, (eng.get(k) || 0) + value); }
  const out = {}; for (const [k, v] of eng) { const l = k.split('|')[0]; out[l] = Math.min(100, Math.max(out[l] ?? 0, v)); }
  return out;
}
/** GPU Adapter Memory 实例名 luid_0x…_0x…_phys_0 → { luid: 字节数 }（多个物理卡的加在一起） */
export function byLuid(items) {
  const out = {}; for (const { name, value } of items) { const m = /luid_(0x[0-9a-f]+_0x[0-9a-f]+)/i.exec(name); if (m && Number.isFinite(value)) out[m[1].toLowerCase()] = (out[m[1].toLowerCase()] || 0) + value; }
  return out;
}
/** 选显卡：用户选过且还在就用它；否则独立显存最大的那块（笔记本上通常是独显） */
export function pickGpu(adapters, wanted) {
  return adapters.find((a) => a.luid === wanted) || [...adapters].sort((a, b) => b.dedicated - a.dedicated)[0] || null;
}
/** 不是真网卡的接口 */
const VIRTUAL = /isatap|teredo|loopback|pseudo|6to4|kernel debug/i;
/** 选网卡：用户选过且还在就用它；否则开机以来（本程序看到的）收发最多的那块，这样不会每秒跳来跳去 */
export function pickNet(totals, wanted) {
  const names = Object.keys(totals).filter((n) => !VIRTUAL.test(n)); if (names.includes(wanted)) return wanted;
  return names.sort((a, b) => totals[b] - totals[a] || a.localeCompare(b))[0] || null;
}
/** 1536 → 「1.5 KB/s」这一类：千进制以 1024 为单位，和任务管理器一致 */
export function rate(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'; const u = ['B', 'KB', 'MB', 'GB']; let i = 0, v = bytes; while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${i && v < 10 ? v.toFixed(1) : Math.round(v)} ${u[i]}/s`;
}
export const gb = (bytes) => (Number.isFinite(bytes) ? (bytes / 1024 ** 3).toFixed(1) : '—');
/** 最近 n 个点，旧的挤出去 */
export function ring(list, v, n = 60) { list.push(v); while (list.length > n) list.shift(); return list; }
/** 走势线：值序列 → SVG polyline 的 points。max 给了就按它定高（下行、上行两条用同一个刻度）；全是 0 时画在底边 */
export function sparkline(values, w, h, max = Math.max(1, ...values)) {
  if (!values.length) return ''; const step = values.length > 1 ? w / (values.length - 1) : 0;
  return values.map((v, i) => `${(i * step).toFixed(1)},${(h - 1 - (Math.max(0, v) / max) * (h - 2)).toFixed(1)}`).join(' ');
}
