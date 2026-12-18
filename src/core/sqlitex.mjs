// 浏览器的 SQLite 文件：只开白名单里的表，只数、只清空。没有 node:sqlite 时不提供这一项。
let m = null; try { m = await import('node:sqlite'); } catch { m = null; }
const TABLES = ['autofill']; // 只有表单自动填充；密码（Login Data）永远不碰
const q = (t) => { if (!TABLES.includes(t)) throw new Error('BAD_TABLE'); return `"${t}"`; };
export const sql = m && {
  rows(file, table) { const db = new m.DatabaseSync(file, { readOnly: true }); try { return Number(db.prepare(`SELECT count(*) AS n FROM ${q(table)}`).get().n); } finally { db.close(); } },
  clear(file, table) { const db = new m.DatabaseSync(file); try { db.exec(`DELETE FROM ${q(table)}`); } finally { db.close(); } },
};
