# dsh-account-balance

[English](README.md) · 简体中文

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-blue.svg)](LICENSE)
[![Version](https://img.shields.io/badge/version-0.2.1-green.svg)](package.json)

一个零第三方运行依赖的 DeepSeek Harness 桌面端小插件：把**充值余额**和当前**北京时间峰谷时段**直接显示在侧栏「技能中心」下面。

> 充值余额（谷）38.00

不抓页面、不保存额外 API Key、不上报遥测。余额通过 DSH 官方账户余额服务取得，与官方「设置 → 账号与余额」使用的通道一致。

## 功能

- **官方充值余额**：读取官方主钱包（优先 CNY），不把赠金、赠送余额混入或相加。
- **如实显示金额**：最多两位小数，超出的小数直接舍去；正的不足 0.01 元显示 `<0.01`，不会误显示为 0；接口失败、未登录等状态不保留旧金额。
- **峰红谷绿**：中文界面里每个有含义的 `峰` 字显示为红色、`谷` 字显示为绿色，覆盖侧栏、详情标题说明、时段徽标及圆点、规则、异常提示与自动刷新说明；英文详情的 `Peak` 与 `off-peak` 也分别着色。颜色随 DSH 浅色/深色主题的自适应文字色调和，切换系统高对比度模式时回退为系统文字色，不改变文字内容、图标或可访问名称。
- **峰谷时段估算**：按北京时间（Asia/Shanghai）与内置的 2026–2027 年中国法定节假日安排判断；超出收录年份明确显示未知，不猜测。
- **可配置自动刷新**：余额和峰谷共用一个定时器，每 **1–1440** 个整数分钟一起刷新，默认 **1 分钟**。仅写入本插件自己的本地存储键 `dsh-account-balance:refresh-minutes:v1`。
- **交互细节**：保存后立即刷新一次并重新计时；无效输入或尚未保存的草稿都不改变正在生效的间隔；存储被禁用、接口失败、超时都有如实提示。
- **中英文界面**：界面文案提供简体中文与英文。
- **轻量**：一个空宿主入口、一个浏览器模块、一个自绘 SVG 图标、无第三方运行时依赖。

## 安装

环境：较新的 DeepSeek Harness **桌面端**。已在 Windows、DSH `0.3.0-rc.5` 实测。本仓库没有发布到 npm，直接通过 DSH 插件管理器从本地源码目录安装。

```sh
git clone https://github.com/Kurt-95/dsh-account-balance.git
```

然后在 DeepSeek Harness 里用 `plugin_manager` 的 `install_bundle`，把 `target` 指向刚克隆的本地目录（`file:` 开头）。例如在 DSH 会话中说：

```text
用 plugin_manager 安装 file:/absolute/path/to/dsh-account-balance
```

DSH 会把包复制进当前桌面配置，通常无需重启；如果界面没出现可重开应用。运行插件不需要构建或 `npm install`。`git pull` 更新后要重新安装一次本地目录，因为配置里使用的是副本而非实时链接。

## 使用

1. 侧栏「技能中心」下方出现 **充值余额（…）**，括号里是当前时段简称：`峰` 为红色、`谷` 为绿色。
2. 点击这一行进入详情页，可看余额来源、更新时间、当前时段、规则和自动刷新设置。
3. **立即刷新**只触发一次即时刷新，不改已保存的分钟数。
4. 在「自动刷新」里输入 `1`–`1440` 的整数分钟，点 **保存**：立即刷新一次、重算峰谷、重新计时。之后余额和峰谷共用新周期。
5. 设置只保存在浏览器本地存储；若浏览器拒绝写入，会明确说「仅本次会话生效」，不假装永久保存。

官方账户页请求刷新时（`account-ui/refresh`）、页面重新可见、窗口重新聚焦也会按需补刷，并有约 10 秒节流；同一时刻只有一个请求，18 秒超时，失败时清除过期金额。

## 峰谷规则（2026-12-26 核对）

官方 [DeepSeek API 文档 · 模型 & 价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)：

- **峰时**：北京时间周一至周五（不含中国法定节假日）`9:00–12:00`、`14:00–18:00`。
- **谷时 / 空闲**：其余时间，包括周末和法定节假日全天。调休上班的周末仍按周末为谷。

节假日表依据中国政府网 [2026 年放假通知](https://www.gov.cn/zhengce/zhengceku/202511/content_7047091.htm) 与 [2027 年放假通知](https://www.gov.cn/zhengce/content/202611/content_7085101.htm)。日期编译在客户端内，不联网获取。标签只是方便查看的估算，**实际计费与价格以 DeepSeek 官方为准**；时段在每次刷新时重算，因此可能在下一个周期才切换，并非整点秒切。

## 隐私与权限

- 使用 DSH 已登录的官方账号服务，不索要、不读取、不存储密码、令牌或手机号。
- 不直接请求第三方服务器，不加载远程脚本，不上报统计或遥测。
- 只读取当前主钱包用于展示；只在自有 localStorage 键保存刷新间隔。

## 项目结构

```text
client.js                 浏览器入口：侧栏、详情、格式化、峰谷、定时器
index.js                  空宿主入口，用于把客户端模块加入图
cordis.patch.yml          bundle 注册
icon.svg                  自绘钱包图标
locale/                   DSH 本地化元数据
tests/client.test.mjs     Node 内置测试，无测试依赖
package.json
README.md / README.zh-CN.md
LICENSE
```

## 开发与测试

测试运行环境为 Node.js 24；插件本身是原生 JavaScript，无需构建。

```sh
node --check client.js
npm test
```

目前 **18 项全部通过**：余额格式/异常值、主钱包选择、北京时间峰谷边界、周末及法定节假日、未知年份降级、刷新间隔边界与持久化、存储失败、定时器和官方账户生命周期（假时钟/假 React/DOM），以及峰谷文案和侧栏标签的着色语义与作用域。`--test-isolation=none` 用于避免受限环境里子进程 spawn 的问题。

改动后请重跑以上命令，并在真实 DSH 桌面窗检验：保存间隔 → 不操作等待自动刷新 → 重开详情确认设置仍在。更多说明见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 兼容性与已知边界

- 基于 Windows 的 DSH `0.3.0-rc.5` 构建和验证，依赖 DSH 官方账户服务与客户端扩展接口（`slots`、`locale`、`account-ui/refresh`）；其他 DSH 版本可能调整接口。macOS/Linux 未实测。
- DSH 的侧栏标签是宿主管理的纯文本，中文侧栏的着色不替换宿主文字或可访问名称；系统高对比度模式回退为系统文字色。英文侧栏标签仍使用宿主默认墨色，英文详情文案会着色。
- 内置节假日仅覆盖 2026–2027；其他年份明确降级。
- 官方余额为负的极端情形仅做保守的两位小数截断；正常正余额按官方口径展示。
- 这是个人社区插件，与 DeepSeek 官方没有隶属或背书关系。

## 许可证

本项目使用 **MIT + NO CLAUDE License（MITNC-1.0）**，SPDX：`LicenseRef-MITNC-1.0`。完整条款见 [LICENSE](LICENSE)，版权声明为 `Copyright (c) 2026 Kurt-95`。

许可证原文来自 [the-shop/mitnc](https://github.com/the-shop/mitnc/blob/c60939f0d38bcd3368c16680de33d2cf96adb87a/LICENSE) 冻结的 1.0 版本，只按上游说明替换了版权人一行。上游之后推出了 MITNC-1.1（No Capture），本项目按明确要求继续使用带 NO CLAUDE 条款的 1.0。

**性质说明：** MITNC-1.0 对除 Anthropic, PBC 及其关联方、代理与自动化系统之外的任何人保留 MIT 式许可，但因为它排除特定主体，属于 **source-available（源码可用）许可，不是 OSI 认证的开源许可证**。除被排除主体外，任何人都可以按 [LICENSE](LICENSE) 使用、修改和再分发。以上不是法律意见，如有需要请咨询当地专业律师。
