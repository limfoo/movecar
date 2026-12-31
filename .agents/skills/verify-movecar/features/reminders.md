# 等待、再次提醒与电话入口

车主迟迟没有确认时，请求者按等待时间获得再次提醒和电话联系入口。

## Sub-features

- `reminders-unanswered` 一分钟未回应提示。
- `reminders-retry` 三分钟可再次提醒，重试后冷却一分钟。
- `reminders-phone` 首次发送五分钟后才可电话联系。

## How to get to it (user POV)

扫码、打开位置开关并允许定位，发送通知。留在等待页。三分钟后点击“再次通知车主”。五分钟后检查电话入口，再让车主确认。

## Driving it with Playwright

Preconditions:

保留原请求者页面。使用专用测试号码，期间不要手动确认。运行 `.agents/skills/verify-movecar/scripts/verify.cjs reminders dual`。

- **等待** 初始 `#retryBtn` 禁用，`#phoneBtn` 隐藏。约 60 秒时 `#waitingText` 显示“暂未回应”。
- **重试** 约 180 秒时按钮启用。点击后应出现第二条相同车主的推送。`notifiedAt` 保持不变，`lastReminderAt` 前移到本次提醒。
- **冷却** 按钮再次禁用，从重试开始约 60 秒后恢复。核对 `cooldown`、`unlocked` 截图与时间记录。
- **电话** 首次发送约 300 秒后，核对电话提示和该入口对应的 `tel:` 测试号码。最后确认并检查跟进入口消失，隐藏的拨号链接中不再保留号码。

## Gotchas

不要通过直接请求通知接口来验证按钮计时。轮询会同步服务器时间，脚本使用真实时钟。不要点击电话链接。仅测试一套主题时可把末尾的 `dual` 改为 `him` 或 `her`。
