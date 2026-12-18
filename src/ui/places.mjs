// 卡片自己的设置：城市（时区）列表，可搜索添加、上移、删除。天气和世界时间共用。
import { el, call } from './dom.mjs';
import { findCities } from './clock.mjs';
import { cityName } from './i18n.mjs';
/** list：'cities' 或 'zones'；rows：现有的；redraw：改完重画；zones 先给内置城市，不联网也能加 */
export function places({ t, lang, list, rows, redraw }) {
  const zones = list === 'zones'; const add = (c) => (zones ? call('addZone', { zone: c.key ? { key: c.key } : { name: c.name, tz: c.tz } }) : call('addCity', { city: c }));
  const found = el('div', { role: 'status' }); const name = el('input', { placeholder: t('cityPh'), 'aria-label': t('cityPh'), maxLength: 80 });
  const pick = (c, text) => el('button', { class: 'pick', type: 'button', onclick: async () => { const r = await add(c); if (r.ok) redraw(); else found.textContent = t(r.error === 'LIMIT' ? 'limit' : 'failed'); } }, text);
  const find = async (e) => {
    e.preventDefault(); const v = name.value.trim(); if (!v) return; const mine = zones ? findCities(v).map((c) => pick(c, cityName(c.key, lang))) : []; const wait = el('small', {}, '…'); found.replaceChildren(...mine, wait);
    let r; try { r = await call('searchCity', { name: v }); } catch (x) { r = { error: String(x.message) }; } const net = r.error ? [] : r.list.filter((c) => !zones || c.tz).map((c) => pick(c, `${c.name}, ${c.region}`));
    wait.replaceWith(...(net.length ? net : r.error ? [el('small', { role: 'alert' }, `${t('searchFail')}: ${r.error}`)] : mine.length ? [] : [el('small', {}, t('noCity'))]));
  };
  const act = (x, a, sign) => el('button', { class: 'mini', type: 'button', title: t(a), 'aria-label': `${t(a)} ${x.name}`, onclick: async () => { await call('editList', { list, id: x.id, act: a }); redraw(); } }, sign);
  return [el('form', { class: 'find', onsubmit: find }, name, el('button', { class: 'act' }, t('search'))), found, ...rows.map((x, i) => el('div', { class: 'place' }, el('span', {}, x.name, x.region ? el('small', {}, x.region) : null), i ? act(x, 'up', '↑') : null, act(x, 'remove', '×')))];
}
