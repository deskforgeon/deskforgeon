import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/core/store.mjs';
import { categoryOf, listDesktop, assign, shellItems } from '../src/core/desktop.mjs';
import { targets, scan, clean, scrubLogs, onDisk } from '../src/core/cleanup.mjs';
import { Tree, protectedBy, oldInstallers } from '../src/core/space.mjs';
import { presetGroups, missingPresets, viewOf, place, removeGroup } from '../src/core/groups.mjs';
import { arrange, untouched, CARD, grid, heightFor } from '../src/core/layout.mjs';
import { iconStep, iconDone } from '../src/core/icons.mjs';
import { doubleClick } from '../src/core/dblclick.mjs';
import { keyOf, switchScreens, crowds, MAX_LAYOUTS } from '../src/core/screens.mjs';
import { saveBackup, listBackups, readBackup, toExport, parseExport, restored, KEEP } from '../src/core/backup.mjs';
import { boxShown } from '../src/core/boxes.mjs';
import { migrate, defaultAutostart } from '../src/core/migrate.mjs';
import { selftestAllowed } from '../src/core/selftest-guard.mjs';
import { clockAt, diffText, findCities, CITIES, validTz, tidyNames } from '../src/ui/clock.mjs';
import { privacyTargets, privacyScan, privacyClean } from '../src/core/privacy.mjs';
import { sql } from '../src/core/sqlitex.mjs';
import { moveTo } from '../src/core/order.mjs';
import { refresh, forecast, searchCity, checkForecast, singleFlight } from '../src/core/weather.mjs';
import { STR, LANGS, pickLang, tr, cityName } from '../src/ui/i18n.mjs';
import { checkAll, checkLocale } from '../scripts/check-locales.mjs';
import * as FXM from '../src/core/fx.mjs';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dfg-'));
const put = (f, s = 'x') => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); return f; };
const FUTURE = Date.now() + 30 * 86400000; // ctime、birthtime 改不了，所以把「现在」往后拨

test('store: 往返；坏文件另存并报出来', () => {
  const f = path.join(tmp(), 'state.json'); const s = new Store(f, { notes: [], a: 1 }); s.data.notes.push({ text: '买菜' }); s.flush();
  assert.equal(new Store(f, { notes: [] }).data.notes[0].text, '买菜');
  fs.writeFileSync(f, '{"notes":[{"te'); const b = new Store(f, { notes: [] });
  assert.equal(b.problem.code, 'STATE_UNREADABLE'); assert.equal(fs.readFileSync(b.problem.kept, 'utf8'), '{"notes":[{"te'); assert.deepEqual(b.data.notes, []);
});
test('desktop: 分类、快捷方式去扩展名、读不了的目录报出来、目录不变', () => {
  const d = tmp(); for (const n of ['微信.lnk', '报告.DOCX', 'a.png', 'x.zip', 'desktop.ini']) put(path.join(d, n)); fs.mkdirSync(path.join(d, '项目.pdf'));
  const before = fs.readdirSync(d).join(); const r = listDesktop([d, path.join(d, 'missing')]);
  const cat = Object.fromEntries(r.items.map((i) => [i.name, i.category]));
  assert.deepEqual(cat, { 微信: 'apps', '报告.DOCX': 'docs', 'a.png': 'images', 'x.zip': 'other', '项目.pdf': 'folders' });
  assert.equal(r.problems[0].code, 'ENOENT'); assert.equal(fs.readdirSync(d).join(), before); assert.equal(categoryOf('noext', false), 'other');
});
test('assign: 用户指定优先；盒子没了回自动；一个不漏', () => {
  const items = [{ file: '/a.png', category: 'images' }, { file: '/b.png', category: 'images' }, { file: '/c.doc', category: 'docs' }];
  const boxes = [{ id: 'i', category: 'images' }, { id: 'o', category: 'other' }];
  const r = assign(items, boxes, { '/a.png': 'o', '/b.png': 'deleted-box' });
  assert.deepEqual(r.i.map((x) => x.file), ['/b.png']); assert.deepEqual(r.o.map((x) => x.file), ['/a.png', '/c.doc']);
});

test('shellItems: 按 Windows 里的设置列出；没设过时只有回收站', () => {
  const names = (f) => shellItems(f, (s) => s.key).map((i) => i.name);
  assert.deepEqual(names(() => null), ['recycleBin']);
  assert.deepEqual(names((c) => (c.startsWith('{20D0') ? 0 : c.startsWith('{645F') ? 1 : null)), ['thisPc']);
});

test('groups: 预置分组按规则；拖动优先；换盒子重新归；删分组不丢项目', () => {
  const f = (file, o = {}) => ({ file, ...o }); const items = [f('/a.pdf'), f('/b.DOCX'), f('/c.md'), f('/d.txt'), f('/e.xlsx'), f('/f.epub'), f('/g.caj')];
  const docs = { id: 'docs', category: 'docs', groups: presetGroups('docs'), active: null }; const apps = { id: 'apps', category: 'apps', groups: presetGroups('apps'), active: null }; const s = { boxes: [docs, apps], overrides: {}, groupOf: {} };
  const counts = (b, l = items) => Object.fromEntries(viewOf(l, b, s.groupOf).groups.map((g) => [g.id, g.n]));
  assert.deepEqual(counts(docs), { pdf: 1, office: 2, text: 2, ebook: 1, docother: 1 }); assert.deepEqual(counts(apps, [f('::{X}', { shell: true }), f('/x.lnk')]), { system: 1 });
  assert.deepEqual(counts(docs, [items[0]]), { pdf: 1 }); // 空的预置分组不显示
  docs.groups.push({ id: 'g1', title: '投标' }); assert.equal(counts(docs).g1, 0); // 用户建的空分组要显示
  place(s, items[0], 'docs', { box: 'docs', group: 'g1' }); docs.active = 'g1'; assert.deepEqual(viewOf(items, docs, s.groupOf).items, [items[0]]); assert.deepEqual(s.overrides, {});
  place(s, items[0], 'docs', { box: 'docs' }); assert.equal(s.groupOf['/a.pdf'], 'g1'); // 原地放下不变
  place(s, items[1], 'docs', { box: 'docs', group: null }); assert.equal(counts(docs).office, 1);
  place(s, items[0], 'docs', { box: 'apps', group: 'g1' }); assert.deepEqual([s.overrides['/a.pdf'], s.groupOf['/a.pdf']], ['apps', undefined]); // 别的盒子的分组不算数
  place(s, items[2], 'docs', { box: 'docs', group: 'g1' }); removeGroup(s, 'docs', 'g1'); assert.equal(docs.active, null); assert.equal(viewOf(items, docs, s.groupOf).items.length, 7); assert.equal(counts(docs).text, 2);
  removeGroup(s, 'docs', 'pdf'); assert.deepEqual(missingPresets(docs), ['pdf']); place(s, items[0], 'apps', { box: null }); assert.deepEqual(s.overrides, {});
});
test('migrate: 旧设置升级后便签、位置、归属、城市都在；升过的不再动', () => {
  const old = { version: 1, hideIcons: false, overrides: { '/a': 'docs' }, boxes: [{ id: 'docs', category: 'docs', title: '工作', x: 5, y: 6, w: 7, h: 8 }], clock: { show: true }, notes: [{ id: 'n1', text: '买菜' }], weather: { show: false, x: 1, city: { name: '长沙', region: '湖南', lat: 28.2, lon: 113 }, data: { temp: 5 } } };
  assert.equal(migrate(old), true); assert.equal(old.hideIcons, true); assert.equal(old.boxes[0].title, '工作'); assert.deepEqual(old.boxes[0].groups.map((g) => g.id), ['pdf', 'office', 'text', 'ebook', 'docother']); assert.equal(old.notes[0].text, '买菜'); assert.equal(old.overrides['/a'], 'docs');
  assert.deepEqual(old.weather, { show: false, x: 1, cities: [{ id: 'c1', name: '长沙', region: '湖南', lat: 28.2, lon: 113, data: { temp: 5 }, error: null }], active: 'c1', locked: false }); assert.equal(old.notes[0].locked, false); assert.equal(old.boxes[0].locked, false);
  old.hideIcons = false; old.boxes[0].groups = []; assert.equal(migrate(old), false); assert.equal(old.hideIcons, false); assert.deepEqual(old.boxes[0].groups, []);
  const none = { version: 2, boxes: [], notes: [], clock: { show: true }, weather: { show: true, city: null, data: null } }; migrate(none, { x: 0, y: 0, width: 1920, height: 1032 }); assert.deepEqual(none.weather.cities, []);
});
test('layout: 11 张卡片在常见屏幕上都放得下、不重叠、不出屏，能大就大；最小的一档也放不下才叠着（用户 2026-12-21 小屏幕上叠在一起）', () => {
  const full = () => ({ boxes: ['apps', 'folders', 'docs', 'images', 'other'].map((id) => ({ id })), weather: { show: true }, clock: { show: true }, sysinfo: { show: true }, fx: { show: true }, dates: { show: true }, notes: [{ id: 'n1' }] });
  const cards = (s) => [...s.boxes, s.weather, s.clock, s.sysinfo, s.fx, s.dates, ...s.notes];
  const want = { '2560x1392': heightFor(3), '1920x1032': heightFor(3), '1707x912': heightFor(2), '1920x1152': heightFor(3), '1536x824': heightFor(2), '1440x852': heightFor(2), '1366x728': heightFor(2) };
  for (const [k, h] of Object.entries(want)) { const [width, height] = k.split('x').map(Number); const s = full(); arrange(s, { x: 0, y: 0, width, height }); const l = cards(s);
    assert.equal(l.length, 11); assert.equal(new Set(l.map((c) => `${c.w}x${c.h}`)).size, 1, k); assert.equal(l[0].h, h, k); assert.ok(l[0].w >= CARD.minW, `${k}: ${l[0].w}`);
    for (const a of l) { assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= width && a.y + a.h <= height, `${k} 出屏`); for (const b of l) assert.ok(a === b || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${k} 重叠`); } }
  assert.deepEqual([grid(11, { width: 1536, height: 824 }).rows, grid(11, { width: 1536, height: 824 }).cols], [3, 4]); // 截图里那台：原来 4×2 只有 8 格，3 张叠着
  const tiny = grid(11, { width: 1280, height: 672 }); assert.equal(tiny.ok, false); const s = full(); arrange(s, { x: 0, y: 0, width: 1280, height: 672 }); for (const a of cards(s)) assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= 1280 && a.y + a.h <= 672, '最小一档叠着时也不出屏');
});
test('layout: 各种屏幕上都一样大、不重叠、不出屏；调过大小的升级时不动', () => {
  const state = (notes) => ({ version: 3, boxes: ['apps', 'folders', 'docs', 'images', 'other'].map((id) => ({ id, w: 300, h: 210 })), weather: { show: true, w: 300, h: 210 }, clock: { show: true, w: 340, h: 210 }, notes: Array.from({ length: notes }, (_, i) => ({ id: 'n' + i, w: 300, h: 210 })) });
  const cards = (s) => [...s.boxes, s.weather, s.clock, ...s.notes];
  for (const [width, height] of [[2560, 1392], [1920, 1032], [1536, 816], [1366, 728], [1280, 672]]) {
    const s = state(1); arrange(s, { x: 0, y: 0, width, height }); const l = cards(s); assert.equal(new Set(l.map((c) => `${c.w}x${c.h}`)).size, 1); assert.ok(l[0].w >= 290, `${width}: ${l[0].w}`); assert.ok(l[0].h === CARD.h || l[0].h === heightFor(2));
    for (const a of l) { assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= width && a.y + a.h <= height, `${width} 出屏`); for (const b of l) assert.ok(a === b || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${width} 重叠`); }
  }
  const s = state(1); migrate(s, { x: 0, y: 0, width: 2560, height: 1392 }); assert.equal(s.clock.w, CARD.w); assert.equal(s.version, 16); assert.equal(s.update.mode, 'auto'); assert.ok(s.update.bucket >= 0 && s.update.bucket < 100); assert.equal(s.sysinfo.w, CARD.w); assert.equal(s.sysinfo.show, true);
  const all9 = [...cards(s), s.sysinfo]; for (const a of all9) for (const b of all9) assert.ok(a === b || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, '升级后系统信息卡片压在别的卡片上');
  const mine = state(1); mine.boxes[0].w = 500; assert.equal(untouched(mine), false); migrate(mine, { x: 0, y: 0, width: 2560, height: 1392 }); assert.deepEqual([mine.boxes[0].w, mine.clock.w], [500, 340]);
});
test('privacy: 只清勾选的；扫描后改过的、密码、范围外的不碰；记录里没有名字；浏览器开着就跳过', async () => {
  const L = tmp(), A = path.join(L, 'Roaming'); const R = path.join(A, 'Microsoft', 'Windows', 'Recent'); put(path.join(R, '报告.docx.lnk')); put(path.join(R, 'desktop.ini')); put(path.join(R, 'AutomaticDestinations', 'a.automaticDestinations-ms'));
  put(path.join(L, 'Microsoft', 'Windows', 'Explorer', 'thumbcache_96.db')); put(path.join(L, 'ConnectedDevicesPlatform', 'L.x', 'ActivitiesCache.db'));
  const P = path.join(L, 'Google', 'Chrome', 'User Data', 'Default'); for (const n of ['History', 'Visited Links', 'Login Data', 'Network/Cookies']) put(path.join(P, ...n.split('/')), 'secret');
  const { DatabaseSync } = await import('node:sqlite'); const db = new DatabaseSync(path.join(P, 'Web Data')); db.exec("CREATE TABLE autofill (name TEXT, value TEXT); CREATE TABLE keywords (k TEXT); INSERT INTO autofill VALUES ('email', 'a@b.c'), ('phone', '1'); INSERT INTO keywords VALUES ('x');"); db.close();
  const E = 'Sand\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer'; const tree = { [`${E}\\RunMRU`]: new Map([['a', 'notepad'], ['b', 'cmd'], ['MRUList', 'ab']]), [`${E}\\RecentDocs`]: new Map([['MRUListEx', 'x']]), [`${E}\\RecentDocs\\.docx`]: new Map([['0', '报告']]), 'Sand\\Outside': new Map([['keep', '1']]) };
  const reg = { values: (k) => [...(tree[k] || new Map())].map(([name, d]) => ({ name, hash: d })), keys: (k) => Object.keys(tree).filter((x) => x.startsWith(k + '\\') && !x.slice(k.length + 1).includes('\\')).map((x) => x.slice(k.length + 1)), hash: (k, n) => (tree[k]?.has(n) ? tree[k].get(n) : null), del: (k, n) => { if (!tree[k]?.delete(n)) throw Object.assign(new Error('x'), { code: 'ENOENT' }); } };
  const list = await privacyTargets({ appData: A, localAppData: L, regRoot: 'Sand', sql }); const s = await privacyScan(list, { reg, sql });
  const by = Object.fromEntries(s.targets.map((x) => [x.id, x])); assert.deepEqual([by.recent.records, by.run.records, by.typed.records, by.timeline.records, by.thumbs.records, by['chrome:history'].records, by['chrome:cookies'].records, by['chrome:forms'].records], [3, 2, 0, 1, 1, 2, 1, 2]);
  assert.equal(by.thumbs.on, false); assert.deepEqual([by.recent.unit, by['chrome:history'].unit, by['chrome:forms'].unit, by.run.unit], ['records', 'files', 'records', 'records']); assert.equal(by['chrome:cookies'].on, false); assert.ok(!by.edge);
  tree[`${E}\\RunMRU`].set('b', 'changed'); const calls = []; const actions = { dns: async () => { calls.push('dns'); return { ok: true }; }, clipboard: async () => ({ ok: false, detail: 'HISTORY' }) };
  const journalFile = path.join(L, 'j', 'p.jsonl'); await assert.rejects(privacyClean(s, ['nope'], { journalFile, reg }), /UNKNOWN_TARGET/);
  const r = await privacyClean(s, ['recent', 'run', 'timeline', 'chrome:history', 'chrome:cookies', 'chrome:forms', 'dns', 'clipboard'], { journalFile, reg, sql, actions });
  const res = Object.fromEntries(r.targets.map((x) => [x.id, x])); assert.equal(res.recent.done, 3); assert.equal(res.run.done, 1); assert.deepEqual(res.run.notDone, { CHANGED: 1 }); assert.equal(res['chrome:forms'].done, 2); assert.deepEqual(res.clipboard.notDone, { HISTORY: 1 }); assert.deepEqual(calls, ['dns']);
  assert.deepEqual([...tree[`${E}\\RunMRU`].keys()], ['b']); assert.equal(tree[`${E}\\RecentDocs\\.docx`].size, 0); assert.equal(tree['Sand\\Outside'].size, 1);
  assert.deepEqual(fs.readdirSync(R).sort(), ['AutomaticDestinations', 'desktop.ini']); assert.ok(fs.existsSync(path.join(L, 'Microsoft', 'Windows', 'Explorer', 'thumbcache_96.db'))); assert.ok(fs.existsSync(path.join(P, 'Login Data'))); assert.ok(!fs.existsSync(path.join(P, 'Network', 'Cookies')));
  const db2 = new DatabaseSync(path.join(P, 'Web Data')); assert.deepEqual([db2.prepare('SELECT count(*) n FROM autofill').get().n, db2.prepare('SELECT count(*) n FROM keywords').get().n], [0, 1]); db2.close();
  assert.doesNotMatch(fs.readFileSync(journalFile, 'utf8'), /报告|notepad|a@b\.c|History|Cookies/);
  put(path.join(P, 'History')); const s2 = await privacyScan(await privacyTargets({ appData: A, localAppData: L, regRoot: 'Sand', sql }), { reg, sql, running: new Set(['chrome.exe']) });
  assert.equal(s2.targets.find((x) => x.id === 'chrome:history').blocked, 'APP_RUNNING'); const r2 = await privacyClean(s2, ['chrome:history'], { journalFile, reg, sql, running: new Set(['chrome.exe']) }); assert.deepEqual(r2.skipped, ['chrome:history']); assert.ok(fs.existsSync(path.join(P, 'History')));
});
test('clock: 夏令时、跨日、半小时时区；内置城市时区都有效', () => {
  const at = (tz, iso) => clockAt(tz, Date.parse(iso), 'Asia/Shanghai'); const c = (time, day, diff) => ({ time, day, diff }); const strip = ({ hour, ...x }) => x;
  assert.deepEqual(strip(at('America/New_York', '2026-12-17T14:00:00Z')), c('09:00', 0, -780)); assert.deepEqual(strip(at('America/New_York', '2026-07-01T03:00:00Z')), c('23:00', -1, -720));
  assert.deepEqual(strip(at('Asia/Kolkata', '2026-12-17T00:00:00Z')), c('05:30', 0, -150)); assert.deepEqual(strip(at('Pacific/Auckland', '2026-12-17T12:00:00Z')), c('01:00', 1, 300)); assert.equal(at('Asia/Shanghai', '2026-12-17T16:00:00Z').time, '00:00');
  assert.equal(diffText(-150), '−2:30'); assert.equal(diffText(300), '+5'); for (const x of CITIES) assert.ok(validTz(x.tz), x.key); assert.equal(validTz('Nowhere/X'), false); assert.equal(validTz(undefined), false);
  assert.deepEqual(findCities('sao p').map((x) => x.key), ['saopaulo']); assert.equal(findCities('伦敦')[0].tz, 'Europe/London'); assert.deepEqual(findCities(' '), []);
  const l = [{ name: '倫敦', tz: 'Europe/London' }, { name: '倫敦', tz: 'America/Toronto' }]; assert.deepEqual(tidyNames(l, 'london', 'zh').map((x) => x.name), ['伦敦', '倫敦']); assert.equal(tidyNames([l[1]], '伦敦', 'zh')[0].name, '倫敦');
});

