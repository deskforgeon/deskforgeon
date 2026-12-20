// 日子卡片（用户 2026-12-19）：三种视图——列表（今天、第二历法、年度进度和按天数排好的列表）、周、月（节假日、农历、节气）；点一行、一件事或 ⚙ 翻到设置，在那里加、改、删。
import { el, call } from './dom.mjs';
import { intlTag } from './i18n.mjs';
import { toLunar, yearProgress, monthLen, between, solarTerm, lunarFestival, dayNum, isoOf, REMINDS } from '../core/dates.mjs';
import { holidays, holKey } from '../core/holidays.mjs';

const ICON = { once: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z', yearly: 'M5 11h14v9H5zM3 8h18v3H3zM12 8v12M12 8c-2-4-6-3-5 0s5 0 5 0c0 0 4 3 5 0s-3-4-5 0', monthly: 'M4 6h16v14H4zM4 10h16M9 3v4M15 3v4', weekly: 'M4 6h16v14H4zM4 10h16M8 15h2M12 15h2M16 15h2', since: 'M4 17l5-5 4 4 7-8M15 8h5v5' };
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

const wdOf = (iso) => (dayNum(iso) + 4) % 7; // 0 周日
const addDays = (iso, n) => isoOf(dayNum(iso) + n);

/** 月视图的悬停提示：日期、节假日一行行写，当天的事项带红点。放在卡片窗口里，靠近格子、不出界 */
let tipEl = null;
function hideTip() { if (tipEl) tipEl.hidden = true; }
function showTip(c) {
  if (!tipEl) { tipEl = el('div', { class: 'mtip', role: 'tooltip' }); document.body.append(tipEl); }
  const head = (c.dataset.tip || '').split('\n').filter(Boolean), evs = (c.dataset.ev || '').split('\n').filter(Boolean);
  tipEl.replaceChildren(...head.map((l, i) => el(i ? 'div' : 'b', {}, l)), ...evs.map((l) => el('div', { class: 'ev' }, el('i'), l))); tipEl.hidden = false;
  const r = c.getBoundingClientRect(), w = tipEl.offsetWidth, h = tipEl.offsetHeight, W = window.innerWidth, H = window.innerHeight;
  const below = r.bottom + 4 + h <= H - 4, top = below ? r.bottom + 4 : Math.max(4, r.top - 4 - h);
  tipEl.style.left = `${Math.max(4, Math.min(W - w - 4, r.left + r.width / 2 - w / 2))}px`; tipEl.style.top = `${top}px`;
}
export function datesCard({ t, lang, d, setting, editing, flip, shown, btn, grip, redraw }) {
  const loc = intlTag(lang); const wdName = (w, style = 'short') => new Date(Date.UTC(2023, 0, 1 + w)).toLocaleDateString(loc, { weekday: style, timeZone: 'UTC' }); const long = (iso) => new Date(iso + 'T12:00').toLocaleDateString(loc, { year: 'numeric', month: 'short', day: 'numeric', weekday: 'short' }); const short = (iso) => new Date(iso + 'T12:00').toLocaleDateString(loc, { month: 'short', day: 'numeric' });
  const today = d.today; if (setting) return shown(settings()); // settings() 也要用 today：先定义再翻面（曾因次序反了，设置页一打开就出错）
  const yp = yearProgress(today), cal = second(t, lang, d.cal2, today);
  const top = el('div', { class: 'dttop' }, el('span', {}, new Date(today + 'T12:00').toLocaleDateString(loc, { month: 'long', day: 'numeric', weekday: 'short' }), cal ? el('small', {}, ` · ${cal}`) : null),
    el('span', { class: 'yp', title: t('dtYearPct', { y: yp.year, p: yp.pct }) }, `${yp.year} · ${yp.pct}%`, el('i', {}, el('b', { style: `width:${yp.pct}%` }))));
  const sub = (r) => { const nth = r.n && r.kind === 'yearly' ? ` · ${t('dtYears', { n: r.n })}` : '';
    if (r.state === 'out') return t('dtOut'); if (r.kind === 'since') return `${long(r.date)} · ${t('dtNth', { n: Math.max(r.n, 0) })}`;
    if (r.kind === 'yearly' && r.cal === 'chinese') return `${lunarText(t, r.m, r.d, r.leap)} · ${short(r.date)}${nth}`;
    const at = r.time ? ` · ${r.time}` : '';
    if (r.kind === 'weekly') return `${t('dtEveryWeek', { d: r.wd.map((w) => wdName(w)).join(t('dtWeekSep')) })}${at} · ${short(r.date)}`;
    if (r.kind === 'monthly') return `${t('dtEveryMonth', { d: r.d })}${at} · ${short(r.date)}`; return `${long(r.date)}${at}${nth}`; };
  const right = (r) => { if (r.state === 'out') return null; if (r.state === 'today') return el('div', { class: 'dtv' }, el('b', {}, t('dtToday')));
    if (r.kind === 'since') return r.days > 0 ? el('div', { class: 'dtv' }, el('small', {}, t('dtFuture', { n: r.days }))) : el('div', { class: 'dtv' }, el('b', {}, String(r.n)), el('small', {}, t('dtSinceU')));
    if (r.state === 'past') return el('div', { class: 'dtv' }, el('b', {}, String(-r.days)), el('small', {}, t('dtAgo'))); return el('div', { class: 'dtv' }, el('b', {}, String(r.days)), el('small', {}, t(r.days === 1 ? 'dtLeft1' : 'dtLeft'))); };
  const row = (r) => el('button', { class: `dtrow ${r.state}`, title: `${t('dtEdit')} · ${r.name}`, onclick: () => { editing.id = r.id; flip(true); } }, el('span', { class: 'ic' }, icon(r.kind)), el('div', { class: 'dtl' }, el('b', {}, r.name), el('small', {}, sub(r))), right(r));
  const view = editing.view || d.view || 'list'; const anchor = editing.anchor || today;
  const pickView = (v) => { editing.view = v; editing.anchor = null; call('set', { key: 'datesView', value: v }); redraw(); };
  const tabs = el('div', { class: 'tabs' }, [['list', 'dtViewList'], ['week', 'dtViewWeek'], ['month', 'dtViewMonth']].map(([v, k]) => el('button', { class: 'tab', 'aria-pressed': String(v === view), onclick: () => pickView(v) }, t(k))));
  const head = el('div', { class: 'head' }, el('span', { class: 'name' }, t('dates')), tabs, btn(t('settings'), '⚙', () => { editing.id = null; editing.form = null; flip(true); }));
  if (view === 'list') { const body = d.rows.length ? el('div', { class: 'dtrows' }, d.rows.map(row)) : el('div', { class: 'msg' }, t('dtEmpty'));
    return shown(el('div', { class: 'card dates' }, head, top, el('div', { class: 'body' }, body), grip())); }

  // ---- 周、月 ----
  const chinese = (d.cal2 === 'auto' ? /^zh\b/.test(lang) : d.cal2 === 'chinese') && !!toLunar(today);
  const terms = t('solarTerms').split(',');
  const newOn = (iso) => { editing.id = null; editing.form = { id: null, name: '', kind: 'once', cal: 'gregory', m: Number(iso.slice(5, 7)), d: Number(iso.slice(8, 10)), leap: false, y: '', date: iso, lead: 0, notify: true, time: '', remind: 15, wd: [wdOf(iso)] }; flip(true); };
  const edit = (id) => { editing.id = id; editing.form = null; flip(true); };
  /** 一天的说明：节假日（第一天写名字）、调休上班、农历节日、节气、农历日 */
  function info(iso, hol, every = false) { const hs = hol.get(iso) || []; const off = hs.find((h) => h.off), work = hs.find((h) => h.work); const name = (h) => t(holKey(d.region, h.id)) + (h.observed ? t('holObserved') : '');
    const prevSame = off && (hol.get(addDays(iso, -1)) || []).some((h) => h.off && h.id === off.id && !h.observed && !off.observed);
    const tips = hs.map((h) => (h.work ? t('holWorkT', { h: t(holKey(d.region, h.id)) }) : name(h)));
    let line = null, cls = ''; if (off && (every || !prevSame)) { /* 月视图格子小，连着放假只在第一天写名字；周视图每天都写 */ line = name(off); cls = 'h'; }
    const f = chinese ? lunarFestival(iso) : null, st = chinese ? solarTerm(iso) : null, lu = chinese ? toLunar(iso) : null;
    if (f) tips.push(t(`fest_${f}`)); if (st !== null) tips.push(terms[st]); if (lu) tips.push(lunarText(t, lu.m, lu.d, lu.leap));
    if (!line && f) { line = t(`fest_${f}`); cls = 'ft'; } if (!line && st !== null) { line = terms[st]; cls = 'ft'; }
    if (!line && lu) line = lu.d === 1 ? (lu.leap ? t('lunarLeap') : '') + t('lunarM').split(',')[lu.m - 1] : t('lunarD').split(',')[lu.d - 1];
    return { off: !!off, work: !!work, line, cls, tips }; }
  const evTitle = (e) => `${e.time ? e.time + ' ' : ''}${e.name}${e.n && e.kind === 'since' ? ` · ${t('dtNth', { n: e.n })}` : e.n ? ` · ${t('dtYears', { n: e.n })}` : ''}`;
  const pageStart = view === 'month' ? (() => { const first = anchor.slice(0, 8) + '01'; return addDays(first, -((wdOf(first) - d.firstDay + 7) % 7)); })() : addDays(anchor, -((wdOf(anchor) - d.firstDay + 7) % 7));
  const days = view === 'month' ? Math.ceil(((dayNum(anchor.slice(0, 8) + '01') - dayNum(pageStart)) + monthLen(Number(anchor.slice(0, 4)), Number(anchor.slice(5, 7)))) / 7) * 7 : 7;
  const pageEnd = addDays(pageStart, days - 1); const hol = holidays(d.region, addDays(pageStart, -1), pageEnd); const evs = between(d.items, pageStart, pageEnd);
  const on = (iso) => evs.filter((e) => e.date === iso);
  const move = (k) => { const [y, m, dd] = anchor.split('-').map(Number); editing.anchor = view === 'month' ? (() => { const n = new Date(Date.UTC(y, m - 1 + k, 1)); return n.toISOString().slice(0, 10); })() : addDays(anchor, 7 * k); redraw(); };
  const hasToday = today >= pageStart && today <= pageEnd && (view !== 'month' || today.slice(0, 7) === anchor.slice(0, 7));
  const label = view === 'month' ? new Date(anchor.slice(0, 8) + '15T12:00').toLocaleDateString(loc, { year: 'numeric', month: 'long' }) : new Intl.DateTimeFormat(loc, { month: 'short', day: 'numeric' }).formatRange(new Date(pageStart + 'T12:00'), new Date(pageEnd + 'T12:00'));
  const nav = el('div', { class: 'dtnav' }, el('button', { class: 'mini', title: t('dtPrev'), 'aria-label': t('dtPrev'), onclick: () => move(-1) }, '‹'), el('b', {}, label), el('button', { class: 'mini', title: t('dtNext'), 'aria-label': t('dtNext'), onclick: () => move(1) }, '›'),
    el('span', { class: 'sp' }), hasToday ? null : el('button', { class: 'lnk', onclick: () => { editing.anchor = null; redraw(); } }, t('dtGoToday')));
  let body;
  if (view === 'month') {
    const cells = [...Array(7)].map((_, i) => el('span', { class: 'wdh' }, wdName((d.firstDay + i) % 7, 'narrow')));
    for (let i = 0; i < days; i++) { const iso = addDays(pageStart, i), x = info(iso, hol), es = on(iso), w = wdOf(iso);
      const cls = ['mc', iso.slice(0, 7) !== anchor.slice(0, 7) ? 'other' : '', iso === today ? 'today' : '', w === 0 || w === 6 ? 'we' : '', x.off ? 'off' : '', x.work ? 'work' : ''].filter(Boolean).join(' ');
      cells.push(el('button', { class: cls + (es.length ? ' has' : ''), 'data-tip': [new Date(iso + 'T12:00').toLocaleDateString(loc, { dateStyle: 'full' }), ...x.tips].join('\n'), 'data-ev': es.map(evTitle).join('\n'), 'aria-label': [new Date(iso + 'T12:00').toLocaleDateString(loc, { dateStyle: 'full' }), ...x.tips, ...es.map(evTitle)].join(', '), 'data-date': iso, onclick: () => { editing.view = 'week'; editing.anchor = iso; call('set', { key: 'datesView', value: 'week' }); redraw(); } },
        el('b', {}, String(Number(iso.slice(8)))), x.line ? el('small', { class: x.cls }, x.line) : null, d.region !== 'CN' ? null : x.off ? el('i', { class: 'bd' }, t('holOff')) : x.work ? el('i', { class: 'bd' }, t('holWork')) : null, // 「休」「班」是中国的习惯（调休）；别的地区只用颜色
        es.length ? el('span', { class: 'dots' }, es.slice(0, 3).map(() => el('i'))) : null)); }
    body = el('div', { class: 'mgrid', style: `grid-template-rows:auto repeat(${days / 7},1fr)`, onpointerover: (e) => { const c = e.target.closest?.('.mc'); if (c) showTip(c); else hideTip(); }, onpointerleave: hideTip }, cells); // 自己画的提示：卡片窗口不在前台时，系统的 title 提示常常不出来（用户 2026-12-20：月视图要有标记、鼠标过去有提示）
  } else {
    body = el('div', { class: 'wk' }, [...Array(7)].map((_, i) => { const iso = addDays(pageStart, i), x = info(iso, hol, true), es = on(iso);
      return el('div', { class: `wkr${iso === today ? ' today' : ''}${iso === anchor && iso !== today ? ' sel' : ''}${x.off ? ' off' : ''}`, 'data-date': iso, title: t('dtNewOn', { d: short(iso) }), onclick: (e) => { if (e.target.closest('button')) return; newOn(iso); } },
        el('div', { class: 'wkd' }, el('b', {}, `${wdName(wdOf(iso))} ${Number(iso.slice(8))}`), x.line || x.work ? el('small', { class: x.cls }, [x.work ? t('holWork') : null, x.line].filter(Boolean).join(' · ')) : null),
        el('div', { class: 'wke' }, es.length ? es.map((e) => el('button', { class: `ev ${e.kind}`, title: evTitle(e), onclick: () => edit(e.id) }, e.time ? el('b', {}, e.time) : null, e.name)) : null)); }));
  }
  return shown(el('div', { class: `card dates ${view}` }, head, nav, el('div', { class: 'body' }, body), grip()));

  function settings() {
    const it = d.items.find((x) => x.id === editing.id) || null; const f = editing.form && editing.form.id === (it?.id ?? null) ? editing.form : (editing.form = it ? { time: '', remind: 15, wd: [wdOf(today)], ...it } : { id: null, name: '', kind: 'yearly', cal: 'gregory', m: Number(today.slice(5, 7)), d: Number(today.slice(8, 10)), leap: false, y: '', date: today, lead: 3, notify: true, time: '', remind: 15, wd: [wdOf(today)] });
    const msg = el('small', { role: 'status', class: 'dtmsg' }); const opt = (v, label, on) => el('option', { value: String(v), selected: String(v) === String(on) }, label);
    const sel = (label, key, opts, cls = '') => el('label', { class: `pickrow ${cls}` }, label, el('select', { 'aria-label': label, onchange: (e) => { f[key] = e.target.value; if (key === 'kind' || key === 'cal' || key === 'm') redraw(); } }, opts));
    const nums = (a, b, fmt = String) => Array.from({ length: b - a + 1 }, (_, i) => a + i).map((n) => [n, fmt(n)]);
    const name = el('input', { value: f.name, maxLength: 60, placeholder: t('dtNamePh'), 'aria-label': t('dtName'), oninput: (e) => { f.name = e.target.value; } });
    const fields = [el('label', { class: 'pickrow wide' }, t('dtName'), name), sel(t('dtKind'), 'kind', ['yearly', 'once', 'monthly', 'weekly', 'since'].map((k) => opt(k, t({ once: 'dtOnce', yearly: 'dtYearly', monthly: 'dtMonthly', weekly: 'dtWeekly', since: 'dtSince' }[k]), f.kind)))];
    if (f.kind === 'once' || f.kind === 'since') fields.push(el('label', { class: 'pickrow' }, t('dtDate'), el('input', { type: 'date', value: f.date, 'aria-label': t('dtDate'), oninput: (e) => { f.date = e.target.value; } })));
    if (f.kind === 'monthly') fields.push(sel(t('dtDay'), 'd', nums(1, 31).map(([v, l]) => opt(v, l, f.d))));
    if (f.kind === 'weekly') fields.push(el('div', { class: 'wds', role: 'group', 'aria-label': t('dtWeekdays') }, [...Array(7)].map((_, i) => { const w = (d.firstDay + i) % 7;
      return el('label', { class: 'chk' }, el('input', { type: 'checkbox', checked: f.wd.includes(w), 'data-wd': String(w), onchange: (e) => { f.wd = e.target.checked ? [...new Set([...f.wd, w])] : f.wd.filter((x) => x !== w); } }), wdName(w)); })));
    if (f.kind === 'yearly') { const lunar = f.cal === 'chinese'; const M = lunar ? t('lunarM').split(',') : null, D = lunar ? t('lunarD').split(',') : null;
      fields.push(sel(t('dtCal'), 'cal', [opt('gregory', t('dtCalG'), f.cal), opt('chinese', t('dtCalC'), f.cal)]));
      const monthName = (n) => (lunar ? M[n - 1] : new Date(2024, n - 1, 1).toLocaleDateString(loc, { month: 'long' }));
      fields.push(sel(t('dtMonth'), 'm', nums(1, 12).map(([v]) => opt(v, monthName(v), f.m))), sel(t('dtDay'), 'd', nums(1, lunar ? 30 : monthLen(2024, Number(f.m))).map(([v]) => opt(v, lunar ? D[v - 1] : String(v), Math.min(Number(f.d), lunar ? 30 : monthLen(2024, Number(f.m)))))));
      if (lunar) fields.push(el('label', { class: 'chk' }, el('input', { type: 'checkbox', checked: !!f.leap, onchange: (e) => { f.leap = e.target.checked; } }), t('dtLeap')));
      fields.push(el('label', { class: 'pickrow' }, t('dtYear'), el('input', { type: 'number', min: 1900, max: Number(today.slice(0, 4)), value: f.y ?? '', 'aria-label': t('dtYear'), oninput: (e) => { f.y = e.target.value; } }))); }
    if (f.kind !== 'since') { fields.push(el('label', { class: 'pickrow' }, t('dtTime'), el('input', { type: 'time', value: f.time || '', 'aria-label': t('dtTime'), oninput: (e) => { f.time = e.target.value; }, onchange: (e) => { f.time = e.target.value; redraw(); } })));
      if (f.time) fields.push(sel(t('dtRemind'), 'remind', REMINDS.map((n) => opt(n, n ? t('dtRemindN', { n }) : t('dtRemind0'), f.remind)))); }
    if (f.kind !== 'since' && f.kind !== 'weekly') { fields.push(sel(t('dtLead'), 'lead', [0, 1, 3, 7, 14, 30].map((n) => opt(n, n ? t('dtLeadN', { n }) : t('dtLead0'), f.lead))));
    } if (f.kind !== 'since') fields.push(el('label', { class: 'chk' }, el('input', { type: 'checkbox', checked: f.notify !== false, disabled: !d.notify, onchange: (e) => { f.notify = e.target.checked; } }), t('dtNotifyOne')));
    const save = async (e) => { e.preventDefault(); const x = { ...f, m: Number(f.m), d: Number(f.d), lead: Number(f.lead), y: f.y === '' || f.y === null ? null : Number(f.y), remind: Number(f.remind), wd: (f.wd || []).map(Number), time: f.time || null }; const r = await call('saveDate', { item: x }).catch(() => ({ ok: false, error: 'BAD_ARG' }));
      if (r.ok) { editing.id = null; editing.form = null; redraw(); } else msg.textContent = r.error === 'LIMIT' ? t('limit') : `${t('dtName')} / ${t('dtDate')}?`; };
    const form = el('form', { class: 'dtform', onsubmit: save }, el('div', { class: 'dtfields' }, fields), el('div', { class: 'dtbtns' }, el('button', { class: 'act', type: 'submit' }, it ? t('dtSave') : t('add')),
      it ? el('button', { type: 'button', class: 'lnk', onclick: () => { editing.id = null; editing.form = null; redraw(); } }, t('dtCancel')) : null,
      it ? el('button', { type: 'button', class: 'lnk danger', onclick: async () => { await call('removeDate', { id: it.id }); editing.id = null; editing.form = null; redraw(); } }, t('dtDelete')) : null), msg);
    const list = el('div', { class: 'places' }, d.items.map((x) => el('div', { class: `place${x.id === editing.id ? ' on' : ''}` }, el('span', { class: 'ic' }, icon(x.kind)), el('span', {}, x.name),
      el('button', { class: 'mini', type: 'button', title: t('dtEdit'), 'aria-label': `${t('dtEdit')} ${x.name}`, onclick: () => { editing.id = x.id; editing.form = null; redraw(); } }, '✎'),
      el('button', { class: 'mini', type: 'button', title: t('dtDelete'), 'aria-label': `${t('dtDelete')} ${x.name}`, onclick: async () => { await call('removeDate', { id: x.id }); if (editing.id === x.id) { editing.id = null; editing.form = null; } redraw(); } }, '×'))));
    const cal2 = el('label', { class: 'pickrow' }, t('dtCal2'), el('select', { 'aria-label': t('dtCal2'), onchange: (e) => call('set', { key: 'datesCal2', value: e.target.value }).then(redraw) },
      ['auto', 'none', 'chinese', 'islamic-umalqura', 'hebrew', 'persian'].map((c) => opt(c, c === 'auto' ? t('dtCal2Auto') : c === 'none' ? t('dtCal2None') : c === 'chinese' ? t('dtCalC') : calName(lang, c), d.cal2))));
    const region = (c) => { try { return new Intl.DisplayNames([loc], { type: 'region' }).of(c); } catch { return c; } };
    const weekStart = el('label', { class: 'pickrow' }, t('dtWeekStart'), el('select', { 'aria-label': t('dtWeekStart'), onchange: (e) => call('set', { key: 'datesWeekStart', value: e.target.value }).then(redraw) },
      [opt('auto', t('dtWeekAuto', { d: wdName(d.autoFirstDay, 'long') }), d.weekStart), ...[1, 0, 6].map((w) => opt(w, wdName(w, 'long'), d.weekStart))]));
    const hol = el('label', { class: 'pickrow' }, t('dtHol'), el('select', { 'aria-label': t('dtHol'), onchange: (e) => call('set', { key: 'datesHolidays', value: e.target.value }).then(redraw) },
      [opt('auto', t('dtHolAuto', { r: d.autoRegion === 'none' ? `${region(d.country || '001')}, ${t('dtHolNoData')}` : region(d.autoRegion) }), d.holidays), opt('none', t('dtHolNone'), d.holidays), ...['CN', 'US', 'IT'].map((c) => opt(c, region(c), d.holidays))]));
    const notify = el('label', { class: 'chk' }, el('input', { type: 'checkbox', checked: d.notify, onchange: (e) => call('set', { key: 'datesNotify', value: e.target.checked }).then(redraw) }), t('dtNotify'));
    return el('div', { class: 'card setting dates' }, el('div', { class: 'head' }, el('span', { class: 'name' }, `${t('dates')} · ${it ? t('dtEdit') : t('dtNew')}`), el('span', { class: 'sp' }), el('button', { class: 'done', onclick: () => { editing.id = null; editing.form = null; flip(false); } }, t('done'))),
      el('div', { class: 'body' }, form, list, el('h3', {}, t('settings')), notify, el('p', { class: 'note-d' }, t('dtNotifyD')), cal2, weekStart, hol, el('p', { class: 'note-d' }, t('holNote')), d.coverage ? el('p', { class: 'note-d' }, t('holCoverage', { a: d.coverage.from, b: d.coverage.to })) : null, el('p', { class: 'note-d' }, t('dtRules', { a: d.range.from.slice(0, 4), b: d.range.to.slice(0, 4) })), el('p', { class: 'note-d' }, t('dtLocal')),
        el('button', { class: 'hide', title: t('hideCardD'), onclick: () => call('set', { key: 'showDates', value: false }) }, t('hideCard'))), grip());
  }
}
