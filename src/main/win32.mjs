// 只在 Windows 上用的几个系统调用：把卡片挂在桌面上、垫到最底层、开关系统桌面图标。
import koffi from 'koffi';
const u = koffi.load('user32.dll');
const FindWindowW = u.func('intptr_t __stdcall FindWindowW(str16 cls, str16 title)');
const FindWindowExW = u.func('intptr_t __stdcall FindWindowExW(intptr_t parent, intptr_t after, str16 cls, str16 title)');
const SetWindowLongPtrW = u.func('intptr_t __stdcall SetWindowLongPtrW(intptr_t h, int idx, intptr_t v)');
const SetWindowPos = u.func('bool __stdcall SetWindowPos(intptr_t h, intptr_t after, int x, int y, int cx, int cy, uint flags)');
const GetWindow = u.func('intptr_t __stdcall GetWindow(intptr_t h, uint cmd)');
const ShowWindow = u.func('bool __stdcall ShowWindow(intptr_t h, int cmd)');
const IsWindowVisible = u.func('bool __stdcall IsWindowVisible(intptr_t h)');
const IsIconic = u.func('bool __stdcall IsIconic(intptr_t h)');
export const minimized = (h) => IsIconic(h);
const GetClassNameW = u.func('int __stdcall GetClassNameW(intptr_t h, _Out_ uint16_t *buf, int n)');
const num = (v) => Number(v);
export const hwndOf = (win) => Number(win.getNativeWindowHandle().readBigInt64LE(0));
export const progman = () => num(FindWindowW('Progman', null));

export function attachToDesktop(win) { const p = progman(); if (!p) return false; SetWindowLongPtrW(hwndOf(win), -8 /* GWLP_HWNDPARENT：设所有者 */, p); sendToBottom(win); return num(GetWindow(hwndOf(win), 4 /* GW_OWNER */)) === p; }
const GetWindowLongPtrW = u.func('intptr_t __stdcall GetWindowLongPtrW(intptr_t h, int idx)');
const KEEP = 0x0001 | 0x0002 | 0x0010 | 0x0200; // 不改大小、位置，不激活，不动所有者
const topmost = (h) => (num(GetWindowLongPtrW(h, -20 /* GWL_EXSTYLE */)) & 0x8 /* WS_EX_TOPMOST */) !== 0;
/**
 * 卡片垫下去：紧贴在桌面窗口（Progman）上面，不是整个 Z 序的最底下（2026-12-19 用户报、记录器抓到）。
 * Windows 11 24H2 的「显示桌面」把 Progman 提到所有窗口上面；这时再用 HWND_BOTTOM，卡片就排到了 Progman 下面、被桌面盖住，看着像消失了。
 * 平时 Progman 在最底下，两种做法一样：卡片在所有普通窗口下面。紧挨着的上一个窗口是置顶窗口时（任务栏等）用 HWND_TOP：不能插进置顶的那一层
 */
