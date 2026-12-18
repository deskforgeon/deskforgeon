// 在线更新的主进程一侧：什么时候查、下到哪、什么时候装。验签、核对都在 core/update.mjs。
// 三档（用户 2026-12-18 定缺省「自动」）：auto 查到就在后台下载、退出时装；notify 只提示，点了才下；off 不自动查（手动查还能用）。
// 关机、注销时不装（装到一半会被系统结束），下次正常退出再装。失败要说出来：最近一次检查的时间和原因存在设置里，界面上显示。
import { spawn } from 'node:child_process';
import { checkSources, download, pruneOld, newer, inRollout, INSTALL_ARGS } from '../core/update.mjs';

const FIRST = 60 * 1000, EVERY = 6 * 3600 * 1000;
/** current：当前版本；settings()：S().update；save()：存盘；notify(view)：告诉界面；其余是可以换掉的依赖（自检换成本地的） */
export function updater(deps) {
  const d = { ...deps }; let st = { status: 'idle' }, busy = null, timers = [], ending = false;
  const view = () => ({ status: st.status, version: st.manifest?.version ?? null, notes: st.manifest?.notes ?? null, progress: st.progress ?? null, error: st.error ?? null, mode: d.settings().mode, current: d.current, last: d.settings().last ?? null });
  const set = (patch) => { st = { ...st, ...patch }; d.notify(view()); };
  const record = (r) => { d.settings().last = { at: new Date().toISOString(), ...r }; d.save(); };
  const why = (e) => (e.errors && Object.keys(e.errors).length ? Object.entries(e.errors).map(([k, v]) => `${k}: ${v}`).join('; ') : String(e.message || e)).slice(0, 300);

  async function fetchFile() {
    const m = st.manifest; if (!m) return; set({ status: 'downloading', progress: 0, error: null });
    try { const file = await download(m, st.from, { dir: d.cacheDir(), openStream: d.openStream, onProgress: (n, of) => { const p = Math.floor((n / of) * 100); if (p !== st.progress) set({ progress: p }); } }); set({ status: 'ready', file, progress: 100 }); }
    catch (e) { const msg = why(e); record({ ok: false, error: msg }); set({ status: 'error', error: msg }); }
  }
  /** manual：用户点的「检查更新」（不管分批，notify 档也不自动下） */
  function check({ manual = false } = {}) {
    if (busy) return busy; if (st.status === 'ready' || st.status === 'downloading') return Promise.resolve(view());
    busy = (async () => {
      set({ status: 'checking', error: null });
      try {
        const r = await checkSources(d.sources(), { fetchText: d.fetchText, keys: d.keys() }); const m = r.manifest;
        record({ ok: true, version: m.version, error: Object.keys(r.errors).length ? why(r) : null });
        if (!newer(m.version, d.current) || (!manual && !inRollout(d.settings().bucket, m.staging))) { set({ status: 'upToDate', manifest: null }); return view(); }
        set({ status: 'available', manifest: m, from: r.from });
        if (d.settings().mode === 'auto') await fetchFile();
      } catch (e) { const msg = why(e); record({ ok: false, error: msg }); set({ status: 'error', error: msg, manifest: null }); }
      return view();
    })().finally(() => { busy = null; });
    return busy;
  }
  /** 装：起安装程序（脱离本进程），然后退出，让它替换文件；装完它会把程序再开起来 */
  function install({ quit = true } = {}) {
    if (st.status !== 'ready' || !st.file) return false;
    const p = d.spawnInstaller(st.file, INSTALL_ARGS); set({ status: 'installing' }); if (quit) d.quit(); return !!p;
  }
  return {
    view, check, install, download: () => (st.status === 'available' ? fetchFile() : Promise.resolve()),
    start() { pruneOld(d.cacheDir(), d.current); const tick = () => { if (d.settings().mode !== 'off') check(); }; timers.push(setTimeout(tick, FIRST), setInterval(tick, EVERY)); for (const x of timers) x.unref?.(); },
    stop() { for (const x of timers) { clearTimeout(x); clearInterval(x); } timers = []; },
    /** 退出时：下好了、没在关机、不是「关闭」档，就装 */
    onQuit() { if (st.status === 'ready' && !ending && d.settings().mode !== 'off') return install({ quit: false }); return false; },
    sessionEnding() { ending = true; },
    /** 自检换依赖用 */
    use(over) { Object.assign(d, over); st = { status: 'idle' }; },
  };
}
/** 真的起安装程序 */
export const spawnInstaller = (file, args) => { const p = spawn(file, args, { detached: true, stdio: 'ignore', windowsHide: false }); p.on('error', () => {}); p.unref(); return p; };
