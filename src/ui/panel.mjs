import { el, call } from './dom.mjs';
import { tr, size, LANGS, pickLang } from './i18n.mjs';
const q = new URLSearchParams(location.search); let lang = q.get('lang'), tab = q.get('tab') || 'cleanup'; let t = tr(lang); const main = document.getElementById('main'), nav = document.getElementById('nav'); let working = false;
// 「清理」一页里两块：垃圾文件（能重建的，缺省勾好）、隐私记录（删了就没了）。各自扫描、各自确认（用户 2026-12-27：隐私清理不单独占一个标签）
let backupMsg = null; let part2 = 'junk'; const goTab = (k) => { backupMsg = null; if (k === 'privacy') { part2 = 'privacy'; k = 'cleanup'; } if (tab === 'space' && k !== tab) leaveSpace(); tab = k; };
const sub = document.getElementById('sub'); const tabs = (list, now, pick) => list.map((k) => el('button', { role: 'tab', 'aria-selected': String(k === now), onclick: () => { if (!working) { pick(k); draw(); } } }, t(k)));
function draw() {
  document.documentElement.lang = lang; nav.replaceChildren(...tabs(['cleanup', 'space', 'settings', 'about'], tab, goTab)); sub.hidden = tab !== 'cleanup'; sub.replaceChildren(...(sub.hidden ? [] : tabs(['junk', 'privacy'], part2, (k) => { part2 = k; })));
  ({ cleanup: part2 === 'privacy' ? privacy : cleanup, space, settings, about }[tab] || cleanup)();
}
/** 关于（用户 2026-12-19）：版本、开源许可、作者、数据来源、哪些东西会联网、数据放在哪 */
async function about() {
  const a = await call('about'); const link = (key, label) => el('button', { class: 'lnk', onclick: () => call('openLink', { key }) }, label); const err = el('p', { class: 'bad', role: 'alert', hidden: true });
  main.replaceChildren(el('div', { class: 'about' },
    el('h2', {}, 'Deskforgeon'), el('p', {}, t('aboutVer', { v: a.version })), el('p', {}, t('aboutD')),
    el('p', {}, link('source', t('aboutSource')), ' · ', link('releases', t('aboutReleases')), ' · ', link('issues', t('aboutIssues')), ' · ', link('author', t('aboutAuthor'))),
    el('h2', {}, t('aboutLicense')), el('p', {}, t('aboutLicenseD'), ' ', link('license', 'GPL-3.0')),
    a.licenses ? el('p', {}, el('button', { class: 'lnk', onclick: async () => { const r = await call('openLicenses'); err.hidden = !r.error; err.textContent = t('failed'); } }, t('aboutThird'))) : null, err,
    el('h2', {}, t('aboutData')), el('p', {}, t('aboutWx'), ' ', link('openmeteo', 'Open-Meteo')), el('p', {}, t('aboutFx'), ' ', link('ecb', t('aboutEcb'))), el('p', {}, t('aboutLunar'), ' ', link('hko', t('aboutHko'))), el('p', {}, t('aboutHol')),
    el('h2', {}, t('aboutNet')), el('p', {}, t('aboutNetD')),
    el('h2', {}, t('aboutWhere')), el('p', {}, t('aboutWhereD')), el('p', { class: 'path' }, a.dataDir), el('p', {}, el('button', { class: 'lnk', onclick: () => call('openDataDir') }, t('aboutOpenDir'))))); main.scrollTop = 0; // 从别的页过来会带着那一页的滚动位置
}
const storageNote = () => el('p', {}, t('adminNote'), ' ', el('button', { class: 'lnk', onclick: () => call('openLink', { key: 'storage' }) }, t('openStorage')));
function cleanup(report) { main.replaceChildren(...(report ? [report] : []), el('p', {}, t('cleanNote')), el('button', { class: 'go', onclick: doScan }, t('scan'))); }
async function doScan() {
  working = true; main.replaceChildren(el('p', { role: 'status' }, t('scanning'))); let r; try { r = await call('scan'); } catch { r = { error: 1 }; } working = false;
  if (r.error) return cleanup(el('p', { class: 'bad', role: 'alert' }, t('failed')));
  showScan(r, new Set(r.targets.filter((x) => x.on && x.files && !x.blocked).map((x) => x.id)));
}
const DESC = { temp: 'tempD', crash: 'crashD', shader: 'shaderD', wechat: 'wechatD', packages: 'packagesD', recycle: 'recycleD', vscode: 'editorD', cursor: 'editorD', trae: 'editorD', discord: 'appD', slack: 'appD', obsidian: 'appD' };
function showScan(r, on) {
  const go = el('button', { class: 'go', onclick: () => doClean(r, on) });
  const upd = () => { const b = r.targets.filter((x) => on.has(x.id)).reduce((s, x) => s + x.bytes, 0); go.textContent = on.size ? t('cleanBtn', { s: size(b) }) : t('nothing'); go.disabled = !on.size; }; upd();
  const live = r.targets.filter((x) => x.files || x.blocked || x.problems), empty = r.targets.length - live.length; // 空的不占地方，只说有几项
  const row = (x) => el('div', { class: 'row', 'data-id': x.id }, el('input', { type: 'checkbox', id: `c-${x.id}`, checked: on.has(x.id), disabled: !x.files || !!x.blocked, onchange: (e) => { e.target.checked ? on.add(x.id) : on.delete(x.id); upd(); } }),
    el('div', {}, el('label', { htmlFor: `c-${x.id}` }, t(x.id)), el('small', {}, `${t(DESC[x.id] || 'cacheD')} · ${t(x.id === 'recycle' ? 'itemsN' : 'files', { n: x.files })}`), x.blocked ? el('small', { class: 'warn' }, t('runningApp')) : null, x.problems ? el('small', { class: 'warn' }, t('unread', { n: x.problems })) : null,
      x.dirs.length ? el('details', {}, el('summary', {}, t('whereN', { n: x.dirs.length })), el('ul', {}, x.dirs.map((d) => el('li', {}, d)))) : null), el('b', {}, size(x.bytes)));
  main.replaceChildren(el('p', {}, t('cleanNote')), ...['windows', 'browsers', 'chat', 'dev', 'confirm'].flatMap((g) => { const l = live.filter((x) => x.group === g); return l.length ? [el('h2', {}, t(`cg_${g}`)), el('div', {}, l.map(row))] : []; }), empty ? el('p', { class: 'after' }, t('emptyN', { n: empty })) : '', go, el('div', { class: 'after' }, storageNote())); main.scrollTop = 0;
}
const diff = (b) => `${b < 0 ? '−' : '+'}${size(Math.abs(b))}`;
async function doClean(scanned, on) {
  working = true; main.replaceChildren(el('p', { role: 'status', id: 'prog' }, t('cleaning'))); let r; try { r = await call('clean', { scanId: scanned.id, ids: [...on] }); } catch { r = { error: 1 }; } working = false;
  if (r.cancelled) return showScan(scanned, on); if (r.error) return cleanup(el('p', { class: 'bad', role: 'alert' }, t('failed')));
  const why = Object.entries(r.notDeleted); const n = why.reduce((s, [, c]) => s + c, 0); const known = ['IN_USE', 'CHANGED', 'ALREADY_GONE', 'OUTSIDE']; const line = (...k) => el('span', {}, el('br'), ...k); const bin = r.recycle;
  const gain = r.disk.reduce((s, d) => s + d.after - d.before, 0);
  cleanup(el('div', { role: 'status' }, el('div', { class: 'big' }, t('freed', { s: size(r.freed) })), el('p', {}, t('deletedN', { n: r.deleted }), n ? line(t('notDel', { n }) + why.map(([c, k]) => `${t(known.includes(c) ? c : 'otherReason')} ${k}`).join(t('listSep'))) : null, r.mismatches ? el('span', { class: 'bad' }, el('br'), t('mismatch', { n: r.mismatches })) : null,
    bin ? line(t('recycleDone', { n: bin.removed, s: size(bin.bytes) }), bin.code ? el('span', { class: 'bad' }, ` ${t('recycleNot')}${t(known.includes(bin.code) ? bin.code : 'otherReason')}`) : null) : null, ...r.skippedTargets.map((s) => line(`${t(s.id)}: ${t('APP_RUNNING')}`))),
  r.disk.length ? el('p', { class: 'disk' }, el('strong', {}, t('diskNow')), ...r.disk.map((d) => line(t('diskRow', { d: d.root.replace(/[\\/]+$/, '') || d.root, a: size(d.before), b: size(d.after), x: diff(d.after - d.before) }))), Math.abs(gain - r.freed) > Math.max(50e6, r.freed * 0.1) ? line(t('diskWhy')) : null) : null));
}
// 空间分析：只读地看；要删的自己勾，只进回收站
let spaceView = null; // { root, info, mode, dir }
const leaveSpace = () => { spaceView = null; call('spaceCancel'); }; // 走开就让扫描进程退出，内存还回去
const SPACE_ERR = { CANCELLED: 'spCancelled', UNREADABLE: 'spUnreadable' };
async function space() {
  if (spaceView?.info) return showSpace(); const list = await call('spaceDrives'); if (tab !== 'space') return;
  main.replaceChildren(el('p', {}, t('spNote')), el('div', { class: 'btns' }, list.map((d) => el('button', { class: 'go', onclick: () => spaceScan(d) }, t('spScan', { d })))), el('p', { class: 'after' }, el('button', { class: 'lnk', onclick: () => { spaceView = { info: null, mode: 'installers' }; showSpace(); } }, t('spOldTitle'))));
}
async function spaceScan(root) {
  working = true; main.replaceChildren(el('p', { role: 'status', id: 'prog' }, t('scanning')), el('button', { class: 'sec', onclick: () => call('spaceCancel') }, t('cancel'))); let r; try { r = await call('spaceScan', { root }); } catch { r = { error: 1 }; } working = false;
  if (r.error) { spaceView = null; await space(); main.prepend(el('p', { class: r.error === 'CANCELLED' ? '' : 'bad', role: 'alert' }, t(SPACE_ERR[r.error] || 'failed'))); return; }
  spaceView = { root, info: r, mode: 'tree', dir: root }; await showSpace();
}
async function showSpace(note) {
  const v = spaceView, i = v.info; const r = v.mode === 'tree' ? await call('spaceList', { dir: v.dir }) : await call(v.mode === 'top' ? 'spaceTop' : 'spaceInstallers'); if (tab !== 'space' || v !== spaceView) return;
  if (r.error) { if (v.mode === 'installers') { main.replaceChildren(el('p', { class: 'bad', role: 'alert' }, t('spNoDownloads'))); spaceView = i ? { ...v, mode: 'tree' } : null; return; } spaceView = null; return space(); }
  const picked = new Set(); const del = el('button', { class: 'go', disabled: true, onclick: async () => { working = true; let x; try { x = await call('spaceTrash', { paths: [...picked] }); } catch { x = { error: 1 }; } working = false; if (x.cancelled) return;
    const bad = Object.entries(x.skipped || {}); const n = bad.reduce((s, [, c]) => s + c, 0); showSpace(el('p', { class: x.error || n ? 'bad' : '', role: 'status' }, x.error ? t('failed') : `${t('trashDone', { n: x.deleted })} ${t('spBinNote')}${n ? ` ${t('trashNot', { n })}: ${bad.map(([k, c]) => `${t(`trash${k}`)} ${c}`).join(t('listSep'))}` : ''}`)); } });
  const upd = () => { const b = r.items.filter((x) => picked.has(x.path)).reduce((s, x) => s + (x.shared ? 0 : x.bytes), 0); del.textContent = picked.size ? t('spTrash', { n: picked.size, s: size(b) }) : t('spPick'); del.disabled = !picked.size; }; upd();
  const max = Math.max(1, ...r.items.map((x) => x.bytes)); const modes = [...(i ? ['tree', 'top'] : []), 'installers']; const go = (dir) => { spaceView = { ...v, dir }; showSpace(); };
  const row = (x) => el('div', { class: 'row' }, el('input', { type: 'checkbox', disabled: !!x.locked, title: x.locked ? t(`lock${x.locked}`) : '', 'aria-label': x.name, onchange: (e) => { e.target.checked ? picked.add(x.path) : picked.delete(x.path); upd(); } }),
    el('div', {}, x.dir ? el('button', { class: 'lnk name', onclick: () => go(x.path) }, x.name) : el('span', { class: 'name' }, x.name), el('small', { class: 'path' }, v.mode === 'top' ? x.path : x.dir ? (x.unread ? t('spDenied') : t('files', { n: x.files })) : x.mtimeMs ? new Date(x.mtimeMs).toLocaleDateString(lang) : ''), x.shared ? el('small', { class: 'warn' }, t('spShared')) : null, el('div', { class: 'bar' }, el('i', { style: `width:${Math.max(0.5, (x.bytes / max) * 100)}%` }))),
    el('b', {}, x.dir && x.unread ? '—' : size(x.bytes)), el('button', { class: 'sec', title: t('spReveal'), 'aria-label': `${t('spReveal')} ${x.name}`, onclick: () => call('spaceReveal', { path: x.path }) }, '↗'));
  const gap = i?.disk ? i.disk.used - i.bytes : 0;
  main.replaceChildren(...(note ? [note] : []), el('div', { class: 'btns' }, modes.map((m) => el('button', { class: 'sec', 'aria-pressed': String(m === v.mode), onclick: () => { spaceView = { ...v, mode: m }; showSpace(); } }, t({ tree: 'spTree', top: 'spTop', installers: 'spOld' }[m]))), el('button', { class: 'sec', onclick: () => { spaceView = null; space(); } }, t('spOther'))),
    v.mode === 'tree' ? el('p', { class: 'crumb' }, r.parent ? el('button', { class: 'lnk', onclick: () => go(r.parent) }, t('spUp')) : null, ` ${r.path} · ${size(r.bytes)} · ${t('files', { n: r.files })}`) : el('p', { class: 'crumb' }, t(v.mode === 'top' ? 'spTopD' : 'spOldD')),
    v.mode === 'tree' && !r.parent && i.disk ? el('p', {}, t('spUsed', { u: size(i.disk.used), s: size(i.bytes) }), gap > 1e8 ? ` ${t('spGap', { g: size(gap), n: i.unread })}` : '') : '',
    r.items.length ? el('div', {}, r.items.map(row)) : el('p', {}, t('spEmpty')), r.more ? el('p', { class: 'after' }, t('spMore', { n: r.more, s: size(r.moreBytes) })) : '', del); main.scrollTop = 0;
}
// 隐私清理：同一套扫描 → 勾选 → 清理 → 逐条核对
const part = (id) => id.split(':').pop(); const where = (id) => (id.includes(':') ? `${t('g_' + id.split(':')[0])} · ` : '');
function privacy(report) { main.replaceChildren(...(report ? [report] : []), el('p', {}, t('privNote')), el('button', { class: 'go', onclick: doPriv }, t('scan'))); }
async function doPriv() {
  working = true; main.replaceChildren(el('p', { role: 'status' }, t('scanning'))); let r; try { r = await call('privacyScan'); } catch { r = { error: 1 }; } working = false;
  if (r.error) return privacy(el('p', { class: 'bad', role: 'alert' }, t('failed')));
  const usable = (x) => !x.blocked && (x.action || x.records > 0); const on = new Set(r.targets.filter((x) => x.on && usable(x)).map((x) => x.id));
  const go = el('button', { class: 'go', onclick: () => doPrivClean(r.id, [...on]) }); const upd = () => { go.textContent = on.size ? t('privBtn', { n: on.size }) : t('nothing'); go.disabled = !on.size; }; upd();
  const groups = [...new Set(r.targets.map((x) => x.group))];
  main.replaceChildren(el('p', {}, t('privNote')), ...groups.flatMap((g) => [el('h2', {}, t('g_' + g)), el('div', {}, r.targets.filter((x) => x.group === g).map((x) => el('label', { class: 'row' },
    el('input', { type: 'checkbox', checked: on.has(x.id), disabled: !usable(x), onchange: (e) => { e.target.checked ? on.add(x.id) : on.delete(x.id); upd(); } }),
    el('div', {}, t('p_' + part(x.id)), el('small', {}, t('p_' + part(x.id) + 'D')), x.blocked ? el('small', { class: 'warn' }, t('running')) : null, x.problems ? el('small', { class: 'warn' }, t('unread', { n: x.problems })) : null),
    el('b', {}, x.action ? '' : t(x.unit === 'files' ? 'files' : 'records', { n: x.records })))))]), go);
}
async function doPrivClean(scanId, ids) {
  working = true; main.replaceChildren(el('p', { role: 'status' }, t('cleaning'))); let r; try { r = await call('privacyClean', { scanId, ids }); } catch { r = { error: 1 }; } working = false;
  if (r.error) return privacy(el('p', { class: 'bad', role: 'alert' }, t('failed')));
  const known = ['IN_USE', 'CHANGED', 'ALREADY_GONE', 'OUTSIDE', 'HISTORY', 'CLIPBOARD_NOT_EMPTY']; const sep = t('listSep');
  privacy(el('div', { role: 'status' }, el('div', { class: 'big' }, t('privDone')), el('p', {}, t('privChecked')), el('div', { class: 'lines' }, r.targets.map((x) => { const why = Object.entries(x.notDone); const n = why.reduce((s, [, c]) => s + c, 0);
    return el('p', {}, `${where(x.id)}${t('p_' + part(x.id))}: `, x.action ? (x.done ? t('actionOk') : '') : t(x.unit === 'files' ? 'files' : 'records', { n: x.done }), n ? ` · ${t('notDel', { n })}${why.map(([c, k]) => `${t(known.includes(c) ? c : 'otherReason')} ${k}`).join(sep)}` : '', x.mismatches ? el('span', { class: 'bad' }, ` · ${t('mismatch', { n: x.mismatches })}`) : null); })),
    ...r.skipped.map((id) => el('p', {}, `${where(id)}${t('p_' + part(id))}: ${t('APP_RUNNING')}`))));
}
async function settings() {
  const s = await call('settings'); const bad = el('p', { class: 'bad', role: 'alert', hidden: true });
  const check = (key, label, desc, value) => el('label', { class: 'row' }, el('div', {}, t(label), desc ? el('small', {}, t(desc)) : null), el('input', { type: 'checkbox', checked: value, onchange: async (e) => { const r = await call('set', { key, value: e.target.checked }); bad.hidden = r.ok; if (!r.ok) { bad.textContent = t('failed'); e.target.checked = !e.target.checked; } } }));
  const top = main.scrollTop;
  main.replaceChildren(s.problem ? el('p', { class: 'bad', role: 'alert' }, t('stateBad') + s.problem.kept) : '', bad, el('div', {},
    check('hideIcons', 'hideIcons', 'hideIconsD', s.hideIcons), check('dblHide', 'dblHide', 'dblHideD', s.dblHide), el('div', { class: 'row' }, el('div', {}, t('arrange'), el('small', {}, t('arrangeD'))), el('button', { class: 'sec', onclick: () => call('arrange') }, t('arrangeBtn'))), s.autostart === null ? null : check('autostart', 'autostart', 'autostartD', s.autostart),
    el('div', { class: 'row' }, el('div', {}, t('language')), el('select', { 'aria-label': t('language'), onchange: (e) => call('set', { key: 'lang', value: e.target.value }) }, LANGS.map((l) => [l.id, l.name]).map(([v, l]) => el('option', { value: v, selected: v === pickLang(lang) }, l))))),
    el('h2', {}, t('parts')), el('p', {}, t('partsD')), el('div', {}, check('showWeather', 'weather', null, s.showWeather), check('showClock', 'clock', null, s.showClock), check('showSysinfo', 'sysinfo', null, s.showSysinfo), check('showFx', 'fx', null, s.showFx), check('showDates', 'dates', null, s.showDates)), el('h2', {}, t('boxes')), el('p', {}, t('boxesD')), el('div', {}, (await call('boxList')).map((b) => el('label', { class: 'row' }, el('div', {}, b.title, el('small', {}, t('boxCount', { n: b.n }))), el('input', { type: 'checkbox', checked: !b.hideEmpty, onchange: async (e) => { await call('boxHideEmpty', { id: b.id, value: !e.target.checked }); } })))), el('h2', {}, t('folderView')), el('p', {}, t('folderBoxD')), el('button', { class: 'go', onclick: () => call('addFolderBox') }, t('newFolderBox')), backup(s.backups), updates(await call('updateState'))); main.scrollTop = top;
}
/** 备份：每天自动存一份布局、便签和设置；能导出成文件、导入，或换回某一天的 */
function backup(list) {
  const msg = el('p', { role: 'status', hidden: !backupMsg, class: backupMsg?.bad ? 'bad' : '' }, backupMsg?.text ?? ''); const when = (at) => new Date(at).toLocaleString(lang, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const run = async (name, a, done) => { const r = await call(name, a); if (r.cancelled) return; backupMsg = { bad: !!r.error, text: r.error ? t(['BAD', 'NEWER', 'GONE'].includes(r.error) ? `backup${r.error}` : 'backupFail', { e: r.error }) : t(done) }; if (tab === 'settings') settings(); }; // 恢复后整页会重画，提示记在外面才不会丢
  const pick = el('select', { 'aria-label': t('backupAuto') }, list.map((b) => el('option', { value: b.name }, when(b.at))));
  return el('section', { id: 'backup' }, el('h2', {}, t('backup')), el('p', {}, t('backupD')), msg,
    el('div', { class: 'row' }, el('div', {}, t('backupFile'), el('small', {}, t('backupFileD'))), el('div', { class: 'btns' }, el('button', { class: 'sec', onclick: () => run('exportState', {}, 'backupSaved') }, t('backupExport')), el('button', { class: 'sec', onclick: () => run('importState', {}, 'backupDone') }, t('backupImport')))),
    el('div', { class: 'row' }, el('div', {}, t('backupAuto'), el('small', {}, t(list.length ? 'backupAutoD' : 'backupNone'))), list.length ? el('div', { class: 'btns' }, pick, el('button', { class: 'sec', onclick: () => run('restoreBackup', { name: pick.value }, 'backupDone') }, t('backupRestore'))) : null));
}
/** 在线更新：档位、现在的状态、上次检查的结果（失败要看得见） */
function updates(u) {
  const when = (iso) => new Date(iso).toLocaleString(lang, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const act = (label, name) => el('button', { class: 'sec', onclick: async (e) => { e.target.disabled = true; await call(name); } }, label);
  const notes = u.notes && (u.notes[lang] || u.notes[pickLang(lang)] || u.notes.en);
  const state = { checking: [t('updChecking')], upToDate: [t('updUpToDate')], available: [t('updAvailable', { v: u.version }), act(t('updDownload'), 'updateDownload')], downloading: [t('updDownloading', { v: u.version, p: u.progress ?? 0 })],
    ready: [t('updReady', { v: u.version }), act(t('updNow'), 'updateInstall')], installing: [t('updInstalling')], error: [el('span', { class: 'bad', role: 'alert' }, t('updError', { e: u.error }))], idle: [] }[u.status] || [];
  return el('section', { id: 'update' }, el('h2', {}, t('updates')), el('p', {}, t('updD')),
    el('div', { class: 'row' }, el('div', {}, t('updMode')), el('select', { 'aria-label': t('updMode'), onchange: (e) => call('set', { key: 'updateMode', value: e.target.value }) }, ['auto', 'notify', 'off'].map((m) => el('option', { value: m, selected: m === u.mode }, t(`upd_${m}`))))),
    el('div', { class: 'row' }, el('div', { role: 'status' }, t('updCurrent', { v: u.current }), el('small', {}, ...state.filter((x) => typeof x === 'string')), notes ? el('small', { class: 'notes' }, notes) : null, ...state.filter((x) => typeof x !== 'string' && x.tagName === 'SPAN'),
      u.last ? el('small', {}, t('updLast', { t: when(u.last.at) }) + (u.last.ok ? (u.last.error ? ` · ${t('updPartial', { e: u.last.error })}` : '') : ` · ${t('updLastFail')}`)) : null),
      el('div', { class: 'btns' }, ...state.filter((x) => typeof x !== 'string' && x.tagName === 'BUTTON'), ['checking', 'downloading', 'installing', 'ready'].includes(u.status) ? null : act(t('updCheck'), 'updateCheck'))));
}
window.dfg.on((m) => { if (m.type === 'lang') { lang = m.lang; t = tr(lang); draw(); } if (m.type === 'settings' && tab === 'settings') settings(); if (m.type === 'update' && tab === 'settings') { const old = document.getElementById('update'); if (old) old.replaceWith(updates(m.view)); } if (m.type === 'tab' && !working && m.tab !== tab && !(m.tab === 'privacy' && tab === 'cleanup' && part2 === 'privacy')) { goTab(m.tab); draw(); } if (m.type === 'space') { const p = document.getElementById('prog'); if (p) p.textContent = `${t('scanning')} ${size(m.bytes)} · ${t('spDirs', { n: m.dirs })}`; } if (m.type === 'clean') { const p = document.getElementById('prog'); if (p) p.textContent = `${t('cleaning')} ${m.n} / ${m.of}`; } });
goTab(tab); draw();
