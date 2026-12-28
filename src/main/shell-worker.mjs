// 独立进程：Windows 自己的右键菜单（「显示更多选项」）、复制、剪切、粘贴、属性（2026-12-22 用户：规整了以后快捷键、右键都没了）。
// 放在单独的进程里，和取图标一样：右键菜单会把各家装的外壳插件（压缩软件、网盘……）载进来，主进程不背这些；空闲了就退出，全还给系统。
// 属性窗口、打开方式这些是在本进程里开的窗口，所以本进程要自己转消息（pump），开着窗口时不退出。
import { port } from './port.mjs';
import koffi from 'koffi';
const ole = koffi.load('ole32.dll'), sh = koffi.load('shell32.dll'), u = koffi.load('user32.dll'), k32 = koffi.load('kernel32.dll');
const POINT = koffi.struct('DFG_PT', { x: 'int', y: 'int' });
const CMI = koffi.struct('DFG_CMI', { cbSize: 'uint', fMask: 'uint', hwnd: 'intptr_t', lpVerb: 'intptr_t', lpParameters: 'intptr_t', lpDirectory: 'intptr_t', nShow: 'int', dwHotKey: 'uint', hIcon: 'intptr_t', lpTitle: 'intptr_t', lpVerbW: 'intptr_t', lpParametersW: 'intptr_t', lpDirectoryW: 'intptr_t', lpTitleW: 'intptr_t', ptInvoke: POINT });
const WndProc = koffi.proto('intptr_t __stdcall DFG_WndProc(intptr_t h, uint msg, uintptr_t wp, intptr_t lp)');
const WNDCLASS = koffi.struct('DFG_WNDCLASSEXW', { cbSize: 'uint', style: 'uint', lpfnWndProc: koffi.pointer(WndProc), cbClsExtra: 'int', cbWndExtra: 'int', hInstance: 'intptr_t', hIcon: 'intptr_t', hCursor: 'intptr_t', hbrBackground: 'intptr_t', lpszMenuName: 'intptr_t', lpszClassName: 'str16', hIconSm: 'intptr_t' });
const EnumProc = koffi.proto('bool __stdcall DFG_EnumProc(intptr_t h, intptr_t lp)');

const OleInitialize = ole.func('int __stdcall OleInitialize(void *r)'), OleFlushClipboard = ole.func('int __stdcall OleFlushClipboard()');
const CoTaskMemFree = ole.func('void __stdcall CoTaskMemFree(void *p)');
const CoCreateInstance = ole.func('int __stdcall CoCreateInstance(const uint8_t *clsid, void *outer, uint ctx, const uint8_t *iid, _Out_ void **out)');
const SHParseDisplayName = sh.func('int __stdcall SHParseDisplayName(str16 name, void *bc, _Out_ void **pidl, uint in, void *out)');
const SHBindToParent = sh.func('int __stdcall SHBindToParent(void *pidl, const uint8_t *iid, _Out_ void **ppv, _Out_ void **last)');
const SHCreateItemFromParsingName = sh.func('int __stdcall SHCreateItemFromParsingName(str16 name, void *ctx, const uint8_t *iid, _Out_ void **out)');
const SHQueryRecycleBinW = sh.func('int __stdcall SHQueryRecycleBinW(str16 root, _Inout_ uint8_t *info)'), SHEmptyRecycleBinW = sh.func('int __stdcall SHEmptyRecycleBinW(intptr_t h, str16 root, uint flags)');
const CreatePopupMenu = u.func('intptr_t __stdcall CreatePopupMenu()'), DestroyMenu = u.func('bool __stdcall DestroyMenu(intptr_t m)');
const GetMenuItemCount = u.func('int __stdcall GetMenuItemCount(intptr_t m)'), GetMenuItemID = u.func('uint __stdcall GetMenuItemID(intptr_t m, int pos)');
const TrackPopupMenuEx = u.func('int __stdcall TrackPopupMenuEx(intptr_t m, uint flags, int x, int y, intptr_t h, void *p)');
const GetCursorPos = u.func('bool __stdcall GetCursorPos(_Out_ DFG_PT *p)');
const SetForegroundWindow = u.func('bool __stdcall SetForegroundWindow(intptr_t h)'), PostMessageW = u.func('bool __stdcall PostMessageW(intptr_t h, uint m, uintptr_t w, intptr_t l)');
const RegisterClassExW = u.func('uint16 __stdcall RegisterClassExW(const DFG_WNDCLASSEXW *c)');
const CreateWindowExW = u.func('intptr_t __stdcall CreateWindowExW(uint ex, str16 cls, str16 title, uint style, int x, int y, int w, int h, intptr_t parent, intptr_t menu, intptr_t inst, intptr_t param)');
const DefWindowProcW = u.func('intptr_t __stdcall DefWindowProcW(intptr_t h, uint msg, uintptr_t wp, intptr_t lp)');
const PeekMessageW = u.func('bool __stdcall PeekMessageW(_Out_ uint8_t *msg, intptr_t h, uint lo, uint hi, uint remove)');
const TranslateMessage = u.func('bool __stdcall TranslateMessage(uint8_t *msg)'), DispatchMessageW = u.func('intptr_t __stdcall DispatchMessageW(uint8_t *msg)');
const EnumWindows = u.func('bool __stdcall EnumWindows(DFG_EnumProc *cb, intptr_t lp)'), GetWindowThreadProcessId = u.func('uint __stdcall GetWindowThreadProcessId(intptr_t h, _Out_ uint *pid)');
const IsWindowVisible = u.func('bool __stdcall IsWindowVisible(intptr_t h)'), GetWindowTextW = u.func('int __stdcall GetWindowTextW(intptr_t h, _Out_ uint16_t *buf, int n)');
const GetModuleHandleW = k32.func('intptr_t __stdcall GetModuleHandleW(str16 name)');
try { u.func('bool __stdcall SetProcessDpiAwarenessContext(intptr_t v)')(-4); } catch { /* 旧系统没有：菜单只是糊一点 */ }

