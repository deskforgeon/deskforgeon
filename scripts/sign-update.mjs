// 给发布的安装包签更新清单（发布的人用；私钥不在仓库里）。
//   node scripts/sign-update.mjs <安装包.exe> [--staging 100] [--notes-en "…"] [--notes-zh-CN "…"]  → 同目录写 deskforgeon-update.json
//   node scripts/sign-update.mjs --new-key <编号>   → 生成一对新钥匙：私钥打印给你保存，公钥（写进 src/core/update-keys.mjs）
// 私钥从环境变量 DESKFORGEON_UPDATE_KEY 读（PKCS8 DER 的 base64），编号从 DESKFORGEON_UPDATE_KEY_ID 读。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { signManifest, verifyManifest, APP } from '../src/core/update.mjs';
import { KEYS } from '../src/core/update-keys.mjs';

const args = process.argv.slice(2); const opt = (n) => { const i = args.indexOf(n); return i < 0 ? undefined : args[i + 1]; };
if (args[0] === '--new-key') {
  const id = args[1]; if (!/^[a-z0-9-]{1,20}$/.test(id || '')) { console.error('usage: --new-key <id>'); process.exit(2); }
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  console.log(JSON.stringify({ id, public: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'), private: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64') }));
  process.exit(0);
}
const file = args[0]; const raw = process.env.DESKFORGEON_UPDATE_KEY, id = process.env.DESKFORGEON_UPDATE_KEY_ID;
if (!file || !fs.existsSync(file)) { console.error('usage: sign-update.mjs <Deskforgeon-Setup-x.y.z.exe> [--staging N] [--notes-en …] [--notes-zh-CN …]'); process.exit(2); }
if (!raw || !id) { console.error('DESKFORGEON_UPDATE_KEY / DESKFORGEON_UPDATE_KEY_ID not set'); process.exit(2); }
if (!KEYS[id]) { console.error(`key id ${id} is not in src/core/update-keys.mjs: the app would reject this manifest`); process.exit(2); }
const name = path.basename(file); const m = /^Deskforgeon-Setup-(\d+\.\d+\.\d+)\.exe$/.exec(name); if (!m) { console.error(`unexpected file name ${name}`); process.exit(2); }
const bytes = fs.readFileSync(file); const staging = opt('--staging') === undefined ? 100 : Number(opt('--staging'));
const notes = Object.fromEntries([['en', opt('--notes-en')], ['zh-CN', opt('--notes-zh-CN')]].filter(([, v]) => v));
const manifest = { app: APP, version: m[1], file: name, size: bytes.length, sha512: crypto.createHash('sha512').update(bytes).digest('base64'), released: new Date().toISOString(), staging, notes };
const text = signManifest(manifest, crypto.createPrivateKey({ key: Buffer.from(raw, 'base64'), format: 'der', type: 'pkcs8' }), id);
verifyManifest(text, KEYS); // 用程序里的公钥验一遍：私钥和公钥不配就在这里失败，不发出去
const out = path.join(path.dirname(file), 'deskforgeon-update.json'); fs.writeFileSync(out, text);
console.log(`${out}\n  ${manifest.version}  ${manifest.size} bytes  staging ${staging}%  key ${id}`);
