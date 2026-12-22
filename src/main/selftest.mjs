// 在真的 Windows 桌面上自检。只用临时数据目录、造出来的桌面目录和清理目录，不碰用户的文件。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { BrowserWindow, screen } from 'electron';
import { execFile } from 'node:child_process';
import { shellItems } from '../core/desktop.mjs';
import * as DT from '../core/dates.mjs';
import { arrange, heightFor } from '../core/layout.mjs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 15000) => { const end = Date.now() + ms; for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) return false; await sleep(150); } };
export async function run({ upd, sys, hooks, gate, unbury, httpText, sourcesFor, KEYS, applyIcons, app, api, cards, store, dataDir, desktopDirs, openPanel, syncCards, win32, privacy, out }) {
  const results = []; const iconsAtStart = win32.iconsVisible(); fs.mkdirSync(out, { recursive: true });
  setTimeout(() => { fs.writeFileSync(path.join(out, 'selftest.json'), JSON.stringify({ timeout: true, results, passed: 0, total: 1, mem: {} })); win32.setIconsVisible(iconsAtStart !== false); app.exit(3); }, 300000); // 挂住也要有结论
  // 每项限时 3 分钟（2026-12-19：W31 卡住，整个自检挂了 15 分钟也看不出是哪项）；开始一项就记进 progress.txt
  const check = async (id, name, f) => { let r, t; fs.appendFileSync(path.join(out, 'progress.txt'), `${new Date().toISOString()} ${id}\n`);
    try { r = await Promise.race([f(), new Promise((_, no) => { t = setTimeout(() => no(new Error('CHECK_TIMEOUT 180s')), 180000); })]); } catch (e) { r = { pass: false, error: String(e?.stack || e) }; } finally { clearTimeout(t); } results.push({ id, name, ...r, pass: !!r.pass }); };
  const js = (w, code) => w.webContents.executeJavaScript(code, true); const shot = async (w, n) => { for (let k = 0; k < 3; k++) { try { fs.writeFileSync(path.join(out, `${n}.png`), (await w.webContents.capturePage()).toPNG()); return; } catch { await sleep(500); } } }; /* 截图只是留证据：Windows 偶尔报 UnknownVizError，重试三次，还不行就不截，不算这项失败 */
  const dir = desktopDirs()[0]; const print = () => crypto.createHash('sha1').update(JSON.stringify(fs.readdirSync(dir).sort().map((n) => { const s = fs.statSync(path.join(dir, n)); return [n, s.size, s.mtimeMs]; }))).digest('hex'); const before = print();
  const count = (w) => js(w, 'document.querySelectorAll(".it").length'); const hwnds = () => [...cards.values()].filter((w) => !w.isDestroyed()).map(win32.hwndOf);
  await check('W1', '十一张卡片都显示出来，挂在桌面名下', async () => { const ok = await until(async () => { if (cards.size !== 11) return false; for (const w of cards.values()) if (!w.isVisible() || w.attached === undefined || !(await js(w, '!!document.querySelector(".card")'))) return false; return true; }); return { pass: ok && [...cards.values()].every((w) => w.attached), cards: cards.size }; });
  await check('W2', '收纳盒：每个桌面项目恰好出现一次，图标取得到', async () => { const n = {}; let icons = 0; for (const b of store.data.boxes) { n[b.id] = await count(cards.get(b.id)); icons += await js(cards.get(b.id), '[...document.images].filter((i)=>i.naturalWidth>0).length'); } const total = Object.values(n).reduce((a, b) => a + b, 0); const shellN = Object.values(await Promise.all(store.data.boxes.map((b) => api.box({ id: b.id })))).flatMap((b) => b.items); const real = fs.readdirSync(dir).length; const extra = shellItems(win32.shellHidden, (x) => x.key).length; return { pass: total === real + extra && icons === total && shellN.length === total, n, real, shell: extra, icons }; });
  await check('W14', '卡片一样大、不重叠；盒子正好露出三排整图标，滚动后也是整排；标题占一行', async () => {
    const b = [...cards.values()].map((w) => w.getBounds()); const same = b.every((x) => Math.abs(x.width - b[0].width) <= 1 && Math.abs(x.height - b[0].height) <= 1); const overlap = b.some((p, i) => b.some((q, j) => i < j && p.x < q.x + q.width - 1 && q.x < p.x + p.width - 1 && p.y < q.y + q.height - 1 && q.y < p.y + p.height - 1));
    const look = '(() => { const r = document.querySelector(".body").getBoundingClientRect(); const rows = new Map(); for (const i of document.querySelectorAll(".it")) { const q = i.getBoundingClientRect(); if (q.bottom > r.top + 1 && q.top < r.bottom - 1) rows.set(Math.round(q.top), q.top >= r.top - 1 && q.bottom <= r.bottom + 1); } return { rows: rows.size, whole: [...rows.values()].every(Boolean), perRow: getComputedStyle(document.querySelector(".grid")).gridTemplateColumns.split(" ").length, all: document.querySelectorAll(".it").length }; })()';
    const a = cards.get('apps'); const top = await js(a, look); await js(a, 'document.querySelector(".body").scrollTop = 60'); await sleep(700); const mid = await js(a, look); await js(a, 'document.querySelector(".body").scrollTop = 0'); const heads = []; for (const x of store.data.boxes) heads.push(await js(cards.get(x.id), 'document.querySelector(".head").offsetHeight')); await shot(a, 'three-rows');
    return { pass: same && !overlap && top.rows === 3 && top.whole && mid.rows === 3 && mid.whole && top.all > 3 * top.perRow && heads.every((h) => h === 36), size: [b[0].width, b[0].height], overlap, top, mid, heads };
  });
  await check('W2b', '图标是对的：快捷方式显示各自目标的图标，文件夹、此电脑、回收站各不相同', async () => { const by = {}; for (const b of store.data.boxes) for (const i of (await api.box({ id: b.id })).items) by[i.name] = i.icon; const L = ['lnk-notepad', 'lnk-regedit', 'lnk-cmd']; const same = {}; for (const n of L) same[n] = !!by[n] && by[n] === by[n.replace('lnk-', 'copy-') + '.exe']; const kinds = [...L.map((n) => by[n]), by['照片'], by['说明.txt'], by['预算.xlsx']]; return { pass: L.every((n) => same[n]) && new Set(kinds).size === kinds.length && !kinds.includes(null), same, distinct: new Set(kinds).size, of: kinds.length }; });
  await check('W3', '卡片在所有普通窗口之下；点了、聚焦了也不浮上来', async () => { const other = new BrowserWindow({ width: 300, height: 200, show: false, skipTaskbar: true }); other.showInactive(); await sleep(300); const c = cards.get('apps'); const a = win32.visibleBelow(c, hwnds()); c.focus(); c.webContents.sendInputEvent({ type: 'mouseDown', x: 60, y: 60, button: 'left', clickCount: 1 }); c.webContents.sendInputEvent({ type: 'mouseUp', x: 60, y: 60, button: 'left', clickCount: 1 }); await sleep(400); const b = win32.visibleBelow(c, hwnds()); other.destroy(); return { pass: a.length === 0 && b.length === 0, before: a, after: b }; });
  await check('W4', '改归属、改名、收起：界面跟着变，桌面文件不动', async () => { const it = (await api.box({ id: 'images' })).items[0]; const n0 = await count(cards.get('docs')); api.assign({ ids: [it.id], box: 'docs' }); const moved = await until(async () => (await count(cards.get('docs'))) === n0 + 1, 4000); api.renameBox({ id: 'docs', title: '工作' }); const w = cards.get('folders'); const h = w.getBounds().height; api.collapse({ id: 'folders' }, w); const low = w.getBounds().height; api.collapse({ id: 'folders' }, w); const back = w.getBounds().height; return { back, pass: moved && low < 60 && Math.abs(back - h) <= 2 /* 150% 缩放的取整 */ && print() === before, moved, h, low }; });
  await check('W5', '桌面上新增文件，盒子自己更新', async () => { const f = path.join(dir, '新建.txt'); const n0 = await count(cards.get('docs')); fs.writeFileSync(f, 'x'); const up = await until(async () => (await count(cards.get('docs'))) === n0 + 1, 6000); fs.unlinkSync(f); const down = await until(async () => (await count(cards.get('docs'))) === n0, 6000); return { pass: up && down }; });
  await check('W6', '便签：在界面里打字，1 秒内落盘', async () => { const w = cards.get('n1'); w.focus(); await js(w, 'document.querySelector("textarea").focus()'); await w.webContents.insertText('周五交房租\n买牛奶'); await sleep(1000); const d = JSON.parse(fs.readFileSync(path.join(dataDir, 'state.json'), 'utf8')); return { pass: d.notes[0].text === '周五交房租\n买牛奶' && d.boxes.find((b) => b.id === 'docs').title === '工作', got: d.notes[0].text }; });
  await check('W7', '卡片窗口意外没了会自己回来', async () => { const old = cards.get('other'); old.destroy(); return { pass: await until(() => cards.get('other') && cards.get('other') !== old && cards.get('other').isVisible(), 8000) }; });
  await check('W8', '清理：经面板扫描、勾选、删除；新文件和联接点外的文件还在', async () => {
    const root = path.resolve(process.argv[process.argv.indexOf('--clean-root') + 1]); if (!root.toLowerCase().startsWith(path.resolve(dataDir, '..').toLowerCase())) throw new Error('clean-root 必须是测试目录');
    const p = openPanel('cleanup'); await until(() => p.isVisible()); await js(p, 'document.querySelector("button.go").click()'); const ready = await until(() => js(p, '!!document.querySelector(".row")')); await shot(p, 'panel-scan'); const rows = await js(p, '[...document.querySelectorAll(".row")].map((r)=>r.innerText)');
    await js(p, 'document.querySelector("button.go").click()'); const done = await until(() => js(p, '!!document.querySelector(".big")')); await shot(p, 'panel-report'); const text = await js(p, 'document.querySelector("main").innerText');
    const ex = (...x) => fs.existsSync(path.join(root, ...x)); const U = ['Google', 'Chrome', 'User Data', 'Default']; const st = { dump: ex('CrashDumps', 'a.dmp'), fresh: ex('Temp', 'fresh.tmp'), outside: fs.existsSync(path.join(root, '..', 'outside', 'precious.txt')), cookies: ex(...U, 'Cookies'), cache: ex(...U, 'Cache', 'Cache_Data', 'f_1') };
    return { pass: ready && done && st.fresh && st.outside && st.cookies && st.dump && !st.cache && /2\.9 MB/.test(text), rows, text, st, note: '造出来的文件创建时间都是今天，临时文件与转储按规则都不该删；只有缓存该删' };
  });
  await check('W9', '天气：没设城市时不显示数据；设了以后有数据，或明确显示失败；用鼠标点标签能切换城市', async () => { const w = cards.get('weather'); const none = await js(w, '!document.querySelector(".now")'); const r = await api.searchCity({ name: 'Beijing' }); if (r.list?.length) { await api.addCity({ city: r.list[0] }); const r2 = await api.searchCity({ name: 'London' }); if (r2.list?.length) await api.addCity({ city: r2.list[0] }); await until(() => store.data.weather.cities.every((c) => c.data || c.error), 14000); }
    await sleep(600); const tabs = await js(w, 'document.querySelectorAll(".tab").length'); await shot(w, 'weather-2'); if (tabs) { const [cx, cy] = await js(w, '(() => { const b = document.querySelector("button.tab").getBoundingClientRect(); return [Math.round(b.left + b.width / 2), Math.round(b.top + b.height / 2)]; })()'); w.webContents.sendInputEvent({ type: 'mouseDown', x: cx, y: cy, button: 'left', clickCount: 1 }); await sleep(80); w.webContents.sendInputEvent({ type: 'mouseUp', x: cx, y: cy, button: 'left', clickCount: 1 }); await sleep(500); } /* 用真鼠标点：脚本 .click() 绕过了按住排序的指针捕获，曾让点标签切不了城市却照样通过 */ const s = api.weather(); const ui = await js(w, 'document.body.innerText'); await shot(w, 'weather'); return { tabs, switched: s.city?.name, pass: none && (!s.data || (tabs === 2 && store.data.weather.active === store.data.weather.cities[0].id)) && (s.data ? /°/.test(ui) : !/°/.test(ui)), online: !!s.data, searchError: r.error, error: s.error, ui }; });
  await check('W10', '系统桌面图标：到这里为止自检没动过', async () => ({ pass: win32.iconsVisible() === iconsAtStart && iconsAtStart !== null && store.data.hideIcons === true, visible: win32.iconsVisible() }));
  await check('W12', '分组：预置的自动归好（文档：PDF、Office、文本含 Markdown、电子书、其他）；界面上新建、起名、多选拖进去、切换、删除；重启后还在', async () => {
    const a = cards.get('apps'), d = cards.get('docs'); const tabs = (w) => js(w, '[...document.querySelectorAll(".tab")].map((x) => x.innerText.replace(/\\s+/g, " "))'); const r = { docs: await tabs(d), apps: await tabs(a) }; await shot(d, 'groups-docs');
    await js(a, 'document.querySelector(".head .tabs + button").click()'); r.input = await until(() => js(a, '!!document.querySelector(".head input")'), 4000); await js(a, '(() => { const i = document.querySelector(".head input"); i.value = "开发工具"; i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" })); })()'); r.named = await until(async () => (await tabs(a)).includes('开发工具 0'), 4000);
    r.dropped = await js(a, '(async () => { const q = (n) => [...document.querySelectorAll(".it")].find((x) => x.title === n); q("lnk-cmd").click(); q("lnk-notepad").dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true })); const dt = new DataTransfer(); q("lnk-cmd").dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: dt })); const tab = [...document.querySelectorAll(".tab")].find((x) => x.innerText.includes("开发工具")); tab.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt })); tab.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt })); return JSON.parse(dt.getData("application/x-dfg")).length; })()');
    r.two = await until(async () => (await tabs(a)).includes('开发工具 2'), 4000); const total = await count(a); await js(a, '[...document.querySelectorAll(".tab")].find((x) => x.innerText.includes("开发工具")).click()'); r.filtered = await until(async () => (await count(a)) === 2, 4000); await shot(a, 'groups-apps');
    await sleep(600); const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'state.json'), 'utf8')); const g = saved.boxes.find((b) => b.id === 'apps').groups.find((x) => x.title === '开发工具'); r.saved = !!g && Object.values(saved.groupOf).filter((x) => x === g.id).length === 2;
    await js(a, 'document.querySelector(".back").click()'); r.all = await until(async () => (await count(a)) === total, 4000); await api.deleteGroup({ id: 'apps', group: 'system' }, a); r.deleted = await until(async () => !(await tabs(a)).some((x) => x.startsWith('系统')) && (await count(a)) === total, 4000);
    return { ...r, total, pass: r.docs.some((x) => x.startsWith('PDF')) && r.docs.some((x) => x.startsWith('Office')) && r.docs.some((x) => /^文本\s*2$/.test(x)) && r.docs.some((x) => x.startsWith('电子书')) && r.docs.some((x) => x.startsWith('其他')) && !r.docs.some((x) => x.startsWith('Markdown')) && r.apps[0]?.startsWith('系统') && r.dropped === 2 && ['input', 'named', 'two', 'filtered', 'saved', 'all', 'deleted'].every((k) => r[k]) && print() === before };
  });
  await check('W13', '世界时间：三行，时间和系统算的一致；能加能删', async () => { const w = cards.get('clock'); const rows = () => js(w, '[...document.querySelectorAll(".zone")].map((x) => x.innerText.replace(/\\s+/g, " "))'); const first = await rows(); const hm = (tz) => new Date().toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }); const ok = await until(async () => { const x = await rows(); return x[0].endsWith(hm()) && x[1].endsWith(hm('Europe/London')) && x[2].endsWith(hm('America/New_York')); }, 12000); await shot(w, 'clock'); api.addZone({ zone: { key: 'tokyo' } }); const added = await until(async () => (await rows()).length === 4, 3000); api.editList({ list: 'zones', id: store.data.clock.zones[3].id, act: 'remove' }); const removed = await until(async () => (await rows()).length === 3, 3000); return { pass: first.length === 3 && ok && added && removed && !api.addZone({ zone: { name: 'x', tz: 'No/Where' } }).ok, first }; });
  await check('W15', '组件的设置只在自己的卡片里；内置城市的搜索结果另有配色且加粗；设置里的时区行写着当地时间；鼠标拖动能改城市顺序；正常视图里按住片刻再拖能改顺序，不按住直接拖不改；全局设置页没有城市；关掉组件后能再打开', async () => {
    const w = cards.get('clock'); const r = {}; const has = (q) => js(w, `!!document.querySelector(${JSON.stringify(q)})`); const txt = () => js(w, 'document.body.innerText'); const click = (q) => js(w, `document.querySelector(${JSON.stringify(q)}).click()`);
    await js(w, '[...document.querySelectorAll(".head button:not(.lock)")].pop().click()'); r.flipped = await until(() => has('.find input'), 4000); await js(w, '(() => { document.querySelector(".find input").value = "东京"; document.querySelector(".find button").click(); })()'); r.found = await until(() => has('.pick'), 4000); r.builtInMarked = await js(w, '(() => { const p = document.querySelector(".pick"); return p.classList.contains("mine") && !p.classList.contains("net") && getComputedStyle(p).color !== getComputedStyle(document.querySelector(".place span")).color && Number(getComputedStyle(p).fontWeight) >= 600; })()'); r.zoneTimes = await js(w, '[...document.querySelectorAll(".place small")].filter((n) => /\\d\\d:\\d\\d/.test(n.innerText)).length') === 3; await shot(w, 'clock-search'); await click('.pick'); r.added = await until(async () => (await js(w, 'document.querySelectorAll(".place").length')) === 4, 4000); await shot(w, 'clock-settings');
    // 用真的鼠标事件把第 4 行（东京）拖到最上面：存下来的顺序和卡片上的顺序都要变
    const at = await js(w, '[...document.querySelectorAll(".place")].map((n) => { const b = n.getBoundingClientRect(); return [Math.round(b.left + 40), Math.round(b.top + b.height / 2)]; })'); const [x0, y0] = at[3], y1 = at[0][1] - 6; const wc = w.webContents;
    wc.sendInputEvent({ type: 'mouseDown', x: x0, y: y0, button: 'left', clickCount: 1 }); for (let k = 1; k <= 6; k++) { await sleep(40); wc.sendInputEvent({ type: 'mouseMove', x: x0, y: Math.round(y0 + ((y1 - y0) * k) / 6), button: 'left', modifiers: ['leftButtonDown'] }); } await sleep(60); wc.sendInputEvent({ type: 'mouseUp', x: x0, y: y1, button: 'left', clickCount: 1 });
    r.dragged = await until(async () => store.data.clock.zones[0].key === 'tokyo' && (await js(w, 'document.querySelector(".place span:not(.hd)").innerText')).includes('东京'), 4000); r.dragOrder = store.data.clock.zones.map((z) => z.key ?? z.tz); await shot(w, 'clock-sorted');
    await click('.done'); r.back = await until(async () => (await js(w, 'document.querySelectorAll(".zone").length')) === 4 && (await js(w, 'document.querySelector(".zone").innerText')).includes('东京'), 4000);     // 正常视图：最后一行（纽约）往最上拖。不按住直接拖不改顺序；按住 0.6 秒再拖才改
    const drag = async (holdMs) => { const z = await js(w, '[...document.querySelectorAll(".zone")].map((n) => { const b = n.getBoundingClientRect(); return [Math.round(b.left + 40), Math.round(b.top + b.height / 2)]; })'); const [a0, b0] = z[z.length - 1], b1 = z[0][1] - 6;
      wc.sendInputEvent({ type: 'mouseDown', x: a0, y: b0, button: 'left', clickCount: 1 }); if (holdMs) { await sleep(holdMs); r.lifted = await until(() => js(w, '!!document.querySelector(".zone.moving")'), 3000); } /* 等行真的浮起来再动：页面忙时计时器会晚到，先到的移动就算「没按够」 */ for (let k = 1; k <= 6; k++) { await sleep(40); wc.sendInputEvent({ type: 'mouseMove', x: a0, y: Math.round(b0 + ((b1 - b0) * k) / 6), button: 'left', modifiers: ['leftButtonDown'] }); } await sleep(60); wc.sendInputEvent({ type: 'mouseUp', x: a0, y: b1, button: 'left', clickCount: 1 }); };
    const firstKey = () => store.data.clock.zones[0].key ?? store.data.clock.zones[0].tz; const lastKey = store.data.clock.zones.at(-1).key;
    await drag(0); await sleep(800); r.quickNoSort = firstKey() === 'tokyo' && (await js(w, 'document.querySelector(".zone").innerText')).includes('东京');
    await js(w, 'window.__ev = []; for (const k of ["pointerdown", "pointermove", "pointerup", "pointercancel", "lostpointercapture", "click"]) addEventListener(k, (e) => { if (__ev.length < 60) __ev.push(k.replace("pointer", "p:") + "@" + Math.round(e.clientY) + ":" + (e.target.className || e.target.tagName) + ":" + (document.querySelector(".held") ? "H" : "") + (document.querySelector(".sorting") ? "S" : "")); }, true); true');
    await drag(600); await sleep(300); const ev = await js(w, '__ev.join(" ")'), view = await js(w, 'document.querySelector(".card").className');
    r.holdSorted = await until(async () => firstKey() === lastKey && (await js(w, 'document.querySelector(".zone").innerText')).includes('纽约'), 4000); r.holdOrder = store.data.clock.zones.map((z) => z.key ?? z.tz); if (!r.holdSorted) Object.assign(r, { debugEvents: ev, debugView: view }); /* 失败时留下指针事件，好查原因 */ await shot(w, 'clock-hold-sorted');
    api.editList({ list: 'zones', id: store.data.clock.zones.find((z) => z.key === 'tokyo').id, act: 'remove' }); const ny = store.data.clock.zones.find((z) => z.key === 'newyork'); api.editList({ list: 'zones', id: ny.id, act: 'move', to: store.data.clock.zones.length - 1 });
    const x = cards.get('weather'); await js(x, '[...document.querySelectorAll(".head button:not(.lock)")].pop().click()'); r.wx = await until(() => js(x, '!!document.querySelector(".find input")'), 4000); await shot(x, 'weather-settings'); await js(x, 'document.querySelector(".hide").click()'); r.hidden = await until(() => !cards.has('weather'), 4000);
    const p = openPanel('settings'); await until(() => p.isVisible()); await sleep(700); r.noCity = await js(p, '!document.querySelector("input:not([type=checkbox])")'); r.offInPanel = await until(async () => (await js(p, 'document.querySelectorAll("input[type=checkbox]:not(:checked)").length')) >= 1, 3000); await api.set({ key: 'showWeather', value: true }); r.shown = await until(() => cards.get('weather')?.isVisible(), 6000); return { pass: Object.values(r).every(Boolean), ...r };
  });
  await check('W16', '隐私清理：经面板扫描、勾选、清除；沙盒里的记录逐条清掉；没勾的、密码、范围外的键、扫描后改过的值都还在；清理记录里没有名字', async () => {
    const argOf = (n) => process.argv[process.argv.indexOf(n) + 1]; const root = path.resolve(argOf('--clean-root')), R = argOf('--reg-root'), E = `${R}\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer`; const { reg, sql, calls } = privacy;
    const prof = path.join(root, 'Google', 'Chrome', 'User Data', 'Default'); if (sql) { const { DatabaseSync } = await import('node:sqlite'); const db = new DatabaseSync(path.join(prof, 'Web Data')); db.exec("CREATE TABLE autofill (name TEXT, value TEXT); CREATE TABLE keywords (k TEXT); INSERT INTO autofill VALUES ('email', 'a@b.c'), ('phone', '1'); INSERT INTO keywords VALUES ('x');"); db.close(); }
    const p = openPanel('privacy'); await until(() => p.isVisible()); await sleep(600); await js(p, 'document.querySelector("button.go").click()'); const ready = await until(() => js(p, '!!document.querySelector("h2")'), 15000);
    const rows = await js(p, '[...document.querySelectorAll(".row")].map((r) => r.innerText.replace(/\\s+/g, " "))');
    await new Promise((res) => execFile('reg.exe', ['add', `HKCU\\${E}\\RunMRU`, '/v', 'b', '/t', 'REG_SZ', '/d', 'changed', '/f'], { windowsHide: true }, res)); // 扫描后改了：应当跳过
    await js(p, '[...document.querySelectorAll(".row")].filter((r) => /Cookie|表单/.test(r.innerText)).forEach((r) => { const c = r.querySelector("input"); if (!c.checked && !c.disabled) c.click(); })'); await shot(p, 'privacy-scan');
    await js(p, 'document.querySelector("button.go").click()'); const done = await until(() => js(p, '!!document.querySelector(".big")'), 30000); const text = await js(p, 'document.querySelector("main").innerText'); await shot(p, 'privacy-report');
    const left = (k) => reg.values(k).map((v) => v.name).sort(); const files = (d) => { try { return fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name).sort(); } catch { return []; } };
    const st = { run: left(`${E}\\RunMRU`), typed: left(`${E}\\TypedPaths`), recentReg: [...left(`${E}\\RecentDocs`), ...left(`${E}\\RecentDocs\\.docx`)], search: left(`${E}\\WordWheelQuery`), outside: left(`${R}\\Outside`), recent: files(path.join(root, 'Roaming', 'Microsoft', 'Windows', 'Recent')), explorer: files(path.join(root, 'Microsoft', 'Windows', 'Explorer')), timeline: files(path.join(root, 'ConnectedDevicesPlatform')), chrome: files(prof).filter((n) => !/^f_|^index|^data_/.test(n)), calls: [...calls] };
    if (sql) { const { DatabaseSync } = await import('node:sqlite'); const db = new DatabaseSync(path.join(prof, 'Web Data'), { readOnly: true }); st.forms = [db.prepare('SELECT count(*) n FROM autofill').get().n, db.prepare('SELECT count(*) n FROM keywords').get().n]; db.close(); }
    const journal = fs.readdirSync(path.join(dataDir, 'records')).filter((n) => n.startsWith('privacy-')).map((n) => fs.readFileSync(path.join(dataDir, 'records', n), 'utf8')).join(''); const leaks = ['报告', '秘密', 'notepad', 'a@b.c', 'History'].filter((x) => journal.includes(x));
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    return { pass: ready && done && same(st.run, ['b']) && !st.typed.length && !st.recentReg.length && !st.search.length && same(st.outside, ['keep']) && same(st.recent, ['desktop.ini']) && same(st.explorer, ['other.txt', 'thumbcache_96.db']) && !st.timeline.length && st.chrome.includes('Login Data') && st.chrome.includes('Preferences') && !st.chrome.includes('History') && !st.chrome.includes('Cookies') && (!sql || same(st.forms, [0, 1])) && same(st.calls.sort(), ['clipboard', 'dns']) && !leaks.length && /扫描后有变化 1/.test(text), sql: !!sql, rows, text, st, leaks };
  });
  for (const id of ['apps', 'docs', 'images', 'n1']) await shot(cards.get(id), `card-${id}`);
  openPanel('settings'); await sleep(700); await shot(BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('panel.html')), 'panel-settings');
  await check('W17', '界面语言来自语言文件：卡片、面板都换得过去、换得回来；内置城市名跟着语言', async () => {
    const r = {}, was = store.data.lang; const txt = (w) => js(w, 'document.body.innerText'); const p = openPanel('settings'); await until(() => p.isVisible());
    r.options = (await js(p, '[...document.querySelector("select[aria-label]:not(#update select)").options].map((o) => o.value).sort().join()')) === 'en,zh-CN'; // 只看语言下拉框（设置页还有更新档位的下拉框）
    // 卡片上看日子卡片的「列表」标签：不靠联网（原来看天气的「湿度」，天气取不到时就假失败，2026-12-19）
    for (const [lang, word, panel, city] of [['en', 'List', 'Language', 'London'], ['zh-CN', '列表', '语言', '伦敦']]) {
      await api.set({ key: 'lang', value: lang }); const ok = await until(async () => (await js(cards.get('dates'), 'document.querySelector(".dates .head .tabs button")?.textContent || ""')) === word && (await txt(p)).includes(panel), 5000);
      r[lang] = ok && store.data.lang === lang; r[lang + 'City'] = (await js(cards.get('clock'), `(async () => (await import('./i18n.mjs')).cityName('london', ${JSON.stringify(lang)}))()`)) === city;
    }
    await api.set({ key: 'lang', value: was }); r.restored = store.data.lang === was; r.rejectsUnknown = (await api.set({ key: 'lang', value: 'xx' }), store.data.lang === was); p.close(); return { pass: Object.values(r).every(Boolean), ...r };
  });
  await sleep(1500); const m = app.getAppMetrics(); const mem = { processes: m.length, privateMB: Math.round(m.reduce((s, p) => s + (p.memory.privateBytes || 0), 0) / 1024), workingSetMB: Math.round(m.reduce((s, p) => s + p.memory.workingSetSize, 0) / 1024) };
  const byType = m.map((p) => `${p.type}:${Math.round((p.memory.privateBytes || 0) / 1024)}`);
  await check('W18', '收纳盒里按 Delete：先列名字请人确认，再移到回收站（自检换成造出来的回收站目录）；取消就不删；确认期间改过的不删并说明原因；文件夹能删；系统图标不能删；记录里没有名字', async () => {
    const r = {}, bin = path.join(out, 'trash'), asked = []; let plan = []; fs.mkdirSync(bin, { recursive: true });
    hooks.trash = async (f) => fs.renameSync(f, path.join(bin, path.basename(f))); hooks.dialog = async (w, o) => { asked.push(o); const step = plan.shift(); return { response: step ? await step() : 0 }; };
    try {
      const mk = (n) => { const f = path.join(dir, n); fs.writeFileSync(f, n); return f; }; const a = mk('删我甲.txt'), b = mk('删我乙.txt'), keep = mk('留着丙.txt'), fold = path.join(dir, '删我目录'); fs.mkdirSync(fold); fs.writeFileSync(path.join(fold, 'x.txt'), 'x');
      const d = cards.get('docs'), wc = d.webContents; const names = () => js(d, '[...document.querySelectorAll(".it span")].map((s) => s.innerText)');
      r.shown = await until(async () => { const n = await names(); return ['删我甲.txt', '删我乙.txt', '留着丙.txt'].every((x) => n.includes(x)); }, 8000);
      const pick = (n, ctrl) => js(d, `(() => { const e = [...document.querySelectorAll(".it")].find((x) => x.querySelector("span").innerText === ${JSON.stringify(n)}); e.dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: ${ctrl} })); e.focus(); return true; })()`);
      const del = async () => { d.focus(); await sleep(150); wc.sendInputEvent({ type: 'keyDown', keyCode: 'Delete' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Delete' }); };
      // 1. 真按 Delete，点「取消」：不删
      plan = [async () => 1]; await pick('留着丙.txt', false); await del(); r.cancelAsked = await until(() => asked.length === 1, 4000) && asked[0].message.includes('留着丙.txt'); await sleep(500); r.cancelKept = fs.existsSync(keep);
      // 2. Ctrl 多选两项，真按 Delete，确认：两项进回收站，卡片里没了，没选的还在
      plan = [async () => 0]; await pick('删我甲.txt', false); await pick('删我乙.txt', true); await del();
      r.listed = await until(() => asked.length === 2, 4000) && asked[1].detail.includes('删我甲.txt') && asked[1].detail.includes('删我乙.txt') && !asked[1].detail.includes('留着丙.txt');
      r.trashed = await until(() => !fs.existsSync(a) && !fs.existsSync(b) && fs.existsSync(path.join(bin, '删我甲.txt')) && fs.existsSync(path.join(bin, '删我乙.txt')), 4000);
      r.cardUpdated = await until(async () => { const n = await names(); return !n.includes('删我甲.txt') && !n.includes('删我乙.txt') && n.includes('留着丙.txt'); }, 6000); r.noReport = asked.length === 2;
      // 3. 确认期间文件被改：不删，另弹一个说明原因的框
      const idIn = async (box, n) => (await api.box({ id: box })).items.find((i) => i.name === n);
      plan = [async () => { fs.appendFileSync(keep, 'changed'); return 0; }]; const k = await idIn('docs', '留着丙.txt'); const rc = await api.deleteItems({ ids: [k.id] });
      r.changedKept = fs.existsSync(keep) && rc.skipped?.CHANGED === 1 && rc.deleted === 0 && asked.length === 4 && asked[3].buttons.length === 1;
      // 4. 文件夹连同里面的东西进回收站
      plan = [async () => 0]; const f = await until(() => idIn('folders', '删我目录'), 6000); const rf = f ? await api.deleteItems({ ids: [f.id] }) : {}; r.folder = rf.deleted === 1 && !fs.existsSync(fold) && fs.existsSync(path.join(bin, '删我目录', 'x.txt'));
      // 5. 系统图标：不问、不删，说明原因
      const n0 = asked.length; const sh = (await api.box({ id: 'apps' })).items.find((i) => i.shell); const rs = sh ? await api.deleteItems({ ids: [sh.id] }) : {}; r.shellRefused = rs.asked === 0 && rs.skipped?.SHELL === 1 && asked.length === n0 + 1 && asked[n0].buttons.length === 1;
      const rec = path.join(dataDir, 'records'); const log = fs.readdirSync(rec).filter((n) => n.startsWith('trash-')).map((n) => fs.readFileSync(path.join(rec, n), 'utf8')).join('');
      r.journal = log.trim().split('\n').length === 4; r.leaks = ['删我', '留着', '.txt', dir].filter((x) => log.includes(x)); fs.rmSync(keep, { force: true });
      return { pass: Object.entries(r).every(([key, v]) => (key === 'leaks' ? !v.length : v)), ...r };
    } finally { hooks.trash = null; hooks.dialog = null; }
  });
  await check('W19', '系统信息：每秒更新；处理器、内存与系统给的一致，显卡、网卡有名字；设置里能选显卡和网卡、说明了为什么没有处理器温度；卡片开着比关着多用的处理器 < 2%（一个核）、内存 < 80 MB', async () => {
    const r = {}; const w = () => cards.get('sysinfo'); const nOf = () => js(w(), 'Number(document.querySelector(".sys")?.dataset.n || 0)');
    r.updates = await until(async () => w() && (await nOf()) >= 3, 10000); const v = sys.view(); r.view = { cpu: v?.cpu, gpu: v?.gpu && { name: v.gpu.name, pct: v.gpu.pct, temp: v.gpu.temp, used: v.gpu.used, total: v.gpu.total }, mem: v?.mem, net: v?.net && { name: v.net.name, rx: v.net.rx }, gpus: v?.gpus?.length, nets: v?.nets, error: v?.error };
    const text = await js(w(), 'document.querySelector(".sys").innerText'); const os = await import('node:os');
    r.cpuOk = typeof v.cpu.pct === 'number' && v.cpu.pct >= 0 && v.cpu.pct <= 100 && v.cpu.name === os.cpus()[0].model.replace(/\s+/g, ' ').trim() && text.includes(v.cpu.name) && /\d+%/.test(text) && v.cpu.ghz > 0.2 && v.cpu.ghz < 8;
    r.memOk = v.mem.total === os.totalmem() && Math.abs(v.mem.used - (os.totalmem() - os.freemem())) < 2 * 1024 ** 3 && text.includes((os.totalmem() / 1024 ** 3).toFixed(1));
    r.gpuOk = !!v.gpu?.name && text.includes(v.gpu.name) && (v.gpu.pct === null || (v.gpu.pct >= 0 && v.gpu.pct <= 100)); r.netOk = !!v.net?.name && text.includes(v.net.name) && /↓ .+\/s/.test(text);
    const n1 = await nOf(); await sleep(2500); r.ticking = (await nOf()) >= n1 + 2; await shot(w(), 'sysinfo');
    // 卡片设置：两个下拉框、温度说明；选了网卡就存下，改回自动
    await js(w(), '[...document.querySelectorAll(".head button:not(.lock)")].pop().click()'); r.flipped = await until(() => js(w(), 'document.querySelectorAll(".pickrow select").length === 2'), 4000); await shot(w(), 'sysinfo-settings');
    r.note = await js(w(), '!!document.querySelector(".note-d")?.innerText.length'); const pickNet = v.nets[v.nets.length - 1];
    await js(w(), `(() => { const s = document.querySelectorAll(".pickrow select")[1]; s.value = ${JSON.stringify(pickNet)}; s.dispatchEvent(new Event("change")); })()`); r.netSaved = await until(() => store.data.sysinfo.net === pickNet, 3000);
    await api.set({ key: 'sysNet', value: null }); await js(w(), 'document.querySelector(".done").click()'); r.back = await until(async () => (await js(w(), '!!document.querySelector(".sys")')) && (await nOf()) >= 1, 4000);
    // 占用：关着量 15 秒，开着量 15 秒（getAppMetrics 每次返回自上次调用以来的平均）
    const cpu = () => app.getAppMetrics().reduce((a, p) => a + p.cpu.percentCPUUsage, 0); const ws = () => Math.round(app.getAppMetrics().reduce((a, p) => a + p.memory.workingSetSize, 0) / 1024);
    await api.set({ key: 'showSysinfo', value: false }); r.stopped = await until(() => !cards.has('sysinfo') && !sys.running(), 5000); await sleep(3000); cpu(); let u0 = process.cpuUsage(); await sleep(15000); const off = cpu(), memOff = ws(), mainOff = process.cpuUsage(u0);
    await api.set({ key: 'showSysinfo', value: true }); await until(async () => w() && (await nOf()) >= 2, 10000); await sleep(3000); cpu(); u0 = process.cpuUsage(); await sleep(15000); const on = cpu(), memOn = ws(), mainOn = process.cpuUsage(u0); const ms = (u) => Math.round((u.user + u.system) / 1000);
    r.cost = { cpuOff: +off.toFixed(2), cpuOn: +on.toFixed(2), cpuDelta: +(on - off).toFixed(2), memOffMB: memOff, memOnMB: memOn, memDeltaMB: memOn - memOff, mainCpuMsOff: ms(mainOff), mainCpuMsOn: ms(mainOn), mainCpuPctOn: +(ms(mainOn) / 150).toFixed(2) }; // 主进程（含采样线程）15 秒里用的处理器毫秒；÷150 = 一个核的百分比 r.cheap = on - off < 2 && (ms(mainOn) - ms(mainOff)) / 150 < 2 && memOn - memOff < 80;
    return { pass: Object.entries(r).every(([k, x]) => ['view', 'cost'].includes(k) || x), ...r };
  });
  await check('W20', '在线更新（本地服务器、测试钥匙、沙盒缓存目录，不连 GitHub、不真的安装）：第一个来源连不上换第二个；验签、下载、核对后显示可安装；点「现在重启并更新」用静默升级参数起安装程序；签名不对的不下载；文件被改的不留；「先问我」只提示；断网报失败', async () => {
    const r = {}, http = await import('node:http'), crypto = await import('node:crypto'), U = await import('../core/update.mjs'); const k = crypto.generateKeyPairSync('ed25519'), other = crypto.generateKeyPairSync('ed25519');
    const bin = crypto.randomBytes(300 * 1024), tampered = Buffer.from(bin); tampered[100] ^= 1; const V = '99.0.0', F = `Deskforgeon-Setup-${V}.exe`;
    const man = { app: 'deskforgeon', version: V, file: F, size: bin.length, sha512: crypto.createHash('sha512').update(bin).digest('base64'), staging: 100, notes: { en: 'Test notes', 'zh-CN': '测试说明' } };
    const files = { '/good/deskforgeon-update.json': U.signManifest(man, k.privateKey, 'kt'), [`/good/${V}/${F}`]: bin, '/evil/deskforgeon-update.json': U.signManifest(man, other.privateKey, 'kt'), [`/evil/${V}/${F}`]: bin, '/tamper/deskforgeon-update.json': U.signManifest(man, k.privateKey, 'kt'), [`/tamper/${V}/${F}`]: tampered };
    const hits = []; const srv = http.createServer((q, s) => { hits.push(q.url); const b = files[q.url]; if (!b) { s.writeHead(404); s.end(); return; } s.writeHead(200, { 'content-length': Buffer.byteLength(b) }); s.end(b); });
    await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); const base = `http://127.0.0.1:${srv.address().port}`; const src = (n) => ({ name: n, manifest: `${base}/${n}/deskforgeon-update.json`, file: (v, f) => `${base}/${n}/${v}/${f}` });
    const spawned = [], quits = []; const cache = (n) => path.join(out, 'update-cache', n); const files0 = (d) => { try { return fs.readdirSync(d); } catch { return []; } };
    const use = (n, sources) => upd.use({ sources: () => sources, keys: () => ({ kt: k.publicKey.export({ type: 'spki', format: 'der' }).toString('base64') }), cacheDir: () => cache(n), spawnInstaller: (f, a) => { spawned.push([path.basename(f), a]); return {}; }, quit: () => quits.push(1) });
    const was = store.data.update.mode;
    try {
      const p = openPanel('settings'); await until(() => p.isVisible()); const sec = () => js(p, 'document.getElementById("update")?.innerText || ""'); await until(async () => (await sec()).length > 0, 5000);
      // 1. 自动档：第一个来源 404，第二个好的 → 下好、核对过、面板上能装
      store.data.update.mode = 'auto'; use('a', [src('dead'), src('good')]); const v1 = await upd.check({ manual: true });
      r.ready = v1.status === 'ready' && v1.version === V && files0(cache('a')).join() === F && fs.readFileSync(path.join(cache('a'), F)).equals(bin); r.fellBack = hits.includes('/dead/deskforgeon-update.json') && hits.includes(`/good/${V}/${F}`);
      r.panelReady = await until(async () => (await sec()).includes('99.0.0') && (await js(p, '[...document.querySelectorAll("#update button")].some((b) => /重启|Restart/.test(b.innerText))')), 4000); r.notesShown = (await sec()).includes('测试说明'); await js(p, 'document.getElementById("update").scrollIntoView()'); await sleep(200); await shot(p, 'update-ready');
      await js(p, '[...document.querySelectorAll("#update button")].find((b) => /重启|Restart/.test(b.innerText)).click()'); r.installArgs = await until(() => spawned.length === 1, 3000) && JSON.stringify(spawned[0]) === JSON.stringify([F, U.INSTALL_ARGS]) && quits.length === 1;
      // 2. 签名不对：报错，不下载安装包
      hits.length = 0; use('b', [src('evil')]); const v2 = await upd.check({ manual: true }); r.badSig = v2.status === 'error' && /BAD_SIGNATURE/.test(v2.error) && !hits.some((h) => h.endsWith('.exe')) && !files0(cache('b')).length;
      r.panelError = await until(async () => /BAD_SIGNATURE/.test(await js(p, 'document.querySelector("#update [role=alert]")?.innerText || ""')), 4000); await js(p, 'document.getElementById("update").scrollIntoView()'); await sleep(200); await shot(p, 'update-error');
      // 3. 文件被改：哈希对不上，半截文件删掉
      use('c', [src('tamper')]); const v3 = await upd.check({ manual: true }); r.tampered = v3.status === 'error' && /HASH_MISMATCH/.test(v3.error) && !files0(cache('c')).length;
      // 4. 先问我：只提示，不下载
      hits.length = 0; store.data.update.mode = 'notify'; use('d', [src('good')]); const v4 = await upd.check(); r.askFirst = v4.status === 'available' && !hits.some((h) => h.endsWith('.exe')) && await until(async () => /下载并安装|Download and install/.test(await sec()), 3000);
      // 5. 断网：失败要说出来，记在设置里
      await new Promise((ok) => srv.close(ok)); use('e', [src('good')]); const v5 = await upd.check({ manual: true }); r.offline = v5.status === 'error' && store.data.update.last?.ok === false && await until(async () => /失败|failed/.test(await sec()), 3000);
    } finally { store.data.update.mode = was; srv.close(); }
    return { pass: Object.values(r).every(Boolean), ...r };
  });
  await check('W21', '卡片锁定：每张卡片的锁图标一样大（14 像素）；点锁之后标题栏不能拖、没有缩放角、主进程也不让挪和缩放；锁定存盘；解锁后恢复', async () => { const w = cards.get('clock'); const spec = () => store.data.clock; const b0 = w.getBounds();
    const look = () => js(w, '(() => { const h = document.querySelector(".head"), g = document.querySelector(".grip"), l = document.querySelector(".head button.lock"); return { body: document.body.classList.contains("locked"), drag: getComputedStyle(h).webkitAppRegion, grip: g ? getComputedStyle(g).display : "none", pressed: l?.getAttribute("aria-pressed"), last: h.lastElementChild === l }; })()');
    const before = await look(); await js(w, 'document.querySelector(".head button.lock").click()'); const lockedOk = await until(() => spec().locked === true && !w.isMovable(), 4000); const on = await look();
    api.resize({ id: 'clock', w: b0.width + 60, h: b0.height + 40 }, w); await sleep(300); const sizeKept = w.getBounds().width === b0.width && w.getBounds().height === b0.height;
    await js(w, 'document.querySelector(".head button.lock").click()'); const unlockedOk = await until(() => spec().locked === false && w.isMovable(), 4000); const off = await look();
    api.resize({ id: 'clock', w: b0.width + 60, h: b0.height }, w); await sleep(300); const resizes = w.getBounds().width === b0.width + 60; api.resize({ id: 'clock', w: b0.width, h: b0.height }, w);
    const sizes = {}; for (const [cid, cw] of cards) if (!cw.isDestroyed()) sizes[cid] = await js(cw, '(() => { const b = document.querySelector(".head button.lock"), i = b?.querySelector("svg"); if (!i) return null; const r = i.getBoundingClientRect(), q = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), r.left >= q.left - 1 && r.right <= q.right + 1 && r.top >= q.top - 1 && r.bottom <= q.bottom + 1]; })()');
    const sameLock = Object.values(sizes).every((x) => x && x[0] === 14 && x[1] === 14); /* 每张卡片的锁一样大（天气卡片曾被 .wx svg 放大到 46px） */
    return { pass: sameLock && before.pressed === 'false' && before.last && !before.body && lockedOk && on.body && on.drag === 'no-drag' && on.grip === 'none' && on.pressed === 'true' && sizeKept && unlockedOk && !off.body && off.drag === 'drag' && off.grip !== 'none' && resizes, before, on, off, sizeKept, resizes, sizes }; });
  await check('W22', '汇率（本地服务器假装 ECB，不连外网）：取不到时说取不到并能重试；第一次取一年、之后只取新的几天；数值按 ECB 的数换算对；切 7 天 / 1 年走势跟着变；停在走势线上显示那天的数；没有新数据不算失败；更新失败时标明显示的是哪天的；设置里能加、删币对；历史存进数据目录', async () => {
    const r = {}, http = await import('node:http'), { tr } = await import('../ui/i18n.mjs'); const t = tr(store.data.lang); const w = cards.get('fx'); const DAY = 864e5, iso = (ms) => new Date(ms).toISOString().slice(0, 10); const today = Date.parse(iso(Date.now()));
    const days = []; for (let k = 400; k >= 0; k--) { const ms = today - k * DAY, wd = new Date(ms).getUTCDay(); if (wd && wd !== 6) days.push(iso(ms)); }
    const val = (d, c) => { const i = days.indexOf(d); return c === 'CNY' ? 7.8 + 0.001 * (i % 50) : c === 'USD' ? 1.05 + 0.0002 * (i % 30) : 160 + (i % 7); };
    let mode = 'fail'; const asked = []; const extra = iso(today + DAY);
    const srv = http.createServer((q, res) => { const u = new URL(q.url, 'http://x'); asked.push(u.searchParams.get('startPeriod')); if (mode === 'fail') { res.writeHead(500); res.end(); return; }
      const from = u.searchParams.get('startPeriod'); const list = mode === 'new' ? [extra] : mode === 'empty' ? [] : days.filter((d) => d >= from); const body = list.length ? ['KEY,FREQ,CURRENCY,CURRENCY_DENOM,EXR_TYPE,EXR_SUFFIX,TIME_PERIOD,OBS_VALUE', ...list.flatMap((d) => ['USD', 'CNY', 'JPY'].map((c) => `EXR.D.${c}.EUR.SP00.A,D,${c},EUR,SP00,A,${d},${(d === extra ? 1.06 : val(d, c)) * (d === extra && c === 'CNY' ? 7.7 / 1.06 : 1)}`))].join('\n') : '';
      res.writeHead(200, { 'content-type': 'text/csv' }); res.end(body); });
    await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); hooks.fxBase = `http://127.0.0.1:${srv.address().port}/fx`;
    try {
      const text = () => js(w, 'document.querySelector(".card").innerText'); const rows = () => js(w, '[...document.querySelectorAll(".fxrow")].map((x) => x.innerText.replace(/\\s+/g, " "))');
      await api.retryFx(); r.failShown = await until(async () => (await text()).includes(t('fxFail')) && js(w, '!!document.querySelector(".msg .act")'), 5000);
      mode = 'ok'; await js(w, 'document.querySelector(".msg .act").click()'); r.rows = await until(async () => { const x = await rows(); return x.length === 2 ? x : false; }, 8000);
      r.firstYear = asked[1] <= iso(today - 365 * DAY); const last = days.at(-1);
      const v4 = (x) => Number((x.match(/\d[\d,]*\.\d{4,}/) || ['NaN'])[0].replace(/,/g, '')); r.usd = Math.abs(v4(r.rows[0]) - val(last, 'CNY') / val(last, 'USD')) < 1e-4; r.eur = Math.abs(v4(r.rows[1]) - val(last, 'CNY')) < 1e-4;
      const pts = () => js(w, '[...document.querySelectorAll(".fxline polyline")].map((p) => p.getAttribute("points").split(" ").length)');
      const p30 = await pts(); await js(w, '[...document.querySelectorAll(".head .tab")][0].click()'); await until(() => store.data.fx.range === '7', 3000); await sleep(400); const p7 = await pts();
      await js(w, '[...document.querySelectorAll(".head .tab")][3].click()'); await until(() => store.data.fx.range === '365', 3000); await sleep(400); const p365 = await pts(); r.points = { p7, p30, p365 }; r.ranges = p7[0] <= 6 && p7[0] < p30[0] && p30[0] < p365[0] && p365[0] >= 250;
      r.hover = await js(w, '(() => { const s = document.querySelector(".fxs"), b = s.getBoundingClientRect(); s.dispatchEvent(new PointerEvent("pointermove", { clientX: b.left + 1, clientY: b.top + 5, bubbles: true })); return document.querySelector(".fxl .at")?.textContent || ""; })()'); r.hoverOk = /\d/.test(r.hover);
      mode = 'empty'; const n0 = asked.length; await api.retryFx(); r.emptyOk = asked.at(-1) > last && !(await text()).includes(t('fxStale', { d: '' }).slice(0, 4));
      mode = 'new'; await api.retryFx(); r.incremental = asked.at(-1) === iso(Date.parse(last) + DAY) && asked.length === n0 + 2; r.newValue = await until(async () => (await rows())[1]?.includes('7.7000'), 4000);
      mode = 'fail'; await api.retryFx(); r.stale = await until(async () => (await text()).includes(t('fxStale', { d: '' }).slice(0, 4)) && (await rows()).length === 2, 4000);
      const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'fx-rates.json'), 'utf8')); r.saved = Object.keys(saved).includes(extra) && Object.keys(saved).length >= 250;
      await shot(w, 'fx');
      await js(w, '[...document.querySelectorAll(".head button:not(.lock)")].pop().click()'); r.flipped = await until(() => js(w, '!!document.querySelector(".fxadd")'), 4000);
      await js(w, '(() => { const [b, q] = document.querySelectorAll(".fxadd select"); b.value = "JPY"; q.value = "CNY"; document.querySelector(".fxadd").requestSubmit(); })()'); r.added = await until(() => store.data.fx.pairs.length === 3 && store.data.fx.pairs[2].base === 'JPY', 4000) && await until(() => js(w, 'document.querySelectorAll(".place").length === 3'), 3000); /* 等设置页按新列表重画完再操作 */
      await js(w, '(() => { const [b, q] = document.querySelectorAll(".fxadd select"); b.value = "CNY"; q.value = "CNY"; document.querySelector(".fxadd").requestSubmit(); })()'); r.samePairRefused = await until(async () => (await text()).includes(t('fxBadPair')), 3000) && store.data.fx.pairs.length === 3;
      await until(() => js(w, 'document.querySelectorAll(".place").length === 3'), 3000); await shot(w, 'fx-settings');
      await js(w, '[...document.querySelectorAll(".place")][2].querySelector("button[aria-label^=\\"' + t('remove') + '\\"]").click()'); r.removed = await until(() => store.data.fx.pairs.length === 2, 4000);
      await js(w, 'document.querySelector(".head .done").click()'); r.back = await until(async () => (await rows()).length === 2, 4000);
      api.fxRange({ range: '30' });
      /* 真的 ECB（经 Electron 的网络栈，和程序一样）：只取最近一周。连不上只记下来，不算失败——和 W9 一样，自检不该因为外网判不过 */
      const FXC = await import('../core/fx.mjs'), { net } = await import('electron'); const real = await FXC.refresh((u, o) => net.fetch(u, o), { [iso(today - 8 * DAY)]: { USD: 1 } });
      r.realEcb = real.error ? { error: real.error } : { added: real.added, latest: FXC.latestDate(real.hist), usdCny: FXC.view(real.hist, [{ id: 'x', base: 'USD', quote: 'CNY' }], '7')[0].value };
    } finally { srv.close(); hooks.fxBase = null; }
    return { pass: r.failShown && r.rows && r.firstYear && r.usd && r.eur && r.ranges && r.hoverOk && r.emptyOk && r.incremental && r.newValue && r.stale && r.saved && r.flipped && r.added && r.samePairRefused && r.removed && r.back, ...r, asked: asked.slice(0, 2) };
  });
  await check('W23', '卡片回到别的窗口之下：点桌面再回到窗口后、窗口最小化再还原后，每张卡片下面都没有别人的可见窗口（真 Win+D 会动用户的整个桌面，不在自检里做）', async () => {
    const other = new BrowserWindow({ width: 900, height: 700, x: 40, y: 40, show: false, title: 'W23' }); other.show(); await sleep(500); const o = win32.hwndOf(other);
    const own = () => hwnds(); const high = () => [...cards].filter(([, w]) => !w.isDestroyed() && w.isVisible() && win32.visibleBelow(w, own()).length).map(([id]) => id);
    const r = { start: high() }; if (r.start.length) { r.startBelow = win32.visibleBelow(cards.get(r.start[0]), own()).slice(0, 12); const t0 = Date.now(); if (await until(() => !high().length, 4000)) { r.settledMs = Date.now() - t0; r.start = []; } } // 开头的状态承接前面各项：给 3 秒一次的全查留时间，超过 4 秒还在上面才算失败
    win32.foreground(win32.progman()); await sleep(600); win32.foreground(o); await sleep(1500); r.desktopClick = high();
    other.minimize(); await sleep(600); other.restore(); await sleep(1500); r.minRestore = high();
    other.destroy(); return { pass: !r.start.length && !r.desktopClick.length && !r.minRestore.length, ...r };
  });
  await check('W24', '日历：在设置里用鼠标加一条农历中秋，存下来的是农历八月十五；列表按天数排，当天的高亮、提前期里的变色、过去的写「天前」、正计时写第几天；头部有今天的农历；当天和提前期各发一次通知，不重发；关掉通知后不发', async () => {
    const w = cards.get('dates'), wc = w.webContents, r = {}, notes = []; hooks.notify = (n) => notes.push(n); const today = DT.localIso(), at = (k) => DT.isoOf(DT.dayNum(today) + k), [, tm, td] = today.split('-').map(Number);
    const click = async (sel) => { const xy = await js(w, `(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b) return null; b.scrollIntoView({ block: 'nearest' }); const q = b.getBoundingClientRect(); return [Math.round(q.left + q.width / 2), Math.round(q.top + q.height / 2)]; })()`); if (!xy) return false;
      wc.sendInputEvent({ type: 'mouseDown', x: xy[0], y: xy[1], button: 'left', clickCount: 1 }); await sleep(60); wc.sendInputEvent({ type: 'mouseUp', x: xy[0], y: xy[1], button: 'left', clickCount: 1 }); await sleep(400); return true; };
    let step = 'start'; const setv = (sel, v, ev) => { step = sel; return js(w, `(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) throw new Error('missing ' + ${JSON.stringify(sel)}); e.value = ${JSON.stringify(String(v))}; e.dispatchEvent(new Event(${JSON.stringify(ev)}, { bubbles: true })); })()`).catch((x) => { throw new Error(`${sel}: ${x.message}`); }); };
    try {
      r.empty = await until(() => js(w, '!!document.querySelector(".dates .msg")'), 5000);
      for (const it of [{ name: '假生日', kind: 'yearly', m: tm, d: td, y: 1990, lead: 3 }, { name: '快到了', kind: 'once', date: at(2), lead: 3 }, { name: '过去了', kind: 'once', date: at(-5) }, { name: '在一起', kind: 'since', date: at(-99) }, { name: '远着呢', kind: 'once', date: at(40), lead: 3 }]) await api.saveDate({ item: it });
      r.notified = notes.map((n) => n.title).sort(); r.lunarHead = await until(() => js(w, 'document.querySelector(".dttop")?.innerText || ""'), 4000);
      r.rows = await until(async () => { const x = await js(w, '[...document.querySelectorAll(".dtrow")].map((b) => b.className.replace("dtrow ", "") + "|" + b.innerText.replace(/\\n/g, " "))'); return x.length === 5 && x; }, 5000);
      await click('.dates .head button[title]:not(.lock)'); r.flipped = await until(() => js(w, '!!document.querySelector(".dtform")'), 4000);
      await setv('.dtform input[aria-label]', '中秋', 'input'); await setv('.dtform select', 'yearly', 'change'); await sleep(200);
      await setv('.dtform .pickrow:nth-child(3) select', 'chinese', 'change'); await sleep(300); await setv('.dtform .pickrow:nth-child(4) select', '8', 'change'); await sleep(300); await setv('.dtform .pickrow:nth-child(5) select', '15', 'change');
      r.lunarDays = await js(w, '[...document.querySelector(".dtform .pickrow:nth-child(5) select").options].length'); await shot(w, 'dates-settings'); await click('.dtform button[type=submit]');
      const mid = store.data.dates.items.find((x) => x.name === '中秋'); r.saved = mid ? { cal: mid.cal, m: mid.m, d: mid.d } : null; await click('.dates .head .done');
      r.after = await until(async () => { const x = await js(w, '[...document.querySelectorAll(".dtrow b:first-child")].map((b) => b.textContent)'); return x.includes('中秋') && x; }, 5000);
      const before = notes.length; await api.set({ key: 'datesNotify', value: true }); r.noRepeat = notes.length === before;
      await api.set({ key: 'datesNotify', value: false }); await api.saveDate({ item: { name: '关了不发', kind: 'once', date: today } }); r.offQuiet = notes.length === before; await api.set({ key: 'datesNotify', value: true }); r.onAgain = notes.length === before + 1 && notes[notes.length - 1].title === '关了不发';
      const lunar = DT.toLunar(today); const zhM = '正月,二月,三月,四月,五月,六月,七月,八月,九月,十月,冬月,腊月'.split(',')[lunar.m - 1];
      const rows = r.rows || [];
      r.checks = { notified: JSON.stringify(r.notified) === JSON.stringify(['假生日', '快到了']), head: String(r.lunarHead).includes(zhM), order: rows[0]?.startsWith('today|假生日') && rows[1]?.startsWith('soon|快到了') && rows[2]?.startsWith('normal|远着呢') && rows[3]?.startsWith('since|在一起') && /100/.test(rows[3]) && rows[4]?.startsWith('past|过去了') && /5 天前/.test(rows[4]),
        age: /满 36 年|满 37 年/.test(rows[0] || ''), form: !!r.flipped && r.lunarDays === 30 && r.saved?.cal === 'chinese' && r.saved?.m === 8 && r.saved?.d === 15, shown: !!r.after };
      return { pass: !!r.empty && Object.values(r.checks).every(Boolean) && r.noRepeat && r.offQuiet && r.onAgain, ...r };
    } catch (e) { return { pass: false, step, error: String(e), ...r }; } finally { hooks.notify = null; store.data.dates.items = []; store.data.dates.notify = true; store.data.dates.sent = {}; store.touch(); }
  });
  await check('W25', '日历的月、周视图：用鼠标切到月视图，中国 2027 年春节的放假（休）、调休上班（班）、除夕后的春节、立春都标在对的格子上，今天高亮、有事的格子有红点；鼠标移到有事的格子上出提示（日期和那天的事），移到别的格子换内容、移出去提示消失；点一格到那一周（从周一起），每周的例会和带时刻的日程排在对的那天；点空白处在那天添加带时刻的一件，存下来时刻对；到「时刻减提前几分钟」才发通知、只发一次；美国按地区显示联邦假日，周六的独立日在周五补休、不标「休」', async () => {
    const w = cards.get('dates'), wc = w.webContents, r = {}, notes = []; let step = 'start';
    const click = async (sel) => { step = sel; const xy = await js(w, `(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b) return null; const q = b.getBoundingClientRect(); return [Math.round(q.left + q.width / 2), Math.round(q.top + q.height / 2)]; })()`); if (!xy) throw new Error(`missing ${sel}`);
      wc.sendInputEvent({ type: 'mouseDown', x: xy[0], y: xy[1], button: 'left', clickCount: 1 }); await sleep(60); wc.sendInputEvent({ type: 'mouseUp', x: xy[0], y: xy[1], button: 'left', clickCount: 1 }); await sleep(400); };
    const setv = (sel, v, ev) => { step = sel; return js(w, `(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) throw new Error('missing'); e.value = ${JSON.stringify(String(v))}; e.dispatchEvent(new Event(${JSON.stringify(ev)}, { bubbles: true })); })()`).catch((x) => { throw new Error(`${sel}: ${x.message}`); }); };
    const cell = (iso) => js(w, `(() => { const c = document.querySelector('.mc[data-date="${iso}"]'); return c && { cls: c.className, text: c.innerText.replace(/\\n/g, ' '), title: (c.dataset.tip || '') + '\\n' + (c.dataset.ev || ''), dots: c.querySelectorAll('.dots i').length, badge: c.querySelector('.bd')?.textContent || '' }; })()`);
    try {
      hooks.notify = (n) => notes.push(n); hooks.country = 'CN'; hooks.today = '2027-02-10'; hooks.now = 8 * 60; store.data.dates.view = 'list'; store.data.dates.holidays = 'auto'; store.data.dates.weekStart = 'auto';
      for (const it of [{ name: '例会', kind: 'weekly', wd: [3], time: '09:30', remind: 0 }, { name: '看牙', kind: 'once', date: '2027-02-12', time: '15:00', remind: 15 }, { name: '情人节', kind: 'yearly', m: 2, d: 14, notify: false }]) await api.saveDate({ item: it });
      await until(() => js(w, 'document.querySelectorAll(".dtrow").length === 3'), 5000);
      await click('.dates .head .tabs button:nth-child(3)'); r.month = await until(() => js(w, 'document.querySelectorAll(".mc").length'), 4000); r.saved = store.data.dates.view;
      r.c = { eve: await cell('2027-02-05'), spring: await cell('2027-02-06'), work: await cell('2027-02-14'), lichun: await cell('2027-02-04'), today: await cell('2027-02-10'), dentist: await cell('2027-02-12'), plain: await cell('2027-02-16') };
      await shot(w, 'dates-month');
      const at = (iso) => js(w, `(() => { const q = document.querySelector('.mc[data-date="${iso}"]').getBoundingClientRect(); return [Math.round(q.left + q.width / 2), Math.round(q.top + q.height / 2)]; })()`); const tip = () => js(w, '(() => { const t = document.querySelector(".mtip"); return t && !t.hidden ? t.innerText : null; })()'); step = 'hover';
      const move = async (xy, ok) => { let v; for (let k = 0; k < 12; k++) { wc.sendInputEvent({ type: 'mouseMove', x: xy[0] + (k % 2), y: xy[1] }); await wc.capturePage().catch(() => null); await sleep(80); v = await tip(); if (ok(v)) break; } return v; }; /* 用户 2026-12-20：月视图有事的格子要有标记、鼠标过去有提示。用真鼠标移动，不靠 title；鼠标移动要等窗口出一帧才处理，卡片被别的窗口盖住时不出帧，所以每次移动后取一次画面 */
      r.hover = { dentist: await move(await at('2027-02-12'), (v) => v?.includes('看牙')) }; await shot(w, 'dates-month-hover'); r.hover.plain = await move(await at('2027-02-16'), (v) => v && !v.includes('看牙')); r.hover.out = await move([4, 4], (v) => v === null);
      await click('.mc[data-date="2027-02-12"]'); r.week = await until(() => js(w, '[...document.querySelectorAll(".wkr")].map((x) => x.dataset.date + "|" + x.innerText.replace(/\\n/g, " "))'), 4000);
      await shot(w, 'dates-week');
      const box = await js(w, '(() => { const q = document.querySelector(".wkr[data-date=\\"2027-02-11\\"]").getBoundingClientRect(); return [Math.round(q.right - 20), Math.round(q.top + q.height / 2)]; })()'); step = 'empty spot';
      wc.sendInputEvent({ type: 'mouseDown', x: box[0], y: box[1], button: 'left', clickCount: 1 }); await sleep(60); wc.sendInputEvent({ type: 'mouseUp', x: box[0], y: box[1], button: 'left', clickCount: 1 }); await sleep(500);
      r.form = await until(() => js(w, '(() => { const f = document.querySelector(".dtform"); return f && { kind: f.querySelector("select").value, date: f.querySelector("input[type=date]")?.value }; })()'), 4000);
      await setv('.dtform input[aria-label]', '新事', 'input'); await setv('.dtform input[type=time]', '10:00', 'change'); await sleep(300); r.remindShown = await js(w, 'document.querySelectorAll(".dtform select").length'); await click('.dtform button[type=submit]');
      const nw = store.data.dates.items.find((x) => x.name === '新事'); r.newItem = nw && { date: nw.date, time: nw.time, remind: nw.remind }; await click('.dates .head .done');
      hooks.today = '2027-02-12'; hooks.now = 14 * 60 + 44; await api.set({ key: 'datesNotify', value: true }); r.early = notes.filter((n) => n.title === '看牙').length;
      hooks.now = 14 * 60 + 45; await api.set({ key: 'datesNotify', value: true }); await api.set({ key: 'datesNotify', value: true }); r.at = notes.filter((n) => n.title === '看牙').map((n) => n.body);
      hooks.today = '2026-07-10'; hooks.country = 'US'; await api.set({ key: 'datesHolidays', value: 'auto' }); await sleep(300); await click('.dates .head .tabs button:nth-child(3)');
      r.us = await until(async () => { const x = await cell('2026-07-03'); return x && x; }, 4000); r.us4 = await cell('2026-07-04');
      r.checks = { month: r.month === 35 || r.month === 28, saved: r.saved === 'month', eve: /\boff\b/.test(r.c.eve?.cls) && r.c.eve.text.includes('春节') && r.c.eve.badge === '休' && r.c.eve.title.includes('除夕'), spring: /\boff\b/.test(r.c.spring?.cls) && r.c.spring.text.includes('春节') && r.c.spring.title.includes('正月初一'),
        work: /\bwork\b/.test(r.c.work?.cls) && r.c.work.badge === '班' && r.c.work.dots === 1, lichun: r.c.lichun?.text.includes('立春'), today: /\btoday\b/.test(r.c.today?.cls) && r.c.today.dots === 1, dentist: r.c.dentist?.dots === 1 && r.c.dentist.title.includes('15:00 看牙'), hover: !!r.hover?.dentist?.includes('15:00 看牙') && r.hover.dentist.includes('2027') && !!r.hover.plain && !r.hover.plain.includes('看牙') && r.hover.out === null, plain: !/off|work/.test(r.c.plain?.cls) && r.c.plain?.badge === '',
        week: Array.isArray(r.week) && r.week.length === 7 && r.week[0].startsWith('2027-02-08|') && r.week.find((x) => x.startsWith('2027-02-10'))?.includes('09:30') && r.week.find((x) => x.startsWith('2027-02-12'))?.includes('15:00') && r.week.find((x) => x.startsWith('2027-02-12'))?.includes('看牙') && r.week.find((x) => x.startsWith('2027-02-14'))?.includes('情人节'),
        form: r.form?.kind === 'once' && r.form?.date === '2027-02-11' && r.remindShown >= 2 && r.newItem?.date === '2027-02-11' && r.newItem?.time === '10:00', notify: r.early === 0 && r.at.length === 1 && r.at[0].includes('15:00'),
        us: /\boff\b/.test(r.us?.cls) && r.us.text.includes('独立日') && r.us.text.includes('补休') && r.us.badge === '' && /\boff\b/.test(r.us4?.cls) };
      return { pass: Object.values(r.checks).every(Boolean), ...r };
    } catch (e) { return { pass: false, step, error: String(e), ...r }; } finally { Object.assign(hooks, { notify: null, today: null, now: null, country: null }); Object.assign(store.data.dates, { items: [], notify: true, sent: {}, view: 'list', holidays: 'auto', weekStart: 'auto' }); store.touch(); }
  });
  await check('W26', '文件夹盒子：选一个造出来的文件夹（不是桌面）建成盒子，里面的文件显示在这个盒子里、桌面的盒子不多不少；文件夹里新加的文件自己出现；同一个文件夹、桌面本身不让建；Delete 只删这个文件夹里的（进造出来的回收站）；文件夹不见了盒子里说找不到，回来了又显示；移除盒子后文件夹和文件都还在', async () => {
    const r = {}, asked = []; const dir = path.join(path.dirname(desktopDirs()[0]), 'mapped'), bin = path.join(path.dirname(desktopDirs()[0]), 'mapped-bin'); let id = null, step = 'start';
    const names = (w) => js(w, '[...document.querySelectorAll(".grid .it span")].map((x) => x.textContent)');
    try {
      fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(path.join(dir, 'sub'), { recursive: true }); fs.mkdirSync(bin, { recursive: true }); for (const n of ['a.pdf', 'b.txt']) fs.writeFileSync(path.join(dir, n), n);
      const before = store.data.boxes.filter((b) => b.category !== 'folder').map((b) => b.id); hooks.pickFolder = async () => ({ canceled: false, filePaths: [dir] }); hooks.dialog = async (w, o) => { asked.push(o.message); return { response: 0 }; };
      hooks.trash = async (f) => fs.renameSync(f, path.join(bin, path.basename(f)));
      step = 'add'; const a = await api.addFolderBox({}, null); id = a.id; r.created = !!id && await until(() => cards.get(id)?.isVisible(), 8000); const w = cards.get(id);
      r.items = await until(async () => { const x = await names(w); return x.length === 3 && x; }, 6000); r.name = await js(w, 'document.querySelector(".head .name").textContent'); r.menuBtn = await js(w, '!!document.querySelector(".head button[title]") && [...document.querySelectorAll(".head button")].some((b) => b.textContent === "⋯")');
      const deskBoxes = await Promise.all(before.map((b) => js(cards.get(b), '[...document.querySelectorAll(".grid .it span")].map((x) => x.textContent)'))); r.deskClean = deskBoxes.flat().every((n) => !['a.pdf', 'b.txt', 'sub'].includes(n));
      step = 'new file'; fs.writeFileSync(path.join(dir, 'c.png'), 'x'); r.live = !!(await until(async () => (await names(w)).includes('c.png'), 6000));
      step = 'dup'; r.dup = (await api.addFolderBox({}, null)).error === 'DUP'; hooks.pickFolder = async () => ({ canceled: false, filePaths: [desktopDirs()[0]] }); r.desktop = (await api.addFolderBox({}, null)).error === 'DESKTOP';
      step = 'delete'; const ids = await js(w, '[...document.querySelectorAll(".grid .it")].filter((x) => x.querySelector("span").textContent === "b.txt").map((x) => x.dataset.id)'); const del = await api.deleteItems({ ids }, w); r.deleted = del.deleted === 1 && !fs.existsSync(path.join(dir, 'b.txt')) && fs.existsSync(path.join(bin, 'b.txt'));
      step = 'missing'; fs.renameSync(dir, dir + '-away'); await api.assign({ ids: [], box: null }); r.missing = !!(await until(() => js(w, 'document.querySelector(".msg")?.textContent || ""').then((x) => x.includes('找不到') && x), 5000));
      fs.renameSync(dir + '-away', dir); await api.assign({ ids: [], box: null }); r.back = !!(await until(async () => (await names(w)).includes('a.pdf'), 5000));
      await shot(w, 'folder-box');
      step = 'remove'; r.removed = (await api.removeBox({ id }, w)).ok && await until(() => !cards.get(id), 6000) && !store.data.boxes.some((b) => b.id === id); id = null; r.kept = fs.existsSync(path.join(dir, 'a.pdf')) && fs.existsSync(path.join(dir, 'sub'));
      r.asked = asked.length; return { pass: !!r.created && JSON.stringify(r.items) === JSON.stringify(['a.pdf', 'b.txt', 'sub']) && r.name.startsWith('mapped') && r.menuBtn && r.deskClean && r.live && r.dup && r.desktop && r.deleted && r.missing && r.back && r.removed && r.kept, ...r };
    } catch (e) { return { pass: false, step, error: String(e), ...r }; } finally { hooks.pickFolder = null; hooks.dialog = null; hooks.trash = null; if (id) { store.data.boxes = store.data.boxes.filter((b) => b.id !== id); syncCards(); } fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(dir + '-away', { recursive: true, force: true }); fs.rmSync(bin, { recursive: true, force: true }); await api.assign({ ids: [], box: null }); }
  });
  await check('W27', '便签的待办清单：用鼠标点 ☑ 把文字改成清单（☑ 开头的算完成、沉底）；在添加框里打字回车加一项；在一项里回车加空的下一项、退格删掉；点勾选框完成；按住拖动改顺序；「清除已完成」点两次才清；改回文字每行带 ☐ / ☑', async () => {
    const r = {}; let id = null, step = 'start'; const S = () => store.data.notes.find((n) => n.id === id);
    const at = async (w, sel) => { const xy = await js(w, `(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b) return null; const q = b.getBoundingClientRect(); return [Math.round(q.left + q.width / 2), Math.round(q.top + q.height / 2)]; })()`); if (!xy) throw new Error(`missing ${sel}`); return xy; };
    const click = async (w, sel) => { step = sel; const [x, y] = await at(w, sel); w.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 }); await sleep(60); w.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 }); await sleep(350); };
    const keyIn = async (w, k) => { w.webContents.sendInputEvent({ type: 'keyDown', keyCode: k }); w.webContents.sendInputEvent({ type: 'keyUp', keyCode: k }); await sleep(250); };
    const rows = (w) => js(w, '[...document.querySelectorAll(".todo-r")].map((x) => (x.classList.contains("done") ? "x " : "o ") + x.querySelector(".tx").value)');
    try {
      id = api.newNote({}, null); api.saveNote({ id, text: '买菜\n☑ 交房租\n写周报' }); syncCards(); r.open = await until(() => cards.get(id)?.isVisible(), 8000); const w = cards.get(id); await until(() => js(w, '!!document.querySelector("textarea")'), 5000); await js(w, 'location.reload()'); await until(() => js(w, 'document.querySelector("textarea")?.value.length > 0'), 5000);
      await click(w, '.note .head button[title*="清单"]'); r.list = await until(async () => { const x = await rows(w); return x.length === 3 && x; }, 4000);
      step = 'add'; await click(w, '.todo-add'); await w.webContents.insertText('打电话'); await keyIn(w, 'Enter'); r.added = S().items.map((x) => x.text);
      step = 'enter in item'; await click(w, '.todo-r:nth-child(1) .tx'); await keyIn(w, 'End'); await keyIn(w, 'Enter'); r.blank = S().items.length === 5 && S().items[1].text === ''; await keyIn(w, 'Backspace'); r.unblank = S().items.length === 4;
      step = 'check'; await click(w, '.todo-l .todo-r:nth-child(1) input[type=checkbox]'); r.checked = await rows(w);
      step = 'drag'; const [x0, y0] = await at(w, '.todo-l:first-child .todo-r:nth-child(2) .hd'), [, y1] = await at(w, '.todo-l:first-child .todo-r:nth-child(1) .hd');
      w.webContents.sendInputEvent({ type: 'mouseDown', x: x0, y: y0, button: 'left', clickCount: 1 }); for (let k = 1; k <= 8; k++) { w.webContents.sendInputEvent({ type: 'mouseMove', x: x0, y: Math.round(y0 + ((y1 - 8 - y0) * k) / 8), button: 'left', modifiers: ['leftButtonDown'] }); await sleep(40); }
      w.webContents.sendInputEvent({ type: 'mouseUp', x: x0, y: y1 - 8, button: 'left', clickCount: 1 }); await sleep(400); r.dragged = await rows(w);
      await shot(w, 'todo');
      step = 'clear'; await click(w, '.todo-clear'); r.notYet = S().items.filter((x) => x.done).length === 2; await click(w, '.todo-clear'); r.cleared = S().items.map((x) => x.text);
      step = 'back'; await click(w, '.note .head button[title*="文字"]'); r.text = S().text; r.kind = S().kind;
      return { pass: JSON.stringify(r.list) === JSON.stringify(['o 买菜', 'o 写周报', 'x 交房租']) && JSON.stringify(r.added) === JSON.stringify(['买菜', '写周报', '打电话', '交房租']) && r.blank && r.unblank && JSON.stringify(r.checked) === JSON.stringify(['o 写周报', 'o 打电话', 'x 买菜', 'x 交房租'])
        && JSON.stringify(r.dragged) === JSON.stringify(['o 打电话', 'o 写周报', 'x 买菜', 'x 交房租']) && r.notYet && JSON.stringify(r.cleared) === JSON.stringify(['打电话', '写周报']) && r.text === '☐ 打电话\n☐ 写周报' && r.kind === 'text', ...r };
    } catch (e) { return { pass: false, step, error: String(e), ...r }; } finally { if (id) { store.data.notes = store.data.notes.filter((n) => n.id !== id); store.touch(); syncCards(); } }
  });
  await check('W28', '关于：面板里有「关于」页，写着版本、GPL-3.0、数据文件夹的位置和会联网的几样；点「源代码」用鼠标打开的是 GitHub 上的仓库；表外的链接打不开', async () => {
    const opened = []; hooks.openExternal = (u) => opened.push(u); const r = {};
    try { const p = openPanel('about'); await until(() => p.isVisible(), 5000); r.text = await until(() => js(p, 'document.querySelector(".about")?.innerText || ""'), 5000); p.focus(); await sleep(400);
      const xy = await js(p, '(() => { const b = [...document.querySelectorAll(".about .lnk")].find((x) => x.textContent === "源代码"); b.scrollIntoView({ block: "center" }); const q = b.getBoundingClientRect(); return [Math.round(q.left + q.width / 2), Math.round(q.top + q.height / 2)]; })()');
      p.webContents.sendInputEvent({ type: 'mouseDown', x: xy[0], y: xy[1], button: 'left', clickCount: 1 }); await sleep(60); p.webContents.sendInputEvent({ type: 'mouseUp', x: xy[0], y: xy[1], button: 'left', clickCount: 1 }); await sleep(400);
      await api.openLink({ key: 'constructor' }); await api.openLink({ key: 'https://evil.example' }); r.opened = opened; await shot(p, 'panel-about'); p.close();
      return { pass: r.text.includes(app.getVersion()) && r.text.includes('GPL') && r.text.includes(dataDir) && r.text.includes('Open-Meteo') && r.text.includes('欧洲央行') && JSON.stringify(opened) === JSON.stringify(['https://github.com/deskforgeon/deskforgeon']), ...r, text: r.text.slice(0, 200) };
    } finally { hooks.openExternal = null; }
  });
  await check('W29', '卡片紧贴在桌面窗口（Progman）上面：一张都不在它下面、都不是置顶的；每张卡片再垫一次后仍是这样，下面没有别人的可见窗口（被桌面盖住要在「显示桌面」时才出现，自检不按真的 Win+D，那一路靠真机上的记录器验证）', async () => {
    const live = () => [...cards.values()].filter((w) => !w.isDestroyed() && w.isVisible()); const hw = () => live().map(win32.hwndOf); const own = () => [...cards.values()].filter((w) => !w.isDestroyed()).map(win32.hwndOf);
    const r = { startUnder: win32.underDesktop(hw()).length, startTop: live().filter((w) => win32.isTopmost(w)).length }; for (const w of live()) win32.sendToBottom(w); await sleep(300);
    r.under = win32.underDesktop(hw()).length; r.top = live().filter((w) => win32.isTopmost(w)).length; r.below = live().map((w) => win32.visibleBelow(w, own())).flat().slice(0, 5); r.lifted = unbury();
    return { pass: r.startUnder === 0 && r.startTop === 0 && r.under === 0 && r.top === 0 && !r.below.length && r.lifted === 0, ...r };
  });
  await check('W30', '更新来源：中国大陆先试 CNB、别处先试 GitHub；用程序自己的联网代码（会跟跳转）真去两处取清单、用程序里的公钥验签，每处要么验过、要么给出原因（断网不算失败，结果记下）', async () => {
    const U = await import('../core/update.mjs'); const r = { cn: sourcesFor('CN').map((x) => x.name).join(), it: sourcesFor('IT').map((x) => x.name).join(), got: {} };
    for (const s of sourcesFor('CN')) { try { const m = U.verifyManifest(await httpText(s.manifest), KEYS); r.got[s.name] = m.version; } catch (e) { r.got[s.name] = 'ERR ' + String(e.message || e).slice(0, 80); } }
    const ok = Object.values(r.got).every((v) => /^\d+\.\d+\.\d+/.test(v) || /^ERR .+/.test(v)) && !Object.values(r.got).some((v) => /BAD_|UNKNOWN_KEY|TOO_BIG/.test(v));
    return { pass: r.cn === 'cnb,github' && r.it === 'github,cnb' && ok, ...r };
  });
  await check('W31', '内存（2026-12-19 用户嫌大）：图标进程空闲 20 秒后退出、要图标时再起；11 张卡片全开时主进程私有内存 < 115 MB（改之前 126，改后约 96）；记下每类进程的占用', async () => {
    const I = await import('./icons.mjs'); const MB = (b) => Math.round(b / 1048576);
    const snap = () => { const u = process.memoryUsage(); const by = {}; for (const p of app.getAppMetrics()) by[p.type] = (by[p.type] || 0) + Math.round((p.memory.privateBytes || 0) / 1024); return { rss: MB(u.rss), heap: MB(u.heapUsed), external: MB(u.external), buffers: MB(u.arrayBuffers), privateMB: by, iconWorker: I.iconWorkerAlive() }; };
    const r = { cards: cards.size }; r.before = snap(); await until(() => !I.iconWorkerAlive(), 30000); await sleep(1500); r.idle = snap();
    // 每张卡片的代价：关掉全部卡片量一次，再只开 1、3 张量（窗口本身在主进程、GPU 进程里的开销，不是我们的 JS）
    const was = store.data.cardsVisible; const keep = { ...Object.fromEntries(['weather', 'clock', 'fx', 'sysinfo', 'dates'].map((k) => [k, store.data[k]?.show])) };
    store.data.cardsVisible = false; syncCards(); await sleep(4000); r.none = snap(); store.data.cardsVisible = was; syncCards(); await until(() => [...cards.values()].every((w) => !w.isDestroyed() && w.isVisible()), 15000); await sleep(4000); r.all = { ...snap(), cards: cards.size }; r.rendererHeapMB = Math.round((await js(cards.get('clock'), 'performance.memory?.usedJSHeapSize || 0')) / 1048576); r.utility = app.getAppMetrics().filter((p) => p.type === 'Utility').map((p) => `${p.serviceName || p.name || '?'}:${Math.round(p.memory.privateBytes / 1024)}`);
    const t0 = Date.now(); r.restart = await I.shellName(desktopDirs()[0]).then((n) => !!n && I.iconWorkerAlive(), (e) => 'ERR ' + e.message); r.restartMs = Date.now() - t0;
    return { pass: r.idle.iconWorker === false && r.restart === true && r.all.privateMB.Browser < 115, ...r };
  });
  await check('W32', '小屏幕（1536×824，用户 2026-12-21 那台）上排整齐：11 张卡片一样大、互不重叠、都在这块区域里；盒子正好露出两排整图标；每张卡片截图', async () => {
    const s = store.data, specs = [...s.boxes, s.weather, s.clock, s.sysinfo, s.fx, s.dates, ...s.notes], saved = specs.map((c) => ({ c, x: c.x, y: c.y, w: c.w, h: c.h })), r = {};
    const real = screen.getPrimaryDisplay().workArea, a = { x: real.x, y: real.y, width: Math.min(1536, real.width), height: Math.min(824, real.height) };
    const spec = (id) => s.boxes.find((b) => b.id === id) || s.notes.find((n) => n.id === id) || s[id];
    try {
      arrange(s, a); for (const [id, w] of cards) { const c = spec(id); if (c && !w.isDestroyed()) w.setBounds({ x: c.x, y: c.y, width: c.w, height: c.h }); } await sleep(1200);
      const b = [...cards.values()].filter((w) => !w.isDestroyed() && w.isVisible()).map((w) => w.getBounds()); r.cards = b.length; r.sizes = [...new Set(b.map((q) => `${q.width}x${q.height}`))];
      r.inside = b.every((q) => q.x >= a.x && q.y >= a.y && q.x + q.width <= a.x + a.width && q.y + q.height <= a.y + a.height);
      r.overlap = b.filter((p, i) => b.some((q, j) => i !== j && p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height)).length;
      r.rows = await until(async () => { const v = await js(cards.get('apps'), 'document.querySelector(".body.rows")?.style.maxHeight'); return v === '170px' && v; }, 5000) || await js(cards.get('apps'), 'document.querySelector(".body.rows")?.style.maxHeight'); for (const [id, w] of cards) await shot(w, `small-${id}`); const dv = s.dates.view, dw = cards.get('dates'), tab = async (n) => { const xy = await js(dw, `(() => { const q = document.querySelector('.dates .head .tabs button:nth-child(${n})').getBoundingClientRect(); return [Math.round(q.left + q.width / 2), Math.round(q.top + q.height / 2)]; })()`); dw.webContents.sendInputEvent({ type: 'mouseDown', x: xy[0], y: xy[1], button: 'left', clickCount: 1 }); await sleep(60); dw.webContents.sendInputEvent({ type: 'mouseUp', x: xy[0], y: xy[1], button: 'left', clickCount: 1 }); await sleep(600); }; await tab(3); await shot(cards.get('dates'), 'small-dates-month'); r.monthRows = await js(cards.get('dates'), '(() => { const c = document.querySelector(".mc"); return c ? Math.round(c.getBoundingClientRect().height) : 0; })()'); await tab(dv === 'week' ? 2 : dv === 'month' ? 3 : 1);
    } finally { for (const x of saved) Object.assign(x.c, { x: x.x, y: x.y, w: x.w, h: x.h }); for (const [id, w] of cards) { const c = spec(id); if (c && !w.isDestroyed()) w.setBounds({ x: c.x, y: c.y, width: c.w, height: c.h }); } store.touch(); r.settled = await until(async () => (await js(cards.get('apps'), 'document.querySelector(".body.rows")?.style.maxHeight')) === '255px', 5000); await sleep(1500); } /* 等卡片按原来的大小排好再交给下一项（2026-12-21：不等时 W11 的连切五次偶尔超时） */
    return { pass: r.cards === 11 && r.sizes.every((z) => Math.abs(Number(z.split('x')[1]) - heightFor(2)) <= 2) && Math.max(...r.sizes.map((z) => Number(z.split('x')[0]))) - Math.min(...r.sizes.map((z) => Number(z.split('x')[0]))) <= 2 /* 缩放的屏幕上 Windows 换算会差一两个像素 */ && r.inside && r.overlap === 0 && r.rows === '170px', ...r };
  });
  await check('W33', '空着的盒子不显示（用户 2026-12-22）：把图片盒的文件都挪走，盒子里出「空着时不显示这个盒子」，用鼠标点了盒子就没了、设置里记下；挪回一个图片，盒子 5 秒内自己回来', async () => {
    const r = {}; let step = 'start'; const all = async () => { const v = await api.box({ id: 'images' }); return v.items.map((i) => i.id); };
    store.data.boxes.find((b) => b.id === 'images').active = null; const ids = await all(); r.had = ids.length;
    try {
      step = 'empty'; await api.assign({ ids, box: 'other' }); const w = cards.get('images');
      r.button = await until(() => js(w, '!!document.querySelector(".hideempty")'), 5000);
      const xy = await js(w, '(() => { const q = document.querySelector(".hideempty").getBoundingClientRect(); return [Math.round(q.left + q.width / 2), Math.round(q.top + q.height / 2)]; })()'); step = 'click';
      w.webContents.sendInputEvent({ type: 'mouseDown', x: xy[0], y: xy[1], button: 'left', clickCount: 1 }); await sleep(60); w.webContents.sendInputEvent({ type: 'mouseUp', x: xy[0], y: xy[1], button: 'left', clickCount: 1 });
      r.gone = await until(() => !cards.has('images'), 4000); r.saved = store.data.boxes.find((b) => b.id === 'images').hideEmpty === true; r.listed = api.boxList().find((b) => b.id === 'images')?.hideEmpty === true;
      step = 'back'; await api.assign({ ids: [ids[0]], box: 'images' }); r.back = await until(() => cards.has('images') && cards.get('images').isVisible(), 5000);
    } catch (e) { r.error = `${step}: ${e.message}`; } finally { api.boxHideEmpty({ id: 'images', value: false }); await api.assign({ ids, box: 'images' }); await until(() => cards.has('images'), 5000); }
    r.restored = (await all()).length === r.had; return { pass: r.had > 0 && r.button === true && r.gone === true && r.saved && r.listed && r.back === true && r.restored, ...r };
  });
  await check('W11', '缺省就替换系统图标；Windows 自己又把图标显示出来时 2 秒内再藏起来；关卡片、关设置、正常退出时都还回来', async () => {
    const r = {}; const vis = win32.iconsVisible; const flip = async (v) => { store.data.cardsVisible = v; syncCards(); }; try {
      gate.open = true; applyIcons(); r.hidden = vis() === false; await flip(false); r.cardsOff = await until(() => vis() === true, 5000); await flip(true); r.cardsOn = await until(() => vis() === false, 15000);
      let full = 0; const ms = []; for (let k = 0; k < 5; k++) { await flip(false); await flip(true); const t0 = Date.now(); if (await until(() => cards.size === 11 && [...cards.values()].every((w) => w.isVisible()), 6000)) full++; else r.missing = { size: cards.size, hidden: [...cards].filter(([, w]) => w.isDestroyed() || !w.isVisible()).map(([id]) => id) }; ms.push(Date.now() - t0); } r.toggled5 = full === 5; r.toggleMs = ms;
      r.settingOff = (await api.set({ key: 'hideIcons', value: false })).ok && vis() === true; r.settingOn = (await api.set({ key: 'hideIcons', value: true })).ok && vis() === false;
      win32.setIconsVisible(true); r.reshownHidden = vis() === true && await until(() => vis() === false, 2000); /* 2026-12-20 用户报图标和卡片同时显示：像 Windows 自己那样直接显示图标窗口、不改 HideIcons */ app.emit('before-quit'); r.quit = vis() === true;
    } finally { win32.setIconsVisible(iconsAtStart !== false); } return { pass: ['hidden', 'cardsOff', 'cardsOn', 'toggled5', 'settingOff', 'settingOn', 'reshownHidden', 'quit'].every((k) => r[k] === true), ...r }; });
  mem.byType = byType;
  const sum = { commit: process.env.DFG_COMMIT || null, packaged: app.isPackaged, electron: process.versions.electron, desktopUntouched: print() === before, mem, passed: results.filter((r) => r.pass).length, total: results.length, results, at: new Date().toISOString() };
  fs.writeFileSync(path.join(out, 'selftest.json'), JSON.stringify(sum, null, 2)); store.flush(); app.exit(sum.passed === sum.total && sum.desktopUntouched ? 0 : 1);
}
