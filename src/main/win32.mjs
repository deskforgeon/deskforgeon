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
export function sendToBottom(win) { SetWindowPos(hwndOf(win), 1 /* HWND_BOTTOM */, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010 | 0x0200); } // 不改大小、位置，不激活，不动所有者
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
const EXPLORER = 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer';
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