const guid = (s) => { const b = Buffer.from(s.replace(/-/g, ''), 'hex'); return Buffer.concat([b.subarray(0, 4).reverse(), b.subarray(4, 6).reverse(), b.subarray(6, 8).reverse(), b.subarray(8)]); };
const IID = { folder: guid('000214e6-0000-0000-c000-000000000046'), menu: guid('000214e4-0000-0000-c000-000000000046'), menu2: guid('000214f4-0000-0000-c000-000000000046'), menu3: guid('bcfce0a0-ec17-11d0-8d10-00a0c90f2719'), item: guid('43826d1e-e718-42ee-bc55-a1e261c37bfe'), fileOp: guid('947aab5f-0a5c-4c13-b4d6-4bf7836fc9f8') };
const CLSID_FileOperation = guid('3ad05575-8857-4850-9277-11b85bdb8e09');
const P = {
  release: koffi.proto('uint __stdcall DFG_SRelease(void *self)'), qi: koffi.proto('int __stdcall DFG_SQI(void *self, const uint8_t *iid, _Out_ void **out)'),
  uiObject: koffi.proto('int __stdcall DFG_GetUIObjectOf(void *self, intptr_t hwnd, uint n, void **pidls, const uint8_t *iid, void *res, _Out_ void **out)'),
  query: koffi.proto('int __stdcall DFG_QueryContextMenu(void *self, intptr_t menu, uint index, uint first, uint last, uint flags)'),
  invoke: koffi.proto('int __stdcall DFG_InvokeCommand(void *self, const DFG_CMI *info)'),
  verb: koffi.proto('int __stdcall DFG_GetCommandString(void *self, uintptr_t id, uint type, void *res, _Out_ uint16_t *name, uint n)'),
  msg2: koffi.proto('int __stdcall DFG_HandleMenuMsg(void *self, uint msg, uintptr_t wp, intptr_t lp)'),
  msg3: koffi.proto('int __stdcall DFG_HandleMenuMsg2(void *self, uint msg, uintptr_t wp, intptr_t lp, _Out_ intptr_t *res)'),
  flags: koffi.proto('int __stdcall DFG_SetOperationFlags(void *self, uint flags)'), owner: koffi.proto('int __stdcall DFG_SetOwnerWindow(void *self, intptr_t h)'),
  copyMove: koffi.proto('int __stdcall DFG_CopyMoveItem(void *self, void *item, void *dest, void *name, void *sink)'),
  perform: koffi.proto('int __stdcall DFG_PerformOperations(void *self)'), aborted: koffi.proto('int __stdcall DFG_GetAnyOperationsAborted(void *self, _Out_ int *out)'),
};
const method = (obj, i, proto) => { const fn = koffi.decode(koffi.decode(obj, 'void *'), i * 8, 'void *'); return (...a) => koffi.call(fn, proto, obj, ...a); };
const release = (o) => { if (o) method(o, 2, P.release)(); };
const ok = (hr, what) => { if (hr < 0) throw new Error(`${what} 0x${(hr >>> 0).toString(16)}`); };
const pid = process.pid;
OleInitialize(null); // 复制、剪切要用 OLE 剪贴板

