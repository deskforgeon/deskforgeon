// Windows 上的自检：造一个假桌面、假的清理目录和一个沙盒注册表键，在里面跑程序的 --selftest，打印结果，再把沙盒键删掉。
// 不碰你的桌面、临时文件和使用记录。
//   npm run selftest                     开发态（node_modules 里的 Electron）
//   npm run selftest -- --packaged       打包后的 dist\win-unpacked\Deskforgeon.exe
//   --root <目录>                        造在这里（缺省：系统临时目录下新建一个），跑完留着看截图和 selftest.json
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'win32') { console.error('The self-test needs Windows (a real desktop).'); process.exit(2); }
const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const opt = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const packaged = process.argv.includes('--packaged'), kind = packaged ? 'packaged' : 'dev';
const root = path.resolve(opt('--root') || fs.mkdtempSync(path.join(os.tmpdir(), 'deskforgeon-selftest-')));
const id = `${process.env.DFG_COMMIT || crypto.randomBytes(4).toString('hex')}-${kind}`;
const SANDBOX = 'HKCU\\Software\\Deskforgeon\\SelfTest', regRoot = `Software\\Deskforgeon\\SelfTest\\${id}`;
const reg = (...a) => execFileSync('reg.exe', a, { stdio: 'pipe' });
const unsand = () => { try { reg('delete', SANDBOX, '/f'); } catch { /* 本来就没有 */ } };

const T = path.join(root, `test-${kind}`); fs.rmSync(T, { recursive: true, force: true });
const put = (rel, data = 'x') => { const f = path.join(T, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); return f; };
const dirs = { data: path.join(T, 'data'), desktop: path.join(T, 'desktop'), clean: path.join(T, 'clean'), out: path.join(T, 'out') };
for (const d of [...Object.values(dirs), path.join(T, 'desktop', '项目资料'), path.join(T, 'desktop', '照片')]) fs.mkdirSync(d, { recursive: true });

// 假桌面：比三排多的图标；文档的预置分组（PDF、Office、文本、电子书、其他）都有
for (const f of ['季度报告.docx', '预算.xlsx', '合同扫描.pdf', '说明.txt', '海边.png', '截图-2026-12-17.png', 'logo.svg', '备份.zip', '演示.mp4', '工具.exe', '一个名字特别特别长的会议纪要文件最终版.docx', '需求.md', '论文.caj', '三体.epub']) put(`desktop/${f}`);
const url = '[InternetShortcut]\r\nURL=https://example.com/\r\n'; put('desktop/示例网站.url', url); for (let i = 1; i <= 9; i++) put(`desktop/网站${i}.url`, url);
// 快捷方式的图标要和各自的目标一样
const win = process.env.SystemRoot || 'C:\\Windows';
for (const [n, src] of [['notepad', `${win}\\notepad.exe`], ['regedit', `${win}\\regedit.exe`], ['cmd', `${win}\\System32\\cmd.exe`]]) fs.copyFileSync(src, path.join(dirs.desktop, `copy-${n}.exe`));
execFileSync('powershell.exe', ['-NoProfile', '-Command', `$s=New-Object -ComObject WScript.Shell; $d='${dirs.desktop.replace(/'/g, "''")}'; foreach($n in "notepad","regedit","cmd"){ $k=$s.CreateShortcut("$d\\lnk-$n.lnk"); $k.TargetPath="$d\\copy-$n.exe"; $k.Save() }`], { stdio: 'inherit' });

