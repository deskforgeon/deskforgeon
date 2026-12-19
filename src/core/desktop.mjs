// 收纳盒只读桌面目录、决定每个项目显示在哪个盒子里；从不移动、改名、删除用户的文件。
import fs from 'node:fs';
import path from 'node:path';

export const CATEGORIES = ['apps', 'folders', 'docs', 'images', 'other'];
const EXT = {
  apps: ['.lnk', '.exe', '.url', '.appref-ms', '.msi', '.bat', '.cmd'],
  docs: ['.doc', '.docx', '.docm', '.xls', '.xlsx', '.xlsm', '.ppt', '.pptx', '.pptm', '.pdf', '.txt', '.log', '.md', '.markdown', '.csv', '.rtf', '.wps', '.et', '.dps', '.odt', '.ods', '.odp', '.json', '.ini', '.xml', '.yaml', '.yml', '.epub', '.mobi', '.azw', '.azw3', '.fb2', '.djvu', '.caj', '.kdh', '.nh', '.ofd', '.xps', '.oxps', '.chm'],
  images: ['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp', '.svg', '.heic', '.tif', '.tiff', '.ico', '.psd'],
};
export function categoryOf(name, isDir) {
  if (isDir) return 'folders';
  const e = path.extname(name).toLowerCase();
  return Object.keys(EXT).find((k) => EXT[k].includes(e)) || 'other';
}

/** 列出桌面项目。读不了的目录要报出来，不当成空桌面。limit：最多列几个（文件夹盒子用；桌面不限） */
export function listDesktop(dirs, { limit = Infinity } = {}) {
  const items = [], problems = []; let more = 0;
  for (const dir of dirs) {
    let es; try { es = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { problems.push({ dir, code: e.code || 'READ_FAILED' }); continue; }
    for (const e of es) { if (items.length >= limit) { more++; continue; }
      if (e.name.toLowerCase() === 'desktop.ini' || e.name.startsWith('.') || e.name.startsWith('~$')) continue;
      const file = path.join(dir, e.name); let isDir = e.isDirectory();
      if (e.isSymbolicLink()) { try { isDir = fs.statSync(file).isDirectory(); } catch { /* 断了的链接按文件显示 */ } }
      const shortcut = /\.(lnk|url)$/i.test(e.name);
      items.push({ file, name: shortcut ? e.name.replace(/\.[^.]+$/, '') : e.name, isDir, category: categoryOf(e.name, isDir) });
    }
  }
  items.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  return { items, problems, more };
}

/** 文件夹盒子（用户 2026-12-19）：把任意一个文件夹显示成一个盒子，文件留在原处。只列第一层，最多这么多个 */
export const FOLDER_LIMIT = 1000;
/** 能不能拿这个文件夹做盒子：要是存在的目录；不能是桌面本身（桌面已经在别的盒子里）；同一个文件夹不建两个盒子 */
export function folderProblem(dir, { desktops, boxes }) {
  const norm = (p) => path.resolve(p).replace(/[\\/]+$/, '').toLowerCase(); if (typeof dir !== 'string' || !path.isAbsolute(dir)) return 'BAD';
  try { if (!fs.statSync(dir).isDirectory()) return 'NOT_DIR'; } catch { return 'MISSING'; }
  if (desktops.some((d) => norm(d) === norm(dir))) return 'DESKTOP'; if (boxes.some((b) => b.folder && norm(b.folder) === norm(dir))) return 'DUP'; return null;
}

/** 桌面上不是文件的图标。隐藏系统图标后它们也要能从盒子里打开。def：Windows 缺省是否显示 */
export const SHELL_ITEMS = [
  { clsid: '{20D04FE0-3AEA-1069-A2D8-08002B30309D}', key: 'thisPc', def: false },
  { clsid: '{645FF040-5081-101B-9F08-00AA002F954E}', key: 'recycleBin', def: true },
  { clsid: '{59031A47-3F72-44A7-89C5-5595FE6B30EE}', key: 'userFiles', def: false },
  { clsid: '{F02C1A0D-BE21-4350-88B0-7367FC96EF3C}', key: 'network', def: false },
  { clsid: '{5399E694-6CE5-4D6C-8FCE-1D8870FDCBA0}', key: 'controlPanel', def: false },
];
/** 只列用户在 Windows 里设为显示的。hiddenFlag(clsid)：注册表值，1 隐藏、0 显示、null 没设过 */
export function shellItems(hiddenFlag, nameOf) {
  return SHELL_ITEMS.filter((s) => { const v = hiddenFlag(s.clsid); return v === null ? s.def : v === 0; }).map((s) => ({ file: `::${s.clsid}`, name: nameOf(s), isDir: false, category: 'apps', shell: true }));
}

/** 用户指定过的优先；指定的盒子已删掉就回到自动分类；该类的盒子也没有就进「其他」。文件夹盒子里的项目（it.box）只在自己的盒子里，桌面上的也不进文件夹盒子 */
export function assign(items, all, overrides) {
  const out = Object.fromEntries(all.map((b) => [b.id, []])); const boxes = all.filter((b) => b.category !== 'folder');
  const fallback = boxes.find((b) => b.category === 'other') || boxes[0];
  for (const it of items) {
    if (it.box) { if (out[it.box]) out[it.box].push(it); continue; }
    const chosen = overrides[it.file];
    const box = (chosen && boxes.find((b) => b.id === chosen)) || boxes.find((b) => b.category === it.category) || fallback;
    if (box) out[box.id].push(it);
  }
  return out;
}