// 一个看不见的窗口：菜单的主人。「发送到」「打开方式」这类子菜单要把菜单消息转给 IContextMenu2/3 才画得出来
let cm2 = null, cm3 = null;
const proc = koffi.register((h, msg, wp, lp) => {
  try { if ([0x117, 0x2b, 0x2c, 0x120].includes(msg)) { if (cm3) { const r = [0]; if (method(cm3, 7, P.msg3)(msg, wp, lp, r) >= 0) return r[0]; } else if (cm2 && method(cm2, 6, P.msg2)(msg, wp, lp) >= 0) return 0; } } catch { /* 回调里不能抛 */ }
  return DefWindowProcW(h, msg, wp, lp);
}, koffi.pointer(WndProc));
const inst = GetModuleHandleW(null); RegisterClassExW({ cbSize: koffi.sizeof(WNDCLASS), style: 0, lpfnWndProc: proc, cbClsExtra: 0, cbWndExtra: 0, hInstance: inst, hIcon: 0, hCursor: 0, hbrBackground: 0, lpszMenuName: 0, lpszClassName: 'DeskforgeonShellMenu', hIconSm: 0 });
const host = CreateWindowExW(0x80 /* WS_EX_TOOLWINDOW */, 'DeskforgeonShellMenu', '', 0x80000000 /* WS_POPUP */, 0, 0, 0, 0, 0, 0, inst, 0);

/** 这些路径（同一个文件夹里的，或者「此电脑」这类 ::{CLSID}）的右键菜单，用完 done() */
function contextMenu(paths, owner) {
  const pidls = [], lasts = []; let folder = null, cm = null;
  const done = () => { release(cm3); release(cm2); cm2 = cm3 = null; release(cm); release(folder); for (const p of pidls) CoTaskMemFree(p); };
  try {
    for (const p of paths) { const o = [null]; ok(SHParseDisplayName(p, null, o, 0, null), 'SHParseDisplayName'); pidls.push(o[0]); const f = [null], last = [null]; ok(SHBindToParent(o[0], IID.folder, f, last), 'SHBindToParent'); if (folder) release(f[0]); else folder = f[0]; lasts.push(last[0]); }
    const c = [null]; ok(method(folder, 10, P.uiObject)(owner, lasts.length, lasts, IID.menu, null, c), 'GetUIObjectOf'); cm = c[0];
    const a = [null], b = [null]; if (method(cm, 0, P.qi)(IID.menu3, a) >= 0) cm3 = a[0]; else if (method(cm, 0, P.qi)(IID.menu2, b) >= 0) cm2 = b[0];
    return { cm, done };
  } catch (e) { done(); throw e; }
}
const FIRST = 1; const buf = new Uint16Array(260);
const verbOf = (cm, id) => { buf.fill(0); try { return method(cm, 5, P.verb)(id - FIRST, 4 /* GCS_VERBW */, null, buf, 260) >= 0 ? String.fromCharCode(...buf.subarray(0, buf.indexOf(0))) : ''; } catch { return ''; } };
function build(cm, shift) { const m = CreatePopupMenu(); ok(method(cm, 3, P.query)(m, 0, FIRST, 0x7fff, 0x10 /* CMF_CANRENAME */ | (shift ? 0x100 /* CMF_EXTENDEDVERBS */ : 0)), 'QueryContextMenu'); return m; }
function verbs(m, cm) { const out = []; for (let i = 0, n = GetMenuItemCount(m); i < n; i++) { const id = GetMenuItemID(m, i); if (id !== 0xffffffff && id >= FIRST) { const v = verbOf(cm, id); if (v) out.push([v, id]); } } return out; }
function invoke(cm, id, owner) { const pt = {}; GetCursorPos(pt); ok(method(cm, 4, P.invoke)({ cbSize: koffi.sizeof(CMI), fMask: 0x4000 /* UNICODE */ | 0x20000000 /* PTINVOKE */, hwnd: owner, lpVerb: id - FIRST, lpParameters: 0, lpDirectory: 0, nShow: 1, dwHotKey: 0, hIcon: 0, lpTitle: 0, lpVerbW: id - FIRST, lpParametersW: 0, lpDirectoryW: 0, lpTitleW: 0, ptInvoke: pt }), 'InvokeCommand'); OleFlushClipboard(); /* 复制、剪切放进剪贴板的东西归本进程：本进程退出后也要还在 */ }
// 删除、改名走我们自己的流程（删除要先列名字确认、记录；改名在盒子里就地改），不让外壳直接做
const OURS = new Set(['delete', 'rename']);

