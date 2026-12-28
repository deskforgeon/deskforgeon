// 读一个文件夹里每一项的名字、实际占用、文件编号。一次系统调用拿一批，不逐个打开文件：一个盘上百万个文件，逐个 stat 要好几分钟。只读，不要管理员。
import koffi from 'koffi';
import path from 'node:path';
const k = koffi.load('kernel32.dll');
const CreateFileW = k.func('intptr_t __stdcall CreateFileW(str16 name, uint access, uint share, void *sa, uint disp, uint flags, intptr_t tmpl)'), CloseHandle = k.func('bool __stdcall CloseHandle(intptr_t h)');
const GetInfo = k.func('bool __stdcall GetFileInformationByHandleEx(intptr_t h, int cls, _Out_ uint8_t *buf, uint n)'), GetLastError = k.func('uint __stdcall GetLastError()');
const GetVolumeInformationW = k.func('bool __stdcall GetVolumeInformationW(str16 root, void *a, uint an, void *serial, void *max, void *flags, _Out_ uint16_t *fs, uint fn)');
const GetLogicalDrives = k.func('uint __stdcall GetLogicalDrives()'), GetDriveTypeW = k.func('uint __stdcall GetDriveTypeW(str16 root)');

/** 本机的硬盘（固定盘）；光驱、U 盘、网络盘不列 */
export function drives() { const m = GetLogicalDrives(), out = []; for (let i = 0; i < 26; i++) if (m & (1 << i)) { const r = `${String.fromCharCode(65 + i)}:\\`; if (GetDriveTypeW(r) === 3) out.push(r); } return out; }
export function fsName(root) { const b = new Uint16Array(64); return GetVolumeInformationW(root, null, 0, null, null, null, b, 64) ? String.fromCharCode(...b.subarray(0, b.indexOf(0))) : ''; }

const N = 1 << 18, buf = Buffer.alloc(N); const big = (o) => buf.readUInt32LE(o + 4) * 2 ** 32 + buf.readUInt32LE(o);
/** ids：这个盘的文件编号可靠（NTFS）才带上，用来认出同一个文件的几个硬链接 */
export function reader(ids) {
  return (dir) => {
    const h = Number(CreateFileW(path.toNamespacedPath(dir), 0x100001 /* LIST_DIRECTORY | SYNCHRONIZE */, 7, null, 3, 0x02000000 /* BACKUP_SEMANTICS */, 0)); if (h === -1) return null; const out = [];
    try {
      for (let cls = 11 /* FileIdBothDirectoryRestartInfo */; ; cls = 10) {
        if (!GetInfo(h, cls, buf, N)) { const e = GetLastError(); if (e === 18 /* NO_MORE_FILES */ || (e === 2 && !out.length)) return out; return null; }
        for (let o = 0; ;) {
          const next = buf.readUInt32LE(o), attr = buf.readUInt32LE(o + 56), len = buf.readUInt32LE(o + 60), name = buf.toString('utf16le', o + 104, o + 104 + len);
          if (name !== '.' && name !== '..') {
            const dirBit = !!(attr & 0x10), tag = attr & 0x400 ? buf.readUInt32LE(o + 64) : 0; // 重解析点的标记在 EaSize 的位置上
            // 联接点、符号链接（标记带 name surrogate 位）不跟；打开就要联网取内容的云端文件夹（RECALL_ON_OPEN）不进
            out.push({ name, dir: dirBit, skip: !!(tag & 0x20000000) || (dirBit && !!(attr & 0x40000)), bytes: dirBit ? 0 : big(o + 48), id: ids && !dirBit ? buf.readUInt32LE(o + 96) + buf.readUInt16LE(o + 100) * 2 ** 32 : null, mtimeMs: Math.round(big(o + 24) / 10000 - 11644473600000) });
          }
          if (!next) break; o += next;
        }
      }
    } finally { CloseHandle(h); }
  };
}
