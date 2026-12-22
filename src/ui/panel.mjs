import { el, call } from './dom.mjs';
import { tr, size, LANGS, pickLang } from './i18n.mjs';
const q = new URLSearchParams(location.search); let lang = q.get('lang'), tab = q.get('tab') || 'cleanup'; let t = tr(lang); const main = document.getElementById('main'), nav = document.getElementById('nav'); let working = false;
function draw() { document.documentElement.lang = lang; nav.replaceChildren(...['cleanup', 'privacy', 'settings', 'about'].map((k) => el('button', { role: 'tab', 'aria-selected': String(k === tab), onclick: () => { if (!working) { tab = k; draw(); } } }, t(k)))); ({ cleanup, privacy, settings, about }[tab] || cleanup)(); }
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
function cleanup(report) { main.replaceChildren(...(report ? [report] : []), el('p', {}, t('cleanNote')), el('button', { class: 'go', onclick: doScan }, t('scan'))); }
async function doScan() {
  working = true; main.replaceChildren(el('p', { role: 'status' }, t('scanning'))); let r; try { r = await call('scan'); } catch { r = { error: 1 }; } working = false;
  if (r.error) return cleanup(el('p', { class: 'bad', role: 'alert' }, t('failed')));
  const on = new Set(r.targets.filter((x) => x.files && !x.blocked).map((x) => x.id)); const go = el('button', { class: 'go', onclick: () => doClean(r.id, [...on]) });
  const upd = () => { const b = r.targets.filter((x) => on.has(x.id)).reduce((s, x) => s + x.bytes, 0); go.textContent = on.size ? t('cleanBtn', { s: size(b) }) : t('nothing'); go.disabled = !on.size; }; upd();
  const D = { temp: 'tempD', crash: 'crashD', chrome: 'cacheD', edge: 'cacheD' };
  main.replaceChildren(el('p', {}, t('cleanNote')), el('div', {}, r.targets.map((x) => el('label', { class: 'row' }, el('input', { type: 'checkbox', checked: on.has(x.id), disabled: !x.files || !!x.blocked, onchange: (e) => { e.target.checked ? on.add(x.id) : on.delete(x.id); upd(); } }), el('div', {}, t(x.id), el('small', {}, `${t(D[x.id])} · ${t('files', { n: x.files })}`), x.blocked ? el('small', { class: 'warn' }, t('running')) : null, x.problems ? el('small', { class: 'warn' }, t('unread', { n: x.problems })) : null), el('b', {}, size(x.bytes))))), go);
}
async function doClean(scanId, ids) {
  working = true; main.replaceChildren(el('p', { role: 'status', id: 'prog' }, t('cleaning'))); let r; try { r = await call('clean', { scanId, ids }); } catch { r = { error: 1 }; } working = false;
  if (r.error) return cleanup(el('p', { class: 'bad', role: 'alert' }, t('failed')));
  const why = Object.entries(r.notDeleted); const n = why.reduce((s, [, c]) => s + c, 0); const known = ['IN_USE', 'CHANGED', 'ALREADY_GONE', 'OUTSIDE'];
  cleanup(el('div', { role: 'status' }, el('div', { class: 'big' }, t('freed', { s: size(r.freed) })), el('p', {}, t('deletedN', { n: r.deleted }), n ? el('span', {}, el('br'), t('notDel', { n }) + why.map(([c, k]) => `${t(known.includes(c) ? c : 'otherReason')} ${k}`).join(t('listSep'))) : null, r.mismatches ? el('span', { class: 'bad' }, el('br'), t('mismatch', { n: r.mismatches })) : null, ...r.skippedTargets.map((s) => el('span', {}, el('br'), `${t(s.id)}: ${t('APP_RUNNING')}`)))));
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
    check('hideIcons', 'hideIcons', 'hideIconsD', s.hideIcons), el('div', { class: 'row' }, el('div', {}, t('arrange'), el('small', {}, t('arrangeD'))), el('button', { class: 'sec', onclick: () => call('arrange') }, t('arrangeBtn'))), s.autostart === null ? null : check('autostart', 'autostart', 'autostartD', s.autostart),
    el('div', { class: 'row' }, el('div', {}, t('language')), el('select', { 'aria-label': t('language'), onchange: (e) => call('set', { key: 'lang', value: e.target.value }) }, LANGS.map((l) => [l.id, l.name]).map(([v, l]) => el('option', { value: v, selected: v === pickLang(lang) }, l))))),
    el('h2', {}, t('parts')), el('p', {}, t('partsD')), el('div', {}, check('showWeather', 'weather', null, s.showWeather), check('showClock', 'clock', null, s.showClock), check('showSysinfo', 'sysinfo', null, s.showSysinfo), check('showFx', 'fx', null, s.showFx), check('showDates', 'dates', null, s.showDates)), el('h2', {}, t('boxes')), el('p', {}, t('boxesD')), el('div', {}, (await call('boxList')).map((b) => el('label', { class: 'row' }, el('div', {}, b.title, el('small', {}, t('boxCount', { n: b.n }))), el('input', { type: 'checkbox', checked: !b.hideEmpty, onchange: async (e) => { await call('boxHideEmpty', { id: b.id, value: !e.target.checked }); } })))), el('h2', {}, t('folderView')), el('p', {}, t('folderBoxD')), el('button', { class: 'go', onclick: () => call('addFolderBox') }, t('newFolderBox')), updates(await call('updateState'))); main.scrollTop = top;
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
window.dfg.on((m) => { if (m.type === 'lang') { lang = m.lang; t = tr(lang); draw(); } if (m.type === 'settings' && tab === 'settings') settings(); if (m.type === 'update' && tab === 'settings') { const old = document.getElementById('update'); if (old) old.replaceWith(updates(m.view)); } if (m.type === 'tab' && !working && m.tab !== tab) { tab = m.tab; draw(); } if (m.type === 'clean') { const p = document.getElementById('prog'); if (p) p.textContent = `${t('cleaning')} ${m.n} / ${m.of}`; } });
draw();
