// 界面语言：这个目录里每份 <代码>.json 就是一种语言（代码按 BCP 47，如 de、ja、pt-BR、zh-TW），放进来就有，不用登记。
// 怎么翻、怎么检查见同目录 README.md。缺的词显示英文。主进程和测试从这里读；卡片窗口是沙盒，经 preload 从主进程拿。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DIR = path.dirname(fileURLToPath(import.meta.url));
/** 读坏的文件跳过并记下来（npm run locales 会报出来），不让一份坏翻译拖垮程序 */
export const BROKEN = [];
export const LOCALES = Object.fromEntries(fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).sort().flatMap((f) => {
  try { const l = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')); if (typeof l?._meta?.name !== 'string' || typeof l.strings !== 'object') throw new Error('_meta.name / strings'); return [[f.slice(0, -5), l]]; } catch (e) { BROKEN.push(`${f}: ${e.message}`); return []; }
}));
if (!LOCALES.en) throw new Error('src/locales/en.json is required');
