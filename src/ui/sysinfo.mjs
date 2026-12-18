// 系统信息卡片（紧凑版，用户 2026-12-18）：处理器、显卡、内存各一行，网络一行带走势线。
// 一张卡片大小装下；结构只建一次，之后每秒只改文字、条的长度和走势线，不重建。读不到的项显示「—」。
import { el } from './dom.mjs';
import { rate, gb, sparkline } from '../core/sysinfo.mjs';
const NS = 'http://www.w3.org/2000/svg'; const W = 380, H = 34;
const svg = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
const pct = (v) => (v === null || v === undefined ? '—' : `${Math.round(v)}%`);
const level = (v) => (v >= 90 ? 'hot' : v >= 70 ? 'warm' : '');

export function sysCard(t) {
  const row = (key) => { const name = el('small', {}), value = el('b', {}), fill = el('i', {}), extra = el('small', { class: 'ex' });
    return { node: el('div', { class: `srow ${key}` }, el('div', { class: 'l1' }, el('span', { class: 'k' }, t(key)), name, value), el('div', { class: 'bar' }, fill), extra), name, value, fill, extra }; };
  const cpu = row('cpu'), gpu = row('gpu'), mem = row('mem');
  const netName = el('small', {}), dn = el('span', { class: 'rx' }), up = el('span', { class: 'tx' }), down = el('b', {}, dn, '  ', up), rx = svg('polyline', { class: 'rx', points: '' }), tx = svg('polyline', { class: 'tx', points: '' });
  const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', class: 'spark' }); chart.append(tx, rx);
  const net = el('div', { class: 'srow net' }, el('div', { class: 'l1' }, el('span', { class: 'k' }, t('net')), netName, down), chart);
  const err = el('div', { class: 'stale', role: 'alert', hidden: true });
  const node = el('div', { class: 'sys' }, err, cpu.node, gpu.node, mem.node, net);
  const bar = (r, v) => { r.fill.style.width = `${v === null || v === undefined ? 0 : Math.min(100, Math.max(0, v))}%`; r.fill.className = level(v ?? 0); };
  function update(d) {
    node.dataset.n = d?.n ?? 0; err.hidden = !d?.error; if (d?.error) err.textContent = t('sysFail', { e: d.error });
    if (!d || !d.cpu) return;
    cpu.name.textContent = d.cpu.name; cpu.name.title = d.cpu.name; cpu.value.textContent = [d.cpu.ghz === null ? null : `${d.cpu.ghz.toFixed(1)} GHz`, pct(d.cpu.pct)].filter(Boolean).join('  '); bar(cpu, d.cpu.pct);
    if (d.gpu) { gpu.name.textContent = d.gpu.name; gpu.name.title = d.gpu.name; gpu.value.textContent = [d.gpu.temp === null ? null : `${Math.round(d.gpu.temp)}°C`, pct(d.gpu.pct)].filter(Boolean).join('  '); bar(gpu, d.gpu.pct);
      gpu.extra.textContent = d.gpu.total ? t('vram', { u: gb(d.gpu.used), t: gb(d.gpu.total) }) : ''; } else { gpu.name.textContent = t('sysNoGpu'); gpu.value.textContent = '—'; bar(gpu, null); gpu.extra.textContent = ''; }
    const m = (d.mem.used / d.mem.total) * 100; mem.name.textContent = ''; mem.value.textContent = `${gb(d.mem.used)} / ${gb(d.mem.total)} GB  ${pct(m)}`; bar(mem, m);
    if (d.net) { netName.textContent = d.net.name; netName.title = d.net.name; dn.textContent = `↓ ${rate(d.net.rx)}`; up.textContent = `↑ ${rate(d.net.tx)}`; const top = Math.max(1, ...d.net.hist.rx, ...d.net.hist.tx); rx.setAttribute('points', sparkline(d.net.hist.rx, W, H, top)); tx.setAttribute('points', sparkline(d.net.hist.tx, W, H, top)); }
    else { netName.textContent = t('sysNoNet'); dn.textContent = '—'; up.textContent = ''; rx.setAttribute('points', ''); tx.setAttribute('points', ''); }
  }
  return { node, update };
}