export function sendToBottom(win) {
  const h = hwndOf(win), pm = progman(); if (!pm) { SetWindowPos(h, 1 /* HWND_BOTTOM */, 0, 0, 0, 0, KEEP); return; }
  const prev = num(GetWindow(pm, 3 /* GW_HWNDPREV */)); if (prev === h) return;
  SetWindowPos(h, prev && !topmost(prev) ? prev : 0 /* HWND_TOP */, 0, 0, 0, 0, KEEP);
}
/** 这些窗口里排到了 Progman 下面的（被桌面盖住、看不见） */
export function underDesktop(hwnds) { const pm = progman(); if (!pm) return []; const want = new Set(hwnds), out = []; for (let h = num(GetWindow(pm, 2)), i = 0; h && i < 10000; i++, h = num(GetWindow(h, 2))) if (want.has(h)) out.push(h); return out; }
export const isTopmost = (win) => topmost(hwndOf(win));
/** a 在 b 上面（Z 序里从 a 往下走能走到 b） */
export function isAbove(a, b) { for (let h = num(GetWindow(a, 2)), i = 0; h && i < 10000; i++, h = num(GetWindow(h, 2))) if (h === b) return true; return false; }
const SetForegroundWindow = u.func('bool __stdcall SetForegroundWindow(intptr_t h)');
export const foreground = (h) => SetForegroundWindow(h);
const GetForegroundWindow = u.func('intptr_t __stdcall GetForegroundWindow()');
export const foregroundWindow = () => num(GetForegroundWindow());
const WinEventProc = koffi.proto('void __stdcall WinEventProc(intptr_t hook, uint ev, intptr_t hwnd, long obj, long child, uint thread, uint time)');
const SetWinEventHook = u.func('intptr_t __stdcall SetWinEventHook(uint min, uint max, intptr_t mod, WinEventProc *cb, uint pid, uint tid, uint flags)');
/** 前台窗口一换、有窗口最小化或还原，就调 f(hwnd)。WINEVENT_OUTOFCONTEXT：回调在本线程的消息循环里（Electron 主线程有） */
export function onForeground(f) { const cb = koffi.register((hook, ev, h) => { try { f(num(h)); } catch { /* 回调里不能抛 */ } }, koffi.pointer(WinEventProc)); return num(SetWinEventHook(3 /* EVENT_SYSTEM_FOREGROUND */, 3, 0, cb, 0, 0, 0)) !== 0 && num(SetWinEventHook(0x16 /* MINIMIZESTART */, 0x17 /* MINIMIZEEND：Win+D 回来时前台可能不变，靠这个 */, 0, cb, 0, 0, 0)) !== 0; }
/** 桌面本身（显示桌面时它在前台：这时卡片露出来是对的） */
export const isDesktop = (h) => ['Progman', 'WorkerW'].includes(cls(h));
/** 双击桌面空白处用的：左键（左右键对调时是右键）按着没有、上次问以来按过没有、鼠标在哪 */
const PT = koffi.struct('DFG_POINT', { x: 'int', y: 'int' });
const GetAsyncKeyState = u.func('int16 __stdcall GetAsyncKeyState(int k)'), GetSystemMetrics = u.func('int __stdcall GetSystemMetrics(int i)'), GetDoubleClickTime = u.func('uint __stdcall GetDoubleClickTime()');
const GetCursorPos = u.func('bool __stdcall GetCursorPos(_Out_ DFG_POINT *p)'), WindowFromPoint = u.func('intptr_t __stdcall WindowFromPoint(DFG_POINT p)'), GetAncestor = u.func('intptr_t __stdcall GetAncestor(intptr_t h, uint f)');
const SendMessageTimeoutW = u.func('intptr_t __stdcall SendMessageTimeoutW(intptr_t h, uint m, uintptr_t w, intptr_t l, uint flags, uint ms, _Out_ uintptr_t *res)');
export const clickMetrics = () => ({ ms: GetDoubleClickTime(), dx: Math.max(1, GetSystemMetrics(36) / 2), dy: Math.max(1, GetSystemMetrics(37) / 2) });
export function mouse() { const p = {}; GetCursorPos(p); const k = GetAsyncKeyState(GetSystemMetrics(23 /* SM_SWAPBUTTON */) ? 2 : 1); return { x: p.x, y: p.y, down: (k & 0x8000) !== 0, hit: (k & 1) !== 0 }; }
/** 这一点上最上面的是不是桌面（不是卡片、任务栏、别的窗口） */
export function desktopAt(x, y) { const h = num(WindowFromPoint({ x, y })); return !!h && ['SysListView32', 'SHELLDLL_DefView', 'Progman', 'WorkerW'].includes(cls(h)) && isDesktop(num(GetAncestor(h, 2 /* GA_ROOT */))); }
/** 桌面上选中了几个图标；图标没显示就是 0，问不到是 -1。点在图标上就会选中它，点空白处会清掉，所以不用去读资源管理器的内存（那样会被安全软件拦） */
export function selectedIcons() { const l = iconList(); if (!l || !IsWindowVisible(l)) return 0; const r = [0]; return num(SendMessageTimeoutW(l, 0x1032 /* LVM_GETSELECTEDCOUNT */, 0, 0, 2 /* SMTO_ABORTIFHUNG */, 200, r)) ? num(r[0]) : -1; }
const cls = (h) => { const b = new Uint16Array(128); const n = GetClassNameW(h, b, 128); return String.fromCharCode(...b.subarray(0, n)); };
/** 在这张卡片下面的、可见的、没最小化的普通窗口（应当没有）。同样挂在桌面名下的不算：别的桌面小工具、另开的一份本程序，谁上谁下无所谓，否则会互相往下压 */
export function visibleBelow(win, own) {
  const out = [], pm = progman(); let h = num(GetWindow(hwndOf(win), 2 /* GW_HWNDNEXT */));
  for (let i = 0; h && i < 5000; i++, h = num(GetWindow(h, 2))) if (IsWindowVisible(h) && !IsIconic(h) && !own.includes(h) && num(GetWindow(h, 4)) !== pm) { const c = cls(h); if (!['Progman', 'WorkerW'].includes(c)) out.push(c); }
  return out;
}

const RegGetValueW = koffi.load('advapi32.dll').func('int __stdcall RegGetValueW(intptr_t key, str16 sub, str16 name, uint flags, void *type, _Out_ uint *data, _Inout_ uint *size)');
/** 当前用户注册表里的 DWORD；没有就是 null */
export function userDword(sub, name) { const d = [0]; return RegGetValueW(-2147483647 /* HKEY_CURRENT_USER */, sub, name, 0x10, null, d, [4]) === 0 ? d[0] : null; }
export const EXPLORER = 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer';
export const shellHidden = (clsid) => userDword(`${EXPLORER}\\HideDesktopIcons\\NewStartPanel`, clsid);
/** 用户自己在 Windows 里关掉了桌面图标：那就不归我们管 */
export const userTurnedOff = () => userDword(`${EXPLORER}\\Advanced`, 'HideIcons') === 1;

