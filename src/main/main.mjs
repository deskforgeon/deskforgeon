import { app, BrowserWindow, Tray, Menu, ipcMain, shell, screen, net, dialog, nativeImage, clipboard, Notification } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Store } from '../core/store.mjs';
import { listDesktop, assign, shellItems, SHELL_ITEMS, CATEGORIES, FOLDER_LIMIT, folderProblem } from '../core/desktop.mjs';
import { targets, scan, clean, scrubLogs } from '../core/cleanup.mjs';
import { protectedBy, oldInstallers } from '../core/space.mjs';
import { askSpace, onSpaceProgress, stopSpace, spacePid } from './space.mjs';
import { drives } from './dirlist-native.mjs';
import { presetGroups, missingPresets, isPreset, viewOf, place, removeGroup } from '../core/groups.mjs';
import { arrange, CARD } from '../core/layout.mjs';
import { iconStep, iconDone, ICON_RETRY } from '../core/icons.mjs';
import { boxShown } from '../core/boxes.mjs';
import { doubleClick } from '../core/dblclick.mjs';
import { switchScreens, keyOf } from '../core/screens.mjs';
import { saveBackup, listBackups, readBackup, toExport, parseExport, restored, MAX_BYTES } from '../core/backup.mjs';
import { migrate, VERSION, SYSINFO, UPDATE, defaultAutostart } from '../core/migrate.mjs';
import * as FXC from '../core/fx.mjs';
import * as DT from '../core/dates.mjs';
import * as HOL from '../core/holidays.mjs';
import * as NOTES from '../core/notes.mjs';
import { updater, spawnInstaller } from './updater.mjs';
import { KEYS } from '../core/update-keys.mjs';
import { sourcesFor } from '../core/update-sources.mjs';
import { sysinfo } from './sysinfo.mjs';
import { tidyNames, validTz, zoneName, CITIES } from '../ui/clock.mjs';
import { selftestAllowed, SANDBOX_KEY } from '../core/selftest-guard.mjs';
import { PROVIDER, refresh, searchCity, singleFlight } from '../core/weather.mjs';
const wxOnce = singleFlight();
import { LOCALES } from '../locales/index.mjs';
import { pickLang, tr } from '../ui/i18n.mjs';
import * as win32 from './win32.mjs';
import * as reg from './reg.mjs';
import { privacyTargets, privacyScan, privacyClean } from '../core/privacy.mjs';
import { sql } from '../core/sqlitex.mjs';
import { moveTo } from '../core/order.mjs';
import { trashItems, REASONS } from '../core/trash.mjs';
import { shellName, shellImage } from './icons.mjs';
import { shellMenu, shellVerb, shellPaste, shellProbe, shellWindows, shellClose, stopShell, recycleQuery, recycleEmpty } from './shellops.mjs';
import { renameTarget } from '../core/fileops.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)); const UI = path.join(HERE, '..', 'ui');
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const SELFTEST = process.argv.includes('--selftest');
const SHOTS = SELFTEST && process.argv.includes('--shots'); // README 截图：此电脑、回收站的名字是 Windows 按系统语言给的，英文图里会混进中文，不放
if (SELFTEST && !selftestAllowed(process.argv)) { console.error('--selftest only runs in generated folders: use `npm run selftest` (scripts/selftest.mjs).'); process.exit(2); }
if (!process.argv.includes('--gpu')) app.disableHardwareAcceleration(); // 卡片几乎不动，省掉显卡进程的内存
// 用户数据放自己的目录，不和 Electron 的缓存、安装目录混（ADR 0005）
const LOCAL = process.env.LOCALAPPDATA || app.getPath('appData');
const dataDir = path.resolve(arg('--data') || path.join(LOCAL, 'Deskforgeon Data'));
if (arg('--data')) app.setPath('userData', path.join(dataDir, 'electron'));
const desktopDirs = () => (arg('--desktop') ? [path.resolve(arg('--desktop'))] : [app.getPath('desktop'), path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'Desktop')]);
if (!app.requestSingleInstanceLock()) app.quit();

let store, tray, panel, quitting = false, timerWx, lastScan = null, busy = false;
const cards = new Map(); // id → BrowserWindow
const S = () => store.data; const t = (k, v) => tr(S().lang)(k, v);
const iconCache = new Map(); let itemsById = new Map(); let desktop = { items: [], problems: [], byBox: {} };
const idOf = (file) => crypto.createHash('sha1').update(file).digest('hex').slice(0, 16);

const displays = () => (hooks.displays ? hooks.displays() : screen.getAllDisplays()); const area = () => (hooks.displays ? hooks.displays()[0] : screen.getPrimaryDisplay()).workArea;
function defaults() {
  const s = { version: VERSION, lang: pickLang(app.getLocale()), cardsVisible: true, hideIcons: true, dblHide: true, screenKey: null, layouts: {}, autostartInit: false, overrides: {}, groupOf: {},
    boxes: CATEGORIES.map((c) => ({ id: c, category: c, title: null, groups: presetGroups(c), active: null, collapsed: false, hideEmpty: false })),
    weather: { show: true, cities: [], active: null }, notes: [{ id: 'n1', text: '', color: 0 }],
    clock: { show: true, zones: [{ id: 'z1', tz: null }, { id: 'z2', key: 'london', tz: 'Europe/London' }, { id: 'z3', key: 'newyork', tz: 'America/New_York' }] }, sysinfo: SYSINFO(), fx: FXC.FX(), dates: DT.DATES(), update: UPDATE() }; // 伦敦、纽约是按惯例放的，可删
  arrange(s, area()); return s;
}
const placeCards = () => { for (const [id, w] of cards) if (!w.isDestroyed() && specOf(id)) w.setBounds(boundsOf(specOf(id))); };
function arrangeCards() { setPeek(false); arrange(S(), area(), new Set(S().boxes.filter((b) => !shownBoxes().includes(b)))); placeCards(); store.touch(); }
/** 接上、拔掉显示器，换了分辨率、缩放：每种屏幕各记一套布局（core/screens.mjs）。等 1 秒再办：拔插的途中 Windows 会报好几种过渡的样子 */
function screensNow() {
  const ids = [...shownBoxes().map((b) => b.id), ...S().notes.map((n) => n.id), ...WIDGETS.filter((k) => S()[k].show)];
  const did = switchScreens(S(), displays(), { ids, arrange: () => arrange(S(), area(), new Set(S().boxes.filter((b) => !shownBoxes().includes(b)))) }); placeCards(); if (did !== 'same') store.touch(); return did;
}
let screenT; const screensChanged = () => { placeCards(); clearTimeout(screenT); screenT = setTimeout(screensNow, 1000); };
/** 双击桌面空白处：卡片全藏起来看壁纸，再双击就回来。窗口只是藏着、不关，便签写到一半也不丢；藏着时系统图标不放出来。只在这次运行里有效，重开程序卡片照常显示 */
let peek = false; function setPeek(on) {
  if (peek === on || (on && !S().cardsVisible)) return; peek = on; for (const w of cards.values()) if (!w.isDestroyed()) { if (on) w.hide(); else w.showInactive(); } syncCards();
  if (on && !S().toldPeek) { S().toldPeek = true; store.touch(); if (!SELFTEST) tray.displayBalloon({ iconType: 'info', title: 'Deskforgeon', content: t('toldPeek') }); }
}
/** 不装鼠标钩子（那会让每次鼠标移动都经过本程序）：只在前台是桌面时每 25 毫秒看一眼左键 */
let clickT = null; function watchClicks() {
  if (clickT || quitting || !S().dblHide || (SELFTEST && !hooks.mouse)) return; const m = hooks.mouse || { sample: win32.mouse, at: win32.desktopAt, selected: win32.selectedIcons, front: () => win32.isDesktop(win32.foregroundWindow()) }; const c = doubleClick(win32.clickMetrics()); let start = true;
  clickT = setInterval(() => {
    if (quitting || !S().dblHide || !m.front()) { clearInterval(clickT); clickT = null; return; } const s = m.sample(); if (start) { start = false; s.hit = false; } /* 桌面刚到前台：之前那下是点在别的窗口上的（比如点叉关窗口），不算 */
    if (c.feed({ ...s, t: Date.now(), blank: () => m.at(s.x, s.y) })) setTimeout(() => { if (m.selected() === 0) setPeek(!peek); }, 60); // 等桌面把图标选中再问：双击图标是打开它，不算
  }, 25);
}
const WIDGETS = ['weather', 'clock', 'sysinfo', 'fx', 'dates'];
const specOf = (id) => (WIDGETS.includes(id) ? S()[id] : S().boxes.find((b) => b.id === id) || S().notes.find((n) => n.id === id));
const kindOfCard = (id) => (WIDGETS.includes(id) ? id : S().boxes.some((b) => b.id === id) ? 'box' : 'note');
const shownBoxes = () => S().boxes.filter((b) => boxShown(b, (desktop.byBox[b.id] || []).length, desktop.problems.length));
const wanted = () => (S().cardsVisible ? [...shownBoxes().map((b) => b.id), ...S().notes.map((n) => n.id), ...WIDGETS.filter((k) => S()[k].show)] : []);
/** 换了显示器、分辨率后，卡片不能落在屏幕外 */
function onScreen(s) { const a = screen.getDisplayMatching({ x: s.x, y: s.y, width: s.w, height: s.h }).workArea; const w = Math.min(s.w, a.width), h = Math.min(s.h, a.height); return { x: Math.round(Math.min(Math.max(s.x, a.x), a.x + a.width - w)), y: Math.round(Math.min(Math.max(s.y, a.y), a.y + a.height - h)), width: w, height: h }; }
const HEAD = 38;
const boundsOf = (s) => { const b = onScreen(s); return s.collapsed ? { ...b, height: HEAD } : b; };