async function setup() {
  const L = tmp(); const temp = path.join(L, 'Temp'); put(path.join(temp, 'old.tmp'), 'a'.repeat(1000)); put(path.join(temp, 'sub', 'b.log'), 'b'.repeat(500));
  const outside = tmp(); put(path.join(outside, 'precious.txt'), 'keep'); fs.symlinkSync(outside, path.join(temp, 'link'), 'junction');
  const U = path.join(L, 'Google', 'Chrome', 'User Data'); put(path.join(U, 'Default', 'Cache', 'Cache_Data', 'f_1'), 'c'.repeat(300)); for (const n of ['Cookies', 'History', 'Login Data']) put(path.join(U, 'Default', n), 'secret');
  return { L, temp, outside, U, list: await targets({ localAppData: L, temp }), journalFile: path.join(L, 'j', 'clean.jsonl') };
}
test('cleanup: 只删勾选的；联接点不跟；Cookie、历史、密码不碰；释放量等于核对过的', async () => {
  const x = await setup(); const s = await scan(x.list, { now: FUTURE });
  const want = [path.join(x.temp, 'old.tmp'), path.join(x.temp, 'sub', 'b.log')].reduce((n, f) => n + onDisk(fs.lstatSync(f)), 0); assert.equal(s.targets.find((t) => t.id === 'temp').bytes, want);
  const r = await clean(s, ['temp'], { journalFile: x.journalFile });
  assert.equal(r.deleted, 2); assert.equal(r.freed, want); assert.equal(r.mismatches, 0);
  assert.ok(fs.existsSync(path.join(x.outside, 'precious.txt'))); assert.ok(fs.existsSync(path.join(x.U, 'Default', 'Cache', 'Cache_Data', 'f_1')), '没勾的不删');
  const r2 = await clean(s, ['chrome'], { journalFile: x.journalFile }); assert.equal(r2.deleted, 1);
  for (const n of ['Cookies', 'History', 'Login Data']) assert.ok(fs.existsSync(path.join(x.U, 'Default', n)));
  const j = fs.readFileSync(x.journalFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l)); assert.equal(j[0].kind, 'intent'); assert.equal(j[0].files, 2);
  const raw = fs.readFileSync(x.journalFile, 'utf8'); for (const n of ['old.tmp', 'b.log', 'f_1', 'Temp', x.L]) assert.ok(!raw.includes(n), `记录里不能有 ${n}`);
});
test('cleanup: 释放量按实际占用算：稀疏文件占多少算多少，还有别的硬链接的不算；磁盘前后也量', async () => {
  const x = await setup(); const sp = path.join(x.temp, 'sparse.bin'); fs.closeSync(fs.openSync(sp, 'w')); fs.truncateSync(sp, 50e6); const h = put(path.join(x.temp, 'hard.bin'), 'h'.repeat(9000)); fs.linkSync(h, path.join(x.outside, 'other-name.bin'));
  assert.equal(onDisk({ size: 50e6, blocks: 0, nlink: 1 }), 0); assert.equal(onDisk({ size: 9000, blocks: 24, nlink: 2 }), 0); assert.equal(onDisk({ size: 9000, blocks: 24, nlink: 1 }), 12288); assert.equal(onDisk({ size: 7 }), 7);
  const s = await scan(x.list, { now: FUTURE }); const temp = s.targets.find((t) => t.id === 'temp'); assert.equal(temp.files.length, 4); assert.equal(temp.files.find((f) => f.p === h).bytes, 0); assert.ok(temp.bytes < 5e6 || process.platform === 'win32'); // Windows 上 truncate 出来的文件不是稀疏的
  let k = 0; const r = await clean(s, ['temp'], { journalFile: x.journalFile, statfs: async () => ({ bavail: k++ ? 150 : 100, bsize: 10 }) }); assert.equal(r.deleted, 4); assert.deepEqual(r.disk.map((d) => [d.before, d.after]), [[1000, 1500]]); assert.ok(fs.existsSync(path.join(x.outside, 'other-name.bin')));
});
test('cleanup: 多出来的软件只列缓存目录；聊天数据、登录、设置不在任何一项里', async () => {
  const L = tmp(), R = path.join(L, 'Roaming'); const cache = [], keep = [];
  const c = (...p) => cache.push(put(path.join(...p), 'c')), k = (...p) => keep.push(put(path.join(...p), 'k'));
  c(L, 'D3DSCache', 'a', 'x.bin'); c(L, 'AMD', 'DxCache', 'x'); k(L, 'AMD', 'CN', 'gmdb.blb'); c(L, 'Mozilla/Firefox/Profiles/p.default/cache2/entries/A'); k(L, 'Mozilla/Firefox/Profiles/p.default/thumbnails/a.png'); k(R, 'Mozilla/Firefox/Profiles/p.default/logins.json');
  const B = path.join(L, 'BraveSoftware/Brave-Browser/User Data'); c(B, 'Profile 1/Code Cache/js/x'); c(B, 'ShaderCache/data_1'); k(B, 'Profile 1/Cookies'); k(B, 'Profile 1/Service Worker/x'); k(B, 'Local State');
  const X = path.join(R, 'Tencent/xwechat'); c(X, 'log/a.xlog'); c(X, 'crashinfo/records/r'); c(X, 'radium/web/profiles/multitab_1/Cache/Cache_Data/f_1'); k(X, 'radium/web/profiles/multitab_1/Local Storage/l'); k(X, 'login/me/key'); k(X, 'config/c.ini'); k(L, 'Documents/xwechat_files/wxid/msg/m.db');
  c(R, 'Code/CachedExtensionVSIXs/e'); c(R, 'Code/logs/x/l.log'); k(R, 'Code/User/settings.json'); k(R, 'Code/Backups/b'); k(R, 'Code/User/History/h'); c(R, 'discord/Cache/Cache_Data/f'); k(R, 'discord/Local Storage/leveldb/t'); c(L, 'npm-cache/_cacache/i'); c(L, 'pip/cache/w'); k(L, 'npm-cache/_npx/n');
  const list = await targets({ localAppData: L, appData: R }); assert.deepEqual(list.map((t) => t.id).sort(), ['brave', 'discord', 'firefox', 'packages', 'shader', 'vscode', 'wechat']); assert.equal(list.find((t) => t.id === 'packages').on, false); assert.ok(list.every((t) => t.group));
  const s = await scan(list, { now: FUTURE, running: new Set(['weixin.exe']) }); assert.equal(s.targets.find((t) => t.id === 'wechat').blocked, 'APP_RUNNING'); assert.deepEqual(s.targets.flatMap((t) => t.files.map((f) => f.p)).sort(), cache.map((f) => fs.realpathSync(f)).sort());
  await clean(s, s.targets.map((t) => t.id), { journalFile: path.join(L, 'j', 'c.jsonl') }); assert.ok(cache.every((f) => !fs.existsSync(f))); assert.ok(keep.every((f) => fs.existsSync(f)));
});
test('cleanup: 旧版记录里的路径去掉，数目留着；别的记录不动', async () => {
  const d = tmp(); const f = put(path.join(d, 'clean-2026-12-18.jsonl'), ['{"t":"T","kind":"intent","target":"temp","files":[["C:\\\\U\\\\秘密.tmp",5],["C:\\\\U\\\\b",7]]}', '{"t":"T","kind":"not-deleted","p":"C:\\\\U\\\\b","code":"IN_USE"}', '{"t":"T","kind":"report","deleted":1}', '{"kind":"intent","files":[["C:\\\\U\\\\断'].join('\n'));
  const other = put(path.join(d, 'trash-2026-12-18.jsonl'), '{"files":[["x",1]]}\n'); assert.equal(await scrubLogs(d), 1); const raw = fs.readFileSync(f, 'utf8'); assert.ok(!/秘密|C:|断/.test(raw)); const j = raw.trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual([j[0].files, j[0].bytes, j[1].code, j[2].deleted, j[3].kind], [2, 12, 'IN_USE', 1, 'unreadable']); assert.equal(fs.readFileSync(other, 'utf8'), '{"files":[["x",1]]}\n'); assert.equal(await scrubLogs(d), 0); assert.equal(await scrubLogs(path.join(d, 'none')), 0);
});
test('space: 大小逐层加上去；硬链接只算一次；链接不跟；读不了的数出来；移走的减掉', () => {
  const P = path.posix; const D = (name, o = {}) => ({ name, dir: true, bytes: 0, ...o }), F = (name, bytes, id, o = {}) => ({ name, bytes, id, dir: false, mtimeMs: 1, ...o });
  const fake = { '/': [D('a'), D('b'), D('locked'), D('link', { skip: true }), F('r.bin', 5, 1)], '/a': [D('deep'), F('x', 100, 2)], '/a/deep': [F('big', 900, 3), F('same-as-x', 100, 2)], '/b': [F('y', 50, 4), F('far', 7, 9e6)], '/link': [F('no', 1e9, 99)] }; const read = (d) => fake[d] || null;
  const t = new Tree('/', { P, top: 3 }); while (!t.step(read, 0)); assert.equal(t.total, 1062); assert.equal(t.bytes[0], 1062); assert.equal(t.files[0], 5); assert.equal(t.unread, 1); assert.deepEqual(t.top.map((x) => x.path), ['/a/deep/big', '/a/x', '/b/y']);
  const l = t.list('/', read); assert.deepEqual(l.items.map((x) => [x.name, x.bytes, !!x.unread]).filter((x) => x[0] !== 'a'), [['b', 57, false], ['r.bin', 5, false], ['locked', 0, true]]); assert.equal(l.parent, null); assert.equal(t.list('/a/deep', read).parent, '/a'); assert.equal(t.list('/zzz', read), null); const one = t.list('/', read, 1); assert.equal(one.more, 3); assert.equal(one.moreBytes, 62);
  assert.deepEqual(t.list('/a/deep', read).items.map((x) => [x.name, x.shared]), [['big', false], ['same-as-x', true]]); assert.equal(t.largest(3)[1].shared, true); assert.equal('id' in t.largest(1)[0], false); const a = t.bytes[t.find('/a')]; t.forget('/a/deep/big', 900); assert.equal(t.bytes[t.find('/a')], a - 900); assert.equal(t.bytes[0], 162); assert.ok(!t.top.some((x) => x.path === '/a/deep/big')); t.forget('/b'); assert.equal(t.bytes[0], 105); assert.equal(t.find('/b'), -1);
});
test('space: 系统、程序、软件数据、别人的、整个文档夹都不许移走；自己的文件可以', () => {
  const env = { home: 'C:\\Users\\me', users: 'C:\\Users', system: ['C:\\Windows', 'C:\\Program Files', 'E:\\Tools\\Win'], known: ['C:\\Users\\me\\Desktop', 'D:\\Docs'], own: ['D:\\Data\\Deskforgeon', 'D:\\App'] };
  const is = (p, r) => assert.equal(protectedBy(p, env), r, p);
  for (const p of ['C:\\', 'D:\\', 'C:\\Windows\\Temp\\x', 'c:\\WINDOWS', 'C:\\hiberfil.sys', 'C:\\pagefile.sys', 'D:\\$RECYCLE.BIN\\x', 'D:\\System Volume Information', 'D:\\Program Files\\Game', 'C:\\ProgramData\\x', 'D:\\WindowsApps\\x', 'E:\\Tools\\Win\\a', 'C:\\Users\\me\\NTUSER.DAT', 'C:\\Users\\me\\Downloads\\..\\..\\..\\Windows\\x']) is(p, 'SYSTEM');
  is('C:\\Users\\me\\AppData\\Local\\x', 'APPDATA'); is('C:\\Users\\me\\AppData', 'APPDATA'); is('C:\\Users\\you\\a.zip', 'OTHER'); is('C:\\Users\\Public\\a', 'OTHER'); is('C:\\Users', 'FOLDER'); is('C:\\Users\\me', 'FOLDER'); is('C:\\Users\\me\\Desktop', 'FOLDER'); is('D:\\Docs', 'FOLDER'); is('E:\\Tools', 'FOLDER'); is('D:\\App\\x.dll', 'OWN'); is('D:\\Data', 'OWN');
  for (const p of ['C:\\Users\\me\\Downloads\\a.iso', 'C:\\Users\\me\\Desktop\\a', 'D:\\Docs\\a', 'C:\\vcpkg', 'D:\\movies\\a.mkv', 'D:\\Data\\x', 'C:\\Users\\me\\AppDataBackup']) is(p, null);
});
test('space: 下载里的旧安装包：只看这一层、只列类型对且够旧的', async () => {
  const d = tmp(); put(path.join(d, 'setup.EXE'), 'x'.repeat(9000)); put(path.join(d, 'a.zip')); put(path.join(d, '照片.jpg')); put(path.join(d, 'sub', 'b.msi'));
  assert.deepEqual(await oldInstallers(d), []); assert.deepEqual((await oldInstallers(d, { now: FUTURE + 86400000 })).map((x) => x.name), ['setup.EXE', 'a.zip']); await assert.rejects(oldInstallers(path.join(d, 'none')));
});
test('cleanup: 新文件不列；扫描后变过的、中途换成联接点的不删', async () => {
  const x = await setup(); const fresh = await scan(x.list); assert.equal(fresh.targets.find((t) => t.id === 'temp').files.length, 0); assert.equal(fresh.targets.find((t) => t.id === 'temp').recent, 2);
  const s = await scan(x.list, { now: FUTURE }); fs.appendFileSync(path.join(x.temp, 'old.tmp'), 'more');
  // 扫描之后 sub 被换成指向外面的联接点，里面有个同名、同大小、同时间的文件
  const b = path.join(x.temp, 'sub', 'b.log'); const st = fs.statSync(b); const evil = put(path.join(x.outside, 'b.log'), 'b'.repeat(500));
  const f = s.targets.find((t) => t.id === 'temp').files.find((q) => q.p.endsWith('b.log')); fs.utimesSync(evil, st.atime, st.mtime); f.mtimeMs = fs.lstatSync(evil).mtimeMs;
  fs.rmSync(path.join(x.temp, 'sub'), { recursive: true }); fs.symlinkSync(x.outside, path.join(x.temp, 'sub'), 'junction');
  const r = await clean(s, ['temp'], { journalFile: x.journalFile });
  assert.equal(r.deleted, 0); assert.deepEqual(r.notDeleted, { CHANGED: 1, OUTSIDE: 1 }); assert.ok(fs.existsSync(evil));
});
test('cleanup: 删除动作什么都没做时，核对抓得住', async () => {
  const x = await setup(); const s = await scan(x.list, { now: FUTURE }); const r = await clean(s, ['temp'], { journalFile: x.journalFile, unlink: async () => {} });
  assert.equal(r.deleted, 0); assert.equal(r.freed, 0); assert.equal(r.mismatches, 2);
});
test('cleanup: 浏览器在运行就整类不删；没扫过的类别拒绝', async () => {
  const x = await setup(); const running = new Set(['chrome.exe']); const s = await scan(x.list, { now: FUTURE, running }); assert.equal(s.targets.find((t) => t.id === 'chrome').blocked, 'APP_RUNNING');
  const r = await clean(s, ['chrome'], { journalFile: x.journalFile, running }); assert.equal(r.deleted, 0); assert.equal(r.skippedTargets[0].code, 'APP_RUNNING');
  await assert.rejects(clean(s, ['documents'], { journalFile: x.journalFile }), /UNKNOWN_TARGET/);
});

