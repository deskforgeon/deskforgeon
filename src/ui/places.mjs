// 卡片自己的设置：城市（时区）列表，可搜索添加、拖动排序（键盘用上移）、删除。天气和世界时间共用。
import { el, call } from './dom.mjs';
import { findCities } from './clock.mjs';
import { cityName } from './i18n.mjs';
/** list：'cities' 或 'zones'；rows：现有的；redraw：改完重画；zones 先给内置城市，不联网也能加 */
export function places({ t, lang, list, rows, redraw }) {
  const zones = list === 'zones'; const add = (c) => (zones ? call('addZone', { zone: c.key ? { key: c.key } : { name: c.name, tz: c.tz } }) : call('addCity', { city: c }));
  const found = el('div', { role: 'status' }); const name = el('input', { placeholder: t('cityPh'), 'aria-label': t('cityPh'), maxLength: 80 });
  // 内置的（不联网就有）和联网搜来的分开配色，各带一个说明来源的小标签
  const pick = (c, mine, text, region) => el('button', { class: `pick ${mine ? 'mine' : 'net'}`, type: 'button', onclick: async () => { const r = await add(c); if (r.ok) redraw(); else found.textContent = t(r.error === 'LIMIT' ? 'limit' : 'failed'); } }, el('span', {}, text, region ? el('small', {}, region) : null), el('i', {}, t(mine ? 'builtIn' : 'online')));
  const find = async (e) => {
    e.preventDefault(); const v = name.value.trim(); if (!v) return; const mine = zones ? findCities(v).map((c) => pick(c, true, cityName(c.key, lang))) : []; const wait = el('small', {}, '…'); found.replaceChildren(...mine, wait);
    let r; try { r = await call('searchCity', { name: v }); } catch (x) { r = { error: String(x.message) }; } const net = r.error ? [] : r.list.filter((c) => !zones || c.tz).map((c) => pick(c, false, c.name, c.region));
    wait.replaceWith(...(net.length ? net : r.error ? [el('small', { role: 'alert' }, `${t('searchFail')}: ${r.error}`)] : mine.length ? [] : [el('small', {}, t('noCity'))]));
  };
  const act = (x, a, sign) => el('button', { class: 'mini', type: 'button', title: t(a), 'aria-label': `${t(a)} ${x.name}`, onclick: async () => { await call('editList', { list, id: x.id, act: a }); redraw(); } }, sign);
  const sorted = el('div', { class: 'places' }, rows.map((x, i) => sortable(el('div', { class: 'place', title: rows.length > 1 ? t('dragSort') : null }, rows.length > 1 ? el('span', { class: 'hd', 'aria-hidden': 'true' }, '⠿') : null, el('span', {}, x.name, x.region ? el('small', {}, x.region) : null), i ? act(x, 'up', '↑') : null, act(x, 'remove', '×')), x.id, (to) => call('editList', { list, id: x.id, act: 'move', to }).then(redraw))));
  return [el('form', { class: 'find', onsubmit: find }, name, el('button', { class: 'act' }, t('search'))), found, sorted];
}
/** 拖动排序：拖的时候就跟着换位，松手才存；动不到 4 像素算点击，不排序。
 * hold：先按住不动这么多毫秒才进入拖动（正常视图用：那里点一下另有用处，用户 2026-12-18 要「按住一会」就能拖）；
 * 拖过之后吞掉松手带出的那次点击。axis：'y' 上下排的行，'x' 横排（可换行）的标签。
 * 指针捕获和监听挂在父元素上，不挂在行上：行在 DOM 里一挪，挂在它身上的捕获就丢了，松手收不到。
 * 按住和拖动中父元素带 .held / .sorting，卡片据此暂不重画；结束时发 window 的 'sortend' 事件 */
export function sortable(row, id, save, { hold = 0, axis = 'y' } = {}) {
  row.dataset.id = id;
  const before = (m, n) => { const b = n.getBoundingClientRect(); return axis === 'y' ? m.clientY < b.top + b.height / 2 : m.clientY < b.top || (m.clientY <= b.bottom && m.clientX < b.left + b.width / 2); };
  row.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || (!hold && e.target.closest('button'))) return; const box = row.parentElement, x0 = e.clientX, y0 = e.clientY, from = [...box.children].indexOf(row); let on = false, off = false, fin = false, timer = 0;
    const grab = () => { try { box.setPointerCapture(e.pointerId); } catch { /* 合成的事件没有真指针 */ } };
    if (!hold) grab(); // 要按住的，等真开始排序再捕获：捕获后松手的 click 落在 box 上，按钮（天气的城市标签）就点不动了
    const start = () => { on = true; if (hold) grab(); row.classList.add('moving'); box.classList.add('sorting'); };
    if (hold) { timer = setTimeout(start, hold); box.classList.add('held'); } // 按住等待期间也不许重画（时钟整分钟会重画，按着的行会被换掉）
    const move = (m) => {
      if (off) return; const far = Math.hypot(m.clientX - x0, m.clientY - y0) >= 4;
      if (!on) { if (!far) return; if (hold) { off = true; clearTimeout(timer); return; } start(); } // 没按够就动了：当普通的点按或拖窗，不排序
      const next = [...box.children].find((n) => n !== row && before(m, n));
      if (next) { if (row.nextElementSibling !== next) box.insertBefore(row, next); } else if (box.lastElementChild !== row) box.append(row);
    };
    const end = (u) => { if (fin) return; fin = true; clearTimeout(timer); box.removeEventListener('pointermove', move); box.removeEventListener('pointerup', end); box.removeEventListener('pointercancel', end); row.classList.remove('moving'); box.classList.remove('sorting', 'held'); if (!on) { if (hold) dispatchEvent(new Event('sortend')); return; }
      const eat = (c) => { c.stopPropagation(); c.preventDefault(); }; addEventListener('click', eat, true); setTimeout(() => { removeEventListener('click', eat, true); dispatchEvent(new Event('sortend')); }, 0); // 只吞松手这一下的点击
      const to = [...box.children].indexOf(row); if (u.type === 'pointercancel' || to === from) { const rest = [...box.children].filter((n) => n !== row); box.insertBefore(row, rest[from] || null); return; } save(to); };
    box.addEventListener('pointermove', move); box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
    if (hold) box.addEventListener('pointerleave', (l) => { if (!on) end(l); }, { once: true }); // 没捕获时移出去松手，box 收不到 pointerup
  });
  return row;
}
