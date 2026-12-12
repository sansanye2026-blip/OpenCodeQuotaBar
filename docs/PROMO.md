# OpenCode 额度条宣传图

[下载四张 2400 × 1350 PNG](https://github.com/sansanye2026-blip/OpenCodeQuotaBar/releases/latest/download/OpenCodeQuotaBar-images.zip)

| 画面 | 要回答的问题 | 画面内容 |
| --- | --- | --- |
| [聊天框入口](images/01-hero-showcase.png) | 安装后在哪里看？ | 输入框、常驻条和展开的项目概览 |
| [两种外观](images/02-light-and-dark.png) | 怎样从总额查到某笔？ | 左侧项目概览，右侧按费用排序的明细 |
| [四个常用操作](images/03-four-interactions.png) | 哪天、哪次调用花得多？ | 单日查询、会话筛选、缓存读写、待核对 |
| [预算提醒](images/04-budget-and-privacy.png) | 什么时候会提醒？ | 同一笔累计金额在三种预算下的状态与数据边界 |

## 可直接使用的介绍

**在 OpenCode 输入框上方，加了一行 API 账单。**

用同一把密钥跑好几个项目，光看余额，很难知道钱花在哪儿了。现在输入框上方就能看到账户余额、项目累计支出和最近一次调用的费用。

想查哪天花得多，点七日趋势图。想查哪次调用最贵，打开明细按费用排序。每个项目还可以单独设预算，用到 85% 就会变色提醒。

适用于 macOS 的 OpenCode Desktop。人民币账单与钱包余额需要 api.foo 授权，预算提醒不会停止扣费。

[下载和体验](https://github.com/sansanye2026-blip/OpenCodeQuotaBar/releases/latest)

## 图标

[彩色图标](../src/quota.svg) 用于产品页、项目概览、主视觉和离线演示。[单色图标](../src/meter.svg) 为 14 至 16 像素的聊天框入口加宽了笔画和留白，颜色跟随当前主题与预算提醒。两者均为矢量原稿。

## 如何重做宣传图

画板在 [artwork/boards.html](artwork/boards.html)，排版在 [artwork/boards.css](artwork/boards.css)。[导出脚本](artwork/render.mjs) 在离线环境加载模拟账单，点击真实组件，提取概览、明细与预算状态。外层聊天窗口为示意，数据来自 [fixtures.ts](../demo/fixtures.ts)，不会读取个人配置或数据库。

在安装好 Chrome 的 macOS 上，从仓库根目录运行以下命令。不同操作系统的字体可能影响排版。

```sh
npm ci --legacy-peer-deps --ignore-scripts
node demo/build.mjs
npm ci --prefix docs/artwork --ignore-scripts
npm run --prefix docs/artwork render -- --proof
npm run --prefix docs/artwork render
```

预览图位于 `docs/artwork/proofs/`，正式图位于 `docs/images/`。如需指定 Chromium 路径，设置环境变量 `CHROME_PATH`。正式导出前会检查画板边界和面板内容是否溢出。