const ok = (b) => async () => ({ ok: true, json: async () => b });
const GOOD = { current: { temperature_2m: -3.2, weather_code: 71, relative_humidity_2m: 40, wind_speed_10m: 9 }, daily: { time: ['2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'], weather_code: [71, 0, 3, 95], temperature_2m_max: [0, 1, 2, 3], temperature_2m_min: [-5, -4, -3, -2] } };
test('weather: 解析；失败保留旧数据并带错误；缺数不当成 0', async () => {
  const d = await forecast(ok(GOOD), { lat: 1, lon: 2 }); assert.equal(d.temp, -3.2); assert.equal(d.kind, 'snow'); assert.equal(d.days[3].kind, 'storm');
  const bad = await refresh(async () => { throw new Error('offline'); }, {}, d); assert.equal(bad.error, 'offline'); assert.equal(bad.data, d);
  assert.deepEqual(await refresh(async () => ({ ok: false, status: 503 }), {}, null), { data: null, error: 'HTTP 503' });
  assert.equal((await refresh(ok({ current: {}, daily: {} }), {}, null)).error, 'BAD_DATA'); assert.deepEqual(await searchCity(ok({}), 'zzz', 'zh'), []);
});
test('i18n: 每份语言文件都合格；我们维护的中英文齐全；缺词显示英文；系统语言选得对', async () => {
  const all = await checkAll(); assert.deepEqual(Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v.errors])), { en: [], 'zh-CN': [] });
  assert.deepEqual(LANGS.map((l) => l.id).sort(), ['en', 'zh-CN']);
  const en = { strings: { a: 'Hi {n}', b: 'Bye' }, cities: { x: 'X' } };
  assert.deepEqual(checkLocale('de', { _meta: { name: 'Deutsch', english: 'German' }, strings: { a: 'Hallo {n}' }, cities: {} }, en).errors, []);
  assert.equal(checkLocale('de', { _meta: { name: 'Deutsch', english: 'German' }, strings: { a: 'Hallo' } }, en).errors.length, 1, '占位符丢了');
  assert.equal(checkLocale('de', { _meta: { name: 'Deutsch', english: 'German' }, strings: { zzz: 'z' } }, en).errors.length, 1, '多出来的键');
  assert.equal(checkLocale('german', { _meta: { name: 'Deutsch', english: 'German' } }, en).errors.length, 1, '文件名不是语言代码');
  assert.equal(checkLocale('de', { _meta: { name: 'Deutsch', english: 'German' }, strings: { a: 'Hallo {n}' } }, en).coverage, 33);
  assert.equal(pickLang('zh-CN'), 'zh-CN'); assert.equal(pickLang('zh'), 'zh-CN'); assert.equal(pickLang('zh-TW'), 'zh-CN'); assert.equal(pickLang('en-US'), 'en'); assert.equal(pickLang('de-DE'), 'en'); assert.equal(pickLang(undefined), 'en');
  assert.equal(tr('zh-CN')('weather'), '天气'); assert.equal(tr('de')('weather'), 'Weather'); assert.equal(tr('zh-CN')('stale', { t: '9:00' }), '更新失败，这是 9:00 的数据');
  assert.equal(cityName('london', 'zh-CN'), '伦敦'); assert.equal(cityName('london', 'fr'), 'London');
});
test('weather: 数据先查再用；同一城市同时只发一个请求', async () => {
  const good = { current: { temperature_2m: 1, weather_code: 3, relative_humidity_2m: 50, wind_speed_10m: 4 }, daily: { time: ['2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21'], weather_code: [3, null, 61, 0], temperature_2m_max: [5, 6, 7, 8], temperature_2m_min: [0, 1, 2, 3] } };
  assert.equal(checkForecast(good), good);
  const broken = (f) => { const d = structuredClone(good); f(d); assert.throws(() => checkForecast(d), /BAD_DATA/); };
  broken((d) => delete d.current.relative_humidity_2m); broken((d) => { d.current.wind_speed_10m = '4'; }); broken((d) => { d.current.weather_code = null; });
  broken((d) => d.daily.temperature_2m_max.pop()); broken((d) => { d.daily.temperature_2m_min[2] = null; }); broken((d) => { d.daily.time[0] = 'tomorrow'; }); broken((d) => { d.daily.weather_code = [3]; });
  const prev = { temp: 9 }; const r = await refresh(ok({ ...good, current: { ...good.current, temperature_2m: NaN } }), {}, prev); assert.equal(r.data, prev); assert.equal(r.error, 'BAD_DATA');
  const once = singleFlight(); let calls = 0, open; const slow = () => { calls++; return new Promise((y) => { open = y; }); };
  const a = once('c1', slow), b = once('c1', slow), c = once('c2', async () => 'other'); await Promise.resolve(); open('done');
  assert.deepEqual(await Promise.all([a, b, c]), ['done', 'done', 'other']); assert.equal(calls, 1);
  assert.equal(await once('c1', async () => 'again'), 'again', '上一次结束后可以再发');
  const failed = once('c3', async () => { throw new Error('x'); }); await assert.rejects(failed); assert.equal(await once('c3', async () => 'ok'), 'ok', '失败了也不卡住');
});
test('migrate: 语言代码 zh 改成 zh-CN，别的不动', () => {
  const s = { version: 4, lang: 'zh', boxes: [], notes: [] }; assert.equal(migrate(s), true); assert.equal(s.lang, 'zh-CN'); assert.equal(s.version, 16);
  const e = { version: 4, lang: 'en', boxes: [], notes: [] }; migrate(e); assert.equal(e.lang, 'en');
});
test('selftest: 没有造出来的目录和沙盒键就不许跑', () => {
  const ok = ['electron.exe', '.', '--selftest', '--data', 'a', '--desktop', 'b', '--clean-root', 'c', '--out', 'd', '--reg-root', 'Software\\Deskforgeon\\SelfTest\\x1-dev'];
  assert.equal(selftestAllowed(ok), true); assert.equal(selftestAllowed(['electron.exe', '.', '--selftest']), false);
  for (const n of ['--data', '--desktop', '--clean-root', '--out', '--reg-root']) { const a = [...ok]; a.splice(a.indexOf(n), 2); assert.equal(selftestAllowed(a), false, n); }
  for (const k of ['Software\\Microsoft', 'Software\\Deskforgeon\\SelfTest', 'Software\\Deskforgeon\\SelfTest\\..\\x', 'Software\\Deskforgeon\\SelfTest\\a\\b', 'Software\\Deskforgeon\\SelfTest\\..']) { const a = [...ok]; a[a.length - 1] = k; assert.equal(selftestAllowed(a), false, k); }
  const a = [...ok]; a[a.indexOf('--data') + 1] = '--desktop'; assert.equal(selftestAllowed(a), false, '值缺了被下一个开关顶上');
});

