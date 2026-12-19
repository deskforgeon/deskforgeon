// 盒子里的分组。预置分组按规则自动归，用户建的分组靠拖；都能改名、删。只是显示上的归类，不动文件。
import path from 'node:path';
const ext = (...l) => (it) => !it.isDir && !it.shell && l.includes(path.extname(it.file).toLowerCase());
const RULES = {
  system: (it) => !!it.shell,
  pdf: ext('.pdf'),
  office: ext('.doc', '.docx', '.docm', '.xls', '.xlsx', '.xlsm', '.ppt', '.pptx', '.pptm', '.rtf', '.wps', '.et', '.dps', '.odt', '.ods', '.odp'),
  text: ext('.txt', '.md', '.markdown', '.csv', '.log', '.json', '.ini', '.xml', '.yaml', '.yml'), // 用户 2026-12-18：Markdown 和文本合并，都是文本文件
  ebook: ext('.epub', '.mobi', '.azw', '.azw3', '.fb2', '.djvu'),
  docother: (it) => !it.isDir && !it.shell, // 文档盒里前面几组都不收的（CAJ、OFD、XPS、CHM，和拖进来的别的文件）。放在最后，按顺序先匹配前面的
};
export const PRESETS = { apps: ['system'], docs: ['pdf', 'office', 'text', 'ebook', 'docother'] };
export const presetGroups = (category) => (PRESETS[category] || []).map((id) => ({ id, title: null }));
export const isPreset = (id) => Object.hasOwn(RULES, id);
export const missingPresets = (box) => (PRESETS[box.category] || []).filter((p) => !box.groups.some((g) => g.id === p));

/** 这个项目在这个盒子里属于哪个分组；null = 没分组。groupOf[file]：用户指定的分组编号，null 表示用户要它不分组 */
export function groupIn(it, box, groupOf) {
  if (Object.hasOwn(groupOf, it.file)) { const g = groupOf[it.file]; if (g === null || box.groups.some((x) => x.id === g)) return g; }
  return box.groups.find((g) => isPreset(g.id) && RULES[g.id](it))?.id ?? null;
}
/** 盒子当前要显示的：各分组的数目、选中的分组、选中分组里的项目。空的预置分组不显示 */
export function viewOf(items, box, groupOf) {
  const of = new Map(items.map((i) => [i, groupIn(i, box, groupOf)]));
  const groups = box.groups.map((g) => ({ id: g.id, title: g.title, n: items.filter((i) => of.get(i) === g.id).length })).filter((g) => g.n || !isPreset(g.id));
  const active = groups.some((g) => g.id === box.active) ? box.active : null;
  return { groups, active, items: active ? items.filter((i) => of.get(i) === active) : items };
}
/** 改归属。box 为 null：盒子和分组都回到自动。group 不给：换了盒子就按规则重新归，没换就不变；为 null：不分组 */
export function place(state, it, currentBox, { box, group }) {
  if (it.box && box !== undefined && box !== it.box) { if (box === null) delete state.groupOf[it.file]; return; } // 文件夹盒子里的文件不换盒子：真在那个文件夹里，显示到别处会误导；也不搬文件
  if (box === null) { delete state.overrides[it.file]; delete state.groupOf[it.file]; return; }
  const b = state.boxes.find((x) => x.id === box); if (!b || (b.category === 'folder' && !it.box)) return; // 桌面上的不进文件夹盒子
  if (box !== currentBox) { state.overrides[it.file] = box; delete state.groupOf[it.file]; }
  if (group === null || b.groups.some((g) => g.id === group)) state.groupOf[it.file] = group;
}
/** 删分组：里面的项目留在盒子里 */
export function removeGroup(state, boxId, groupId) {
  const b = state.boxes.find((x) => x.id === boxId); if (!b) return; b.groups = b.groups.filter((g) => g.id !== groupId); if (b.active === groupId) b.active = null;
  for (const [f, g] of Object.entries(state.groupOf)) if (g === groupId) delete state.groupOf[f];
}
