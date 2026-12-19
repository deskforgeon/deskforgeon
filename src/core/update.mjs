// 在线更新的核心：更新清单要有我们自己的签名（Ed25519，公钥写在程序里），验过才信；安装包按清单里的大小和 SHA-512 核对，对不上就扔掉。
// 先验清单再下载，所以假的清单连下载都不会开始。GitHub 和镜像都只是「放文件的地方」，信不信只看签名。
import crypto from 'node:crypto';
import path from 'node:path';
import { fs } from './fsx.mjs';

export const APP = 'deskforgeon';
const FILE = /^Deskforgeon-Setup-\d+\.\d+\.\d+\.exe$/; const SEMVER = /^\d+\.\d+\.\d+$/;
/** 版本号按 SemVer：x.y.z，可带预发布段（本地构建是 0.7.0-dev.312，见 AGENTS「版本号」）和构建段（+…，不参与比较）。认不出的给 null */
export function parseVersion(v) { const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/.exec(String(v ?? '')); return m && { core: [+m[1], +m[2], +m[3]], pre: m[4] ? m[4].split('.') : [] }; }
/** a 比 b 新？SemVer 的先后：先比 x.y.z；同一版里带预发布段的更早（0.7.0-dev.312 < 0.7.0），预发布段逐段比，数字按大小、数字早于字母、段少的更早。认不出的一律「不新」 */
export function newer(a, b) {
  const x = parseVersion(a), y = parseVersion(b); if (!x || !y) return false; for (let i = 0; i < 3; i++) if (x.core[i] !== y.core[i]) return x.core[i] > y.core[i];
  if (!x.pre.length || !y.pre.length) return !x.pre.length && y.pre.length > 0;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) { const p = x.pre[i], q = y.pre[i]; if (p === undefined) return false; if (q === undefined) return true; if (p === q) continue;
    const pn = /^\d+$/.test(p), qn = /^\d+$/.test(q); if (pn && qn) return Number(p) > Number(q); if (pn !== qn) return !pn; return p > q; }
  return false;
}

/** 签名：{ v: 1, key: 公钥编号, payload: 清单 JSON 的 base64, sig: 对 payload 解码后字节的 Ed25519 签名 base64 } */
export function signManifest(m, privateKey, key) {
  const bytes = Buffer.from(JSON.stringify(m), 'utf8');
  return JSON.stringify({ v: 1, key, payload: bytes.toString('base64'), sig: crypto.sign(null, bytes, privateKey).toString('base64') }, null, 2) + '\n';
}
/** 验清单。keys：{ 编号: SPKI DER 的 base64 }。不对就抛，错误码说明哪一步 */
export function verifyManifest(text, keys) {
  let env; try { env = JSON.parse(text); } catch { throw new Error('BAD_JSON'); }
  if (env?.v !== 1 || typeof env.payload !== 'string' || typeof env.sig !== 'string') throw new Error('BAD_FORMAT');
  const k = keys[env.key]; if (!k) throw new Error('UNKNOWN_KEY');
  const bytes = Buffer.from(env.payload, 'base64'); const pub = crypto.createPublicKey({ key: Buffer.from(k, 'base64'), format: 'der', type: 'spki' });
  let ok = false; try { ok = crypto.verify(null, bytes, pub, Buffer.from(env.sig, 'base64')); } catch { ok = false; } if (!ok) throw new Error('BAD_SIGNATURE');
  let m; try { m = JSON.parse(bytes.toString('utf8')); } catch { throw new Error('BAD_PAYLOAD'); }
  if (m.app !== APP || !SEMVER.test(m.version || '') || !FILE.test(m.file || '') || !Number.isSafeInteger(m.size) || m.size <= 0 || m.size > 2 ** 31 || !/^[A-Za-z0-9+/]{86}==$/.test(m.sha512 || '')) throw new Error('BAD_FIELDS');
  if (m.file !== `Deskforgeon-Setup-${m.version}.exe`) throw new Error('BAD_FIELDS');
  return { version: m.version, file: m.file, size: m.size, sha512: m.sha512, released: typeof m.released === 'string' ? m.released : null, staging: Number.isInteger(m.staging) ? Math.min(100, Math.max(0, m.staging)) : 100, notes: m.notes && typeof m.notes === 'object' ? m.notes : {} };
}
/** 分批推送：本机抽到的号（0–99，只存在本机）小于 staging 才算轮到 */
export const inRollout = (bucket, staging) => bucket < staging;

/** 到每个来源取清单、验签；取版本最高的。sources：[{ name, manifest, file(版本, 文件名) }]；fetchText(url) → 文本。
 * 返回 { manifest, from: [能下这个版本的来源，按顺序], errors: { 来源: 原因 } }；一个都验不过就抛，带上每个来源的原因 */
