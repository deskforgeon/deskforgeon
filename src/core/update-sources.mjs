// 去哪里取更新。按顺序试；同一版本哪个能下就用哪个。信不信只看清单签名（core/update.mjs），这里只是地址。
// 镜像（给连 GitHub 慢的地方，用户 2026-12-18 定）：等 deskforgeon.com 注册好、放好文件后加一行
//   { name: 'mirror', manifest: 'https://<镜像>/deskforgeon-update.json', file: (v, f) => `https://<镜像>/${v}/${f}` }
// 不要先写上一个还不归我们的域名。
const GH = 'https://github.com/deskforgeon/deskforgeon/releases';
export const SOURCES = [
  { name: 'github', manifest: `${GH}/latest/download/deskforgeon-update.json`, file: (v, f) => `${GH}/download/v${v}/${f}` },
];
