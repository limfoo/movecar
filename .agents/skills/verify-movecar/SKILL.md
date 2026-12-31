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

每个场景都从当前检出的部署文件启动 Miniflare，使用独占的回环端口、临时 `MOVE_CAR_STATUS` 和独立浏览器上下文。双人版中 `him` 用模拟 Worker 设置，`her` 用临时 KV 键。脚本自行准备测试值。看到 `READY` 后脚本自动操作。不要接管开发服务或打开静态的 `preview-*.html`。

## Doctor

```bash
.agents/skills/verify-movecar/scripts/verify.cjs doctor
```

该命令对三个 Worker 分别进行只读检查。每条流程开头也会在自己的实例上执行同一检查。双人版要求首页有正确标题、主题及银灰色理想 i6 插图，“通知车主”按钮可见、位置开关关闭、有 30 秒延迟说明，HTML 无测试号码。未带编号时状态接口返回空的 `waiting`，位置接口返回 404 和 `No location`，没有推送。异常时先运行 doctor，排除启动问题后用新实例重试。

使用 Node.js 24。在仓库根目录执行 `npm ci` 安装锁定版本的工具。已有 Chromium 时可将 `CHROMIUM_PATH` 指向它，其他机器可用 `npx playwright install chromium` 安装。改动 `src/` 后运行以下命令。

```bash
npm run build
npm test
```

`npm test` 检查生成物一致性，覆盖推送失败、同编号并发、位置隔离、令牌、过期、配置优先级和回执冲突。双人版完整手机流程用 `npm run verify`。

## Drive

| 命令 | 验证范围 |
|---|---|
| `.agents/skills/verify-movecar/scripts/verify.cjs trip dual` | [留言、推送、双向位置、刷新和断线恢复](features/trip.md) |
| `.agents/skills/verify-movecar/scripts/verify.cjs delay dual` | [双方拒绝定位，真实等待 30 秒](features/delay.md) |
| `.agents/skills/verify-movecar/scripts/verify.cjs reminders dual` | [提醒、重试冷却和电话入口，真实等待 5 分钟](features/reminders.md) |
| `.agents/skills/verify-movecar/scripts/verify.cjs switch` | [切换车主及两份请求的隔离](features/switch.md) |
| `npm run verify` 或 `.agents/skills/verify-movecar/scripts/verify.cjs dual` | 双人版四组流程，两个车主并行，共 7 条路径 |

前三条可将末尾的 `dual` 换为 `him` 或 `her`。省略时只跑 `him`。原单人版仍可用 `blue` 或 `pink` 运行旧流程。`all` 一并检查单人版，共 13 条路径。完整运行需给进程留出至少六分钟。用 `--help` 查看参数。

## Evidence

从本次输出的 `Evidence` 读取绝对路径。每次运行在 `tmp/verify-movecar/` 下新建目录。每个场景保存操作前后的 PNG、同名 `.aria.txt` 和 `report.json`。报告含命令、部署文件 SHA-256、设置来源的键名、端口、浏览器版本、动作、响应、推送与状态回读。车主回调中的令牌已遮盖。涉及多个版本时分别报告结果。

核对截图、动作顺序、Bark 目标与回调、另一方页面和状态接口。检查 `errors`、`warnings`、`result` 和进程退出码。即使显示 `PASS`，也要说明 `WARN` 记录的页面矛盾。缺失或失败的路径不能由其他入口代替。

Worker 仅向本地拦截器提交模拟 Bark，浏览器仅允许访问当次实例。坐标、号码和留言均为测试数据。验证地图和电话链接的目标，不打开地图或拨号。真实设备收件、线上 KV 一致性及生产部署不在范围内。

## Cleanup

[验证脚本](scripts/verify.cjs)在成功和失败时都关闭自己创建的上下文、Worker 和浏览器。保留证据目录。退出后打开对应的报告和截图，确认文件仍可读。发生意外中断时按本次报告的端口和进程归属排查，禁止按进程名批量结束服务。