export function iconList() {
  let host = progman(); let view = num(FindWindowExW(host, 0, 'SHELLDLL_DefView', null));
  for (let w = 0, i = 0; !view && i < 200; i++) { w = num(FindWindowExW(0, w, 'WorkerW', null)); if (!w) break; view = num(FindWindowExW(w, 0, 'SHELLDLL_DefView', null)); }
  return view ? num(FindWindowExW(view, 0, 'SysListView32', null)) : 0;
}
export function iconsVisible() { const l = iconList(); return l ? IsWindowVisible(l) : null; }
/** 返回实际状态是不是要的那样 */
export function setIconsVisible(on) { const l = iconList(); if (!l) return false; ShowWindow(l, on ? 5 : 0); return IsWindowVisible(l) === on; }

// 剪贴板里的文件（资源管理器复制、剪切的就是这个格式 CF_HDROP），粘贴前看一眼；Preferred DropEffect 是 2 表示剪切
const k32 = koffi.load('kernel32.dll'), s32 = koffi.load('shell32.dll');
const IsClipboardFormatAvailable = u.func('bool __stdcall IsClipboardFormatAvailable(uint f)'), OpenClipboard = u.func('bool __stdcall OpenClipboard(intptr_t h)'), CloseClipboard = u.func('bool __stdcall CloseClipboard()');
const GetClipboardData = u.func('intptr_t __stdcall GetClipboardData(uint f)'), RegisterClipboardFormatW = u.func('uint __stdcall RegisterClipboardFormatW(str16 name)');
const DragQueryFileW = s32.func('uint __stdcall DragQueryFileW(intptr_t drop, uint i, _Out_ uint16_t *buf, uint n)');
const GlobalLock = k32.func('intptr_t __stdcall GlobalLock(intptr_t h)'), GlobalUnlock = k32.func('bool __stdcall GlobalUnlock(intptr_t h)');
const RtlMoveMemory = k32.func('void __stdcall RtlMoveMemory(_Out_ uint8_t *dst, intptr_t src, uintptr_t n)');
export const clipboardHasFiles = () => IsClipboardFormatAvailable(15 /* CF_HDROP */);
export function clipboardFiles() {
  if (!clipboardHasFiles()) return null; for (let i = 0; i < 10 && !OpenClipboard(0); i++) { /* 别的程序正开着剪贴板 */ } let files = [], move = false;
  try {
    const d = num(GetClipboardData(15)); if (!d) return null; const b = new Uint16Array(32768); const n = DragQueryFileW(d, 0xffffffff, null, 0);
    for (let i = 0; i < n && i < 5000; i++) { const len = DragQueryFileW(d, i, b, 32768); files.push(String.fromCharCode(...b.subarray(0, len))); }
    const e = num(GetClipboardData(RegisterClipboardFormatW('Preferred DropEffect'))); if (e) { const p = num(GlobalLock(e)); if (p) { const x = Buffer.alloc(4); RtlMoveMemory(x, p, 4); GlobalUnlock(e); move = (x.readUInt32LE(0) & 2) !== 0 && (x.readUInt32LE(0) & 1) === 0; } }
  } finally { CloseClipboard(); }
  return { files, move };
}
/** 改名：MoveFileExW 不带 REPLACE_EXISTING，目标已有就失败、绝不覆盖（Node 的 fs.rename 在 Windows 上会覆盖） */
const MoveFileExW = k32.func('bool __stdcall MoveFileExW(str16 from, str16 to, uint flags)'), GetLastError = k32.func('uint __stdcall GetLastError()');
export function renameNoReplace(from, to) { if (MoveFileExW(from, to, 0)) return null; const e = GetLastError(); return e === 80 || e === 183 ? 'EXISTS' : e === 5 || e === 32 ? 'IN_USE' : e === 2 || e === 3 ? 'GONE' : `WIN${e}`; }
/** 让外壳那个进程能把自己的菜单拿到前台（不然菜单弹出来点别处不消失） */
const AllowSetForegroundWindow = u.func('bool __stdcall AllowSetForegroundWindow(uint pid)');
export const allowForeground = (pid) => AllowSetForegroundWindow(pid || 0xffffffff);
/** 自检用：有没有弹出来的菜单（#32768 是 Windows 菜单的窗口类）；叫外壳进程收起它的菜单 */
const PostMessageW = u.func('bool __stdcall PostMessageW(intptr_t h, uint m, uintptr_t w, intptr_t l)');
export const menuOpen = () => { const h = num(FindWindowW('#32768', null)); return !!h && IsWindowVisible(h); };
export const cancelShellMenu = () => { const h = num(FindWindowW('DeskforgeonShellMenu', null)); return !!h && PostMessageW(h, 0x1f /* WM_CANCELMODE */, 0, 0); };