test('order: 拖动排序挪到指定位置；越界收到两头；找不到、没动、乱给的位置不改', () => {
  const ids = (l) => l.map((x) => x.id).join('');
  const l = [...'abcd'].map((id) => ({ id }));
  assert.equal(moveTo(l, 'd', 0), true); assert.equal(ids(l), 'dabc');
  assert.equal(moveTo(l, 'd', 2), true); assert.equal(ids(l), 'abdc');
  assert.equal(moveTo(l, 'a', 99), true); assert.equal(ids(l), 'bdca');
  assert.equal(moveTo(l, 'a', -5), true); assert.equal(ids(l), 'abdc');
  assert.equal(moveTo(l, 'a', 0), false); assert.equal(moveTo(l, 'x', 1), false); assert.equal(moveTo(l, 'b', 1.5), false); assert.equal(moveTo(l, 'b', '2'), false); assert.equal(ids(l), 'abdc');
});

// 界面模块只在 Windows 自检里加载；语法错在这里先查出来（一行里的 // 注释会把后半行吃掉）
test('every source module parses', async () => {
  const { execFileSync } = await import('node:child_process'); const dir = new URL('../src/', import.meta.url);
  const files = fs.readdirSync(dir, { recursive: true }).filter((f) => /\.(mjs|cjs)$/.test(f));
  assert.ok(files.length > 10);
  const { fileURLToPath } = await import('node:url'); for (const f of files) execFileSync(process.execPath, ['--check', path.join(fileURLToPath(dir), f)], { stdio: 'pipe' }); // Windows 上 URL 的 pathname 是 /D:/…，不能直接当路径
});
// 语法检查查不出：句中的 // 把后半行变成注释后，剩下的往往照样合法（2026-12-19 日子卡片因此整个起不来，W* 一片失败）。注释里出现代码就算被吃掉了
test('no code swallowed by a // comment in the middle of a line', () => {
  const dir = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'src'); const CODE = /(\bconst |\blet |\breturn\b|\bawait |=>|\);|\}\)|\bif \(|\bfunction\b)/; const bad = [];
  for (const f of fs.readdirSync(dir, { recursive: true }).filter((x) => /\.(mjs|cjs)$/.test(x))) fs.readFileSync(path.join(dir, f), 'utf8').split('\n').forEach((l, i) => {
    if (/^\s*\/\//.test(l)) return; const m = l.match(/(?<![:'"`\\/])\/\/ (.*)$/); if (m && CODE.test(m[1])) bad.push(`${f}:${i + 1}: ${m[1].slice(0, 80)}`); });
  assert.deepEqual(bad, []);
});

test('trashItems: asks first, re-checks, verifies, logs counts only', async () => {
  const { trashItems } = await import('../src/core/trash.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dfg-trash-')); const own = path.join(root, 'desk'), pub = path.join(root, 'public'), bin = path.join(root, 'bin'); for (const d of [own, pub, bin]) fs.mkdirSync(d);
  const put = (d, n) => { const f = path.join(d, n); fs.writeFileSync(f, n); return { file: f, name: n }; };
  const trash = async (f) => fs.renameSync(f, path.join(bin, path.basename(f)));
  const a = put(own, '报告a.txt'), b = put(own, '报告b.txt'), c = put(own, '改过.txt'), gone = put(own, '没了.txt'), p = put(pub, '公用.lnk'); fs.mkdirSync(path.join(own, '目录')); fs.writeFileSync(path.join(own, '目录', 'x'), 'x');
  const dir = { file: path.join(own, '目录'), name: '目录' }; const journalFile = path.join(root, 'rec', 'trash.jsonl');
  // 取消：什么都不动，不记录
  assert.deepEqual(await trashItems([a], { own, confirm: async () => false, trash, journalFile }), { cancelled: true }); assert.ok(fs.existsSync(a.file)); assert.ok(!fs.existsSync(journalFile));
  let asked; const r = await trashItems([a, b, c, dir, gone, p, { file: '::{645FF040}', name: '回收站', shell: true }], { own, trash, journalFile,
    confirm: async (names) => { asked = names; fs.appendFileSync(c.file, 'more'); fs.unlinkSync(gone.file); return true; } });
  assert.deepEqual(asked, ['报告a.txt', '报告b.txt', '改过.txt', '目录', '没了.txt']); // 公用桌面上的、系统图标不列
  assert.deepEqual(r, { asked: 5, deleted: 3, skipped: { NOT_OWN: 1, SHELL: 1, CHANGED: 1, GONE: 1 } });
  assert.ok(!fs.existsSync(a.file) && !fs.existsSync(b.file) && !fs.existsSync(dir.file) && fs.existsSync(path.join(bin, '目录', 'x')));
  assert.ok(fs.existsSync(c.file) && fs.existsSync(p.file));
  // 回收站不收、移了原处还在：都算没删
  const d = put(own, 'd.txt'), e = put(own, 'e.txt');
  const r2 = await trashItems([d, e], { own, journalFile, confirm: async () => true, trash: async (f) => { if (f === d.file) throw new Error('nope'); } });
  assert.deepEqual(r2, { asked: 2, deleted: 0, skipped: { FAILED: 1, NOT_GONE: 1 } });
  const log = fs.readFileSync(journalFile, 'utf8'); assert.equal(log.trim().split('\n').length, 2);
  for (const n of ['报告', '目录', '公用', '.txt', root]) assert.ok(!log.includes(n), n);
});

test('sysinfo: GPU load like Task Manager, adapter and network choice, formatting', async () => {
  const { gpuLoad, byLuid, pickGpu, pickNet, rate, gb, ring, sparkline, luidKey } = await import('../src/core/sysinfo.mjs');
  const L = 'luid_0x00000000_0x0001268D_phys_0';
  // 同一引擎各进程相加，再取最忙的引擎；不认得的实例名不算；最多 100
  const load = gpuLoad([{ name: `pid_1_${L}_eng_0_engtype_3D`, value: 20 }, { name: `pid_2_${L}_eng_0_engtype_3D`, value: 15 }, { name: `pid_1_${L}_eng_3_engtype_VideoDecode`, value: 30 }, { name: 'junk', value: 99 },
    { name: 'pid_3_luid_0x00000000_0x00009999_phys_0_eng_0_engtype_3D', value: 70 }, { name: 'pid_4_luid_0x00000000_0x00009999_phys_0_eng_0_engtype_3D', value: 70 }]);
  assert.deepEqual(load, { '0x00000000_0x0001268d': 35, '0x00000000_0x00009999': 100 });
  assert.deepEqual(byLuid([{ name: L, value: 5 }, { name: 'x', value: 1 }]), { '0x00000000_0x0001268d': 5 }); assert.equal(luidKey(0, 0x1268d), '0x00000000_0x0001268d');
  const gs = [{ luid: 'a', dedicated: 512 }, { luid: 'b', dedicated: 4096 }]; assert.equal(pickGpu(gs, null).luid, 'b'); assert.equal(pickGpu(gs, 'a').luid, 'a'); assert.equal(pickGpu(gs, 'gone').luid, 'b'); assert.equal(pickGpu([], null), null);
  const tot = { 'Wi-Fi': 900, 'vEthernet (WSL)': 1000, 'isatap.{x}': 5000, Ethernet: 10 }; assert.equal(pickNet(tot, null), 'vEthernet (WSL)'); assert.equal(pickNet(tot, 'Ethernet'), 'Ethernet'); assert.equal(pickNet(tot, 'isatap.{x}'), 'vEthernet (WSL)'); assert.equal(pickNet({}, null), null);
  assert.deepEqual([rate(955), rate(1536), rate(18 * 1024), rate(3.2 * 1024 * 1024), rate(null), rate(-1)], ['955 B/s', '1.5 KB/s', '18 KB/s', '3.2 MB/s', '—', '—']); assert.deepEqual([gb(2 ** 30 * 15.12), gb(undefined)], ['15.1', '—']);
  const r = []; for (let i = 0; i < 65; i++) ring(r, i); assert.equal(r.length, 60); assert.equal(r[0], 5);
  assert.equal(sparkline([0, 0], 10, 10), '0.0,9.0 10.0,9.0'); assert.equal(sparkline([0, 50], 10, 10, 100), '0.0,9.0 10.0,5.0'); assert.equal(sparkline([], 10, 10), '');
});