const CARD_URL = pathToFileURL(path.join(UI, 'card.html')).href;
const lock = (w) => { w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); w.webContents.on('will-navigate', (e) => { if (!e.url.startsWith(CARD_URL + '?')) e.preventDefault(); }); }; // 卡片由 window.open 打开，首次加载也算一次跳转
const webPreferences = { preload: path.join(HERE, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false }; /* 不要拼写检查：省得 Chromium 去下词典（关于页写了只在哪几件事上联网） */

// 所有卡片由一个隐藏的宿主窗口用 window.open 打开，共用一个渲染进程（各开各的时 7 张卡片要 486 MB，2026-12-17 实测）
let host = null, hostReady = null; const opening = new Set(), again = new Set(), names = new Map(); let seq = 0; // names：窗口名 → 卡片编号。窗口名每次都新起：沿用旧名时，旧窗口没销毁完就会被当成已有窗口，新卡片不出来
function ensureHost() {
  if (host && !host.isDestroyed()) return hostReady;
  const h = new BrowserWindow({ show: false, width: 10, height: 10, skipTaskbar: true, webPreferences }); host = h;
  h.webContents.on('will-navigate', (e) => e.preventDefault());
  h.webContents.setWindowOpenHandler(({ frameName }) => (names.has(frameName) ? { action: 'allow', outlivesOpener: true, overrideBrowserWindowOptions: { ...boundsOf(specOf(names.get(frameName))), show: false, frame: false, transparent: true, backgroundColor: '#00000000', resizable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, hasShadow: false, title: 'Deskforgeon', webPreferences } } : { action: 'deny' }));
  h.webContents.on('did-create-window', (w, { frameName }) => setupCard(names.get(frameName), w));
  h.webContents.on('render-process-gone', () => { for (const w of [...cards.values()]) if (!w.isDestroyed()) w.destroy(); if (!h.isDestroyed()) h.destroy(); if (host === h) host = null; opening.clear(); if (!quitting) setTimeout(syncCards, 1500); });
  hostReady = h.loadFile(path.join(UI, 'host.html')); return hostReady;
}
async function openCard(id) {
  if (opening.has(id)) { again.add(id); return; } if (cards.has(id) || !specOf(id)) return;
  opening.add(id); const name = `${id}#${++seq}`; names.set(name, id);
  try {
    await ensureHost(); if (!specOf(id)) return;
    const u = new URL(pathToFileURL(path.join(UI, 'card.html')).href); u.search = new URLSearchParams({ id, kind: kindOfCard(id), lang: S().lang });
    await host.webContents.executeJavaScript(`void window.open(${JSON.stringify(u.href)}, ${JSON.stringify(name)})`, true);
  } finally {
    opening.delete(id); names.delete(name); const want = !quitting && wanted().includes(id);
    // 打开的途中被关过、又要打开（快速开关卡片）：那时的请求因为「正在打开」没理，这里补上；途中改成不要了就关掉。以前要等 3 秒一次的巡检（2026-12-27，W11 偶发缺一张）
    if (!want) closeCard(id); else if (again.has(id) && !cards.has(id)) setImmediate(() => openCard(id)); again.delete(id);
  }
}
function setupCard(id, w) {
  cards.set(id, w); lock(w);
  w.once('ready-to-show', () => { if (w.isDestroyed()) return; w.setBounds(boundsOf(specOf(id))); w.setMovable(!specOf(id).locked); if (!peek) w.showInactive(); w.attached = win32.attachToDesktop(w); applyIcons(); });
  for (const ev of ['focus', 'blur', 'show']) w.on(ev, () => { for (const ms of [0, 100, 300]) setTimeout(() => { if (!w.isDestroyed()) win32.sendToBottom(w); }, ms); }); // 点击激活后 Windows 可能晚一点才把窗口提上来

  w.on('session-end', () => upd.sessionEnding()); // 关机、注销：不在这时装更新 // 点了会浮上来，立刻垫回去
  w.on('moved', () => { const s = specOf(id); if (!s || (S().screenKey && keyOf(displays()) !== S().screenKey)) return; /* 屏幕刚变、还没换到那套布局：不记，免得把原来的位置冲掉 */ const b = w.getBounds(); s.x = b.x; s.y = b.y; store.touch(); });
  w.on('closed', () => { if (cards.get(id) === w) cards.delete(id); if (!quitting && wanted().includes(id)) setTimeout(() => { if (!quitting && wanted().includes(id)) openCard(id); }, 1500); }); // 资源管理器重启会带走挂在它名下的窗口
}
function closeCard(id) { const w = cards.get(id); cards.delete(id); if (w && !w.isDestroyed()) w.destroy(); }
/** 卡片压在前台窗口上面就沉回去。Win+D 显示桌面再回来后，Windows 会把挂在桌面名下的卡片留在所有窗口上面（W23 复现），点窗口也压不下去。
 * 前台一换就查（系统事件），每 3 秒的巡检再查一遍兜底；前台是桌面本身或我们自己的窗口时不动 */
function keepDown(fg = win32.foregroundWindow()) {
  if (!fg || win32.isDesktop(fg)) return 0;
  const own = [...cards.values(), panel, host].filter((w) => w && !w.isDestroyed()).map(win32.hwndOf); let n = 0;
  for (const w of cards.values()) if (!w.isDestroyed() && w.isVisible() && win32.visibleBelow(w, own).length) { win32.sendToBottom(w); n++; } return n; // 和 W3 同一个判据：卡片下面不该有别人的窗口
}
/** 被排到桌面窗口下面的卡片提回来（显示桌面时最容易发生；这时前台正是桌面，keepDown 不管，所以单独每秒查） */
function unbury() { const live = [...cards.values()].filter((w) => !w.isDestroyed() && w.isVisible()); const low = new Set(win32.underDesktop(live.map(win32.hwndOf))); let n = 0; for (const w of live) if (low.has(win32.hwndOf(w))) { win32.sendToBottom(w); n++; } return n; }
function syncCards() {
  const want = wanted();
  for (const id of [...cards.keys()]) if (!want.includes(id)) closeCard(id);
  want.forEach(openCard); applyIcons(); sys.want(want.includes('sysinfo') && !peek); // 卡片不显示就不采样
}
/** 每秒的读数只发给系统信息卡片，不发给别的窗口 */
const sys = sysinfo({ settings: () => S().sysinfo, onView: (data) => { const w = cards.get('sysinfo'); if (w && !w.isDestroyed()) w.webContents.send('push', { type: 'sysinfo', data }); } });
/** 在线更新：经 Electron 的网络栈（走系统代理）。清单最大 64 KB */
const httpText = async (url) => { const r = await net.fetch(url, { signal: AbortSignal.timeout(20000), cache: 'no-store' }); if (!r.ok) throw new Error(`HTTP ${r.status}`); const x = await r.text(); if (x.length > 65536) throw new Error('TOO_BIG'); return x; };
const httpStream = async (url, { signal } = {}) => { const r = await net.fetch(url, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(3600000)]) : AbortSignal.timeout(3600000), cache: 'no-store' }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return { body: r.body }; };
let updStatus = null; const upd = updater({ current: app.getVersion(), settings: () => S().update, save: () => store.touch(), fetchText: httpText, openStream: httpStream, sources: () => sourcesFor(dCountry()), keys: () => KEYS, spawnInstaller, quit: () => app.quit(),
  cacheDir: () => path.join(process.env.LOCALAPPDATA || app.getPath('temp'), 'deskforgeon-updater'), // 程序缓存，不是用户数据；卸载时删（scripts/installer.nsh）
  notify: (v) => { push({ type: 'update', view: v }); if (v.status !== updStatus) { updStatus = v.status; buildTray(); } } });
const push = (msg) => { for (const w of [...cards.values(), panel]) if (w && !w.isDestroyed()) w.webContents.send('push', msg); };

/** 每个项目取一次，文件改过再取。返回 { url, done }；取不到时 url 为 null，界面显示空白方块，不拿错的图标顶替 */
function iconOf(it) {
  let stamp = 0; if (!it.shell) try { stamp = fs.lstatSync(it.file).mtimeMs; } catch { /* 刚删掉，下次重读时消失 */ }
  const px = Math.round(36 * Math.max(1, ...screen.getAllDisplays().map((d) => d.scaleFactor))); let c = iconCache.get(it.file); if (c && c.stamp === stamp && c.px === px) return c;
  c = { stamp, px, tries: 0, url: null, done: false, late: false }; iconCache.set(it.file, c);
  const load = () => (hooks.shellImage || shellImage)(it.file, px, it.category === 'images').then((i) => { c.url = nativeImage.createFromBitmap(Buffer.from(i.bits), { width: i.w, height: i.h }).toDataURL(); }, () => { const ms = ICON_RETRY[c.tries++]; if (ms) setTimeout(() => { if (iconCache.get(it.file) === c && !quitting) { c.late = true; load(); } }, ms); }) // 取不到过一会儿再取，取到了补画
    .then(() => { c.done = true; if (c.late && c.url) { clearTimeout(lateT); lateT = setTimeout(() => push({ type: 'desktop' }), 200); } }); c.ready = load();
  return c;
}
let lateT; const within = (ps, ms) => Promise.race([Promise.all(ps), new Promise((r) => setTimeout(r, ms))]);
const shellNames = new Map(); const loadShellNames = () => within(SHELL_ITEMS.map((s) => shellName(`::${s.clsid}`).then((n) => shellNames.set(s.key, n), () => {})), 3000); // 取不到用自带的名字
function readDesktop() {
  const { items, problems } = listDesktop(desktopDirs()); if (!SHOTS) items.unshift(...shellItems(win32.shellHidden, (s) => shellNames.get(s.key) || t(s.key))); for (const it of items) it.id = idOf(it.file);
  const now = new Set(items.map((i) => i.file)); for (const k of iconCache.keys()) if (!now.has(k) || k.startsWith('::')) iconCache.delete(k); // 回收站的图标会随空、满变化
  const folders = {}; for (const b of S().boxes) if (b.category === 'folder') { const r = listDesktop([b.folder], { limit: FOLDER_LIMIT }); for (const it of r.items) { it.box = b.id; it.id = idOf(it.file); } items.push(...r.items); folders[b.id] = { problem: r.problems[0]?.code || null, more: r.more }; }
  itemsById = new Map(items.map((i) => [i.id, i])); desktop = { items, problems, folders, byBox: assign(items, S().boxes, S().overrides) }; push({ type: 'desktop' }); syncCards(); watchFolders(); // 空着不显示的盒子来了文件要马上回来
}
/** 文件夹盒子的文件夹也盯着；盒子加了、删了、换了文件夹就重挂。监听不到的（网络盘等）靠 5 分钟一次的重读 */
const folderWatch = new Map(); function watchFolders() {
  const want = new Map(S().boxes.filter((b) => b.category === 'folder' && !desktop.folders?.[b.id]?.problem).map((b) => [b.id, b.folder])); // 读不了的（U 盘拔了）先不挂；回来后重挂，旧的监听跟不上换回来的文件夹
  for (const [id, x] of folderWatch) if (want.get(id) !== x.dir) { try { x.w?.close(); } catch { /* 已经关了 */ } folderWatch.delete(id); }
  for (const [id, dir] of want) if (!folderWatch.has(id)) { let w = null; try { w = fs.watch(dir, () => { clearTimeout(deb); deb = setTimeout(readDesktop, 400); }); w.on('error', () => {}); } catch { /* 文件夹不在：盒子里会说 */ } folderWatch.set(id, { dir, w }); }
}
let deb; function watchDesktop() { for (const d of desktopDirs()) { try { fs.watch(d, () => { clearTimeout(deb); deb = setTimeout(readDesktop, 400); }).on('error', () => {}); } catch { /* 读不了的目录 readDesktop 会报 */ } } setInterval(readDesktop, 5 * 60000); } // 监听可能漏，5 分钟兜底重读

