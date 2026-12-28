// 系统桌面图标什么时候由我们藏、什么时候还回去。st 跨调用保存：hidden 是我们藏过的图标窗口，reg 是上次看到的 HideIcons 值，user 是藏过之后用户在 Windows 菜单里动过
// 2026-12-20 用户报：图标和卡片同时显示。原来同一个图标窗口只藏一次，Windows 自己又把它显示出来时就一直显示着
/** 返回 'hide'、'show' 或 null。want：现在该不该藏；list：图标窗口（没有是 0）；shown：它现在显不显示；reg：HideIcons 的值（1 是用户在 Windows 里关了图标） */
export function iconStep(st, { want, list, shown, reg }) {
  if (st.reg !== undefined && reg !== st.reg) st.user = true; // 用户在桌面右键「查看 → 显示桌面图标」里切过：这个图标窗口不再和他对着干
  st.reg = reg;
  if (reg === 1) return null;
  if (want && list && (list !== st.hidden || (shown && !st.user))) return 'hide'; // 新的图标窗口（资源管理器重启），或 Windows 自己又显示了它
  if (!want && st.hidden) return 'show';
  return null;
}
/** 动作做成了之后调用 */
export function iconDone(st, action, list) { if (action === 'hide') { st.hidden = list; st.user = false; } else if (action === 'show') st.hidden = 0; }
/** 图标取失败了（外壳忙、超时）过多久再取：开机时常常头一次取不到，以前就一直空白到重启（2026-12-28）。都用完就等文件变了再取 */
export const ICON_RETRY = [3000, 15000, 60000, 300000];