test('update: signed manifest, highest verified source, verified download, cache pruning', async () => {
  const U = await import('../src/core/update.mjs'); const crypto = await import('node:crypto');
  const pair = () => { const k = crypto.generateKeyPairSync('ed25519'); return { priv: k.privateKey, pub: k.publicKey.export({ type: 'spki', format: 'der' }).toString('base64') }; };
  const a = pair(), b = pair(); const keys = { k1: a.pub };
  const bin = crypto.randomBytes(5000); const man = (v, extra = {}) => ({ app: 'deskforgeon', version: v, file: `Deskforgeon-Setup-${v}.exe`, size: bin.length, sha512: crypto.createHash('sha512').update(bin).digest('base64'), staging: 100, notes: { en: 'x' }, ...extra });
  const good = U.signManifest(man('0.9.0'), a.priv, 'k1'); assert.equal(U.verifyManifest(good, keys).version, '0.9.0');
  const env = JSON.parse(good); const forged = JSON.stringify({ ...env, payload: Buffer.from(JSON.stringify(man('9.9.9'))).toString('base64') });
  const bad = (text, code) => assert.throws(() => U.verifyManifest(text, keys), new RegExp(code));
  bad(forged, 'BAD_SIGNATURE'); bad(U.signManifest(man('0.9.0'), b.priv, 'k1'), 'BAD_SIGNATURE'); bad(U.signManifest(man('0.9.0'), a.priv, 'k2'), 'UNKNOWN_KEY'); bad('{', 'BAD_JSON'); bad('{"v":2}', 'BAD_FORMAT');
  bad(U.signManifest(man('0.9.0', { file: '../evil.exe' }), a.priv, 'k1'), 'BAD_FIELDS'); bad(U.signManifest(man('0.9.0', { file: 'Deskforgeon-Setup-0.8.0.exe' }), a.priv, 'k1'), 'BAD_FIELDS'); bad(U.signManifest(man('0.9.0', { app: 'other' }), a.priv, 'k1'), 'BAD_FIELDS'); bad(U.signManifest(man('0.9'), a.priv, 'k1'), 'BAD_FIELDS');
  assert.ok(U.newer('0.10.0', '0.9.9') && U.newer('1.0.0', '0.99.99') && !U.newer('0.4.0', '0.4.0') && !U.newer('0.3.9', '0.4.0'));
  // 本地构建带 -dev.<提交数>：正式版比同号的开发版新，开发版比上一个正式版新；开发版之间按提交数（数字按大小，不按字典序）
  assert.ok(U.newer('0.7.0', '0.7.0-dev.312') && !U.newer('0.7.0-dev.312', '0.7.0') && U.newer('0.7.0-dev.312', '0.6.0') && !U.newer('0.6.0', '0.7.0-dev.312'));
  assert.ok(U.newer('0.7.0-dev.10', '0.7.0-dev.9') && !U.newer('0.7.0-dev.9', '0.7.0-dev.10') && U.newer('0.7.0-dev.1', '0.7.0-dev') && !U.newer('0.7.0-dev.5+abc', '0.7.0-dev.5'));
  assert.ok(U.newer('1.0.0-rc.1', '1.0.0-beta.2') && U.newer('1.0.0-alpha.beta', '1.0.0-alpha.1') && !U.newer('garbage', '0.1.0') && !U.newer('0.8.0', 'garbage'));
  assert.ok(U.inRollout(9, 10) && !U.inRollout(10, 10) && U.inRollout(99, 100) && !U.inRollout(0, 0));
  // 来源：一个连不上、一个旧、一个新 → 取新的；失败的原因留着
  const texts = { dead: null, old: U.signManifest(man('0.5.0'), a.priv, 'k1'), fresh: U.signManifest(man('0.9.0'), a.priv, 'k1'), fake: forged };
  const src = (name) => ({ name, manifest: name, file: (v, f) => `${name}/${v}/${f}` }); const fetchText = async (u) => { if (!texts[u]) throw new Error('HTTP 404'); return texts[u]; };
  const r = await U.checkSources([src('dead'), src('old'), src('fake'), src('fresh')], { fetchText, keys }); assert.equal(r.manifest.version, '0.9.0'); assert.deepEqual(r.from.map((s) => s.name), ['fresh']); assert.deepEqual(r.errors, { dead: 'HTTP 404', fake: 'BAD_SIGNATURE' });
  await assert.rejects(U.checkSources([src('dead'), src('fake')], { fetchText, keys }), (e) => e.message === 'NO_SOURCE' && e.errors.fake === 'BAD_SIGNATURE');
  // 下载：第一个来源给的是改过的文件 → 换下一个；文件对上了才留下
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dfg-upd-')); const m = U.verifyManifest(texts.fresh, keys); const tampered = Buffer.from(bin); tampered[10] ^= 1;
  const bodies = { 'evil/0.9.0/Deskforgeon-Setup-0.9.0.exe': tampered, 'big/0.9.0/Deskforgeon-Setup-0.9.0.exe': Buffer.concat([bin, bin]), 'ok/0.9.0/Deskforgeon-Setup-0.9.0.exe': bin };
  const openStream = async (u) => { if (!bodies[u]) throw new Error('HTTP 404'); return { body: (async function* () { for (let i = 0; i < bodies[u].length; i += 1000) yield bodies[u].subarray(i, i + 1000); })() }; };
  await assert.rejects(U.download(m, [src('evil'), src('big'), src('none')], { dir, openStream }), (e) => e.message === 'DOWNLOAD_FAILED' && e.errors.evil === 'HASH_MISMATCH' && e.errors.big === 'TOO_BIG' && e.errors.none === 'HTTP 404');
  assert.deepEqual(fs.readdirSync(dir), []); // 半截的删了
  const got = await U.download(m, [src('evil'), src('ok')], { dir, openStream }); assert.ok(fs.readFileSync(got).equals(bin)); assert.ok(await U.verifyFile(got, m));
  assert.equal(await U.download(m, [], { dir, openStream }), got); // 已经下好的不再下
  // 卡住、太慢也换来源；最后一个来源慢也让它下完；中止时停掉那个连接
  { const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'dfg-upd-')); const pace = { stallMs: 80, slowAfterMs: 150, minBps: bin.length * 4 }; const aborted = [];
    const slow = (u, signal, gap, hang) => (signal.addEventListener('abort', () => aborted.push(u.split('/')[0])), { body: (async function* () { for (let i = 0; i < bin.length; i += 1000) { if (hang && i > 0) await new Promise((ok) => signal.addEventListener('abort', ok)); else await new Promise((ok) => setTimeout(ok, gap)); if (signal.aborted) return; yield bin.subarray(i, i + 1000); } })() });
    const os2 = async (u, { signal }) => (u.startsWith('hang') ? slow(u, signal, 0, true) : u.startsWith('crawl') ? slow(u, signal, 60) : u.startsWith('quick') ? slow(u, signal, 0) : Promise.reject(new Error('HTTP 404')));
    const s2 = (name) => ({ name, manifest: name, file: (v, f) => `${name}/${v}/${f}` });
    await assert.rejects(U.download(m, [s2('hang'), s2('crawl'), s2('nope')], { dir: d2, openStream: os2, pace }), (e) => e.errors.hang === 'STALLED' && e.errors.crawl === 'TOO_SLOW' && e.errors.nope === 'HTTP 404');
    assert.deepEqual([...new Set(aborted)].sort(), ['crawl', 'hang']); assert.deepEqual(fs.readdirSync(d2), []);
    const ok2 = await U.download(m, [s2('hang'), s2('quick')], { dir: d2, openStream: os2, pace }); assert.ok(fs.readFileSync(ok2).equals(bin));
    fs.rmSync(ok2); const last = await U.download(m, [s2('crawl')], { dir: d2, openStream: os2, pace: { ...pace, stallMs: 5000 } }); assert.ok(fs.readFileSync(last).equals(bin)); } // 只剩它就慢慢下
  for (const n of ['Deskforgeon-Setup-0.4.0.exe', 'Deskforgeon-Setup-0.5.0.exe', 'Deskforgeon-Setup-0.6.0.exe.part', 'other.txt']) fs.writeFileSync(path.join(dir, n), 'x');
  await U.pruneOld(dir, '0.5.0'); assert.deepEqual(fs.readdirSync(dir).sort(), ['Deskforgeon-Setup-0.9.0.exe', 'other.txt']);
  const { KEYS } = await import('../src/core/update-keys.mjs'); const { SOURCES, sourcesFor } = await import('../src/core/update-sources.mjs');
  assert.deepEqual(sourcesFor('CN').map((x) => x.name), ['cnb', 'github']); assert.deepEqual(sourcesFor('IT').map((x) => x.name), ['github', 'cnb']); assert.deepEqual(sourcesFor('').map((x) => x.name), ['github', 'cnb']);
  assert.ok(Object.keys(KEYS).length >= 1); assert.ok(SOURCES.length >= 1 && SOURCES.every((s) => s.manifest.startsWith('https://') && s.file('1.2.3', 'Deskforgeon-Setup-1.2.3.exe').startsWith('https://')));
});

test('updater: auto downloads, ask-first waits, staged rollout, installs on quit but not at shutdown', async () => {
  const { updater } = await import('../src/main/updater.mjs'); const U = await import('../src/core/update.mjs'); const crypto = await import('node:crypto');
  const k = crypto.generateKeyPairSync('ed25519'); const keys = { k1: k.publicKey.export({ type: 'spki', format: 'der' }).toString('base64') }; const bin = crypto.randomBytes(3000);
  const text = (staging = 100) => U.signManifest({ app: 'deskforgeon', version: '0.9.0', file: 'Deskforgeon-Setup-0.9.0.exe', size: bin.length, sha512: crypto.createHash('sha512').update(bin).digest('base64'), staging }, k.privateKey, 'k1');
  const make = (mode, { staging = 100, bucket = 50, fail = false } = {}) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dfg-u-')); const s = { mode, bucket, last: null }; const spawned = [], seen = [];
    const u = updater({ current: '0.4.0', settings: () => s, save: () => {}, notify: (v) => seen.push(v.status), cacheDir: () => dir, keys: () => keys, quit: () => spawned.push('quit'),
      sources: () => [{ name: 'local', manifest: 'm', file: () => 'f' }], fetchText: async () => { if (fail) throw new Error('HTTP 503'); return text(staging); },
      openStream: async () => ({ body: (async function* () { yield bin; })() }), spawnInstaller: (f, a) => { spawned.push([path.basename(f), a]); return {}; } });
    return { u, s, spawned, seen, dir }; };
  const auto = make('auto'); await auto.u.check(); assert.equal(auto.u.view().status, 'ready'); assert.ok(auto.seen.includes('downloading')); assert.equal(auto.s.last.ok, true);
  assert.equal(auto.u.onQuit(), true); assert.deepEqual(auto.spawned, [['Deskforgeon-Setup-0.9.0.exe', U.INSTALL_ARGS]]); // 退出时装，不再调 quit（已经在退出）
  const down = make('auto'); await down.u.check(); down.u.sessionEnding(); assert.equal(down.u.onQuit(), false); assert.deepEqual(down.spawned, []); // 关机时不装
  const ask = make('notify'); await ask.u.check(); assert.equal(ask.u.view().status, 'available'); assert.equal(ask.u.onQuit(), false); await ask.u.download(); assert.equal(ask.u.view().status, 'ready');
  assert.equal(ask.u.install(), true); assert.deepEqual(ask.spawned.at(-1), 'quit');
  const off = make('off'); await off.u.check({ manual: true }); assert.equal(off.u.view().status, 'available'); // 关闭档：手动查还能查到，不自动下
  const held = make('auto', { staging: 10, bucket: 50 }); await held.u.check(); assert.equal(held.u.view().status, 'upToDate'); await held.u.check({ manual: true }); assert.equal(held.u.view().status, 'ready'); // 没轮到的手动查仍能拿到
  const bad = make('auto', { fail: true }); await bad.u.check(); assert.equal(bad.u.view().status, 'error'); assert.match(bad.u.view().error, /local: HTTP 503/); assert.equal(bad.s.last.ok, false); assert.match(bad.s.last.error, /HTTP 503/);
});

