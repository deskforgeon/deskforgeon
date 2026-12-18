// Electron 把 *.asar 当目录处理；清理要看真实文件，所以在 Electron 里用 original-fs
export const fs = process.versions.electron ? (await import('original-fs')).default : (await import('node:fs')).default;
