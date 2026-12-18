// 当前用户注册表（HKCU）的读和删，只在 Windows 上用。只开 HKCU，只删值，不删键。
import koffi from 'koffi';
import crypto from 'node:crypto';
const a = koffi.load('advapi32.dll');
const Open = a.func('int __stdcall RegOpenKeyExW(intptr_t k, str16 sub, uint opt, uint sam, _Out_ intptr_t *out)');
const Close = a.func('int __stdcall RegCloseKey(intptr_t k)');
const EnumValue = a.func('int __stdcall RegEnumValueW(intptr_t k, uint i, _Out_ uint16_t *name, _Inout_ uint *len, void *r, void *type, void *data, void *dlen)');
const EnumKey = a.func('int __stdcall RegEnumKeyExW(intptr_t k, uint i, _Out_ uint16_t *name, _Inout_ uint *len, void *r, void *c, void *cl, void *ft)');
const Query = a.func('int __stdcall RegQueryValueExW(intptr_t k, str16 name, void *r, _Out_ uint *type, _Out_ uint8_t *data, _Inout_ uint *len)');
const DelValue = a.func('int __stdcall RegDeleteValueW(intptr_t k, str16 name)');
const HKCU = -2147483647, READ = 0x20019, SET = 0x0002, NO_MORE = 259, MORE_DATA = 234;
const fail = (r, what) => Object.assign(new Error(`${what} ${r}`), { code: r === 5 ? 'EACCES' : r === 2 ? 'ENOENT' : `WIN${r}` });
function withKey(key, sam, f) { const out = [0]; const r = Open(HKCU, key, 0, sam, out); if (r === 2) return f(null); if (r) throw fail(r, 'open'); try { return f(out[0]); } finally { Close(out[0]); } }
const text = (buf, n) => String.fromCharCode(...buf.subarray(0, n));
function hashOf(h, name) {
  for (let size = 4096; ;) { const data = Buffer.alloc(size), len = [size], type = [0]; const r = Query(h, name, null, type, data, len);
    if (r === 2) return null; if (r === MORE_DATA) { size = len[0] + 2; continue; } if (r) throw fail(r, 'query');
    return crypto.createHash('sha1').update(String(type[0])).update(data.subarray(0, len[0])).digest('hex'); }
}
function enumAll(h, fn, max) { const out = [], buf = new Uint16Array(max); for (let i = 0; ; i++) { const len = [max]; const r = fn(h, i, buf, len, null, null, null, null); if (r === NO_MORE) return out; if (r) throw fail(r, 'enum'); out.push(text(buf, len[0])); } }
/** 值名和内容的指纹（不返回内容本身）；键不在就是空 */
export const values = (key) => withKey(key, READ, (h) => (h ? enumAll(h, EnumValue, 16384).map((name) => ({ name, hash: hashOf(h, name) })) : []));
export const keys = (key) => withKey(key, READ, (h) => (h ? enumAll(h, EnumKey, 256) : []));
export const hash = (key, name) => withKey(key, READ, (h) => (h ? hashOf(h, name) : null));
export const del = (key, name) => withKey(key, READ | SET, (h) => { if (!h) throw fail(2, 'open'); const r = DelValue(h, name); if (r) throw fail(r, 'delete'); });