test('fx: ECB 的 CSV 解析；增量从最后一天的下一天取；空内容不算失败；坏数据、HTTP 错误不动旧数据；换算和区间对', async () => {
  const text = fs.readFileSync(new URL('./ecb-sample.csv', import.meta.url), 'utf8'); const h = FXM.parseCsv(text);
  assert.equal(h['2026-12-17'].CNY > 7 && h['2026-12-17'].USD > 1, true); assert.equal(FXM.latestDate(h), '2026-12-17');
  assert.throws(() => FXM.parseCsv('a,b\n1,2'), /BAD_DATA/); assert.throws(() => FXM.parseCsv(text.replace('1.0711', 'x')), /BAD_DATA/);
  const now = Date.parse('2026-12-18T12:00:00Z'); assert.equal(FXM.startFrom(h, now), '2026-12-18'); assert.equal(FXM.startFrom({}, now), '2025-12-13');
  const asked = []; const ok = (body, status = 200) => async (url) => { asked.push(url); return { ok: status === 200, status, text: async () => body }; };
  let r = await FXM.refresh(ok(''), h, { now }); assert.equal(r.error, null); assert.equal(r.added, 0); assert.deepEqual(r.hist, h); assert.match(asked[0], /startPeriod=2026-12-18&format=csvdata&detail=dataonly/);
  r = await FXM.refresh(ok('', 503), h, { now }); assert.equal(r.error, 'HTTP 503'); assert.equal(r.hist, h);
  r = await FXM.refresh(ok('KEY,FREQ\nx,y'), h, { now }); assert.equal(r.error, 'BAD_DATA'); assert.equal(r.hist, h);
  r = await FXM.refresh(ok('KEY,FREQ,CURRENCY,CURRENCY_DENOM,EXR_TYPE,EXR_SUFFIX,TIME_PERIOD,OBS_VALUE\nEXR.D.USD.EUR.SP00.A,D,USD,EUR,SP00,A,2026-12-18,1.08\nEXR.D.CNY.EUR.SP00.A,D,CNY,EUR,SP00,A,2026-12-18,7.776'), h, { now });
  assert.equal(r.added, 1); assert.equal(FXM.latestDate(r.hist), '2026-12-18'); assert.equal(Object.keys(FXM.merge(r.hist, {}, Date.parse('2028-02-01'))).length, 0); // 只留最近 400 天
  const [usd, eur, jpy] = FXM.view(r.hist, [{ id: 'a', base: 'USD', quote: 'CNY' }, { id: 'b', base: 'EUR', quote: 'CNY' }, { id: 'c', base: 'JPY', quote: 'CNY' }], '7');
  assert.equal(usd.value.toFixed(4), (7.776 / 1.08).toFixed(4)); assert.equal(usd.derived, true); assert.equal(eur.value, 7.776); assert.equal(eur.derived, false); assert.equal(jpy.date, '2026-12-17'); // 最新一天没有日元报价：用它自己最近的一天，界面上标出这一行的日期
  const prev = h['2026-12-17']; assert.equal(usd.change.toFixed(6), (((7.776 / 1.08) / (prev.CNY / prev.USD) - 1) * 100).toFixed(6));
  assert.equal(usd.points.every((p) => p.d > '2026-12-11'), true); assert.equal(usd.points.length, FXM.series(r.hist, 'USD', 'CNY', 7).length);
  assert.equal(FXM.series(r.hist, 'USD', 'CNY', 30).length > usd.points.length, true); assert.equal(usd.min <= usd.value && usd.value <= usd.max, true);
  assert.deepEqual(FXM.currencies(h), ['CNY', 'EUR', 'JPY', 'USD']); assert.equal(FXM.cross(prev, 'EUR', 'EUR'), 1);
  const pts = FXM.line([1, 3, 2], 100, 20).split(' ').map((x) => x.split(',').map(Number)); assert.deepEqual(pts.map((p) => p[0]), [0, 50, 100]); assert.equal(pts[0][1], 18); assert.equal(pts[1][1], 2); // 按高低缩放，不从 0 起
  assert.equal(FXM.digits(150), 2); assert.equal(FXM.digits(7.1), 4); assert.equal(FXM.digits(0.047), 6);
});

test('migrate: 文档盒的 Markdown 组并进文本，原来拖进去的转过去；加电子书、其他；用户建的分组不动', () => {
  const s = { version: 9, lang: 'zh-CN', boxes: [{ id: 'docs', category: 'docs', groups: [{ id: 'pdf', title: null }, { id: 'markdown', title: '笔记' }, { id: 'g1', title: '投标' }], active: 'markdown' }], notes: [], groupOf: { '/x.txt': 'markdown', '/y.pdf': 'g1' } };
  assert.equal(migrate(s), true); assert.deepEqual(s.boxes[0].groups.map((g) => g.id), ['pdf', 'g1', 'text', 'ebook', 'docother']); assert.equal(s.boxes[0].active, 'text'); assert.deepEqual(s.groupOf, { '/x.txt': 'text', '/y.pdf': 'g1' });
  assert.equal(categoryOf('论文.CAJ', false), 'docs'); assert.equal(categoryOf('书.epub', false), 'docs'); assert.equal(categoryOf('a.zip', false), 'other');
});

test('卸载：只删程序自己的数据目录（与 main.mjs 同名）；升级时不碰；不问、没带 /DELETEDATA 不删', () => {
  const root = path.join(import.meta.dirname, '..'); const nsh = fs.readFileSync(path.join(root, 'scripts', 'installer.nsh'), 'utf8'); const main = fs.readFileSync(path.join(root, 'src', 'main', 'main.mjs'), 'utf8');
  const name = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).build.productName;
  assert.ok(main.includes(`path.join(LOCAL, '${name} Data')`), 'main.mjs 的数据目录名 = productName + " Data"');
  const body = nsh.slice(nsh.indexOf('!macro customUnInstall')); const guarded = body.slice(body.indexOf('${ifNot} ${isUpdated}'), body.lastIndexOf('${endIf}'));
  assert.ok(guarded.includes('StrCpy $R8 "$LOCALAPPDATA\\${PRODUCT_NAME} Data"')); assert.equal((body.match(/RMDir \/r "\$R8"/g) || []).length, 1); assert.ok(guarded.includes('RMDir /r "$R8"'), '删数据在「不是升级」里面');
  assert.ok(/MB_DEFBUTTON2[^\n]*IDNO dfgKeep/.test(guarded), '对话框缺省是「否」'); assert.ok(guarded.includes('"/DELETEDATA"'));
});

import * as DT from '../src/core/dates.mjs';
test('日子：农历按香港天文台（ICU 在 2027、2030 年春节错一天）；闰月、小月三十按惯例', () => {
  assert.deepEqual(DT.toLunar('2027-02-06'), { y: 2027, m: 1, d: 1, leap: false }); assert.deepEqual(DT.toLunar('2030-02-03'), { y: 2030, m: 1, d: 1, leap: false });
  assert.deepEqual(DT.toLunar('2025-07-25'), { y: 2025, m: 6, d: 1, leap: true }); assert.deepEqual(DT.toLunar('2025-06-25'), { y: 2025, m: 6, d: 1, leap: false }); assert.deepEqual(DT.toLunar('2026-09-25'), { y: 2026, m: 8, d: 15, leap: false });
  assert.equal(DT.lunarDate(2027, 1, 1), '2027-02-06'); assert.equal(DT.lunarDate(2025, 6, 1, true), '2025-07-25'); assert.equal(DT.lunarDate(2026, 6, 1, true), DT.lunarDate(2026, 6, 1, false)); // 2026 没有闰六月 → 普通六月
  const L = (it, today) => DT.occurrence({ kind: 'yearly', cal: 'chinese', ...it }, today);
  assert.equal(L({ m: 1, d: 1 }, '2026-12-19').date, '2027-02-06'); assert.equal(L({ m: 8, d: 15 }, '2026-09-25').days, 0);
  assert.equal(L({ m: 6, d: 1, leap: true }, '2025-01-01').date, '2025-07-25'); const r = L({ m: 6, d: 1, leap: true }, '2026-01-01'); assert.deepEqual(DT.toLunar(r.date), { y: 2026, m: 6, d: 1, leap: false });
  const small = DT.lunarMonths().find((x) => x.len === 29 && x.y === 2027); const thirty = L({ m: small.m, d: 30, leap: small.leap }, DT.isoOf(small.start)); assert.equal(thirty.date, DT.isoOf(small.start + 28)); // 小月没有三十 → 廿九
  assert.equal(L({ m: 8, d: 15, y: 1990 }, '2026-01-01').n, 36); const rg = DT.lunarRange(); assert.ok(rg.from <= '1901-12-31' && rg.to >= '2100-01-01');
});
test('日子：公历每年、每月、倒计时、正计时；排序；年度进度', () => {
  const O = DT.occurrence; assert.equal(O({ kind: 'yearly', m: 2, d: 29 }, '2027-01-01').date, '2027-02-28'); assert.equal(O({ kind: 'yearly', m: 2, d: 29 }, '2028-01-01').date, '2028-02-29');
  assert.deepEqual(O({ kind: 'yearly', m: 12, d: 25, y: 2000 }, '2026-12-26'), { date: '2027-12-25', days: 364, n: 27 }); assert.equal(O({ kind: 'yearly', m: 12, d: 19 }, '2026-12-19').days, 0);
  assert.equal(O({ kind: 'monthly', d: 31 }, '2027-02-01').date, '2027-02-28'); assert.equal(O({ kind: 'monthly', d: 31 }, '2027-04-05').date, '2027-04-30'); assert.equal(O({ kind: 'monthly', d: 31 }, '2027-01-31').days, 0); assert.equal(O({ kind: 'monthly', d: 5 }, '2026-12-19').date, '2027-01-05');
  assert.deepEqual(O({ kind: 'since', date: '2026-12-10' }, '2026-12-19'), { date: '2026-12-10', days: -9, n: 10 }); assert.equal(O({ kind: 'once', date: '2026-12-01' }, '2026-12-19').days, -18);
  const v = DT.view([{ id: 'a', name: '过了', kind: 'once', date: '2026-12-01' }, { id: 'b', name: '在一起', kind: 'since', date: '2025-01-01' }, { id: 'c', name: '远', kind: 'once', date: '2027-06-01' }, { id: 'd', name: '近', kind: 'yearly', m: 12, d: 21, lead: 3 }, { id: 'e', name: '今天', kind: 'yearly', m: 12, d: 19 }], '2026-12-19');
  assert.deepEqual(v.map((r) => [r.id, r.state]), [['e', 'today'], ['d', 'soon'], ['c', 'normal'], ['b', 'since'], ['a', 'past']]);
  assert.deepEqual(DT.yearProgress('2026-12-19'), { year: 2026, pct: 96 }); assert.deepEqual(DT.yearProgress('2026-01-01'), { year: 2026, pct: 0 });
});
test('日子：通知当天一次、进入提前期一次（错过提前那天开机补）；发过的不重发；过去了、关了的、正计时不发', () => {
  const items = [{ id: 'a', name: 'A', kind: 'yearly', m: 12, d: 22, lead: 3 }, { id: 'b', name: 'B', kind: 'yearly', m: 12, d: 19, lead: 0 }, { id: 'c', name: 'C', kind: 'yearly', m: 12, d: 19, notify: false }, { id: 'd', name: 'D', kind: 'since', date: '2026-12-19' }, { id: 'e', name: 'E', kind: 'once', date: '2026-12-01' }, { id: 'f', name: 'F', kind: 'yearly', m: 12, d: 30, lead: 7 }];
  const d1 = DT.due(items, '2026-12-19'); assert.deepEqual(d1.map((x) => [x.id, x.type]), [['a', 'lead'], ['b', 'today']]); const sent = Object.fromEntries(d1.map((x) => [x.key, '2026-12-19']));
  assert.deepEqual(DT.due(items, '2026-12-19', sent), []); assert.deepEqual(DT.due(items, '2026-12-20', sent).map((x) => x.id), []); // 提前期里只发一次
  assert.deepEqual(DT.due(items, '2026-12-22', sent).map((x) => [x.id, x.type]), [['a', 'today']]); assert.deepEqual(DT.due(items, '2026-12-23', sent).map((x) => [x.id, x.type]), [['f', 'lead']]); // f 的提前期从 23 日起
});
test('日子：检查界面送来的内容', () => {
  const C = (x) => DT.clean(x, '2026-12-19'); assert.throws(() => C({ name: ' ', kind: 'once', date: '2027-01-01' })); assert.throws(() => C({ name: 'x', kind: 'weekly' })); assert.throws(() => C({ name: 'x', kind: 'yearly', m: 2, d: 30 }));
  assert.equal(C({ name: 'x', kind: 'yearly', m: 2, d: 29 }).d, 29); assert.throws(() => C({ name: 'x', kind: 'yearly', m: 1, d: 1, y: 2030 })); assert.throws(() => C({ name: 'x', kind: 'once', date: '2027-02-30' }));
  assert.deepEqual(C({ name: '中秋', kind: 'yearly', cal: 'chinese', m: '8', d: '15', y: '', lead: 3, junk: 1 }), { id: null, name: '中秋', kind: 'yearly', lead: 3, notify: true, cal: 'chinese', m: 8, d: 15, leap: false, y: null });
  assert.equal(C({ name: 'x', kind: 'since', date: '2026-01-01', lead: 7 }).lead, 0);
});
test('migrate: 第 11、12 版加日子卡片（周、月视图），别的不动', () => { const s = { version: 10, lang: 'zh-CN', boxes: [], notes: [{ id: 'n1', text: '留着' }], fx: { show: true } }; assert.equal(migrate(s), true); assert.equal(s.version, 16); assert.equal(s.dates.show, true); assert.deepEqual(s.dates.items, []); assert.equal(s.dates.view, 'list'); assert.equal(s.dates.holidays, 'auto'); assert.equal(s.notes[0].text, '留着'); });