const fetcher = (url, o) => net.fetch(url, o);
async function updateWeather(only) {
  if (!S().weather.show) return;
  await Promise.all(S().weather.cities.filter((c) => !only || c.id === only).map(async (c) => { const r = await wxOnce(c.id, () => refresh(fetcher, c, c.data)); if (!S().weather.cities.includes(c)) return; c.data = r.data; c.error = r.error; store.touch(); push({ type: 'weather' }); }));
}
/** 汇率：历史放在数据目录的 fx-rates.json（只是缓存，丢了就重新取一年）；卡片开着时每 3 小时问一次 ECB，没有新数据时几乎不花流量 */
const FX_FILE = () => path.join(dataDir, 'fx-rates.json'); let fxHist = null; const fx = { error: null, checked: null }; const fxOnce = singleFlight();
const fxLoad = () => { if (fxHist) return fxHist; try { fxHist = JSON.parse(fs.readFileSync(FX_FILE(), 'utf8')); } catch { fxHist = {}; } return fxHist; };
async function updateFx() {
  if (!S().fx.show) return; await fxOnce('fx', async () => {
    const r = await FXC.refresh(fetcher, fxLoad(), { base: hooks.fxBase || FXC.SOURCE.api }); fx.error = r.error; fx.checked = Date.now();
    if (!r.error && r.added) { fxHist = r.hist; try { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(FX_FILE() + '.tmp', JSON.stringify(fxHist)); fs.renameSync(FX_FILE() + '.tmp', FX_FILE()); } catch (e) { fx.error = `SAVE ${e.code || e.message}`; } }
    push({ type: 'fx' });
  });
}
/** 查不出来就当作在运行（宁可不清） */
const running = async () => (ASSUME_CLOSED ? new Set() : new Promise((res) => execFile('tasklist.exe', ['/FO', 'CSV', '/NH'], { windowsHide: true, maxBuffer: 1 << 24 }, (e, out) => res(e ? { has: () => true } : new Set(out.split(/\r?\n/).map((l) => (l.match(/^"([^"]+)"/) || [])[1]?.toLowerCase()).filter(Boolean))))));
const ASSUME_CLOSED = SELFTEST && arg('--clean-root') && process.argv.includes('--assume-closed'); // 只在自检、且只对造出来的目录有效
const cleanRoots = () => targets(arg('--clean-root') ? { localAppData: path.resolve(arg('--clean-root')), appData: path.join(path.resolve(arg('--clean-root')), 'Roaming') } : { localAppData: LOCAL, appData: process.env.APPDATA || app.getPath('appData'), temp: app.getPath('temp') });
const bin = () => (SELFTEST ? hooks.recycle : { query: recycleQuery, empty: recycleEmpty }); // 自检绝不碰真的回收站
const record = (kind) => path.join(dataDir, 'records', `${kind}-${new Date().toISOString().slice(0, 10)}.jsonl`);
// 空间分析：能看哪些盘；哪些东西不许移走。界面只能对列给它看过的项目动手（spaceSeen）
const spaceRoots = () => (SELFTEST ? hooks.spaceRoots || [] : drives()); const spaceSeen = new Map(); const see = (items) => items.map((x) => { spaceSeen.set(x.path, { name: x.name, bytes: x.shared ? 0 : x.bytes }); return { ...x, locked: protectedBy(x.path, spaceEnv()) }; });
let envCache = null; const spaceEnv = () => hooks.spaceEnv || (envCache ||= { home: app.getPath('home'), users: path.dirname(app.getPath('home')), system: ['SystemRoot', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'ProgramData'].map((k) => process.env[k]).filter(Boolean), known: ['desktop', 'documents', 'downloads', 'pictures', 'music', 'videos'].flatMap((k) => { try { return [app.getPath(k)]; } catch { return []; } }), own: [dataDir, path.dirname(process.execPath)] });
onSpaceProgress((m) => push({ type: 'space', bytes: m.bytes, dirs: m.dirs }));
// 收纳盒替换系统桌面图标。只在盒子真的显示出来、桌面读得到时才隐藏；盒子没了、关了就还回去，不留空桌面。
const icons = { hidden: 0 }; const gate = { open: !SELFTEST, heal: !SELFTEST };
function applyIcons() {
  if (!gate.open || quitting) return;
  const want = S().hideIcons && S().cardsVisible && !desktop.problems.length && S().boxes.some((b) => { const w = cards.get(b.id); return w && !w.isDestroyed() && (peek || w.isVisible()); });
  const l = win32.iconList(), act = iconStep(icons, { want, list: l, shown: !!l && win32.iconsVisible() === true, reg: win32.userDword(`${win32.EXPLORER}\\Advanced`, 'HideIcons') });
  if (act && win32.setIconsVisible(act === 'show')) { iconDone(icons, act, l); if (act === 'hide') tellOnce(); }
}
function tellOnce() { if (S().toldHide || SELFTEST) return; S().toldHide = true; store.touch(); tray.displayBalloon({ iconType: 'info', title: 'Deskforgeon', content: t('toldHide') }); }
// 隐私清理：自检时注册表挪到沙盒键、文件挪到造出来的目录；有 --clean-root 却没有沙盒键就拒绝，免得碰真记录
const REG_ROOT = SELFTEST && SANDBOX_KEY.test(arg('--reg-root') || '') ? arg('--reg-root') : null;
const privacyScope = () => (arg('--clean-root') ? (REG_ROOT ? { appData: path.join(path.resolve(arg('--clean-root')), 'Roaming'), localAppData: path.resolve(arg('--clean-root')), regRoot: REG_ROOT } : null) : { appData: process.env.APPDATA || app.getPath('appData'), localAppData: LOCAL, regRoot: '' });
const CLEAR_HISTORY = "[void][Windows.ApplicationModel.DataTransfer.Clipboard,Windows.ApplicationModel.DataTransfer,ContentType=WindowsRuntime]; $c=[Windows.ApplicationModel.DataTransfer.Clipboard]; if ($c::IsHistoryEnabled()) { $c::ClearHistory() } else { $true }";
const privacyCalls = [];
const ACTIONS = SELFTEST ? { dns: async () => { privacyCalls.push('dns'); return { ok: true }; }, clipboard: async () => { privacyCalls.push('clipboard'); return { ok: true }; } } : {
  dns: () => new Promise((res) => execFile('ipconfig.exe', ['/flushdns'], { windowsHide: true, timeout: 20000 }, (e) => res({ ok: !e, detail: e ? 'FAILED' : null }))),
  clipboard: () => new Promise((res) => { clipboard.clear(); const empty = clipboard.availableFormats().length === 0; execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', CLEAR_HISTORY], { windowsHide: true, timeout: 20000 }, (e, out) => { const hist = !e && /True/.test(out); res({ ok: empty && hist, detail: !empty ? 'CLIPBOARD_NOT_EMPTY' : hist ? null : 'HISTORY' }); }); }),
};
let lastPriv = null;
function setHideIcons(hide) { S().hideIcons = hide; store.touch(); applyIcons(); return !hide || !S().cardsVisible || win32.userTurnedOff() || icons.hidden !== 0; }
const openIt = (it) => (it.shell ? new Promise((r) => { const p = spawn('explorer.exe', [it.file], { detached: true, stdio: 'ignore' }); p.once('error', (e) => r(e.message)); p.once('spawn', () => { p.unref(); r(''); }); }) : shell.openPath(it.file));

const str = (v, max) => { if (typeof v !== 'string' || v.length > max) throw new Error('BAD_ARG'); return v; };
const int = (v, lo, hi) => { if (!Number.isFinite(v)) throw new Error('BAD_ARG'); return Math.round(Math.min(hi, Math.max(lo, v))); };
const newId = (p) => p + crypto.randomUUID().slice(0, 8);
/** 自检把对话框和回收站换成假的（造出来的桌面里的文件不进用户真的回收站） */
const REPO = 'https://github.com/deskforgeon/deskforgeon';
const LINKS = { storage: 'ms-settings:storagesense' /* Windows 自己的「存储」：要管理员的清理交给它 */, source: REPO, issues: `${REPO}/issues`, releases: `${REPO}/releases`, license: 'https://www.gnu.org/licenses/gpl-3.0.html', author: () => `https://www.pierceliu.top/${/^zh\b/.test(S().lang || '') ? 'zh' : 'en'}`,
  openmeteo: 'https://open-meteo.com/', ecb: FXC.SOURCE.link, hko: 'https://www.hko.gov.hk/en/gts/time/conversion.htm' };
/** Electron 自带的开源组件许可清单（Chromium 和它用的库）：装好的在程序目录，开发态在 node_modules */
const licensesFile = () => [path.join(path.dirname(process.execPath), 'LICENSES.chromium.html')].find((f) => fs.existsSync(f)) || null;
const hooks = { dialog: null, menu: null, trash: null, fxBase: null, notify: null, today: null, now: null, country: null, pickFolder: null, openExternal: null, recycle: null, spaceRoots: null, spaceEnv: null, downloads: null, displays: null, mouse: null, startDrag: null, shellImage: null, saveFile: null, openFile: null }; const ask = (w, o) => (hooks.dialog || ((x, y) => (x ? dialog.showMessageBox(x, y) : dialog.showMessageBox(y))))(w, o); // 从托盘菜单来的没有窗口
const idList = (v) => { if (!Array.isArray(v) || v.length > 5000) throw new Error('BAD_ARG'); return v; };
const boxById = (id) => { const b = S().boxes.find((x) => x.id === id); if (!b) throw new Error('BAD_ARG'); return b; };
const boxTitle = (b) => b.title || (b.category === 'folder' ? path.basename(b.folder) || b.folder : t(b.category)); const groupTitle = (g) => g.title || t(isPreset(g.id) ? g.id : 'groupName');
const boxOf = (it) => Object.keys(desktop.byBox).find((k) => desktop.byBox[k].includes(it)) ?? null;
function createGroup(b, w, ids) { if (b.groups.length >= 40) return; const g = { id: newId('g'), title: null }; b.groups.push(g); if (ids) api.assign({ ids, box: b.id, group: g.id }); store.touch(); w?.focus(); push({ type: 'rename', box: b.id, group: g.id }); } // 建好就让用户起名
const popup = (tpl, w) => { if (hooks.menu) hooks.menu(tpl); else Menu.buildFromTemplate(tpl).popup({ window: w }); }; // 自检把菜单换成记录
const sameFolder = (files) => files.length > 0 && new Set(files.map((x) => (x.shell ? '::' : path.dirname(x.file).toLowerCase()))).size === 1; // Windows 的菜单一次只能对一个文件夹里的东西
const pasteDir = (b) => (b.category === 'folder' ? b.folder : desktopDirs()[0]);
const ownerOf = (w) => (w && !w.isDestroyed() ? win32.hwndOf(w) : 0);
const failed = async (w, e) => { await ask(w, { type: 'error', message: t('shellFail'), detail: String(e?.message || e), buttons: [t('ok')] }); return { error: String(e?.message || e) }; }; // 失败要响
// 界面只传编号，不传路径；路径在这里由编号查出来
const api = {
  async box({ id }) { const b = S().boxes.find((x) => x.id === id), all = desktop.byBox[id] || [], v = viewOf(all, b, S().groupOf); const its = v.items, ic = its.map(iconOf); await within(ic.map((c) => c.ready), 1200); for (const c of ic) if (!c.done) c.late = true; return { box: { title: b.title, name: boxTitle(b), auto: b.category === 'folder' ? path.basename(b.folder) || b.folder : t(b.category), category: b.category, collapsed: b.collapsed, folder: b.folder || null }, folder: desktop.folders?.[id] || null, total: all.length, groups: v.groups.map((g) => ({ ...g, title: groupTitle(g) })), active: v.active, problems: desktop.problems.length, items: its.map((i, k) => ({ id: i.id, name: i.name, icon: ic[k].url, shell: !!i.shell, dir: !!i.isDir })) }; },
  async openItem({ id }) { const it = itemsById.get(id); if (!it) return { error: 'GONE' }; const e = await openIt(it); return { error: e || null }; },
  itemMenu({ id, ids }, w) {
    const it = itemsById.get(id); if (!it) return; const b = S().boxes.find((x) => x.id === boxOf(it)); if (!b) return; ids = idList(ids ?? [id]);
    const many = ids.length > 1, files = ids.map((i) => itemsById.get(i)).filter(Boolean), real = files.filter((x) => !x.shell); const sep = { type: 'separator' };
    // 和资源管理器的右键菜单一样的顺序和快捷键；Windows 自己的整份菜单在「显示更多选项」里（2026-12-22 用户：右键、快捷键都没了）
    popup([...(many ? [{ label: t('selected', { n: ids.length }), enabled: false }, sep] : [{ label: t('open'), accelerator: 'Enter', registerAccelerator: false, click: () => openIt(it) }, sep]),
      ...(real.length ? [{ label: t('cut'), accelerator: 'CmdOrCtrl+X', registerAccelerator: false, click: () => api.clip({ ids, cut: true }, w) }, { label: t('copy'), accelerator: 'CmdOrCtrl+C', registerAccelerator: false, click: () => api.clip({ ids }, w) }] : []),
      ...(!many && !it.shell ? [{ label: t('renameItem'), accelerator: 'F2', registerAccelerator: false, click: () => push({ type: 'renameItem', box: b.id, item: it.id }) }] : []),
      ...(real.length ? [{ label: t('toTrash'), accelerator: 'Delete', registerAccelerator: false, click: () => api.deleteItems({ ids }, w) }] : []), sep,
      { label: t('toGroup'), submenu: [...b.groups.map((g) => ({ label: groupTitle(g), click: () => api.assign({ ids, box: b.id, group: g.id }) })), ...(b.groups.length ? [sep] : []), { label: t('newGroup'), click: () => createGroup(b, w, ids) }, { label: t('ungroup'), click: () => api.assign({ ids, box: b.id, group: null }) }] },
      it.box ? { label: t('folderStay'), enabled: false } : { label: t('moveTo'), submenu: [...S().boxes.filter((b) => b.category !== 'folder').map((b) => ({ label: boxTitle(b), click: () => api.assign({ ids, box: b.id }) })), sep, { label: t('auto'), click: () => api.assign({ ids, box: null }) }] }, sep,
      ...(!many && !it.shell ? [{ label: t('reveal'), click: () => shell.showItemInFolder(it.file) }] : []),
      { label: t('properties'), accelerator: 'Alt+Enter', registerAccelerator: false, click: () => api.properties({ ids }, w) },
      { label: t('moreOptions'), enabled: sameFolder(files), click: () => api.moreMenu({ ids }, w) }], w);
  },
  /** 盒子空白处的右键：粘贴、新建分组、打开桌面（或这个文件夹） */
  boxMenu({ id }, w) {
    const b = boxById(id), dir = pasteDir(b);
    popup([{ label: t('paste'), accelerator: 'CmdOrCtrl+V', registerAccelerator: false, enabled: win32.clipboardHasFiles(), click: () => api.paste({ id }, w) }, { type: 'separator' }, { label: t('newGroup'), click: () => createGroup(b, w) }, { label: t(b.category === 'folder' ? 'folderOpen' : 'openDesktop'), click: () => shell.openPath(dir) }], w);
  },
  /** Ctrl+C、Ctrl+X：交给 Windows 的「复制」「剪切」，放进剪贴板的和资源管理器里复制的一样，哪里都能粘贴 */
  async clip({ ids, cut }, w) {
    const files = idList(ids).map((i) => itemsById.get(i)).filter((x) => x && !x.shell); if (!files.length) return { error: 'NONE' };
    if (!sameFolder(files)) { await ask(w, { type: 'info', message: t('mixedFolders'), buttons: [t('ok')] }); return { error: 'MIXED' }; }
    try { return await shellVerb(files.map((x) => x.file), ownerOf(w), cut ? 'cut' : 'copy'); } catch (e) { return failed(w, e); }
  },
  /** Ctrl+V：粘贴到桌面（文件夹盒子就粘贴到那个文件夹）。复制、移动都用 Windows 自己的复制引擎：同名时它来问、能撤销 */
  async paste({ id }, w) {
    const b = boxById(id), dest = pasteDir(b), c = win32.clipboardFiles(); if (!c?.files.length) return { error: 'EMPTY' };
    const same = (f) => path.resolve(path.dirname(f)).toLowerCase() === path.resolve(dest).toLowerCase(); const files = c.move ? c.files.filter((f) => !same(f)) : c.files; if (!files.length) return { ok: true, n: 0 }; // 剪切了又粘回原处：什么也不用做
    try { const r = await shellPaste({ files, dest, move: c.move, same: files.every(same), owner: ownerOf(w) }); if (r.ok && c.move) clipboard.clear(); /* 和资源管理器一样：剪切的东西粘贴过去后剪贴板就空了 */ readDesktop(); return { ...r, n: files.length }; } catch (e) { return failed(w, e); }
  },
  /** 从盒子往外拖：交给 Windows 的文件拖放，微信、浏览器、资源管理器都能接。给出去的只有「复制」「建快捷方式」，桌面上的文件不会被拖走 */
  dragOut({ ids }, w) {
    const items = idList(ids).map((i) => itemsById.get(i)).filter((x) => x && !x.shell && fs.existsSync(x.file)); if (!items.length) return { error: 'GONE' }; const files = items.map((x) => x.file);
    const url = iconCache.get(files[0])?.url; const from = items.every((x) => x.box === items[0].box) ? items[0].box || 'desktop' : null; push({ type: 'drag', from }); // 告诉盒子是从哪里拖出来的：拖回自己人那里是换分组，不是复制
    try { const go = hooks.startDrag || (SELFTEST ? () => {} : (wc, o) => wc.startDrag(o)); go(w.webContents, { file: files[0], files, icon: url ? nativeImage.createFromDataURL(url) : trayIcon() }); return { ok: true, n: files.length }; } finally { push({ type: 'drag', from: null }); }
  },
  /** 改名（F2）：就地改；快捷方式补回扩展名，普通文件改了扩展名先问；目标已有同名的就不改、说出来（绝不覆盖） */
  async renameItem({ id, name }, w) {
    const it = itemsById.get(id); if (!it || it.shell) return { error: 'GONE' }; const r = renameTarget(it.file, str(name, 300), it.isDir); if (r.error === 'SAME') return { ok: true, same: true };
    const say = async (code, raw = code) => { await ask(w, { type: 'info', message: t('renameFail', { name: it.name }), detail: t(`rename${code}`, { code: raw }), buttons: [t('ok')] }); return { error: raw }; };
    if (r.error) return say(r.error);
    if (r.extChanged && (await ask(w, { type: 'warning', message: t('renameExtQ'), detail: r.name, buttons: [t('renameExtYes'), t('cancel')], defaultId: 1, cancelId: 1 })).response !== 0) return { error: 'CANCELLED' };
    const to = path.join(path.dirname(it.file), r.name); let e = win32.renameNoReplace(it.file, to); if (e && e.startsWith('WIN') && fs.existsSync(to) && path.resolve(to).toLowerCase() !== path.resolve(it.file).toLowerCase()) e = 'EXISTS';
    if (e) return say(['EXISTS', 'IN_USE', 'GONE'].includes(e) ? e : 'OTHER', e);
    for (const k of ['overrides', 'groupOf']) if (Object.hasOwn(S()[k], it.file)) { S()[k][to] = S()[k][it.file]; delete S()[k][it.file]; } /* 用户给它定的盒子、分组跟着新名字走 */ store.touch(); readDesktop(); return { ok: true, name: r.name };
  },
  /** Alt+Enter、右键「属性」：Windows 自己的属性窗口 */
  async properties({ ids }, w) { const files = idList(ids).map((i) => itemsById.get(i)).filter(Boolean); if (!files.length || !sameFolder(files)) return { error: 'MIXED' }; try { return await shellVerb(files.map((x) => x.file), ownerOf(w), 'properties'); } catch (e) { return failed(w, e); } },
  /** 「显示更多选项」：Windows 自己的整份右键菜单（打开方式、发送到、压缩软件……）。里面的删除、重命名还走我们的（删除要先列名字确认、留记录） */
  async moreMenu({ ids, shift }, w) {
    const files = idList(ids).map((i) => itemsById.get(i)).filter(Boolean); if (!files.length || !sameFolder(files)) return { error: 'MIXED' };
    try { const r = await shellMenu(files.map((x) => x.file), ownerOf(w), !!shift, win32.allowForeground); if (r.chose === 'delete') await api.deleteItems({ ids: files.map((x) => x.id) }, w); else if (r.chose === 'rename' && files.length === 1) push({ type: 'renameItem', box: boxOf(files[0]), item: files[0].id }); else if (r.invoked) setTimeout(readDesktop, 800); return r; } catch (e) { return failed(w, e); }
  },
  /** Delete 键、右键「删除」：移到回收站。先列名字问，没删掉的说出原因 */
  async deleteItems({ ids }, w) {
    const items = idList(ids).map((i) => itemsById.get(i)).filter(Boolean); if (!items.length) return { deleted: 0, skipped: {} };
    const confirm = (names) => confirmTrash(w, names);
    const r = await trashItems(items, { own: (it) => (it.box ? S().boxes.find((b) => b.id === it.box)?.folder : desktopDirs()[0]), confirm, trash: hooks.trash || ((f) => shell.trashItem(f)), journalFile: path.join(dataDir, 'records', `trash-${new Date().toISOString().slice(0, 10)}.jsonl`) });
    if (r.cancelled) return r; readDesktop();
    const why = REASONS.filter((k) => r.skipped[k]).map((k) => `${t(`trash${k}`)}: ${r.skipped[k]}`); // 失败要响：没删掉的说清几项、为什么
    if (why.length) await ask(w, { type: r.deleted ? 'info' : 'error', message: t('trashNot', { n: Object.values(r.skipped).reduce((a, b) => a + b, 0) }), detail: (r.deleted ? `${t('trashDone', { n: r.deleted })}\n\n` : '') + why.join('\n'), buttons: [t('ok')] });
    return r;
  },
  assign({ ids, box, group }) { for (const it of idList(ids).map((i) => itemsById.get(i))) if (it) place(S(), it, boxOf(it), { box, group }); store.touch(); readDesktop(); },
  pickGroup({ id, group }) { const b = boxById(id); b.active = b.groups.some((g) => g.id === group) ? group : null; store.touch(); },
  addGroup({ id }, w) { // 删掉过的预置分组可以从这里加回来
    const b = boxById(id), miss = missingPresets(b); if (!miss.length) { createGroup(b, w); return; }
    Menu.buildFromTemplate([{ label: t('newGroup'), click: () => createGroup(b, w) }, { type: 'separator' }, ...miss.map((p) => ({ label: t('restoreGroup', { g: t(p) }), click: () => { b.groups.push({ id: p, title: null }); store.touch(); push({ type: 'desktop' }); } }))]).popup({ window: w });
  },
  renameGroup({ id, group, title }) { const g = boxById(id).groups.find((x) => x.id === group); if (!g) return; const v = str(title, 40).trim(); g.title = v && v !== (isPreset(g.id) ? t(g.id) : '') ? v : isPreset(g.id) ? null : g.title; store.touch(); },
  groupMenu({ id, group }, w) { const g = boxById(id).groups.find((x) => x.id === group); if (!g) return; Menu.buildFromTemplate([{ label: t('rename'), click: () => push({ type: 'rename', box: id, group }) }, { label: t('delGroup'), click: () => api.deleteGroup({ id, group }, w) }]).popup({ window: w }); },
  async deleteGroup({ id, group }, w) {
    const b = boxById(id), g = b.groups.find((x) => x.id === group); if (!g) return; const n = Object.values(S().groupOf).filter((x) => x === group).length;
    if (n) { const r = await dialog.showMessageBox(w, { type: 'question', message: t('delGroupQ', { g: groupTitle(g) }), detail: t('delGroupD', { n, b: boxTitle(b) }), buttons: [t('delGroup'), t('cancel')], defaultId: 1, cancelId: 1 }); if (r.response !== 0) return; }
    removeGroup(S(), id, group); store.touch(); push({ type: 'desktop' });
  },
  /** 文件夹盒子：选一个文件夹，放成一张新卡片。文件留在原处 */
  async addFolderBox(_a, w) {
    const r = hooks.pickFolder ? await hooks.pickFolder() : await dialog.showOpenDialog(w || undefined, { title: t('folderPick'), properties: ['openDirectory', 'dontAddToRecent'] }); if (r.canceled || !r.filePaths?.[0]) return { cancelled: true };
    const dir = path.resolve(r.filePaths[0]), why = folderProblem(dir, { desktops: desktopDirs(), boxes: S().boxes }); if (why) { await ask(w, { type: 'info', message: t(`folderErr${why}`), detail: dir, buttons: [t('ok')] }); return { error: why }; }
    const a = area(), k = S().boxes.filter((b) => b.category === 'folder').length % 6; const b = { id: 'f' + crypto.randomUUID().slice(0, 8), category: 'folder', folder: dir, title: null, groups: [], active: null, collapsed: false, locked: false, x: Math.round(a.x + a.width / 2 - CARD.w / 2 + k * 28), y: a.y + 80 + k * 28, w: CARD.w, h: CARD.h };
    setPeek(false); S().boxes.push(b); S().cardsVisible = true; store.touch(); readDesktop(); syncCards(); return { id: b.id };
  },
  async changeFolder({ id }, w) { const b = boxById(id); if (b.category !== 'folder') throw new Error('BAD_ARG'); const r = hooks.pickFolder ? await hooks.pickFolder() : await dialog.showOpenDialog(w, { title: t('folderPick'), defaultPath: b.folder, properties: ['openDirectory', 'dontAddToRecent'] }); if (r.canceled || !r.filePaths?.[0]) return { cancelled: true };
    const dir = path.resolve(r.filePaths[0]), why = folderProblem(dir, { desktops: desktopDirs(), boxes: S().boxes.filter((x) => x !== b) }); if (why) { await ask(w, { type: 'info', message: t(`folderErr${why}`), detail: dir, buttons: [t('ok')] }); return { error: why }; }
    b.folder = dir; b.active = null; store.touch(); readDesktop(); return { ok: true }; },
  /** 移除文件夹盒子：只去掉盒子，文件夹和文件不动；那个文件夹里文件的分组记录一起清掉 */
  boxHideEmpty({ id, value }) { const b = boxById(id); if (b.category === 'folder') throw new Error('BAD_ARG'); b.hideEmpty = !!value; store.touch(); syncCards(); return { ok: true, shown: boxShown(b, (desktop.byBox[id] || []).length, desktop.problems.length) }; },
  boxList() { return S().boxes.filter((b) => b.category !== 'folder').map((b) => ({ id: b.id, title: boxTitle(b), hideEmpty: !!b.hideEmpty, n: (desktop.byBox[b.id] || []).length })); },
  async removeBox({ id }, w) { const b = boxById(id); if (b.category !== 'folder') throw new Error('BAD_ARG');
    const r = await ask(w, { type: 'question', message: t('folderRemoveQ', { b: boxTitle(b) }), detail: `${t('folderRemoveD')}\n\n${b.folder}`, buttons: [t('folderRemove'), t('cancel')], defaultId: 1, cancelId: 1 }); if (r.response !== 0) return { cancelled: true };
    for (const it of desktop.byBox[id] || []) delete S().groupOf[it.file]; S().boxes = S().boxes.filter((x) => x !== b); store.touch(); readDesktop(); syncCards(); return { ok: true }; },
  folderMenu({ id }, w) { const b = boxById(id); if (b.category !== 'folder') return; Menu.buildFromTemplate([{ label: t('folderOpen'), click: () => shell.openPath(b.folder) }, { label: t('folderChange'), click: () => api.changeFolder({ id }, w) }, { type: 'separator' }, { label: t('folderRemove'), click: () => api.removeBox({ id }, w) }]).popup({ window: w }); },
  renameBox({ id, title }) { const b = S().boxes.find((x) => x.id === id); b.title = str(title, 40).trim() || null; store.touch(); },
  collapse({ id }, w) { const b = S().boxes.find((x) => x.id === id); b.collapsed = !b.collapsed; w.setBounds(boundsOf(b)); store.touch(); return b.collapsed; },
  cardLock({ id }) { return !!specOf(id)?.locked; },
  setLock({ id, on }, w) { const s = specOf(id); if (!s) return false; s.locked = !!on; w.setMovable(!s.locked); store.touch(); return s.locked; },
  resize({ id, w: nw, h: nh }, w) { const s = specOf(id); if (!s || s.collapsed || s.locked) return; s.w = int(nw, 200, 1200); s.h = int(nh, 120, 1000); w.setBounds({ x: s.x, y: s.y, width: s.w, height: s.h }); store.touch(); },
  note({ id }) { return S().notes.find((n) => n.id === id); },
  saveNote({ id, text, color, kind, items }) { const n = S().notes.find((x) => x.id === id); if (!n) throw new Error('GONE'); if (text !== undefined) n.text = str(text, 200000); if (items !== undefined) n.items = NOTES.cleanItems(items); if (kind !== undefined) { if (!NOTES.KINDS.includes(kind)) throw new Error('BAD_ARG'); n.kind = kind; } if (color !== undefined) n.color = int(color, 0, 4); store.touch(); },
  newNote(_a, w) { setPeek(false); const b = w ? w.getBounds() : { x: 200, y: 100 }; const n = { id: 'n' + crypto.randomUUID().slice(0, 8), text: '', kind: 'text', items: [], color: S().notes.length % 5, x: b.x + 28, y: b.y + 28, w: w ? b.width : CARD.w, h: w ? b.height : CARD.h }; S().notes.push(n); S().cardsVisible = true; store.touch(); syncCards(); return n.id; },
  async deleteNote({ id }, w) {
    const n = S().notes.find((x) => x.id === id); if (!n) return;
    if (n.text.trim() || n.items?.some((x) => x.text.trim())) { const r = await dialog.showMessageBox(w, { type: 'warning', message: t('delNoteQ'), buttons: [t('del'), t('cancel')], defaultId: 1, cancelId: 1 }); if (r.response !== 0) return; }
    S().notes = S().notes.filter((x) => x.id !== id); store.touch(); syncCards();
  },
  weather() { const x = S().weather, c = x.cities.find((y) => y.id === x.active) || x.cities[0]; return { cities: x.cities.map((y) => ({ id: y.id, name: y.name, region: y.region, temp: y.data?.temp ?? null, stale: !!y.error })), active: c?.id ?? null, city: c ? { name: c.name, region: c.region } : null, data: c?.data || null, error: c?.error || null, attribution: PROVIDER.attribution }; },
  pickCity({ id }) { S().weather.active = id; store.touch(); },
  fx() { const h = fxLoad(), x = S().fx; return { pairs: FXC.view(h, x.pairs, x.range), range: x.range, latest: FXC.latestDate(h), currencies: FXC.currencies(h), error: fx.error, checked: fx.checked, max: FXC.MAX_PAIRS }; },
  fxRange({ range }) { if (!FXC.RANGES[range]) throw new Error('BAD_ARG'); S().fx.range = range; store.touch(); push({ type: 'fx' }); },
  addPair({ base, quote }) {
    const p = S().fx.pairs, ok = (c) => typeof c === 'string' && /^[A-Z]{3}$/.test(c) && FXC.currencies(fxLoad()).includes(c); if (!ok(base) || !ok(quote) || base === quote) return { ok: false, error: 'BAD_PAIR' };
    if (p.some((x) => x.base === base && x.quote === quote)) return { ok: true }; if (p.length >= FXC.MAX_PAIRS) return { ok: false, error: 'LIMIT' }; p.push({ id: newId('p'), base, quote }); store.touch(); push({ type: 'fx' }); return { ok: true };
  },
  async retryFx() { await updateFx(); },
  fxSource() { shell.openExternal(FXC.SOURCE.link); },
  dates() { const x = S().dates, today = dToday(), country = dCountry(), region = HOL.resolve(x.holidays, country);
    return { today, rows: DT.view(x.items, today), items: x.items, notify: x.notify, cal2: x.cal2, max: DT.MAX_ITEMS, range: DT.lunarRange(), view: x.view, weekStart: x.weekStart, firstDay: x.weekStart === 'auto' ? firstDay(country) : Number(x.weekStart), autoFirstDay: firstDay(country), holidays: x.holidays, region, autoRegion: HOL.resolve('auto', country), country, coverage: HOL.coverage(region) }; },
  saveDate({ item }) { const x = S().dates, it = DT.clean(item, dToday()); if (it.id) { const i = x.items.findIndex((y) => y.id === it.id); if (i < 0) throw new Error('GONE'); x.items[i] = it; } else { if (x.items.length >= DT.MAX_ITEMS) return { ok: false, error: 'LIMIT' }; it.id = newId('d'); x.items.push(it); }
    store.touch(); push({ type: 'dates' }); checkDates(); return { ok: true, id: it.id }; },
  removeDate({ id }) { const x = S().dates, i = x.items.findIndex((y) => y.id === id); if (i < 0) return; x.items.splice(i, 1); store.touch(); push({ type: 'dates' }); },
  clock() { return { zones: S().clock.zones.map((z) => ({ id: z.id, tz: z.tz, name: zoneName(z, S().lang, t('local')) })) }; },
  async retryWeather() { await updateWeather(); },
  arrange() { arrangeCards(); },
  openPanel({ tab }) { openPanel(tab); },
  attribution() { shell.openExternal(PROVIDER.link); },
  /** 关于：版本、许可、来源、联网的是哪几样、数据放在哪 */
  about() { return { version: app.getVersion(), dataDir, electron: process.versions.electron, licenses: !!licensesFile() }; },
  openLink({ key }) { const u = Object.hasOwn(LINKS, key) ? LINKS[key] : null; if (u) (hooks.openExternal || ((x) => shell.openExternal(x)))(typeof u === 'function' ? u() : u); }, // 只开这张表里的地址，界面传不进别的网址
  openDataDir() { return shell.openPath(dataDir); },
  async openLicenses() { const f = licensesFile(); if (!f) return { error: 'MISSING' }; const e = await shell.openPath(f); return { error: e || null }; },
  updateState() { return upd.view(); },
  updateCheck() { return upd.check({ manual: true }); },
  updateDownload() { return upd.download(); },
  updateInstall() { return upd.install(); },
  sysinfo() { return { view: sys.view(), gpu: S().sysinfo.gpu, net: S().sysinfo.net }; },
  settings() { return { lang: S().lang, hideIcons: S().hideIcons, showWeather: S().weather.show, showClock: S().clock.show, showSysinfo: S().sysinfo.show, showFx: S().fx.show, showDates: S().dates.show, dblHide: S().dblHide, backups: listBackups(backupDir()), autostart: app.isPackaged ? app.getLoginItemSettings().openAtLogin : null, problem: store.problem }; },
  async searchCity({ name }) { try { const q = str(name, 80).trim(); return { list: tidyNames(await searchCity(fetcher, q, S().lang), q, S().lang) }; } catch (e) { return { error: String(e.message) }; } },
  async addCity({ city }) {
    const x = S().weather, lat = Number(city?.lat), lon = Number(city?.lon); if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error('BAD_ARG'); const same = x.cities.find((c) => c.lat === lat && c.lon === lon); if (same) { x.active = same.id; store.touch(); push({ type: 'weather' }); return { ok: true }; }
    if (x.cities.length >= 10) return { ok: false, error: 'LIMIT' }; const c = { id: newId('c'), name: str(city.name, 100), region: str(city.region, 200), lat, lon, data: null, error: null }; x.cities.push(c); x.active = c.id; store.touch(); push({ type: 'weather' }); updateWeather(c.id); return { ok: true };
  },
  addZone({ zone }) {
    const z = S().clock.zones; if (z.length >= 12) return { ok: false, error: 'LIMIT' }; const known = CITIES.find((c) => c.key === zone?.key); if (!known && zone?.tz !== null && !validTz(zone?.tz)) return { ok: false, error: 'BAD_TZ' };
    const n = known ? { key: known.key, tz: known.tz } : zone.tz === null ? { tz: null } : { name: str(zone.name, 100), tz: zone.tz }; if (!z.some((y) => y.tz === n.tz && y.key === n.key && y.name === n.name)) z.push({ id: newId('z'), ...n }); store.touch(); push({ type: 'clock' }); return { ok: true };
  },
  /** 城市、时区两张表共用：删掉，往上挪一位，或拖到第 to 位 */
  editList({ list, id, act, to }) {
    const own = list === 'cities' ? S().weather : list === 'zones' ? S().clock : list === 'pairs' ? S().fx : null; if (!own) throw new Error('BAD_ARG'); const l = own[list], i = l.findIndex((x) => x.id === id); if (i < 0) return;
    if (act === 'remove') l.splice(i, 1); else if (act === 'up' && i) l.splice(i - 1, 0, l.splice(i, 1)[0]); else if (act === 'move') { if (!moveTo(l, id, to)) return; } store.touch(); push({ type: { cities: 'weather', zones: 'clock', pairs: 'fx' }[list] });
  },
  async set({ key, value }) {
    if (key === 'lang' && LOCALES[value]) { S().lang = value; buildTray(); push({ type: 'lang', lang: value }); } else if (key === 'showWeather') { S().weather.show = !!value; syncCards(); updateWeather(); } else if (key === 'showClock') { S().clock.show = !!value; syncCards(); } else if (key === 'showSysinfo') { S().sysinfo.show = !!value; syncCards(); } else if (key === 'showFx') { S().fx.show = !!value; syncCards(); updateFx(); } else if (key === 'showDates') { S().dates.show = !!value; syncCards(); } else if (key === 'datesNotify') { S().dates.notify = !!value; push({ type: 'dates' }); checkDates(); } else if (key === 'datesCal2' && DT.CAL2.includes(value)) { S().dates.cal2 = value; push({ type: 'dates' }); } else if (key === 'datesView' && DT.VIEWS.includes(value)) { S().dates.view = value; } else if (key === 'datesWeekStart' && DT.WEEK_STARTS.includes(value)) { S().dates.weekStart = value; push({ type: 'dates' }); } else if (key === 'datesHolidays' && HOL.REGIONS.includes(value)) { S().dates.holidays = value; push({ type: 'dates' }); } else if (key === 'updateMode' && ['auto', 'notify', 'off'].includes(value)) { S().update.mode = value; push({ type: 'update', view: upd.view() }); } else if (key === 'sysGpu' || key === 'sysNet') { S().sysinfo[key === 'sysGpu' ? 'gpu' : 'net'] = typeof value === 'string' && value.length < 300 ? value : null; push({ type: 'sysinfo' }); }
    else if (key === 'dblHide') { S().dblHide = !!value; if (!value) setPeek(false); }
    else if (key === 'hideIcons') { const ok = setHideIcons(!!value); buildTray(); return { ok }; } else if (key === 'autostart' && app.isPackaged) { app.setLoginItemSettings({ openAtLogin: !!value }); return { ok: app.getLoginItemSettings().openAtLogin === !!value }; } else return { ok: false };
    store.touch(); push({ type: 'settings' }); return { ok: true };
  },
  /** 布局、便签、设置导出成一个文件 */
  async exportState(_a, w) {
    const name = `Deskforgeon-${new Date().toISOString().slice(0, 10)}.json`; const r = hooks.saveFile ? await hooks.saveFile() : await dialog.showSaveDialog(w, { defaultPath: path.join(app.getPath('documents'), name), filters: [{ name: 'JSON', extensions: ['json'] }] }); if (r.canceled || !r.filePath) return { cancelled: true };
    try { fs.writeFileSync(r.filePath, toExport(S(), app.getVersion())); return { ok: true }; } catch (e) { return { error: e.code || 'FAILED' }; }
  },
  async importState(_a, w) {
    const r = hooks.openFile ? await hooks.openFile() : await dialog.showOpenDialog(w, { properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] }); if (r.canceled || !r.filePaths?.[0]) return { cancelled: true };
    try { if (fs.statSync(r.filePaths[0]).size > MAX_BYTES) return { error: 'BAD' }; return await restoreState(parseExport(fs.readFileSync(r.filePaths[0], 'utf8'), VERSION), w); } catch (e) { return { error: e.code || 'BAD' }; }
  },
  async restoreBackup({ name }, w) { try { return await restoreState(readBackup(backupDir(), str(name, 60), VERSION), w); } catch (e) { return { error: e.code || 'BAD' }; } },
  async scan() {
    if (busy) return { error: 'BUSY' }; busy = true;
    try {
      lastScan = await scan(await cleanRoots(), { running: await running() }); const list = lastScan.targets.map((x) => ({ id: x.id, group: x.group, on: x.on, dirs: x.dirs, files: x.files.length, bytes: x.bytes, blocked: x.blocked, problems: x.problems.length }));
      try { const q = await bin()?.query(); if (q) { lastScan.recycle = q; list.push({ id: 'recycle', group: 'confirm', on: false, dirs: [], files: q.count, bytes: q.bytes, blocked: null, problems: 0 }); } } catch { list.push({ id: 'recycle', group: 'confirm', on: false, dirs: [], files: 0, bytes: 0, blocked: null, problems: 1 }); } // 查不到要说，不当成空的
      return { id: lastScan.id, targets: list };
    } finally { busy = false; }
  },
  async privacyScan() {
    if (busy) return { error: 'BUSY' }; const scope = privacyScope(); if (!scope) return { error: 'NO_SANDBOX' }; busy = true;
    try { lastPriv = await privacyScan(await privacyTargets({ ...scope, sql }), { reg, sql, running: await running() }); return { id: lastPriv.id, targets: lastPriv.targets.map(({ id, group, on, records, unit, bytes, blocked, problems, action }) => ({ id, group, on, records, unit, bytes, blocked, problems, action })) }; } finally { busy = false; }
  },
  async privacyClean({ scanId, ids }) {
    if (busy || !lastPriv || lastPriv.id !== scanId || !Array.isArray(ids)) return { error: 'STALE_SCAN' }; busy = true; const s = lastPriv; lastPriv = null; // 一次扫描只能用一次
    try { return await privacyClean(s, ids, { journalFile: path.join(dataDir, 'records', `privacy-${new Date().toISOString().slice(0, 10)}.jsonl`), reg, sql, actions: ACTIONS, running: await running() }); } finally { busy = false; }
  },
  async clean({ scanId, ids }, w) {
    if (busy || !lastScan || lastScan.id !== scanId || !Array.isArray(ids)) return { error: 'STALE_SCAN' }; busy = true; const s = lastScan;
    try {
      const wantBin = ids.includes('recycle') && !!s.recycle; let recycle = null;
      if (wantBin) { const r = await ask(w, { type: 'warning', message: t('recycleQ', { n: s.recycle.count }), detail: t('recycleQD'), buttons: [t('recycleYes'), t('cancel')], defaultId: 1, cancelId: 1 }); if (r.response !== 0) return { cancelled: true }; recycle = { ...bin(), seen: s.recycle, roots: SELFTEST ? [] : drives() }; }
      lastScan = null; // 一次扫描只能用一次
      return await clean(s, ids.filter((x) => x !== 'recycle'), { journalFile: record('clean'), running: await running(), recycle, onProgress: (n, of) => push({ type: 'clean', n, of }) });
    } finally { busy = false; }
  },
  /** 空间分析（只读）：盘的列表、扫一个盘、看一层、最大的 50 个、「下载」里的旧安装包 */
  spaceDrives() { return spaceRoots(); },
  async spaceScan({ root }) { if (!spaceRoots().includes(root)) return { error: 'BAD_ROOT' }; spaceSeen.clear(); return askSpace('scan', { root }); },
  spaceCancel() { stopSpace(); },
  async spaceList({ dir }) { const r = await askSpace('list', { dir: str(dir, 32767) }); return r.error ? r : { ...r, items: see(r.items) }; },
  async spaceTop() { const r = await askSpace('top'); return r.error ? r : { items: see(r.items) }; },
  async spaceInstallers() { try { return { items: see(await oldInstallers(SELFTEST ? hooks.downloads : app.getPath('downloads'))) }; } catch (e) { return { error: e.code || 'FAILED' }; } },
  spaceReveal({ path: p }) { if (spaceSeen.has(p)) shell.showItemInFolder(p); },
  /** 移到回收站：只能是列出来过、又不受保护的；先列名字问，再核对原处确实没了 */
  async spaceTrash({ paths }, w) {
    if (!Array.isArray(paths) || paths.length > 1000) throw new Error('BAD_ARG'); const items = paths.filter((p) => spaceSeen.has(p)).map((p) => ({ file: p, ...spaceSeen.get(p) })); if (!items.length) return { deleted: 0, skipped: {} };
    const r = await trashItems(items, { own: (it) => (protectedBy(it.file, spaceEnv()) ? null : path.dirname(it.file)), confirm: (names) => confirmTrash(w, names), trash: hooks.trash || ((f) => shell.trashItem(f)), journalFile: record('trash') });
    if (!r.cancelled) { const gone = items.filter((x) => !fs.existsSync(x.file)); for (const x of gone) spaceSeen.delete(x.file); await askSpace('forget', { items: gone.map((x) => ({ path: x.file, bytes: x.bytes })) }); } return r;
  },
};
/** 移到回收站之前：列出名字请人确认 */
async function confirmTrash(w, names) { const r = await ask(w, { type: 'warning', message: names.length === 1 ? t('trashQ1', { name: names[0] }) : t('trashQ', { n: names.length }), detail: `${names.length > 1 ? names.slice(0, 10).join('\n') + (names.length > 10 ? `\n${t('trashMore', { n: names.length - 10 })}` : '') + '\n\n' : ''}${t('trashD')}`, buttons: [t('toTrash'), t('cancel')], defaultId: 0, cancelId: 1 }); return r.response === 0; }
const backupDir = () => path.join(dataDir, 'backups');
/** 自动备份：每天一份；存不了只记下，不拦着用 */
function autoBackup(force = false) { if (store.problem) return null; try { return saveBackup(backupDir(), S(), { force }); } catch (e) { console.error(e); return null; } }
/** 换成备份里的布局、便签、设置：先问，再把现在的存一份（所以还能换回来），然后所有卡片重开。桌面上的文件一个不动 */
async function restoreState(from, w) {
  const n = from.notes.length; if ((await ask(w, { type: 'warning', message: t('restoreQ'), detail: t('restoreD', { n }), buttons: [t('restoreYes'), t('cancel')], defaultId: 1, cancelId: 1 })).response !== 0) return { cancelled: true };
  store.flush(); if (!store.problem) saveBackup(backupDir(), S(), { force: true }); /* 存不下现在的就抛，不往下换 */ setPeek(false);
  const next = restored(from, S()); migrate(next, area()); for (const id of [...cards.keys()]) closeCard(id); store.replace(next, defaults()); screensNow(); readDesktop(); syncCards(); buildTray(); push({ type: 'lang', lang: S().lang }); updateWeather(); if (!SELFTEST) updateFx(); return { ok: true };
}
/** 从外面拖文件进盒子。本来就在这个文件夹里的只换盒子、分组；别处来的复制一份进来（原件不动），同名时 Windows 来问 */
async function dropFiles(paths, { id, group } = {}, w) {
  const b = boxById(id), dest = pasteDir(b); const norm = (p) => path.resolve(p).toLowerCase(); const list = idList(paths).filter((p) => typeof p === 'string' && p && path.isAbsolute(p) && fs.existsSync(p));
  if (!list.length) { await ask(w, { type: 'info', message: t('dropNone'), detail: t('dropNoneD'), buttons: [t('ok')] }); return { error: 'NO_FILE' }; }
  const known = new Map([...itemsById.values()].filter((x) => (b.category === 'folder' ? x.box === b.id : !x.box)).map((x) => [norm(x.file), x])); const here = list.filter((p) => known.has(norm(p))), away = list.filter((p) => !known.has(norm(p)) && norm(path.dirname(p)) !== norm(dest));
  if (here.length) api.assign({ ids: here.map((p) => known.get(norm(p)).id), box: id, group }); if (!away.length) return { ok: true, assigned: here.length, copied: 0 };
  try {
    const r = await shellPaste({ files: away, dest, move: false, same: false, owner: ownerOf(w) }); readDesktop(); const names = new Set(away.map((p) => norm(path.join(dest, path.basename(p)))));
    const fresh = [...itemsById.values()].filter((x) => names.has(norm(x.file)) && !known.has(norm(x.file))); if (fresh.length) api.assign({ ids: fresh.map((x) => x.id), box: id, group }); return { ...r, assigned: here.length, copied: fresh.length }; // 拖进哪个盒子就留在哪个盒子
  } catch (e) { return failed(w, e); }
}
ipcMain.handle('drop', (e, paths, to) => { if (!e.senderFrame?.url.startsWith(pathToFileURL(UI).href)) throw new Error('NOT_ALLOWED'); return dropFiles(paths, to, BrowserWindow.fromWebContents(e.sender)); });
ipcMain.on('locales', (e) => { e.returnValue = LOCALES; });
ipcMain.handle('call', (e, name, a) => {
  if (!e.senderFrame?.url.startsWith(pathToFileURL(UI).href) || !Object.hasOwn(api, name)) throw new Error('NOT_ALLOWED');
  return api[name](a || {}, BrowserWindow.fromWebContents(e.sender));
});

function openPanel(tab = 'cleanup') {
  if (panel && !panel.isDestroyed()) { panel.show(); panel.focus(); panel.webContents.send('push', { type: 'tab', tab }); return panel; }
  panel = new BrowserWindow({ width: 560, height: 640, minWidth: 440, minHeight: 480, title: 'Deskforgeon', autoHideMenuBar: true, backgroundColor: '#f4f5f2', show: false, webPreferences }); lock(panel);
  panel.removeMenu(); panel.loadFile(path.join(UI, 'panel.html'), { query: { tab, lang: S().lang } }); panel.once('ready-to-show', () => panel.show()); panel.on('closed', stopSpace); return panel;
}
function trayIcon() { // 三个方块：收纳盒
  const n = 32, b = Buffer.alloc(n * n * 4); const fill = (x0, y0, x1, y1, [r, g, bl]) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) b.set([bl, g, r, 255], (y * n + x) * 4); };
  fill(3, 3, 15, 15, [47, 125, 107]); fill(17, 3, 29, 15, [232, 163, 61]); fill(3, 17, 29, 29, [47, 125, 107]); return nativeImage.createFromBitmap(b, { width: n, height: n, scaleFactor: 2 });
}
function buildTray() {
  if (!tray) { tray = new Tray(trayIcon()); tray.setToolTip('Deskforgeon'); tray.on('double-click', () => openPanel('cleanup')); }
  const ready = upd.view(); tray.setContextMenu(Menu.buildFromTemplate([...(ready.status === 'ready' ? [{ label: t('trayUpdate', { v: ready.version }), click: () => upd.install() }, { type: 'separator' }] : []), { label: t('newNote'), click: () => api.newNote({}, null) }, { label: t('newFolderBox'), click: () => api.addFolderBox({}, null) }, { label: t('cleanup'), click: () => openPanel('cleanup') }, { label: t('settings'), click: () => openPanel('settings') }, { type: 'separator' },
    { label: t('arrange'), click: arrangeCards }, { label: t('showCards'), type: 'checkbox', checked: S().cardsVisible, click: (m) => { setPeek(false); S().cardsVisible = m.checked; store.touch(); syncCards(); } },
    { label: t('hideIcons'), type: 'checkbox', checked: S().hideIcons, click: (m) => { setHideIcons(m.checked); buildTray(); } }, { type: 'separator' }, { label: t('quit'), click: () => app.quit() }]));
}
const restoreIcons = () => { try { if (gate.open && (icons.hidden || store?.data.hideIcons) && !win32.userTurnedOff()) win32.setIconsVisible(true); } catch { /* 退出途中，尽力 */ } };
app.on('before-quit', () => { quitting = true; store?.flush(); restoreIcons(); if (!SELFTEST) upd.onQuit(); }); // 下好了的更新在退出时装（关机、注销时不装）
app.on('window-all-closed', () => {}); // 常驻托盘
app.on('second-instance', () => openPanel('cleanup'));
process.on('uncaughtException', (e) => { try { fs.mkdirSync(dataDir, { recursive: true }); fs.appendFileSync(path.join(dataDir, 'errors.log'), `${new Date().toISOString()} ${e?.stack || e}\n`); } catch { /* 写不了日志也要先把图标还回去 */ } restoreIcons(); if (SELFTEST) app.exit(2); else dialog.showErrorBox('Deskforgeon', String(e?.message || e)); });

/** 日子：过了零点重画；到日子、进入提前期时发一次 Windows 通知（用户 2026-12-19：缺省开，卡片设置里能关）。电脑关着错过的，下次开机补；已过去的不补 */
const dToday = () => hooks.today || DT.localIso(); let dLast = null; const dNow = () => (hooks.now ?? ((d) => d.getHours() * 60 + d.getMinutes())(new Date()));
/** 系统设置里的国家或地区（不是界面语言：在美国用中文界面的人，节假日和一周的第一天按美国） */
const dCountry = () => hooks.country || (() => { try { return app.getLocaleCountryCode(); } catch { return ''; } })();
/** 一周从哪天起：按地区，Intl 的 weekInfo（Node 和 Chromium 都有）；拿不到时按惯例，美国、加拿大、日本等周日，其余周一 */
function firstDay(country) { try { const l = new Intl.Locale(`und-${country || '001'}`); const w = (l.getWeekInfo?.() || l.weekInfo)?.firstDay; if (w) return w % 7; } catch { /* 按惯例 */ } return ['US', 'CA', 'JP', 'BR', 'MX', 'IL', 'PH', 'KR', 'TW', 'HK'].includes(country) ? 0 : 1; }
function checkDates() {
  const x = S().dates, today = dToday(); if (today !== dLast) { if (dLast) push({ type: 'dates' }); dLast = today; }
  if (!x.show || !x.notify) return; const list = DT.due(x.items, today, x.sent, dNow()); if (!list.length) return;
  for (const n of list) { const body = n.type === 'at' ? t('dtNotifyAt', { time: n.time }) : n.type === 'today' ? t('dtNotifyToday') + (n.n ? ` · ${t('dtYears', { n: n.n })}` : '') : t('dtNotifyLead', { n: n.days });
    try { if (hooks.notify) hooks.notify({ title: n.name, body, key: n.key }); else if (Notification.isSupported()) new Notification({ title: n.name, body }).show(); } catch { /* 系统不让发，下次再试 */ continue; } x.sent[n.key] = today; }
  x.sent = DT.pruneSent(x.sent, today); store.touch();
}
app.whenReady().then(async () => {
  store = new Store(path.join(dataDir, 'state.json'), defaults());
  { const old = S().version < VERSION && fs.existsSync(store.file); autoBackup(old); } /* 升级设置之前先存一份 */ if (migrate(S(), area())) store.touch(); setInterval(() => autoBackup(), 3600000);
  await loadShellNames(); readDesktop(); screensNow(); buildTray(); syncCards(); watchDesktop();
  setInterval(() => { if (gate.heal && !quitting) syncCards(); else applyIcons(); keepDown(); }, 3000); setInterval(() => { unbury(); applyIcons(); const fg = win32.foregroundWindow(); if (win32.isDesktop(fg)) watchClicks(); if (!fg || win32.isDesktop(fg)) return; if ([...cards.values(), panel, host].some((w) => w && !w.isDestroyed() && win32.hwndOf(w) === fg)) return;
    if ([...cards.values()].some((w) => !w.isDestroyed() && w.isVisible() && win32.isAbove(win32.hwndOf(w), fg))) keepDown(fg); }, 1000); // 便宜的每秒一查：有卡片排在前台窗口上面才动手（Win+D 回来时系统有时不发事件）
  win32.onForeground((h) => { if (win32.isDesktop(h)) watchClicks(); for (const ms of [50, 500, 1200]) setTimeout(() => keepDown(), ms); }); // 事件比窗口还原完要早，Windows 可能在那之后又把卡片放上来 // 缺了的卡片补开，图标状态跟上
  for (const ev of ['display-metrics-changed', 'display-added', 'display-removed']) screen.on(ev, screensChanged);
  updateWeather(); timerWx = setInterval(() => updateWeather(), 30 * 60000);
  if (app.isPackaged) app.setAppUserModelId('com.deskforgeon.app'); // 通知要和开始菜单快捷方式同一个 AppUserModelID（electron-builder 用 appId）
  if (app.isPackaged && !SELFTEST && defaultAutostart(S(), (on) => { app.setLoginItemSettings({ openAtLogin: on }); return app.getLoginItemSettings().openAtLogin === on; })) store.touch(); // 新装的缺省开机启动；启动项的名字是上面的 AppUserModelID，卸载程序按它删。自检不碰真的启动项
  scrubLogs(path.join(dataDir, 'records')).catch(() => {}); // 旧版清理记录里的路径去掉；改不了下次启动再试
  checkDates(); setInterval(checkDates, 60000);
  if (!SELFTEST) { updateFx(); setInterval(() => updateFx(), 3 * 3600000); } // 自检里由 W22 用本地服务器来触发
  if (store.problem) openPanel('settings');
  if (app.isPackaged && !SELFTEST) upd.start(); // 开发态、自检不连 GitHub
  if (SHOTS) (await import('./shots.mjs')).run({ app, api, cards, store, win32, lang: arg('--shots'), out: path.resolve(arg('--out') || dataDir) }); // README 截图，假桌面上
  else if (SELFTEST) /* 自检模块加载失败（语法错等）要响：写出原因、退出码 3，不能挂着等 */ (await import('./selftest.mjs').catch((e) => { try { fs.mkdirSync(path.resolve(arg('--out') || dataDir), { recursive: true }); fs.writeFileSync(path.join(path.resolve(arg('--out') || dataDir), 'selftest-load-error.txt'), String(e?.stack || e)); } catch { /* 写不了也照样退出 */ } console.error(e); app.exit(3); return new Promise(() => {}); })).run({ screensNow, watchClicks, setPeek, peeking: () => peek, shellops: { shellProbe, shellWindows, shellClose, stopShell, recycleQuery }, spacePid, upd, sys, hooks, gate, unbury, httpText, sourcesFor, KEYS, applyIcons, app, api, cards, store, dataDir, desktopDirs, openPanel, syncCards, win32, privacy: { reg, sql, calls: privacyCalls }, out: path.resolve(arg('--out') || dataDir) });
});
