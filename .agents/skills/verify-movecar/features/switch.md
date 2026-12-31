# 切换车主并保留原请求

管理者切换车主后，新扫码者看到新主题，已发出的通知仍由原车主确认。

## Sub-features

- `switch-auth` 不带密钥的请求被拒绝，首页保持原主题。
- `switch-target` 固定二维码在两个方向切换后显示对应主题。
- `switch-isolation` 两位车主各自收到通知和位置，确认互不覆盖。

## How to get to it (user POV)

管理者通过快捷指令调用 `/admin/switch`，传入 `profile` 和 `key`。两名请求者先后扫描同一二维码。车主从各自通知进入确认页。

## Driving it with Playwright

Preconditions:

只使用双人版。脚本生成一次性管理密钥。运行 `.agents/skills/verify-movecar/scripts/verify.cjs switch`。

- **拒绝切换** 不带密钥请求切换到 `her`，期望 403。首次打开 `/` 仍是蓝色主题，发送后只有 `him` 收到推送。
- **切到粉色** 带密钥切换到 `her`，新开 `/`，验证粉色主题并发送第二条不同位置的请求。两个回调分别带各自的 `profile`、请求编号和独立确认令牌。
- **确认旧通知** 点击第一条通知并确认。检查第一位请求者看到回执，第二位仍处于原来的等待状态。
- **切回蓝色** 切回 `him` 后重开首页，核对 `back-to-him.png`。从第二条通知确认，检查两份回执与各自的地图。

## Gotchas

首页由管理接口决定当前车主。在首页 URL 添加 `profile` 无法代替切换。双人版回调和状态查询必须带正确的 `profile`。不要把密钥或确认令牌写进日志。
