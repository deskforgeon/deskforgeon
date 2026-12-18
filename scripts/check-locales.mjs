// 检查 src/locales/ 下每份语言文件。npm run locales。
// 错误（会让测试失败）：文件不是合法 JSON、有英文里没有的键、{占位符} 和英文对不上、不是字符串。
// 缺词不算错，只报告覆盖率：缺的地方界面显示英文。英文和简体中文由我们维护，必须齐全。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const holes = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
export const OURS = ['en', 'zh-CN'];
export function checkLocale(id, l, en) {
  const errors = [], missing = [];
  if (!/^[a-z]{2,3}(-[A-Z][a-z]{3})?(-[A-Z]{2}|-\d{3})?$/.test(id)) errors.push(`文件名 ${id} 不是 BCP 47 语言代码（如 de、pt-BR、zh-TW）`);
  if (typeof l?._meta?.name !== 'string' || typeof l?._meta?.english !== 'string') errors.push('_meta.name 和 _meta.english 要写');
  for (const part of ['strings', 'cities']) {
    const mine = l?.[part] ?? {}, theirs = en[part];
    for (const [k, v] of Object.entries(mine)) {
      if (!(k in theirs)) errors.push(`${part}.${k}：英文里没有这个键`);
      else if (typeof v !== 'string' || !v.trim()) errors.push(`${part}.${k}：要是非空的字符串`);
      else if (holes(v) !== holes(theirs[k])) errors.push(`${part}.${k}：占位符 {${holes(v)}} 和英文的 {${holes(theirs[k])}} 不一样`);
    }
    for (const k of Object.keys(theirs)) if (!(k in mine)) missing.push(`${part}.${k}`);
  }
  if (OURS.includes(id) && missing.length) errors.push(`${id} 由我们维护，不能缺词：${missing.join(', ')}`);
  const total = Object.keys(en.strings).length + Object.keys(en.cities).length;
  return { errors, missing, coverage: Math.round(((total - missing.length) / total) * 100) };
}
export async function checkAll(dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/locales')) {
  const { LOCALES } = await import(pathToFileURL(path.join(dir, 'index.mjs')).href); // 读坏的在这里没有，下面逐份重读时报出来
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
  const out = {};
  for (const id of files) {
    let l; try { l = JSON.parse(fs.readFileSync(path.join(dir, id + '.json'), 'utf8')); } catch (e) { out[id] = { errors: [`不是合法的 JSON：${e.message}`], missing: [], coverage: 0 }; continue; }
    out[id] = checkLocale(id, l, LOCALES.en);
  }
  return out;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const r = await checkAll(); let bad = 0;
  for (const [id, x] of Object.entries(r)) { console.log(`${id}  ${x.coverage}%${x.missing.length ? `（缺 ${x.missing.length} 个，显示英文）` : ''}`); for (const e of x.errors) { bad++; console.log(`  ✗ ${e}`); } }
  if (bad) { console.log(`\n${bad} 个错误`); process.exit(1); }
}
