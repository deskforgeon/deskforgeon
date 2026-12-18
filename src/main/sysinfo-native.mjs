// 读系统信息：Windows 性能计数器（PDH，任务管理器用的同一套）、DXGI（显卡名和显存总量）、D3DKMT（显卡温度，任务管理器「GPU 温度」的来源）。
// 都不要管理员权限，不装驱动。处理器温度、风扇、功耗只有装内核驱动才读得到，不读（见 docs）。
// 不在这里起 PowerShell 或 WMI：那样每次几百毫秒，每秒一次会明显占资源。
import os from 'node:os';
import koffi from 'koffi';

const pdh = koffi.load('pdh.dll'), dxgi = koffi.load('dxgi.dll'), gdi = koffi.load('gdi32.dll');
const PdhOpenQueryW = pdh.func('int __stdcall PdhOpenQueryW(str16 src, uintptr_t user, _Out_ void **q)');
const PdhAddEnglishCounterW = pdh.func('int __stdcall PdhAddEnglishCounterW(void *q, str16 path, uintptr_t user, _Out_ void **c)');
const PdhCollectQueryData = pdh.func('int __stdcall PdhCollectQueryData(void *q)');
const PdhGetFormattedCounterValue = pdh.func('int __stdcall PdhGetFormattedCounterValue(void *c, uint fmt, void *type, _Out_ uint8_t *value)');
const PdhGetFormattedCounterArrayW = pdh.func('int __stdcall PdhGetFormattedCounterArrayW(void *c, uint fmt, _Inout_ uint *size, _Out_ uint *count, uint8_t *buf)');
const PdhCloseQuery = pdh.func('int __stdcall PdhCloseQuery(void *q)');
const DOUBLE = 0x200 | 0x8000; // PDH_FMT_DOUBLE | PDH_FMT_NOCAP100
const MORE_DATA = 0x800007d2 | 0;

/** 一个计数器的值；PDH_FMT_COUNTERVALUE = { DWORD CStatus; 4 字节对齐; double } */
function one(c) { const b = Buffer.alloc(16); const hr = PdhGetFormattedCounterValue(c, DOUBLE, null, b); return hr === 0 && b.readUInt32LE(0) <= 1 ? b.readDoubleLE(8) : null; }
/** 名字的指针指在同一块缓冲区里（PDH 把字符串放在数组后面）。按偏移从缓冲区读，不去解引用裸地址：koffi 把它当 bigint 给，直接读会让进程崩掉（2026-12-18 实测） */
function nameAt(b, off) { const o = Number(off); if (!(o >= 0 && o < b.length)) return ''; let e = o; while (e + 1 < b.length && b.readUInt16LE(e)) e += 2; return b.toString('utf16le', o, e); }
/** 通配符计数器的每个实例：PDH_FMT_COUNTERVALUE_ITEM_W = { wchar_t *name; PDH_FMT_COUNTERVALUE }，24 字节 */
function many(c) {
  const size = [0], count = [0]; let hr = PdhGetFormattedCounterArrayW(c, DOUBLE, size, count, null); if (hr !== MORE_DATA) return [];
  const b = Buffer.alloc(size[0]); hr = PdhGetFormattedCounterArrayW(c, DOUBLE, size, count, b); if (hr !== 0) return []; const base = BigInt(koffi.address(b));
  const out = []; for (let i = 0; i < count[0]; i++) { const o = i * 24; if (b.readUInt32LE(o + 8) > 1) continue; out.push({ name: nameAt(b, b.readBigUInt64LE(o) - base), value: b.readDoubleLE(o + 16) }); }
  return out;
}

// DXGI：IDXGIFactory1::EnumAdapters1 是第 12 个方法，IDXGIAdapter1::GetDesc1 是第 10 个，Release 是第 2 个
const CreateDXGIFactory1 = dxgi.func('int __stdcall CreateDXGIFactory1(const uint8_t *iid, _Out_ void **f)');
const PEnum = koffi.proto('int __stdcall DFG_EnumAdapters1(void *self, uint i, _Out_ void **a)');
const PDesc = koffi.proto('int __stdcall DFG_GetDesc1(void *self, _Out_ uint8_t *desc)');
const PRel = koffi.proto('uint __stdcall DFG_Release2(void *self)');
const method = (obj, i, proto) => { const fn = koffi.decode(koffi.decode(obj, 'void *'), i * 8, 'void *'); return (...a) => koffi.call(fn, proto, obj, ...a); };
const guid = (s) => { const b = Buffer.from(s.replace(/-/g, ''), 'hex'); return Buffer.concat([b.subarray(0, 4).reverse(), b.subarray(4, 6).reverse(), b.subarray(6, 8).reverse(), b.subarray(8)]); };
const IID_FACTORY1 = guid('770aae78-f26f-4dba-a829-253c83d1b387');
/** 显卡：{ luid, name, dedicated, shared, high, low }；软件渲染器（Microsoft Basic Render）不算 */
export function adapters() {
  const f = [null]; if (CreateDXGIFactory1(IID_FACTORY1, f) < 0 || !f[0]) return []; const out = [];
  try {
    const en = method(f[0], 12, PEnum);
    for (let i = 0; i < 16; i++) {
      const a = [null]; if (en(i, a) < 0 || !a[0]) break;
      try { // DXGI_ADAPTER_DESC1：wchar 描述[128]、4 个 UINT、3 个 SIZE_T、LUID、UINT Flags
        const d = Buffer.alloc(320); if (method(a[0], 10, PDesc)(d) < 0) continue; const flags = d.readUInt32LE(304); if (flags & 2) continue;
        const name = d.toString('utf16le', 0, 256).replace(/\0.*$/s, '').trim(); const low = d.readUInt32LE(296), high = d.readInt32LE(300);
        out.push({ name, dedicated: Number(d.readBigUInt64LE(272)), shared: Number(d.readBigUInt64LE(288)), low, high });
      } finally { method(a[0], 2, PRel)(); }
    }
  } finally { method(f[0], 2, PRel)(); }
  return out;
}

