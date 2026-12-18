// 单独线程：向 Windows 外壳要图标和名字。用 IShellItemImageFactory，和资源管理器同一个来源，快捷方式、文件夹、自带图标都对。
// （Electron 的 app.getFileIcon 按扩展名归类，所有 .lnk 共用一个图标，2026-12-17 用户发现）
import { parentPort } from 'node:worker_threads';
import koffi from 'koffi';
const ole = koffi.load('ole32.dll'), sh = koffi.load('shell32.dll'), gdi = koffi.load('gdi32.dll'), u = koffi.load('user32.dll');
const SIZE = koffi.struct('DFG_SIZE', { cx: 'int', cy: 'int' });
const CoInitializeEx = ole.func('int __stdcall CoInitializeEx(void *r, uint flags)');
const CoTaskMemFree = ole.func('void __stdcall CoTaskMemFree(void *p)');
const Create = sh.func('int __stdcall SHCreateItemFromParsingName(str16 name, void *ctx, const uint8_t *iid, _Out_ void **out)');
const GetObjectW = gdi.func('int __stdcall GetObjectW(void *h, int n, _Out_ uint8_t *buf)');
const GetDIBits = gdi.func('int __stdcall GetDIBits(void *dc, void *bmp, uint start, uint lines, _Out_ uint8_t *bits, _Inout_ uint8_t *info, uint usage)');
const DeleteObject = gdi.func('bool __stdcall DeleteObject(void *h)');
const GetDC = u.func('void *__stdcall GetDC(void *h)'); const ReleaseDC = u.func('int __stdcall ReleaseDC(void *h, void *dc)');
const PRelease = koffi.proto('uint __stdcall DFG_Release(void *self)');
const PGetImage = koffi.proto('int __stdcall DFG_GetImage(void *self, DFG_SIZE size, int flags, _Out_ void **bmp)');
const PGetName = koffi.proto('int __stdcall DFG_GetDisplayName(void *self, int kind, _Out_ void **name)');
const guid = (s) => { const h = s.replace(/-/g, ''); const b = Buffer.from(h, 'hex'); return Buffer.concat([b.subarray(0, 4).reverse(), b.subarray(4, 6).reverse(), b.subarray(6, 8).reverse(), b.subarray(8)]); };
const IID_ITEM = guid('43826d1e-e718-42ee-bc55-a1e261c37bfe'), IID_IMAGE = guid('bcc18b79-ba16-442f-80c4-8a59c30c463b');
const method = (obj, i, proto) => { const fn = koffi.decode(koffi.decode(obj, 'void *'), i * 8, 'void *'); return (...a) => koffi.call(fn, proto, obj, ...a); };
const ok = (hr, what) => { if (hr < 0) throw new Error(`${what} 0x${(hr >>> 0).toString(16)}`); };
CoInitializeEx(null, 2 /* STA */);

function withItem(name, iid, f) { const out = [null]; ok(Create(name, null, iid, out), 'SHCreateItem'); try { return f(out[0]); } finally { method(out[0], 2, PRelease)(); } }
function displayName(name) { return withItem(name, IID_ITEM, (it) => { const out = [null]; ok(method(it, 5, PGetName)(0, out), 'GetDisplayName'); try { return koffi.decode(out[0], 'char16_t', -1); } finally { CoTaskMemFree(out[0]); } }); }
function image(name, px, thumb) {
  return withItem(name, IID_IMAGE, (it) => {
    const out = [null]; ok(method(it, 3, PGetImage)({ cx: px, cy: px }, thumb ? 0 : 4 /* SIIGBF_ICONONLY */, out), 'GetImage'); const bmp = out[0];
    try {
      const b = Buffer.alloc(32); if (!GetObjectW(bmp, 32, b)) throw new Error('GetObject'); const w = b.readInt32LE(4), h = Math.abs(b.readInt32LE(8));
      const info = Buffer.alloc(64); info.writeUInt32LE(40, 0); info.writeInt32LE(w, 4); info.writeInt32LE(-h, 8); info.writeUInt16LE(1, 12); info.writeUInt16LE(32, 14);
      const bits = Buffer.alloc(w * h * 4); const dc = GetDC(null); let n; try { n = GetDIBits(dc, bmp, 0, h, bits, info, 0); } finally { ReleaseDC(null, dc); } if (n !== h) throw new Error('GetDIBits');
      let alpha = false; for (let i = 3; i < bits.length && !alpha; i += 4) alpha = bits[i] !== 0; if (!alpha) for (let i = 3; i < bits.length; i += 4) bits[i] = 255; // 没有透明通道的图
      return { w, h, bits };
    } finally { DeleteObject(bmp); }
  });
}
parentPort.on('message', ({ n, op, name, px, thumb }) => { try { parentPort.postMessage({ n, value: op === 'name' ? displayName(name) : image(name, px, thumb) }); } catch (e) { parentPort.postMessage({ n, error: String(e.message) }); } });
