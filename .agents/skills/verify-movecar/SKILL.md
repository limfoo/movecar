---
name: verify-movecar
description: "用 Playwright 操作 MoveCar 挪车通知的移动网页，验证 Cloudflare Worker 及 KV。用于复现或回归检查留言推送、定位、车主确认、提醒冷却、电话入口和双人切换。"
---

# 验证 MoveCar

先读[功能索引](features/README.md)，按改动选择流程。用本次运行的证据回答，列出未覆盖的入口。

## Launch

在含有 `movecar-dual.js` 的仓库根目录执行。用下面的命令启动双人版、完成一次双方互动并关闭实例。

```bash
.agents/skills/verify-movecar/scripts/verify.cjs trip him
```

每个场景都从当前检出的脚本启动 Miniflare，使用独占的回环端口、空的临时 `MOVE_CAR_STATUS` 和独立浏览器上下文。无需部署、真实凭据、迁移或种子数据。看到 `READY` 后脚本自动操作。不要接管开发服务或打开静态的 `preview-*.html`。

## Doctor

```bash
.agents/skills/verify-movecar/scripts/verify.cjs doctor
```

该命令对三个 Worker 分别进行只读检查。每条流程开头也会在自己的实例上执行同一检查。要求首页有正确的标题、主题和“继续”按钮，状态为未发送的 `waiting`，位置接口返回 404 和 `No location`，没有推送。异常时先运行 doctor，排除启动问题后用新实例重试。

本云环境已有 Node.js 24、Playwright、Chromium 和相邻的 `../.movecar-local/node_modules`。其他机器如缺依赖，可在仓库根目录用以下命令隔离安装。已有可用的 Chrome 或 Chromium 时可将 `CHROMIUM_PATH` 指向它，省去浏览器下载。

```bash
deps="$PWD/tmp/verify-movecar/deps"
npm install --prefix "$deps" --no-save --package-lock=false miniflare@5.20261217.1 playwright@1.62.1
export NODE_PATH="$deps/node_modules${NODE_PATH:+:$NODE_PATH}"
"$deps/node_modules/.bin/playwright" install chromium
```

## Drive

| 命令 | 验证范围 |
|---|---|
| `.agents/skills/verify-movecar/scripts/verify.cjs trip all` | [留言、推送、双向位置与回执](features/trip.md) |
| `.agents/skills/verify-movecar/scripts/verify.cjs delay all` | [双方拒绝定位，真实等待 30 秒](features/delay.md) |
| `.agents/skills/verify-movecar/scripts/verify.cjs reminders all` | [提醒、重试冷却和电话入口，真实等待 5 分钟](features/reminders.md) |
| `.agents/skills/verify-movecar/scripts/verify.cjs switch` | [切换车主及两份请求的隔离](features/switch.md) |
| `.agents/skills/verify-movecar/scripts/verify.cjs all` | 依次运行上述四组，组内并行，共 13 条路径 |

前三条可将末尾的 `all` 换为 `him`、`her`、`blue` 或 `pink`。省略时只跑 `him`。完整运行需给进程留出至少六分钟。用 `--help` 查看参数。

## Evidence

从本次输出的 `Evidence` 读取绝对路径。每次运行在 `tmp/verify-movecar/` 下新建目录。每个场景保存操作前后的 PNG、同名 `.aria.txt` 和 `report.json`。报告含命令、源文件 SHA-256、端口、浏览器版本、动作、响应、推送与状态回读。涉及多个版本时分别报告结果。

核对截图、动作顺序、Bark 目标与回调、另一方页面和状态接口。检查 `errors`、`warnings`、`result` 和进程退出码。即使显示 `PASS`，也要说明 `WARN` 记录的页面矛盾。缺失或失败的路径不能由其他入口代替。

Worker 仅向本地拦截器提交模拟 Bark，浏览器仅允许访问当次实例。坐标、号码和留言均为测试数据。验证地图和电话链接的目标，不打开地图或拨号。真实设备收件、线上 KV 一致性及生产部署不在范围内。

## Cleanup

[验证脚本](scripts/verify.cjs)在成功和失败时都关闭自己创建的上下文、Worker 和浏览器。保留证据目录。退出后打开对应的报告和截图，确认文件仍可读。发生意外中断时按本次报告的端口和进程归属排查，禁止按进程名批量结束服务。
