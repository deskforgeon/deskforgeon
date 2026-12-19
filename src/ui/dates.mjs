// 日子卡片（用户 2026-12-19）：正常视图是今天、第二历法、年度进度和按天数排好的列表；点一行或 ⚙ 翻到设置，在那里加、改、删。
import { el, call } from './dom.mjs';
import { intlTag } from './i18n.mjs';
import { toLunar, yearProgress, monthLen } from '../core/dates.mjs';

const ICON = { once: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z', yearly: 'M5 11h14v9H5zM3 8h18v3H3zM12 8v12M12 8c-2-4-6-3-5 0s5 0 5 0c0 0 4 3 5 0s-3-4-5 0', monthly: 'M4 6h16v14H4zM4 10h16M9 3v4M15 3v4', since: 'M4 17l5-5 4 4 7-8M15 8h5v5' };
const icon = (k) => { const s = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${ICON[k]}"/></svg>`, 'image/svg+xml').documentElement; s.setAttribute('aria-hidden', 'true'); return s; };

/** 农历日子的写法：中文「闰六月初一」，英文「leap 6th lunar month, day 1」 */
export const lunarText = (t, m, d, leap) => t('lunarFmt', { leap: leap ? t('lunarLeap') : '', m: t('lunarM').split(',')[m - 1], d: t('lunarD').split(',')[d - 1] });
/** 第二历法：auto 时中文用农历、别的语言不显示。农历用我们自己的表，其他历法用浏览器的 Intl（伊斯兰历、希伯来历、波斯历是按规则算的，Intl 可靠） */
export function second(t, lang, cal2, iso) {
  const c = cal2 === 'auto' ? (/^zh\b/.test(lang) ? 'chinese' : 'none') : cal2; if (c === 'none') return null;
  if (c === 'chinese') { const x = toLunar(iso); return x && lunarText(t, x.m, x.d, x.leap); }
  try { return new Intl.DateTimeFormat(`${intlTag(lang)}-u-ca-${c}`, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(iso + 'T00:00Z')); } catch { return null; }
}
const calName = (lang, c) => { try { return new Intl.DisplayNames([intlTag(lang)], { type: 'calendar' }).of(c); } catch { return c; } };

export function datesCard({ t, lang, d, setting, editing, flip, shown, btn, grip, redraw }) {
  const loc = intlTag(lang); const long = (iso) => new Date(iso + 'T12:00').toLocaleDateString(loc, { year: 'numeric', month: 'short', day: 'numeric', weekday: 'short' }); const short = (iso) => new Date(iso + 'T12:00').toLocaleDateString(loc, { month: 'short', day: 'numeric' });
  const today = d.today; if (setting) return shown(settings()); // settings() 也要用 today：先定义再翻面（曾因次序反了，设置页一打开就出错）
  const yp = yearProgress(today), cal = second(t, lang, d.cal2, today);
  const top = el('div', { class: 'dttop' }, el('span', {}, new Date(today + 'T12:00').toLocaleDateString(loc, { month: 'long', day: 'numeric', weekday: 'short' }), cal ? el('small', {}, ` · ${cal}`) : null),
    el('span', { class: 'yp', title: t('dtYearPct', { y: yp.year, p: yp.pct }) }, `${yp.year} · ${yp.pct}%`, el('i', {}, el('b', { style: `width:${yp.pct}%` }))));
  const sub = (r) => { const nth = r.n && r.kind === 'yearly' ? ` · ${t('dtYears', { n: r.n })}` : '';
    if (r.state === 'out') return t('dtOut'); if (r.kind === 'since') return `${long(r.date)} · ${t('dtNth', { n: Math.max(r.n, 0) })}`;
    if (r.kind === 'yearly' && r.cal === 'chinese') return `${lunarText(t, r.m, r.d, r.leap)} · ${short(r.date)}${nth}`;
    if (r.kind === 'monthly') return `${t('dtEveryMonth', { d: r.d })} · ${short(r.date)}`; return `${long(r.date)}${nth}`; };
  const right = (r) => { if (r.state === 'out') return null; if (r.state === 'today') return el('div', { class: 'dtv' }, el('b', {}, t('dtToday')));
    if (r.kind === 'since') return r.days > 0 ? el('div', { class: 'dtv' }, el('small', {}, t('dtFuture', { n: r.days }))) : el('div', { class: 'dtv' }, el('b', {}, String(r.n)), el('small', {}, t('dtSinceU')));
    if (r.state === 'past') return el('div', { class: 'dtv' }, el('b', {}, String(-r.days)), el('small', {}, t('dtAgo'))); return el('div', { class: 'dtv' }, el('b', {}, String(r.days)), el('small', {}, t(r.days === 1 ? 'dtLeft1' : 'dtLeft'))); };
  const row = (r) => el('button', { class: `dtrow ${r.state}`, title: `${t('dtEdit')} · ${r.name}`, onclick: () => { editing.id = r.id; flip(true); } }, el('span', { class: 'ic' }, icon(r.kind)), el('div', { class: 'dtl' }, el('b', {}, r.name), el('small', {}, sub(r))), right(r));
  const body = d.rows.length ? el('div', { class: 'dtrows' }, d.rows.map(row)) : el('div', { class: 'msg' }, t('dtEmpty'));
  return shown(el('div', { class: 'card dates' }, el('div', { class: 'head' }, el('span', { class: 'name' }, t('dates')), el('span', { class: 'sp' }), btn(t('settings'), '⚙', () => { editing.id = null; flip(true); })), top, el('div', { class: 'body' }, body), grip()));

  function settings() {
    const it = d.items.find((x) => x.id === editing.id) || null; const f = editing.form && editing.form.id === (it?.id ?? null) ? editing.form : (editing.form = it ? { ...it } : { id: null, name: '', kind: 'yearly', cal: 'gregory', m: Number(today.slice(5, 7)), d: Number(today.slice(8, 10)), leap: false, y: '', date: today, lead: 3, notify: true });
    const msg = el('small', { role: 'status', class: 'dtmsg' }); const opt = (v, label, on) => el('option', { value: String(v), selected: String(v) === String(on) }, label);
    const sel = (label, key, opts, cls = '') => el('label', { class: `pickrow ${cls}` }, label, el('select', { 'aria-label': label, onchange: (e) => { f[key] = e.target.value; if (key === 'kind' || key === 'cal' || key === 'm') redraw(); } }, opts));
    const nums = (a, b, fmt = String) => Array.from({ length: b - a + 1 }, (_, i) => a + i).map((n) => [n, fmt(n)]);
    const name = el('input', { value: f.name, maxLength: 60, placeholder: t('dtNamePh'), 'aria-label': t('dtName'), oninput: (e) => { f.name = e.target.value; } });
    const fields = [el('label', { class: 'pickrow wide' }, t('dtName'), name), sel(t('dtKind'), 'kind', ['yearly', 'once', 'monthly', 'since'].map((k) => opt(k, t({ once: 'dtOnce', yearly: 'dtYearly', monthly: 'dtMonthly', since: 'dtSince' }[k]), f.kind)))];
    if (f.kind === 'once' || f.kind === 'since') fields.push(el('label', { class: 'pickrow' }, t('dtDate'), el('input', { type: 'date', value: f.date, 'aria-label': t('dtDate'), oninput: (e) => { f.date = e.target.value; } })));
    if (f.kind === 'monthly') fields.push(sel(t('dtDay'), 'd', nums(1, 31).map(([v, l]) => opt(v, l, f.d))));
    if (f.kind === 'yearly') { const lunar = f.cal === 'chinese'; const M = lunar ? t('lunarM').split(',') : null, D = lunar ? t('lunarD').split(',') : null;
      fields.push(sel(t('dtCal'), 'cal', [opt('gregory', t('dtCalG'), f.cal), opt('chinese', t('dtCalC'), f.cal)]));
      const monthName = (n) => (lunar ? M[n - 1] : new Date(2024, n - 1, 1).toLocaleDateString(loc, { month: 'long' }));
      fields.push(sel(t('dtMonth'), 'm', nums(1, 12).map(([v]) => opt(v, monthName(v), f.m))), sel(t('dtDay'), 'd', nums(1, lunar ? 30 : monthLen(2024, Number(f.m))).map(([v]) => opt(v, lunar ? D[v - 1] : String(v), Math.min(Number(f.d), lunar ? 30 : monthLen(2024, Number(f.m)))))));
      if (lunar) fields.push(el('label', { class: 'chk' }, el('input', { type: 'checkbox', checked: !!f.leap, onchange: (e) => { f.leap = e.target.checked; } }), t('dtLeap')));
      fields.push(el('label', { class: 'pickrow' }, t('dtYear'), el('input', { type: 'number', min: 1900, max: Number(today.slice(0, 4)), value: f.y ?? '', 'aria-label': t('dtYear'), oninput: (e) => { f.y = e.target.value; } }))); }
    if (f.kind !== 'since') { fields.push(sel(t('dtLead'), 'lead', [0, 1, 3, 7, 14, 30].map((n) => opt(n, n ? t('dtLeadN', { n }) : t('dtLead0'), f.lead))));
      fields.push(el('label', { class: 'chk' }, el('input', { type: 'checkbox', checked: f.notify !== false, disabled: !d.notify, onchange: (e) => { f.notify = e.target.checked; } }), t('dtNotifyOne'))); }
    const save = async (e) => { e.preventDefault(); const x = { ...f, m: Number(f.m), d: Number(f.d), lead: Number(f.lead), y: f.y === '' || f.y === null ? null : Number(f.y) }; const r = await call('saveDate', { item: x }).catch(() => ({ ok: false, error: 'BAD_ARG' }));
      if (r.ok) { editing.id = null; editing.form = null; redraw(); } else msg.textContent = r.error === 'LIMIT' ? t('limit') : `${t('dtName')} / ${t('dtDate')}?`; };
    const form = el('form', { class: 'dtform', onsubmit: save }, el('div', { class: 'dtfields' }, fields), el('div', { class: 'dtbtns' }, el('button', { class: 'act', type: 'submit' }, it ? t('dtSave') : t('add')),
      it ? el('button', { type: 'button', class: 'lnk', onclick: () => { editing.id = null; editing.form = null; redraw(); } }, t('dtCancel')) : null,
      it ? el('button', { type: 'button', class: 'lnk danger', onclick: async () => { await call('removeDate', { id: it.id }); editing.id = null; editing.form = null; redraw(); } }, t('dtDelete')) : null), msg);
    const list = el('div', { class: 'places' }, d.items.map((x) => el('div', { class: `place${x.id === editing.id ? ' on' : ''}` }, el('span', { class: 'ic' }, icon(x.kind)), el('span', {}, x.name),
      el('button', { class: 'mini', type: 'button', title: t('dtEdit'), 'aria-label': `${t('dtEdit')} ${x.name}`, onclick: () => { editing.id = x.id; editing.form = null; redraw(); } }, '✎'),
      el('button', { class: 'mini', type: 'button', title: t('dtDelete'), 'aria-label': `${t('dtDelete')} ${x.name}`, onclick: async () => { await call('removeDate', { id: x.id }); if (editing.id === x.id) { editing.id = null; editing.form = null; } redraw(); } }, '×'))));
    const cal2 = el('label', { class: 'pickrow' }, t('dtCal2'), el('select', { 'aria-label': t('dtCal2'), onchange: (e) => call('set', { key: 'datesCal2', value: e.target.value }).then(redraw) },
      ['auto', 'none', 'chinese', 'islamic-umalqura', 'hebrew', 'persian'].map((c) => opt(c, c === 'auto' ? t('dtCal2Auto') : c === 'none' ? t('dtCal2None') : c === 'chinese' ? t('dtCalC') : calName(lang, c), d.cal2))));
    const notify = el('label', { class: 'chk' }, el('input', { type: 'checkbox', checked: d.notify, onchange: (e) => call('set', { key: 'datesNotify', value: e.target.checked }).then(redraw) }), t('dtNotify'));
    return el('div', { class: 'card setting dates' }, el('div', { class: 'head' }, el('span', { class: 'name' }, `${t('dates')} · ${it ? t('dtEdit') : t('dtNew')}`), el('span', { class: 'sp' }), el('button', { class: 'done', onclick: () => { editing.id = null; editing.form = null; flip(false); } }, t('done'))),
      el('div', { class: 'body' }, form, list, el('h3', {}, t('settings')), notify, el('p', { class: 'note-d' }, t('dtNotifyD')), cal2, el('p', { class: 'note-d' }, t('dtRules', { a: d.range.from.slice(0, 4), b: d.range.to.slice(0, 4) })), el('p', { class: 'note-d' }, t('dtLocal')),
        el('button', { class: 'hide', title: t('hideCardD'), onclick: () => call('set', { key: 'showDates', value: false }) }, t('hideCard'))), grip());
  }
}