import * as HOL from '../src/core/holidays.mjs';
test('节气、传统节日：香港天文台表；除夕是正月初一的前一天', () => {
  assert.equal(DT.solarTerm('2026-12-22'), 23); assert.equal(DT.solarTerm('2026-12-21'), null); assert.equal(DT.solarTerm('2026-02-04'), 2); assert.equal(DT.solarTerm('2100-12-22'), 23); assert.equal(DT.solarTerm('2100-12-21'), null);
  assert.equal(DT.lunarFestival('2027-02-05'), 'eve'); assert.equal(DT.lunarFestival('2027-02-06'), 'spring'); assert.equal(DT.lunarFestival('2026-09-25'), 'midautumn'); assert.equal(DT.lunarFestival('2026-09-24'), null);
});
test('日程：每周、时刻；日历区间里的每一次（正计时标每满 100 天）', () => {
  const T = '2026-12-19'; // 周六
  assert.deepEqual(DT.occurrence({ kind: 'weekly', wd: [1, 3] }, T), { date: '2026-12-21', days: 2, n: null }); assert.equal(DT.occurrence({ kind: 'weekly', wd: [6] }, T).days, 0);
  const items = [{ id: 'a', name: 'A 在一起', kind: 'since', date: '2026-10-01' }, { id: 'b', name: '例会', kind: 'weekly', wd: [1], time: '09:30' }, { id: 'c', name: 'B 生日', kind: 'yearly', cal: 'chinese', m: 12, d: 1 }, { id: 'd', name: '早会', kind: 'once', date: '2027-01-04', time: '08:00' }];
  const r = DT.between(items, '2026-12-28', '2027-01-10'); assert.deepEqual(r.map((x) => `${x.date.slice(5)} ${x.name}${x.n ? x.n : ''}`), ['12-28 例会', '01-04 早会', '01-04 例会', '01-08 A 在一起100', '01-08 B 生日']); // 同一天按名字排，名字带字母开头：中文 Windows 上 localeCompare 按拼音
  assert.equal(DT.between(items, '2027-01-01', '2026-12-01').length, 0); const c = DT.between([items[2]], '2027-01-01', '2027-12-31'); assert.equal(c.length, 2); assert.deepEqual(c.map((x) => DT.toLunar(x.date)), [{ y: 2026, m: 12, d: 1, leap: false }, { y: 2027, m: 12, d: 1, leap: false }]); // 农历腊月初一一个公历年里有两次
  assert.equal(DT.clean({ name: 'x', kind: 'weekly', wd: [3, 1, 3] }, T).wd.join(), '1,3'); assert.throws(() => DT.clean({ name: 'x', kind: 'weekly', wd: [] }, T)); assert.throws(() => DT.clean({ name: 'x', kind: 'once', date: T, time: '24:00' }, T));
  const it = DT.clean({ name: 'x', kind: 'once', date: T, time: '15:00', remind: 15 }, T); assert.equal(it.time, '15:00'); assert.equal(it.remind, 15); assert.equal(DT.clean({ name: 'x', kind: 'since', date: T, time: '15:00' }, T).time, undefined);
});
test('日程的通知：时刻减提前几分钟发一次；开始 10 分钟后还没发就不补', () => {
  const T = '2026-12-19', a = { id: 'm', name: '开会', kind: 'once', date: T, time: '15:00', remind: 15 }; const at = (h, m) => h * 60 + m;
  assert.equal(DT.due([a], T, {}, at(14, 44)).length, 0); assert.equal(DT.due([a], T, {}, at(14, 45))[0].type, 'at'); assert.equal(DT.due([a], T, {}, at(15, 10)).length, 1); assert.equal(DT.due([a], T, {}, at(15, 11)).length, 0);
  assert.equal(DT.due([a], T, { [`m:${T}:at`]: T }, at(14, 50)).length, 0); assert.equal(DT.due([{ ...a, date: '2026-12-21', lead: 3 }], T, {}, 0)[0].type, 'lead');
  assert.equal(DT.due([{ id: 'w', name: '例会', kind: 'weekly', wd: [6], time: '09:00' }], T, {}, at(9, 0))[0].key, `w:${T}:at`);
});
test('节假日：美国按法律的规则（周末挪到工作日），意大利含复活节星期一和 2026 年起的 10 月 4 日，中国照国务院通知', () => {
  const ids = (r, a, b) => [...HOL.holidays(r, a, b)].map(([d, l]) => `${d.slice(5)}:${l.map((x) => x.id + (x.observed ? '*' : '') + (x.work ? '+' : '')).join('/')}`);
  assert.deepEqual(ids('US', '2026-01-01', '2026-12-31'), ['01-01:newyear', '01-19:mlk', '02-16:washington', '05-25:memorial', '06-19:juneteenth', '07-03:independence*', '07-04:independence', '09-07:labor', '10-12:columbus', '11-11:veterans', '11-26:thanksgiving', '12-25:christmas']);
  assert.deepEqual(ids('US', '2021-12-31', '2021-12-31'), ['12-31:newyear*']); assert.equal(ids('US', '2020-06-19', '2020-06-19').length, 0); // 2022 元旦是周六；六月节 2021 年起
  assert.deepEqual([2024, 2025, 2026, 2027].map(HOL.easter), ['2024-03-31', '2025-04-20', '2026-04-05', '2027-03-28']);
  const it = ids('IT', '2026-01-01', '2026-12-31'); assert.equal(it.length, 13); assert.ok(it.includes('04-06:pasquetta') && it.includes('10-04:francesco')); assert.ok(!ids('IT', '2025-10-04', '2025-10-04').length);
  const cn = HOL.holidays('CN', '2026-01-01', '2027-12-31'); const off = [...cn].filter(([, l]) => l.some((x) => x.off)).length, work = [...cn].filter(([, l]) => l.some((x) => x.work)).length;
  assert.equal(off, 3 + 9 + 3 + 5 + 3 + 3 + 7 + 3 + 9 + 3 + 5 + 1 + 1 + 7); assert.equal(work, 6 + 5); assert.deepEqual(cn.get('2027-01-31'), [{ id: 'spring', work: true }]); assert.equal(cn.get('2027-02-05')[0].id, 'spring');
  assert.equal(HOL.holidays('CN', '2028-01-01', '2028-12-31').size, 0); assert.deepEqual(HOL.coverage('CN'), { from: 2026, to: 2027 }); assert.equal(HOL.coverage('US'), null);
  for (const [, l] of cn) for (const x of l) if (x.work) assert.ok([0, 6].includes((DT.dayNum([...cn].find(([, y]) => y === l)[0]) + 4) % 7), '调休上班都在周末');
  assert.equal(HOL.resolve('auto', 'it'), 'IT'); assert.equal(HOL.resolve('auto', 'DE'), 'none'); assert.equal(HOL.resolve('US', 'CN'), 'US'); assert.equal(HOL.resolve('XX', 'CN'), 'none');
});

