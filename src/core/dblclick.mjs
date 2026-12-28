// 双击桌面空白处隐藏、恢复卡片：从一串鼠标取样里认出「在同一处空白连按两下」。取样由主进程做（main.mjs 的 watchClicks），这里只管判断。
/** ms、dx、dy：Windows 里设的双击间隔和范围。feed 的 blank 是函数，只在按下的那一刻才去问点的是不是空白 */
export function doubleClick({ ms, dx, dy }) {
  let was = false, first = null;
  return {
    /** down：左键现在按着；hit：上次取样以来按过（按得比取样还快时靠它） */
    feed({ down, hit, x, y, t, blank }) {
      const press = !was && (down || hit); was = down; if (!press) return false;
      if (!blank()) { first = null; return false; }
      if (first && t - first.t <= ms && Math.abs(x - first.x) <= dx && Math.abs(y - first.y) <= dy) { first = null; return true; }
      first = { x, y, t }; return false;
    },
    reset() { was = false; first = null; },
  };
}
