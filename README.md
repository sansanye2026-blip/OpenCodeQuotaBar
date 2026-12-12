<div align="center">

<img src="docs/images/01-hero-showcase.png" alt="OpenCode 额度条在输入框上方显示钱包余额、项目累计和最近一次调用费用，点击可展开费用面板" width="100%">

<img src="src/quota.svg" width="58" height="58" alt="">

# OpenCode 额度条

**账户还剩多少？这个项目花了多少？刚才那次调用多少钱？在输入框上方看一行就够了。**

*A macOS plugin for OpenCode Desktop. Check your api.foo balance, track spending by project and conversation, and inspect individual API calls.*

[**下载 macOS 安装包**](https://github.com/sansanye2026-blip/OpenCodeQuotaBar/releases/latest/download/OpenCodeQuotaBar-macOS.zip)　·　[离线体验](https://github.com/sansanye2026-blip/OpenCodeQuotaBar/releases/latest/download/OpenCodeQuotaBar-demo.html)　·　[使用说明](使用说明.md)　·　[版本记录](https://github.com/sansanye2026-blip/OpenCodeQuotaBar/releases)

</div>

## 安装

1. 下载上面的 macOS 安装包并完整解压，双击 `安装额度条.command`。安装包已编译，无需另外安装 Node.js。
2. 打开 OpenCode Desktop 里的本地项目，进入普通对话。若原窗口没有刷新，重新打开对话或重启应用。
3. 点输入框上方的金额，在「概览」「明细」「设置」之间切换。

已在 **macOS 的 OpenCode Desktop 2.4.5** 验证。该插件使用实验性桌面 GUI 接口和系统自带的 SQLite，入口仅在本机普通对话显示。终端界面、远程会话和子代理页面不显示额度条。

**余额和人民币账单需要 api.foo。** 插件读取 OpenCode 全局配置中当前服务商的 HTTPS 地址与密钥。账户余额需要额外查询权限。其他服务商仅显示 OpenCode 本地记录中可用的美元费用。

想先看看效果？下载离线体验 HTML，用浏览器打开。右上角可以切换深浅外观和六种模拟场景，无需输入密钥。下图的账单均为演示数据，聊天窗口为示意，正式插件沿用原有输入框。

## 从一个项目查到一次调用

<img src="docs/images/02-light-and-dark.png" alt="浅色概览展示预算和七日趋势，深色明细按费用列出模型、时间、Token 数与金额" width="100%">

| 想查什么 | 在哪里看 | 统计范围 |
| --- | --- | --- |
| 账户还能用多少 | 钱包余额 | 由 api.foo 返回。只有密钥限额时显示「密钥余」 |
| 项目一共花了多少 | 项目累计支出 | 本机可读取且能归入该项目的费用，跨对话累计 |
| 当前对话的费用 | 本对话 | 仅当前会话，点击可看每一笔 |
| 今天花了多少 | 项目今日 | 该项目当天的全部会话 |
| 刚才的调用 | 最近入账 | 当前会话最近一笔已知费用，服务商出账可能有延迟 |

**密钥累计可能包含其他项目。** 同一密钥在别处发生的扣费，只有能与本机项目调用唯一对应时才会计入项目。已删除或仅保存在其他设备上的会话无法从本机恢复。

## 找出花费最高的调用

<img src="docs/images/03-four-interactions.png" alt="点击近七天趋势图查某天，切换当前对话和项目今日，按费用排序并展开缓存读写，单独核对缺失账单" width="100%">

点「明细」右上角的「时间」，切换到按费用从高到低排列。展开第一笔就能看到模型、输入与输出 Token、缓存读写和完整金额。人民币和美元分开排列，不做汇率换算。

项目金额旁出现 `*` 时，打开「待核对」查看缺失记录。账单延迟或多笔调用无法区分时，只显示已确认部分。同步受限时可在「设置」查看更新时间。

## 给每个项目设预算

<img src="docs/images/04-budget-and-privacy.png" alt="同一项目支出对应三种预算状态，达到 85% 变色，到达上限提示，超出预算仍能调用" width="100%">

在「设置」里输入项目的人民币预算。预算从项目历史累计的已核对人民币支出起算，默认关闭。**提醒不会中止调用或阻止扣费。**

- 额度条以只读方式查询本机 OpenCode 数据库和 api.foo 账单接口。核对费用时不会把聊天正文、项目路径或预算发给服务商。
- 已匹配费用、标识摘要、近期用量和偏好保存在本机的插件存储中。可选的手动账户令牌使用系统加密存储，可在设置中移除授权。
- 如需停用，在 OpenCode 插件管理中关闭，或退出应用后把 `~/.config/opencode/plugins/sansanye-quota-bar` 移出插件目录。自定义了 `XDG_CONFIG_HOME` 时以该目录为准。

## 从源码构建

使用 Node.js 22.18 或更新版本。在仓库根目录运行以下命令。

```sh
npm ci --legacy-peer-deps --ignore-scripts
npm run check
npm test
npm run build
node demo/build.mjs
```

运行 `./安装额度条.command` 安装编译好的插件。离线体验输出到 `demo/preview.html`。源码在 [src](src)，离线回归测试在 [tests](tests)。

[宣传图与制作方法](docs/PROMO.md) · [第三方许可](THIRD_PARTY_NOTICES.txt) · [反馈问题](https://github.com/sansanye2026-blip/OpenCodeQuotaBar/issues)

独立开发的第三方插件。提交问题前请遮盖账户信息、密钥、聊天记录和项目路径。