// D3DKMT：按 LUID 打开显卡，查 KMTQAITYPE_ADAPTERPERFDATA（62）里的温度（0.1 °C）。查不到或报 0 就当没有
const OpenFromLuid = gdi.func('int __stdcall D3DKMTOpenAdapterFromLuid(_Inout_ uint8_t *arg)');
const QueryInfo = gdi.func('int __stdcall D3DKMTQueryAdapterInfo(uint8_t *arg)');
const CloseAdapter = gdi.func('int __stdcall D3DKMTCloseAdapter(uint8_t *arg)');
export function openAdapter(low, high) { const b = Buffer.alloc(12); b.writeUInt32LE(low >>> 0, 0); b.writeInt32LE(high, 4); return OpenFromLuid(b) === 0 ? b.readUInt32LE(8) : null; }
export function closeAdapter(h) { const b = Buffer.alloc(4); b.writeUInt32LE(h, 0); CloseAdapter(b); }
export function gpuTemp(h) {
  const perf = Buffer.alloc(64); const q = Buffer.alloc(24); q.writeUInt32LE(h, 0); q.writeUInt32LE(62, 4); q.writeBigUInt64LE(BigInt(koffi.address(perf)), 8); q.writeUInt32LE(64, 16);
  if (QueryInfo(q) !== 0) return null; const t = perf.readUInt32LE(56); return t > 0 && t < 1500 ? t / 10 : null;
}

/** 开一个采样器。每次 sample() 返回自上次以来的读数（第一次的速率类读数是 null） */
export function sampler() {
  const q = [null]; if (PdhOpenQueryW(null, 0, q) !== 0) throw new Error('PDH_OPEN');
  const add = (p) => { const c = [null]; return PdhAddEnglishCounterW(q[0], p, 0, c) === 0 ? c[0] : null; };
  const c = { util: add('\\Processor Information(_Total)\\% Processor Utility'), perf: add('\\Processor Information(_Total)\\% Processor Performance'), engine: add('\\GPU Engine(*)\\Utilization Percentage'),
    ded: add('\\GPU Adapter Memory(*)\\Dedicated Usage'), shr: add('\\GPU Adapter Memory(*)\\Shared Usage'), rx: add('\\Network Interface(*)\\Bytes Received/sec'), tx: add('\\Network Interface(*)\\Bytes Sent/sec') };
  const cpu = os.cpus(); const base = cpu[0]?.speed || null; // Windows 上是额定频率（MHz）
  const gpus = adapters().map((a) => ({ ...a, luid: `0x${(a.high >>> 0).toString(16).padStart(8, '0')}_0x${(a.low >>> 0).toString(16).padStart(8, '0')}`, h: openAdapter(a.low, a.high) }));
  PdhCollectQueryData(q[0]); let closed = false;
  return {
    cpuName: (cpu[0]?.model || '').replace(/\s+/g, ' ').trim(), cores: cpu.length, gpus: gpus.map(({ luid, name, dedicated, shared }) => ({ luid, name, dedicated, shared })),
    sample() {
      if (closed) throw new Error('CLOSED'); const hr = PdhCollectQueryData(q[0]); if (hr !== 0) throw new Error(`PDH_COLLECT 0x${(hr >>> 0).toString(16)}`);
      const v = (k) => (c[k] ? one(c[k]) : null), m = (k) => (c[k] ? many(c[k]) : []); const perf = v('perf');
      return { at: Date.now(), cpu: v('util'), mhz: perf !== null && base ? (base * perf) / 100 : null, memTotal: os.totalmem(), memFree: os.freemem(),
        engine: m('engine'), ded: m('ded'), shr: m('shr'), rx: m('rx'), tx: m('tx'), temps: Object.fromEntries(gpus.filter((g) => g.h).map((g) => [g.luid, gpuTemp(g.h)])) };
    },
    close() { if (closed) return; closed = true; for (const g of gpus) if (g.h) closeAdapter(g.h); PdhCloseQuery(q[0]); },
  };
}
