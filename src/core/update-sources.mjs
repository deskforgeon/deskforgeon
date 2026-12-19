// 去哪里取更新。按顺序试；同一版本哪个能下就用哪个。信不信只看清单签名（core/update.mjs），这里只是地址。
// 国内镜像用 CNB（cnb.cool，用户 2026-12-19 定）：直连实测 GitHub 0.2–0.27 MB/s、CNB 3.7–4 MB/s。发布时 tools/cnb-mirror.mjs 同步过去。
// 地址一旦发出去，旧版就一直从这里查：要换的话旧地址得留着。不要写还不归我们的地址。
const GH = 'https://github.com/deskforgeon/deskforgeon/releases';
const CNB = 'https://cnb.cool/deskforgeon/deskforgeon/-/releases';
export const SOURCES = [
  { name: 'github', manifest: `${GH}/latest/download/deskforgeon-update.json`, file: (v, f) => `${GH}/download/v${v}/${f}` },
  { name: 'cnb', manifest: `${CNB}/latest/download/deskforgeon-update.json`, file: (v, f) => `${CNB}/download/v${v}/${f}` },
];
/** 按系统地区排先后：中国大陆先试 CNB，别处先试 GitHub。country 是 app.getLocaleCountryCode()（系统地区，不是界面语言） */
export const sourcesFor = (country) => (String(country).toUpperCase() === 'CN' ? [...SOURCES].sort((a, b) => (a.name === 'cnb' ? -1 : b.name === 'cnb' ? 1 : 0)) : SOURCES);