const ops = {
  /** 弹出 Windows 的右键菜单，等用户选；选的是删除、改名就交回主进程 */
  menu({ paths, owner, shift }) {
    const { cm, done } = contextMenu(paths, owner); let m = 0;
    try {
      m = build(cm, shift); const pt = {}; GetCursorPos(pt); SetForegroundWindow(host);
      const id = TrackPopupMenuEx(m, 0x100 /* TPM_RETURNCMD */ | 0x2 /* RIGHTBUTTON */, pt.x, pt.y, host, null); PostMessageW(host, 0, 0, 0);
      if (!id) return { chose: null }; const v = verbOf(cm, id); if (OURS.has(v)) return { chose: v };
      invoke(cm, id, owner); return { chose: v || 'other', invoked: true };
    } finally { if (m) DestroyMenu(m); done(); }
  },
  /** 不弹菜单，直接做菜单里的某一项：copy、cut、properties */
  verb({ paths, owner, verb }) {
    const { cm, done } = contextMenu(paths, owner); let m = 0;
    try { m = build(cm, false); const hit = verbs(m, cm).find(([v]) => v.toLowerCase() === verb); if (!hit) return { error: 'NO_VERB' }; invoke(cm, hit[1], owner); return { ok: true }; } finally { if (m) DestroyMenu(m); done(); }
  },
  /** 自检用：菜单里有哪些项（不弹出来） */
  probe({ paths, owner }) { const { cm, done } = contextMenu(paths, owner); let m = 0; try { m = build(cm, false); return { count: GetMenuItemCount(m), verbs: verbs(m, cm).map(([v]) => v) }; } finally { if (m) DestroyMenu(m); done(); } },
  /** 粘贴：用 Windows 自己的复制引擎（同名时它来问、能撤销、有进度条）；同一个文件夹里复制，自动起「- 副本」的名字 */
  paste({ files, dest, move, same, owner }) {
    const o = [null]; ok(CoCreateInstance(CLSID_FileOperation, null, 0x17, IID.fileOp, o), 'FileOperation'); const op = o[0]; const items = [];
    const item = (p) => { const x = [null]; ok(SHCreateItemFromParsingName(p, null, IID.item, x), 'SHCreateItem'); items.push(x[0]); return x[0]; };
    try {
      ok(method(op, 5, P.flags)(0x40 /* ALLOWUNDO */ | 0x200 /* NOCONFIRMMKDIR */ | (same ? 0x8 /* RENAMEONCOLLISION */ : 0)), 'SetOperationFlags'); if (owner) method(op, 9, P.owner)(owner);
      const to = item(dest); for (const f of files) ok(method(op, move ? 14 : 16, P.copyMove)(item(f), to, null, null), move ? 'MoveItem' : 'CopyItem');
      const hr = method(op, 21, P.perform)(); const ab = [0]; method(op, 22, P.aborted)(ab); return { ok: hr >= 0 && !ab[0], aborted: !!ab[0], hr: hr >>> 0 };
    } finally { for (const x of items) release(x); release(op); }
  },
  /** 回收站（当前用户在所有盘上的）：几项、多大；清空后再查一次才算数 */
  recycleQuery() { const b = Buffer.alloc(24); b.writeUInt32LE(24, 0); ok(SHQueryRecycleBinW(null, b), 'SHQueryRecycleBin'); return { bytes: Number(b.readBigInt64LE(8)), count: Number(b.readBigInt64LE(16)) }; },
  recycleEmpty() { ok(SHEmptyRecycleBinW(0, null, 0x7 /* NOCONFIRMATION | NOPROGRESSUI | NOSOUND：确认由我们问过了 */), 'SHEmptyRecycleBin'); return { ok: true }; },
  /** 本进程开着的窗口（属性、打开方式……）；自检用来找到属性窗口、再关掉 */
  windows() { return { list: ownWindows().map((h) => ({ h, title: title(h) })) }; },
  close() { for (const h of ownWindows()) PostMessageW(h, 0x10 /* WM_CLOSE */, 0, 0); return { ok: true }; },
};
const title = (h) => { const b = new Uint16Array(256); const n = GetWindowTextW(h, b, 256); return String.fromCharCode(...b.subarray(0, n)); };
function ownWindows() { const out = []; const cb = koffi.register((h) => { const p = [0]; GetWindowThreadProcessId(h, p); if (p[0] === pid && h !== host && IsWindowVisible(h)) out.push(h); return true; }, koffi.pointer(EnumProc)); try { EnumWindows(cb, 0); } finally { koffi.unregister(cb); } return out; }

// 转消息：属性窗口这些靠它才动得了
const msg = Buffer.alloc(48); setInterval(() => { for (let i = 0; i < 200 && PeekMessageW(msg, 0, 0, 0, 1 /* PM_REMOVE */); i++) { TranslateMessage(msg); DispatchMessageW(msg); } }, 15);
// 空闲一分钟、本进程也没有开着的窗口就退出（退出前把剪贴板里归本进程的东西交给系统）
let last = Date.now(); setInterval(() => { if (Date.now() - last > 60000 && !ownWindows().length) { OleFlushClipboard(); process.exit(0); } }, 5000);
port.on('message', (m) => { last = Date.now(); let r; try { r = ops[m.op](m); } catch (e) { r = { error: String(e?.message || e) }; } last = Date.now(); port.postMessage({ n: m.n, ...r }); });
