// 收纳盒里改名的规则（2026-12-22 用户：快捷键、右键都没了，用着不方便）。和资源管理器一致：快捷方式（.lnk、.url）不显示扩展名，改名时自己补上；别的文件显示全名，改了扩展名要先问。
import path from 'node:path';

const BAD = /[<>:"/\\|?*\u0000-\u001f]/; const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
/**
 * 新的文件名。file：现在的完整路径；typed：用户输入的（盒子里显示的那种名字）。
 * 返回 { name } 或 { error }：SAME 没改、EMPTY、BAD_CHAR、RESERVED、DOT_END、TOO_LONG；extChanged：普通文件的扩展名变了（界面要先问）
 */
export function renameTarget(file, typed, isDir) {
  const base = path.win32.basename(file); const v = String(typed ?? '').trim(); if (!v) return { error: 'EMPTY' };
  const shortcut = !isDir && /\.(lnk|url)$/i.test(base); const name = shortcut ? v + path.win32.extname(base) : v;
  if (BAD.test(v)) return { error: 'BAD_CHAR' }; if (RESERVED.test(v)) return { error: 'RESERVED' }; if (/[. ]$/.test(v)) return { error: 'DOT_END' }; if (name.length > 255) return { error: 'TOO_LONG' };
  if (name === base) return { error: 'SAME' };
  const ext = (n) => path.win32.extname(n).toLowerCase(); return { name, extChanged: !isDir && !shortcut && ext(name) !== ext(base) };
}
