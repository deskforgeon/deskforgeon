# Deskforgeon

[English](README.md) · 简体中文

免费的 Windows 桌面工具：收纳盒（替代杂乱的桌面图标）、天气、世界时间、汇率、系统信息、便签、垃圾清理和隐私清理。没有广告，没有弹窗，不用注册账号。

![Deskforgeon 在 Windows 桌面上的卡片：天气、程序、汇率、世界时间、文档、系统信息、便签、文件夹和图片](screenshot.zh-CN.png)

## 能做什么

- **收纳盒**：桌面上的东西按程序、文件夹、文档、图片、其他分进几个盒子，盒子里还能分组（PDF、Office、文本、电子书、其他，或你自己建的组）。文件本身不会被移动。盒子显示时，Windows 自己的桌面图标会隐藏；关掉卡片或退出程序，图标就回来。
- **天气**：可以加多个城市。还有**世界时间**卡片。
- **汇率**：欧洲央行每日参考汇率（缺省是美元兑人民币、欧元兑人民币，可以自己加），能看 7 天、30 天、半年、1 年的走势。是参考价，不是实时行情。
- **在线更新**：在后台下载，退出时安装（可以改成「先问我」或不自动检查）。每个更新清单都有我们自己的签名，验过才开始下载；安装包的大小和 SHA-512 必须和签名清单一致。
- **系统信息**：处理器、显卡（占用、显存，Windows 提供时还有温度）、内存和网络，每秒更新。和任务管理器读同一套 Windows 计数器，不要管理员权限、不装驱动；只在卡片显示时采样。
- **便签**：边打字边保存。
- **垃圾清理**：临时文件、崩溃转储、浏览器缓存。
- **隐私清理**：只清你这个 Windows 账户自己的记录，包括最近使用的文件，运行框、地址栏和搜索的记录，活动历史，剪贴板，DNS 缓存，以及各个浏览器的历史、Cookie 和表单数据。不需要管理员权限，浏览器密码永远不碰。

每种清理都按同一个流程：先扫描，列出找到的东西，由你勾选，删之前逐项再核一遍，删完确认真的没了才算数。清理记录里只写数目，不写文件名、路径或网址。

## 构建与测试

需要 Windows 和 Node.js 24。目前在 Windows 11 上测过，Windows 10 还没测。

```
npm ci
npm test              # 核心测试（Linux、macOS 上也能跑）
npm run selftest      # 在真的桌面上跑整个程序，但只用造出来的目录和一个沙盒注册表键
npm start             # 运行
npm run installer     # 生成 dist\Deskforgeon-Setup-<版本>.exe
```

`npm run selftest` 不会碰你的桌面文件、临时目录和使用记录：它会造一个假桌面和假的清理目录，注册表只用 `HKCU\Software\Deskforgeon\SelfTest`，跑完就删掉。不给这些目录，程序会拒绝以 `--selftest` 启动。

## 翻译

每种语言是 [`src/locales/`](src/locales/) 里的一份文件。英文和简体中文由我们维护，欢迎通过 pull request 添加其他语言，做法见 [`src/locales/README.md`](src/locales/README.md)（英文）。

## 天气数据

天气数据来自 [Open-Meteo.com](https://open-meteo.com/)（CC BY 4.0）。它的免费接口只允许非商业使用；出售或商用的版本必须换数据源（`scripts/release-check.mjs` 会拦下用免费接口的发布）。

## 汇率数据

汇率来自[欧洲央行](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html)的欧元参考汇率，每个工作日公布一次，只供参考。不含欧元的币对由两个欧洲央行汇率换算得出。

## 许可证

GPL-3.0-only，见 [LICENSE](LICENSE)。