export async function checkSources(sources, { fetchText, keys }) {
  const errors = {}; const got = [];
  await Promise.all(sources.map(async (s, i) => { try { got.push({ i, s, m: verifyManifest(await fetchText(s.manifest), keys) }); } catch (e) { errors[s.name] = String(e.message || e).slice(0, 200); } }));
  if (!got.length) throw Object.assign(new Error('NO_SOURCE'), { errors });
  const best = got.reduce((a, b) => (newer(b.m.version, a.m.version) ? b : a)); const same = got.filter((g) => g.m.version === best.m.version && g.m.sha512 === best.m.sha512).sort((a, b) => a.i - b.i);
  return { manifest: best.m, from: same.map((g) => g.s), errors };
}

/** 下载到 dir/文件名：先写 .part，边写边算哈希；超过清单里的大小就停；大小、哈希都对才改名。来源一个不行换下一个。
 * openStream(url, { signal }) → { body: AsyncIterable<Uint8Array> }（不是 2xx 要抛）；onProgress(已下, 总数)
 * 下得卡住、太慢也换（2026-12-19：国内连 GitHub 常常不报错、只是极慢）：stallMs 内一点数据都没来算 STALLED；
 * 过了 slowAfterMs 平均速度还低于 minBps 算 TOO_SLOW。TOO_SLOW 只在后面还有来源时才判，最后一个来源慢也让它下完 */
export const PACE = { stallMs: 30000, slowAfterMs: 60000, minBps: 50000 };
export async function download(m, from, { dir, openStream, onProgress = () => {}, pace = PACE, now = Date.now }) {
  await fs.promises.mkdir(dir, { recursive: true }); const dest = path.join(dir, m.file), part = `${dest}.part`; const errors = {};
  if (await verifyFile(dest, m)) return dest; // 上次已经下好
  for (const [k, s] of from.entries()) {
    let f, timer; const ac = new AbortController(); const last = k === from.length - 1;
    try {
      f = await fs.promises.open(part, 'w'); const h = crypto.createHash('sha512'); let n = 0; const t0 = now(); let seen = t0;
      const watch = new Promise((_, no) => { timer = setInterval(() => { const t = now(); const why = t - seen > pace.stallMs ? 'STALLED' : !last && t - t0 > pace.slowAfterMs && (n * 1000) / (t - t0) < pace.minBps ? 'TOO_SLOW' : null; if (why) { const e = new Error(why); ac.abort(e); no(e); } }, Math.min(1000, pace.stallMs / 4)); });
      watch.catch(() => {}); const r = await Promise.race([openStream(s.file(m.version, m.file), { signal: ac.signal }), watch]); const it = r.body[Symbol.asyncIterator]();
      for (;;) { const { value: chunk, done } = await Promise.race([it.next(), watch]); if (done) break; seen = now(); n += chunk.length; if (n > m.size) throw new Error('TOO_BIG'); h.update(chunk); await f.write(chunk); onProgress(n, m.size); }
      await f.close(); f = null; if (n !== m.size) throw new Error('SIZE_MISMATCH'); if (h.digest('base64') !== m.sha512) throw new Error('HASH_MISMATCH');
      await fs.promises.rename(part, dest); return dest;
    } catch (e) { errors[s.name] = String(e.message || e).slice(0, 200); ac.abort(); try { await f?.close(); } catch { /* 已关 */ } await fs.promises.rm(part, { force: true }); }
    finally { clearInterval(timer); }
  }
  throw Object.assign(new Error('DOWNLOAD_FAILED'), { errors });
}
/** 文件在、大小和哈希都和清单一致 */
export async function verifyFile(file, m) {
  try { const st = await fs.promises.stat(file); if (st.size !== m.size) return false; const h = crypto.createHash('sha512'); for await (const c of fs.createReadStream(file)) h.update(c); return h.digest('base64') === m.sha512; } catch { return false; }
}
/** 缓存目录里除了 keep 以外的安装包、半截文件都删掉（升级完、换了版本、清单作废时） */
export async function prune(dir, keep = null) {
  let names = []; try { names = await fs.promises.readdir(dir); } catch { return; }
  for (const n of names) if (n !== keep && /^Deskforgeon-Setup-.*\.exe(\.part)?$/.test(n)) await fs.promises.rm(path.join(dir, n), { force: true }).catch(() => {});
}
/** 启动时清缓存：半截文件，以及不比当前版本新的安装包（已经装上了的）。删不掉的（安装程序还在跑）下次再删 */
export async function pruneOld(dir, current) {
  let names = []; try { names = await fs.promises.readdir(dir); } catch { return; }
  for (const n of names) { const m = /^Deskforgeon-Setup-(\d+\.\d+\.\d+)\.exe(\.part)?$/.exec(n); if (m && (m[2] || !newer(m[1], current))) await fs.promises.rm(path.join(dir, n), { force: true }).catch(() => {}); }
}
/** 静默升级安装的参数（electron-builder 的 NSIS 安装包认这些：/S 静默，--updated 保留数据、跳过页面，--force-run 装完启动，/currentuser 只装给当前用户、不要管理员） */
export const INSTALL_ARGS = ['--updated', '/S', '--force-run', '/currentuser'];
