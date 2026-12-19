// README 截图：在 scripts/shots.mjs 造出来的假桌面上把每张卡片截下来，拼到一张中性背景上。不拍真桌面、不拍真文件。
import fs from 'node:fs';
import path from 'node:path';
import { BrowserWindow } from 'electron';
import * as DT from '../core/dates.mjs';
const grab = async (w) => { for (let k = 0; ; k++) { try { return await w.webContents.capturePage(); } catch (e) { if (k >= 3) throw e; await new Promise((r) => setTimeout(r, 1000)); } } }; // 显卡偶尔报 UnknownVizError
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 20000) => { const end = Date.now() + ms; for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) return false; await sleep(200); } };
const TEXT = {
  en: { cities: ['Tokyo', 'Paris', 'London'], note: 'Pay rent on Friday\nBuy milk and bread\nCall the dentist', dates: ["Mum's birthday", 'Project launch', 'Wedding anniversary', 'Since we moved in', 'Dentist'] },
  'zh-CN': { cities: ['东京', '伦敦', '北京'], note: '周五交房租\n买牛奶和面包\n给牙医打电话', dates: ['妈妈生日', '项目上线', '结婚纪念日', '搬进新家', '看牙医'] },
};
export async function run({ app, api, cards, store, win32, out, lang }) {
  const iconsAtStart = win32.iconsVisible(); const done = (code) => { win32.setIconsVisible(iconsAtStart !== false); app.exit(code); };
  setTimeout(() => { console.error('shots: timed out'); done(3); }, 300000);
  try {
    const L = TEXT[lang]; if (!L) throw new Error(`no texts for ${lang}`); fs.mkdirSync(out, { recursive: true });
    await api.set({ key: 'lang', value: lang });
    await until(() => cards.size === 11 && [...cards.values()].every((w) => w.isVisible()));
    for (const name of L.cities) { const r = await api.searchCity({ name }); const c = r.list?.[0]; if (!c) throw new Error(`city ${name}: ${r.error || 'not found'}`); await api.addCity({ city: c }); }
    api.saveNote({ id: store.data.notes[0].id, text: L.note, color: 0 });
    await api.set({ key: 'datesNotify', value: false }); // 出图时不往这台电脑上发真的通知
    const today = DT.localIso(), at = (k) => DT.isoOf(DT.dayNum(today) + k), md = (k) => at(k).split('-').map(Number); const [n1, n2, n3, n4, n5] = L.dates; // 都按今天往后排，图里永远是「快到了」的样子
    const lunar = DT.toLunar(at(3)); await api.saveDate({ item: lang === 'zh-CN' ? { name: n1, kind: 'yearly', cal: 'chinese', m: lunar.m, d: lunar.d, leap: lunar.leap, y: 1962, lead: 7 } : { name: n1, kind: 'yearly', m: md(3)[1], d: md(3)[2], y: 1962, lead: 7 } });
    for (const it of [{ name: n2, kind: 'once', date: at(12), lead: 3 }, { name: n3, kind: 'yearly', m: md(47)[1], d: md(47)[2], y: 2014, lead: 7 }, { name: n4, kind: 'since', date: at(-519) }, { name: n5, kind: 'once', date: at(0) }]) await api.saveDate({ item: it });
    let fx = false; for (let k = 0; k < 4 && !fx; k++) { await api.retryFx(); fx = await until(() => api.fx().pairs.every((p) => p.value), 8000); } // ECB 偶尔取不到
    const wx = await until(() => store.data.weather.cities.every((c) => c.data));
    if (!wx || !fx) throw new Error(`no data: weather ${!!wx}, fx ${!!fx}`);
    for (const w of cards.values()) w.webContents.reload(); // 便签等卡片按新数据从头画一遍
    await sleep(65000); // 系统信息的走势线存 60 秒：等刚启动时的尖峰滚出去
    // 3×3 的整齐网格（程序自己的布局按屏幕排，拼出来有空格）；「其他」「图片」盒不放
    const GRID = [['weather', 'apps', 'fx'], ['clock', 'docs', 'sysinfo'], [store.data.notes[0].id, 'dates', 'folders']];
    const shots = [], gap = 20, pad = 28; let cw = 0, ch = 0;
    for (const [r, row] of GRID.entries()) for (const [k, id] of row.entries()) { const w = cards.get(id); if (!w || w.isDestroyed()) throw new Error(`no card ${id}`); const b = w.getBounds(); cw = b.width; ch = b.height; shots.push({ r, k, b, url: (await grab(w)).toDataURL() }); }
    for (const s of shots) s.b = { x: pad + s.k * (cw + gap), y: pad + s.r * (ch + gap), width: s.b.width, height: s.b.height };
    const x0 = 0, y0 = 0, W = pad * 2 + 3 * cw + 2 * gap, H = pad * 2 + 3 * ch + 2 * gap;
    const imgs = shots.map((s) => `<img src="${s.url}" style="position:absolute;left:${s.b.x - x0}px;top:${s.b.y - y0}px;width:${s.b.width}px;height:${s.b.height}px">`).join('');
    const html = `<!DOCTYPE html><html><body style="margin:0;width:${W}px;height:${H}px;position:relative;overflow:hidden;background:radial-gradient(120% 90% at 15% 10%,#3f6f86 0%,transparent 60%),radial-gradient(90% 80% at 90% 100%,#8a6a55 0%,transparent 55%),linear-gradient(160deg,#1f3a4d,#2d4f57 55%,#4a4a48)">${imgs}</body></html>`;
    const c = new BrowserWindow({ width: W, height: H, show: false, frame: false, useContentSize: true, webPreferences: { offscreen: false } });
    const f = path.join(out, 'compose.html'); fs.writeFileSync(f, html); await c.loadFile(f); await sleep(800);
    const png = path.join(out, `screenshot.${lang}.png`); fs.writeFileSync(png, (await grab(c)).toPNG()); c.destroy(); fs.rmSync(f);
    console.log(`shots: ${png} ${W}x${H} cards=${shots.length}`); done(0);
  } catch (e) { console.error('shots:', e?.stack || e); done(1); }
}