import * as NT from '../src/core/notes.mjs';
import { folderProblem, FOLDER_LIMIT } from '../src/core/desktop.mjs';
import { trashItems } from '../src/core/trash.mjs';
test('待办清单：文字和清单来回切不丢东西；完成的沉底；坏数据拒收', () => {
  let k = 0; const id = () => `i${++k}`; const items = NT.toItems('买菜\n\n☑ 交房租\n[x] 取快递\n- 写周报\n[ ] 打电话', id);
  assert.deepEqual(items.map((x) => [x.text, x.done]), [['买菜', false], ['交房租', true], ['取快递', true], ['写周报', false], ['打电话', false]]);
  assert.equal(NT.toText(items), '☐ 买菜\n☑ 交房租\n☑ 取快递\n☐ 写周报\n☐ 打电话'); assert.deepEqual(NT.toItems(NT.toText(items), id).map((x) => [x.text, x.done]), items.map((x) => [x.text, x.done]));
  assert.deepEqual(NT.ordered(items).map((x) => x.text), ['买菜', '写周报', '打电话', '交房租', '取快递']);
  assert.throws(() => NT.cleanItems([{ id: 'a' }, { id: 'a' }])); assert.throws(() => NT.cleanItems([{ id: '../x' }])); assert.throws(() => NT.cleanItems('x')); assert.equal(NT.cleanItems([{ id: 'a', text: 'x'.repeat(900), done: 1 }])[0].text.length, NT.MAX_TEXT);
});
test('migrate: 第 13 版便签有 kind、items，文字不动', () => { const s = { version: 12, lang: 'zh-CN', boxes: [], notes: [{ id: 'n1', text: '留着' }], dates: { items: [] } }; assert.equal(migrate(s), true); assert.equal(s.version, 16); assert.equal(s.notes[0].kind, 'text'); assert.deepEqual(s.notes[0].items, []); assert.equal(s.notes[0].text, '留着'); });
test('开机启动缺省开：新装的打开一次，之后只听用户的；已经在用的升级后照旧；没开成下次再试', () => {
  const calls = []; const set = (ok) => (on) => { calls.push(on); return ok; };
  const fresh = { autostartInit: false }; assert.equal(defaultAutostart(fresh, set(true)), true); assert.deepEqual(calls, [true]); assert.equal(fresh.autostartInit, true);
  assert.equal(defaultAutostart(fresh, set(true)), false); assert.equal(calls.length, 1); // 用户关掉后再启动，不会又打开
  const fail = { autostartInit: false }; assert.equal(defaultAutostart(fail, set(false)), false); assert.equal(fail.autostartInit, false); // 系统不让开：不记成已办，下次启动再试
  const old = { version: 13, boxes: [], notes: [] }; assert.equal(migrate(old), true); assert.equal(old.version, 16); assert.equal(old.autostartInit, true); calls.length = 0; assert.equal(defaultAutostart(old, set(true)), false); assert.deepEqual(calls, []);
});
test('桌面图标：Windows 自己又显示出来就再藏；用户在 Windows 菜单里切过就不对着干；资源管理器重启后的新窗口照藏；不要藏时还回去', () => {
  const st = { hidden: 0 }; const step = (o) => { const a = iconStep(st, { want: true, list: 7, shown: true, reg: 0, ...o }); if (a) iconDone(st, a, o.list ?? 7); return a; };
  assert.equal(step({}), 'hide'); assert.equal(step({ shown: false }), null);
  assert.equal(step({ shown: true }), 'hide'); // 同一个窗口被 Windows 显示出来（以前这里是 null，图标就一直显示着）
  assert.equal(step({ shown: false, reg: 1 }), null); assert.equal(step({ shown: true, reg: 0 }), null); assert.equal(step({ shown: true }), null); // 用户关了又开：不再藏这个窗口
  assert.equal(step({ list: 9, shown: true }), 'hide'); assert.equal(step({ list: 9, shown: true }), 'hide'); // 新窗口照藏，之后又会跟着 Windows 再藏
  assert.equal(step({ want: false, list: 9 }), 'show'); assert.equal(st.hidden, 0); assert.equal(step({ want: false, list: 9 }), null);
  assert.equal(step({ list: 0, shown: false }), null); // 没有图标窗口（资源管理器没起来）
});
test('空着不显示的盒子：空着才不显示，来了文件、读不了桌面时照样显示；没选的照旧显示；旧设置升级后都显示；排整齐时不占格子', () => {
  assert.equal(boxShown({ hideEmpty: false }, 0, 0), true); assert.equal(boxShown({ hideEmpty: true }, 0, 0), false); assert.equal(boxShown({ hideEmpty: true }, 1, 0), true); assert.equal(boxShown({ hideEmpty: true }, 0, 1), true);
  const old = { version: 14, boxes: [{ id: 'images' }], notes: [] }; assert.equal(migrate(old), true); assert.equal(old.version, 16); assert.equal(old.boxes[0].hideEmpty, false);
  const s = { boxes: ['apps', 'images'].map((id) => ({ id })), notes: [] }; const img = s.boxes[1]; img.x = 5; img.y = 6; arrange(s, { x: 0, y: 0, width: 1920, height: 1032 }, new Set([img])); assert.deepEqual([img.x, img.y], [5, 6]); assert.ok(s.boxes[0].x > 0);
});
test('文件夹盒子：文件夹里的只在自己的盒子；桌面上的不进去、它的也不出来；不能是桌面本身、不能重复；只列前 1000 个；删除只认它自己的文件夹', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'dfg-fb-')), desk = path.join(d, 'desk'), f = path.join(d, 'work'); fs.mkdirSync(desk); fs.mkdirSync(f);
  for (const n of ['a.pdf', 'b.txt']) fs.writeFileSync(path.join(f, n), n); fs.writeFileSync(path.join(desk, 'c.pdf'), 'c');
  const boxes = [{ id: 'docs', category: 'docs' }, { id: 'other', category: 'other' }, { id: 'fb', category: 'folder', folder: f, groups: [] }];
  const fi = listDesktop([f]).items.map((x) => ({ ...x, box: 'fb' })), di = listDesktop([desk]).items; const by = assign([...di, ...fi], boxes, { [path.join(desk, 'c.pdf')]: 'fb' });
  assert.deepEqual(by.fb.map((x) => x.name), ['a.pdf', 'b.txt']); assert.deepEqual(by.docs.map((x) => x.name), ['c.pdf'], '桌面上的指定进文件夹盒子也不进');
  const st = { boxes: [{ id: 'docs', category: 'docs', groups: [] }, ...boxes.slice(2)], overrides: {}, groupOf: {} }; place(st, fi[0], 'fb', { box: 'docs' }); assert.deepEqual(st.overrides, {}, '文件夹里的不换盒子'); place(st, di[0], 'docs', { box: 'fb' }); assert.deepEqual(st.overrides, {});
  assert.equal(folderProblem(f, { desktops: [desk], boxes: [] }), null); assert.equal(folderProblem(desk + path.sep, { desktops: [desk], boxes: [] }), 'DESKTOP'); assert.equal(folderProblem(f.toUpperCase() === f ? f : f, { desktops: [], boxes }), 'DUP');
  assert.equal(folderProblem(path.join(d, 'nope'), { desktops: [], boxes: [] }), 'MISSING'); assert.equal(folderProblem(path.join(f, 'a.pdf'), { desktops: [], boxes: [] }), 'NOT_DIR'); assert.equal(folderProblem('relative', { desktops: [], boxes: [] }), 'BAD');
  const big = path.join(d, 'big'); fs.mkdirSync(big); for (let i = 0; i < FOLDER_LIMIT + 5; i++) fs.writeFileSync(path.join(big, `${i}.txt`), ''); const r = listDesktop([big], { limit: FOLDER_LIMIT }); assert.equal(r.items.length, FOLDER_LIMIT); assert.equal(r.more, 5);
  const gone = []; const own = (it) => (it.box === 'fb' ? f : desk); const res = await trashItems([...fi.slice(0, 1), { file: path.join(d, 'elsewhere.txt'), name: 'x', box: 'fb' }], { own, confirm: async () => true, trash: async (p) => { gone.push(p); fs.rmSync(p); } });
  assert.deepEqual(gone, [path.join(f, 'a.pdf')]); assert.equal(res.skipped.NOT_OWN, 1); fs.rmSync(d, { recursive: true });
});
import { renameTarget } from '../src/core/fileops.mjs';
test('改名：快捷方式自己补扩展名，普通文件改了扩展名要问，非法名字说出原因', () => {
  const D = 'C:\\Users\\u\\Desktop\\';
  assert.deepEqual(renameTarget(D + '记事本.lnk', '写字板', false), { name: '写字板.lnk', extChanged: false });
  assert.deepEqual(renameTarget(D + '网站.url', ' 新网站 ', false), { name: '新网站.url', extChanged: false });
  assert.deepEqual(renameTarget(D + '报告.docx', '周报.docx', false), { name: '周报.docx', extChanged: false });
  assert.deepEqual(renameTarget(D + '报告.docx', '周报', false), { name: '周报', extChanged: true });
  assert.deepEqual(renameTarget(D + '报告.docx', '报告.DOCX', false), { name: '报告.DOCX', extChanged: false });
  assert.deepEqual(renameTarget(D + '项目.v2', '项目.v3', true), { name: '项目.v3', extChanged: false });
  for (const [v, e] of [['', 'EMPTY'], ['  ', 'EMPTY'], ['a/b', 'BAD_CHAR'], ['a:b', 'BAD_CHAR'], ['x?', 'BAD_CHAR'], ['CON', 'RESERVED'], ['nul.txt', 'RESERVED'], ['a.', 'DOT_END'], ['报告.docx', 'SAME'], ['x'.repeat(256), 'TOO_LONG']]) assert.equal(renameTarget(D + '报告.docx', v, false).error, e, v);
  assert.equal(renameTarget(D + '记事本.lnk', '记事本', false).error, 'SAME');
});

test('双击桌面：同一处空白连按两下才算；太慢、太远、点在图标或窗口上、按住不放都不算；按得比取样快也认', () => {
  const run = (l) => { const c = doubleClick({ ms: 500, dx: 4, dy: 4 }); return l.map(([t, down, o = {}]) => c.feed({ t, down, hit: false, x: 10, y: 10, blank: () => true, ...o })).filter(Boolean).length; };
  assert.equal(run([[0, true], [25, false], [200, true], [225, false]]), 1); assert.equal(run([[0, true], [25, false], [600, true]]), 0); assert.equal(run([[0, true], [25, false], [200, true, { x: 30 }]]), 0);
  assert.equal(run([[0, true], [25, true], [200, true]]), 0); assert.equal(run([[0, true, { blank: () => false }], [25, false], [200, true]]), 0); assert.equal(run([[0, true], [25, false], [100, true, { blank: () => false }], [125, false], [200, true]]), 0);
  assert.equal(run([[0, false, { hit: true }], [25, false], [200, false, { hit: true }]]), 1); assert.equal(run([[0, true], [25, false], [150, true], [175, false], [300, true], [325, false]]), 1); // 三连击只算一次
});
test('屏幕：换了屏幕先记下原来的布局，见过的照原样还原；没见过的放得下就不动，会叠才排整齐；最多记几套', () => {
  const D = (width, height, x = 0, scaleFactor = 1) => ({ bounds: { x, y: 0, width, height }, workArea: { x, y: 0, width, height: height - 48 }, scaleFactor });
  const s = { boxes: [{ id: 'docs', x: 100, y: 100, w: 400, h: 300 }, { id: 'apps', x: 2000, y: 100, w: 400, h: 300 }], notes: [{ id: 'n1', x: 2000, y: 500, w: 400, h: 300 }], weather: { x: 600, y: 100, w: 400, h: 300 } }; const ids = ['docs', 'apps', 'n1', 'weather']; let n = 0;
  const arrange = () => { n++; for (const [i, c] of [...s.boxes, ...s.notes, s.weather].entries()) Object.assign(c, { x: i * 300, y: 0, w: 290, h: 200 }); }; const go = (d) => switchScreens(s, d, { ids, arrange }); const pos = () => JSON.stringify([...s.boxes, ...s.notes, s.weather].map((c) => [c.x, c.y, c.w, c.h])); const home = pos();
  const two = [D(1920, 1080), D(1920, 1080, 1920)], one = [D(1920, 1080)]; assert.equal(go(two), 'first'); assert.equal(go([...two].reverse()), 'same'); assert.equal(pos(), home);
  assert.equal(go([D(1920, 1080), D(2560, 1440, 1920)]), 'kept'); assert.equal(pos(), home); assert.equal(go(two), 'restored');
  s.boxes[1].x = 1500; s.boxes[1].y = 450; s.notes[0].x = 1950; s.notes[0].y = 400; const mine = pos(); assert.equal(crowds(s, one, ids), true); assert.equal(crowds(s, one, ['docs', 'apps']), false); assert.equal(go(one), 'arranged'); assert.equal(n, 1);
  s.boxes[0].y = 333; const small = pos(); assert.equal(go(two), 'restored'); assert.equal(pos(), mine); assert.equal(go(one), 'restored'); assert.equal(pos(), small); assert.equal(n, 1); // 小屏上调过的也记得
  s.notes.push({ id: 'n2', x: 5, y: 6, w: 7, h: 8 }); go(two); assert.deepEqual([s.notes[1].x, s.notes[1].w], [5, 7]); // 后来才有的卡片不丢
  assert.equal(switchScreens(s, [], { ids, arrange }), 'same'); for (let i = 0; i < 20; i++) switchScreens(s, [D(3000 + i, 2000)], { ids, arrange, now: 1e12 + i }); assert.equal(Object.keys(s.layouts).length, MAX_LAYOUTS);
  assert.notEqual(keyOf([D(1920, 1080)]), keyOf([D(1920, 1080, 0, 1.5)])); assert.equal(keyOf([D(1920, 1080)]), keyOf([{ ...D(1920, 1080), workArea: { x: 0, y: 0, width: 1800, height: 1080 } }]));
});
test('备份：一天一份、只留最近几份；升级前、恢复前强制存；导出再导入原样；坏文件、别的文件、更新版本的不收；这台电脑自己的设置不被换掉', () => {
  const dir = path.join(tmp(), 'backups'); const s = { version: 16, boxes: [{ id: 'docs', category: 'docs', groups: [], x: 1, y: 2, w: 3, h: 4 }], notes: [{ id: 'n1', text: '买菜', items: [] }], weather: { cities: [] }, clock: { zones: [] }, update: { mode: 'off', bucket: 5 }, toldHide: true };
  const at = (h) => new Date(2026, 11, 1, h); const a = saveBackup(dir, s, { now: at(8) }); assert.ok(a); assert.equal(saveBackup(dir, s, { now: at(20) }), null); assert.ok(saveBackup(dir, s, { now: at(20), force: true })); assert.ok(saveBackup(dir, s, { now: at(20), force: true })); assert.ok(saveBackup(dir, s, { now: at(48) }));
  assert.deepEqual(readBackup(dir, a, 16), s); assert.throws(() => readBackup(dir, '../state.json', 16), /GONE/); for (let i = 3; i < 30; i++) saveBackup(dir, s, { now: at(24 * i) }); const l = listBackups(dir); assert.equal(l.length, KEEP); assert.ok(l[0].at > l[1].at); assert.equal(fs.readdirSync(dir).length, KEEP);
  const text = toExport(s, '0.9.0'); assert.deepEqual(parseExport(text, 16), s); assert.throws(() => parseExport(text, 15), /NEWER/); assert.throws(() => parseExport('{', 16), /BAD/); assert.throws(() => parseExport('{"a":1}', 16), /BAD/);
  for (const f of [(x) => { x.boxes = []; }, (x) => { x.boxes[0].x = 'a'; }, (x) => { x.notes = null; }, (x) => { x.notes[0].text = 5; }, (x) => { x.boxes[0].category = 'zzz'; }, (x) => { x.notes[0].id = 'docs'; }, (x) => { x.dates = { items: [1] }; }]) { const y = structuredClone(s); f(y); assert.throws(() => parseExport(toExport(y, 'x'), 16), /BAD/, String(f)); }
  const r = restored(s, { update: { mode: 'auto', bucket: 9 } }); assert.deepEqual([r.update.bucket, r.toldHide, r.notes[0].text], [9, undefined, '买菜']);
});
