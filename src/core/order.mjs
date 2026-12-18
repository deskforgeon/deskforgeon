// 列表里挪一项到第 to 位（挪完后它所在的下标）。越界的 to 收到两头；找不到这一项、位置没变返回 false
export function moveTo(list, id, to) {
  const i = list.findIndex((x) => x.id === id); if (i < 0 || !Number.isInteger(to)) return false;
  const j = Math.max(0, Math.min(list.length - 1, to)); if (i === j) return false;
  list.splice(j, 0, list.splice(i, 1)[0]); return true;
}
