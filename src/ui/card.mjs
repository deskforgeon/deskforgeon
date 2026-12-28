import { el, call, wxIcon } from './dom.mjs';
import { tr, intlTag } from './i18n.mjs';
import { clockAt, diffText } from './clock.mjs';
import { places, sortable } from './places.mjs';
import { sysCard } from './sysinfo.mjs';
import { datesCard } from './dates.mjs';
import { todoList } from './notes.mjs';
import { toItems, toText } from '../core/notes.mjs';
import { line as fxLine, digits, RANGES } from '../core/fx.mjs';
const q = new URLSearchParams(location.search); const id = q.get('id'), kind = q.get('kind'); let lang = q.get('lang'); let t = tr(lang);
const root = document.getElementById('root'); const btn = (label, sign, f) => el('button', { title: label, 'aria-label': label, onclick: f }, sign);
function grip() { const g = el('div', { class: 'grip' }); g.onpointerdown = (e) => { g.setPointerCapture(e.pointerId); const x = e.screenX - innerWidth, y = e.screenY - innerHeight; let last = 0; g.onpointermove = (m) => { if (m.timeStamp - last < 16) return; last = m.timeStamp; call('resize', { id, w: m.screenX - x, h: m.screenY - y }); }; g.onpointerup = () => { g.onpointermove = null; }; }; return g; }
/** 锁定（用户 2026-12-18：防止鼠标误触移动）：锁上后卡片不能拖动、不能缩放；主进程那边也不许挪（setMovable、resize 不理） */
let locked = false; const LOCK = (on) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="${on ? 'M8 11V7a4 4 0 0 1 8 0v4' : 'M8 11V7a4 4 0 0 1 7.6-1.7'}"/></svg>`;
function lockBtn() { const b = el('button', { class: 'lock' }); const paint = () => { b.setAttribute('aria-pressed', String(locked)); b.title = t(locked ? 'unlockCard' : 'lockCard'); b.setAttribute('aria-label', b.title); b.replaceChildren(new DOMParser().parseFromString(LOCK(locked), 'image/svg+xml').documentElement); document.body.classList.toggle('locked', locked); };
  b.onclick = async () => { locked = await call('setLock', { id, on: !locked }); paint(); }; paint(); return b; }
/** 分组标签一行放不下时横向滚动（用户 2026-12-17 定的：标题一行、正好三排图标）；滚轮左右滚，右边渐隐表示还有 */
function strip(tabs) { const more = () => tabs.classList.toggle('more', tabs.scrollLeft + tabs.clientWidth < tabs.scrollWidth - 2); tabs.addEventListener('wheel', (e) => { if (!e.deltaY || tabs.scrollWidth <= tabs.clientWidth) return; e.preventDefault(); tabs.scrollLeft += e.deltaY; more(); }, { passive: false }); tabs.addEventListener('scroll', more); requestAnimationFrame(more); return tabs; }
const shown = (...kids) => { root.replaceChildren(...kids); const h = root.querySelector('.head'); if (h && !h.querySelector('.done')) h.append(lockBtn()); else document.body.classList.toggle('locked', locked); };

/** 标题、分组名就地改名。save(null) = 取消 */
function edit(node, value, save, max = 40, stem = false) { const i = el('input', { value, maxLength: max, class: max > 40 ? 'rn' : '', 'aria-label': t('rename') }); let off = false; const done = (v) => { if (off) return; off = true; save(v); }; i.onkeydown = (e) => { e.stopPropagation(); if (e.isComposing) return; if (e.key === 'Enter') done(i.value); if (e.key === 'Escape') done(null); }; i.onclick = i.ondblclick = i.onpointerdown = (e) => e.stopPropagation(); i.onblur = () => done(i.value); node.replaceWith(i); i.focus(); const dot = value.lastIndexOf('.'); if (stem && dot > 0) i.setSelectionRange(0, dot); else i.select(); } /* stem：和资源管理器一样，改文件名时先只选中扩展名前面的部分 */
/** 盒子只显示整排图标，不露半排：一排 85 = 图标格 83 + 间隔 2（style.css 的 .it、.grid） */
const ROW = 85; function fit() { const b = document.querySelector('.body.rows'); if (!b) return; const room = b.parentElement.clientHeight - b.previousElementSibling.offsetHeight; b.style.maxHeight = `${Math.max(1, Math.floor(room / ROW)) * ROW}px`; }
addEventListener('resize', fit);
const DRAG = 'application/x-dfg'; const sel = new Set(); let anchor = null, renaming = null, renamingItem = null, turn = 0, keys = null; addEventListener('keydown', (e) => keys?.(e));
/** 能接住拖来的图标的地方 */
let dragFrom = null, place = () => null; const dropOn = (node, f, files) => { node.addEventListener('dragover', (e) => { const ext = e.dataTransfer.types.includes('Files'); if (ext || e.dataTransfer.types.includes(DRAG)) { e.preventDefault(); e.stopPropagation(); if (ext) e.dataTransfer.dropEffect = dragFrom && dragFrom === place() ? 'link' : 'copy'; /* 绝不说 move：有的来源会以为我们搬走了、把原件删掉 */ node.classList.add('drop'); } }); node.addEventListener('dragleave', (e) => { if (!node.contains(e.relatedTarget)) node.classList.remove('drop'); }); node.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); node.classList.remove('drop'); const x = e.dataTransfer.getData(DRAG); if (x) { sel.clear(); f(JSON.parse(x)); } else if (e.dataTransfer.files.length) { sel.clear(); files([...e.dataTransfer.files]); } }); return node; };

async function box() {
  const my = ++turn; const d = await call('box', { id }); if (my !== turn) return; // 有更新的一次在画了
  const name = d.box.name; const isFolder = d.box.category === 'folder'; place = () => (isFolder ? id : 'desktop'); const shellIds = new Set(d.items.filter((i) => i.shell).map((i) => i.id)); const order = d.items.map((i) => i.id); for (const x of sel) if (!order.includes(x)) sel.delete(x);
  const pick = async (group) => { sel.clear(); await call('pickGroup', { id, group }); box(); };
  // 看全部时标题用来拖动卡片；看某个分组时点标题回到全部
  const title = d.active ? el('button', { class: 'name back', title: t('showAll'), onclick: () => pick(null) }, name, el('span', { class: 'n' }, String(d.total))) : el('span', { class: 'name' }, name, el('span', { class: 'n' }, String(d.total)));
  const rename = () => edit(title, name, async (v) => { if (v !== null) await call('renameBox', { id, title: v === d.box.auto ? '' : v }); box(); });
  const tabs = d.groups.map((g) => { const n = dropOn(el('button', { class: 'tab', 'aria-pressed': String(g.id === d.active), title: g.title, onclick: () => pick(g.id === d.active ? null : g.id), oncontextmenu: () => call('groupMenu', { id, group: g.id }) }, el('span', {}, g.title), el('span', { class: 'n' }, String(g.n))), (ids) => call('assign', { ids, box: id, group: g.id }), (fs) => window.dfg.drop(fs, { id, group: g.id })); n.dataset.g = g.id; return n; });
  const mark = () => { for (const n of grid.children) n.classList.toggle('sel', sel.has(n.dataset.id)); };
  const click = (e, x) => { // 和资源管理器一样：Ctrl 加减，Shift 连选
    if (e.shiftKey && anchor && order.includes(anchor)) { const [a, b] = [order.indexOf(anchor), order.indexOf(x)].sort((p, q) => p - q); if (!e.ctrlKey) sel.clear(); order.slice(a, b + 1).forEach((y) => sel.add(y)); } else { if (e.ctrlKey) { if (!sel.delete(x)) sel.add(x); } else { sel.clear(); sel.add(x); } anchor = x; } mark(); };
  const only = (x) => { if (!sel.has(x)) { sel.clear(); sel.add(x); anchor = x; mark(); } return order.filter((y) => sel.has(y)); };
  const grid = el('div', { class: 'grid' }, d.items.map((it) => { const open = async () => { const r = await call('openItem', { id: it.id }); if (r.error) { n.querySelector('span').textContent = t('openFailed'); setTimeout(box, 2500); } };
    const n = el('div', { class: 'it', tabIndex: 0, title: it.name, draggable: true, role: 'button', onclick: (e) => { e.stopPropagation(); click(e, it.id); }, ondblclick: open, oncontextmenu: (e) => { e.stopPropagation(); e.preventDefault(); call('itemMenu', { id: it.id, ids: only(it.id) }); }, ondragstart: (e) => { const ids = only(it.id); if (!ids.some((y) => shellIds.has(y))) { e.preventDefault(); call('dragOut', { ids }); return; } /* 真的文件用 Windows 的拖放，能拖到别的程序；「此电脑」这些不是文件，只能在盒子之间拖 */ e.dataTransfer.setData(DRAG, JSON.stringify(only(it.id))); e.dataTransfer.effectAllowed = 'move'; } }, it.icon ? el('img', { src: it.icon, alt: '' }) : el('div', { class: 'noicon' }), el('span', {}, it.name)); n.dataset.id = it.id; return n; }));
  // 快捷键挂在整个窗口上、对选中的项目起作用（2026-12-22 用户：Delete、Ctrl+C 没用了）。以前挂在每个图标上，盒子一重画焦点就丢，按了没反应
  const startRename = (x) => { const it = d.items.find((y) => y.id === x), n = [...grid.children].find((y) => y.dataset.id === x); if (!it || it.shell || !n) return; n.draggable = false; edit(n.querySelector('span'), it.name, async (v) => { if (v !== null && v.trim() !== it.name) await call('renameItem', { id: x, name: v }); box(); }, 255, !it.dir); };
  keys = (e) => { if (e.isComposing || e.target.closest?.('input, textarea')) return; const ids = order.filter((y) => sel.has(y)), c = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
    if (c && e.code === 'KeyA') { e.preventDefault(); order.forEach((y) => sel.add(y)); mark(); } else if (c && e.code === 'KeyV') { e.preventDefault(); call('paste', { id }); } else if (e.key === 'Escape') { sel.clear(); mark(); }
    else if (!ids.length) return; else if (e.key === 'Delete') { e.preventDefault(); call('deleteItems', { ids }); } else if (c && (e.code === 'KeyC' || e.code === 'KeyX')) { e.preventDefault(); call('clip', { ids, cut: e.code === 'KeyX' }); }
    else if (e.key === 'F2' && ids.length === 1) { e.preventDefault(); startRename(ids[0]); } else if (e.key === 'Enter' && e.altKey) { e.preventDefault(); call('properties', { ids }); }
    else if (e.key === 'Enter' && !e.target.closest?.('button')) { e.preventDefault(); for (const x of ids.slice(0, 15)) call('openItem', { id: x }); } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); call('itemMenu', { id: ids[0], ids }); } };
  const at = document.querySelector('.body')?.scrollTop || 0;
  const fp = isFolder && d.folder?.problem; const trouble = isFolder ? fp : d.problems; // 文件夹盒子只管自己的文件夹；桌面读不了的提示不放进来
  const body = el('div', { class: `body${d.items.length ? ' rows' : ''}`, onclick: () => { sel.clear(); mark(); }, oncontextmenu: (e) => { e.preventDefault(); sel.clear(); mark(); call('boxMenu', { id }); } }, trouble ? el('div', { class: 'msg' }, isFolder ? t(fp === 'ENOENT' ? 'folderMissing' : 'folderNoRead', { p: d.box.folder, code: fp }) : t('noDesktop')) : null,
    d.items.length ? grid : trouble ? null : el('div', { class: 'msg' }, t(d.active ? 'groupEmpty' : isFolder ? 'folderEmpty' : 'empty'), !isFolder && !d.total ? el('button', { class: 'lnk hideempty', title: t('boxHideEmptyD'), onclick: (e) => { e.stopPropagation(); call('boxHideEmpty', { id, value: true }); } }, t('boxHideEmpty')) : null), isFolder && d.folder?.more ? el('small', { class: 'more' }, t('folderMore', { n: d.total, m: d.folder.more })) : null);
  shown(dropOn(el('div', { class: `card${d.box.collapsed ? ' low' : ''}` },
    el('div', { class: 'head' }, title, strip(el('div', { class: 'tabs' }, tabs)), btn(t('newGroup'), '+', () => call('addGroup', { id })), btn(t('rename'), '✎', rename), isFolder ? btn(t('folderMenu'), '⋯', () => call('folderMenu', { id })) : null, btn(d.box.collapsed ? '▾' : '▴', d.box.collapsed ? '▾' : '▴', async () => { await call('collapse', { id }); box(); })), body, d.box.collapsed ? null : grip()), (ids) => call('assign', { ids, box: id, group: d.active ?? undefined }), (fs) => window.dfg.drop(fs, { id, group: d.active ?? undefined })));
  if (isFolder) { const h = root.querySelector('.head .name'); if (h) h.title = d.box.folder; root.querySelector('.card').classList.add('folderbox'); }
  fit(); body.scrollTop = at; mark();
  if (renamingItem) { const x = renamingItem; renamingItem = null; if (!sel.has(x)) { sel.clear(); sel.add(x); mark(); } startRename(x); }
  if (renaming) { const g = d.groups.find((x) => x.id === renaming), n = tabs.find((x) => x.dataset.g === renaming); renaming = null; if (n) edit(n, g.title, async (v) => { if (v !== null) await call('renameGroup', { id, group: g.id, title: v }); box(); }); }
}
const PAPER = ['rgba(252,232,160,.96)', 'rgba(203,232,214,.96)', 'rgba(206,224,244,.96)', 'rgba(246,212,203,.96)', 'rgba(236,236,230,.96)'];
async function note() {
  const n = await call('note', { id }); if (!n) return; let color = n.color; const list = n.kind === 'list';
  const err = el('div', { class: 'err', hidden: true, role: 'alert' }); const save = (a) => call('saveNote', { id, ...a }).then(() => { err.hidden = true; }, () => { err.textContent = t('failed'); err.hidden = false; });
  let main; if (list) main = todoList({ t, items: n.items || [], save }); else { main = el('textarea', { value: n.text, placeholder: t('notePh'), spellcheck: false, maxLength: 200000 }); main.oninput = () => save({ text: main.value }); }
  // 文字、清单来回切：文字每行一项，清单每项一行（☐ / ☑），不丢东西
  const flipKind = async () => { const x = await call('note', { id }); if (list) await save({ kind: 'text', text: toText(x.items || []) }); else await save({ kind: 'list', items: toItems(x.text) }); note(); };
  const card = el('div', { class: `card note${list ? ' todo-n' : ''}`, style: `--p:${PAPER[color]}` }, el('div', { class: 'head' }, el('span', { class: 'name' }, t(list ? 'todo' : 'note')), el('span', { class: 'sp' }), btn(t(list ? 'noteToText' : 'noteToList'), list ? '¶' : '☑', flipKind), btn('◐', '◐', () => { color = (color + 1) % PAPER.length; card.style.setProperty('--p', PAPER[color]); save({ color }); }), btn(t('newNote'), '+', () => call('newNote')), btn(t('delNote'), '×', () => call('deleteNote', { id }))), main, err, grip()); shown(card);
}
/** 每张卡片的设置只在自己这里：点 ⚙ 翻过来，点完成翻回去（用户 2026-12-17：全局设置页不该随组件变多而变长） */
/** 正常视图里按住片刻再拖就能排序（用户 2026-12-18：排时间要看得到时差，不必进设置） */
const HOLD = 350; const sortIn = (list, row, x, axis) => sortable(row, x.id, (to) => call('editList', { list, id: x.id, act: 'move', to }), { hold: HOLD, axis });
/** 设置里的时区行也写上现在几点、差几小时 */
const zoneLine = (z) => { const c = clockAt(z.tz, Date.now()); return { ...z, region: [c.time, c.diff ? t('hours', { d: diffText(c.diff) }) : null].filter(Boolean).join(' · ') }; };
let setting = false; const flip = (on) => { setting = on; draw(); };
function settingsView(key, list, rows) {
  shown(el('div', { class: 'card setting' }, el('div', { class: 'head' }, el('span', { class: 'name' }, `${t(key)} · ${t('settings')}`), el('span', { class: 'sp' }), el('button', { class: 'done', onclick: () => flip(false) }, t('done'))),
    el('div', { class: 'body' }, places({ t, lang, list, rows: list === 'zones' ? rows.map(zoneLine) : rows, redraw: () => draw() }), el('button', { class: 'hide', title: t('hideCardD'), onclick: () => call('set', { key: key === 'weather' ? 'showWeather' : 'showClock', value: false }) }, t('hideCard'))), grip()));
}
async function weather() {
  const my = ++turn; const d = await call('weather'); if (my !== turn) return; if (setting) return settingsView('weather', 'cities', d.cities); const x = d.data; let body;
  const pick = async (c) => { await call('pickCity', { id: c }); weather(); };
  const head = el('div', { class: 'head' }, d.cities.length > 1 ? el('div', { class: 'tabs' }, d.cities.map((c) => sortIn('cities', el(c.id === d.active ? 'span' : 'button', { class: 'tab', 'aria-pressed': c.id === d.active ? null : 'false', 'aria-current': c.id === d.active ? 'true' : null, title: `${c.name}\n${t('holdSort')}`, onclick: c.id === d.active ? null : () => pick(c.id) }, el('span', {}, c.name), el('span', { class: 'n' }, c.temp === null ? '–' : `${Math.round(c.temp)}°`)), c, 'x'))) : [el('span', { class: 'name' }, d.city?.name || t('weather')), el('span', { class: 'sp' })], btn(t('settings'), '⚙', () => flip(true)));
  const time = (ms) => new Date(ms).toLocaleString(intlTag(lang), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  if (!d.city) body = [el('div', { class: 'msg' }, el('button', { class: 'act', onclick: () => flip(true) }, t('setCity')))];
  else if (!x) body = [el('div', { class: 'msg' }, d.error ? [el('div', { role: 'alert' }, t('wxFail')), el('br'), el('button', { class: 'act', onclick: () => call('retryWeather') }, t('retry'))] : '…')];
  else body = [d.error ? el('div', { class: 'stale', role: 'alert' }, t('stale', { t: time(x.at) })) : null, el('div', { class: 'now' }, wxIcon(x.kind, t(x.kind)), el('b', {}, `${Math.round(x.temp)}°`), el('div', {}, t(x.kind), el('small', {}, `${t('humidity')} ${x.humidity}% · ${t('wind')} ${Math.round(x.wind)} km/h`))),
    el('div', { class: 'days' }, x.days.map((y, i) => el('div', {}, el('i', {}, i ? new Date(y.date + 'T12:00').toLocaleDateString(intlTag(lang), { weekday: 'short' }) : t('today')), wxIcon(y.kind, t(y.kind)), `${Math.round(y.max)}° `, el('i', {}, `${Math.round(y.min)}°`)))), el('button', { class: 'attr', onclick: () => call('attribution') }, t('wxAttr'))];
  shown(el('div', { class: 'card wx' }, head, el('div', { class: 'body' }, body), grip()));
}
let clockT;
async function clock() {
  const my = ++turn; const d = await call('clock'); if (my !== turn) return; clearTimeout(clockT); if (setting) return settingsView('clock', 'zones', d.zones); const loc = intlTag(lang); let last = '';
  const body = el('div', { class: 'body' }); const tick = () => {
    const now = Date.now(); const key = new Date(now).toString().slice(0, 21); if (key !== last && !body.classList.contains('sorting') && !body.classList.contains('held')) { last = key; /* 拖动排序时不重画，否则手里的行没了 */
      body.replaceChildren(...(d.zones.length ? d.zones.map((z) => { const c = clockAt(z.tz, now); const day = new Intl.DateTimeFormat(loc, { timeZone: z.tz || undefined, month: 'short', day: 'numeric', weekday: 'short' }).format(now);
        return sortIn('zones', el('div', { class: `zone${c.hour < 7 || c.hour >= 19 ? ' night' : ''}`, title: d.zones.length > 1 ? t('holdSort') : null }, el('div', {}, z.name, el('small', {}, [c.day ? t(c.day < 0 ? 'yesterday' : 'tomorrow') : null, day, c.diff ? t('hours', { d: diffText(c.diff) }) : null].filter(Boolean).join(' · '))), el('b', {}, c.time)), z, 'y'); }) : [el('div', { class: 'msg' }, t('noZone'))])); }
    clearTimeout(clockT); clockT = setTimeout(tick, Math.min(60020 - (now % 60000), 10000)); }; // 最多 10 秒看一次：睡眠唤醒、改系统时间后也能跟上
  shown(el('div', { class: 'card clock' }, el('div', { class: 'head' }, el('span', { class: 'name' }, t('clock')), el('span', { class: 'sp' }), btn(t('settings'), '⚙', () => flip(true))), body, grip())); tick();
}
let live = null; // 系统信息卡片每秒的读数直接交给它，不重画
async function sys() {
  const my = ++turn; const d = await call('sysinfo'); if (my !== turn) return;
  if (setting) { live = null; const opt = (v, label, on) => el('option', { value: v, selected: on }, label); const sel = (key, now, list) => el('select', { onchange: (e) => call('set', { key, value: e.target.value || null }) }, opt('', t('sysAuto'), !now), list.map((x) => opt(x.v, x.label, x.v === now)));
    return shown(el('div', { class: 'card setting' }, el('div', { class: 'head' }, el('span', { class: 'name' }, `${t('sysinfo')} · ${t('settings')}`), el('span', { class: 'sp' }), el('button', { class: 'done', onclick: () => flip(false) }, t('done'))),
      el('div', { class: 'body' }, el('label', { class: 'pickrow' }, t('sysGpuPick'), sel('sysGpu', d.gpu, (d.view?.gpus || []).map((g) => ({ v: g.luid, label: g.name })))), el('label', { class: 'pickrow' }, t('sysNetPick'), sel('sysNet', d.net, (d.view?.nets || []).map((n) => ({ v: n, label: n })))),
        el('p', { class: 'note-d' }, t('sysNoTemp')), el('button', { class: 'hide', title: t('hideCardD'), onclick: () => call('set', { key: 'showSysinfo', value: false }) }, t('hideCard'))), grip())); }
  const c = sysCard(t); live = c.update; c.update(d.view);
  shown(el('div', { class: 'card sysinfo' }, el('div', { class: 'head' }, el('span', { class: 'name' }, t('sysinfo')), el('span', { class: 'sp' }), btn(t('settings'), '⚙', () => flip(true))), el('div', { class: 'body' }, c.node), grip()));
}
/** 汇率（ECB 每日参考价）。一张卡片一个区间：7 天、30 天、半年、1 年；每行一个币对，鼠标停在走势线上显示那天的数 */
async function fxCard() {
  const my = ++turn; const d = await call('fx'); if (my !== turn) return; const loc = intlTag(lang); const names = new Intl.DisplayNames([loc], { type: 'currency' }); const nm = (c) => { try { return names.of(c); } catch { return c; } };
  const day = (s) => new Date(s + 'T12:00').toLocaleDateString(loc, { month: 'short', day: 'numeric' }); const num = (v) => v.toLocaleString(loc, { minimumFractionDigits: digits(v), maximumFractionDigits: digits(v) });
  if (setting) {
    const msg = el('small', { role: 'status' }); const opts = (on) => d.currencies.map((c) => el('option', { value: c, selected: c === on }, `${c} · ${nm(c)}`)); const b = el('select', { 'aria-label': t('fxBase') }, opts('USD')), q = el('select', { 'aria-label': t('fxQuote') }, opts('CNY'));
    const act = (x, a, sign) => el('button', { class: 'mini', type: 'button', title: t(a), 'aria-label': `${t(a)} ${x.base}/${x.quote}`, onclick: async () => { await call('editList', { list: 'pairs', id: x.id, act: a }); fxCard(); } }, sign);
    const list = el('div', { class: 'places' }, d.pairs.map((x, i) => sortable(el('div', { class: 'place', title: d.pairs.length > 1 ? t('dragSort') : null }, d.pairs.length > 1 ? el('span', { class: 'hd', 'aria-hidden': 'true' }, '⠿') : null, el('span', {}, `${x.base}/${x.quote}`, el('small', {}, `${nm(x.base)} → ${nm(x.quote)}`)), i ? act(x, 'up', '↑') : null, act(x, 'remove', '×')), x.id, (to) => call('editList', { list: 'pairs', id: x.id, act: 'move', to }).then(fxCard))));
    const add = el('form', { class: 'find fxadd', onsubmit: async (e) => { e.preventDefault(); const r = await call('addPair', { base: b.value, quote: q.value }); if (r.ok) fxCard(); else msg.textContent = t(r.error === 'LIMIT' ? 'limit' : 'fxBadPair'); } }, b, el('span', { 'aria-hidden': 'true' }, '→'), q, el('button', { class: 'act' }, t('add')));
    return shown(el('div', { class: 'card setting' }, el('div', { class: 'head' }, el('span', { class: 'name' }, `${t('fx')} · ${t('settings')}`), el('span', { class: 'sp' }), el('button', { class: 'done', onclick: () => flip(false) }, t('done'))),
      el('div', { class: 'body' }, d.currencies.length > 1 ? [add, msg] : el('small', {}, t('fxNoList')), list, el('p', { class: 'note-d' }, t('fxNote')), el('button', { class: 'hide', title: t('hideCardD'), onclick: () => call('set', { key: 'showFx', value: false }) }, t('hideCard'))), grip()));
  }
  const ranges = el('div', { class: 'tabs' }, Object.keys(RANGES).map((r) => el('button', { class: 'tab', 'aria-pressed': String(r === d.range), title: t('fxRangeD'), onclick: () => call('fxRange', { range: r }) }, t(`fxR${r}`))));
  const row = (p) => { if (p.value === null) return el('div', { class: 'fxrow' }, el('div', { class: 'fxl' }, el('b', {}, `${p.base}/${p.quote}`), el('small', {}, t('fxNone'))));
    const label = el('small', {}, p.date !== d.latest ? el('span', { class: 'old' }, day(p.date)) : `${nm(p.base)} → ${nm(p.quote)}`); const keep = [...label.childNodes];
    const vals = p.points.map((x) => x.v); const W = 120, H = 30; const svg = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg" class="fxline" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polyline points="${fxLine(vals, W, H)}"/></svg>`, 'image/svg+xml').documentElement;
    svg.setAttribute('aria-label', t('fxLow', { lo: num(p.min), hi: num(p.max) }));
    const wrap = el('div', { class: 'fxs', title: t('fxLow', { lo: num(p.min), hi: num(p.max) }), onpointermove: (e) => { if (!vals.length) return; const b = wrap.getBoundingClientRect(); const i = Math.max(0, Math.min(vals.length - 1, Math.round(((e.clientX - b.left) / b.width) * (vals.length - 1)))); label.replaceChildren(el('span', { class: 'at' }, `${day(p.points[i].d)}  ${num(vals[i])}`)); }, onpointerleave: () => label.replaceChildren(...keep) }, svg);
    const ch = p.change === null ? '' : `${p.change > 0 ? '▲' : p.change < 0 ? '▼' : ''}${Math.abs(p.change).toFixed(2)}%`;
    return sortIn('pairs', el('div', { class: 'fxrow', title: t('holdSort') }, el('div', { class: 'fxl' }, el('b', {}, `${p.base}/${p.quote}`), label), wrap, el('div', { class: 'fxv' }, el('b', {}, num(p.value)), el('small', { title: t('fxChgD') }, ch))), p, 'y'); };
  let body;
  if (!d.latest) body = el('div', { class: 'msg' }, d.error ? [el('div', { role: 'alert' }, t('fxFail')), el('br'), el('button', { class: 'act', onclick: () => call('retryFx') }, t('retry'))] : '…');
  else body = [d.error ? el('div', { class: 'stale', role: 'alert' }, t('fxStale', { d: day(d.latest) })) : null, el('div', { class: 'fxrows' }, d.pairs.map(row)),
    el('button', { class: 'attr', title: t('fxNote'), onclick: () => call('fxSource') }, t('fxAttr', { d: day(d.latest) }) + (d.pairs.some((p) => p.derived) ? ` · ${t('fxDerived')}` : ''))];
  shown(el('div', { class: 'card fx' }, el('div', { class: 'head' }, el('span', { class: 'name' }, t('fx')), ranges, btn(t('settings'), '⚙', () => flip(true))), el('div', { class: 'body' }, body), grip()));
}
/** 日子：卡片本身在 ui/dates.mjs；editing 记着设置页里正在改哪一条、表单填到哪了（重画时不丢） */
const editing = { id: null, form: null, view: null, anchor: null }; /* view、anchor：周、月视图看的是哪一页（翻页不存盘） */ async function dates() { const my = ++turn; const d = await call('dates'); if (my !== turn) return; datesCard({ t, lang, d, setting, editing, flip, shown, btn, grip, redraw: dates }); }
const draw = { box, note, weather, clock, sysinfo: sys, fx: fxCard, dates }[kind]; addEventListener('dragover', (e) => { e.preventDefault(); if (e.dataTransfer.types.includes('Files')) e.dataTransfer.dropEffect = 'none'; }); addEventListener('drop', (e) => e.preventDefault());
let later = false; addEventListener('sortend', () => { if (later) { later = false; draw(); } });
window.dfg.on((m) => { if (m.type === 'drag') { dragFrom = m.from; return; } if (m.type === 'sysinfo' && m.data) { live?.(m.data); return; } if (document.querySelector('.sorting, .held') && m.type !== 'lang') { later = true; return; } /* 拖动排序时先不重画，松手后补上 */ if (m.type === 'lang') { lang = m.lang; t = tr(lang); draw(); } else if (m.type === 'desktop' && kind === 'box' && !document.querySelector('.head input, input.rn')) draw(); else if (m.type === 'renameItem' && m.box === id) { renamingItem = m.item; draw(); } else if (m.type === kind && kind !== 'box') { if (!setting) draw(); } else if (m.type === 'rename' && m.box === id) { renaming = m.group; draw(); } });
call('cardLock', { id }).then((v) => { locked = !!v; draw(); });
