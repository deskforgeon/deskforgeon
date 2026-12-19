// 便签的待办清单（用户 2026-12-19）：一张便签可以是文字，也可以是能勾掉的清单。两种来回切不丢东西：
// 文字 → 清单：每个非空行一项，行首是 ☑、[x] 的算已完成，☐、[ ]、- 、* 去掉；清单 → 文字：每项一行，前面写 ☐ 或 ☑。
export const KINDS = ['text', 'list'];
export const MAX_ITEMS = 500, MAX_TEXT = 500;
const DONE = /^\s*(?:☑|✅|\[[xX]\])\s*/, OPEN = /^\s*(?:☐|\[ \]|[-*•])\s*/;

export function toItems(text, id = () => Math.random().toString(36).slice(2, 10)) {
  return String(text || '').split(/\r?\n/).filter((l) => l.trim()).slice(0, MAX_ITEMS).map((l) => { const done = DONE.test(l); return { id: id(), text: l.replace(done ? DONE : OPEN, '').trim().slice(0, MAX_TEXT), done }; });
}
export const toText = (items) => (items || []).map((x) => `${x.done ? '☑' : '☐'} ${x.text}`).join('\n');

/** 界面送来的清单：规整、去掉坏的；不合法抛 BAD_ARG */
export function cleanItems(items) {
  if (!Array.isArray(items) || items.length > MAX_ITEMS) throw new Error('BAD_ARG'); const seen = new Set();
  return items.map((x) => { const id = String(x?.id ?? ''); if (!/^[\w-]{1,40}$/.test(id) || seen.has(id)) throw new Error('BAD_ARG'); seen.add(id); return { id, text: String(x.text ?? '').slice(0, MAX_TEXT), done: !!x.done }; });
}
/** 显示顺序：没完成的在前、完成的沉底，各自保持原来的先后 */
export const ordered = (items) => [...items.filter((x) => !x.done), ...items.filter((x) => x.done)];