// 垃圾清理：新文件、崩溃转储、浏览器缓存与不能碰的 Cookie；一个指向外面的联接点
put('outside/precious.txt', 'keep'); put('clean/Temp/fresh.tmp', 'n'); put('clean/CrashDumps/a.dmp', 'd');
const G = 'clean/Google/Chrome/User Data/Default'; put(`${G}/Cache/Cache_Data/f_1`, Buffer.alloc(3000000)); put(`${G}/Cookies`, 's');
for (const f of ['D3DSCache/a/x.bin', 'Mozilla/Firefox/Profiles/p.default/cache2/entries/A', 'Mozilla/Firefox/Profiles/p.default/thumbnails/keep.png', 'Roaming/Tencent/xwechat/log/a.xlog', 'Roaming/Tencent/xwechat/config/keep.ini', 'Roaming/Code/logs/a.log', 'Roaming/Code/User/keep.json', 'npm-cache/_cacache/keep']) put(`clean/${f}`); // 名字里有 keep 的不该删（npm 缓存缺省不勾）
// 空间分析：大文件、同一个文件的第二个硬链接、稀疏文件、指向外面的联接点、受保护的文件夹
put('space/a/deep/big.bin', Buffer.alloc(3000000, 1)); fs.linkSync(path.join(T, 'space/a/deep/big.bin'), path.join(T, 'space/a/same.bin')); put('space/b/mid.bin', Buffer.alloc(1000000, 1)); put('space/keep/doc.txt'); put('space/downloads/old.zip', Buffer.alloc(5000, 1));
const sparse = put('space/b/sparse.bin', ''); execFileSync('fsutil.exe', ['sparse', 'setflag', sparse], { stdio: 'pipe' }); fs.truncateSync(sparse, 200000000); execFileSync('fsutil.exe', ['sparse', 'setrange', sparse, '0', '200000000'], { stdio: 'pipe' });
spawnSync('cmd.exe', ['/c', 'mklink', '/J', path.join(T, 'space', 'link'), path.join(T, 'outside')], { stdio: 'ignore' });
spawnSync('cmd.exe', ['/c', 'mklink', '/J', path.join(dirs.clean, 'Temp', 'link'), path.join(T, 'outside')], { stdio: 'ignore' });
// 隐私清理：最近使用、缩略图、活动历史、浏览器
const P = 'clean/Roaming/Microsoft/Windows/Recent';
for (const f of [`${P}/报告.docx.lnk`, `${P}/desktop.ini`, `${P}/AutomaticDestinations/a.automaticDestinations-ms`, `${P}/CustomDestinations/b.customDestinations-ms`, 'clean/Microsoft/Windows/Explorer/thumbcache_96.db', 'clean/Microsoft/Windows/Explorer/other.txt', 'clean/ConnectedDevicesPlatform/L.x/ActivitiesCache.db', 'clean/ConnectedDevicesPlatform/L.x/ActivitiesCache.db-wal', `${G}/History`, `${G}/Visited Links`, `${G}/Login Data`, `${G}/Preferences`, `${G}/Network/Cookies`]) put(f);
// 沙盒注册表键：只在 HKCU\Software\Deskforgeon\SelfTest 下面
unsand(); const H = `HKCU\\${regRoot}`, E = `${H}\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer`;
for (const [k, v, d] of [[`${E}\\RunMRU`, 'a', 'notepad\\1'], [`${E}\\RunMRU`, 'b', 'cmd\\1'], [`${E}\\RunMRU`, 'MRUList', 'ab'], [`${E}\\TypedPaths`, 'url1', 'D:\\秘密'], [`${E}\\RecentDocs`, 'MRUListEx', 'x'], [`${E}\\RecentDocs\\.docx`, '0', '报告'], [`${E}\\WordWheelQuery`, '0', '秘密'], [`${H}\\Outside`, 'keep', '1']]) reg('add', k, '/v', v, '/t', 'REG_SZ', '/d', d, '/f');

const exe = packaged ? path.join(APP, 'dist', 'win-unpacked', 'Deskforgeon.exe') : path.join(APP, 'node_modules', 'electron', 'dist', 'electron.exe');
const args = [...(packaged ? [] : [APP]), '--selftest', '--data', dirs.data, '--desktop', dirs.desktop, '--clean-root', dirs.clean, '--out', dirs.out, '--assume-closed', '--reg-root', regRoot];
let code;
try { code = spawnSync(exe, args, { stdio: 'inherit' }).status; } finally { unsand(); }
let r; try { r = JSON.parse(fs.readFileSync(path.join(dirs.out, 'selftest.json'), 'utf8')); } catch { console.error(`No result in ${dirs.out} (exit ${code}).`); process.exit(1); }
for (const x of r.results) { const { id: i, name, pass, ...rest } = x; console.log(pass ? 'PASS' : 'FAIL', i, name, JSON.stringify(rest)); }
console.log(`${r.passed}/${r.total} desktopUntouched=${r.desktopUntouched} packaged=${r.packaged} slowDelete=${JSON.stringify(r.slowDelete ?? [])} ${JSON.stringify(r.mem)}\nexit ${code}  sandbox key removed  results: ${dirs.out}`);
process.exit(code === 0 && r.passed === r.total && r.desktopUntouched ? 0 : 1);
